import { useState } from 'react';
import styles from './AuthView.module.css';

export const DEPARTMENT_OPTIONS = [
  'Automobile Engineering',
  'Civil Engineering',
  'Computer Engineering',
  'Dress Designing and Garment Manufacturing',
  'Electrical Engineering',
  'Electronics and Telecommunication Engineering',
  'Mechanical Engineering',
  'Artificial Intelligence and Machine Learning',
  'Information Technology',
];

export default function StudentProfileCompletionView({
  profile,
  allocation = { batch: null },
  onCompleteProfileSetup,
}) {
  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [middleName, setMiddleName] = useState(profile?.middle_name ?? '');
  const [surname, setSurname] = useState(profile?.surname ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const semesterDisplay = profile?.semester || '2';

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address or leave it blank.');
      return;
    }

    setIsSaving(true);
    try {
      await onCompleteProfileSetup({
        firstName,
        middleName,
        surname,
        department,
        email: cleanEmail,
      });
    } catch (err) {
      setErrorMsg(err.message || 'Could not complete profile setup.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.portalContainer}>
        <section className={styles.authCard} aria-labelledby="profile-setup-heading">
          <h1 id="profile-setup-heading" className={styles.title} style={{ fontSize: '1.35rem' }}>
            Complete Your Student Profile
          </h1>
          <p className={styles.roleNotice}>
            Assigned Batch: <strong>{allocation?.batch?.name || 'Assigned by Admin'}</strong>.
            Complete your details to enter the Student Dashboard.
          </p>

          <form className={styles.form} onSubmit={handleSubmit}>
            <div className={styles.field}>
              <label htmlFor="setup-first-name" className={styles.label}>
                First Name *
              </label>
              <input
                id="setup-first-name"
                type="text"
                required
                className={styles.input}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="setup-middle-name" className={styles.label}>
                Middle Name (Optional)
              </label>
              <input
                id="setup-middle-name"
                type="text"
                className={styles.input}
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="setup-surname" className={styles.label}>
                Surname *
              </label>
              <input
                id="setup-surname"
                type="text"
                required
                className={styles.input}
                value={surname}
                onChange={(e) => setSurname(e.target.value)}
              />
            </div>

            <div className={styles.twoCol}>
              <div className={styles.field}>
                <label htmlFor="setup-roll" className={styles.label}>
                  Enrollment Number (Read-only)
                </label>
                <input
                  id="setup-roll"
                  type="text"
                  className={styles.input}
                  value={profile?.roll_number || ''}
                  disabled
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="setup-semester" className={styles.label}>
                  Semester (Read-only)
                </label>
                <input
                  id="setup-semester"
                  type="text"
                  className={styles.input}
                  value={semesterDisplay}
                  disabled
                />
              </div>
            </div>

            <div className={styles.field}>
              <label htmlFor="setup-department" className={styles.label}>
                Department *
              </label>
              <select
                id="setup-department"
                required
                className={styles.input}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <option value="">Select Department...</option>
                {DEPARTMENT_OPTIONS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="setup-email" className={styles.label}>
                Email (Optional)
              </label>
              <input
                id="setup-email"
                type="email"
                className={styles.input}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Optional personal email"
              />
            </div>

            {errorMsg && (
              <div className={styles.errorBanner} role="alert">
                <strong>✕ Error:</strong> {errorMsg}
              </div>
            )}

            <button type="submit" className={styles.submitButton} disabled={isSaving}>
              {isSaving ? 'Saving Profile...' : 'Save Profile & Continue'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
