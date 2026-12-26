import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';
import {
  type DriveFileMetadata,
  type DriveOAuthConfig,
  deleteDriveFile,
  downloadDriveFileRange,
  findDriveFileInFolder,
  getDriveConfigFromEnv,
  getDriveFileMetadata,
  invalidateDriveAccessToken,
  refreshDriveAccessToken,
} from '../_shared/googleDrive.ts';
import { backupAssetToDrive, computeNextBackupRetryAt } from '../_shared/mediaBackup.ts';
import {
  MEDIA_SIZE_LIMITS,
  type MediaKind,
  computeSha256Hex,
  detectVerifiedMimeFromBytes,
} from '../_shared/mediaValidation.ts';

export interface MediaUploadFinalizeDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

export { backupAssetToDrive, computeNextBackupRetryAt };

export function createMediaUploadFinalizeHandler(deps: MediaUploadFinalizeDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaUploadFinalize(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = buildCorsHeaders(resolvedOrigin);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    if (!deps.isConfigured()) return jsonResponse({ error: 'Media service is not configured.' }, 503, corsHeaders);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);

    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const mediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
      const clientDriveFileId = typeof body.driveFileId === 'string' ? body.driveFileId.trim() : '';
      if (!mediaId) return jsonResponse({ error: 'mediaId is required.' }, 400, corsHeaders);

      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }
      const callerId = userData.user.id;

      const adminClient = deps.createAdminClient();
      const { data: profile } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', callerId)
        .maybeSingle();

      if (!profile || !profile.is_active) {
        return jsonResponse({ error: 'Forbidden: active account required.' }, 403, corsHeaders);
      }

      const { data: asset, error: assetErr } = await adminClient
        .from('media_assets')
        .select('*')
        .eq('id', mediaId)
        .maybeSingle();

      if (assetErr || !asset) {
        return jsonResponse({ error: 'Media asset not found.' }, 404, corsHeaders);
      }
      if (asset.owner_id !== callerId && profile.role !== 'admin') {
        return jsonResponse({ error: 'Forbidden: you do not own this upload.' }, 403, corsHeaders);
      }
      if (asset.upload_status !== 'initiated') {
        return jsonResponse({ error: 'Upload has already been finalized or rejected.' }, 409, corsHeaders);
      }

      const isDrivePrimary = asset.storage_state === 'drive_primary' || !asset.storage_path;

      if (asset.expires_at && new Date(asset.expires_at).getTime() < Date.now()) {
        await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
        if (isDrivePrimary) {
          const driveCfg = deps.getDriveConfig();
          if (driveCfg) {
            const tok = await refreshDriveAccessToken(driveCfg, deps.fetchFn);
            if (tok.ok) {
              if (clientDriveFileId) {
                await deleteDriveFile(tok.accessToken, clientDriveFileId, deps.fetchFn);
              } else if (asset.drive_folder_id) {
                const found = await findDriveFileInFolder(
                  tok.accessToken,
                  asset.drive_folder_id,
                  `${asset.id}_${asset.original_filename}`,
                  deps.fetchFn,
                );
                if (found.ok && found.file) {
                  await deleteDriveFile(tok.accessToken, found.file.id, deps.fetchFn);
                }
              }
            }
          }
        }
        return jsonResponse({ error: 'Upload session expired. Please upload again.' }, 410, corsHeaders);
      }

      if (isDrivePrimary) {
        const driveConfig = deps.getDriveConfig();
        if (!driveConfig) {
          return jsonResponse({ error: 'Google Drive upload service is not configured.' }, 503, corsHeaders);
        }

        const expectedName = `${asset.id}_${asset.original_filename}`;
        let verifiedFile: DriveFileMetadata | null = null;
        let activeAccessToken = '';

        for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
          const tokRes = await refreshDriveAccessToken(driveConfig, deps.fetchFn, {
            forceRefresh: tokenTry > 0,
          });
          if (!tokRes.ok) {
            return jsonResponse(
              { error: 'Unable to verify upload with Google Drive.', errorCategory: tokRes.errorCategory },
              503,
              corsHeaders,
            );
          }
          activeAccessToken = tokRes.accessToken;

          const metaRes = clientDriveFileId
            ? await getDriveFileMetadata(activeAccessToken, clientDriveFileId, deps.fetchFn)
            : asset.drive_folder_id
              ? await findDriveFileInFolder(activeAccessToken, asset.drive_folder_id, expectedName, deps.fetchFn)
              : { ok: false as const, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' as const };

          if (!metaRes.ok) {
            if (metaRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
              invalidateDriveAccessToken(driveConfig);
              if (tokenTry === 0) continue;
            }
            return jsonResponse(
              { error: 'Uploaded file was not found in Google Drive.', errorCategory: metaRes.errorCategory },
              400,
              corsHeaders,
            );
          }

          verifiedFile = 'file' in metaRes ? metaRes.file : null;
          break;
        }

        if (!verifiedFile || verifiedFile.trashed) {
          return jsonResponse({ error: 'Uploaded file was not found in Google Drive.' }, 400, corsHeaders);
        }

        if (
          verifiedFile.name !== expectedName ||
          (asset.drive_folder_id && !verifiedFile.parents.includes(asset.drive_folder_id))
        ) {
          return jsonResponse({ error: 'Uploaded file does not match this media upload session.' }, 403, corsHeaders);
        }

        const maxBytes = MEDIA_SIZE_LIMITS[asset.media_kind as MediaKind];
        if (!Number.isFinite(verifiedFile.size) || verifiedFile.size <= 0 || verifiedFile.size > maxBytes) {
          await deleteDriveFile(activeAccessToken, verifiedFile.id, deps.fetchFn);
          await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
          return jsonResponse({ error: 'Uploaded file exceeds maximum allowed size.' }, 400, corsHeaders);
        }

        const rangeRes = await downloadDriveFileRange(activeAccessToken, verifiedFile.id, 0, 511, deps.fetchFn);
        if (!rangeRes.ok) {
          return jsonResponse(
            { error: 'Unable to verify uploaded file signature.', errorCategory: rangeRes.errorCategory },
            503,
            corsHeaders,
          );
        }

        const verifiedMime = detectVerifiedMimeFromBytes(rangeRes.bytes, asset.media_kind as MediaKind);
        if (!verifiedMime) {
          await deleteDriveFile(activeAccessToken, verifiedFile.id, deps.fetchFn);
          await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
          return jsonResponse(
            { error: 'Unsupported or invalid file signature. Please upload a valid file.' },
            400,
            corsHeaders,
          );
        }

        const nowIso = new Date().toISOString();
        const { data: claimed, error: claimErr } = await adminClient
          .from('media_assets')
          .update({
            upload_status: 'verified',
            storage_state: 'drive_primary',
            backup_status: 'backed_up',
            drive_file_id: verifiedFile.id,
            drive_folder_id: asset.drive_folder_id || verifiedFile.parents[0] || null,
            verified_mime: verifiedMime,
            byte_size: verifiedFile.size,
            sha256: verifiedFile.sha256Checksum,
            last_backup_at: nowIso,
            last_backup_error: null,
            backup_next_retry_at: null,
          })
          .eq('id', asset.id)
          .eq('upload_status', 'initiated')
          .select('*')
          .maybeSingle();

        if (claimErr || !claimed) {
          return jsonResponse({ error: 'Upload was already finalized.' }, 409, corsHeaders);
        }

        if (
          (asset.scope === 'question_inline' || asset.scope === 'question_attachment') &&
          asset.practical_version_id
        ) {
          await adminClient
            .from('practical_version_media')
            .upsert(
              { practical_version_id: asset.practical_version_id, media_asset_id: asset.id },
              { onConflict: 'practical_version_id,media_asset_id' },
            );
        }

        await adminClient.from('audit_logs').insert({
          actor_id: callerId,
          action: 'media.uploaded',
          target_type: 'media_asset',
          target_id: claimed.id,
          metadata_json: {
            scope: claimed.scope,
            media_kind: claimed.media_kind,
            verified_mime: verifiedMime,
            byte_size: verifiedFile.size,
            storage_state: 'drive_primary',
            backup_status: 'backed_up',
          },
        });

        return jsonResponse(
          {
            mediaId: claimed.id,
            mediaKind: claimed.media_kind,
            verifiedMime,
            byteSize: verifiedFile.size,
            uploadStatus: 'verified',
            backupStatus: 'backed_up',
            storageState: 'drive_primary',
          },
          200,
          corsHeaders,
        );
      }

      const { data: blob, error: dlErr } = await adminClient.storage
        .from('vll-media')
        .download(asset.storage_path);

      if (dlErr || !blob) {
        return jsonResponse({ error: 'Uploaded file was not found in private storage.' }, 400, corsHeaders);
      }

      const rawBuf =
        typeof blob.arrayBuffer === 'function'
          ? await blob.arrayBuffer()
          : await new Response(blob).arrayBuffer();
      const bytes = new Uint8Array(rawBuf);
      const maxBytes = MEDIA_SIZE_LIMITS[asset.media_kind as MediaKind];
      if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
        await adminClient.storage.from('vll-media').remove([asset.storage_path]);
        await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
        return jsonResponse({ error: 'Uploaded file exceeds maximum allowed size.' }, 400, corsHeaders);
      }

      const verifiedMime = detectVerifiedMimeFromBytes(bytes, asset.media_kind as MediaKind);
      if (!verifiedMime) {
        await adminClient.storage.from('vll-media').remove([asset.storage_path]);
        await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
        return jsonResponse(
          { error: 'Unsupported or invalid file signature. Please upload a valid file.' },
          400,
          corsHeaders,
        );
      }

      const sha256 = await computeSha256Hex(bytes);

      const { data: claimed, error: claimErr } = await adminClient
        .from('media_assets')
        .update({
          upload_status: 'verified',
          storage_state: 'cached',
          backup_status: 'backing_up',
          verified_mime: verifiedMime,
          byte_size: bytes.byteLength,
          sha256,
        })
        .eq('id', asset.id)
        .eq('upload_status', 'initiated')
        .select('*')
        .maybeSingle();

      if (claimErr || !claimed) {
        return jsonResponse({ error: 'Upload was already finalized.' }, 409, corsHeaders);
      }

      if (
        (asset.scope === 'question_inline' || asset.scope === 'question_attachment') &&
        asset.practical_version_id
      ) {
        await adminClient
          .from('practical_version_media')
          .upsert(
            { practical_version_id: asset.practical_version_id, media_asset_id: asset.id },
            { onConflict: 'practical_version_id,media_asset_id' },
          );
      }

      const backupResult = await backupAssetToDrive(
        adminClient,
        {
          id: claimed.id,
          scope: claimed.scope,
          original_filename: claimed.original_filename,
          verified_mime: verifiedMime,
          backup_attempts: claimed.backup_attempts,
        },
        bytes,
        deps.getDriveConfig(),
        deps.fetchFn,
      );

      await adminClient.from('audit_logs').insert({
        actor_id: callerId,
        action: 'media.uploaded',
        target_type: 'media_asset',
        target_id: claimed.id,
        metadata_json: {
          scope: claimed.scope,
          media_kind: claimed.media_kind,
          verified_mime: verifiedMime,
          byte_size: bytes.byteLength,
          backup_status: backupResult.backupStatus,
        },
      });

      return jsonResponse(
        {
          mediaId: claimed.id,
          mediaKind: claimed.media_kind,
          verifiedMime,
          byteSize: bytes.byteLength,
          uploadStatus: 'verified',
          backupStatus: backupResult.backupStatus,
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Unable to finalize media upload.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaUploadFinalizeHandler({
      allowedOrigin,
      isConfigured: () => Boolean(supabaseUrl && anonKey && serviceRoleKey),
      createCallerClient: (authHeader) =>
        createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      createAdminClient: () =>
        createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      getDriveConfig: getDriveConfigFromEnv,
    }),
  );
}
