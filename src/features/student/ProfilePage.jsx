import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { roleHome } from '../../app/RouteGuards.jsx';
import { BRANCHES, DEPARTMENTS, isProfileComplete, splitFullName } from '../../lib/academics.js';
import { EMAIL_REGEX, validateStrongPassword } from '../../lib/validation.js';
import { Alert, Badge, PageHeader } from '../../components/UI.jsx';

function buildInitialForm(profile) {
  const split = splitFullName(profile?.full_name, profile?.enrollment_number);
  return {
    firstName: profile?.first_name ?? split.firstName,
    middleName: profile?.middle_name ?? split.middleName,
    surname: profile?.surname ?? split.surname,
    email: profile?.email ?? '',
    department: profile?.department ?? '',
    branch: profile?.branch ?? '',
    designation: profile?.designation ?? '',
  };
}

export default function ProfilePage() {
  const { profile, finishPasswordChange, saveProfile, logout } = useAuth();
  const navigate = useNavigate();
  const profileComplete = isProfileComplete(profile);

  const initials = (() => {
    const raw = String(profile?.full_name || '').trim();
    if (!raw) return 'ST';
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  })();

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const [mode, setMode] = useState(profileComplete ? 'view' : 'edit');
  const [form, setForm] = useState(() => buildInitialForm(profile));
  const [profileError, setProfileError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    setForm(buildInitialForm(profile));
    if (!isProfileComplete(profile)) {
      setMode('edit');
    }
  }, [profile]);

  function openEditMode() {
    setForm(buildInitialForm(profile));
    setProfileError('');
    setPwdError('');
    setToastMessage('');
    setMode('edit');
  }

  function handleCancelEdit() {
    setForm(buildInitialForm(profile));
    setProfileError('');
    setMode('view');
  }

  function openPasswordMode() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdError('');
    setProfileError('');
    setToastMessage('');
    setMode('password');
  }

  function handleCancelPassword() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdError('');
    setMode('view');
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setProfileError('');
    setToastMessage('');

    const cleanFirst = form.firstName.trim();
    const cleanMiddle = form.middleName.trim();
    const cleanSurname = form.surname.trim();
    const isStudent = profile?.role === 'student';
    const cleanEmail = isStudent ? form.email.trim().toLowerCase() : (profile?.email ?? '').trim().toLowerCase();
    const cleanDept = form.department.trim();
    const cleanBranch = form.branch.trim();
    const cleanDesig = form.designation.trim();

    if (!cleanFirst) {
      setProfileError('First name is required.');
      return;
    }
    if (!cleanSurname) {
      setProfileError('Surname is required.');
      return;
    }
    if (!isStudent && !cleanDept) {
      setProfileError('Please select your department.');
      return;
    }
    if (!cleanBranch) {
      setProfileError('Please select your branch.');
      return;
    }
    if (isStudent && cleanEmail && (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.endsWith('@students.vll.internal'))) {
      setProfileError('Please enter a valid email address.');
      return;
    }

    const wasIncomplete = !profileComplete;
    setProfileSaving(true);
    try {
      const updated = await saveProfile({
        firstName: cleanFirst,
        middleName: cleanMiddle,
        surname: cleanSurname,
        email: cleanEmail,
        department: isStudent ? '' : cleanDept,
        branch: cleanBranch,
        designation: cleanDesig,
      });

      if (wasIncomplete) {
        const msg = 'Profile successfully saved.';
        setToastMessage(msg);
        setMode('view');
        navigate(roleHome(updated?.role || profile?.role), {
          replace: true,
          state: { toast: msg },
        });
      } else {
        setMode('view');
        setToastMessage('Profile successfully updated.');
      }
    } catch (err) {
      setProfileError(err.message || 'Unable to update profile.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPwdError('');
    setToastMessage('');

    if (!currentPassword) {
      setPwdError('Current password is required.');
      return;
    }
    const validationErr = validateStrongPassword(newPassword, [profile?.enrollment_number, profile?.email]);
    if (validationErr) {
      setPwdError(validationErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwdError('New password must be different from your current password.');
      return;
    }

    setPwdSaving(true);
    try {
      await finishPasswordChange(newPassword, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMode('view');
      setToastMessage('Password successfully updated.');
    } catch (err) {
      setPwdError(err.message || 'Unable to update password.');
    } finally {
      setPwdSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title={profileComplete ? 'My Profile' : 'Complete Your Profile'}
        subtitle={
          profileComplete
            ? 'Review your account details, update permitted information, or change your password.'
            : 'All required personal and academic details must be completed before accessing your portal.'
        }
      />

      {!profileComplete && (
        <div
          role="alert"
          style={{
            background: '#fef2f2',
            border: '2px solid #dc2626',
            color: '#991b1b',
            padding: '0.95rem 1.1rem',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '1rem',
            fontWeight: 700,
          }}
        >
          Complete your profile to continue. All required details must be filled in.
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            background: '#ecfdf5',
            border: '1px solid #16a34a',
            color: '#166534',
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            fontWeight: 600,
          }}
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            className="vll-btn vll-btn-secondary vll-btn-sm"
            onClick={() => setToastMessage('')}
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}

      {mode === 'view' && profileComplete && (
        <div className="vll-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div className="vll-profile-avatar" aria-hidden="true">{initials}</div>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--color-navy)' }}>
                  {profile?.full_name || 'Student Profile'}
                </h2>
                <div className="vll-hint" style={{ marginTop: '0.15rem' }}>
                  {profile?.enrollment_number ? `Enrollment: ${profile.enrollment_number}` : 'Profile Details'}
                </div>
              </div>
            </div>
            <Badge variant="info">{profile?.role}</Badge>
          </div>

          <div className="vll-form-grid" style={{ marginBottom: '1.25rem' }}>
            {profile?.enrollment_number && (
              <div><div className="vll-hint">Enrollment Number</div><strong>{profile.enrollment_number}</strong></div>
            )}
            <div><div className="vll-hint">Branch</div><strong>{profile?.branch || '—'}</strong></div>
            <div><div className="vll-hint">Email</div><strong>{profile?.email || 'Not provided (optional)'}</strong></div>
            {profile?.role !== 'student' && (
              <div><div className="vll-hint">Department</div><strong>{profile?.department || '—'}</strong></div>
            )}
            {profile?.role !== 'student' && (
              <div><div className="vll-hint">Designation</div><strong>{profile?.designation || '—'}</strong></div>
            )}
          </div>

          <div className="vll-actions" style={{ borderTop: '1px solid var(--color-border)', paddingTop: '1rem' }}>
            <button type="button" className="vll-btn vll-btn-primary" onClick={openEditMode}>
              Edit Profile
            </button>
            <button type="button" className="vll-btn vll-btn-secondary" onClick={openPasswordMode}>
              Change Password
            </button>
            <button type="button" className="vll-btn vll-btn-secondary" onClick={handleSignOut}>
              Sign Out
            </button>
          </div>
        </div>
      )}

      {mode === 'edit' && (
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
            {profileComplete ? 'Edit Profile' : 'Required Profile Details'}
          </h2>
          <Alert variant="error">{profileError}</Alert>
          <form onSubmit={handleSaveProfile} className="vll-grid" style={{ gap: '0.9rem', maxWidth: '640px' }}>
            <div className="vll-form-grid">
              <div className="vll-field">
                <label htmlFor="pf-first-name">First Name *</label>
                <input
                  id="pf-first-name"
                  className="vll-input"
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  placeholder="Enter first name"
                  required
                />
              </div>
              <div className="vll-field">
                <label htmlFor="pf-middle-name">Middle Name (Optional)</label>
                <input
                  id="pf-middle-name"
                  className="vll-input"
                  value={form.middleName}
                  onChange={(e) => setForm({ ...form, middleName: e.target.value })}
                  placeholder="Enter middle name"
                />
              </div>
              <div className="vll-field">
                <label htmlFor="pf-surname">Surname *</label>
                <input
                  id="pf-surname"
                  className="vll-input"
                  value={form.surname}
                  onChange={(e) => setForm({ ...form, surname: e.target.value })}
                  placeholder="Enter surname"
                  required
                />
              </div>
            </div>

            <div className="vll-form-grid">
              {profile?.role !== 'student' && (
                <div className="vll-field">
                  <label htmlFor="pf-dept">Department *</label>
                  <select
                    id="pf-dept"
                    className="vll-select"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    required
                  >
                    <option value="">Select department…</option>
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="vll-field">
                <label htmlFor="pf-branch">Branch *</label>
                <select
                  id="pf-branch"
                  className="vll-select"
                  value={form.branch}
                  onChange={(e) => setForm({ ...form, branch: e.target.value })}
                  required
                >
                  <option value="">Select branch…</option>
                  {BRANCHES.map((br) => (
                    <option key={br} value={br}>{br}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="vll-form-grid">
              <div className="vll-field">
                <label htmlFor="pf-email">
                  {profile?.role === 'student' ? 'Email (Optional)' : 'Login Email (Read-only)'}
                </label>
                {profile?.role === 'student' ? (
                  <input
                    id="pf-email"
                    type="email"
                    className="vll-input"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="student@example.com"
                  />
                ) : (
                  <>
                    <input
                      id="pf-email"
                      type="email"
                      className="vll-input"
                      value={profile?.email || ''}
                      disabled
                      readOnly
                    />
                    <span className="vll-hint">Login email cannot be changed from Profile.</span>
                  </>
                )}
              </div>
              {profile?.role !== 'student' && (
                <div className="vll-field">
                  <label htmlFor="pf-desig">Designation (Optional)</label>
                  <input
                    id="pf-desig"
                    className="vll-input"
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: e.target.value })}
                    placeholder="e.g., Lecturer in English"
                  />
                </div>
              )}
              {profile?.enrollment_number && (
                <div className="vll-field">
                  <label htmlFor="pf-roll">Enrollment Number</label>
                  <input
                    id="pf-roll"
                    className="vll-input"
                    value={profile.enrollment_number}
                    disabled
                    readOnly
                  />
                </div>
              )}
            </div>

            <div className="vll-actions">
              <button type="submit" className="vll-btn vll-btn-primary" disabled={profileSaving}>
                {profileSaving ? 'Saving…' : profileComplete ? 'Save Changes' : 'Save & Continue'}
              </button>
              {profileComplete && (
                <button type="button" className="vll-btn vll-btn-secondary" onClick={handleCancelEdit} disabled={profileSaving}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {mode === 'password' && profileComplete && (
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Change Password</h2>
          <Alert variant="error">{pwdError}</Alert>
          <form onSubmit={handleChangePassword} className="vll-grid" style={{ maxWidth: '440px', gap: '0.85rem' }}>
            <div className="vll-field">
              <label htmlFor="pp-current">Current Password *</label>
              <input
                id="pp-current"
                type="password"
                className="vll-input"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="vll-field">
              <label htmlFor="pp-new">New Password *</label>
              <input
                id="pp-new"
                type="password"
                className="vll-input"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <span className="vll-hint">
                Min 8 characters with uppercase, lowercase, number, and special character.
              </span>
            </div>
            <div className="vll-field">
              <label htmlFor="pp-confirm">Confirm New Password *</label>
              <input
                id="pp-confirm"
                type="password"
                className="vll-input"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <div className="vll-actions">
              <button type="submit" className="vll-btn vll-btn-primary" disabled={pwdSaving}>
                {pwdSaving ? 'Updating…' : 'Update Password'}
              </button>
              <button type="button" className="vll-btn vll-btn-secondary" onClick={handleCancelPassword} disabled={pwdSaving}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
