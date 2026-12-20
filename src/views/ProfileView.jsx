import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import {
  fetchOwnProfileUpdateRequests,
  submitProfileUpdateRequest,
} from '../services/authService.js';
import styles from './ProfileView.module.css';

function isRequestActiveApproved(req) {
  if (!req || req.status !== 'approved') return false;
  if (!req.permission_expires_at) return true;
  return new Date(req.permission_expires_at).getTime() > Date.now();
}

export default function ProfileView({
  profile,
  allocation = { batch: null, teachers: [] },
  onSave,
  onApplyApprovedUpdate,
  onBack,
}) {
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [department, setDepartment] = useState(profile?.department ?? '');
  const [designation, setDesignation] = useState(profile?.designation ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Controlled Student Profile Update Request state
  const [requests, setRequests] = useState([]);
  const [isRequestFormOpen, setIsRequestFormOpen] = useState(false);
  const [proposedName, setProposedName] = useState(profile?.full_name ?? '');
  const [requestReason, setRequestReason] = useState('');
  const [isEditingApproved, setIsEditingApproved] = useState(false);
  const [approvedNameDraft, setApprovedNameDraft] = useState('');

  const isStudent = profile?.role === 'student';
  const isAdmin = profile?.role === 'admin';
  const teacherNames =
    allocation?.teachers?.length > 0
      ? allocation.teachers.map((t) => t.full_name || t.email).join(', ')
      : 'Not assigned yet';

  const loadRequests = useCallback(async () => {
    if (!isStudent || !profile?.id) return;
    const rows = await fetchOwnProfileUpdateRequests(profile.id);
    setRequests(rows);
  }, [isStudent, profile?.id]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setProposedName(profile?.full_name ?? '');
  }, [profile?.full_name]);

  const activeApprovedRequest = requests.find(isRequestActiveApproved) ?? null;
  const hasPendingRequest = requests.some((r) => r.status === 'pending');

  async function handleFacultySubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSaving(true);
    try {
      await onSave({ fullName, department, designation });
      setSuccessMsg('Profile details updated.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not update profile.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSubmitUpdateRequest(event) {
    event.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setIsSaving(true);
    try {
      await submitProfileUpdateRequest({
        studentId: profile.id,
        currentValues: { full_name: profile?.full_name ?? '' },
        proposedValues: { full_name: proposedName },
        reason: requestReason,
      });
      setIsRequestFormOpen(false);
      setRequestReason('');
      await loadRequests();
      setSuccessMsg('Profile update request submitted for Admin approval.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not submit profile update request.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleApplyApprovedEdit(event) {
    event.preventDefault();
    if (!activeApprovedRequest) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSaving(true);
    try {
      await onApplyApprovedUpdate({
        requestId: activeApprovedRequest.id,
        newValues: { full_name: approvedNameDraft },
      });
      setIsEditingApproved(false);
      await loadRequests();
      setSuccessMsg('Approved profile update saved. Your profile is now read-only again.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not apply approved profile update.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="profile-heading">
      <div className={styles.headerRow}>
        <div>
          <StatusBadge tone="info">
            {isAdmin ? 'Admin Profile' : isStudent ? 'Student Profile' : 'Faculty Profile'}
          </StatusBadge>
          <h1 id="profile-heading" className={styles.title}>
            My Profile
          </h1>
        </div>
        <button type="button" className={styles.backButton} onClick={onBack}>
          Back to Dashboard
        </button>
      </div>

      {isStudent ? (
        <div className={styles.form}>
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
              Full Name (Read-only)
            </label>
            <input
              id="prof-name"
              type="text"
              className={styles.input}
              value={profile?.full_name ?? ''}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="prof-roll" className={styles.label}>
              Enrollment / Roll Number (Protected)
            </label>
            <input
              id="prof-roll"
              type="text"
              className={styles.input}
              value={profile?.roll_number || 'Not assigned'}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="prof-dept" className={styles.label}>
              Branch / Department (Protected)
            </label>
            <input
              id="prof-dept"
              type="text"
              className={styles.input}
              value={profile?.department || 'Not assigned'}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="prof-batch" className={styles.label}>
              Assigned Batch (Managed by Admin)
            </label>
            <input
              id="prof-batch"
              type="text"
              className={styles.input}
              value={allocation?.batch?.name || 'Not assigned yet'}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="prof-teacher" className={styles.label}>
              Assigned Teacher
            </label>
            <input
              id="prof-teacher"
              type="text"
              className={styles.input}
              value={teacherNames}
              disabled
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="prof-sem" className={styles.label}>
              Semester (Protected)
            </label>
            <input
              id="prof-sem"
              type="text"
              className={styles.input}
              value={profile?.semester || 'Not assigned'}
              disabled
            />
          </div>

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

          {/* One-Time Approved Edit Permission */}
          {activeApprovedRequest && !isEditingApproved && (
            <div className={styles.successBanner} role="status">
              <p>
                <strong>Approved One-Time Edit Available:</strong> You may update your{' '}
                <strong>Full Name</strong> once.
                {activeApprovedRequest.review_note
                  ? ` Note: ${activeApprovedRequest.review_note}`
                  : ''}
              </p>
              <button
                type="button"
                className={styles.saveButton}
                onClick={() => {
                  setApprovedNameDraft(
                    activeApprovedRequest.proposed_values?.full_name ||
                      profile?.full_name ||
                      '',
                  );
                  setIsEditingApproved(true);
                }}
              >
                Edit Approved Fields
              </button>
            </div>
          )}

          {activeApprovedRequest && isEditingApproved && (
            <form className={styles.form} onSubmit={handleApplyApprovedEdit}>
              <div className={styles.field}>
                <label htmlFor="approved-full-name" className={styles.label}>
                  Approved Editable Field: Full Name
                </label>
                <input
                  id="approved-full-name"
                  type="text"
                  required
                  className={styles.input}
                  value={approvedNameDraft}
                  onChange={(e) => setApprovedNameDraft(e.target.value)}
                />
              </div>
              <button type="submit" className={styles.saveButton} disabled={isSaving}>
                {isSaving ? 'Saving...' : 'Save Approved Update (One-Time)'}
              </button>
            </form>
          )}

          {/* Request Profile Update Action */}
          {!activeApprovedRequest && !hasPendingRequest && !isRequestFormOpen && (
            <button
              type="button"
              className={styles.saveButton}
              onClick={() => setIsRequestFormOpen(true)}
            >
              Request Profile Update
            </button>
          )}

          {isRequestFormOpen && (
            <form className={styles.form} onSubmit={handleSubmitUpdateRequest}>
              <div className={styles.field}>
                <label htmlFor="req-proposed-name" className={styles.label}>
                  Proposed Full Name
                </label>
                <input
                  id="req-proposed-name"
                  type="text"
                  required
                  className={styles.input}
                  value={proposedName}
                  onChange={(e) => setProposedName(e.target.value)}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="req-reason" className={styles.label}>
                  Reason for Change
                </label>
                <input
                  id="req-reason"
                  type="text"
                  required
                  className={styles.input}
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="e.g., Spelling correction on college ID"
                />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="submit" className={styles.saveButton} disabled={isSaving}>
                  {isSaving ? 'Submitting...' : 'Submit Update Request'}
                </button>
                <button
                  type="button"
                  className={styles.backButton}
                  onClick={() => setIsRequestFormOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Request History */}
          {requests.length > 0 && (
            <div className={styles.field}>
              <h2 className={styles.label}>Profile Update Request History</h2>
              {requests.map((req) => (
                <div
                  key={req.id}
                  style={{
                    padding: '0.65rem 0.75rem',
                    border: '1px solid var(--border, #d8dfea)',
                    borderRadius: '0.5rem',
                    fontSize: '0.875rem',
                  }}
                >
                  <div>
                    <StatusBadge
                      tone={
                        req.status === 'approved' || req.status === 'completed'
                          ? 'success'
                          : req.status === 'rejected'
                            ? 'danger'
                            : 'info'
                      }
                    >
                      {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                    </StatusBadge>{' '}
                    <strong>Proposed Name:</strong> {req.proposed_values?.full_name || '—'}
                  </div>
                  <div>Reason: {req.reason}</div>
                  {req.review_note && <div>Admin Note: {req.review_note}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form className={styles.form} onSubmit={handleFacultySubmit}>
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
            <label htmlFor="prof-desig" className={styles.label}>
              Designation
            </label>
            <input
              id="prof-desig"
              type="text"
              className={styles.input}
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g., Lecturer in English"
            />
          </div>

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
            {isSaving ? 'Updating...' : 'Update Details'}
          </button>
        </form>
      )}
    </section>
  );
}
