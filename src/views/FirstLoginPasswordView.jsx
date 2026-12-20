import { useState } from 'react';
import styles from './AuthView.module.css';

function validatePasswordPolicy(pwd) {
  return {
    minLength: pwd.length >= 8,
    hasUpper: /[A-Z]/.test(pwd),
    hasLower: /[a-z]/.test(pwd),
    hasNumber: /[0-9]/.test(pwd),
    hasSpecial: /[^A-Za-z0-9]/.test(pwd),
  };
}

export default function FirstLoginPasswordView({ profile, onCompletePasswordSetup }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const policy = validatePasswordPolicy(newPassword);
  const policyMet =
    policy.minLength &&
    policy.hasUpper &&
    policy.hasLower &&
    policy.hasNumber &&
    policy.hasSpecial;

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!policyMet) {
      setErrorMsg('Please meet all password policy requirements.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }

    setIsSaving(true);
    try {
      await onCompletePasswordSetup(newPassword);
    } catch (err) {
      setErrorMsg(err.message || 'Could not update password.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.portalContainer}>
        <section className={styles.authCard} aria-labelledby="pwd-setup-heading">
          <h1 id="pwd-setup-heading" className={styles.title} style={{ fontSize: '1.35rem' }}>
            Mandatory Password Change
          </h1>
          <p className={styles.roleNotice}>
            Enrollment Number: <strong>{profile?.roll_number || '—'}</strong>. Set a strong
            personal password before accessing your Virtual Language Lab account.
          </p>

          <form className={styles.form} onSubmit={handleSubmit}>
            <div className={styles.field}>
              <label htmlFor="new-password" className={styles.label}>
                New Password
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  className={styles.input}
                  style={{ flex: 1 }}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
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

            <div className={styles.field}>
              <label htmlFor="confirm-password" className={styles.label}>
                Confirm New Password
              </label>
              <input
                id="confirm-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                className={styles.input}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>

            <ul
              aria-label="Password requirements"
              style={{ fontSize: '0.85rem', margin: '0.25rem 0', paddingLeft: '1.25rem' }}
            >
              <li style={{ color: policy.minLength ? '#15803d' : '#64748b' }}>
                Minimum 8 characters
              </li>
              <li style={{ color: policy.hasUpper ? '#15803d' : '#64748b' }}>
                At least one uppercase letter
              </li>
              <li style={{ color: policy.hasLower ? '#15803d' : '#64748b' }}>
                At least one lowercase letter
              </li>
              <li style={{ color: policy.hasNumber ? '#15803d' : '#64748b' }}>
                At least one number
              </li>
              <li style={{ color: policy.hasSpecial ? '#15803d' : '#64748b' }}>
                At least one special character
              </li>
            </ul>

            {errorMsg && (
              <div className={styles.errorBanner} role="alert">
                <strong>✕ Error:</strong> {errorMsg}
              </div>
            )}

            <button type="submit" className={styles.submitButton} disabled={isSaving}>
              {isSaving ? 'Updating Password...' : 'Save New Password'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
