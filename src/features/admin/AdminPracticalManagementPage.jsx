import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  adminAssignPractical,
  adminCheckDriveHealth,
  adminDeleteTestPractical,
  adminFetchMediaBackupHealth,
  adminFetchPracticalManagement,
  adminRetryFailedMediaBackups,
  adminSetAssignmentAvailability,
  adminSetPracticalArchiveStatus,
  adminUpdateAssignmentDueDate,
} from '../../lib/api.js';
import {
  computeAdminProgressRows,
  filterAdminProgressRows,
} from './adminMetrics.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

function toDateTimeLocalValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminPracticalManagementPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    academicYearId: '',
    batchId: '',
    subjectId: '',
    teacherId: '',
    publicationStatus: '',
    availability: '',
    archiveStatus: 'active',
  });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editDueAt, setEditDueAt] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [assignForm, setAssignForm] = useState({ practicalId: '', batchId: '', dueAt: '' });
  const [assigning, setAssigning] = useState(false);
  const [driveChecking, setDriveChecking] = useState(false);
  const [driveResult, setDriveResult] = useState(null);
  const [driveError, setDriveError] = useState('');
  const [backupHealth, setBackupHealth] = useState(null);
  const [retryingBackups, setRetryingBackups] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');

  useEffect(() => {
    adminFetchMediaBackupHealth()
      .then((health) => setBackupHealth(health))
      .catch(() => {});
  }, []);

  async function handleTestDriveConnection() {
    setDriveChecking(true);
    setDriveError('');
    try {
      const res = await adminCheckDriveHealth();
      setDriveResult(res);
    } catch (err) {
      setDriveResult(null);
      setDriveError(err.message || 'Unable to check Google Drive connection.');
    } finally {
      setDriveChecking(false);
    }
  }

  async function handleRetryBackups() {
    setRetryingBackups(true);
    setBackupNotice('');
    setDriveError('');
    try {
      const res = await adminRetryFailedMediaBackups();
      setBackupNotice(`Backup sync completed: ${res.backedUp ?? 0} backed up, ${res.failed ?? 0} failed.`);
      const health = await adminFetchMediaBackupHealth().catch(() => null);
      if (health) setBackupHealth(health);
    } catch (err) {
      setDriveError(err.message || 'Unable to retry failed backups.');
    } finally {
      setRetryingBackups(false);
    }
  }

  function openEditDueModal(row) {
    setEditTarget(row);
    setEditDueAt(toDateTimeLocalValue(row?.assignment?.due_at));
    setEditError('');
    setError('');
    setSuccess('');
  }

  async function handleSaveDueDate(e) {
    e.preventDefault();
    if (!editTarget?.assignmentId) return;
    setEditSaving(true);
    setEditError('');
    setError('');
    setSuccess('');
    try {
      const dueAtIso = editDueAt.trim() ? new Date(editDueAt).toISOString() : null;
      await adminUpdateAssignmentDueDate(editTarget.assignmentId, dueAtIso);
      setSuccess(
        dueAtIso
          ? `Due date updated for #${editTarget.practicalNumber} (${editTarget.batchName}).`
          : `Due date cleared for #${editTarget.practicalNumber} (${editTarget.batchName}).`
      );
      setEditTarget(null);
      await load();
    } catch (err) {
      setEditError(err.message || 'Could not update assignment due date.');
    } finally {
      setEditSaving(false);
    }
  }

  async function load() {
    try {
      setError('');
      setData(await adminFetchPracticalManagement());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleToggleAvailability(row) {
    const nextOpen = !row.isOpen;
    const verb = nextOpen ? 'enable' : 'disable';
    if (
      !window.confirm(
        `Are you sure you want to ${verb} Practical #${row.practicalNumber} (${row.practicalTitle}) for ${row.batchName}? Existing submissions, marks, and history will be preserved.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusyId(row.assignmentId);
    try {
      await adminSetAssignmentAvailability(row.assignmentId, nextOpen);
      setSuccess(
        `Practical #${row.practicalNumber} for ${row.batchName} is now ${nextOpen ? 'Enabled' : 'Disabled'}.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleToggleArchive(row) {
    const nextActive = !row.isPracticalActive;
    const msg = nextActive
      ? `Restore Practical #${row.practicalNumber} (${row.practicalTitle}) to active views?`
      : `Archive Practical #${row.practicalNumber} (${row.practicalTitle})? It will be hidden from active student and practical management views while preserving all submissions, marks, feedback, and history.`;
    if (!window.confirm(msg)) return;

    setError('');
    setSuccess('');
    setBusyId(row.assignmentId);
    try {
      await adminSetPracticalArchiveStatus(row.practicalId, nextActive);
      setSuccess(
        `Practical #${row.practicalNumber} has been ${nextActive ? 'restored to active views' : 'archived (history preserved)'}.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleConfirmDelete(e) {
    e.preventDefault();
    if (!deleteTarget || !deleteConfirmed) return;
    setError('');
    setSuccess('');
    setBusyId(deleteTarget.assignmentId);
    try {
      const hasSubmissions = deleteTarget.totalAttempts > 0 || deleteTarget.evaluatedCount > 0;
      await adminDeleteTestPractical(deleteTarget.assignmentId, hasSubmissions);
      setSuccess(
        `Permanently deleted test practical assignment #${deleteTarget.practicalNumber} (${deleteTarget.practicalTitle}) for ${deleteTarget.batchName}.`,
      );
      setDeleteTarget(null);
      setDeleteConfirmed(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleAssignToBatch(e) {
    e.preventDefault();
    if (!assignForm.practicalId || !assignForm.batchId) return;
    const prac = (data?.practicals ?? []).find((p) => p.id === assignForm.practicalId);
    const pubVer = (data?.versions ?? []).find(
      (v) => v.practical_id === assignForm.practicalId && v.status === 'published',
    );
    if (!prac || !pubVer) {
      setError('Selected practical does not have a published version available to assign.');
      return;
    }
    setError('');
    setSuccess('');
    setAssigning(true);
    try {
      await adminAssignPractical({
        practicalId: prac.id,
        versionId: pubVer.id,
        batchId: assignForm.batchId,
        subjectId: prac.subject_id,
        dueAt: assignForm.dueAt ? new Date(assignForm.dueAt).toISOString() : null,
      });
      setSuccess(`Assigned Practical #${prac.number}: ${prac.title} to the selected batch.`);
      setAssignForm({ practicalId: '', batchId: '', dueAt: '' });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setAssigning(false);
    }
  }

  if (loading) return <LoadingState message="Loading practical & assignment management…" />;

  const publishedPracticals = (data?.practicals ?? []).filter((p) => {
    if (p.is_active === false) return false;
    return (data?.versions ?? []).some((v) => v.practical_id === p.id && v.status === 'published');
  });
  const activeBatches = (data?.batches ?? []).filter((b) => b.is_active !== false);

  const allRows = computeAdminProgressRows(data ?? {});
  const rows = filterAdminProgressRows(allRows, filters);

  const uniqueTeachers = Array.from(
    new Map(
      (data?.allocations ?? [])
        .filter((a) => a.profiles?.id)
        .map((a) => [a.profiles.id, a.profiles]),
    ).values(),
  );

  return (
    <div>
      <PageHeader
        title="Practical & Assignment Management"
        subtitle="Manage batch assignments, student availability, and submission/evaluation progress. Practical content is managed externally."
      />
      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      {publishedPracticals.length > 0 && (
        <div className="vll-card">
          <h2 className="vll-section-title" style={{ marginTop: 0 }}>Assign Published Practical to Batch</h2>
          <form onSubmit={handleAssignToBatch} className="vll-form-grid" style={{ alignItems: 'end' }}>
            <div className="vll-field">
              <label htmlFor="pm-assign-prac">Published Practical</label>
              <select
                id="pm-assign-prac"
                className="vll-select"
                value={assignForm.practicalId}
                onChange={(e) => setAssignForm((f) => ({ ...f, practicalId: e.target.value }))}
                required
              >
                <option value="">Select published practical…</option>
                {publishedPracticals.map((p) => {
                  const pubVer = (data?.versions ?? []).find((v) => v.practical_id === p.id && v.status === 'published');
                  return (
                    <option key={p.id} value={p.id}>
                      #{p.number}: {p.title} ({p.subjects?.name ?? p.subjects?.code ?? 'Subject'} · {pubVer?.max_marks ?? 0} marks)
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="vll-field">
              <label htmlFor="pm-assign-batch">Target Active Batch</label>
              <select
                id="pm-assign-batch"
                className="vll-select"
                value={assignForm.batchId}
                onChange={(e) => setAssignForm((f) => ({ ...f, batchId: e.target.value }))}
                required
              >
                <option value="">Select active batch…</option>
                {activeBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.department} (Sem {b.semester})
                  </option>
                ))}
              </select>
            </div>
            <div className="vll-field">
              <label htmlFor="pm-assign-due">Due Date (Optional)</label>
              <input
                id="pm-assign-due"
                type="datetime-local"
                className="vll-input"
                value={assignForm.dueAt}
                onChange={(e) => setAssignForm((f) => ({ ...f, dueAt: e.target.value }))}
              />
            </div>
            <button type="submit" className="vll-btn vll-btn-primary" disabled={assigning}>
              {assigning ? 'Assigning…' : 'Assign to Batch'}
            </button>
          </form>
        </div>
      )}

      <div className="vll-card">
        <div className="vll-form-grid" style={{ marginBottom: '0.75rem' }}>
          <div className="vll-field">
            <label htmlFor="pm-search">Search</label>
            <input
              id="pm-search"
              className="vll-input"
              placeholder="Practical, subject, batch, or teacher…"
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            />
          </div>
          <div className="vll-field">
            <label htmlFor="pm-year">Academic Year</label>
            <select
              id="pm-year"
              className="vll-select"
              value={filters.academicYearId}
              onChange={(e) => setFilters((f) => ({ ...f, academicYearId: e.target.value }))}
            >
              <option value="">All Academic Years</option>
              {(data?.academicYears ?? []).map((y) => (
                <option key={y.id} value={y.id}>{y.label}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-batch">Batch</label>
            <select
              id="pm-batch"
              className="vll-select"
              value={filters.batchId}
              onChange={(e) => setFilters((f) => ({ ...f, batchId: e.target.value }))}
            >
              <option value="">All Batches</option>
              {(data?.batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-subj">Subject</label>
            <select
              id="pm-subj"
              className="vll-select"
              value={filters.subjectId}
              onChange={(e) => setFilters((f) => ({ ...f, subjectId: e.target.value }))}
            >
              <option value="">All Subjects</option>
              {(data?.subjects ?? []).map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-teacher">Allocated Teacher</label>
            <select
              id="pm-teacher"
              className="vll-select"
              value={filters.teacherId}
              onChange={(e) => setFilters((f) => ({ ...f, teacherId: e.target.value }))}
            >
              <option value="">All Teachers</option>
              {uniqueTeachers.map((t) => (
                <option key={t.id} value={t.id}>{t.full_name}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-pub">Publication Status</label>
            <select
              id="pm-pub"
              className="vll-select"
              value={filters.publicationStatus}
              onChange={(e) => setFilters((f) => ({ ...f, publicationStatus: e.target.value }))}
            >
              <option value="">All</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Version Archived</option>
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-arch">Lifecycle View</label>
            <select
              id="pm-arch"
              className="vll-select"
              value={filters.archiveStatus}
              onChange={(e) => setFilters((f) => ({ ...f, archiveStatus: e.target.value }))}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="">All (Active + Archived)</option>
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pm-avail">Availability Status</label>
            <select
              id="pm-avail"
              className="vll-select"
              value={filters.availability}
              onChange={(e) => setFilters((f) => ({ ...f, availability: e.target.value }))}
            >
              <option value="">All</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState message="No practical assignments match the current filters." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Practical Title</th>
                    <th>Subject</th>
                    <th>Batch</th>
                    <th>Allocated Teacher</th>
                    <th>Max Marks</th>
                    <th>Publication</th>
                    <th>Availability</th>
                    <th>Submission Progress</th>
                    <th>Evaluation Progress</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.assignmentId}>
                      <td><strong>#{r.practicalNumber}</strong></td>
                      <td><strong>{r.practicalTitle}</strong></td>
                      <td>{r.subjectCode}</td>
                      <td>{r.batchName}</td>
                      <td>{r.teacherName}</td>
                      <td>{r.maxMarks}</td>
                      <td><Badge variant="info">{r.publicationStatus}</Badge></td>
                      <td>
                        <div className="vll-actions" style={{ gap: '0.25rem' }}>
                          <Badge variant={r.isOpen ? 'success' : 'danger'}>
                            {r.isOpen ? 'Enabled' : 'Disabled'}
                          </Badge>
                          {!r.isPracticalActive && <Badge variant="neutral">Archived</Badge>}
                        </div>
                      </td>
                      <td>
                        {r.submittedCount} / {r.totalStudents} ({r.submissionPct}%)
                      </td>
                      <td>
                        <Badge variant="success">{r.evaluatedCount} eval</Badge>{' '}
                        <Badge variant={r.pendingEvaluationCount > 0 ? 'warning' : 'neutral'}>
                          {r.pendingEvaluationCount} pending
                        </Badge>
                      </td>
                      <td>
                        {(() => {
                          const hasHistory = (r.totalAttempts ?? 0) > 0 || (r.evaluatedCount ?? 0) > 0;
                          return (
                            <>
                              <div className="vll-actions">
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  disabled={busyId === r.assignmentId}
                                  onClick={() => openEditDueModal(r)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className={`vll-btn vll-btn-sm ${r.isOpen ? 'vll-btn-secondary' : 'vll-btn-primary'}`}
                                  disabled={busyId === r.assignmentId}
                                  onClick={() => handleToggleAvailability(r)}
                                >
                                  {r.isOpen ? 'Disable' : 'Enable'}
                                </button>
                                <Link
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  to={`/admin/progress/${r.assignmentId}`}
                                >
                                  View Details
                                </Link>
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  disabled={busyId === r.assignmentId}
                                  onClick={() => handleToggleArchive(r)}
                                >
                                  {r.isPracticalActive ? 'Archive' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-danger vll-btn-sm"
                                  disabled={hasHistory || busyId === r.assignmentId}
                                  title={
                                    hasHistory
                                      ? 'Student submission history exists. This assignment cannot be deleted; archive the practical instead.'
                                      : 'Delete test practical assignment'
                                  }
                                  onClick={() => {
                                    setDeleteTarget(r);
                                    setDeleteConfirmed(false);
                                    setError('');
                                  }}
                                >
                                  Delete
                                </button>
                              </div>
                              {hasHistory ? (
                                <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.35rem' }}>
                                  Student submission history exists. This assignment cannot be deleted; archive the practical instead.
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {rows.map((r) => (
                <div
                  key={r.assignmentId}
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.9rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <strong>#{r.practicalNumber}: {r.practicalTitle}</strong>
                    <Badge variant={r.isOpen ? 'success' : 'danger'}>
                      {r.isOpen ? 'Enabled' : 'Disabled'}
                    </Badge>
                  </div>
                  <div className="vll-hint" style={{ margin: '0.25rem 0 0.5rem' }}>
                    {r.subjectCode} · {r.batchName} · {r.teacherName} · Max {r.maxMarks}
                  </div>
                  <div style={{ fontSize: '0.86rem', marginBottom: '0.6rem' }}>
                    Submitted: <strong>{r.submittedCount}/{r.totalStudents} ({r.submissionPct}%)</strong> ·
                    Evaluated: <strong>{r.evaluatedCount}</strong> · Pending: <strong>{r.pendingEvaluationCount}</strong>
                  </div>
                  {(() => {
                    const hasHistory = (r.totalAttempts ?? 0) > 0 || (r.evaluatedCount ?? 0) > 0;
                    return (
                      <>
                        <div className="vll-actions">
                          <button
                            type="button"
                            className="vll-btn vll-btn-secondary vll-btn-sm"
                            disabled={busyId === r.assignmentId}
                            onClick={() => openEditDueModal(r)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className={`vll-btn vll-btn-sm ${r.isOpen ? 'vll-btn-secondary' : 'vll-btn-primary'}`}
                            disabled={busyId === r.assignmentId}
                            onClick={() => handleToggleAvailability(r)}
                          >
                            {r.isOpen ? 'Disable' : 'Enable'}
                          </button>
                          <Link
                            className="vll-btn vll-btn-secondary vll-btn-sm"
                            to={`/admin/progress/${r.assignmentId}`}
                          >
                            View Details
                          </Link>
                          <button
                            type="button"
                            className="vll-btn vll-btn-secondary vll-btn-sm"
                            disabled={busyId === r.assignmentId}
                            onClick={() => handleToggleArchive(r)}
                          >
                            {r.isPracticalActive ? 'Archive' : 'Restore'}
                          </button>
                          <button
                            type="button"
                            className="vll-btn vll-btn-danger vll-btn-sm"
                            disabled={hasHistory || busyId === r.assignmentId}
                            title={
                              hasHistory
                                ? 'Student submission history exists. This assignment cannot be deleted; archive the practical instead.'
                                : 'Delete test practical assignment'
                            }
                            onClick={() => {
                              setDeleteTarget(r);
                              setDeleteConfirmed(false);
                              setError('');
                            }}
                          >
                            Delete
                          </button>
                        </div>
                        {hasHistory ? (
                          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: '0.35rem' }}>
                            Student submission history exists. This assignment cannot be deleted; archive the practical instead.
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        open={Boolean(editTarget)}
        title={`Edit Assignment Due Date — #${editTarget?.practicalNumber ?? ''}`}
        onClose={() => !editSaving && setEditTarget(null)}
      >
        <Alert variant="error">{editError}</Alert>
        <form onSubmit={handleSaveDueDate} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div style={{ background: 'var(--color-bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)' }}>
            <div><strong>Practical:</strong> #{editTarget?.practicalNumber}: {editTarget?.practicalTitle}</div>
            <div><strong>Subject:</strong> {editTarget?.subjectCode}</div>
            <div><strong>Batch:</strong> {editTarget?.batchName}</div>
            <div>
              <strong>Current Due Date:</strong>{' '}
              {editTarget?.assignment?.due_at ? formatDateTime(editTarget.assignment.due_at) : 'No due date set'}
            </div>
          </div>

          <div className="vll-field">
            <label htmlFor="edit-assignment-due-at">New Due Date &amp; Time</label>
            <input
              id="edit-assignment-due-at"
              type="datetime-local"
              value={editDueAt}
              onChange={(e) => setEditDueAt(e.target.value)}
              disabled={editSaving}
            />
          </div>

          <div className="vll-actions">
            <button type="submit" className="vll-btn vll-btn-primary" disabled={editSaving}>
              {editSaving ? 'Saving…' : 'Save'}
            </button>
            {editDueAt ? (
              <button
                type="button"
                className="vll-btn vll-btn-secondary"
                disabled={editSaving}
                onClick={() => setEditDueAt('')}
              >
                Clear Deadline
              </button>
            ) : null}
            <button
              type="button"
              className="vll-btn vll-btn-secondary"
              disabled={editSaving}
              onClick={() => setEditTarget(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title={`Permanently Delete Test Practical — #${deleteTarget?.practicalNumber ?? ''}`}
        onClose={() => setDeleteTarget(null)}
      >
        <Alert variant="error">{error}</Alert>
        <form onSubmit={handleConfirmDelete} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div style={{ background: 'var(--color-bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)' }}>
            <div><strong>Practical:</strong> #{deleteTarget?.practicalNumber}: {deleteTarget?.practicalTitle}</div>
            <div><strong>Subject:</strong> {deleteTarget?.subjectCode}</div>
            <div><strong>Batch:</strong> {deleteTarget?.batchName}</div>
            <div><strong>Associated Attempts / Submissions:</strong> {deleteTarget?.totalAttempts ?? 0}</div>
          </div>

          {(deleteTarget?.totalAttempts ?? 0) > 0 || (deleteTarget?.evaluatedCount ?? 0) > 0 ? (
            <Alert variant="error">
              Student submission history exists. This assignment cannot be deleted; archive the practical instead.
            </Alert>
          ) : (
            <>
              <Alert variant="warning">
                Deletion is permanent and cannot be undone. Only delete dummy/test practicals.
              </Alert>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={deleteConfirmed}
                  onChange={(e) => setDeleteConfirmed(e.target.checked)}
                  required
                />
                <span>I understand this deletion is permanent and wish to remove this test practical data.</span>
              </label>
            </>
          )}

          <div className="vll-actions">
            <button
              type="submit"
              className="vll-btn vll-btn-danger"
              disabled={
                (deleteTarget?.totalAttempts ?? 0) > 0 ||
                (deleteTarget?.evaluatedCount ?? 0) > 0 ||
                !deleteConfirmed ||
                busyId === deleteTarget?.assignmentId
              }
            >
              {busyId === deleteTarget?.assignmentId ? 'Deleting…' : 'Permanently Delete'}
            </button>
            <button type="button" className="vll-btn vll-btn-secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
          </div>
        </form>
      </Modal>

      <div className="vll-card" style={{ marginTop: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
              Media Storage &amp; Google Drive Status
            </h2>
            <p className="vll-hint" style={{ margin: '0.25rem 0 0' }}>
              Admin-only health check and backup status for practical and student media storage.
            </p>
          </div>
          <button
            type="button"
            className="vll-btn vll-btn-secondary vll-btn-sm"
            disabled={driveChecking}
            onClick={handleTestDriveConnection}
          >
            {driveChecking ? 'Checking…' : 'Test Google Drive Connection'}
          </button>
        </div>

        {backupHealth && (
          <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <Badge variant="neutral">Verified Media: {backupHealth.totalVerified ?? 0}</Badge>
            <Badge variant="success">Backed Up: {backupHealth.backedUp ?? 0}</Badge>
            <Badge variant="warning">Pending: {backupHealth.pending ?? 0}</Badge>
            <Badge variant={(backupHealth.failed ?? 0) > 0 ? 'danger' : 'neutral'}>
              Failed: {backupHealth.failed ?? 0}
            </Badge>
            <Badge variant="neutral">Drive Primary: {backupHealth.drivePrimaryCount ?? 0}</Badge>
            <Badge variant="neutral">Legacy Storage: {backupHealth.legacyStorageCount ?? 0}</Badge>
            <Badge variant={(backupHealth.missingDriveCount ?? 0) > 0 ? 'warning' : 'neutral'}>
              Missing Drive: {backupHealth.missingDriveCount ?? 0}
            </Badge>
            <Badge variant="neutral">Cleanup Ready: {backupHealth.cleanupCandidateCount ?? 0}</Badge>
            {((backupHealth.pending ?? 0) > 0 || (backupHealth.failed ?? 0) > 0) && (
              <button
                type="button"
                className="vll-btn vll-btn-secondary vll-btn-sm"
                disabled={retryingBackups}
                onClick={handleRetryBackups}
              >
                {retryingBackups ? 'Retrying…' : 'Retry Failed Backups'}
              </button>
            )}
          </div>
        )}
        <Alert variant="success">{backupNotice}</Alert>
        <Alert variant="error">{driveError}</Alert>

        {driveResult && (
          <div style={{ marginTop: '0.85rem', display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
            <Badge variant={driveResult.httpStatus === 200 ? 'success' : 'danger'}>
              HTTP {driveResult.httpStatus}
            </Badge>
            <Badge variant={driveResult.connected ? 'success' : 'danger'}>
              Connected: {driveResult.connected ? 'Yes' : 'No'}
            </Badge>
            <Badge variant={driveResult.folderAccessible ? 'success' : 'danger'}>
              Folder Accessible: {driveResult.folderAccessible ? 'Yes' : 'No'}
            </Badge>
            {driveResult.errorCategory && (
              <Badge variant="warning">Error Category: {driveResult.errorCategory}</Badge>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
