import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';
import { type DriveOAuthConfig, getDriveConfigFromEnv } from '../_shared/googleDrive.ts';
import { backupAssetToDrive, computeNextBackupRetryAt } from '../media-upload-finalize/index.ts';

export interface MediaBackupSyncDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

export function createMediaBackupSyncHandler(deps: MediaBackupSyncDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaBackupSync(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = buildCorsHeaders(resolvedOrigin);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    if (!deps.isConfigured()) return jsonResponse({ error: 'Media backup sync is not configured.' }, 503, corsHeaders);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);

    try {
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

      if (!profile || profile.role !== 'admin' || !profile.is_active) {
        return jsonResponse({ error: 'Forbidden: active administrator account required.' }, 403, corsHeaders);
      }

      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const forceRetry = body.force === true;
      const nowIso = new Date().toISOString();

      let pendingQuery = adminClient
        .from('media_assets')
        .select('id, scope, storage_path, original_filename, verified_mime, backup_attempts, drive_file_id, backup_next_retry_at')
        .eq('upload_status', 'verified')
        .in('backup_status', ['pending', 'failed'])
        .is('drive_file_id', null);

      if (!forceRetry) {
        pendingQuery = pendingQuery.or(`backup_next_retry_at.is.null,backup_next_retry_at.lte.${nowIso}`);
      }

      const { data: pendingAssets, error: fetchErr } = await pendingQuery
        .order('created_at', { ascending: true })
        .limit(20);

      if (fetchErr) {
        return jsonResponse({ error: 'Unable to query pending backups.' }, 500, corsHeaders);
      }

      let processed = 0;
      let backedUp = 0;
      let failed = 0;
      let skippedBackoff = 0;
      const nowMs = Date.now();
      const driveConfig = deps.getDriveConfig();

      for (const asset of pendingAssets ?? []) {
        if (!forceRetry && asset.backup_next_retry_at) {
          const retryAtMs = new Date(asset.backup_next_retry_at).getTime();
          if (Number.isFinite(retryAtMs) && retryAtMs > nowMs) {
            skippedBackoff += 1;
            continue;
          }
        }

        // Atomically claim the row so concurrent finalize or sync workers cannot upload duplicates
        const { data: claimed, error: claimErr } = await adminClient
          .from('media_assets')
          .update({ backup_status: 'backing_up' })
          .eq('id', asset.id)
          .in('backup_status', ['pending', 'failed'])
          .is('drive_file_id', null)
          .select('id, scope, storage_path, original_filename, verified_mime, backup_attempts, drive_file_id')
          .maybeSingle();

        if (claimErr || !claimed) {
          continue;
        }

        processed += 1;
        const { data: blob, error: dlErr } = await adminClient.storage
          .from('vll-media')
          .download(claimed.storage_path);

        if (dlErr || !blob) {
          failed += 1;
          const nextAttempts = (claimed.backup_attempts ?? 0) + 1;
          await adminClient
            .from('media_assets')
            .update({
              backup_status: 'failed',
              backup_attempts: nextAttempts,
              last_backup_error: 'STORAGE_OBJECT_MISSING',
              backup_next_retry_at: computeNextBackupRetryAt(nextAttempts),
            })
            .eq('id', claimed.id);
          continue;
        }

        const rawBuf =
          typeof blob.arrayBuffer === 'function'
            ? await blob.arrayBuffer()
            : await new Response(blob).arrayBuffer();
        const bytes = new Uint8Array(rawBuf);
        const res = await backupAssetToDrive(adminClient, claimed, bytes, driveConfig, deps.fetchFn);
        if (res.backupStatus === 'backed_up') backedUp += 1;
        else failed += 1;
      }

      return jsonResponse(
        skippedBackoff > 0 ? { processed, backedUp, failed, skippedBackoff } : { processed, backedUp, failed },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Unable to synchronize media backups.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaBackupSyncHandler({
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
