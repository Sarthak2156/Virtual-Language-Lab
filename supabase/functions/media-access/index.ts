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
  getDriveConfigFromEnv,
  streamDriveFile,
} from '../_shared/googleDrive.ts';

export interface MediaAccessDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  getStreamSecret?: () => string;
  getPublicBaseUrl?: (req: Request) => string;
  fetchFn?: typeof fetch;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANGE_RE = /^bytes=\d*-\d*$/i;

interface StreamTokenPayload {
  sub: string;
  mid: string;
  dfid: string;
  mime: string;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const keyBytes = new TextEncoder().encode(secret);
  return crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signStreamToken(payload: StreamTokenPayload, secret: string): Promise<string> {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const encodedPayload = toBase64Url(payloadBytes);
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyStreamToken(token: string, secret: string): Promise<StreamTokenPayload | null> {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const sigBytes = fromBase64Url(parts[1]);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const ok = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    new TextEncoder().encode(parts[0]),
  );
  if (!ok) return null;

  const payloadBytes = fromBase64Url(parts[0]);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<StreamTokenPayload>;
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.mid !== 'string' ||
      !UUID_RE.test(parsed.mid) ||
      typeof parsed.dfid !== 'string' ||
      !parsed.dfid.trim() ||
      typeof parsed.mime !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed as StreamTokenPayload;
  } catch {
    return null;
  }
}

export function createMediaAccessHandler(deps: MediaAccessDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaAccess(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = {
      ...buildCorsHeaders(resolvedOrigin),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (!deps.isConfigured()) return jsonResponse({ error: 'Media service is not configured.' }, 503, corsHeaders);

    const streamSecret = (deps.getStreamSecret?.() ?? '').trim();

    if (req.method === 'GET') {
      if (!streamSecret) {
        return jsonResponse({ error: 'Media stream signing secret is not configured.' }, 503, corsHeaders);
      }
      try {
        const reqUrl = new URL(req.url);
        const token = reqUrl.searchParams.get('token')?.trim() ?? '';
        if (!token) {
          return jsonResponse({ error: 'Unauthorized: stream token required.' }, 401, corsHeaders);
        }

        const payload = await verifyStreamToken(token, streamSecret);
        if (!payload) {
          return jsonResponse({ error: 'Unauthorized: invalid or expired stream token.' }, 401, corsHeaders);
        }

        const adminClient = deps.createAdminClient();
        const { data: callerProfile } = await adminClient
          .from('profiles')
          .select('id, is_active')
          .eq('id', payload.sub)
          .maybeSingle();

        if (!callerProfile || !callerProfile.is_active) {
          return jsonResponse({ error: 'Forbidden: active account required.' }, 403, corsHeaders);
        }

        const { data: asset } = await adminClient
          .from('media_assets')
          .select('id, upload_status, drive_file_id, verified_mime')
          .eq('id', payload.mid)
          .maybeSingle();

        if (!asset || asset.upload_status !== 'verified' || asset.drive_file_id !== payload.dfid) {
          return jsonResponse({ error: 'Media asset not found or unavailable.' }, 404, corsHeaders);
        }

        const driveConfig = deps.getDriveConfig();
        if (!driveConfig) {
          return jsonResponse({ error: 'Google Drive playback service is not configured.' }, 503, corsHeaders);
        }

        const rawRange = req.headers.get('Range')?.trim() || null;
        if (rawRange && !RANGE_RE.test(rawRange)) {
          return jsonResponse({ error: 'Invalid Range header.' }, 416, corsHeaders);
        }

        const streamRes = await streamDriveFile(driveConfig, payload.dfid, rawRange, deps.fetchFn);
        if (!streamRes.ok) {
          return jsonResponse(
            { error: 'Media file is unavailable.', errorCategory: streamRes.errorCategory },
            streamRes.status,
            corsHeaders,
          );
        }

        const upstream = streamRes.response;
        const headers = new Headers(corsHeaders);
        headers.set('Content-Type', asset.verified_mime || payload.mime || 'application/octet-stream');
        headers.set('Accept-Ranges', 'bytes');
        headers.set('Cache-Control', 'private, max-age=300');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Disposition', 'inline');

        const contentLength = upstream.headers.get('content-length');
        if (contentLength) headers.set('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) headers.set('Content-Range', contentRange);

        return new Response(upstream.body, {
          status: upstream.status === 206 ? 206 : 200,
          headers,
        });
      } catch {
        return jsonResponse({ error: 'Unable to stream media.' }, 500, corsHeaders);
      }
    }

    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use GET or POST.' }, 405, corsHeaders);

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
        .select('id, media_kind, verified_mime, storage_path, storage_state, drive_file_id')
        .in('id', Array.from(allowedIds));

      const publicBaseUrl = deps.getPublicBaseUrl?.(req) || new URL(req.url).origin + new URL(req.url).pathname;
      const urls: Record<string, { url: string; mediaKind: string; mimeType: string; expiresIn: number }> = {};

      for (const asset of fullAssets ?? []) {
        const ttl = asset.media_kind === 'video' ? 900 : 300;
        const mimeType = asset.verified_mime || 'application/octet-stream';
        const isDrivePrimary =
          asset.storage_state === 'drive_primary' ||
          asset.storage_state === 'evicted' ||
          !asset.storage_path;

        if (!isDrivePrimary && asset.storage_path) {
          const signedRes = await adminClient.storage.from('vll-media').createSignedUrl(asset.storage_path, ttl);
          if (signedRes?.data?.signedUrl) {
            urls[asset.id] = {
              url: signedRes.data.signedUrl,
              mediaKind: asset.media_kind,
              mimeType,
              expiresIn: ttl,
            };
            continue;
          }
        }

        if (asset.drive_file_id) {
          if (!streamSecret) {
            return jsonResponse({ error: 'Media stream signing secret is not configured.' }, 503, corsHeaders);
          }
          const exp = Math.floor(Date.now() / 1000) + ttl;
          const streamToken = await signStreamToken(
            {
              sub: callerId,
              mid: asset.id,
              dfid: asset.drive_file_id,
              mime: mimeType,
              exp,
            },
            streamSecret,
          );
          urls[asset.id] = {
            url: `${publicBaseUrl}?token=${encodeURIComponent(streamToken)}`,
            mediaKind: asset.media_kind,
            mimeType,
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
  const streamSecret = (Deno.env.get('MEDIA_STREAM_SECRET') ?? '').trim();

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
      getStreamSecret: () => streamSecret,
      getPublicBaseUrl: () => `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/media-access`,
    }),
  );
}
