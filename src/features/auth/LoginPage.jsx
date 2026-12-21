import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { submitPasswordResetRequest } from '../../lib/api.js';
import { isProfileComplete } from '../../lib/academics.js';
import { Alert, Modal } from '../../components/UI.jsx';

function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'teacher') return '/teacher';
  return '/student';
}

export default function LoginPage() {
  const { login, isConfigured, authError } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetId, setResetId] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetLoading, setResetLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const profile = await login(identifier, password);
      if (profile.must_change_password) {
        navigate('/change-password', { replace: true });
      } else if (!isProfileComplete(profile)) {
        navigate('/profile', { replace: true });
      } else {
        navigate(roleHome(profile.role), { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetRequest(e) {
    e.preventDefault();
    setResetError('');
    setResetMessage('');
    setResetLoading(true);
    try {
      const res = await submitPasswordResetRequest(resetId);
      setResetMessage(
        res?.message ||
          'If an active account matches this identifier, your reset request has been submitted to the administrator.',
      );
      setResetId('');
    } catch (err) {
      setResetError(err.message || 'Unable to submit reset request.');
    } finally {
      setResetLoading(false);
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
          <h1 className="vll-auth-title">Virtual Language Lab</h1>
          <p className="vll-auth-college">Government Polytechnic, Chhatrapati Sambhajinagar</p>
        </div>

        {!isConfigured && (
          <Alert variant="warning">
            Staging backend is not configured yet. Set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in <code>.env.local</code>.
          </Alert>
        )}

        <Alert variant="error">{error || authError}</Alert>

        <form onSubmit={handleSubmit} className="vll-grid" style={{ gap: '0.9rem' }}>
          <div className="vll-field">
            <label htmlFor="vll-identifier">Enrollment Number or Email</label>
            <input
              id="vll-identifier"
              className="vll-input"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Students: Enrollment No. · Staff: Email"
              required
            />
          </div>

          <div className="vll-field">
            <label htmlFor="vll-password">Password</label>
            <input
              id="vll-password"
              className="vll-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>

          <button type="submit" className="vll-btn vll-btn-primary" disabled={submitting || !isConfigured}>
            {submitting ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: '1rem', textAlign: 'center' }}>
          <button
            type="button"
            className="vll-btn vll-btn-secondary vll-btn-sm"
            onClick={() => {
              setResetOpen(true);
              setResetMessage('');
              setResetError('');
            }}
          >
            Forgot Password?
          </button>
          <p className="vll-hint" style={{ marginTop: '0.75rem' }}>
            Accounts are created by the college administrator. Public self-registration is disabled.
          </p>
        </div>
      </div>

      <Modal open={resetOpen} title="Request Password Reset" onClose={() => setResetOpen(false)}>
        <Alert variant="success">{resetMessage}</Alert>
        <Alert variant="error">{resetError}</Alert>
        <form onSubmit={handleResetRequest} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="vll-reset-id">Enrollment Number or Email</label>
            <input
              id="vll-reset-id"
              className="vll-input"
              value={resetId}
              onChange={(e) => setResetId(e.target.value)}
              placeholder="Enter your Enrollment No. or Email"
              required
            />
          </div>
          <p className="vll-hint">
            The administrator will verify your identity and issue a new temporary password.
          </p>
          <button type="submit" className="vll-btn vll-btn-primary" disabled={resetLoading || !isConfigured}>
            {resetLoading ? 'Submitting…' : 'Submit Reset Request'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
