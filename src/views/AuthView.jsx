import { useState } from 'react';
import styles from './AuthView.module.css';
import { submitForgotPasswordRequest } from '../services/authService.js';

export default function AuthView({
  isConfigured,
  onLoginCommon,
  onLoginStudent,
  onLoginTeacher,
}) {
  const [view, setView] = useState('login'); // 'login' | 'forgot-password'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  async function handleLoginSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      if (onLoginCommon) {
        await onLoginCommon({ identifier, password });
      } else if (identifier.includes('@') && onLoginTeacher) {
        await onLoginTeacher({ email: identifier, password });
      } else if (onLoginStudent) {
        await onLoginStudent({ email: identifier, password });
      }
    } catch (err) {
      setErrorMsg(err.message || 'Invalid login credentials.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleForgotSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await submitForgotPasswordRequest(resetIdentifier);
      setSuccessMsg(
        res?.message ||
          'Your password reset request has been submitted. Please contact your respective subject teacher. Your password will be updated after verification.',
      );
      setResetIdentifier('');
    } catch (err) {
      setErrorMsg(err.message || 'Could not submit password reset request.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.portalContainer}>
        <section className={styles.portalBanner}>
          <img
            src="/college-logo.png"
            alt="Government Polytechnic, Chhatrapati Sambhajinagar Logo"
            className={styles.portalLogo}
          />
          <p className={styles.collegeSubtitle}>
            Government Polytechnic, Chhatrapati Sambhajinagar
          </p>
          <h1 className={styles.title}>Virtual Language Lab</h1>
          <p className={styles.subtitle}>
            Practice English and Professional Communication through interactive learning activities.
          </p>
        </section>

        {!isConfigured && (
          <div className={styles.warningBanner} role="alert">
            <strong>Backend configuration missing:</strong> Set{' '}
            <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in <code>.env.local</code>.
          </div>
        )}

        <section className={styles.authCard} aria-label="Authentication portal">
          {view === 'login' ? (
            <form className={styles.form} onSubmit={handleLoginSubmit}>
              <h2 className={styles.label} style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                Sign In to Virtual Language Lab
              </h2>
              <p className={styles.roleNotice}>
                Students: sign in with your <strong>Enrollment Number</strong> (first-time
                initial password is your Enrollment Number) or configured email. Faculty &amp;
                Admin: sign in with your institutional email.
              </p>

              <div className={styles.field}>
                <label htmlFor="auth-identifier" className={styles.label}>
                  Username / Enrollment Number / Email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  className={styles.input}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. 246001 or name@college.edu"
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="auth-password" className={styles.label}>
                  Password
                </label>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    className={styles.input}
                    style={{ flex: 1 }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    className={styles.tabButton}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className={styles.errorBanner} role="alert">
                  <strong>✕ Error:</strong> {errorMsg}
                </div>
              )}

              <button
                type="submit"
                className={styles.submitButton}
                disabled={isSubmitting || !isConfigured}
              >
                {isSubmitting ? 'Signing in...' : 'Login'}
              </button>

              <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className={styles.tabButton}
                  onClick={() => {
                    setView('forgot-password');
                    setErrorMsg('');
                    setSuccessMsg('');
                  }}
                >
                  Forgot Password?
                </button>
              </div>
            </form>
          ) : (
            <form className={styles.form} onSubmit={handleForgotSubmit}>
              <h2 className={styles.label} style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                Forgot Password Request
              </h2>
              <p className={styles.roleNotice}>
                Enter your Enrollment Number or Email to request a password reset from your
                subject teacher or administrator.
              </p>

              <div className={styles.field}>
                <label htmlFor="forgot-identifier" className={styles.label}>
                  Enrollment Number or Email
                </label>
                <input
                  id="forgot-identifier"
                  type="text"
                  required
                  className={styles.input}
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder="e.g. 246001 or student@example.com"
                />
              </div>

              {errorMsg && (
                <div className={styles.errorBanner} role="alert">
                  <strong>✕ Error:</strong> {errorMsg}
                </div>
              )}

              {successMsg && (
                <div className={styles.successBanner} role="status">
                  <strong>✓ Submitted:</strong> {successMsg}
                </div>
              )}

              <button
                type="submit"
                className={styles.submitButton}
                disabled={isSubmitting || !isConfigured}
              >
                {isSubmitting ? 'Submitting...' : 'Submit Request'}
              </button>

              <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className={styles.tabButton}
                  onClick={() => {
                    setView('login');
                    setErrorMsg('');
                    setSuccessMsg('');
                  }}
                >
                  Back to Login
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
