import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  EMAIL_REGEX,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
  toInternalStudentAuthEmail,
  validateStrongPassword,
} from '../_shared/http.ts';

export interface AdminCreateUserDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
}

const ALLOWED_ROLES = new Set(['admin', 'teacher', 'student']);
const ENROLLMENT_REGEX = /^[A-Z0-9][A-Z0-9/_-]{2,31}$/;

async function provisionSingleAccount(
  adminClient: any,
  actorId: string,
  input: {
    role: string;
    firstName?: string | null;
    middleName?: string | null;
    surname?: string | null;
    fullName: string;
    tempPassword: string;
    department: string | null;
    branch?: string | null;
    designation: string | null;
    rawEmail: string;
    rawEnrollment: string;
    batchId: string | null;
    allowEnrollmentAsInitialPassword?: boolean;
  },
) {
  const {
    role,
    firstName = null,
    middleName = null,
    surname = null,
    fullName,
    tempPassword,
    department,
    branch = null,
    designation,
    rawEmail,
    rawEnrollment,
    batchId,
    allowEnrollmentAsInitialPassword = false,
  } = input;

  if (!ALLOWED_ROLES.has(role)) return { status: 400, error: 'Invalid role. Use admin, teacher, or student.' };
  const cleanFirst = typeof firstName === 'string' ? firstName.trim() || null : null;
  const cleanMiddle = typeof middleName === 'string' ? middleName.trim() || null : null;
  const cleanSurname = typeof surname === 'string' ? surname.trim() || null : null;
  const computedFullName = [cleanFirst, cleanMiddle, cleanSurname].filter(Boolean).join(' ') || fullName;
  if (!computedFullName) return { status: 400, error: 'Full name is required.' };

  if (role === 'student') {
    if (!rawEnrollment || rawEnrollment.includes('@') || !ENROLLMENT_REGEX.test(rawEnrollment)) {
      return { status: 400, error: 'A valid enrollment number is required for students.' };
    }
    if (rawEmail && (!EMAIL_REGEX.test(rawEmail) || rawEmail.endsWith('@students.vll.internal'))) {
      return { status: 400, error: 'Please provide a valid optional email address.' };
    }
  } else {
    if (!rawEmail || !EMAIL_REGEX.test(rawEmail) || rawEmail.endsWith('@students.vll.internal')) {
      return { status: 400, error: 'A valid email address is required for teacher and admin accounts.' };
    }
  }

  // Bulk student pre-enrollment uses enrollmentNumber as initial temporary password
  // and enforces strong password change on first login via must_change_password = true.
  if (!(allowEnrollmentAsInitialPassword && role === 'student' && tempPassword === rawEnrollment)) {
    const pwdError = validateStrongPassword(tempPassword, [rawEnrollment || null, rawEmail || null]);
    if (pwdError) return { status: 400, error: pwdError };
  }

  if (role === 'student') {
    const { data: dupRoll } = await adminClient
      .from('profiles')
      .select('id')
      .eq('enrollment_number', rawEnrollment)
      .maybeSingle();
    if (dupRoll) return { status: 409, error: 'An account with this enrollment number already exists.' };
  }
  if (rawEmail) {
    const { data: dupEmail } = await adminClient
      .from('profiles')
      .select('id')
      .eq('email', rawEmail)
      .maybeSingle();
    if (dupEmail) return { status: 409, error: 'An account with this email already exists.' };
  }
  if (role === 'student' && batchId) {
    const { data: batch } = await adminClient
      .from('batches')
      .select('id, is_active')
      .eq('id', batchId)
      .maybeSingle();
    if (!batch || batch.is_active !== true) {
      return { status: 400, error: 'Selected batch does not exist or is inactive.' };
    }
  }

  const authEmail = role === 'student' ? toInternalStudentAuthEmail(rawEnrollment) : rawEmail;
  const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
    email: authEmail,
    password: tempPassword,
    email_confirm: true,
    user_metadata: { full_name: computedFullName },
    app_metadata: { provisioned_by_admin: true, role },
  });

  if (authErr || !createdAuth?.user?.id) {
    const msg = String(authErr?.message ?? '');
    const isDup = msg.toLowerCase().includes('already') || msg.toLowerCase().includes('registered');
    return {
      status: isDup ? 409 : 400,
      error: isDup ? 'An account with these credentials already exists.' : 'Unable to create authentication account.',
    };
  }

  const createdAuthUserId = createdAuth.user.id;
  try {
    const { data: profile, error: profErr } = await adminClient
      .from('profiles')
      .insert({
        id: createdAuthUserId,
        role,
        enrollment_number: role === 'student' ? rawEnrollment : null,
        email: rawEmail || null,
        first_name: cleanFirst,
        middle_name: cleanMiddle,
        surname: cleanSurname,
        full_name: computedFullName,
        department,
        branch: typeof branch === 'string' ? branch.trim() || null : null,
        designation: role === 'student' ? null : designation,
        is_active: true,
        must_change_password: true,
        created_by: actorId,
      })
      .select('id, role, enrollment_number, email, first_name, middle_name, surname, full_name, department, branch, designation, is_active, must_change_password, profile_completed, created_at')
      .single();

    if (profErr || !profile) {
      await adminClient.auth.admin.deleteUser(createdAuthUserId);
      return { status: 500, error: 'Failed to create user profile. Account creation was rolled back.' };
    }

    if (role === 'student' && batchId) {
      const { error: memErr } = await adminClient.from('student_batch_memberships').insert({
        student_id: createdAuthUserId,
        batch_id: batchId,
        is_active: true,
        assigned_by: actorId,
      });
      if (memErr) {
        await adminClient.from('profiles').delete().eq('id', createdAuthUserId);
        await adminClient.auth.admin.deleteUser(createdAuthUserId);
        return { status: 500, error: 'Failed to assign initial batch. Account creation was rolled back.' };
      }
    }

    await adminClient.from('audit_logs').insert({
      actor_id: actorId,
      action: 'user.created',
      target_type: 'profile',
      target_id: createdAuthUserId,
      metadata_json: { role, batch_id: batchId },
    });

    return { status: 201, profile };
  } catch {
    try {
      await adminClient.auth.admin.deleteUser(createdAuthUserId);
    } catch {
      // Best-effort cleanup
    }
    return { status: 500, error: 'Account provisioning failed and was rolled back.' };
  }
}

