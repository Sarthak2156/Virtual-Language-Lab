import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';
import {
  type DriveOAuthConfig,
  ensureDriveSubfolder,
  getDriveConfigFromEnv,
  invalidateDriveAccessToken,
  refreshDriveAccessToken,
  uploadBytesToDrive,
} from '../_shared/googleDrive.ts';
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

export function computeNextBackupRetryAt(attempts: number, nowMs: number = Date.now()): string {
  const backoffMs = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** Math.max(0, attempts - 1));
  return new Date(nowMs + backoffMs).toISOString();
}

export async function backupAssetToDrive(
  adminClient: any,
  asset: {
    id: string;
    scope: string;
    original_filename: string;
    verified_mime: string;
    backup_attempts?: number;
  },
  bytes: Uint8Array,
  driveConfig: DriveOAuthConfig | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ backupStatus: 'backed_up' | 'failed'; errorCategory: string | null }> {
  const attempts = (asset.backup_attempts ?? 0) + 1;
  if (!driveConfig) {
    await adminClient
      .from('media_assets')
      .update({
        backup_status: 'failed',
        backup_attempts: attempts,
        last_backup_error: 'MISSING_DRIVE_SECRETS',
        backup_next_retry_at: computeNextBackupRetryAt(attempts),
      })
      .eq('id', asset.id);
    return { backupStatus: 'failed', errorCategory: 'MISSING_DRIVE_SECRETS' };
  }

  const subfolderName = asset.scope === 'student_response' ? '02-Student-Submissions' : '01-Questions';
  const driveName = `${asset.id}_${asset.original_filename}`;

  for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
    const tokenRes = await refreshDriveAccessToken(driveConfig, fetchFn, {
      forceRefresh: tokenTry > 0,
    });
    if (!tokenRes.ok) {
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: tokenRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: tokenRes.errorCategory };
    }

    const folderRes = await ensureDriveSubfolder(tokenRes.accessToken, driveConfig.folderId, subfolderName, fetchFn);
    if (!folderRes.ok) {
      if (folderRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
        invalidateDriveAccessToken(driveConfig);
        if (tokenTry === 0) continue;
      }
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: folderRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: folderRes.errorCategory };
    }

    const upRes = await uploadBytesToDrive(
      tokenRes.accessToken,
      folderRes.folderId,
      driveName,
      asset.verified_mime,
      bytes,
      fetchFn,
    );
    if (!upRes.ok) {
      if (upRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
        invalidateDriveAccessToken(driveConfig);
        if (tokenTry === 0) continue;
      }
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: upRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: upRes.errorCategory };
    }

    await adminClient
      .from('media_assets')
      .update({
        backup_status: 'backed_up',
        drive_file_id: upRes.fileId,
        drive_folder_id: folderRes.folderId,
        backup_attempts: attempts,
        last_backup_error: null,
        last_backup_at: new Date().toISOString(),
        backup_next_retry_at: null,
      })
      .eq('id', asset.id);

    return { backupStatus: 'backed_up', errorCategory: null };
  }

  return { backupStatus: 'failed', errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
}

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
      if (asset.expires_at && new Date(asset.expires_at).getTime() < Date.now()) {
        await adminClient.from('media_assets').update({ upload_status: 'rejected' }).eq('id', asset.id);
        return jsonResponse({ error: 'Upload session expired. Please upload again.' }, 410, corsHeaders);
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
