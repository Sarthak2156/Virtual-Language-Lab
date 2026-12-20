import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import { formatEdgeFunctionError } from '../utils/edgeFunctionError.js';
import { clearProgress } from '../engine/storage.js';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    );
  }
}

/**
 * Fetch the authenticated user's profile row from public.profiles.
 * @param {string} userId
 * @returns {Promise<object | null>}
 */
const VALID_ROLES = new Set(['student', 'teacher', 'admin']);

export async function fetchProfile(userId) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Unable to load user profile.');
  }
  return data ?? null;
}

/**
 * Fetch the student's assigned batch (via student_batches) and allocated teacher(s)
 * (via teacher_batches). Returns null/empty safely if not yet allocated.
 * @param {object | null} profile
 * @returns {Promise<{ batch: object | null, teachers: Array<object> }>}
 */
export async function fetchStudentAllocation(profile) {
  if (!isSupabaseConfigured || !supabase || !profile?.id || profile.role !== 'student') {
    return { batch: null, teachers: [] };
  }

  const membershipRes = await supabase
    .from('student_batches')
    .select('batch_id')
    .eq('student_id', profile.id)
    .maybeSingle();

  const batchId = membershipRes.error ? null : membershipRes.data?.batch_id ?? null;
  if (!batchId) {
    return { batch: null, teachers: [] };
  }

  const [batchRes, tbRes] = await Promise.all([
    supabase
      .from('batches')
      .select('id, name, department, semester, academic_year')
      .eq('id', batchId)
      .maybeSingle(),
    supabase
      .from('teacher_batches')
      .select('teacher_id, subject_code')
      .eq('batch_id', batchId),
  ]);

  const batch = batchRes.error ? null : batchRes.data ?? null;
  const teacherLinks = tbRes.error ? [] : tbRes.data ?? [];

  if (teacherLinks.length === 0) {
    return { batch, teachers: [] };
  }

  const teacherIds = [...new Set(teacherLinks.map((t) => t.teacher_id))];
  const teachersRes = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .in('id', teacherIds)
    .eq('role', 'teacher');

  const teachers = teachersRes.error ? [] : teachersRes.data ?? [];
  return { batch, teachers };
}

/**
 * Register a new student account via Supabase Auth.
 * Role is never trusted from frontend metadata; the database trigger forces 'student'.
 * @param {object} params
 * @returns {Promise<{ user: object | null, session: object | null, profile: object | null, requiresEmailConfirmation: boolean }>}
 */
export async function registerStudent({
  email,
  password,
  fullName,
  rollNumber,
  department,
  semester,
}) {
  ensureConfigured();
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  const cleanName = String(fullName ?? '').trim();

  if (!cleanEmail || !password || !cleanName) {
    throw new Error('Full name, email, and password are required.');
  }

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: {
        full_name: cleanName,
        roll_number: String(rollNumber ?? '').trim() || null,
        department: String(department ?? '').trim() || null,
        semester: String(semester ?? '').trim() || null,
      },
    },
  });

  if (error) {
    throw new Error(error.message || 'Registration failed.');
  }

  const user = data?.user ?? null;
  const session = data?.session ?? null;

  if (!session || !user) {
    return {
      user,
      session: null,
      profile: null,
      requiresEmailConfirmation: true,
    };
  }

  const profile = await fetchProfile(user.id);
  return {
    user,
    session,
    profile,
    requiresEmailConfirmation: false,
  };
}