export function createAdminCreateUserHandler(deps: AdminCreateUserDeps) {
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

    const adminClient = deps.createAdminClient();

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

      // Bulk student pre-enrollment (enrollment number only; initial password = enrollment number)
      if (body.action === 'bulk-students') {
        const rows = Array.isArray(body.students) ? body.students : [];
        if (rows.length === 0 || rows.length > 200) {
          return jsonResponse({ error: 'Provide between 1 and 200 enrollment numbers.' }, 400, corsHeaders);
        }

        const defaultBatchId = typeof body.defaultBatchId === 'string' ? body.defaultBatchId.trim() || null : null;
        if (defaultBatchId) {
          const { data: defBatch } = await adminClient
            .from('batches')
            .select('id, is_active')
            .eq('id', defaultBatchId)
            .maybeSingle();
          if (!defBatch || defBatch.is_active !== true) {
            return jsonResponse({ error: 'Selected default target batch does not exist or is inactive.' }, 400, corsHeaders);
          }
        }

        const results: Array<{
          enrollmentNumber: string;
          fullName: string;
          batchId: string | null;
          status: 'created' | 'failed';
          error?: string;
        }> = [];

        for (const item of rows) {
          const rawEnrollment = typeof item?.enrollmentNumber === 'string'
            ? item.enrollmentNumber.trim().toUpperCase()
            : '';
          const fullName = typeof item?.fullName === 'string' && item.fullName.trim()
            ? item.fullName.trim()
            : rawEnrollment;
          const rawEmail = typeof item?.email === 'string' ? item.email.trim().toLowerCase() : '';
          const department = typeof item?.department === 'string' ? item.department.trim() || null : null;
          const batchId = (typeof item?.batchId === 'string' ? item.batchId.trim() || null : null) ?? defaultBatchId;

          if (!batchId) {
            results.push({
              enrollmentNumber: rawEnrollment || '(missing)',
              fullName: fullName || '(missing)',
              batchId: null,
              status: 'failed',
              error: 'Target batch is required.',
            });
            continue;
          }

          const outcome = await provisionSingleAccount(adminClient, actorId, {
            role: 'student',
            fullName,
            tempPassword: rawEnrollment,
            department,
            designation: null,
            rawEmail,
            rawEnrollment,
            batchId,
            allowEnrollmentAsInitialPassword: true,
          });

          if (outcome.status === 201) {
            results.push({
              enrollmentNumber: rawEnrollment,
              fullName,
              batchId,
              status: 'created',
            });
          } else {
            results.push({
              enrollmentNumber: rawEnrollment || '(missing)',
              fullName: fullName || '(missing)',
              batchId,
              status: 'failed',
              error: outcome.error,
            });
          }
        }

        const createdCount = results.filter((r) => r.status === 'created').length;
        return jsonResponse(
          {
            createdCount,
            failedCount: results.length - createdCount,
            results,
          },
          200,
          corsHeaders,
        );
      }

      // Single user provisioning
      const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
      const middleName = typeof body.middleName === 'string' ? body.middleName.trim() : '';
      const surname = typeof body.surname === 'string' ? body.surname.trim() : '';
      const legacyFullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const outcome = await provisionSingleAccount(adminClient, actorId, {
        role: typeof body.role === 'string' ? body.role.trim().toLowerCase() : '',
        firstName: firstName || null,
        middleName: middleName || null,
        surname: surname || null,
        fullName: [firstName, middleName, surname].filter(Boolean).join(' ') || legacyFullName,
        tempPassword: typeof body.tempPassword === 'string' ? body.tempPassword : '',
        department: typeof body.department === 'string' ? body.department.trim() || null : null,
        branch: typeof body.branch === 'string' ? body.branch.trim() || null : null,
        designation: typeof body.designation === 'string' ? body.designation.trim() || null : null,
        rawEmail: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
        rawEnrollment: typeof body.enrollmentNumber === 'string' ? body.enrollmentNumber.trim().toUpperCase() : '',
        batchId: typeof body.batchId === 'string' ? body.batchId.trim() || null : null,
      });

      if (outcome.status !== 201) {
        return jsonResponse({ error: outcome.error ?? 'User creation failed.' }, outcome.status, corsHeaders);
      }
      return jsonResponse({ profile: outcome.profile }, 201, corsHeaders);
    } catch {
      return jsonResponse({ error: 'User provisioning service temporarily unavailable.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createAdminCreateUserHandler({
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
