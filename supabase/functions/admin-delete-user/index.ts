import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';

export interface AdminDeleteUserDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
}

export function createAdminDeleteUserHandler(deps: AdminDeleteUserDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async (req: Request): Promise<Response> => {
    const matchedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!matchedOrigin) {
      return new Response(JSON.stringify({ error: 'Forbidden: origin not allowed.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
      });
    }
    const corsHeaders = buildCorsHeaders(matchedOrigin);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    if (!deps.isConfigured()) return jsonResponse({ error: 'Service configuration error.' }, 500, corsHeaders);

    try {
      const authHeader = req.headers.get('Authorization') ?? '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
      if (!token) {
        return jsonResponse({ error: 'Unauthorized: Bearer token required.' }, 401, corsHeaders);
      }

      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: callerData, error: callerErr } = await callerClient.auth.getUser(token);
      if (callerErr || !callerData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required. Please sign in again.' }, 401, corsHeaders);
      }

      const actorId = callerData.user.id;
      const adminClient = deps.createAdminClient();
      const { data: actorProfile, error: actorErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active, must_change_password')
        .eq('id', actorId)
        .maybeSingle();

      if (actorErr) {
        return jsonResponse(
          { error: `Unable to verify administrator status (${actorErr.code || 'DB error'}).` },
          500,
          corsHeaders,
        );
      }

      if (
        !actorProfile ||
        actorProfile.role !== 'admin' ||
        actorProfile.is_active !== true ||
        actorProfile.must_change_password === true
      ) {
        return jsonResponse({ error: 'Forbidden: active administrator access required.' }, 403, corsHeaders);
      }

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
      const confirmAcademicCleanup = body.confirmAcademicCleanup === true;

      if (!targetUserId) {
        return jsonResponse({ error: 'Target userId is required.' }, 400, corsHeaders);
      }
      if (targetUserId === actorId) {
        return jsonResponse(
          { error: 'You cannot delete your own currently logged-in Admin account.' },
          400,
          corsHeaders,
        );
      }

      // Clean up profile & dependent records atomically in PostgreSQL first
      const { data: cleanupSummary, error: cleanupErr } = await adminClient.rpc('delete_test_user_profile', {
        p_actor_id: actorId,
        p_target_user_id: targetUserId,
        p_confirm_academic_cleanup: confirmAcademicCleanup,
      });

      if (cleanupErr) {
        const msg = cleanupErr.message || 'Unable to delete user records.';
        const isConflict = msg.toLowerCase().includes('academic history') || msg.toLowerCase().includes('last active admin');
        return jsonResponse({ error: msg }, isConflict ? 409 : 400, corsHeaders);
      }

      // Remove Supabase Auth user after DB profile removal
const { error: authDelErr } = await adminClient.auth.admin.deleteUser(targetUserId);

if (authDelErr) {
  console.error('admin-delete-user Auth deletion failed:', {
    targetUserId,
    code: authDelErr.code,
    message: authDelErr.message,
    status: authDelErr.status,
  });

  return jsonResponse(
    {
      error: 'Profile cleanup succeeded, but Auth account deletion failed.',
      authError: authDelErr.message,
      authCode: authDelErr.code,
      cleanupSummary,
    },
    500,
    corsHeaders,
  );
}

      return jsonResponse({ deleted: true, userId: targetUserId, cleanupSummary }, 200, corsHeaders);
    } catch {
      return jsonResponse({ error: 'User deletion service temporarily unavailable.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createAdminDeleteUserHandler({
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