export async function signInCommon({ identifier, password }) {
  ensureConfigured();
  const cleanIdentifier = String(identifier ?? '').trim();
  if (!cleanIdentifier || !password) {
    throw new Error('Username / Enrollment Number and Password are required.');
  }

  let authEmail = cleanIdentifier.includes('@') ? cleanIdentifier.toLowerCase() : '';

  const { data: resolved, error: fnErr } = await supabase.functions.invoke(
    'student-onboarding',
    { body: { identifier: cleanIdentifier, password } },
  );

  if (fnErr) {
    const formatted = await formatEdgeFunctionError(fnErr, 'student-onboarding');
    const isNetworkFetch =
      String(fnErr.name ?? '') === 'FunctionsFetchError' ||
      String(fnErr.message ?? '').includes('Failed to send a request to the Edge Function');

    // For email logins (Admin/Teacher), allow direct Auth fallback if Edge Function is unreachable;
    // for Enrollment Number logins, Edge Function is required.
    if (!authEmail || !isNetworkFetch) {
      throw new Error(formatted);
    }
  } else if (resolved?.error) {
    throw new Error(resolved.error);
  } else if (resolved?.authEmail) {
    authEmail = resolved.authEmail;
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password,
  });

  if (error) {
    throw new Error(error.message || 'Invalid login credentials.');
  }

  const user = data?.user;
  const session = data?.session;
  if (!user || !session) {
    throw new Error('Authentication did not return an active session.');
  }

  const profile = await fetchProfile(user.id);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('No profile record was found for this account.');
  }

  if (!VALID_ROLES.has(profile.role)) {
    await supabase.auth.signOut();
    throw new Error('Invalid account role. Please contact your college administrator.');
  }

  if (profile.is_active === false) {
    await supabase.auth.signOut();
    throw new Error('This account is currently deactivated. Please contact the administrator.');
  }

  return { user, session, profile };
}

export async function submitForgotPasswordRequest(identifier) {
  ensureConfigured();
  const clean = String(identifier ?? '').trim();
  if (!clean) {
    throw new Error('Please enter your Enrollment Number or Email.');
  }
  const { data, error } = await supabase.rpc('submit_password_reset_request', {
    p_identifier: clean,
  });
  if (error) {
    throw new Error(error.message || 'Unable to submit password reset request.');
  }
  return data;
}

export async function completeStudentPasswordSetup(newPassword) {
  ensureConfigured();
  const { data, error } = await supabase.functions.invoke('student-onboarding', {
    body: {
      action: 'complete-password-setup',
      newPassword,
    },
  });

  if (error) {
    throw new Error(await formatEdgeFunctionError(error, 'student-onboarding'));
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  if (!data?.profile) {
    throw new Error('Could not finalize password setup.');
  }
  return data.profile;
}

export async function completeStudentProfileSetup({
  firstName,
  middleName = '',
  surname,
  department,
  email = '',
}) {
  ensureConfigured();
  const { data, error } = await supabase.rpc('complete_student_profile_setup', {
    p_first_name: String(firstName ?? '').trim(),
    p_middle_name: String(middleName ?? '').trim() || null,
    p_surname: String(surname ?? '').trim(),
    p_department: String(department ?? '').trim(),
    p_email: String(email ?? '').trim().toLowerCase() || null,
  });
  if (error) {
    throw new Error(error.message || 'Could not complete student profile setup.');
  }
  return data;
}

/**
 * Sign in via Supabase Auth and enforce the expected role ('student' or 'teacher').
 * If a student attempts Teacher Login (or vice versa), the session is immediately signed out.
 * @param {object} params
 * @returns {Promise<{ user: object, session: object, profile: object }>}
 */
export async function signInWithRole({ email, password, expectedRole }) {
  ensureConfigured();
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Email and password are required.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (error) {
    throw new Error(error.message || 'Invalid login credentials.');
  }

  const user = data?.user;
  const session = data?.session;
  if (!user || !session) {
    throw new Error('Authentication did not return an active session.');
  }

  const profile = await fetchProfile(user.id);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('No profile record was found for this account.');
  }

  if (!VALID_ROLES.has(profile.role)) {
    await supabase.auth.signOut();
    throw new Error('Invalid account role. Please contact your college administrator.');
  }

  if (profile.is_active === false) {
    await supabase.auth.signOut();
    throw new Error('This account is currently deactivated. Please contact the administrator.');
  }

  if (expectedRole === 'teacher') {
    if (profile.role !== 'teacher' && profile.role !== 'admin') {
      await supabase.auth.signOut();
      throw new Error(
        'This account is registered as a Student. Please use Student Login.',
      );
    }
  } else if (expectedRole === 'student' && profile.role !== 'student') {
    await supabase.auth.signOut();
    throw new Error(
      profile.role === 'admin'
        ? 'This account is registered as an Administrator. Please use Teacher Login.'
        : 'This account is registered as a Teacher. Please use Teacher Login.',
    );
  }

  return { user, session, profile };
}

/**
 * Sign out of the active Supabase session.
 * @returns {Promise<void>}
 */
export async function signOutUser() {
  clearProgress();
  if (!isSupabaseConfigured || !supabase) {
    return;
  }
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(error.message || 'Failed to sign out.');
  }
}

