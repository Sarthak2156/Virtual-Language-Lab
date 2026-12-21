import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DEPARTMENTS } from '../../lib/academics.js';
import {
  adminAssignTeacherSubject,
  adminCreateAcademicYear,
  adminCreateBatch,
  adminCreateSubject,
  adminDeleteTestAcademicYear,
  adminDeleteTestBatch,
  adminDeleteTestSubject,
  adminDeleteTestTeacherAllocation,
  adminFetchAcademics,
  adminFetchAcademicYearDeletePreview,
  adminFetchBatchDeletePreview,
  adminFetchSubjectDeletePreview,
  adminFetchTeacherAllocationDeletePreview,
  adminSetAcademicYearArchiveStatus,
  adminSetBatchArchiveStatus,
  adminSetCurrentAcademicYear,
  adminSetSubjectArchiveStatus,
  adminSetTeacherAllocationArchiveStatus,
} from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

export default function AdminAcademicsPage() {
  const [data, setData] = useState({ academicYears: [], batches: [], subjects: [], assignments: [], teachers: [], memberships: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [tab, setTab] = useState('allocations');
  const [allocFilter, setAllocFilter] = useState('active');
  const [batchFilter, setBatchFilter] = useState('active');
  const [subjectFilter, setSubjectFilter] = useState('active');
  const [yearFilter, setYearFilter] = useState('active');
  const [viewBatch, setViewBatch] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [entityDelete, setEntityDelete] = useState(null);

  const [ayForm, setAyForm] = useState({ label: '', starts_on: '', ends_on: '', is_current: true });
  const [batchForm, setBatchForm] = useState({ academic_year_id: '', name: '', department: '', semester: 1 });
  const [subjForm, setSubjForm] = useState({ code: '', name: '', department: '', semester: 1 });
  const [allocForm, setAllocForm] = useState({ teacherId: '', batchId: '', subjectId: '' });

  async function load() {
    try {
      setError('');
      const res = await adminFetchAcademics();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAddYear(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      await adminCreateAcademicYear({
        label: ayForm.label.trim(),
        starts_on: ayForm.starts_on || null,
        ends_on: ayForm.ends_on || null,
        is_current: ayForm.is_current,
      });
      setSuccess('Academic year created.');
      setAyForm({ label: '', starts_on: '', ends_on: '', is_current: false });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function handleAddBatch(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      await adminCreateBatch({
        academic_year_id: batchForm.academic_year_id,
        name: batchForm.name.trim(),
        department: batchForm.department.trim(),
        semester: Number(batchForm.semester),
      });
      setSuccess('Batch created.');
      setBatchForm({ academic_year_id: batchForm.academic_year_id, name: '', department: '', semester: 1 });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function handleAddSubject(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      await adminCreateSubject({
        code: subjForm.code,
        name: subjForm.name.trim(),
        department: subjForm.department.trim() || null,
        semester: Number(subjForm.semester),
      });
      setSuccess('Subject created.');
      setSubjForm({ code: '', name: '', department: '', semester: 1 });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function handleAssign(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    try {
      await adminAssignTeacherSubject(allocForm);
      setSuccess('Teacher assigned to batch + subject. Any previous active assignment is preserved in history.');
      setAllocForm({ teacherId: '', batchId: '', subjectId: '' });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function handleArchiveToggle(batch) {
    setError('');
    setSuccess('');
    try {
      await adminSetBatchArchiveStatus(batch.id, !batch.is_active);
      setSuccess(
        batch.is_active
          ? `Batch "${batch.name}" archived. Existing memberships and academic history are preserved.`
          : `Batch "${batch.name}" restored to active status.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openDeleteModal(batch) {
    setError('');
    setSuccess('');
    setDeleteTarget(batch);
    setDeletePreview(null);
    setDeleteConfirm(false);
    setDeletePreviewLoading(true);
    try {
      const preview = await adminFetchBatchDeletePreview(batch.id);
      setDeletePreview(preview);
    } catch (err) {
      setError(err.message);
      setDeleteTarget(null);
    } finally {
      setDeletePreviewLoading(false);
    }
  }

  async function handleConfirmDeleteBatch() {
    if (!deleteTarget || !deleteConfirm) return;
    setDeleting(true);
    setError('');
    setSuccess('');
    try {
      const res = await adminDeleteTestBatch({
        batchId: deleteTarget.id,
        confirmAcademicCleanup: Boolean(deletePreview?.hasAcademicHistory),
      });
      setSuccess(
        `Batch "${res.batchName ?? deleteTarget.name}" permanently deleted (${res.deletedMemberships ?? 0} membership(s), ${res.deletedAllocations ?? 0} teacher allocation(s), ${res.deletedAssignments ?? 0} practical assignment(s), ${res.deletedAttempts ?? 0} attempt(s), ${res.deletedEvaluations ?? 0} evaluation(s)). Student/teacher accounts and shared practicals remain intact.`,
      );
      setDeleteTarget(null);
      setDeletePreview(null);
      setDeleteConfirm(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  }

  async function handleYearArchiveToggle(year) {
    setError('');
    setSuccess('');
    try {
      await adminSetAcademicYearArchiveStatus(year.id, year.is_active === false);
      setSuccess(
        year.is_active === false
          ? `Academic year "${year.label}" restored successfully.`
          : `Academic year "${year.label}" archived successfully. Existing batches and history remain preserved.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSubjectArchiveToggle(subj) {
    setError('');
    setSuccess('');
    try {
      await adminSetSubjectArchiveStatus(subj.id, subj.is_active === false);
      setSuccess(
        subj.is_active === false
          ? `Subject "${subj.code}" restored successfully.`
          : `Subject "${subj.code}" archived successfully. Existing practicals and academic history remain preserved.`,
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAllocationArchiveToggle(alloc) {
    setError('');
    setSuccess('');
    try {
      await adminSetTeacherAllocationArchiveStatus(alloc.id, alloc.is_active === false);
      setSuccess(
        alloc.is_active === false
          ? 'Teacher allocation restored successfully.'
          : 'Teacher allocation archived successfully. Historical records remain preserved.',
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openEntityDeleteModal(kind, item) {
    setError('');
    setSuccess('');
    setEntityDelete({ kind, item, preview: null, loading: true, confirm: false, deleting: false });
    try {
      let preview;
      if (kind === 'year') preview = await adminFetchAcademicYearDeletePreview(item.id);
      else if (kind === 'subject') preview = await adminFetchSubjectDeletePreview(item.id);
      else preview = await adminFetchTeacherAllocationDeletePreview(item.id);
      setEntityDelete((prev) => (prev ? { ...prev, preview, loading: false } : null));
    } catch (err) {
      setError(err.message);
      setEntityDelete(null);
    }
  }

  async function handleConfirmEntityDelete() {
    if (!entityDelete?.item || !entityDelete.confirm || !entityDelete.preview?.canDelete) return;
    setEntityDelete((prev) => (prev ? { ...prev, deleting: true } : null));
    setError('');
    setSuccess('');
    try {
      if (entityDelete.kind === 'year') {
        await adminDeleteTestAcademicYear(entityDelete.item.id);
        setSuccess(`Academic year "${entityDelete.item.label}" permanently deleted.`);
      } else if (entityDelete.kind === 'subject') {
        await adminDeleteTestSubject(entityDelete.item.id);
        setSuccess(`Subject "${entityDelete.item.code}" permanently deleted.`);
      } else {
        await adminDeleteTestTeacherAllocation(entityDelete.item.id);
        setSuccess('Unused teacher allocation permanently deleted.');
      }
      setEntityDelete(null);
      await load();
    } catch (err) {
      setError(err.message);
      setEntityDelete((prev) => (prev ? { ...prev, deleting: false } : null));
    }
  }

  if (loading) return <LoadingState message="Loading academic structure…" />;

  const filteredAllocations = (data.assignments ?? []).filter((a) => {
    if (allocFilter === 'active') return a.is_active !== false;
    if (allocFilter === 'archived') return a.is_active === false;
    return true;
  });

  const filteredSubjects = (data.subjects ?? []).filter((s) => {
    if (subjectFilter === 'active') return s.is_active !== false;
    if (subjectFilter === 'archived') return s.is_active === false;
    return true;
  });

  const filteredYears = (data.academicYears ?? []).filter((y) => {
    if (yearFilter === 'active') return y.is_active !== false;
    if (yearFilter === 'archived') return y.is_active === false;
    return true;
  });

  const studentCountByBatch = new Map();
  for (const m of data.memberships ?? []) {
    if (m.is_active === false) continue;
    studentCountByBatch.set(m.batch_id, (studentCountByBatch.get(m.batch_id) ?? 0) + 1);
  }

  const teachersByBatch = new Map();
  for (const a of data.assignments ?? []) {
    if (a.is_active === false) continue;
    if (!teachersByBatch.has(a.batch_id)) teachersByBatch.set(a.batch_id, []);
    const list = teachersByBatch.get(a.batch_id);
    const label = a.profiles?.full_name
      ? `${a.profiles.full_name}${a.subjects?.code ? ` (${a.subjects.code})` : ''}`
      : (a.subjects?.code ?? 'Assigned');
    if (!list.includes(label)) list.push(label);
  }

  const filteredBatches = (data.batches ?? []).filter((b) => {
    if (batchFilter === 'active') return b.is_active !== false;
    if (batchFilter === 'archived') return b.is_active === false;
    return true;
  });

  return (
    <div>
      <PageHeader
        title="Batches, Subjects & Teacher Allocations"
        subtitle="A teacher may teach multiple batches and subjects; each active (batch, subject) has exactly one active teacher."
      />
      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-tabs">
        <button type="button" className={`vll-tab ${tab === 'allocations' ? 'active' : ''}`} onClick={() => setTab('allocations')}>Teacher Allocations</button>
        <button type="button" className={`vll-tab ${tab === 'batches' ? 'active' : ''}`} onClick={() => setTab('batches')}>Batches</button>
        <button type="button" className={`vll-tab ${tab === 'subjects' ? 'active' : ''}`} onClick={() => setTab('subjects')}>Subjects</button>
        <button type="button" className={`vll-tab ${tab === 'years' ? 'active' : ''}`} onClick={() => setTab('years')}>Academic Years</button>
      </div>

      {tab === 'allocations' && (
        <>
          <div className="vll-card">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Assign Teacher to Batch & Subject</h2>
            <form onSubmit={handleAssign} className="vll-form-grid" style={{ alignItems: 'end' }}>
              <div className="vll-field">
                <label htmlFor="al-teacher">Teacher</label>
                <select id="al-teacher" className="vll-select" value={allocForm.teacherId} onChange={(e) => setAllocForm({ ...allocForm, teacherId: e.target.value })} required>
                  <option value="">Select teacher…</option>
                  {data.teachers.filter((t) => t.is_active).map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name} ({t.email})</option>
                  ))}
                </select>
              </div>
              <div className="vll-field">
                <label htmlFor="al-batch">Batch</label>
                <select id="al-batch" className="vll-select" value={allocForm.batchId} onChange={(e) => setAllocForm({ ...allocForm, batchId: e.target.value })} required>
                  <option value="">Select batch…</option>
                  {data.batches.filter((b) => b.is_active).map((b) => (
                    <option key={b.id} value={b.id}>{b.name} — {b.department} (Sem {b.semester})</option>
                  ))}
                </select>
              </div>
              <div className="vll-field">
                <label htmlFor="al-subject">Subject</label>
                <select id="al-subject" className="vll-select" value={allocForm.subjectId} onChange={(e) => setAllocForm({ ...allocForm, subjectId: e.target.value })} required>
                  <option value="">Select subject…</option>
                  {data.subjects.filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="vll-btn vll-btn-primary">Assign / Reassign</button>
            </form>
          </div>

          <div className="vll-card">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Allocation History</h2>
              <div className="vll-field" style={{ minWidth: '180px' }}>
                <label htmlFor="alloc-lifecycle-filter">Lifecycle View</label>
                <select
                  id="alloc-lifecycle-filter"
                  className="vll-select"
                  value={allocFilter}
                  onChange={(e) => setAllocFilter(e.target.value)}
                >
                  <option value="active">Active Allocations</option>
                  <option value="archived">Archived Allocations</option>
                  <option value="all">All Allocations</option>
                </select>
              </div>
            </div>
            {filteredAllocations.length === 0 ? <EmptyState message={`No ${allocFilter === 'all' ? '' : `${allocFilter} `}teacher allocations found.`} /> : (
              <>
                <div className="vll-desktop-table vll-table-wrap">
                  <table className="vll-table">
                    <thead>
                      <tr>
                        <th>Batch</th>
                        <th>Subject</th>
                        <th>Teacher</th>
                        <th>Status</th>
                        <th>Assigned / Ended</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAllocations.map((a) => (
                        <tr key={a.id}>
                          <td>{a.batches?.name} <div className="vll-hint">{a.batches?.department} · Sem {a.batches?.semester}</div></td>
                          <td>{a.subjects?.code} — {a.subjects?.name}</td>
                          <td>{a.profiles?.full_name}</td>
                          <td><Badge variant={a.is_active ? 'success' : 'neutral'}>{a.is_active ? 'Active' : 'Archived'}</Badge></td>
                          <td className="vll-hint">{formatDateTime(a.assigned_at)}{a.ended_at ? ` → ${formatDateTime(a.ended_at)}` : ''}</td>
                          <td>
                            <div className="vll-actions" style={{ gap: '0.4rem' }}>
                              <button
                                type="button"
                                className="vll-btn vll-btn-secondary vll-btn-sm"
                                onClick={() => handleAllocationArchiveToggle(a)}
                              >
                                {a.is_active ? 'Archive' : 'Restore'}
                              </button>
                              <button
                                type="button"
                                className="vll-btn vll-btn-danger vll-btn-sm"
                                onClick={() => openEntityDeleteModal('allocation', a)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="vll-mobile-cards">
                  {filteredAllocations.map((a) => (
                    <div key={a.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong>{a.batches?.name} · {a.subjects?.code}</strong>
                        <Badge variant={a.is_active ? 'success' : 'neutral'}>{a.is_active ? 'Active' : 'Archived'}</Badge>
                      </div>
                      <div className="vll-hint" style={{ margin: '0.25rem 0' }}>{a.profiles?.full_name}</div>
                      <div className="vll-actions" style={{ gap: '0.4rem', marginTop: '0.5rem' }}>
                        <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => handleAllocationArchiveToggle(a)}>
                          {a.is_active ? 'Archive' : 'Restore'}
                        </button>
                        <button type="button" className="vll-btn vll-btn-danger vll-btn-sm" onClick={() => openEntityDeleteModal('allocation', a)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {tab === 'batches' && (
        <>
          <div className="vll-card">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Create Batch</h2>
            <form onSubmit={handleAddBatch} className="vll-form-grid" style={{ alignItems: 'end' }}>
              <div className="vll-field">
                <label htmlFor="b-year">Academic Year</label>
                <select id="b-year" className="vll-select" value={batchForm.academic_year_id} onChange={(e) => setBatchForm({ ...batchForm, academic_year_id: e.target.value })} required>
                  <option value="">Select year…</option>
                  {data.academicYears.filter((y) => y.is_active !== false).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
                </select>
              </div>
              <div className="vll-field">
                <label htmlFor="b-name">Batch Name</label>
                <input id="b-name" className="vll-input" placeholder="e.g., S1" value={batchForm.name} onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })} required />
              </div>
              <div className="vll-field">
                <label htmlFor="b-dept">Department</label>
                <select id="b-dept" className="vll-select" value={batchForm.department} onChange={(e) => setBatchForm({ ...batchForm, department: e.target.value })} required>
                  <option value="">Select department…</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </select>
              </div>
              <div className="vll-field">
                <label htmlFor="b-sem">Semester</label>
                <input id="b-sem" type="number" min="1" max="8" className="vll-input" value={batchForm.semester} onChange={(e) => setBatchForm({ ...batchForm, semester: e.target.value })} required />
              </div>
              <button type="submit" className="vll-btn vll-btn-primary">Create Batch</button>
            </form>
          </div>
          <div className="vll-card">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Batch Directory</h2>
              <div className="vll-field" style={{ minWidth: '180px' }}>
                <label htmlFor="batch-lifecycle-filter">Lifecycle View</label>
                <select
                  id="batch-lifecycle-filter"
                  className="vll-select"
                  value={batchFilter}
                  onChange={(e) => setBatchFilter(e.target.value)}
                >
                  <option value="active">Active Batches</option>
                  <option value="archived">Archived Batches</option>
                  <option value="all">All Batches</option>
                </select>
              </div>
            </div>

            {filteredBatches.length === 0 ? (
              <EmptyState message={`No ${batchFilter === 'all' ? '' : `${batchFilter} `}batches found.`} />
            ) : (
              <>
                <div className="vll-desktop-table vll-table-wrap">
                  <table className="vll-table">
                    <thead>
                      <tr>
                        <th>Batch Name / Code</th>
                        <th>Academic Year</th>
                        <th>Department</th>
                        <th>Total Students</th>
                        <th>Allocated Teachers</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBatches.map((b) => {
                        const studentCount = studentCountByBatch.get(b.id) ?? 0;
                        const teacherList = teachersByBatch.get(b.id) ?? [];
                        return (
                          <tr key={b.id}>
                            <td>
                              <strong>{b.name}</strong>
                              <div className="vll-hint">Semester {b.semester}</div>
                            </td>
                            <td>{b.academic_years?.label ?? '—'}</td>
                            <td>{b.department}</td>
                            <td>{studentCount}</td>
                            <td>{teacherList.length > 0 ? teacherList.join(', ') : <span className="vll-hint">Unassigned</span>}</td>
                            <td>
                              <Badge variant={b.is_active ? 'success' : 'neutral'}>
                                {b.is_active ? 'Active' : 'Archived'}
                              </Badge>
                            </td>
                            <td>
                              <div className="vll-actions" style={{ gap: '0.4rem' }}>
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  onClick={() => setViewBatch(b)}
                                >
                                  View
                                </button>
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  onClick={() => handleArchiveToggle(b)}
                                >
                                  {b.is_active ? 'Archive' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-danger vll-btn-sm"
                                  onClick={() => openDeleteModal(b)}
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="vll-mobile-cards">
                  {filteredBatches.map((b) => {
                    const studentCount = studentCountByBatch.get(b.id) ?? 0;
                    const teacherList = teachersByBatch.get(b.id) ?? [];
                    return (
                      <div key={b.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                          <strong>{b.name}</strong>
                          <Badge variant={b.is_active ? 'success' : 'neutral'}>
                            {b.is_active ? 'Active' : 'Archived'}
                          </Badge>
                        </div>
                        <div className="vll-hint" style={{ margin: '0.25rem 0' }}>
                          {b.academic_years?.label ?? '—'} · {b.department} · Sem {b.semester}
                        </div>
                        <div style={{ fontSize: '0.86rem', marginBottom: '0.6rem' }}>
                          Students: <strong>{studentCount}</strong> · Teachers: <strong>{teacherList.length > 0 ? teacherList.join(', ') : 'Unassigned'}</strong>
                        </div>
                        <div className="vll-actions" style={{ gap: '0.4rem' }}>
                          <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => setViewBatch(b)}>View</button>
                          <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => handleArchiveToggle(b)}>
                            {b.is_active ? 'Archive' : 'Restore'}
                          </button>
                          <button type="button" className="vll-btn vll-btn-danger vll-btn-sm" onClick={() => openDeleteModal(b)}>Delete</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {tab === 'subjects' && (
        <>
          <div className="vll-card">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Create Subject</h2>
            <form onSubmit={handleAddSubject} className="vll-form-grid" style={{ alignItems: 'end' }}>
              <div className="vll-field">
                <label htmlFor="s-code">Subject Code</label>
                <input id="s-code" className="vll-input" placeholder="e.g., 7G502" value={subjForm.code} onChange={(e) => setSubjForm({ ...subjForm, code: e.target.value })} required />
              </div>
              <div className="vll-field">
                <label htmlFor="s-name">Subject Name</label>
                <input id="s-name" className="vll-input" value={subjForm.name} onChange={(e) => setSubjForm({ ...subjForm, name: e.target.value })} required />
              </div>
              <div className="vll-field">
                <label htmlFor="s-sem">Semester</label>
                <input id="s-sem" type="number" min="1" max="8" className="vll-input" value={subjForm.semester} onChange={(e) => setSubjForm({ ...subjForm, semester: e.target.value })} required />
              </div>
              <button type="submit" className="vll-btn vll-btn-primary">Create Subject</button>
            </form>
          </div>
          <div className="vll-card">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Subject Directory</h2>
              <div className="vll-field" style={{ minWidth: '180px' }}>
                <label htmlFor="subject-lifecycle-filter">Lifecycle View</label>
                <select
                  id="subject-lifecycle-filter"
                  className="vll-select"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                >
                  <option value="active">Active Subjects</option>
                  <option value="archived">Archived Subjects</option>
                  <option value="all">All Subjects</option>
                </select>
              </div>
            </div>
            {filteredSubjects.length === 0 ? <EmptyState message={`No ${subjectFilter === 'all' ? '' : `${subjectFilter} `}subjects found.`} /> : (
              <>
                <div className="vll-desktop-table vll-table-wrap">
                  <table className="vll-table">
                    <thead><tr><th>Code</th><th>Name</th><th>Semester</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>
                      {filteredSubjects.map((s) => (
                        <tr key={s.id}>
                          <td><strong>{s.code}</strong></td>
                          <td>{s.name}</td>
                          <td>{s.semester}</td>
                          <td><Badge variant={s.is_active ? 'success' : 'neutral'}>{s.is_active ? 'Active' : 'Archived'}</Badge></td>
                          <td>
                            <div className="vll-actions" style={{ gap: '0.4rem' }}>
                              <button
                                type="button"
                                className="vll-btn vll-btn-secondary vll-btn-sm"
                                onClick={() => handleSubjectArchiveToggle(s)}
                              >
                                {s.is_active ? 'Archive' : 'Restore'}
                              </button>
                              <button
                                type="button"
                                className="vll-btn vll-btn-danger vll-btn-sm"
                                onClick={() => openEntityDeleteModal('subject', s)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="vll-mobile-cards">
                  {filteredSubjects.map((s) => (
                    <div key={s.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong>{s.code} — {s.name}</strong>
                        <Badge variant={s.is_active ? 'success' : 'neutral'}>{s.is_active ? 'Active' : 'Archived'}</Badge>
                      </div>
                      <div className="vll-hint" style={{ margin: '0.25rem 0' }}>Semester {s.semester}</div>
                      <div className="vll-actions" style={{ gap: '0.4rem', marginTop: '0.5rem' }}>
                        <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => handleSubjectArchiveToggle(s)}>
                          {s.is_active ? 'Archive' : 'Restore'}
                        </button>
                        <button type="button" className="vll-btn vll-btn-danger vll-btn-sm" onClick={() => openEntityDeleteModal('subject', s)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {tab === 'years' && (
        <>
          <div className="vll-card">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Create Academic Year</h2>
            <form onSubmit={handleAddYear} className="vll-form-grid" style={{ alignItems: 'end' }}>
              <div className="vll-field">
                <label htmlFor="ay-label">Label</label>
                <input id="ay-label" className="vll-input" placeholder="e.g., 2026-27" value={ayForm.label} onChange={(e) => setAyForm({ ...ayForm, label: e.target.value })} required />
              </div>
              <div className="vll-field">
                <label htmlFor="ay-start">Start Date</label>
                <input id="ay-start" type="date" className="vll-input" value={ayForm.starts_on} onChange={(e) => setAyForm({ ...ayForm, starts_on: e.target.value })} />
              </div>
              <div className="vll-field">
                <label htmlFor="ay-end">End Date</label>
                <input id="ay-end" type="date" className="vll-input" value={ayForm.ends_on} onChange={(e) => setAyForm({ ...ayForm, ends_on: e.target.value })} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', paddingBottom: '0.45rem' }}>
                <input type="checkbox" checked={ayForm.is_current} onChange={(e) => setAyForm({ ...ayForm, is_current: e.target.checked })} />
                Set as Current Year
              </label>
              <button type="submit" className="vll-btn vll-btn-primary">Create Year</button>
            </form>
          </div>
          <div className="vll-card">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Academic Year Directory</h2>
              <div className="vll-field" style={{ minWidth: '180px' }}>
                <label htmlFor="year-lifecycle-filter">Lifecycle View</label>
                <select
                  id="year-lifecycle-filter"
                  className="vll-select"
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                >
                  <option value="active">Active Academic Years</option>
                  <option value="archived">Archived Academic Years</option>
                  <option value="all">All Academic Years</option>
                </select>
              </div>
            </div>
            {filteredYears.length === 0 ? <EmptyState message={`No ${yearFilter === 'all' ? '' : `${yearFilter} `}academic years found.`} /> : (
              <>
                <div className="vll-desktop-table vll-table-wrap">
                  <table className="vll-table">
                    <thead><tr><th>Label</th><th>Start</th><th>End</th><th>Status</th><th>Current</th><th>Actions</th></tr></thead>
                    <tbody>
                      {filteredYears.map((y) => (
                        <tr key={y.id}>
                          <td><strong>{y.label}</strong></td>
                          <td>{y.starts_on || '—'}</td>
                          <td>{y.ends_on || '—'}</td>
                          <td>
                            <Badge variant={y.is_active !== false ? 'success' : 'neutral'}>
                              {y.is_active !== false ? 'Active' : 'Archived'}
                            </Badge>
                          </td>
                          <td>{y.is_current ? <Badge variant="success">Current</Badge> : '—'}</td>
                          <td>
                            <div className="vll-actions" style={{ gap: '0.4rem' }}>
                              {!y.is_current && y.is_active !== false && (
                                <button
                                  type="button"
                                  className="vll-btn vll-btn-secondary vll-btn-sm"
                                  onClick={async () => {
                                    setError(''); setSuccess('');
                                    try {
                                      await adminSetCurrentAcademicYear(y.id);
                                      setSuccess(`${y.label} set as current academic year.`);
                                      await load();
                                    } catch (err) { setError(err.message); }
                                  }}
                                >
                                  Set Current
                                </button>
                              )}
                              <button
                                type="button"
                                className="vll-btn vll-btn-secondary vll-btn-sm"
                                onClick={() => handleYearArchiveToggle(y)}
                              >
                                {y.is_active !== false ? 'Archive' : 'Restore'}
                              </button>
                              <button
                                type="button"
                                className="vll-btn vll-btn-danger vll-btn-sm"
                                onClick={() => openEntityDeleteModal('year', y)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="vll-mobile-cards">
                  {filteredYears.map((y) => (
                    <div key={y.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong>{y.label}</strong>
                        <div className="vll-actions" style={{ gap: '0.25rem' }}>
                          {y.is_current && <Badge variant="success">Current</Badge>}
                          <Badge variant={y.is_active !== false ? 'success' : 'neutral'}>
                            {y.is_active !== false ? 'Active' : 'Archived'}
                          </Badge>
                        </div>
                      </div>
                      <div className="vll-hint" style={{ margin: '0.25rem 0' }}>{y.starts_on || '—'} → {y.ends_on || '—'}</div>
                      <div className="vll-actions" style={{ gap: '0.4rem', marginTop: '0.5rem' }}>
                        <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => handleYearArchiveToggle(y)}>
                          {y.is_active !== false ? 'Archive' : 'Restore'}
                        </button>
                        <button type="button" className="vll-btn vll-btn-danger vll-btn-sm" onClick={() => openEntityDeleteModal('year', y)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
      <Modal
        open={Boolean(viewBatch)}
        title={viewBatch ? `Batch Details — ${viewBatch.name}` : 'Batch Details'}
        onClose={() => setViewBatch(null)}
      >
        {viewBatch && (
          <div style={{ display: 'grid', gap: '0.55rem' }}>
            <div><strong>Batch Name / Code:</strong> {viewBatch.name}</div>
            <div><strong>Academic Year:</strong> {viewBatch.academic_years?.label ?? '—'}</div>
            <div><strong>Department:</strong> {viewBatch.department}</div>
            <div><strong>Semester:</strong> {viewBatch.semester}</div>
            <div>
              <strong>Status:</strong>{' '}
              <Badge variant={viewBatch.is_active ? 'success' : 'neutral'}>
                {viewBatch.is_active ? 'Active' : 'Archived'}
              </Badge>
            </div>
            <div><strong>Active Students:</strong> {studentCountByBatch.get(viewBatch.id) ?? 0}</div>
            <div>
              <strong>Allocated Teachers:</strong>{' '}
              {(teachersByBatch.get(viewBatch.id) ?? []).length > 0
                ? teachersByBatch.get(viewBatch.id).join(', ')
                : 'Unassigned'}
            </div>
            <div className="vll-actions" style={{ marginTop: '0.6rem', justifyContent: 'space-between' }}>
              <Link className="vll-btn vll-btn-primary vll-btn-sm" to="/admin/progress">
                View in Academic Progress
              </Link>
              <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => setViewBatch(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="Permanently Delete Batch"
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeletePreview(null);
            setDeleteConfirm(false);
          }
        }}
      >
        {deletePreviewLoading ? (
          <LoadingState message="Inspecting batch dependencies…" />
        ) : deletePreview ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <Alert variant="info">
              <strong>Archive vs. Delete:</strong> <em>Archive</em> hides a batch from active enrollment, teacher allocation, and new practical assignment workflows while keeping all history. <em>Delete</em> permanently removes this batch and its exclusive batch records.
            </Alert>

            <div style={{ fontSize: '0.92rem', display: 'grid', gap: '0.25rem' }}>
              <div><strong>Batch:</strong> {deletePreview.batchName} (Sem {deletePreview.semester})</div>
              <div><strong>Academic Year:</strong> {deletePreview.academicYearLabel}</div>
              <div><strong>Department:</strong> {deletePreview.department}</div>
              <div><strong>Student Memberships:</strong> {deletePreview.studentMemberships} ({deletePreview.activeStudentMemberships} active)</div>
              <div><strong>Teacher Allocations:</strong> {deletePreview.teacherAllocations}</div>
              <div>
                <strong>Allocated Teachers:</strong>{' '}
                {(deletePreview.allocatedTeachers ?? []).length > 0
                  ? deletePreview.allocatedTeachers.map((t) => t.fullName).join(', ')
                  : 'None'}
              </div>
              <div><strong>Practical Assignments:</strong> {deletePreview.practicalAssignments}</div>
              <div><strong>Student Attempts / Submissions:</strong> {deletePreview.studentAttempts}</div>
              <div><strong>Evaluations / Marks:</strong> {deletePreview.evaluations}</div>
              <div><strong>Resubmission Permissions:</strong> {deletePreview.resubmissionPermissions}</div>
            </div>

            <div style={{ fontSize: '0.88rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.6rem' }}>
              <div><strong>Will be permanently deleted:</strong> this batch record, its student batch memberships, batch-exclusive teacher allocations, batch-exclusive practical assignments, and attempts/evaluations/resubmissions linked to those assignments.</div>
              <div style={{ marginTop: '0.35rem' }}><strong>Will remain intact:</strong> all student &amp; teacher profiles, Supabase Auth accounts, shared practical definitions/versions, academic years, subjects, and audit logs.</div>
            </div>

            {deletePreview.hasAcademicHistory && (
              <Alert variant="warning">
                Warning: This batch has <strong>{deletePreview.studentAttempts}</strong> student attempt(s) and <strong>{deletePreview.evaluations}</strong> evaluation(s). Use <strong>Archive</strong> instead if this is real academic history.
              </Alert>
            )}

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.9rem' }}>
              <input
                type="checkbox"
                checked={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.checked)}
              />
              <span>
                I understand this action is permanent and confirm deleting batch <strong>{deletePreview.batchName}</strong> and its listed batch-exclusive records.
              </span>
            </label>

            <div className="vll-actions" style={{ justifyContent: 'flex-end', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="vll-btn vll-btn-secondary"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeletePreview(null);
                  setDeleteConfirm(false);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="vll-btn vll-btn-danger"
                disabled={!deleteConfirm || deleting || deletePreviewLoading || !deletePreview}
                onClick={handleConfirmDeleteBatch}
              >
                {deleting ? 'Deleting…' : 'Permanently Delete Batch'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(entityDelete)}
        title={
          entityDelete?.kind === 'year'
            ? 'Permanently Delete Academic Year'
            : entityDelete?.kind === 'subject'
              ? 'Permanently Delete Subject'
              : 'Permanently Delete Teacher Allocation'
        }
        onClose={() => {
          if (!entityDelete?.deleting) setEntityDelete(null);
        }}
      >
        {entityDelete?.loading ? (
          <LoadingState message="Inspecting dependencies…" />
        ) : entityDelete?.preview ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <Alert variant="info">
              <strong>Archive vs. Delete:</strong> <em>Archive</em> preserves all historical records while hiding this item from active setup. <em>Permanent Delete</em> is only permitted when no dependent academic records exist.
            </Alert>

            {entityDelete.kind === 'year' && (
              <div style={{ fontSize: '0.92rem', display: 'grid', gap: '0.25rem' }}>
                <div><strong>Academic Year:</strong> {entityDelete.preview.label}</div>
                <div><strong>Batches:</strong> {entityDelete.preview.batches}</div>
                <div><strong>Student Memberships:</strong> {entityDelete.preview.studentMemberships}</div>
                <div><strong>Teacher Allocations:</strong> {entityDelete.preview.teacherAllocations}</div>
                <div><strong>Practical Assignments:</strong> {entityDelete.preview.practicalAssignments}</div>
                <div><strong>Student Attempts:</strong> {entityDelete.preview.studentAttempts}</div>
                <div><strong>Evaluations:</strong> {entityDelete.preview.evaluations}</div>
              </div>
            )}

            {entityDelete.kind === 'subject' && (
              <div style={{ fontSize: '0.92rem', display: 'grid', gap: '0.25rem' }}>
                <div><strong>Subject:</strong> {entityDelete.preview.code} — {entityDelete.preview.name}</div>
                <div><strong>Practicals:</strong> {entityDelete.preview.practicals}</div>
                <div><strong>Teacher Allocations:</strong> {entityDelete.preview.teacherAllocations}</div>
                <div><strong>Practical Assignments:</strong> {entityDelete.preview.practicalAssignments}</div>
                <div><strong>Student Attempts:</strong> {entityDelete.preview.studentAttempts}</div>
                <div><strong>Evaluations:</strong> {entityDelete.preview.evaluations}</div>
              </div>
            )}

            {entityDelete.kind === 'allocation' && (
              <div style={{ fontSize: '0.92rem', display: 'grid', gap: '0.25rem' }}>
                <div><strong>Teacher:</strong> {entityDelete.preview.teacherName}</div>
                <div><strong>Batch:</strong> {entityDelete.preview.batchName}</div>
                <div><strong>Subject:</strong> {entityDelete.preview.subjectCode} — {entityDelete.preview.subjectName}</div>
                <div><strong>Practical Assignments:</strong> {entityDelete.preview.practicalAssignments}</div>
                <div><strong>Student Attempts:</strong> {entityDelete.preview.studentAttempts}</div>
                <div><strong>Evaluations:</strong> {entityDelete.preview.evaluations}</div>
              </div>
            )}

            {!entityDelete.preview.canDelete ? (
              <Alert variant="warning">
                {entityDelete.kind === 'year'
                  ? `Cannot delete: this academic year still contains ${entityDelete.preview.batches} batch(es). Archive it or remove test batches first.`
                  : entityDelete.kind === 'subject'
                    ? 'Cannot delete: this subject is referenced by practicals, teacher allocations, or practical assignments. Archive it instead.'
                    : 'Cannot delete: academic records (practical assignments, attempts, or evaluations) depend on this allocation. Archive it instead.'}
              </Alert>
            ) : (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={entityDelete.confirm}
                  onChange={(e) => setEntityDelete((prev) => (prev ? { ...prev, confirm: e.target.checked } : null))}
                />
                <span>I confirm permanently deleting this unused record. This action cannot be undone.</span>
              </label>
            )}

            <div className="vll-actions" style={{ justifyContent: 'flex-end', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="vll-btn vll-btn-secondary"
                disabled={entityDelete.deleting}
                onClick={() => setEntityDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="vll-btn vll-btn-danger"
                disabled={!entityDelete.preview.canDelete || !entityDelete.confirm || entityDelete.deleting}
                onClick={handleConfirmEntityDelete}
              >
                {entityDelete.deleting ? 'Deleting…' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
