import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { isProfileComplete } from '../lib/academics.js';
import { LoadingState } from '../components/UI.jsx';

export function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'teacher') return '/teacher';
  return '/student';
}

export function RequireAuth({ children, allowPasswordChange = false, allowIncompleteProfile = false }) {
  const { profile, isLoading } = useAuth();
  if (isLoading) return <LoadingState message="Verifying session…" />;
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.must_change_password && !allowPasswordChange) {
    return <Navigate to="/change-password" replace />;
  }
  if (!allowPasswordChange && !allowIncompleteProfile && !isProfileComplete(profile)) {
    return <Navigate to="/profile" replace />;
  }
  return children;
}

export function RequireRole({ roles, children }) {
  const { profile, isLoading } = useAuth();
  if (isLoading) return <LoadingState message="Verifying permissions…" />;
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.must_change_password) return <Navigate to="/change-password" replace />;
  if (!isProfileComplete(profile)) return <Navigate to="/profile" replace />;
  if (!roles.includes(profile.role)) {
    return <Navigate to={roleHome(profile.role)} replace />;
  }
  return children;
}

export function RootRedirect() {
  const { profile, isLoading } = useAuth();
  if (isLoading) return <LoadingState message="Loading Virtual Language Lab…" />;
  if (!profile) return <Navigate to="/login" replace />;
  if (profile.must_change_password) return <Navigate to="/change-password" replace />;
  if (!isProfileComplete(profile)) return <Navigate to="/profile" replace />;
  return <Navigate to={roleHome(profile.role)} replace />;
}
