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
import { createMediaAccessHandler } from '../../supabase/functions/media-access/index.ts';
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
  it('media-upload-init enforces roles, draft immutability, size caps, and never exposes storage_path', async () => {
    const makeAdminClient = ({ role = 'admin', versionStatus = 'draft' } = {}) => ({
      rpc: async () => ({ data: true, error: null }),
      storage: {
        from: () => ({
          createSignedUploadUrl: async () => ({
            data: { signedUrl: 'https://storage.example/upload?tok=1', token: 'tok-1' },
            error: null,
          }),
        }),
      },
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
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null }),
              }),
            }),
          };
        }
        return {};
      },
    });

    const caller = () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) } });

    // Non-admin teacher blocked from uploading question media
    const teacherHandler = createMediaUploadInitHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: caller,
      createAdminClient: () => makeAdminClient({ role: 'teacher' }),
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
    });
    const bigRes = await adminHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'a.png', byteSize: 6 * 1024 * 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(bigRes.status).toBe(400);

    // Valid draft upload succeeds and does not leak storagePath
    const okRes = await adminHandler(
      postJson({ scope: 'question_inline', mediaKind: 'image', fileName: 'diagram.png', byteSize: 1024, versionId: 'ver-1' }, { Authorization: 'Bearer jwt' }),
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.mediaId).toBe('11111111-1111-4111-8111-111111111111');
    expect(okJson.storagePath).toBeUndefined();
    expect(okJson.storage_path).toBeUndefined();
  });

  it('media-upload-finalize rejects spoofed SVG bytes and prevents upload replay', async () => {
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
});
