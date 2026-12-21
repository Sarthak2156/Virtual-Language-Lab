import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { isProfileComplete } from '../../lib/academics.js';
import { validateStrongPassword } from '../../lib/validation.js';
import { Alert } from '../../components/UI.jsx';

function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'teacher') return '/teacher';
  return '/student';
}

export default function ForcePasswordChangePage() {
  const { profile, finishPasswordChange, logout } = useAuth();
  const navigate = useNavigate();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const policyError = validateStrongPassword(newPassword, [
      profile?.enrollment_number,
      profile?.email,
    ]);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await finishPasswordChange(newPassword);
      if (!isProfileComplete(updated)) {
        navigate('/profile', { replace: true });
      } else {
        navigate(roleHome(updated.role), { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="vll-auth-page">
      <div className="vll-auth-card">
        <div className="vll-auth-header">
          <img
            src="/college-logo.png"
            alt="Government Polytechnic, Chhatrapati Sambhajinagar"
            className="vll-auth-logo"
          />
          <h1 className="vll-auth-title">Update Your Password</h1>
          <p className="vll-auth-college">
            You must replace your temporary password before accessing the portal.
          </p>
        </div>

        <Alert variant="error">{error}</Alert>

        <form onSubmit={handleSubmit} className="vll-grid" style={{ gap: '0.9rem' }}>
          <div className="vll-field">
            <label htmlFor="vll-new-pwd">New Password</label>
            <input
              id="vll-new-pwd"
              className="vll-input"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <span className="vll-hint">
              Min 8 chars with uppercase, lowercase, number, and special character. Cannot match your enrollment number or email.
            </span>
          </div>

          <div className="vll-field">
            <label htmlFor="vll-confirm-pwd">Confirm New Password</label>
            <input
              id="vll-confirm-pwd"
              className="vll-input"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="vll-btn vll-btn-primary" disabled={submitting}>
            {submitting ? 'Updating Password…' : 'Set New Password'}
          </button>
          <button
            type="button"
            className="vll-btn vll-btn-secondary"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            Sign Out
          </button>
        </form>
      </div>
    </div>
  );
}
