import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  getClientIpHash,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
  toInternalStudentAuthEmail,
} from '../_shared/http.ts';

export interface StudentLoginDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createAnonClient: () => any;
  createAdminClient: () => any;
  now?: () => number;
}

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

export function createStudentLoginHandler(deps: StudentLoginDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);
  const nowFn = deps.now ?? (() => Date.now());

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
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const enrollmentNumber = typeof body.enrollmentNumber === 'string'
        ? body.enrollmentNumber.trim().toUpperCase()
        : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!enrollmentNumber || !password || enrollmentNumber.includes('@')) {
        return jsonResponse({ error: 'Invalid enrollment number or password.' }, 401, corsHeaders);
      }

      const adminClient = deps.createAdminClient();
      const bucketKey = `slogin:${enrollmentNumber}:${getClientIpHash(req)}`;
      const nowMs = nowFn();

      // Atomic server-side rate limiting via service_role-only public RPC
      // (keeps private schema unexposed from PostgREST)
      const { data: allowed, error: rlErr } = await adminClient.rpc('check_and_bump_rate_limit', {
        p_bucket: bucketKey,
        p_max: MAX_ATTEMPTS,
        p_window_seconds: Math.floor(WINDOW_MS / 1000),
      });
      if (rlErr) {
        return jsonResponse({ error: 'Authentication service temporarily unavailable.' }, 500, corsHeaders);
      }
      if (allowed === false) {
        return jsonResponse(
          { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
          429,
          corsHeaders,
        );
      }

      // Resolve enrollment number internally — NEVER returned to the client
      const internalEmail = toInternalStudentAuthEmail(enrollmentNumber);
      const anonClient = deps.createAnonClient();
      const { data: authData, error: authErr } = await anonClient.auth.signInWithPassword({
        email: internalEmail,
        password,
      });

      if (authErr || !authData?.session || !authData?.user?.id) {
        return jsonResponse({ error: 'Invalid enrollment number or password.' }, 401, corsHeaders);
      }

      const { data: profile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active, must_change_password')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profErr || !profile || profile.role !== 'student' || profile.is_active !== true) {
        return jsonResponse({ error: 'This account is inactive or unavailable.' }, 403, corsHeaders);
      }

      // Clear rate limit bucket after verified successful sign-in
      await adminClient.rpc('clear_rate_limit', { p_bucket: bucketKey });

      return jsonResponse(
        {
          session: {
            access_token: authData.session.access_token,
            refresh_token: authData.session.refresh_token,
            expires_at: authData.session.expires_at,
            expires_in: authData.session.expires_in,
            token_type: authData.session.token_type,
          },
          user: { id: authData.user.id },
          mustChangePassword: Boolean(profile.must_change_password),
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Authentication service temporarily unavailable.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createStudentLoginHandler({
      allowedOrigin,
      isConfigured: () => Boolean(supabaseUrl && anonKey && serviceRoleKey),
      createAnonClient: () => createClient(supabaseUrl, anonKey, { auth: { persistSession: false } }),
      createAdminClient: () => createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } }),
    }),
  );
}