/**
 * Load and validate the current authenticated user from the Supabase Auth server.
 * @returns {Promise<{ user: object | null, profile: object | null }>}
 */
export async function getAuthenticatedUserAndProfile() {
  if (!isSupabaseConfigured || !supabase) {
    return { user: null, profile: null };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session) {
    return { user: null, profile: null };
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return { user: null, profile: null };
  }

  const profile = await fetchProfile(userData.user.id);
  if (!profile || !VALID_ROLES.has(profile.role) || profile.is_active === false) {
    await supabase.auth.signOut();
    return { user: null, profile: null };
  }
  return { user: userData.user, profile };
}

/**
 * Update permitted profile fields for the currently signed-in user.
 * Students cannot edit role, batch, enrollment/roll_number, or branch.
 * Teachers/Admin cannot edit role or allocation records.
 * @param {string} userId
 * @param {object} updates
 * @param {'student' | 'teacher' | 'admin'} currentRole
 * @returns {Promise<object>}
 */
export async function updateOwnProfile(userId, updates, currentRole = 'student') {
  ensureConfigured();
  const cleanName = String(updates.fullName ?? '').trim();
  if (!cleanName) {
    throw new Error('Full name is required.');
  }

  const payload = {
    full_name: cleanName,
  };

  if (currentRole === 'teacher' || currentRole === 'admin') {
    if (updates.department !== undefined) {
      payload.department = String(updates.department ?? '').trim() || null;
    }
    if (updates.designation !== undefined) {
      payload.designation = String(updates.designation ?? '').trim() || null;
    }
  }

  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to update profile.');
  }
  return data;
}

/**
 * Fetch the logged-in student's profile update requests.
 * @param {string} studentId
 * @returns {Promise<Array<object>>}
 */
export async function fetchOwnProfileUpdateRequests(studentId) {
  if (!isSupabaseConfigured || !supabase || !studentId) {
    return [];
  }
  const { data, error } = await supabase
    .from('profile_update_requests')
    .select('*')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false });

  if (error) {
    // Gracefully return empty if migration has not yet been applied
    return [];
  }
  return data ?? [];
}

/**
 * Submit a controlled profile update request (for Admin review).
 */
export async function submitProfileUpdateRequest({
  studentId,
  currentValues,
  proposedValues,
  reason,
}) {
  ensureConfigured();
  const cleanReason = String(reason ?? '').trim();
  const cleanProposedName = String(proposedValues?.full_name ?? '').trim();

  if (!cleanProposedName) {
    throw new Error('Proposed Full Name is required.');
  }
  if (!cleanReason) {
    throw new Error('Please provide a reason for your profile update request.');
  }

  const { data, error } = await supabase
    .from('profile_update_requests')
    .insert({
      student_id: studentId,
      current_values: { full_name: currentValues?.full_name ?? '' },
      proposed_values: { full_name: cleanProposedName },
      reason: cleanReason,
      status: 'pending',
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not submit profile update request.');
  }
  return data;
}

/**
 * Apply a one-time Admin-approved profile update via server-enforced RPC.
 */
export async function applyApprovedProfileUpdate({ requestId, newValues }) {
  ensureConfigured();
  const cleanName = String(newValues?.full_name ?? '').trim();
  if (!cleanName) {
    throw new Error('Full name is required.');
  }

  const { data, error } = await supabase.rpc('apply_approved_profile_update', {
    p_request_id: requestId,
    p_new_values: { full_name: cleanName },
  });

  if (error) {
    throw new Error(error.message || 'Could not apply approved profile update.');
  }
  return data;
}

/**
 * Verify teacher authorization by loading summary counts permitted only to teachers.
 * @returns {Promise<{ studentCount: number, practicalCount: number }>}
 */
export async function fetchTeacherFoundationSummary() {
  ensureConfigured();
  const [{ count: studentCount, error: studentErr }, { count: practicalCount, error: pracErr }] =
    await Promise.all([
      supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'student'),
      supabase.from('practicals').select('id', { count: 'exact', head: true }),
    ]);

  if (studentErr) {
    throw new Error(studentErr.message || 'Unable to verify student records access.');
  }
  if (pracErr) {
    throw new Error(pracErr.message || 'Unable to load practicals catalogue.');
  }

  return {
    studentCount: studentCount ?? 0,
    practicalCount: practicalCount ?? 0,
  };
}
