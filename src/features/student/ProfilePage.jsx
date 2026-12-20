import React, { useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { EMAIL_REGEX, validateStrongPassword } from '../../lib/validation.js';
import { Alert, Badge, PageHeader } from '../../components/UI.jsx';

export default function ProfilePage() {
  const { profile, finishPasswordChange, saveStudentProfile } = useAuth();
  const [fullName, setFullName] = useState(
    profile?.full_name === profile?.enrollment_number ? '' : profile?.full_name ?? '',
  );
  const [email, setEmail] = useState(profile?.email ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSaveProfile(e) {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName) {
      setProfileError('Full name is required.');
      return;
    }
    if (cleanEmail && (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.endsWith('@students.vll.internal'))) {
      setProfileError('Please enter a valid email address.');
      return;
    }

    setProfileSaving(true);
    try {
      await saveStudentProfile({
        fullName: cleanName,
        email: cleanEmail,
        department: department.trim(),
      });
      setProfileSuccess('Your profile details have been saved.');
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const pwdErr = validateStrongPassword(newPassword, [profile?.enrollment_number, profile?.email]);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await finishPasswordChange(newPassword);
      setSuccess('Your password has been updated securely.');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title="Profile & Password" subtitle="View or complete your account details and update your password securely." />

      <div className="vll-card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Account Details</h2>
        <div className="vll-form-grid" style={{ marginBottom: profile?.role === 'student' ? '1rem' : 0 }}>
          <div><div className="vll-hint">Full Name</div><strong>{profile?.full_name}</strong></div>
          <div><div className="vll-hint">Role</div><Badge variant="info">{profile?.role}</Badge></div>
          {profile?.enrollment_number && <div><div className="vll-hint">Enrollment Number</div><strong>{profile.enrollment_number}</strong></div>}
          <div><div className="vll-hint">Email</div><strong>{profile?.email || 'Not provided (optional)'}</strong></div>
          {profile?.department && <div><div className="vll-hint">Department</div><strong>{profile.department}</strong></div>}
        </div>

        {profile?.role === 'student' && (
          <form onSubmit={handleSaveProfile} className="vll-grid" style={{ maxWidth: '520px', gap: '0.85rem', borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--color-navy)' }}>Complete / Update Student Details</h3>
            <Alert variant="error">{profileError}</Alert>
            <Alert variant="success">{profileSuccess}</Alert>
            <div className="vll-field">
              <label htmlFor="sp-name">Full Name</label>
              <input id="sp-name" className="vll-input" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Enter your full name" required />
            </div>
            <div className="vll-field">
              <label htmlFor="sp-email">Email (Optional)</label>
              <input id="sp-email" type="email" className="vll-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@example.com" />
            </div>
            <div className="vll-field">
              <label htmlFor="sp-dept">Department (Optional)</label>
              <input id="sp-dept" className="vll-input" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="e.g., Computer Engineering" />
            </div>
            <button type="submit" className="vll-btn vll-btn-primary" disabled={profileSaving}>
              {profileSaving ? 'Saving…' : 'Save Profile Details'}
            </button>
          </form>
        )}
      </div>

      <div className="vll-card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Change Password</h2>
        <Alert variant="error">{error}</Alert>
        <Alert variant="success">{success}</Alert>
        <form onSubmit={handleChangePassword} className="vll-grid" style={{ maxWidth: '420px', gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="pp-new">New Password</label>
            <input id="pp-new" type="password" className="vll-input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
          </div>
          <div className="vll-field">
            <label htmlFor="pp-confirm">Confirm New Password</label>
            <input id="pp-confirm" type="password" className="vll-input" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
          </div>
          <button type="submit" className="vll-btn vll-btn-primary" disabled={saving}>
            {saving ? 'Updating…' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
