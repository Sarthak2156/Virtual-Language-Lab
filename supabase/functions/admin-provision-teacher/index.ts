import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://virtual-language-lab.netlify.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 150;
const MAX_FIELD_LENGTH = 120;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export interface ProvisionTeacherDeps {
  allowedOrigin: string;
  createCallerClient: (authHeader: string) => {
    auth: {
      getUser: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
    };
  };
  createAdminClient: () => {
    from: (table: string) => any;
    auth: {
      admin: {
        createUser: (params: Record<string, unknown>) => Promise<{
          data: { user: { id: string } | null };
          error: { message?: string } | null;
        }>;
        deleteUser: (userId: string) => Promise<{ error: { message?: string } | null }>;
      };
      resetPasswordForEmail: (
        email: string,
        options?: { redirectTo?: string },
      ) => Promise<{ error: { message?: string } | null }>;
    };
  };
  isConfigured: () => boolean;
  auditLog?: (entry: Record<string, unknown>) => void;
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

function generateOneTimePassword(): string {
  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  return `${Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('')}!Aa1`;
}

function maskEmail(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***${domain}`;
}

export function createProvisionTeacherHandler(deps: ProvisionTeacherDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);
  const logAudit =
    deps.auditLog ??
    ((entry: Record<string, unknown>) => {
      console.info(JSON.stringify({ service: 'admin-provision-teacher', ...entry }));
    });

  return async (req: Request): Promise<Response> => {
    // 1. Strict CORS check: reject any present, disallowed Origin.
    //    Note: CORS does NOT replace server-side JWT & Admin role verification below.
    const matchedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!matchedOrigin) {
      logAudit({
        event: 'teacher_provision_rejected',
        reason: 'disallowed_origin',
        origin: req.headers.get('Origin') ?? 'unknown',
        timestamp: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ error: 'Forbidden: origin not allowed.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
      });
    }

    const corsHeaders = buildCorsHeaders(matchedOrigin);
    const allowedOrigin = matchedOrigin;

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    }

    if (!deps.isConfigured()) {
      return jsonResponse({ error: 'Server configuration is incomplete.' }, 500, corsHeaders);
    }

    try {
      // 2. Authenticate caller via Supabase Bearer JWT (`auth.getUser()`).
      const authHeader = req.headers.get('Authorization') ?? '';
      if (!authHeader.startsWith('Bearer ') || authHeader.trim() === 'Bearer') {
        return jsonResponse({ error: 'Unauthorized: Bearer token required.' }, 401, corsHeaders);
      }

      const callerClient = deps.createCallerClient(authHeader);
      const { data: userData, error: userErr } = await callerClient.auth.getUser();
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }

      const actorAdminId = userData.user.id;

      // 3. Authorize caller using service-role profile lookup.
      //    Never trust frontend role, user_metadata, email, or Origin as proof of Admin access.
      const adminClient = deps.createAdminClient();
      const { data: callerProfile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', actorAdminId)
        .single();

      if (
        profErr ||
        !callerProfile ||
        callerProfile.role !== 'admin' ||
        callerProfile.is_active !== true
      ) {
        logAudit({
          event: 'teacher_provision_denied',
          reason: 'not_active_admin',
          actorAdminId,
          timestamp: new Date().toISOString(),
        });
        return jsonResponse(
          { error: 'Forbidden: only active Admin accounts can provision teachers.' },
          403,
          corsHeaders,
        );
      }

      // 4. Parse & validate request body strictly.
      let body: Record<string, unknown>;
      try {
        const parsed = await req.json();
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return jsonResponse({ error: 'Request body must be a JSON object.' }, 400, corsHeaders);
        }
        body = parsed as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const rawDesignation = typeof body.designation === 'string' ? body.designation.trim() : '';
      const rawDepartment = typeof body.department === 'string' ? body.department.trim() : '';

      if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
        return jsonResponse(
          { error: 'isActive must be a boolean value (true or false).' },
          400,
          corsHeaders,
        );
      }
      const isActive = body.isActive === undefined ? true : body.isActive;

      const mode = body.mode === 'password' ? 'password' : body.mode === 'invite' ? 'invite' : '';
      const temporaryPassword =
        typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';

      if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
        return jsonResponse({ error: 'A valid teacher email address is required.' }, 400, corsHeaders);
      }
      if (!fullName || fullName.length > MAX_NAME_LENGTH) {
        return jsonResponse(
          { error: `Teacher name is required (max ${MAX_NAME_LENGTH} characters).` },
          400,
          corsHeaders,
        );
      }
      if (rawDesignation.length > MAX_FIELD_LENGTH) {
        return jsonResponse(
          { error: `Designation must be at most ${MAX_FIELD_LENGTH} characters.` },
          400,
          corsHeaders,
        );
      }
      if (rawDepartment.length > MAX_FIELD_LENGTH) {
        return jsonResponse(
          { error: `Department must be at most ${MAX_FIELD_LENGTH} characters.` },
          400,
          corsHeaders,
        );
      }
      if (!mode) {
        return jsonResponse(
          { error: 'Provisioning mode must be "invite" or "password".' },
          400,
          corsHeaders,
        );
      }
      if (
        mode === 'password' &&
        (temporaryPassword.length < MIN_PASSWORD_LENGTH ||
          temporaryPassword.length > MAX_PASSWORD_LENGTH)
      ) {
        return jsonResponse(
          {
            error: `Initial password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
          },
          400,
          corsHeaders,
        );
      }

      const designation = rawDesignation || null;
      const department = rawDepartment || null;
      const maskedTargetEmail = maskEmail(email);

      // 5. Reject conflicts with student enrollments and existing profiles BEFORE Auth creation.
      //    Note: Application pre-checks are UX-only; migration 20261219070000 enforces
      //    transactional uniqueness via pg_advisory_xact_lock + profiles_email_ci_uidx.
      const [enrollmentRes, existingProfileRes] = await Promise.all([
        adminClient.from('student_enrollments').select('id').ilike('email', email).maybeSingle(),
        adminClient.from('profiles').select('id, role').ilike('email', email).maybeSingle(),
      ]);

      if (enrollmentRes.error || existingProfileRes.error) {
        return jsonResponse(
          { error: 'Unable to validate account conflicts right now.' },
          500,
          corsHeaders,
        );
      }
      if (enrollmentRes.data) {
        logAudit({
          event: 'teacher_provision_conflict',
          reason: 'matches_student_enrollment',
          actorAdminId,
          targetEmail: maskedTargetEmail,
          timestamp: new Date().toISOString(),
        });
        return jsonResponse(
          {
            error:
              'This email matches an existing student enrollment record and cannot be provisioned as a teacher.',
          },
          409,
          corsHeaders,
        );
      }
      if (existingProfileRes.data) {
        logAudit({
          event: 'teacher_provision_conflict',
          reason: 'duplicate_email',
          actorAdminId,
          targetEmail: maskedTargetEmail,
          timestamp: new Date().toISOString(),
        });
        return jsonResponse(
          { error: 'An account with this email already exists.' },
          409,
          corsHeaders,
        );
      }

      // 6. Provision Auth user with trusted app_metadata flag matching private.handle_new_user().
      const passwordToSet = mode === 'invite' ? generateOneTimePassword() : temporaryPassword;

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password: passwordToSet,
        email_confirm: true,
        user_metadata: { full_name: fullName, department, designation },
        app_metadata: { provisioned_by_admin: 'true' },
      });

      if (createErr || !created?.user?.id) {
        const rawErrMsg = String(createErr?.message ?? '');
        const lowerMsg = rawErrMsg.toLowerCase();
        const isConflict =
          lowerMsg.includes('already') ||
          lowerMsg.includes('registered') ||
          lowerMsg.includes('duplicate') ||
          lowerMsg.includes('enrollment');
        const isDbTriggerError = lowerMsg.includes('database error saving new user');

        logAudit({
          event: 'teacher_provision_failed',
          reason: isConflict
            ? 'auth_create_conflict'
            : isDbTriggerError
              ? 'auth_create_db_trigger_error'
              : 'auth_create_failed',
          detail: rawErrMsg.slice(0, 160),
          actorAdminId,
          targetEmail: maskedTargetEmail,
          mode,
          timestamp: new Date().toISOString(),
        });

        if (isConflict) {
          return jsonResponse(
            { error: 'Teacher email is already registered or conflicts with a student enrollment.' },
            409,
            corsHeaders,
          );
        }
        if (isDbTriggerError) {
          return jsonResponse(
            {
              error:
                'Database trigger error saving teacher profile. Confirm latest SQL migrations (including 20261220030000) are applied in Supabase.',
            },
            500,
            corsHeaders,
          );
        }
        return jsonResponse(
          {
            error:
              'Unable to create teacher Auth account. Verify email format and password policy.',
          },
          400,
          corsHeaders,
        );
      }

      // Only track the ID returned by createUser() so cleanup NEVER deletes a pre-existing user.
      const newlyCreatedUserId = created.user.id;

      // 7. Confirm & finalize profile fields via service_role (auth.uid() is NULL, permitted by trigger).
      const { data: updatedProfile, error: updateErr } = await adminClient
        .from('profiles')
        .update({
          role: 'teacher',
          full_name: fullName,
          designation,
          department,
          is_active: isActive,
        })
        .eq('id', newlyCreatedUserId)
        .select('id, email, full_name, role, designation, department, is_active, created_at')
        .single();

      if (updateErr || !updatedProfile) {
        const { error: cleanupErr } = await adminClient.auth.admin.deleteUser(newlyCreatedUserId);
        logAudit({
          event: 'teacher_provision_failed',
          reason: cleanupErr ? 'profile_update_and_cleanup_failed' : 'profile_update_failed_cleaned_up',
          actorAdminId,
          targetEmail: maskedTargetEmail,
          targetUserId: newlyCreatedUserId,
          mode,
          timestamp: new Date().toISOString(),
        });
        return jsonResponse(
          {
            error: cleanupErr
              ? 'Teacher profile verification failed and automatic cleanup requires admin attention.'
              : 'Teacher profile verification failed. The newly created Auth account was safely removed.',
          },
          500,
          corsHeaders,
        );
      }

      // 8. In invite mode, trigger password-setup email and clearly distinguish API acceptance
      //    from confirmed inbox delivery.
      let emailRequestAccepted = false;
      let deliveryStatus: 'accepted_not_confirmed' | 'failed' | 'not_applicable' = 'not_applicable';
      let notice = 'Teacher account created with initial password.';
      if (mode === 'invite') {
        const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(email, {
          redirectTo: allowedOrigin,
        });
        if (resetErr) {
          emailRequestAccepted = false;
          deliveryStatus = 'failed';
          notice =
            'Teacher account created, but the password-setup email request failed. Please retry password reset.';
          logAudit({
            event: 'teacher_provision_invite_email_failed',
            actorAdminId,
            targetEmail: maskedTargetEmail,
            targetUserId: newlyCreatedUserId,
            mode,
            timestamp: new Date().toISOString(),
          });
        } else {
          emailRequestAccepted = true;
          deliveryStatus = 'accepted_not_confirmed';
          notice =
            'Teacher account provisioned. Password-setup email request was accepted by the auth server; inbox delivery is not guaranteed.';
        }
      }

      logAudit({
        event: 'teacher_provision_succeeded',
        actorAdminId,
        targetEmail: maskedTargetEmail,
        targetUserId: newlyCreatedUserId,
        mode,
        emailRequestAccepted,
        deliveryStatus,
        isActive,
        timestamp: new Date().toISOString(),
      });

      return jsonResponse(
        {
          teacher: updatedProfile,
          mode,
          emailRequestAccepted,
          deliveryStatus,
          notice,
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Unexpected server error.' }, 500, corsHeaders);
    }
  };
}

// Deno runtime entry point (ignored during local Node/Vitest unit tests)
if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin =
    Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createProvisionTeacherHandler({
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
