import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabaseClient.js';
import {
  completePasswordChange,
  fetchOwnProfile,
  loginWithIdentifier,
  signOutUser,
  updateOwnProfile,
  updateOwnStudentProfile,
} from '../../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const hydrateSession = useCallback(async (session) => {
    if (!session?.user) {
      setUser(null);
      setProfile(null);
      return;
    }
    try {
      const prof = await fetchOwnProfile(session.user.id);
      if (!prof || !prof.is_active) {
        await signOutUser();
        setUser(null);
        setProfile(null);
        setAuthError('This account is inactive or unavailable.');
        return;
      }
      setUser(session.user);
      setProfile(prof);
      setAuthError('');
    } catch (err) {
      setAuthError(err.message || 'Unable to verify user profile.');
      setUser(null);
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setIsLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      await hydrateSession(data?.session ?? null);
      if (mounted) setIsLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      hydrateSession(session ?? null);
    });

    return () => {
      mounted = false;
      subscription?.subscription?.unsubscribe();
    };
  }, [hydrateSession]);

  async function login(identifier, password) {
    setAuthError('');
    const result = await loginWithIdentifier(identifier, password);
    setUser(result.user);
    setProfile(result.profile);
    return result.profile;
  }

  async function finishPasswordChange(newPassword, currentPassword = '') {
    const updated = await completePasswordChange(newPassword, currentPassword);
    setProfile(updated);
    return updated;
  }

  async function saveProfile(details) {
    const updated = await updateOwnProfile(details);
    setProfile(updated);
    return updated;
  }

  async function saveStudentProfile(details) {
    const updated = await updateOwnStudentProfile(details);
    setProfile(updated);
    return updated;
  }

  async function logout() {
    await signOutUser();
    setUser(null);
    setProfile(null);
    setAuthError('');
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isLoading,
        authError,
        isConfigured: isSupabaseConfigured,
        login,
        finishPasswordChange,
        saveProfile,
        saveStudentProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
