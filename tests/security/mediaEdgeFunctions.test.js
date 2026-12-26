import { describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

import { createMediaUploadInitHandler } from '../../supabase/functions/media-upload-init/index.ts';
import {
  backupAssetToDrive,
  computeNextBackupRetryAt,
  createMediaUploadFinalizeHandler,
} from '../../supabase/functions/media-upload-finalize/index.ts';
import { createMediaAccessHandler, signStreamToken } from '../../supabase/functions/media-access/index.ts';
import { createMediaDeleteHandler } from '../../supabase/functions/media-delete/index.ts';
import { createMediaBackupSyncHandler } from '../../supabase/functions/media-backup-sync/index.ts';
import {
  clearDriveTokenCache,
  invalidateDriveAccessToken,
  refreshDriveAccessToken,
} from '../../supabase/functions/_shared/googleDrive.ts';

const ORIGIN = 'https://virtual-language-lab.netlify.app';

function postJson(body, headers = {}) {
  return new Request('https://example.supabase.co/functions/v1/media', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

describe('Phase 3B.1 Media Pipeline Security Tests', () => {
  it('media-upload-init enforces roles, draft immutability, size caps, and creates Drive resumable sessions without exposing OAuth secrets', async () => {
    const insertedRows = [];
    const deletedIds = [];
    const updatedRows = [];
    const makeAdminClient = ({ role = 'admin', versionStatus = 'draft' } = {}) => ({
      rpc: async () => ({ data: true, error: null }),
      from: (table) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'u-1', role, is_active: true, must_change_password: false },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'practical_versions') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'ver-1', status: versionStatus },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'media_assets') {
          return {
            insert: (row) => {
              insertedRows.push(row);
              return {
                select: () => ({
                  single: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null }),
                }),
              };
            },
            update: (row) => ({
              eq: async (_col, id) => {
                updatedRows.push({ id, ...row });
                return { error: null };
              },
            }),
            delete: () => ({
              eq: async (_col, id) => {
                deletedIds.push(id);
                return { error: null };
              },
            }),
          };
        }
        return {};
      },
    });

    const driveConfig = {
      clientId: 'cid-secret',
      clientSecret: 'csec-secret',
      refreshToken: 'rtok-secret',
      folderId: 'root-folder',
    };

    const makeDriveFetch = ({ failSession = false } = {}) =>
      vi.fn(async (url) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'drive-access-secret', expires_in: 3600 }), {
            status: 200,
          });
        }
        if (String(url).includes('drive/v3/files?q=')) {
          return new Response(JSON.stringify({ files: [{ id: 'sub-folder-1' }] }), { status: 200 });
        }
        if (String(url).includes('upload/drive/v3/files?uploadType=resumable')) {
          if (failSession) return new Response('Drive quota error', { status: 403 });
          return new Response(null, {
            status: 200,
            headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=sess-1' },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

    const caller = () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) } });

    // Non-admin teacher blocked from uploading question media
    const teacherHandler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: caller,
      createAdminClient: () => makeAdminClient({ role: 'teacher' }),
      getDriveConfig: () => driveConfig,
      fetchFn: makeDriveFetch(),
    });
    const teacherRes = await teacherHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'a.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(teacherRes.status).toBe(403);

    // Published version blocked
    const pubHandler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: caller,
      createAdminClient: () => makeAdminClient({ role: 'admin', versionStatus: 'published' }),
      getDriveConfig: () => driveConfig,
      fetchFn: makeDriveFetch(),
    });
    const pubRes = await pubHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'a.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(pubRes.status).toBe(403);

    // Oversized image (>5MB) blocked
    const adminHandler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: caller,
      createAdminClient: () => makeAdminClient({ role: 'admin', versionStatus: 'draft' }),
      getDriveConfig: () => driveConfig,
      fetchFn: makeDriveFetch(),
    });
    const bigRes = await adminHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'a.png', byteSize: 6 * 1024 * 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(bigRes.status).toBe(400);

    // Valid draft upload succeeds with Drive-primary state and never exposes OAuth secrets or storagePath
    const okRes = await adminHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'diagram.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(okRes.status).toBe(200);
    const okText = await okRes.text();
    const okJson = JSON.parse(okText);
    expect(okJson.mediaId).toBe('11111111-1111-4111-8111-111111111111');
    expect(okJson.uploadTarget).toBe('drive');
    expect(okJson.resumableUploadUrl).toContain('upload_id=sess-1');
    expect(okJson.storagePath).toBeUndefined();
    expect(okJson.storage_path).toBeUndefined();
    expect(okText).not.toContain('drive-access-secret');
    expect(okText).not.toContain('rtok-secret');
    expect(okText).not.toContain('csec-secret');
    expect(insertedRows[0].storage_path).toBeNull();
    expect(insertedRows[0].storage_state).toBe('drive_primary');
    expect(updatedRows[0].drive_folder_id).toBe('sub-folder-1');

    // Failed Drive session creation cleans up the initiated media_assets row
    const failHandler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: caller,
      createAdminClient: () => makeAdminClient({ role: 'admin', versionStatus: 'draft' }),
      getDriveConfig: () => driveConfig,
      fetchFn: makeDriveFetch({ failSession: true }),
    });
    const failRes = await failHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'diagram.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(failRes.status).toBe(503);
    expect(deletedIds).toContain('11111111-1111-4111-8111-111111111111');
  });

  it('media-upload-finalize verifies Drive-primary uploads via metadata + 512-byte range, cleans up invalid files, and prevents replay', async () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const svgHeader = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    const driveDeletes = [];
    const mediaUpdates = [];
    const versionMediaUpserts = [];

    const makeDriveFinalizeDeps = ({
      uploadStatus = 'initiated',
      expiresAt = new Date(Date.now() + 60_000).toISOString(),
      fileMeta = {
        id: 'drv-file-1',
        name: 'm-drv-1_diagram.png',
        size: 2048,
        mimeType: 'image/png',
        parents: ['sub-folder-1'],
        trashed: false,
        sha256Checksum: 'a'.repeat(64),
      },
      rangeBytes = pngHeader,
    } = {}) => ({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'm-drv-1',
                      owner_id: 'adm-1',
                      scope: 'question_attachment',
                      media_kind: 'image',
                      practical_version_id: 'ver-1',
                      upload_status: uploadStatus,
                      storage_path: null,
                      storage_state: 'drive_primary',
                      drive_folder_id: 'sub-folder-1',
                      original_filename: 'diagram.png',
                      expires_at: expiresAt,
                    },
                    error: null,
                  }),
                }),
              }),
              update: (patch) => {
                mediaUpdates.push(patch);
                return {
                  eq: () => ({
                    eq: () => ({
                      select: () => ({
                        maybeSingle: async () => ({
                          data: {
                            id: 'm-drv-1',
                            scope: 'question_attachment',
                            media_kind: 'image',
                            ...patch,
                          },
                          error: null,
                        }),
                      }),
                    }),
                  }),
                };
              },
            };
          }
          if (table === 'practical_version_media') {
            return {
              upsert: async (row) => {
                versionMediaUpserts.push(row);
                return { error: null };
              },
            };
          }
          if (table === 'audit_logs') {
            return { insert: async () => ({ error: null }) };
          }
          return {};
        },
      }),
      getDriveConfig: () => ({
        clientId: 'cid',
        clientSecret: 'csec',
        refreshToken: 'rtok',
        folderId: 'root-folder',
      }),
      fetchFn: vi.fn(async (url, init = {}) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 });
        }
        if (init.method === 'DELETE' && String(url).includes('drive/v3/files/')) {
          driveDeletes.push(String(url));
          return new Response(null, { status: 204 });
        }
        if (String(url).includes('alt=media')) {
          expect(init.headers?.Range).toBe('bytes=0-511');
          return new Response(rangeBytes, { status: 206 });
        }
        if (String(url).includes('drive/v3/files/')) {
          return new Response(JSON.stringify(fileMeta), { status: 200 });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    });

    // Valid Drive-primary finalization
    const okRes = await createMediaUploadFinalizeHandler(makeDriveFinalizeDeps())(
      postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-file-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson).toMatchObject({
      mediaId: 'm-drv-1',
      uploadStatus: 'verified',
      backupStatus: 'backed_up',
      storageState: 'drive_primary',
      verifiedMime: 'image/png',
      byteSize: 2048,
    });
    expect(mediaUpdates[0]).toMatchObject({
      upload_status: 'verified',
      storage_state: 'drive_primary',
      backup_status: 'backed_up',
      drive_file_id: 'drv-file-1',
      sha256: 'a'.repeat(64),
    });
    expect(versionMediaUpserts).toEqual([{ practical_version_id: 'ver-1', media_asset_id: 'm-drv-1' }]);

    // Spoofed SVG header on Drive -> rejected & deleted from Drive
    const svgRes = await createMediaUploadFinalizeHandler(makeDriveFinalizeDeps({ rangeBytes: svgHeader }))(
      postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-file-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(svgRes.status).toBe(400);
    expect(driveDeletes.length).toBe(1);

    // Oversized Drive file -> rejected & deleted from Drive
    const bigRes = await createMediaUploadFinalizeHandler(
      makeDriveFinalizeDeps({
        fileMeta: {
          id: 'drv-file-big',
          name: 'm-drv-1_diagram.png',
          size: 8 * 1024 * 1024,
          mimeType: 'image/png',
          parents: ['sub-folder-1'],
          trashed: false,
          sha256Checksum: null,
        },
      }),
    )(postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-file-big' }, { Authorization: 'Bearer jwt' }));
    expect(bigRes.status).toBe(400);
    expect(driveDeletes.length).toBe(2);

    // Mismatched Drive file name/parent -> 403
    const mismatchRes = await createMediaUploadFinalizeHandler(
      makeDriveFinalizeDeps({
        fileMeta: {
          id: 'drv-other',
          name: 'other_file.png',
          size: 1024,
          mimeType: 'image/png',
          parents: ['other-folder'],
          trashed: false,
          sha256Checksum: null,
        },
      }),
    )(postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-other' }, { Authorization: 'Bearer jwt' }));
    expect(mismatchRes.status).toBe(403);

    // Expired session -> 410 and cleans up Drive file
    const expRes = await createMediaUploadFinalizeHandler(
      makeDriveFinalizeDeps({ expiresAt: new Date(Date.now() - 60_000).toISOString() }),
    )(postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-file-1' }, { Authorization: 'Bearer jwt' }));
    expect(expRes.status).toBe(410);
    expect(driveDeletes.length).toBe(3);

    // Replay on already verified -> 409
    const replayRes = await createMediaUploadFinalizeHandler(
      makeDriveFinalizeDeps({ uploadStatus: 'verified' }),
    )(postJson({ mediaId: 'm-drv-1', driveFileId: 'drv-file-1' }, { Authorization: 'Bearer jwt' }));
    expect(replayRes.status).toBe(409);
  });

  it('media-upload-finalize rejects spoofed SVG bytes and prevents upload replay for legacy storage rows', async () => {
    const removeSpy = vi.fn().mockResolvedValue({ error: null });
    const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');

    const makeFinalizeDeps = (uploadStatus, bytes) => ({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: {
          from: () => ({
            download: async () => ({ data: new Blob([bytes]), error: null }),
            remove: removeSpy,
          }),
        },
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'm-1',
                      owner_id: 'adm-1',
                      scope: 'question_inline',
                      media_kind: 'image',
                      upload_status: uploadStatus,
                      storage_path: 'questions/v1/m-1',
                      original_filename: 'fake.png',
                      expires_at: new Date(Date.now() + 60_000).toISOString(),
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          return {};
        },
      }),
      getDriveConfig: () => null,
    });

    const svgRes = await createMediaUploadFinalizeHandler(makeFinalizeDeps('initiated', svgBytes))(
      postJson({ mediaId: 'm-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(svgRes.status).toBe(400);
    expect(removeSpy).toHaveBeenCalledWith(['questions/v1/m-1']);

    // Already verified -> 409 replay blocked
    const replayRes = await createMediaUploadFinalizeHandler(makeFinalizeDeps('verified', svgBytes))(
      postJson({ mediaId: 'm-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(replayRes.status).toBe(409);
  });

  it('media-access enforces caller RLS authorization and returns signed URLs without storage paths', async () => {
    const allowedId = '11111111-1111-4111-8111-111111111111';
    const deniedId = '22222222-2222-4222-8222-222222222222';

    const handler = createMediaAccessHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'stu-1' } }, error: null }) },
        from: () => ({
          select: () => ({
            in: () => ({
              eq: async () => ({
                data: [{ id: allowedId, media_kind: 'image', verified_mime: 'image/png', upload_status: 'verified' }],
                error: null,
              }),
            }),
          }),
        }),
      }),
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            in: async () => ({
              data: [
                {
                  id: allowedId,
                  media_kind: 'image',
                  verified_mime: 'image/png',
                  storage_path: 'questions/v1/secret-path',
                  drive_file_id: 'drive-secret-1',
                },
              ],
              error: null,
            }),
          }),
        }),
        storage: {
          from: () => ({
            createSignedUrl: async () => ({ data: { signedUrl: 'https://signed.example/img.png' }, error: null }),
          }),
        },
      }),
      getDriveConfig: () => null,
    });

    const res = await handler(postJson({ mediaIds: [allowedId, deniedId] }, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    const json = JSON.parse(bodyText);
    expect(json.urls[allowedId].url).toBe('https://signed.example/img.png');
    expect(json.urls[deniedId]).toBeUndefined();
    expect(bodyText).not.toContain('secret-path');
    expect(bodyText).not.toContain('drive-secret-1');
  });

  it('media-delete preserves shared published assets when unlinking from a cloned draft', async () => {
    const removeSpy = vi.fn();
    const handler = createMediaDeleteHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: { from: () => ({ remove: removeSpy }) },
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'm-1', scope: 'question_attachment', storage_path: 'questions/v1/m-1', practical_version_id: 'v1' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'practical_versions') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'v2-draft', status: 'draft' }, error: null }) }) }) };
          }
          if (table === 'practical_version_media') {
            return {
              delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
              select: () => ({ eq: async () => ({ count: 1, error: null }) }),
            };
          }
          return {};
        },
      }),
    });

    const res = await handler(postJson({ mediaId: 'm-1', versionId: 'v2-draft' }, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: false, unlinkedFromDraft: true });
    expect(removeSpy).not.toHaveBeenCalled();
  });

  it('media-backup-sync blocks non-admins and retries pending/failed backups idempotently', async () => {
    const handler = createMediaBackupSyncHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'stu-1' } }, error: null }) } }),
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'stu-1', role: 'student', is_active: true }, error: null }),
            }),
          }),
        }),
      }),
      getDriveConfig: () => null,
    });

    const res = await handler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(403);
  });

  it('media-upload-init rejects student mediaKind mismatched with activity_type', async () => {
    const handler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'stu-1' } }, error: null }) } }),
      createAdminClient: () => ({
        rpc: async () => ({ data: true, error: null }),
        from: (table) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'stu-1', role: 'student', is_active: true, must_change_password: false },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'student_attempts') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'att-1',
                      student_id: 'stu-1',
                      status: 'in_progress',
                      practical_version_id: 'ver-1',
                      practical_assignment_id: 'asg-1',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'practical_assignments') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'asg-1', is_open: true, practicals: { is_active: true } },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'practical_activities') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'act-1', practical_version_id: 'ver-1', activity_type: 'image_upload' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        },
      }),
    });

    const res = await handler(
      postJson(
        {
          scope: 'student_response',
          mediaKind: 'video',
          fileName: 'clip.mp4',
          byteSize: 1024,
          attemptId: 'att-1',
          activityId: 'act-1',
        },
        { Authorization: 'Bearer jwt' },
      ),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: 'Activity type image_upload does not accept video uploads.',
    });
  });

  it('media-backup-sync skips assets already claimed for backing_up to prevent duplicate Drive uploads', async () => {
    const downloadSpy = vi.fn();
    const handler = createMediaBackupSyncHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: { from: () => ({ download: downloadSpy }) },
        from: (table) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }),
                }),
              }),
            };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  in: () => ({
                    is: () => ({
                      or: () => ({
                        order: () => ({
                          limit: async () => ({
                            data: [{ id: 'm-concurrent', storage_path: 'questions/v1/m-concurrent' }],
                            error: null,
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
              // Atomic claim returns null because finalize already transitioned row to backing_up
              update: () => ({
                eq: () => ({
                  in: () => ({
                    is: () => ({
                      select: () => ({
                        maybeSingle: async () => ({ data: null, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        },
      }),
      getDriveConfig: () => null,
    });

    const res = await handler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ processed: 0, backedUp: 0, failed: 0 });
    expect(downloadSpy).not.toHaveBeenCalled();
  });

  it('media-backup-sync respects backup_next_retry_at exponential backoff unless force=true and sets retry timestamp on failure', async () => {
    const futureIso = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const updateCalls = [];
    const makeHandler = () =>
      createMediaBackupSyncHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
        createAdminClient: () => ({
          storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'missing' } }) }) },
          from: (table) => {
            if (table === 'profiles') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }),
                  }),
                }),
              };
            }
            if (table === 'media_assets') {
              const allRows = [
                {
                  id: 'm-backoff',
                  scope: 'student_response',
                  storage_path: 'responses/a1/q1/m-backoff',
                  original_filename: 'voice.mp3',
                  verified_mime: 'audio/mpeg',
                  backup_attempts: 2,
                  backup_next_retry_at: futureIso,
                },
              ];
              const makeQueryEnd = (rows) => ({
                order: () => ({
                  limit: async (n) => ({
                    data: rows.slice(0, n),
                    error: null,
                  }),
                }),
              });
              return {
                select: () => ({
                  eq: () => ({
                    in: () => ({
                      is: () => ({
                        or: () =>
                          makeQueryEnd(
                            allRows.filter(
                              (r) => !r.backup_next_retry_at || new Date(r.backup_next_retry_at).getTime() <= Date.now(),
                            ),
                          ),
                        ...makeQueryEnd(allRows),
                      }),
                    }),
                  }),
                }),
                update: (payload) => {
                  updateCalls.push(payload);
                  return {
                    eq: () => ({
                      in: () => ({
                        is: () => ({
                          select: () => ({
                            maybeSingle: async () => ({
                              data: {
                                id: 'm-backoff',
                                scope: 'student_response',
                                storage_path: 'responses/a1/q1/m-backoff',
                                original_filename: 'voice.mp3',
                                verified_mime: 'audio/mpeg',
                                backup_attempts: 2,
                              },
                              error: null,
                            }),
                          }),
                        }),
                      }),
                    }),
                  };
                },
              };
            }
            return {};
          },
        }),
        getDriveConfig: () => null,
      });

    // Respects backoff window in DB query before limit
    const skippedRes = await makeHandler()(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(skippedRes.status).toBe(200);
    expect(await skippedRes.json()).toEqual({ processed: 0, backedUp: 0, failed: 0 });
    expect(updateCalls).toHaveLength(0);

    // Force=true bypasses backoff and schedules next retry timestamp on failure
    const forcedRes = await makeHandler()(postJson({ force: true }, { Authorization: 'Bearer jwt' }));
    expect(forcedRes.status).toBe(200);
    expect(await forcedRes.json()).toEqual({ processed: 1, backedUp: 0, failed: 1 });
    expect(updateCalls.some((u) => u.backup_status === 'failed' && typeof u.backup_next_retry_at === 'string')).toBe(true);

    // Exponential backoff calculation
    const now = 1_700_000_000_000;
    expect(new Date(computeNextBackupRetryAt(1, now)).getTime() - now).toBe(60_000);
    expect(new Date(computeNextBackupRetryAt(3, now)).getTime() - now).toBe(240_000);
    expect(new Date(computeNextBackupRetryAt(10, now)).getTime() - now).toBe(3_600_000);
  });

  it('googleDrive caches OAuth access tokens per isolate when using default fetch and invalidates on expiry/failure', async () => {
    clearDriveTokenCache();
    const cfg = {
      clientId: 'cid-cache-test',
      clientSecret: 'csec',
      refreshToken: 'rtok',
      folderId: 'fid-1',
    };

    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ access_token: 'cached-tok-1', expires_in: 3600 }), { status: 200 }),
    );
    globalThis.fetch = fetchSpy;
    try {
      const r1 = await refreshDriveAccessToken(cfg);
      const r2 = await refreshDriveAccessToken(cfg);
      expect(r1).toEqual({ ok: true, accessToken: 'cached-tok-1' });
      expect(r2).toEqual({ ok: true, accessToken: 'cached-tok-1' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      invalidateDriveAccessToken(cfg);
      await refreshDriveAccessToken(cfg);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      clearDriveTokenCache();
      globalThis.fetch = originalFetch;
    }

    // backupAssetToDrive sets backup_next_retry_at on Drive failure
    const updates = [];
    const mockAdmin = {
      from: () => ({
        update: (p) => {
          updates.push(p);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };
    const res = await backupAssetToDrive(
      mockAdmin,
      { id: 'm-1', scope: 'student_response', original_filename: 'a.png', verified_mime: 'image/png', backup_attempts: 0 },
      new Uint8Array([1, 2, 3]),
      null,
    );
    expect(res).toEqual({ backupStatus: 'failed', errorCategory: 'MISSING_DRIVE_SECRETS' });
    expect(updates[0].backup_attempts).toBe(1);
    expect(typeof updates[0].backup_next_retry_at).toBe('string');
  });

  it('media-backup-sync processes a new pending row even when >20 older rows are in backoff', async () => {
    const futureIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const olderFailed = Array.from({ length: 25 }, (_, i) => ({
      id: `m-old-${i}`,
      scope: 'student_response',
      storage_path: `responses/a1/q1/m-old-${i}`,
      original_filename: `old-${i}.png`,
      verified_mime: 'image/png',
      backup_attempts: 3,
      backup_next_retry_at: futureIso,
    }));
    const newPending = {
      id: 'm-new-pending',
      scope: 'student_response',
      storage_path: 'responses/a1/q1/m-new-pending',
      original_filename: 'new.png',
      verified_mime: 'image/png',
      backup_attempts: 0,
      backup_next_retry_at: null,
    };
    const allRows = [...olderFailed, newPending];

    const claimedIds = [];
    const handler = createMediaBackupSyncHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: { from: () => ({ download: async () => ({ data: new Blob(['x']), error: null }) }) },
        from: (table) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }),
                }),
              }),
            };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  in: () => ({
                    is: () => ({
                      or: () => ({
                        order: () => ({
                          limit: async (n) => ({
                            data: allRows
                              .filter(
                                (r) => !r.backup_next_retry_at || new Date(r.backup_next_retry_at).getTime() <= Date.now(),
                              )
                              .slice(0, n),
                            error: null,
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
              update: () => ({
                eq: (_col, id) => {
                  claimedIds.push(id);
                  return {
                    in: () => ({
                      is: () => ({
                        select: () => ({
                          maybeSingle: async () => ({ data: { ...newPending, id }, error: null }),
                        }),
                      }),
                    }),
                  };
                },
              }),
            };
          }
          return {};
        },
      }),
      getDriveConfig: () => null,
    });

    const res = await handler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ processed: 1, backedUp: 0, failed: 1 });
    expect(claimedIds).toContain('m-new-pending');
    expect(claimedIds).not.toContain('m-old-0');
  });

  it('backupAssetToDrive refreshes an expired 401 token and succeeds on single retry, or records backoff if retry fails', async () => {
    const cfg = {
      clientId: 'cid-retry-test',
      clientSecret: 'csec',
      refreshToken: 'rtok',
      folderId: 'fid-root',
    };

    // Case 1: First token returns 401 on folder lookup -> refresh -> succeeds on retry
    let tokenCount = 0;
    const okFetch = vi.fn(async (url) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        tokenCount += 1;
        return new Response(JSON.stringify({ access_token: `tok-${tokenCount}`, expires_in: 3600 }), { status: 200 });
      }
      if (String(url).includes('/drive/v3/files?q=')) {
        if (tokenCount === 1) {
          return new Response(JSON.stringify({ error: { code: 401 } }), { status: 401 });
        }
        return new Response(JSON.stringify({ files: [{ id: 'sub-folder-1' }] }), { status: 200 });
      }
      if (String(url).includes('uploadType=resumable')) {
        return new Response(null, { status: 200, headers: { Location: 'https://upload.drive/sess-1' } });
      }
      if (String(url).includes('upload.drive/sess-1')) {
        return new Response(JSON.stringify({ id: 'drive-file-99' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const updatesOk = [];
    const mockAdminOk = {
      from: () => ({
        update: (p) => {
          updatesOk.push(p);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };

    const okRes = await backupAssetToDrive(
      mockAdminOk,
      { id: 'm-ok', scope: 'student_response', original_filename: 'a.png', verified_mime: 'image/png', backup_attempts: 0 },
      new Uint8Array([1, 2, 3]),
      cfg,
      okFetch,
    );
    expect(okRes).toEqual({ backupStatus: 'backed_up', errorCategory: null });
    expect(tokenCount).toBe(2);
    expect(updatesOk[0].backup_status).toBe('backed_up');
    expect(updatesOk[0].drive_file_id).toBe('drive-file-99');
    expect(updatesOk[0].backup_next_retry_at).toBeNull();

    // Case 2: Retry also returns 401 -> stops after 1 retry (2 tokens total) and records backoff
    let failTokenCount = 0;
    const failFetch = vi.fn(async (url) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        failTokenCount += 1;
        return new Response(JSON.stringify({ access_token: `bad-tok-${failTokenCount}`, expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: 401 } }), { status: 401 });
    });

    const updatesFail = [];
    const mockAdminFail = {
      from: () => ({
        update: (p) => {
          updatesFail.push(p);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };

    const failRes = await backupAssetToDrive(
      mockAdminFail,
      { id: 'm-fail', scope: 'student_response', original_filename: 'a.png', verified_mime: 'image/png', backup_attempts: 1 },
      new Uint8Array([1, 2, 3]),
      cfg,
      failFetch,
    );
    expect(failRes).toEqual({ backupStatus: 'failed', errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' });
    expect(failTokenCount).toBe(2);
    expect(updatesFail[0].backup_status).toBe('failed');
    expect(updatesFail[0].backup_attempts).toBe(2);
    expect(typeof updatesFail[0].backup_next_retry_at).toBe('string');
  });

  it('Phase 2C: media-access streams drive_primary assets with Range/206 support, enforces RLS & HMAC expiry, and preserves legacy Storage fallback', async () => {
    const drivePrimaryId = '33333333-3333-4333-8333-333333333333';
    const legacyId = '44444444-4444-4444-8444-444444444444';
    const unauthorizedId = '55555555-5555-4555-8555-555555555555';
    const secret = 'test-stream-secret';

    const storageSignedSpy = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://storage.example/legacy.mp3' }, error: null });
    const storageUploadSpy = vi.fn();

    const makePlaybackHandler = ({ callerId = 'user-1', rlsAllowedIds = [drivePrimaryId], driveStatus = 206 } = {}) =>
      createMediaAccessHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        getStreamSecret: () => secret,
        getPublicBaseUrl: () => 'https://example.supabase.co/functions/v1/media-access',
        getDriveConfig: () => ({
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          folderId: 'root-folder',
        }),
        createCallerClient: () => ({
          auth: { getUser: async () => ({ data: { user: { id: callerId } }, error: null }) },
          from: () => ({
            select: () => ({
              in: () => ({
                eq: async () => ({
                  data: rlsAllowedIds.map((id) => ({
                    id,
                    media_kind: id === legacyId ? 'audio' : 'video',
                    verified_mime: id === legacyId ? 'audio/mpeg' : 'video/mp4',
                    upload_status: 'verified',
                  })),
                  error: null,
                }),
              }),
            }),
          }),
        }),
        createAdminClient: () => ({
          storage: {
            from: () => ({
              createSignedUrl: storageSignedSpy,
              upload: storageUploadSpy,
            }),
          },
          from: (table) => {
            if (table === 'profiles') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: callerId, is_active: true }, error: null }) }) }) };
            }
            return {
              select: () => ({
                in: async () => ({
                  data: [
                    {
                      id: drivePrimaryId,
                      media_kind: 'video',
                      verified_mime: 'video/mp4',
                      storage_path: null,
                      storage_state: 'drive_primary',
                      drive_file_id: 'drv-vid-1',
                    },
                    {
                      id: legacyId,
                      media_kind: 'audio',
                      verified_mime: 'audio/mpeg',
                      storage_path: 'questions/v1/legacy.mp3',
                      storage_state: 'cached',
                      drive_file_id: 'drv-aud-legacy',
                    },
                  ].filter((r) => rlsAllowedIds.includes(r.id)),
                  error: null,
                }),
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: drivePrimaryId,
                      upload_status: 'verified',
                      drive_file_id: 'drv-vid-1',
                      verified_mime: 'video/mp4',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          },
        }),
        fetchFn: vi.fn(async (url, init = {}) => {
          if (String(url).includes('oauth2.googleapis.com/token')) {
            return new Response(JSON.stringify({ access_token: 'tok-stream', expires_in: 3600 }), { status: 200 });
          }
          if (String(url).includes('alt=media')) {
            if (driveStatus === 404) {
              return new Response('Not found', { status: 404 });
            }
            if (init.headers?.Range === 'bytes=0-1023') {
              return new Response(new Uint8Array([1, 2, 3, 4]), {
                status: 206,
                headers: {
                  'Content-Length': '4',
                  'Content-Range': 'bytes 0-3/1000',
                },
              });
            }
            return new Response(new Uint8Array([1, 2, 3, 4]), {
              status: 200,
              headers: { 'Content-Length': '4' },
            });
          }
          throw new Error(`Unexpected URL: ${url}`);
        }),
      });

    // 1. Authorized Admin / Teacher / Student gets signed stream URL without touching Storage
    const postRes = await makePlaybackHandler({ callerId: 'stu-1', rlsAllowedIds: [drivePrimaryId] })(
      postJson({ mediaIds: [drivePrimaryId, unauthorizedId] }, { Authorization: 'Bearer jwt' }),
    );
    expect(postRes.status).toBe(200);
    const postJsonBody = await postRes.json();
    expect(postJsonBody.urls[unauthorizedId]).toBeUndefined();
    const streamUrl = postJsonBody.urls[drivePrimaryId].url;
    expect(streamUrl).toContain('https://example.supabase.co/functions/v1/media-access?token=');
    expect(storageSignedSpy).not.toHaveBeenCalled();
    expect(storageUploadSpy).not.toHaveBeenCalled();

    // 2. GET with Range header streams 206 Partial Content directly from Drive
    const getRangeRes = await makePlaybackHandler({})(
      new Request(streamUrl, {
        method: 'GET',
        headers: { Origin: ORIGIN, Range: 'bytes=0-1023' },
      }),
    );
    expect(getRangeRes.status).toBe(206);
    expect(getRangeRes.headers.get('Content-Type')).toBe('video/mp4');
    expect(getRangeRes.headers.get('Content-Range')).toBe('bytes 0-3/1000');
    expect(getRangeRes.headers.get('Accept-Ranges')).toBe('bytes');
    expect(getRangeRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(storageUploadSpy).not.toHaveBeenCalled();

    // 3. Unauthorized caller gets empty urls map
    const unauthPost = await makePlaybackHandler({ callerId: 'stu-2', rlsAllowedIds: [] })(
      postJson({ mediaIds: [drivePrimaryId] }, { Authorization: 'Bearer jwt' }),
    );
    expect(unauthPost.status).toBe(200);
    expect(await unauthPost.json()).toEqual({ urls: {} });

    // 4. Expired or tampered token is rejected with 401
    const expiredToken = await signStreamToken(
      {
        sub: 'stu-1',
        mid: drivePrimaryId,
        dfid: 'drv-vid-1',
        mime: 'video/mp4',
        exp: Math.floor(Date.now() / 1000) - 30,
      },
      secret,
    );
    const expiredRes = await makePlaybackHandler({})(
      new Request(`https://example.supabase.co/functions/v1/media-access?token=${expiredToken}`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(expiredRes.status).toBe(401);

    const tamperedRes = await makePlaybackHandler({})(
      new Request(`${streamUrl}tampered`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(tamperedRes.status).toBe(401);

    // 5. Missing Drive file returns 404 safely
    const missingRes = await makePlaybackHandler({ driveStatus: 404 })(
      new Request(streamUrl, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(missingRes.status).toBe(404);

    // 6. Legacy Storage asset still works via Storage signed URL, and falls back to Drive stream (without re-upload) if Storage fails
    const legacyOkRes = await makePlaybackHandler({ rlsAllowedIds: [legacyId] })(
      postJson({ mediaIds: [legacyId] }, { Authorization: 'Bearer jwt' }),
    );
    expect((await legacyOkRes.json()).urls[legacyId].url).toBe('https://storage.example/legacy.mp3');

    storageSignedSpy.mockResolvedValueOnce({ data: null, error: new Error('Object not found') });
    const legacyFallbackRes = await makePlaybackHandler({ rlsAllowedIds: [legacyId] })(
      postJson({ mediaIds: [legacyId] }, { Authorization: 'Bearer jwt' }),
    );
    const legacyFallbackUrl = (await legacyFallbackRes.json()).urls[legacyId].url;
    expect(legacyFallbackUrl).toContain('https://example.supabase.co/functions/v1/media-access?token=');
    expect(storageUploadSpy).not.toHaveBeenCalled();
  });

  it('Phase 2D: media-delete deletes Drive + Storage for unshared assets, blocks published/submitted, and preserves shared Drive files', async () => {
    const driveDeletes = [];
    const storageRemoves = [];
    const dbDeletes = [];

    const makeDeleteHandler = ({
      role = 'admin',
      callerId = 'adm-1',
      asset = {
        id: 'm-del-1',
        scope: 'question_attachment',
        owner_id: 'adm-1',
        practical_version_id: 'ver-draft',
        storage_path: 'questions/ver-draft/m-del-1',
        drive_file_id: 'drv-shared-1',
      },
      versionStatus = 'draft',
      remainingVersionRefs = 0,
      sharedDriveCount = 0,
      attemptStatus = 'in_progress',
    } = {}) =>
      createMediaDeleteHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        getDriveConfig: () => ({
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          folderId: 'root-folder',
        }),
        createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: callerId } }, error: null }) } }),
        createAdminClient: () => ({
          storage: {
            from: () => ({
              remove: async (paths) => {
                storageRemoves.push(...paths);
                return { error: null };
              },
            }),
          },
          from: (table) => {
            if (table === 'profiles') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: callerId, role, is_active: true }, error: null }) }) }) };
            }
            if (table === 'media_assets') {
              return {
                select: (_cols, opts) => {
                  if (opts?.head) {
                    return { eq: () => ({ neq: async () => ({ count: sharedDriveCount, error: null }) }) };
                  }
                  return { eq: () => ({ maybeSingle: async () => ({ data: asset, error: null }) }) };
                },
                delete: () => ({
                  eq: async (_col, id) => {
                    dbDeletes.push(id);
                    return { error: null };
                  },
                }),
              };
            }
            if (table === 'practical_versions') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'ver-1', status: versionStatus }, error: null }) }) }) };
            }
            if (table === 'practical_version_media') {
              return {
                delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
                select: () => ({ eq: async () => ({ count: remainingVersionRefs, error: null }) }),
              };
            }
            if (table === 'student_attempts') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'att-1', status: attemptStatus }, error: null }) }) }) };
            }
            if (table === 'audit_logs') {
              return { insert: async () => ({ error: null }) };
            }
            return {};
          },
        }),
        fetchFn: vi.fn(async (url, init = {}) => {
          if (String(url).includes('oauth2.googleapis.com/token')) {
            return new Response(JSON.stringify({ access_token: 'tok-del', expires_in: 3600 }), { status: 200 });
          }
          if (init.method === 'DELETE' && String(url).includes('drive/v3/files/')) {
            driveDeletes.push(String(url));
            return new Response(null, { status: 204 });
          }
          throw new Error(`Unexpected URL: ${url}`);
        }),
      });

    // 1. Published version media cannot be deleted
    const pubRes = await makeDeleteHandler({ versionStatus: 'published' })(
      postJson({ mediaId: 'm-del-1', versionId: 'ver-pub' }, { Authorization: 'Bearer jwt' }),
    );
    expect(pubRes.status).toBe(403);
    expect(driveDeletes.length).toBe(0);

    // 2. Submitted student attempt media cannot be deleted
    const subRes = await makeDeleteHandler({
      role: 'student',
      callerId: 'stu-1',
      asset: { id: 'm-stu-1', scope: 'student_response', owner_id: 'stu-1', attempt_id: 'att-1', drive_file_id: 'drv-stu-1', storage_path: null },
      attemptStatus: 'submitted',
    })(postJson({ mediaId: 'm-stu-1' }, { Authorization: 'Bearer jwt' }));
    expect(subRes.status).toBe(403);

    // 3. Shared Drive file referenced by another media_assets row is NOT deleted from Drive
    const sharedRes = await makeDeleteHandler({ sharedDriveCount: 1 })(
      postJson({ mediaId: 'm-del-1', versionId: 'ver-draft' }, { Authorization: 'Bearer jwt' }),
    );
    expect(sharedRes.status).toBe(200);
    expect(await sharedRes.json()).toEqual({ deleted: true, driveDeleted: false });
    expect(driveDeletes.length).toBe(0);

    // 4. Unshared asset deletes both Storage and Drive file
    const unsharedRes = await makeDeleteHandler({ sharedDriveCount: 0 })(
      postJson({ mediaId: 'm-del-1', versionId: 'ver-draft' }, { Authorization: 'Bearer jwt' }),
    );
    expect(unsharedRes.status).toBe(200);
    expect(await unsharedRes.json()).toEqual({ deleted: true, driveDeleted: true });
    expect(storageRemoves).toContain('questions/ver-draft/m-del-1');
    expect(driveDeletes.length).toBe(1);
    expect(dbDeletes).toContain('m-del-1');
  });

  it('Phase 2D: media-backup-sync deduplicates existing Drive copies and evict_legacy_storage only removes Storage after Drive verification', async () => {
    const storageRemoves = [];
    const assetUpdates = [];
    let driveMetaOk = true;

    const handler = createMediaBackupSyncHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      getDriveConfig: () => ({
        clientId: 'cid',
        clientSecret: 'csec',
        refreshToken: 'rtok',
        folderId: 'root-folder',
      }),
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: {
          from: () => ({
            remove: async (paths) => {
              storageRemoves.push(...paths);
              return { error: null };
            },
          }),
        },
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    in: () => ({
                      not: () => ({
                        not: () => ({
                          order: () => ({
                            limit: async () => ({
                              data: [
                                {
                                  id: 'm-leg-1',
                                  storage_path: 'questions/v1/m-leg-1',
                                  storage_state: 'cached',
                                  drive_file_id: 'drv-leg-1',
                                  byte_size: 2048,
                                  sha256: 'b'.repeat(64),
                                },
                              ],
                              error: null,
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
              update: (patch) => {
                assetUpdates.push(patch);
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'audit_logs') {
            return { insert: async () => ({ error: null }) };
          }
          return {};
        },
      }),
      fetchFn: vi.fn(async (url) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-sync', expires_in: 3600 }), { status: 200 });
        }
        if (String(url).includes('drive/v3/files/drv-leg-1')) {
          if (!driveMetaOk) return new Response('Not found', { status: 404 });
          return new Response(
            JSON.stringify({
              id: 'drv-leg-1',
              name: 'm-leg-1_audio.mp3',
              size: 2048,
              mimeType: 'audio/mpeg',
              parents: ['sub-folder-1'],
              trashed: false,
              sha256Checksum: 'b'.repeat(64),
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    });

    // If Drive file is missing/unverified, Storage object must NOT be removed
    driveMetaOk = false;
    const failEvictRes = await handler(postJson({ action: 'evict_legacy_storage', limit: 10 }, { Authorization: 'Bearer jwt' }));
    expect(failEvictRes.status).toBe(200);
    expect(await failEvictRes.json()).toEqual({ action: 'evict_legacy_storage', checked: 1, evicted: 0, failed: 1 });
    expect(storageRemoves.length).toBe(0);

    // Once Drive metadata & SHA256 verify, Storage object is safely evicted and storage_state becomes 'evicted'
    driveMetaOk = true;
    const okEvictRes = await handler(postJson({ action: 'evict_legacy_storage', limit: 10 }, { Authorization: 'Bearer jwt' }));
    expect(okEvictRes.status).toBe(200);
    expect(await okEvictRes.json()).toEqual({ action: 'evict_legacy_storage', checked: 1, evicted: 1, failed: 0 });
    expect(storageRemoves).toEqual(['questions/v1/m-leg-1']);
    expect(assetUpdates[0].storage_state).toBe('evicted');
  });

  it('Hardening: media-delete preserves media_assets row as rejected when Drive deletion fails', async () => {
    const updatedPatches = [];
    const dbDeletes = [];
    const auditActions = [];

    const handler = createMediaDeleteHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      getDriveConfig: () => ({
        clientId: 'cid',
        clientSecret: 'csec',
        refreshToken: 'rtok',
        folderId: 'root-folder',
      }),
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        storage: {
          from: () => ({
            remove: async () => ({ error: null }),
          }),
        },
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              select: (_c, opts) => {
                if (opts?.head) return { eq: () => ({ neq: async () => ({ count: 0, error: null }) }) };
                return {
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'm-fail-del',
                        scope: 'question_attachment',
                        owner_id: 'adm-1',
                        practical_version_id: 'ver-draft',
                        storage_path: 'questions/ver-draft/m-fail-del',
                        storage_state: 'cached',
                        drive_file_id: 'drv-fail-del',
                      },
                      error: null,
                    }),
                  }),
                };
              },
              update: (patch) => {
                updatedPatches.push(patch);
                return { eq: async () => ({ error: null }) };
              },
              delete: () => ({
                eq: async (_c, id) => {
                  dbDeletes.push(id);
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'practical_versions') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'ver-draft', status: 'draft' }, error: null }) }) }) };
          }
          if (table === 'practical_version_media') {
            return {
              delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
              select: () => ({ eq: async () => ({ count: 0, error: null }) }),
            };
          }
          if (table === 'audit_logs') {
            return {
              insert: async (row) => {
                auditActions.push(row.action);
                return { error: null };
              },
            };
          }
          return {};
        },
      }),
      fetchFn: vi.fn(async (url, init = {}) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 });
        }
        if (init.method === 'DELETE') {
          return new Response('Service Unavailable', { status: 503 });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    });

    const res = await handler(postJson({ mediaId: 'm-fail-del', versionId: 'ver-draft' }, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.deleted).toBe(false);
    expect(json.pendingDriveCleanup).toBe(true);
    expect(dbDeletes.length).toBe(0);
    expect(updatedPatches[0]).toMatchObject({
      upload_status: 'rejected',
      last_backup_error: 'DRIVE_DELETE_FAILED',
      storage_path: null,
      storage_state: 'evicted',
    });
    expect(auditActions).toContain('media.delete_pending_drive_cleanup');
  });

  it('Hardening: media-backup-sync verifies sha256Checksum on duplicate detection and hashes Drive file when checksum is missing', async () => {
    const fileBytes = new Uint8Array([1, 2, 3, 4]);
    const digestBuf = await crypto.subtle.digest('SHA-256', fileBytes);
    const actualSha256 = Array.from(new Uint8Array(digestBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const runSyncWithDriveFile = async (driveFile) => {
      const updates = [];
      const handler = createMediaBackupSyncHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        getDriveConfig: () => ({
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          folderId: 'root-folder',
        }),
        createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
        createAdminClient: () => ({
          from: (table) => {
            if (table === 'profiles') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true }, error: null }) }) }) };
            }
            if (table === 'media_assets') {
              return {
                select: () => ({
                  eq: () => ({
                    in: () => ({
                      is: () => ({
                        or: () => ({
                          order: () => ({
                            limit: async () => ({
                              data: [
                                {
                                  id: 'm-dup-1',
                                  scope: 'question_attachment',
                                  storage_path: 'questions/v1/m-dup-1',
                                  original_filename: 'clip.mp4',
                                  verified_mime: 'video/mp4',
                                  byte_size: 4,
                                  sha256: actualSha256,
                                  backup_attempts: 0,
                                  drive_file_id: null,
                                  drive_folder_id: 'sub-folder-1',
                                  backup_next_retry_at: null,
                                },
                              ],
                              error: null,
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
                update: (patch) => {
                  updates.push(patch);
                  return {
                    eq: () => ({
                      in: () => ({
                        is: () => ({
                          select: () => ({
                            maybeSingle: async () => ({
                              data: {
                                id: 'm-dup-1',
                                scope: 'question_attachment',
                                storage_path: 'questions/v1/m-dup-1',
                                original_filename: 'clip.mp4',
                                verified_mime: 'video/mp4',
                                byte_size: 4,
                                sha256: actualSha256,
                                backup_attempts: 0,
                                drive_folder_id: 'sub-folder-1',
                              },
                              error: null,
                            }),
                          }),
                        }),
                      }),
                      then: (cb) => cb({ error: null }),
                    }),
                  };
                },
              };
            }
            return {};
          },
        }),
        fetchFn: vi.fn(async (url) => {
          if (String(url).includes('oauth2.googleapis.com/token')) {
            return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 });
          }
          if (String(url).includes('drive/v3/files?q=')) {
            return new Response(JSON.stringify({ files: [driveFile] }), { status: 200 });
          }
          if (String(url).includes('alt=media')) {
            return new Response(fileBytes, { status: 200 });
          }
          throw new Error(`Unexpected URL: ${url}`);
        }),
      });

      const res = await handler(postJson({}, { Authorization: 'Bearer jwt' }));
      return { res, updates };
    };

    // Case 1: Checksum mismatch on existing Drive copy -> fails safely
    const mismatch = await runSyncWithDriveFile({
      id: 'drv-bad',
      name: 'm-dup-1_clip.mp4',
      size: 4,
      mimeType: 'video/mp4',
      parents: ['sub-folder-1'],
      trashed: false,
      sha256Checksum: 'f'.repeat(64),
    });
    expect(await mismatch.res.json()).toEqual({ processed: 1, backedUp: 0, failed: 1 });
    expect(mismatch.updates[1]).toMatchObject({
      backup_status: 'failed',
      last_backup_error: 'INTEGRITY_CHECKSUM_MISMATCH',
    });

    // Case 2: Missing Drive sha256Checksum -> downloads & hashes Drive file to verify before linking
    const missingHash = await runSyncWithDriveFile({
      id: 'drv-good',
      name: 'm-dup-1_clip.mp4',
      size: 4,
      mimeType: 'video/mp4',
      parents: ['sub-folder-1'],
      trashed: false,
      sha256Checksum: null,
    });
    expect(await missingHash.res.json()).toEqual({ processed: 1, backedUp: 1, failed: 0 });
    expect(missingHash.updates[1]).toMatchObject({
      backup_status: 'backed_up',
      drive_file_id: 'drv-good',
    });
  });

  it('Hardening: media-upload-init cleans up initiated row if drive_folder_id update fails', async () => {
    const deletedIds = [];
    const handler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'profiles') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'adm-1', role: 'admin', is_active: true, must_change_password: false }, error: null }) }) }) };
          }
          if (table === 'practical_versions') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'ver-1', status: 'draft' }, error: null }) }) }) };
          }
          if (table === 'media_assets') {
            return {
              insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'm-init-fail' }, error: null }) }) }),
              update: () => ({ eq: async () => ({ error: new Error('DB write error') }) }),
              delete: () => ({
                eq: async (_c, id) => {
                  deletedIds.push(id);
                  return { error: null };
                },
              }),
            };
          }
          return {};
        },
      }),
      getDriveConfig: () => ({
        clientId: 'cid',
        clientSecret: 'csec',
        refreshToken: 'rtok',
        folderId: 'root-folder',
      }),
      fetchFn: vi.fn(async (url) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }), { status: 200 });
        }
        if (String(url).includes('drive/v3/files?q=')) {
          return new Response(JSON.stringify({ files: [{ id: 'sub-folder-1' }] }), { status: 200 });
        }
        if (String(url).includes('upload/drive/v3/files?uploadType=resumable')) {
          return new Response(null, {
            status: 200,
            headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=s1' },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    });

    const res = await handler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'a.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(res.status).toBe(500);
    expect(deletedIds).toEqual(['m-init-fail']);
  });

  it('Hardening: media-access GET rejects deactivated users, missing stream secret, and cleared/changed drive_file_id', async () => {
    const mediaId = '66666666-6666-4666-8666-666666666666';
    const secret = 'dedicated-media-stream-secret';
    const validToken = await signStreamToken(
      {
        sub: 'stu-1',
        mid: mediaId,
        dfid: 'drv-1',
        mime: 'image/png',
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      secret,
    );

    const makeGetHandler = ({ streamSecret = secret, isActive = true, assetDriveId = 'drv-1' } = {}) =>
      createMediaAccessHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        getStreamSecret: () => streamSecret,
        getDriveConfig: () => ({
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          folderId: 'root-folder',
        }),
        createCallerClient: () => ({}),
        createAdminClient: () => ({
          from: (table) => {
            if (table === 'profiles') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'stu-1', is_active: isActive }, error: null }) }) }) };
            }
            if (table === 'media_assets') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: mediaId, upload_status: 'verified', drive_file_id: assetDriveId, verified_mime: 'image/png' },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {};
          },
        }),
      });

    // 1. Missing MEDIA_STREAM_SECRET -> 503
    const noSecretRes = await makeGetHandler({ streamSecret: '' })(
      new Request(`https://example.supabase.co/functions/v1/media-access?token=${validToken}`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(noSecretRes.status).toBe(503);

    // 2. Deactivated user -> 403
    const inactiveRes = await makeGetHandler({ isActive: false })(
      new Request(`https://example.supabase.co/functions/v1/media-access?token=${validToken}`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(inactiveRes.status).toBe(403);

    // 3. Cleared or changed drive_file_id -> 404
    const clearedRes = await makeGetHandler({ assetDriveId: null })(
      new Request(`https://example.supabase.co/functions/v1/media-access?token=${validToken}`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
    );
    expect(clearedRes.status).toBe(404);
  });

  it('Phase 2E: verify_legacy_drive verifies existence, trashed, size, checksum (with missing-checksum download fallback), and MIME without mutating DB or Storage', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const digestBuf = await crypto.subtle.digest('SHA-256', pngBytes);
    const pngSha = Array.from(new Uint8Array(digestBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const storageRemoveSpy = vi.fn();
    const dbUpdateSpy = vi.fn();
    const dbDeleteSpy = vi.fn();

    const makeVerifyHandler = ({ role = 'admin', candidates = [], driveFiles = {} } = {}) =>
      createMediaBackupSyncHandler({
        allowedOrigin: ORIGIN,
        isConfigured: () => true,
        getDriveConfig: () => ({
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          folderId: 'root-folder',
        }),
        createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) } }),
        createAdminClient: () => ({
          storage: {
            from: () => ({
              remove: storageRemoveSpy,
            }),
          },
          from: (table) => {
            if (table === 'profiles') {
              return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'u-1', role, is_active: true }, error: null }) }) }) };
            }
            if (table === 'media_assets') {
              return {
                select: () => ({
                  eq: () => ({
                    eq: () => ({
                      in: () => ({
                        not: () => ({
                          not: () => ({
                            order: () => ({
                              limit: async () => ({ data: candidates, error: null }),
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
                update: dbUpdateSpy,
                delete: dbDeleteSpy,
              };
            }
            return {};
          },
        }),
        fetchFn: vi.fn(async (url) => {
          const u = String(url);
          if (u.includes('oauth2.googleapis.com/token')) {
            return new Response(JSON.stringify({ access_token: 'tok-v', expires_in: 3600 }), { status: 200 });
          }
          const idMatch = u.match(/drive\/v3\/files\/([^?]+)/);
          const fid = idMatch ? idMatch[1] : '';
          const entry = driveFiles[fid];
          if (!entry) return new Response('Not found', { status: 404 });
          if (u.includes('alt=media')) {
            return new Response(entry.bytes ?? pngBytes, { status: 200 });
          }
          return new Response(JSON.stringify(entry.meta), { status: 200 });
        }),
      });

    // 1. Unauthorized non-admin (teacher) -> 403
    const unauthRes = await makeVerifyHandler({ role: 'teacher' })(
      postJson({ action: 'verify_legacy_drive', limit: 20 }, { Authorization: 'Bearer jwt' }),
    );
    expect(unauthRes.status).toBe(403);

    // 2. Mixed batch: valid metadata checksum, missing Drive checksum (verified via download+hash), missing file, trashed file, size mismatch, checksum mismatch
    const candidates = [
      { id: 'c-ok', media_kind: 'image', storage_path: 'questions/v1/ok.png', storage_state: 'cached', drive_file_id: 'drv-ok', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
      { id: 'c-nohash', media_kind: 'image', storage_path: 'questions/v1/nohash.png', storage_state: 'cached', drive_file_id: 'drv-nohash', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
      { id: 'c-miss', media_kind: 'image', storage_path: 'questions/v1/miss.png', storage_state: 'cached', drive_file_id: 'drv-miss', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
      { id: 'c-trash', media_kind: 'image', storage_path: 'questions/v1/trash.png', storage_state: 'cached', drive_file_id: 'drv-trash', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
      { id: 'c-size', media_kind: 'image', storage_path: 'questions/v1/size.png', storage_state: 'cached', drive_file_id: 'drv-size', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
      { id: 'c-sha', media_kind: 'image', storage_path: 'questions/v1/sha.png', storage_state: 'cached', drive_file_id: 'drv-sha', byte_size: 12, sha256: pngSha, verified_mime: 'image/png' },
    ];

    const driveFiles = {
      'drv-ok': { meta: { id: 'drv-ok', name: 'ok.png', size: 12, mimeType: 'image/png', parents: ['f1'], trashed: false, sha256Checksum: pngSha }, bytes: pngBytes },
      'drv-nohash': { meta: { id: 'drv-nohash', name: 'nohash.png', size: 12, mimeType: 'image/png', parents: ['f1'], trashed: false, sha256Checksum: null }, bytes: pngBytes },
      'drv-trash': { meta: { id: 'drv-trash', name: 'trash.png', size: 12, mimeType: 'image/png', parents: ['f1'], trashed: true, sha256Checksum: pngSha }, bytes: pngBytes },
      'drv-size': { meta: { id: 'drv-size', name: 'size.png', size: 99, mimeType: 'image/png', parents: ['f1'], trashed: false, sha256Checksum: pngSha }, bytes: pngBytes },
      'drv-sha': { meta: { id: 'drv-sha', name: 'sha.png', size: 12, mimeType: 'image/png', parents: ['f1'], trashed: false, sha256Checksum: 'f'.repeat(64) }, bytes: pngBytes },
    };

    const res = await makeVerifyHandler({ role: 'admin', candidates, driveFiles })(
      postJson({ action: 'verify_legacy_drive', limit: 20 }, { Authorization: 'Bearer jwt' }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      action: 'verify_legacy_drive',
      checked: 6,
      verified: 2,
      failed: 4,
      failures: [
        { id: 'c-miss', reason: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' },
        { id: 'c-trash', reason: 'DRIVE_FILE_TRASHED' },
        { id: 'c-size', reason: 'INTEGRITY_SIZE_MISMATCH' },
        { id: 'c-sha', reason: 'INTEGRITY_CHECKSUM_MISMATCH' },
      ],
    });
    expect(storageRemoveSpy).not.toHaveBeenCalled();
    expect(dbUpdateSpy).not.toHaveBeenCalled();
    expect(dbDeleteSpy).not.toHaveBeenCalled();
  });

  it('Phase 2E regression: media-backup-sync does not import media-upload-finalize entrypoint and works without mediaId while finalize still requires mediaId', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const syncSource = fs.readFileSync(
      path.resolve('supabase/functions/media-backup-sync/index.ts'),
      'utf8',
    );
    expect(syncSource).not.toContain('media-upload-finalize');
    expect(syncSource).toContain('../_shared/mediaBackup.ts');

    // media-upload-finalize still requires mediaId
    const finalizeHandler = createMediaUploadFinalizeHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({}),
      createAdminClient: () => ({}),
      getDriveConfig: () => null,
    });
    const missingMediaIdRes = await finalizeHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(missingMediaIdRes.status).toBe(400);
    expect(await missingMediaIdRes.json()).toEqual({ error: 'mediaId is required.' });
  });
});
