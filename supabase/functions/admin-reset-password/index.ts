import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
  validateStrongPassword,
} from '../_shared/http.ts';

export interface AdminResetPasswordDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
}

export function createAdminResetPasswordHandler(deps: AdminResetPasswordDeps) {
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
      if (!authHeader.startsWith('Bearer ') || authHeader.trim() === 'Bearer') {
        return jsonResponse({ error: 'Unauthorized: Bearer token required.' }, 401, corsHeaders);
      }

      const token = authHeader.slice('Bearer '.length).trim();
      const callerClient = deps.createCallerClient(authHeader);
      const { data: callerData, error: callerErr } = await callerClient.auth.getUser(token);
      if (callerErr || !callerData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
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
      const newTempPassword = typeof body.tempPassword === 'string' ? body.tempPassword : '';
      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() || null : null;

      if (!targetUserId) {
        return jsonResponse({ error: 'Target userId is required.' }, 400, corsHeaders);
      }

      const { data: targetProfile } = await adminClient
        .from('profiles')
        .select('id, role, enrollment_number, email, is_active')
        .eq('id', targetUserId)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Target user profile not found.' }, 404, corsHeaders);
      }

      const pwdError = validateStrongPassword(newTempPassword, [
        targetProfile.enrollment_number,
        targetProfile.email,
      ]);
      if (pwdError) {
        return jsonResponse({ error: pwdError }, 400, corsHeaders);
      }

      // 1. Update Auth password
      const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: newTempPassword,
      });
      if (authErr) {
        return jsonResponse({ error: 'Failed to reset user password.' }, 500, corsHeaders);
      }

      // 2. Force password change on next login
      const { error: flagErr } = await adminClient
        .from('profiles')
        .update({ must_change_password: true })
        .eq('id', targetUserId);

      if (flagErr) {
        return jsonResponse(
          { error: 'Password was reset, but failed to flag mandatory password change.' },
          500,
          corsHeaders,
        );
      }

      // 3. Resolve linked reset request if provided
      if (requestId) {
        await adminClient
          .from('password_reset_requests')
          .update({
            status: 'resolved',
            resolved_by: actorId,
            resolved_at: new Date().toISOString(),
            resolution_note: 'Temporary password issued by administrator.',
          })
          .eq('id', requestId);
      }

      await adminClient.from('audit_logs').insert({
        actor_id: actorId,
        action: 'password.reset_by_admin',
        target_type: 'profile',
        target_id: targetUserId,
        metadata_json: { request_id: requestId, target_role: targetProfile.role },
      });

      return jsonResponse({ reset: true, userId: targetUserId }, 200, corsHeaders);
    } catch {
      return jsonResponse({ error: 'Password reset service temporarily unavailable.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createAdminResetPasswordHandler({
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
