import React, { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import {
  adminBulkCreateStudents,
  adminCreateUser,
  adminDeleteTestUser,
  adminFetchUserDependencies,
  adminFetchUsers,
  adminResetPassword,
  adminTransferStudentBatch,
  adminUpdateProfileStatus,
} from '../../lib/api.js';
import { BRANCHES, composeFullName, DEPARTMENTS } from '../../lib/academics.js';
import { buildCredentialsCsv, parseBulkStudentText } from '../../lib/bulkStudentParser.js';
import { formatDateTime, generateTempPassword, validateStrongPassword } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

export default function AdminUsersPage() {
  const { profile: currentAdmin } = useAuth();
  const [state, setState] = useState({ profiles: [], memberships: [], batches: [], resetRequests: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [filterRole, setFilterRole] = useState('all');
  const [search, setSearch] = useState('');

  // Bulk pre-enrollment modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkDefaultBatchId, setBulkDefaultBatchId] = useState('');
  const [bulkResults, setBulkResults] = useState(null);

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    role: 'student',
    firstName: '',
    middleName: '',
    surname: '',
    enrollmentNumber: '',
    email: '',
    department: '',
    branch: '',
    designation: '',
    batchId: '',
    tempPassword: '',
  });
  const [saving, setSaving] = useState(false);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState(null);
  const [resetTempPwd, setResetTempPwd] = useState('');

  // Transfer batch modal
  const [transferTarget, setTransferTarget] = useState(null);
  const [transferBatchId, setTransferBatchId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Delete test user modal
  const [deleteUserTarget, setDeleteUserTarget] = useState(null);
  const [deleteUserDeps, setDeleteUserDeps] = useState(null);
  const [deleteUserConfirmed, setDeleteUserConfirmed] = useState(false);

  async function load() {
    try {
      setError('');
      const res = await adminFetchUsers();
      setState(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function activeBatchForStudent(studentId) {
    const m = state.memberships.find((row) => row.student_id === studentId && row.is_active);
    if (!m) return null;
    return state.batches.find((b) => b.id === m.batch_id) ?? null;
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const pwdErr = validateStrongPassword(form.tempPassword, [form.enrollmentNumber, form.email]);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    setSaving(true);
    try {
      const fullName = composeFullName(form);
      await adminCreateUser({ ...form, fullName });
      setSuccess(`Created ${form.role} account for ${fullName}. User must change password on first login.`);
      setCreateOpen(false);
      setForm({
        role: 'student',
        firstName: '',
        middleName: '',
        surname: '',
        enrollmentNumber: '',
        email: '',
        department: '',
        branch: '',
        designation: '',
        batchId: '',
        tempPassword: '',
      });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openDeleteUserModal(user) {
    setError('');
    setDeleteUserTarget(user);
    setDeleteUserDeps(null);
    setDeleteUserConfirmed(false);
    try {
      const deps = await adminFetchUserDependencies(user.id);
      setDeleteUserDeps(deps);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteUser(e) {
    e.preventDefault();
    if (!deleteUserTarget || !deleteUserConfirmed) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const hasAcademicHistory =
        (deleteUserDeps?.attempts ?? 0) > 0 ||
        (deleteUserDeps?.evaluations ?? 0) > 0 ||
        (deleteUserDeps?.allocations ?? 0) > 0;

      await adminDeleteTestUser({
        userId: deleteUserTarget.id,
        confirmAcademicCleanup: hasAcademicHistory,
      });
      setSuccess(`Permanently deleted test user ${deleteUserTarget.full_name} and their Auth account.`);
      setDeleteUserTarget(null);
      setDeleteUserDeps(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const pwdErr = validateStrongPassword(resetTempPwd, [resetTarget.enrollment_number, resetTarget.email]);
    if (pwdErr) {
      setError(pwdErr);
      return;
    }
    setSaving(true);
    try {
      await adminResetPassword({
        userId: resetTarget.id,
        tempPassword: resetTempPwd,
        requestId: resetTarget.requestId ?? null,
      });
      setSuccess(`Temporary password reset for ${resetTarget.full_name}. Forced change enabled on next login.`);
      setResetTarget(null);
      setResetTempPwd('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openDeleteUserModal(user) {
    setError('');
    setDeleteUserTarget(user);
    setDeleteUserDeps(null);
    setDeleteUserConfirmed(false);
    try {
      const deps = await adminFetchUserDependencies(user.id);
      setDeleteUserDeps(deps);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteUser(e) {
    e.preventDefault();
    if (!deleteUserTarget || !deleteUserConfirmed) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const hasAcademicHistory =
        (deleteUserDeps?.attempts ?? 0) > 0 ||
        (deleteUserDeps?.evaluations ?? 0) > 0 ||
        (deleteUserDeps?.allocations ?? 0) > 0;

      await adminDeleteTestUser({
        userId: deleteUserTarget.id,
        confirmAcademicCleanup: hasAcademicHistory,
      });
      setSuccess(`Permanently deleted test user ${deleteUserTarget.full_name} and their Auth account.`);
      setDeleteUserTarget(null);
      setDeleteUserDeps(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(user) {
    const actionLabel = user.is_active ? 'deactivate' : 'reactivate';
    if (!window.confirm(`Are you sure you want to ${actionLabel} ${user.full_name}? Academic history will be preserved.`)) {
      return;
    }
    setError('');
    setSuccess('');
    try {
      await adminUpdateProfileStatus(user.id, !user.is_active);
      setSuccess(`${user.full_name} has been ${user.is_active ? 'deactivated' : 'reactivated'}.`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleTransfer(e) {
    e.preventDefault();
    if (!transferBatchId) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await adminTransferStudentBatch({
        studentId: transferTarget.id,
        newBatchId: transferBatchId,
        reason: transferReason,
      });
      setSuccess(`Transferred ${transferTarget.full_name}. Previous batch membership is preserved in history.`);
      setTransferTarget(null);
      setTransferBatchId('');
      setTransferReason('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openDeleteUserModal(user) {
    setError('');
    setDeleteUserTarget(user);
    setDeleteUserDeps(null);
    setDeleteUserConfirmed(false);
    try {
      const deps = await adminFetchUserDependencies(user.id);
      setDeleteUserDeps(deps);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteUser(e) {
    e.preventDefault();
    if (!deleteUserTarget || !deleteUserConfirmed) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const hasAcademicHistory =
        (deleteUserDeps?.attempts ?? 0) > 0 ||
        (deleteUserDeps?.evaluations ?? 0) > 0 ||
        (deleteUserDeps?.allocations ?? 0) > 0;

      await adminDeleteTestUser({
        userId: deleteUserTarget.id,
        confirmAcademicCleanup: hasAcademicHistory,
      });
      setSuccess(`Permanently deleted test user ${deleteUserTarget.full_name} and their Auth account.`);
      setDeleteUserTarget(null);
      setDeleteUserDeps(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const filtered = state.profiles.filter((p) => {
    if (filterRole !== 'all' && p.role !== filterRole) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.full_name.toLowerCase().includes(q) ||
      String(p.email ?? '').toLowerCase().includes(q) ||
      String(p.enrollment_number ?? '').toLowerCase().includes(q)
    );
  });

  const pendingResets = state.resetRequests.filter((r) => r.status === 'pending');
  const bulkPreview = parseBulkStudentText(bulkText, {
    batches: state.batches,
    defaultBatchId: bulkDefaultBatchId,
    existingProfiles: state.profiles,
  });

  async function handleBulkProvision(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const validRows = bulkPreview.rows.filter((r) => r.status === 'valid');
    if (validRows.length === 0) {
      setError('No valid enrollment numbers to provision.');
      return;
    }
    setSaving(true);
    try {
      const res = await adminBulkCreateStudents({
        defaultBatchId: bulkDefaultBatchId || null,
        students: validRows.map((r) => ({
          enrollmentNumber: r.enrollmentNumber,
          batchId: r.batchId || null,
        })),
      });
      const batchName = state.batches.find((b) => b.id === bulkDefaultBatchId)?.name ?? '';
      setBulkResults({
        ...res,
        results: (res.results ?? []).map((r) => ({
          ...r,
          batchName: state.batches.find((b) => b.id === r.batchId)?.name ?? batchName,
        })),
      });
      setSuccess(
        `Bulk pre-enrollment complete: ${res.createdCount} student(s) created, ${res.failedCount} failed. Students log in with their Enrollment Number as initial password and must change it on first login.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openDeleteUserModal(user) {
    setError('');
    setDeleteUserTarget(user);
    setDeleteUserDeps(null);
    setDeleteUserConfirmed(false);
    try {
      const deps = await adminFetchUserDependencies(user.id);
      setDeleteUserDeps(deps);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmDeleteUser(e) {
    e.preventDefault();
    if (!deleteUserTarget || !deleteUserConfirmed) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const hasAcademicHistory =
        (deleteUserDeps?.attempts ?? 0) > 0 ||
        (deleteUserDeps?.evaluations ?? 0) > 0 ||
        (deleteUserDeps?.allocations ?? 0) > 0;

      await adminDeleteTestUser({
        userId: deleteUserTarget.id,
        confirmAcademicCleanup: hasAcademicHistory,
      });
      setSuccess(`Permanently deleted test user ${deleteUserTarget.full_name} and their Auth account.`);
      setDeleteUserTarget(null);
      setDeleteUserDeps(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleDownloadCredentials() {
    if (!bulkResults?.results?.length) return;
    const csv = buildCredentialsCsv(bulkResults.results);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vll-provisioned-students.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <LoadingState message="Loading users…" />;

  return (
    <div>
      <PageHeader
        title="Users & Password Resets"
        subtitle="Create Admin, Teacher, and Student accounts manually with temporary passwords."
        actions={
          <>
            <button
              type="button"
              className="vll-btn vll-btn-primary"
              onClick={() => {
                setBulkResults(null);
                setError('');
                setBulkOpen(true);
              }}
            >
              Bulk Student Pre-Enrollment (CSV / Paste)
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary"
              onClick={() => {
                setForm((f) => ({ ...f, tempPassword: generateTempPassword() }));
                setCreateOpen(true);
              }}
            >
              + Create Single User
            </button>
          </>
        }
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      {pendingResets.length > 0 && (
        <div className="vll-card" style={{ marginBottom: '1rem' }}>
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
            Pending Password Reset Requests ({pendingResets.length})
          </h2>
          <div className="vll-desktop-table vll-table-wrap">
            <table className="vll-table">
              <thead>
                <tr>
                  <th>Identifier</th>
                  <th>Requested At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pendingResets.map((req) => {
                  const target = state.profiles.find((p) => p.id === req.user_id);
                  return (
                    <tr key={req.id}>
                      <td>{req.identifier_submitted} {target ? `(${target.full_name})` : ''}</td>
                      <td>{formatDateTime(req.created_at)}</td>
                      <td>
                        {target && (
                          <button
                            type="button"
                            className="vll-btn vll-btn-primary vll-btn-sm"
                            onClick={() => {
                              setResetTarget({ ...target, requestId: req.id });
                              setResetTempPwd(generateTempPassword());
                            }}
                          >
                            Issue Temp Password
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="vll-mobile-cards">
            {pendingResets.map((req) => {
              const target = state.profiles.find((p) => p.id === req.user_id);
              return (
                <div key={req.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem' }}>
                  <div><strong>{req.identifier_submitted}</strong> {target ? `(${target.full_name})` : ''}</div>
                  <div className="vll-hint" style={{ margin: '0.25rem 0 0.55rem' }}>{formatDateTime(req.created_at)}</div>
                  {target && (
                    <button
                      type="button"
                      className="vll-btn vll-btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => {
                        setResetTarget({ ...target, requestId: req.id });
                        setResetTempPwd(generateTempPassword());
                      }}
                    >
                      Issue Temp Password
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="vll-card">
        <div className="vll-form-grid" style={{ marginBottom: '1rem' }}>
          <div className="vll-field">
            <label htmlFor="u-search">Search</label>
            <input id="u-search" className="vll-input" placeholder="Name, enrollment no., or email" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="vll-field">
            <label htmlFor="u-role">Role</label>
            <select id="u-role" className="vll-select" value={filterRole} onChange={(e) => setFilterRole(e.target.value)}>
              <option value="all">All Roles</option>
              <option value="student">Students</option>
              <option value="teacher">Teachers</option>
              <option value="admin">Admins</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState message="No users match the current filter." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Enrollment / Email</th>
                    <th>Active Batch</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u) => {
                    const batch = u.role === 'student' ? activeBatchForStudent(u.id) : null;
                    return (
                      <tr key={u.id}>
                        <td><strong>{u.full_name}</strong>{u.department && <div className="vll-hint">{u.department}</div>}</td>
                        <td><Badge variant="info">{u.role}</Badge></td>
                        <td>
                          {u.enrollment_number && <div><strong>{u.enrollment_number}</strong></div>}
                          <div className="vll-hint">{u.email || (u.role === 'student' ? 'No email (optional)' : '—')}</div>
                        </td>
                        <td>{u.role === 'student' ? (batch ? `${batch.name} (Sem ${batch.semester})` : 'Unassigned') : '—'}</td>
                        <td>
                          <div className="vll-actions" style={{ gap: '0.25rem' }}>
                            <Badge variant={u.is_active ? 'success' : 'danger'}>{u.is_active ? 'Active' : 'Inactive'}</Badge>
                            {u.must_change_password && <Badge variant="warning">Temp Pwd</Badge>}
                          </div>
                        </td>
                        <td>
                          <div className="vll-actions">
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              onClick={() => {
                                setResetTarget(u);
                                setResetTempPwd(generateTempPassword());
                              }}
                            >
                              Reset Password
                            </button>
                            {u.role === 'student' && (
                              <button
                                type="button"
                                className="vll-btn vll-btn-secondary vll-btn-sm"
                                onClick={() => {
                                  setTransferTarget(u);
                                  setTransferBatchId(batch?.id ?? '');
                                  setTransferReason('');
                                }}
                              >
                                Transfer Batch
                              </button>
                            )}
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              onClick={() => handleToggleActive(u)}
                            >
                              {u.is_active ? 'Deactivate' : 'Reactivate'}
                            </button>
                            {u.id !== currentAdmin?.id && (
                              <button
                                type="button"
                                className="vll-btn vll-btn-danger vll-btn-sm"
                                onClick={() => openDeleteUserModal(u)}
                              >
                                Delete User
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {filtered.map((u) => {
                const batch = u.role === 'student' ? activeBatchForStudent(u.id) : null;
                return (
                  <div key={u.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div>
                        <strong>{u.full_name}</strong>
                        {u.department && <div className="vll-hint">{u.department}</div>}
                      </div>
                      <Badge variant="info">{u.role}</Badge>
                    </div>
                    <div className="vll-hint" style={{ margin: '0.3rem 0', wordBreak: 'break-word' }}>
                      {u.enrollment_number ? `${u.enrollment_number} · ` : ''}
                      {u.email || (u.role === 'student' ? 'No email' : '—')}
                      {u.role === 'student' ? ` · Batch: ${batch ? `${batch.name} (Sem ${batch.semester})` : 'Unassigned'}` : ''}
                    </div>
                    <div className="vll-actions" style={{ gap: '0.3rem', marginBottom: '0.6rem' }}>
                      <Badge variant={u.is_active ? 'success' : 'danger'}>{u.is_active ? 'Active' : 'Inactive'}</Badge>
                      {u.must_change_password && <Badge variant="warning">Temp Pwd</Badge>}
                    </div>
                    <div className="vll-actions" style={{ gap: '0.4rem' }}>
                      <button
                        type="button"
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        onClick={() => {
                          setResetTarget(u);
                          setResetTempPwd(generateTempPassword());
                        }}
                      >
                        Reset Password
                      </button>
                      {u.role === 'student' && (
                        <button
                          type="button"
                          className="vll-btn vll-btn-secondary vll-btn-sm"
                          onClick={() => {
                            setTransferTarget(u);
                            setTransferBatchId(batch?.id ?? '');
                            setTransferReason('');
                          }}
                        >
                          Transfer Batch
                        </button>
                      )}
                      <button
                        type="button"
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        onClick={() => handleToggleActive(u)}
                      >
                        {u.is_active ? 'Deactivate' : 'Reactivate'}
                      </button>
                      {u.id !== currentAdmin?.id && (
                        <button
                          type="button"
                          className="vll-btn vll-btn-danger vll-btn-sm"
                          onClick={() => openDeleteUserModal(u)}
                        >
                          Delete User
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Bulk Student Pre-Enrollment Modal */}
      <Modal open={bulkOpen} title="Bulk Student Pre-Enrollment (Enrollment Numbers)" onClose={() => setBulkOpen(false)}>
        <Alert variant="error">{error}</Alert>
        {bulkResults ? (
          <div className="vll-grid" style={{ gap: '0.85rem' }}>
            <Alert variant="success">
              Created {bulkResults.createdCount} student(s), {bulkResults.failedCount} failed. Each student&apos;s initial password is their Enrollment Number and must be changed on first login.
            </Alert>
            <div className="vll-actions">
              <button type="button" className="vll-btn vll-btn-primary" onClick={handleDownloadCredentials}>
                Download Summary CSV
              </button>
              <button type="button" className="vll-btn vll-btn-secondary" onClick={() => setBulkOpen(false)}>
                Done
              </button>
            </div>
            <div className="vll-table-wrap">
              <table className="vll-table">
                <thead><tr><th>Enrollment</th><th>Initial Password</th><th>Batch</th><th>Status</th></tr></thead>
                <tbody>
                  {bulkResults.results.map((r, idx) => (
                    <tr key={`${r.enrollmentNumber}-${idx}`}>
                      <td><strong>{r.enrollmentNumber}</strong></td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{r.status === 'created' ? r.enrollmentNumber : '—'}</td>
                      <td>{r.batchName || '—'}</td>
                      <td><Badge variant={r.status === 'created' ? 'success' : 'danger'}>{r.status === 'created' ? 'Created' : r.error}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBulkProvision} className="vll-grid" style={{ gap: '0.85rem' }}>
            <div className="vll-form-grid">
              <div className="vll-field">
                <label htmlFor="bulk-file">Upload CSV File</label>
                <input
                  id="bulk-file"
                  type="file"
                  accept=".csv,.txt"
                  className="vll-input"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setBulkText(await file.text());
                  }}
                />
              </div>
              <div className="vll-field">
                <label htmlFor="bulk-batch">Default Target Batch (Required)</label>
                <select id="bulk-batch" className="vll-select" value={bulkDefaultBatchId} onChange={(e) => setBulkDefaultBatchId(e.target.value)} required>
                  <option value="">Select active target batch…</option>
                  {state.batches.filter((b) => b.is_active).map((b) => (
                    <option key={b.id} value={b.id}>{b.name} — {b.department} (Sem {b.semester})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="vll-field">
              <label htmlFor="bulk-paste">Paste from Excel / CSV or Enter Enrollment Numbers</label>
              <textarea
                id="bulk-paste"
                className="vll-textarea"
                style={{ minHeight: '120px', fontFamily: 'var(--font-mono)', fontSize: '0.85rem' }}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'CO24001\nCO24002\nCO24003'}
              />
              <span className="vll-hint">
                One enrollment number per line (or single-column CSV / Excel paste). Initial password defaults to the Enrollment Number; students must change it on first login.
              </span>
            </div>

            {bulkPreview.rows.length > 0 && (
              <div>
                <p className="vll-hint" style={{ margin: '0 0 0.4rem' }}>
                  Preview: <strong>{bulkPreview.validCount} valid</strong>, <strong>{bulkPreview.invalidCount} invalid/duplicate</strong>
                </p>
                <div className="vll-table-wrap" style={{ maxHeight: '220px' }}>
                  <table className="vll-table">
                    <thead><tr><th>#</th><th>Enrollment Number</th><th>Default Password</th><th>Target Batch</th><th>Validation</th></tr></thead>
                    <tbody>
                      {bulkPreview.rows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td>{r.rowNumber}</td>
                          <td><strong>{r.enrollmentNumber || '—'}</strong></td>
                          <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{r.defaultPassword || '—'}</td>
                          <td>{r.batchLabel || '—'}</td>
                          <td>
                            {r.status === 'valid'
                              ? <Badge variant="success">Ready</Badge>
                              : <Badge variant="danger">{r.errors.join('; ')}</Badge>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <button type="submit" className="vll-btn vll-btn-primary" disabled={saving || bulkPreview.validCount === 0}>
              {saving ? 'Provisioning Students…' : `Confirm & Provision ${bulkPreview.validCount} Student(s)`}
            </button>
          </form>
        )}
      </Modal>

      {/* Create User Modal */}
      <Modal open={createOpen} title="Create New Account" onClose={() => setCreateOpen(false)}>
        <Alert variant="error">{error}</Alert>
        <form onSubmit={handleCreateUser} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="cu-role">Role</label>
            <select id="cu-role" className="vll-select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="vll-form-grid">
            <div className="vll-field">
              <label htmlFor="cu-first-name">First Name</label>
              <input id="cu-first-name" className="vll-input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
            </div>
            <div className="vll-field">
              <label htmlFor="cu-middle-name">Middle Name (Optional)</label>
              <input id="cu-middle-name" className="vll-input" value={form.middleName} onChange={(e) => setForm({ ...form, middleName: e.target.value })} />
            </div>
            <div className="vll-field">
              <label htmlFor="cu-surname">Surname</label>
              <input id="cu-surname" className="vll-input" value={form.surname} onChange={(e) => setForm({ ...form, surname: e.target.value })} required />
            </div>
          </div>
          {form.role === 'student' && (
            <>
              <div className="vll-field">
                <label htmlFor="cu-roll">Enrollment Number (Required)</label>
                <input id="cu-roll" className="vll-input" value={form.enrollmentNumber} onChange={(e) => setForm({ ...form, enrollmentNumber: e.target.value })} required />
              </div>
              <div className="vll-field">
                <label htmlFor="cu-batch">Initial Active Batch</label>
                <select id="cu-batch" className="vll-select" value={form.batchId} onChange={(e) => setForm({ ...form, batchId: e.target.value })}>
                  <option value="">Assign later</option>
                  {state.batches.filter((b) => b.is_active).map((b) => (
                    <option key={b.id} value={b.id}>{b.name} — {b.department} (Sem {b.semester})</option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div className="vll-field">
            <label htmlFor="cu-email">Email {form.role === 'student' ? '(Optional)' : '(Required)'}</label>
            <input id="cu-email" type="email" className="vll-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required={form.role !== 'student'} />
          </div>
          <div className="vll-form-grid">
            <div className="vll-field">
              <label htmlFor="cu-dept">Department</label>
              <select id="cu-dept" className="vll-select" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} required>
                <option value="">Select department…</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>
            </div>
            <div className="vll-field">
              <label htmlFor="cu-branch">Branch</label>
              <select id="cu-branch" className="vll-select" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} required>
                <option value="">Select branch…</option>
                {BRANCHES.map((br) => (
                  <option key={br} value={br}>{br}</option>
                ))}
              </select>
            </div>
          </div>
          {form.role !== 'student' && (
            <div className="vll-field">
              <label htmlFor="cu-desig">Designation</label>
              <input id="cu-desig" className="vll-input" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
            </div>
          )}
          <div className="vll-field">
            <label htmlFor="cu-pwd">Initial Temporary Password</label>
            <div className="vll-actions">
              <input id="cu-pwd" className="vll-input" style={{ flex: 1, fontFamily: 'var(--font-mono)' }} value={form.tempPassword} onChange={(e) => setForm({ ...form, tempPassword: e.target.value })} required />
              <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => setForm({ ...form, tempPassword: generateTempPassword() })}>Generate</button>
            </div>
            <span className="vll-hint">Stored only in Supabase Auth. User will be forced to change it on first login.</span>
          </div>
          <button type="submit" className="vll-btn vll-btn-primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create Account'}
          </button>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal open={Boolean(resetTarget)} title={`Reset Password — ${resetTarget?.full_name ?? ''}`} onClose={() => setResetTarget(null)}>
        <form onSubmit={handleResetPassword} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="rp-pwd">New Temporary Password</label>
            <div className="vll-actions">
              <input id="rp-pwd" className="vll-input" style={{ flex: 1, fontFamily: 'var(--font-mono)' }} value={resetTempPwd} onChange={(e) => setResetTempPwd(e.target.value)} required />
              <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => setResetTempPwd(generateTempPassword())}>Generate</button>
            </div>
            <span className="vll-hint">Share securely with the user. They must change it on their next login.</span>
          </div>
          <button type="submit" className="vll-btn vll-btn-primary" disabled={saving}>
            {saving ? 'Resetting…' : 'Set Temporary Password'}
          </button>
        </form>
      </Modal>

      {/* Transfer Batch Modal */}
      <Modal open={Boolean(transferTarget)} title={`Transfer Batch — ${transferTarget?.full_name ?? ''}`} onClose={() => setTransferTarget(null)}>
        <form onSubmit={handleTransfer} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="tb-batch">Target Active Batch</label>
            <select id="tb-batch" className="vll-select" value={transferBatchId} onChange={(e) => setTransferBatchId(e.target.value)} required>
              <option value="">Select batch…</option>
              {state.batches.filter((b) => b.is_active).map((b) => (
                <option key={b.id} value={b.id}>{b.name} — {b.department} (Sem {b.semester})</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="tb-reason">Reason (optional)</label>
            <input id="tb-reason" className="vll-input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="e.g., Semester promotion or cohort transfer" />
          </div>
          <p className="vll-hint">Previous batch membership and all historical attempts remain preserved.</p>
          <button type="submit" className="vll-btn vll-btn-primary" disabled={saving}>
            {saving ? 'Transferring…' : 'Transfer Student'}
          </button>
        </form>
      </Modal>

      {/* Safe Delete Test User Modal */}
      <Modal
        open={Boolean(deleteUserTarget)}
        title={`Permanently Delete Test User — ${deleteUserTarget?.full_name ?? ''}`}
        onClose={() => setDeleteUserTarget(null)}
      >
        <Alert variant="error">{error}</Alert>
        <form onSubmit={handleConfirmDeleteUser} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div style={{ background: 'var(--color-bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)' }}>
            <div><strong>Name:</strong> {deleteUserTarget?.full_name}</div>
            <div><strong>Role:</strong> {deleteUserTarget?.role}</div>
            <div>
              <strong>Identifier:</strong>{' '}
              {deleteUserTarget?.enrollment_number || deleteUserTarget?.email || '—'}
            </div>
            {deleteUserDeps ? (
              <div className="vll-hint" style={{ marginTop: '0.4rem' }}>
                Related records: <strong>{deleteUserDeps.memberships}</strong> batch membership(s),{' '}
                <strong>{deleteUserDeps.attempts}</strong> attempt(s),{' '}
                <strong>{deleteUserDeps.allocations}</strong> teacher allocation(s),{' '}
                <strong>{deleteUserDeps.evaluations}</strong> evaluation(s).
              </div>
            ) : (
              <div className="vll-hint" style={{ marginTop: '0.4rem' }}>Checking related academic records…</div>
            )}
          </div>

          {deleteUserDeps &&
          (deleteUserDeps.attempts > 0 || deleteUserDeps.evaluations > 0 || deleteUserDeps.allocations > 0) ? (
            <Alert variant="error">
              Warning: This account has academic history. Deleting it permanently removes all listed memberships, attempts, evaluations, and allocations along with the Auth user. Use Deactivate for genuine users.
            </Alert>
          ) : (
            <Alert variant="warning">
              Deletion is permanent and removes both the profile and Supabase Auth user.
            </Alert>
          )}

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
            <input
              type="checkbox"
              checked={deleteUserConfirmed}
              onChange={(e) => setDeleteUserConfirmed(e.target.checked)}
              required
            />
            <span>I confirm this is a test user and understand deletion is permanent.</span>
          </label>

          <div className="vll-actions">
            <button
              type="submit"
              className="vll-btn vll-btn-danger"
              disabled={!deleteUserConfirmed || !deleteUserDeps || saving}
            >
              {saving ? 'Deleting…' : 'Permanently Delete User'}
            </button>
            <button type="button" className="vll-btn vll-btn-secondary" onClick={() => setDeleteUserTarget(null)}>
              Cancel
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
