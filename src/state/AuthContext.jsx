import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  applyApprovedProfileUpdate as applyApprovedProfileUpdateRequest,
  completeStudentPasswordSetup as completeStudentPasswordSetupRequest,
  completeStudentProfileSetup as completeStudentProfileSetupRequest,
  fetchStudentAllocation,
  getAuthenticatedUserAndProfile,
  registerStudent as registerStudentRequest,
  signInCommon,
  signInWithRole,
  signOutUser,
  updateOwnProfile,
} from '../services/authService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children, initialAuth = null }) {
  const [user, setUser] = useState(initialAuth?.user ?? null);
  const [profile, setProfile] = useState(initialAuth?.profile ?? null);
  const [allocation, setAllocation] = useState(
    initialAuth?.allocation ?? { batch: null, teachers: [] },
  );
  const [isLoading, setIsLoading] = useState(!initialAuth && isSupabaseConfigured);
  const [error, setError] = useState('');
  const authActionInFlightRef = useRef(false);

  const loadAllocationForProfile = useCallback(async (loadedProfile) => {
    if (loadedProfile?.role === 'student' && loadedProfile?.id) {
      try {
        const alloc = await fetchStudentAllocation(loadedProfile);
        setAllocation(alloc);
      } catch {
        setAllocation({ batch: null, teachers: [] });
      }
    } else {
      setAllocation({ batch: null, teachers: [] });
    }
  }, []);

  const syncSession = useCallback(async () => {
    if (initialAuth || authActionInFlightRef.current) {
      return;
    }
    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }
    try {
      setIsLoading(true);
      const result = await getAuthenticatedUserAndProfile();
      setUser(result.user);
      setProfile(result.profile);
      await loadAllocationForProfile(result.profile);
    } catch (err) {
      setError(err.message || 'Unable to restore authentication session.');
      setUser(null);
      setProfile(null);
      setAllocation({ batch: null, teachers: [] });
    } finally {
      setIsLoading(false);
    }
  }, [initialAuth, loadAllocationForProfile]);

  useEffect(() => {
    if (initialAuth || !isSupabaseConfigured || !supabase) {
      setIsLoading(false);
      return undefined;
    }

    syncSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (authActionInFlightRef.current) {
        return;
      }
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setProfile(null);
        setAllocation({ batch: null, teachers: [] });
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        syncSession();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [initialAuth, syncSession]);

  async function loginCommon({ identifier, password }) {
    setError('');
    authActionInFlightRef.current = true;
    try {
      const result = await signInCommon({ identifier, password });
      setUser(result.user);
      setProfile(result.profile);
      await loadAllocationForProfile(result.profile);
      return result;
    } finally {
      authActionInFlightRef.current = false;
    }
  }

  async function completePasswordSetup(newPassword) {
    setError('');
    const updated = await completeStudentPasswordSetupRequest(newPassword);
    if (updated) {
      setProfile(updated);
    }
    return updated;
  }

  async function completeProfileSetup(details) {
    setError('');
    const updated = await completeStudentProfileSetupRequest(details);
    if (updated) {
      setProfile(updated);
      await loadAllocationForProfile(updated);
    }
    return updated;
  }

  async function loginStudent(credentials) {
    setError('');
    authActionInFlightRef.current = true;
    try {
      const result = await signInWithRole({ ...credentials, expectedRole: 'student' });
      setUser(result.user);
      setProfile(result.profile);
      await loadAllocationForProfile(result.profile);
      return result;
    } finally {
      authActionInFlightRef.current = false;
    }
  }

  async function loginTeacher(credentials) {
    setError('');
    authActionInFlightRef.current = true;
    try {
      const result = await signInWithRole({ ...credentials, expectedRole: 'teacher' });
      setUser(result.user);
      setProfile(result.profile);
      setAllocation({ batch: null, teachers: [] });
      return result;
    } finally {
      authActionInFlightRef.current = false;
    }
  }

  async function registerStudent(details) {
    setError('');
    authActionInFlightRef.current = true;
    try {
      const result = await registerStudentRequest(details);
      if (!result.requiresEmailConfirmation) {
        setUser(result.user);
        setProfile(result.profile);
        await loadAllocationForProfile(result.profile);
      }
      return result;
    } finally {
      authActionInFlightRef.current = false;
    }
  }

  async function logout() {
    setError('');
    authActionInFlightRef.current = true;
    try {
      await signOutUser();
      setUser(null);
      setProfile(null);
      setAllocation({ batch: null, teachers: [] });
    } finally {
      authActionInFlightRef.current = false;
    }
  }

  async function saveProfile(updates) {
    if (!user?.id || !profile?.role) {
      throw new Error('You must be signed in to update your profile.');
    }
    setError('');
    const updated = await updateOwnProfile(user.id, updates, profile.role);
    setProfile(updated);
    return updated;
  }

  async function applyApprovedProfileUpdate(params) {
    if (!user?.id || profile?.role !== 'student') {
      throw new Error('Only signed-in students can apply approved profile updates.');
    }
    setError('');
    const updated = await applyApprovedProfileUpdateRequest(params);
    if (updated) {
      setProfile(updated);
    }
    return updated;
  }

  const isValidRole =
    profile?.role === 'student' ||
    profile?.role === 'teacher' ||
    profile?.role === 'admin';

  const requiresPasswordChange = Boolean(
    profile?.role === 'student' &&
      (profile?.must_change_password || profile?.password_reset_required),
  );
  const requiresProfileCompletion = Boolean(
    profile?.role === 'student' &&
      !requiresPasswordChange &&
      profile?.profile_completed === false,
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role: isValidRole ? profile.role : null,
        allocation,
        isAuthenticated: Boolean(user && profile && isValidRole && profile.is_active !== false),
        requiresPasswordChange,
        requiresProfileCompletion,
        isLoading,
        isConfigured: Boolean(initialAuth) || isSupabaseConfigured,
        error,
        clearError: () => setError(''),
        loginCommon,
        completePasswordSetup,
        completeProfileSetup,
        loginStudent,
        loginTeacher,
        registerStudent,
        logout,
        saveProfile,
        applyApprovedProfileUpdate,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
