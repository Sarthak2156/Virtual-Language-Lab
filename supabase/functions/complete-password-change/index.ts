import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
  validateStrongPassword,
} from '../_shared/http.ts';

export interface CompletePasswordChangeDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
}

export function createCompletePasswordChangeHandler(deps: CompletePasswordChangeDeps) {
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

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const token = authHeader.slice('Bearer '.length).trim();
      const callerClient = deps.createCallerClient(authHeader);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }

      const userId = userData.user.id;
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const adminClient = deps.createAdminClient();

      const { data: profile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, enrollment_number, email, is_active, must_change_password')
        .eq('id', userId)
        .maybeSingle();

      if (profErr) {
        console.error('[complete-password-change] profile lookup failed:', profErr.code ?? 'unknown', profErr.message ?? '');
        return jsonResponse(
          { error: `Unable to verify account status (${profErr.code || 'DB error'}).` },
          500,
          corsHeaders,
        );
      }

      if (!profile || profile.is_active !== true) {
        return jsonResponse({ error: 'Forbidden: active account required.' }, 403, corsHeaders);
      }

      // Voluntary password changes (after initial forced setup) require verifying the current password.
      if (profile.must_change_password !== true) {
        if (!currentPassword) {
          return jsonResponse({ error: 'Current password is required.' }, 400, corsHeaders);
        }
        const authEmail = userData.user.email ?? '';
        if (!authEmail) {
          return jsonResponse({ error: 'Unable to verify current credentials.' }, 400, corsHeaders);
        }
        const { error: verifyErr } = await callerClient.auth.signInWithPassword({
          email: authEmail,
          password: currentPassword,
        });
        if (verifyErr) {
          return jsonResponse({ error: 'Current password is incorrect.' }, 401, corsHeaders);
        }
      }

      const policyError = validateStrongPassword(newPassword, [profile.enrollment_number, profile.email]);
      if (policyError) {
        return jsonResponse({ error: policyError }, 400, corsHeaders);
      }

      // 1. Update password in Supabase Auth FIRST
      const { error: authErr } = await adminClient.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (authErr) {
        return jsonResponse(
          { error: 'Unable to update password in authentication service. Password change flag was not cleared.' },
          500,
          corsHeaders,
        );
      }

      // 2. Clear must_change_password ONLY after Auth update succeeds
      const { data: updatedProfile, error: updateErr } = await adminClient
        .from('profiles')
        .update({
          must_change_password: false,
          password_changed_at: new Date().toISOString(),
        })
        .eq('id', userId)
        .select('id, role, enrollment_number, email, first_name, middle_name, surname, full_name, department, branch, designation, is_active, must_change_password, profile_completed, password_changed_at')
        .single();

      if (updateErr || !updatedProfile) {
        return jsonResponse(
          { error: 'Password updated, but failed to finalize account status. Please sign in again or contact admin.' },
          500,
          corsHeaders,
        );
      }

      await adminClient.from('audit_logs').insert({
        actor_id: userId,
        action: 'password.changed',
        target_type: 'profile',
        target_id: userId,
        metadata_json: { was_forced: Boolean(profile.must_change_password) },
      });

      return jsonResponse({ profile: updatedProfile }, 200, corsHeaders);
    } catch {
      return jsonResponse({ error: 'Password change service temporarily unavailable.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createCompletePasswordChangeHandler({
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
