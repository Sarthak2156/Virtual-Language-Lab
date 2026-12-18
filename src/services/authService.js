import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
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
export async function fetchProfile(userId) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, roll_number, department, semester, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Unable to load user profile.');
  }
  return data ?? null;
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

  if (expectedRole && profile.role !== expectedRole) {
    await supabase.auth.signOut();
    if (expectedRole === 'teacher') {
      throw new Error(
        'This account is not authorized for Teacher access. Please sign in using Student Login.',
      );
    }
    throw new Error('Teacher accounts must sign in using the Teacher Login portal.');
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
  return { user: userData.user, profile };
}

/**
 * Update permitted profile fields for the currently signed-in user.
 * Never submits 'role'; DB trigger & RLS reject unauthorized role changes.
 * @param {string} userId
 * @param {object} updates
 * @returns {Promise<object>}
 */
export async function updateOwnProfile(userId, updates) {
  ensureConfigured();
  const payload = {
    full_name: String(updates.fullName ?? '').trim(),
    roll_number: String(updates.rollNumber ?? '').trim() || null,
    department: String(updates.department ?? '').trim() || null,
    semester: String(updates.semester ?? '').trim() || null,
  };

  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('id, email, full_name, role, roll_number, department, semester, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to update profile.');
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
