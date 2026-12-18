import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  getAuthenticatedUserAndProfile,
  registerStudent as registerStudentRequest,
  signInWithRole,
  signOutUser,
  updateOwnProfile,
} from '../services/authService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children, initialAuth = null }) {
  const [user, setUser] = useState(initialAuth?.user ?? null);
  const [profile, setProfile] = useState(initialAuth?.profile ?? null);
  const [isLoading, setIsLoading] = useState(!initialAuth && isSupabaseConfigured);
  const [error, setError] = useState('');

  const syncSession = useCallback(async () => {
    if (initialAuth) {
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
    } catch (err) {
      setError(err.message || 'Unable to restore authentication session.');
      setUser(null);
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, [initialAuth]);

  useEffect(() => {
    if (initialAuth || !isSupabaseConfigured || !supabase) {
      setIsLoading(false);
      return undefined;
    }

    syncSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setProfile(null);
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

  async function loginStudent(credentials) {
    setError('');
    const result = await signInWithRole({ ...credentials, expectedRole: 'student' });
    setUser(result.user);
    setProfile(result.profile);
    return result;
  }

  async function loginTeacher(credentials) {
    setError('');
    const result = await signInWithRole({ ...credentials, expectedRole: 'teacher' });
    setUser(result.user);
    setProfile(result.profile);
    return result;
  }

  async function registerStudent(details) {
    setError('');
    const result = await registerStudentRequest(details);
    if (!result.requiresEmailConfirmation) {
      setUser(result.user);
      setProfile(result.profile);
    }
    return result;
  }

  async function logout() {
    setError('');
    await signOutUser();
    setUser(null);
    setProfile(null);
  }

  async function saveProfile(updates) {
    if (!user?.id) {
      throw new Error('You must be signed in to update your profile.');
    }
    setError('');
    const updated = await updateOwnProfile(user.id, updates);
    setProfile(updated);
    return updated;
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role: profile?.role ?? null,
        isAuthenticated: Boolean(user && profile),
        isLoading,
        isConfigured: Boolean(initialAuth) || isSupabaseConfigured,
        error,
        clearError: () => setError(''),
        loginStudent,
        loginTeacher,
        registerStudent,
        logout,
        saveProfile,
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
