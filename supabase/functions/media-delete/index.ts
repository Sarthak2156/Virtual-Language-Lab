import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';

export interface MediaDeleteDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
}

export function createMediaDeleteHandler(deps: MediaDeleteDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaDelete(req: Request): Promise<Response> {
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
      const versionId = typeof body.versionId === 'string' ? body.versionId.trim() : null;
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

      const { data: asset } = await adminClient
        .from('media_assets')
        .select('*')
        .eq('id', mediaId)
        .maybeSingle();

      if (!asset) {
        return jsonResponse({ error: 'Media asset not found.' }, 404, corsHeaders);
      }

      if (asset.scope === 'student_response') {
        if (profile.role !== 'student' || asset.owner_id !== callerId) {
          return jsonResponse({ error: 'Forbidden: you can only delete your own draft response media.' }, 403, corsHeaders);
        }
        const { data: attempt } = await adminClient
          .from('student_attempts')
          .select('id, status')
          .eq('id', asset.attempt_id)
          .maybeSingle();
        if (!attempt || attempt.status !== 'in_progress') {
          return jsonResponse({ error: 'Cannot delete media after attempt submission.' }, 403, corsHeaders);
        }
      } else {
        if (profile.role !== 'admin') {
          return jsonResponse({ error: 'Forbidden: only administrators can remove question media.' }, 403, corsHeaders);
        }
        const targetVersionId = versionId || asset.practical_version_id;
        if (targetVersionId) {
          const { data: ver } = await adminClient
            .from('practical_versions')
            .select('id, status')
            .eq('id', targetVersionId)
            .maybeSingle();
          if (ver && ver.status !== 'draft') {
            return jsonResponse({ error: 'Published or archived version media cannot be deleted.' }, 403, corsHeaders);
          }
          await adminClient
            .from('practical_version_media')
            .delete()
            .eq('practical_version_id', targetVersionId)
            .eq('media_asset_id', mediaId);
        }

        const { count: remainingRefs } = await adminClient
          .from('practical_version_media')
          .select('*', { count: 'exact', head: true })
          .eq('media_asset_id', mediaId);

        if ((remainingRefs ?? 0) > 0) {
          return jsonResponse({ deleted: false, unlinkedFromDraft: true }, 200, corsHeaders);
        }
      }

      await adminClient.storage.from('vll-media').remove([asset.storage_path]);
      await adminClient.from('media_assets').delete().eq('id', mediaId);

      await adminClient.from('audit_logs').insert({
        actor_id: callerId,
        action: 'media.deleted',
        target_type: 'media_asset',
        target_id: mediaId,
        metadata_json: { scope: asset.scope },
      });

      return jsonResponse({ deleted: true }, 200, corsHeaders);
    } catch {
      return jsonResponse({ error: 'Unable to delete media asset.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaDeleteHandler({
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
    }),
  );
}
