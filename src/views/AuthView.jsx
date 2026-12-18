import { useState } from 'react';
import styles from './AuthView.module.css';

const MODES = [
  { id: 'student-login', label: 'Student Login' },
  { id: 'student-register', label: 'Student Registration' },
  { id: 'teacher-login', label: 'Teacher Login' },
];

export default function AuthView({
  isConfigured,
  onLoginStudent,
  onRegisterStudent,
  onLoginTeacher,
}) {
  const [mode, setMode] = useState('student-login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [department, setDepartment] = useState('');
  const [semester, setSemester] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  function handleModeChange(nextMode) {
    setMode(nextMode);
    setErrorMsg('');
    setSuccessMsg('');
    setPassword('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);

    try {
      if (mode === 'student-login') {
        await onLoginStudent({ email, password });
      } else if (mode === 'teacher-login') {
        await onLoginTeacher({ email, password });
      } else {
        const res = await onRegisterStudent({
          email,
          password,
          fullName,
          rollNumber,
          department,
          semester,
        });
        if (res.requiresEmailConfirmation) {
          setSuccessMsg(
            'Account created! Please check your email inbox to confirm your address before signing in.',
          );
          setPassword('');
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication request failed.');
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
          <div className={styles.tabBar} role="tablist" aria-label="Select sign-in option">
            {MODES.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                className={`${styles.tabButton} ${
                  mode === tab.id ? styles.tabActive : ''
                }`}
                onClick={() => handleModeChange(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form className={styles.form} onSubmit={handleSubmit}>
            {mode === 'teacher-login' && (
              <p className={styles.roleNotice}>
                <strong>Faculty Access:</strong> Teacher accounts cannot be
                created through public registration and are provisioned by the
                college administrator.
              </p>
            )}

            {mode === 'student-register' && (
              <>
                <p className={styles.roleNotice}>
                  Public registration creates a <strong>Student</strong> account only.
                </p>

                <div className={styles.field}>
                  <label htmlFor="auth-fullname" className={styles.label}>
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    className={styles.input}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                  />
                </div>

                <div className={styles.twoCol}>
                  <div className={styles.field}>
                    <label htmlFor="auth-roll" className={styles.label}>
                      Roll / Enrollment No.
                    </label>
                    <input
                      id="auth-roll"
                      type="text"
                      required
                      className={styles.input}
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="e.g. 24CO101"
                    />
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="auth-sem" className={styles.label}>
                      Semester
                    </label>
                    <input
                      id="auth-sem"
                      type="text"
                      className={styles.input}
                      value={semester}
                      onChange={(e) => setSemester(e.target.value)}
                      placeholder="e.g. Sem 2"
                    />
                  </div>
                </div>

                <div className={styles.field}>
                  <label htmlFor="auth-dept" className={styles.label}>
                    Department
                  </label>
                  <input
                    id="auth-dept"
                    type="text"
                    className={styles.input}
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. Computer Engineering"
                  />
                </div>
              </>
            )}

            <div className={styles.field}>
              <label htmlFor="auth-email" className={styles.label}>
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                className={styles.input}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="auth-password" className={styles.label}>
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={
                  mode === 'student-register' ? 'new-password' : 'current-password'
                }
                className={styles.input}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
              />
            </div>

            {errorMsg && (
              <div className={styles.errorBanner} role="alert">
                <strong>✕ Error:</strong> {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className={styles.successBanner} role="status">
                <strong>✓ Success:</strong> {successMsg}
              </div>
            )}

            <button
              type="submit"
              className={styles.submitButton}
              disabled={isSubmitting || !isConfigured}
            >
              {isSubmitting
                ? 'Please wait...'
                : mode === 'student-register'
                  ? 'Create Student Account'
                  : mode === 'teacher-login'
                    ? 'Sign In as Teacher'
                    : 'Sign In as Student'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
