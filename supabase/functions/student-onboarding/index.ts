import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://virtual-language-lab.netlify.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export interface StudentOnboardingDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => {
    auth: {
      getUser: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
    };
  };
  createAdminClient: () => {
    from: (table: string) => any;
    auth: {
      admin: {
        getUserById: (id: string) => Promise<{
          data: { user: { id: string; email?: string | null } | null };
          error: { message?: string } | null;
        }>;
        createUser: (params: Record<string, unknown>) => Promise<{
          data: { user: { id: string } | null };
          error: { message?: string } | null;
        }>;
        updateUserById: (
          id: string,
          params: Record<string, unknown>,
        ) => Promise<{ data: { user: { id: string } | null }; error: { message?: string } | null }>;
      };
    };
  };
}

function parseAllowedOrigins(raw: string): string[] {
  const list = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

function resolveAllowedOrigin(req: Request, allowedOrigins: string[]): string | null {
  const origin = req.headers.get('Origin')?.trim() ?? '';
  if (!origin) return allowedOrigins[0] ?? DEFAULT_ALLOWED_ORIGINS[0];
  return allowedOrigins.includes(origin) ? origin : null;
}

function buildCorsHeaders(allowedOrigin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function classifyCreateUserError(message: string): { status: number; safeError: string } {
  const lower = message.toLowerCase();
  if (lower.includes('already') || lower.includes('registered') || lower.includes('duplicate')) {
    return {
      status: 409,
      safeError:
        'This enrollment account is already initialized. Sign in with your current password or use Forgot Password.',
    };
  }
  if (lower.includes('database error saving new user')) {
    return {
      status: 500,
      safeError:
        'Database setup error while initializing student profile. Ensure SQL migration 20261220030000_student_onboarding_and_password_reset_requests.sql has been executed in Supabase.',
    };
  }
  if (lower.includes('inactive') || lower.includes('batch')) {
    return {
      status: 403,
      safeError: 'Your enrollment or assigned batch is currently inactive. Contact the administrator.',
    };
  }
  return {
    status: 500,
    safeError: `Unable to initialize first-time student account (${message || 'Auth error'}).`,
  };
}

function validateStrongPassword(pwd: string, rollNumber: string | null): string | null {
  if (pwd.length < 8 || pwd.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  if (!/[A-Z]/.test(pwd) || !/[a-z]/.test(pwd) || !/[0-9]/.test(pwd) || !/[^A-Za-z0-9]/.test(pwd)) {
    return 'Password must include uppercase, lowercase, number, and special character.';
  }
  if (rollNumber && pwd.trim().toUpperCase() === rollNumber.trim().toUpperCase()) {
    return 'New password cannot be the same as your Enrollment Number.';
  }
  return null;
}

export function createStudentOnboardingHandler(deps: StudentOnboardingDeps) {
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

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    }
    if (!deps.isConfigured()) {
      return jsonResponse({ error: 'Function configuration error.' }, 500, corsHeaders);
    }

    try {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const adminClient = deps.createAdminClient();

      // ======================================================================
      // ACTION: complete-password-setup
      // Server-verified mandatory password change: updates Supabase Auth first
      // via service_role, and clears onboarding flags ONLY if Auth succeeds.
      // ======================================================================
      if (body.action === 'complete-password-setup') {
        const authHeader = req.headers.get('Authorization') ?? '';
        if (!authHeader.startsWith('Bearer ') || authHeader.trim() === 'Bearer') {
          return jsonResponse({ error: 'Unauthorized: Bearer token required.' }, 401, corsHeaders);
        }

        const callerClient = deps.createCallerClient(authHeader);
        const { data: userData, error: userErr } = await callerClient.auth.getUser();
        if (userErr || !userData?.user?.id) {
          return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
        }

        const studentId = userData.user.id;
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

        const { data: studentProfile, error: profErr } = await adminClient
          .from('profiles')
          .select('id, role, roll_number, is_active, must_change_password, password_reset_required')
          .eq('id', studentId)
          .single();

        if (
          profErr ||
          !studentProfile ||
          studentProfile.role !== 'student' ||
          studentProfile.is_active !== true
        ) {
          return jsonResponse(
            { error: 'Forbidden: only active student accounts can complete password setup.' },
            403,
            corsHeaders,
          );
        }

        const policyError = validateStrongPassword(newPassword, studentProfile.roll_number);
        if (policyError) {
          return jsonResponse({ error: policyError }, 400, corsHeaders);
        }

        const { error: authUpdateErr } = await adminClient.auth.admin.updateUserById(studentId, {
          password: newPassword,
        });
        if (authUpdateErr) {
          return jsonResponse(
            { error: 'Failed to update Auth password. Onboarding flags were not cleared.' },
            500,
            corsHeaders,
          );
        }

        const { data: updatedProfile, error: clearErr } = await adminClient
          .from('profiles')
          .update({
            must_change_password: false,
            password_reset_required: false,
          })
          .eq('id', studentId)
          .select('*')
          .single();

        if (clearErr || !updatedProfile) {
          return jsonResponse(
            { error: 'Password updated, but failed to finalize onboarding status.' },
            500,
            corsHeaders,
          );
        }

        return jsonResponse({ profile: updatedProfile }, 200, corsHeaders);
      }

      // ======================================================================
      // DEFAULT ACTION: Enrollment / Email Login Resolution & First-Time Init
      // ======================================================================
      const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (!identifier || !password) {
        return jsonResponse(
          { error: 'Username / Enrollment Number and Password are required.' },
          400,
          corsHeaders,
        );
      }

      if (identifier.includes('@')) {
        const cleanEmail = identifier.toLowerCase();
        const { data: profileRow } = await adminClient
          .from('profiles')
          .select('id, role, is_active')
          .ilike('email', cleanEmail)
          .maybeSingle();

        if (profileRow?.id) {
          if (profileRow.is_active === false) {
            return jsonResponse(
              { error: 'This account is currently deactivated. Please contact the administrator.' },
              403,
              corsHeaders,
            );
          }
          const { data: authData } = await adminClient.auth.admin.getUserById(profileRow.id);
          if (authData?.user?.email) {
            return jsonResponse({ authEmail: authData.user.email }, 200, corsHeaders);
          }
        }
        return jsonResponse({ authEmail: cleanEmail }, 200, corsHeaders);
      }

      const roll = identifier.toUpperCase();

      const { data: existingProfile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('role', 'student')
        .ilike('roll_number', roll)
        .maybeSingle();

      if (profErr) {
        return jsonResponse(
          { error: 'Temporary backend error while verifying student account.' },
          500,
          corsHeaders,
        );
      }

      if (existingProfile?.id) {
        if (existingProfile.is_active === false) {
          return jsonResponse(
            { error: 'This account is currently deactivated. Please contact the administrator.' },
            403,
            corsHeaders,
          );
        }
        const { data: authData, error: authErr } = await adminClient.auth.admin.getUserById(
          existingProfile.id,
        );
        if (authErr || !authData?.user?.email) {
          return jsonResponse({ error: 'Invalid enrollment number or password.' }, 401, corsHeaders);
        }
        return jsonResponse({ authEmail: authData.user.email }, 200, corsHeaders);
      }

      const { data: enrollment, error: enrErr } = await adminClient
        .from('student_enrollments')
        .select('id, enrollment_number, batch_id, status, linked_profile_id')
        .ilike('enrollment_number', roll)
        .maybeSingle();

      if (enrErr) {
        return jsonResponse(
          { error: 'Temporary backend error while checking enrollment.' },
          500,
          corsHeaders,
        );
      }

      if (!enrollment) {
        return jsonResponse(
          { error: 'Invalid enrollment number or initial password.' },
          401,
          corsHeaders,
        );
      }
      if (enrollment.linked_profile_id || enrollment.status === 'registered') {
        return jsonResponse(
          { error: 'This enrollment number is already initialized. Sign in with your updated password.' },
          409,
          corsHeaders,
        );
      }
      if (enrollment.status !== 'pending' || !enrollment.batch_id) {
        return jsonResponse(
          { error: 'This enrollment record is not active or has no batch assigned.' },
          403,
          corsHeaders,
        );
      }

      if (password.trim().toUpperCase() !== enrollment.enrollment_number.trim().toUpperCase()) {
        return jsonResponse(
          { error: 'Invalid enrollment number or initial password.' },
          401,
          corsHeaders,
        );
      }

      const { data: batch } = await adminClient
        .from('batches')
        .select('id, is_active')
        .eq('id', enrollment.batch_id)
        .maybeSingle();

      if (!batch || batch.is_active === false) {
        return jsonResponse(
          { error: 'Your assigned batch is not active. Please contact the administrator.' },
          403,
          corsHeaders,
        );
      }

      const normalizedRoll = enrollment.enrollment_number.trim().toUpperCase();
      const internalAuthEmail = `${normalizedRoll.toLowerCase()}@student.vll.local`;

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: internalAuthEmail,
        password,
        email_confirm: true,
        user_metadata: { roll_number: normalizedRoll },
        app_metadata: {
          provisioned_student_enrollment: 'true',
          enrollment_number: normalizedRoll,
        },
      });

      if (createErr || !created?.user?.id) {
        const msg = String(createErr?.message ?? 'Unknown Auth error');
        const classified = classifyCreateUserError(msg);
        return jsonResponse({ error: classified.safeError }, classified.status, corsHeaders);
      }

      return jsonResponse(
        { authEmail: internalAuthEmail, firstTimeProvisioned: true },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Temporary backend error.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createStudentOnboardingHandler({
      allowedOrigin,
      isConfigured: () => Boolean(supabaseUrl && anonKey && serviceRoleKey),
      createCallerClient: (authHeader) =>
        createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
        }),
      createAdminClient: () => createClient(supabaseUrl, serviceRoleKey),
    }),
  );
}
