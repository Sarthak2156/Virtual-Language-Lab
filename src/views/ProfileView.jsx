import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './ProfileView.module.css';

export default function ProfileView({ profile, onSave, onBack }) {
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [rollNumber, setRollNumber] = useState(profile?.roll_number ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [semester, setSemester] = useState(profile?.semester ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSaving(true);
    try {
      await onSave({ fullName, rollNumber, department, semester });
      setSuccessMsg('Profile updated successfully.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not update profile.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="profile-heading">
      <div className={styles.headerRow}>
        <div>
          <StatusBadge tone="info">
            {profile?.role === 'teacher' ? 'Faculty Profile' : 'Student Profile'}
          </StatusBadge>
          <h1 id="profile-heading" className={styles.title}>
            My Profile
          </h1>
        </div>
        <button type="button" className={styles.backButton} onClick={onBack}>
          Back
        </button>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label htmlFor="prof-email" className={styles.label}>
            Email (Read-only)
          </label>
          <input
            id="prof-email"
            type="email"
            className={styles.input}
            value={profile?.email ?? ''}
            disabled
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="prof-name" className={styles.label}>
            Full Name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            className={styles.input}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>

        {profile?.role === 'student' && (
          <>
            <div className={styles.field}>
              <label htmlFor="prof-roll" className={styles.label}>
                Roll / Enrollment Number
              </label>
              <input
                id="prof-roll"
                type="text"
                className={styles.input}
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="prof-dept" className={styles.label}>
                Department
              </label>
              <input
                id="prof-dept"
                type="text"
                className={styles.input}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="prof-sem" className={styles.label}>
                Semester
              </label>
              <input
                id="prof-sem"
                type="text"
                className={styles.input}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
              />
            </div>
          </>
        )}

        {errorMsg && (
          <div className={styles.errorBanner} role="alert">
            <strong>✕ Error:</strong> {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className={styles.successBanner} role="status">
            <strong>✓ Saved:</strong> {successMsg}
          </div>
        )}

        <button type="submit" className={styles.saveButton} disabled={isSaving}>
          {isSaving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>
    </section>
  );
}
