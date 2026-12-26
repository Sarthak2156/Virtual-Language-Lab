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
  downloadFileFromDrive,
  getDriveConfigFromEnv,
  refreshDriveAccessToken,
} from '../_shared/googleDrive.ts';

export interface MediaAccessDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createMediaAccessHandler(deps: MediaAccessDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaAccess(req: Request): Promise<Response> {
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
      const rawIds = Array.isArray(body.mediaIds)
        ? body.mediaIds
        : typeof body.mediaId === 'string'
          ? [body.mediaId]
          : [];
      const mediaIds = Array.from(
        new Set(
          rawIds
            .map((id) => (typeof id === 'string' ? id.trim().toLowerCase() : ''))
            .filter((id) => UUID_RE.test(id)),
        ),
      ).slice(0, 25);

      if (mediaIds.length === 0) {
        return jsonResponse({ urls: {} }, 200, corsHeaders);
      }

      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }
      const callerId = userData.user.id;

      // Use callerClient (subject to strict RLS on media_assets!) to verify caller authorization
      const { data: authorizedAssets, error: rlsErr } = await callerClient
        .from('media_assets')
        .select('id, media_kind, verified_mime, upload_status')
        .in('id', mediaIds)
        .eq('upload_status', 'verified');

      if (rlsErr) {
        return jsonResponse({ error: 'Unable to authorize media access.' }, 503, corsHeaders);
      }

      const allowedIds = new Set((authorizedAssets ?? []).map((a: { id: string }) => a.id));
      if (allowedIds.size === 0) {
        return jsonResponse({ urls: {} }, 200, corsHeaders);
      }

      const adminClient = deps.createAdminClient();
      const { data: fullAssets } = await adminClient
        .from('media_assets')
        .select('id, media_kind, verified_mime, storage_path, drive_file_id')
        .in('id', Array.from(allowedIds));

      const urls: Record<string, { url: string; mediaKind: string; mimeType: string; expiresIn: number }> = {};

      for (const asset of fullAssets ?? []) {
        const ttl = asset.media_kind === 'video' ? 900 : 300;
        let signedRes = await adminClient.storage.from('vll-media').createSignedUrl(asset.storage_path, ttl);

        // Hot-cache recovery from Google Drive if missing in Storage
        if ((signedRes.error || !signedRes.data?.signedUrl) && asset.drive_file_id) {
          const driveCfg = deps.getDriveConfig();
          if (driveCfg) {
            const tok = await refreshDriveAccessToken(driveCfg, deps.fetchFn);
            if (tok.ok) {
              const dl = await downloadFileFromDrive(tok.accessToken, asset.drive_file_id, deps.fetchFn);
              if (dl.ok) {
                await adminClient.storage.from('vll-media').upload(asset.storage_path, dl.bytes, {
                  contentType: asset.verified_mime || 'application/octet-stream',
                  upsert: true,
                });
                signedRes = await adminClient.storage.from('vll-media').createSignedUrl(asset.storage_path, ttl);
              }
            }
          }
        }

        if (signedRes.data?.signedUrl) {
          urls[asset.id] = {
            url: signedRes.data.signedUrl,
            mediaKind: asset.media_kind,
            mimeType: asset.verified_mime || 'application/octet-stream',
            expiresIn: ttl,
          };
        }
      }

      return jsonResponse({ urls }, 200, corsHeaders);
    } catch {
      return jsonResponse({ error: 'Unable to resolve media URLs.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaAccessHandler({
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
