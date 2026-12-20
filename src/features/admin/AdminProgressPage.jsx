import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminFetchPracticalManagement } from '../../lib/api.js';
import {
  computeAdminProgressOverview,
  computeAdminProgressRows,
  filterAdminProgressRows,
} from './adminMetrics.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function AdminProgressPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    academicYearId: '',
    batchId: '',
    subjectId: '',
    teacherId: '',
    practicalId: '',
    submissionStatus: '',
    evaluationStatus: '',
    availability: '',
  });

  useEffect(() => {
    adminFetchPracticalManagement()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading academic progress…" />;

  const allRows = computeAdminProgressRows(data ?? {});
  const overview = computeAdminProgressOverview({
    batches: data?.batches ?? [],
    memberships: data?.memberships ?? [],
    versions: data?.versions ?? [],
    progressRows: allRows,
  });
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
        title="Academic Progress"
        subtitle="Centralized tracking of practical completion, submissions, evaluations, and resubmissions across batches."
      />
      <Alert variant="error">{error}</Alert>

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Active Batches" value={overview.activeBatches} />
        <StatCard label="Allocated Students" value={overview.allocatedStudents} />
        <StatCard label="Published Practicals" value={overview.publishedPracticals} />
        <StatCard label="Student Submissions" value={overview.totalSubmissions} />
        <StatCard label="Evaluated" value={overview.totalEvaluated} />
        <StatCard label="Pending Evaluation" value={overview.pendingEvaluation} />
        <StatCard label="Awaiting Resubmission" value={overview.awaitingResubmission} />
      </div>

      <div className="vll-card">
        <div className="vll-form-grid" style={{ marginBottom: '1rem' }}>
          <div className="vll-field">
            <label htmlFor="ap-year">Academic Year</label>
            <select id="ap-year" className="vll-select" value={filters.academicYearId} onChange={(e) => setFilters((f) => ({ ...f, academicYearId: e.target.value }))}>
              <option value="">All Academic Years</option>
              {(data?.academicYears ?? []).map((y) => (
                <option key={y.id} value={y.id}>{y.label}{y.is_active === false ? ' (Archived)' : ''}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-batch">Batch</label>
            <select id="ap-batch" className="vll-select" value={filters.batchId} onChange={(e) => setFilters((f) => ({ ...f, batchId: e.target.value }))}>
              <option value="">All Batches</option>
              {(data?.batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>{b.name}{b.is_active === false ? ' (Archived)' : ''}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-subj">Subject</label>
            <select id="ap-subj" className="vll-select" value={filters.subjectId} onChange={(e) => setFilters((f) => ({ ...f, subjectId: e.target.value }))}>
              <option value="">All Subjects</option>
              {(data?.subjects ?? []).map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}{s.is_active === false ? ' (Archived)' : ''}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-teacher">Teacher</label>
            <select id="ap-teacher" className="vll-select" value={filters.teacherId} onChange={(e) => setFilters((f) => ({ ...f, teacherId: e.target.value }))}>
              <option value="">All Teachers</option>
              {uniqueTeachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-prac">Practical</label>
            <select id="ap-prac" className="vll-select" value={filters.practicalId} onChange={(e) => setFilters((f) => ({ ...f, practicalId: e.target.value }))}>
              <option value="">All Practicals</option>
              {(data?.practicals ?? []).map((p) => <option key={p.id} value={p.id}>#{p.number}: {p.title}</option>)}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-substat">Submission Status</label>
            <select id="ap-substat" className="vll-select" value={filters.submissionStatus} onChange={(e) => setFilters((f) => ({ ...f, submissionStatus: e.target.value }))}>
              <option value="">All</option>
              <option value="has_submissions">Has Submissions</option>
              <option value="no_submissions">No Submissions Yet</option>
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-evalstat">Evaluation Status</label>
            <select id="ap-evalstat" className="vll-select" value={filters.evaluationStatus} onChange={(e) => setFilters((f) => ({ ...f, evaluationStatus: e.target.value }))}>
              <option value="">All</option>
              <option value="pending_eval">Pending Evaluation</option>
              <option value="fully_evaluated">Fully Evaluated</option>
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="ap-avail">Availability</label>
            <select id="ap-avail" className="vll-select" value={filters.availability} onChange={(e) => setFilters((f) => ({ ...f, availability: e.target.value }))}>
              <option value="">All</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState message="No progress records match the selected filters." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Year</th>
                    <th>Batch</th>
                    <th>Subject</th>
                    <th>No.</th>
                    <th>Practical Title</th>
                    <th>Teacher</th>
                    <th>Students</th>
                    <th>Submitted</th>
                    <th>Sub %</th>
                    <th>Evaluated</th>
                    <th>Pending</th>
                    <th>Resub</th>
                    <th>Availability</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.assignmentId}>
                      <td>{r.academicYearLabel}</td>
                      <td>
                        <strong>{r.batchName}</strong>
                        {!r.isBatchActive && <div style={{ marginTop: '0.2rem' }}><Badge variant="neutral">Archived</Badge></div>}
                      </td>
                      <td>{r.subjectCode}</td>
                      <td>#{r.practicalNumber}</td>
                      <td>{r.practicalTitle}</td>
                      <td>{r.teacherName}</td>
                      <td>{r.totalStudents}</td>
                      <td>{r.submittedCount}</td>
                      <td><strong>{r.submissionPct}%</strong></td>
                      <td><Badge variant="success">{r.evaluatedCount}</Badge></td>
                      <td><Badge variant={r.pendingEvaluationCount > 0 ? 'warning' : 'neutral'}>{r.pendingEvaluationCount}</Badge></td>
                      <td>{r.activeResubmissions > 0 ? <Badge variant="warning">{r.activeResubmissions}</Badge> : '0'}</td>
                      <td>
                        <div className="vll-actions" style={{ gap: '0.25rem' }}>
                          <Badge variant={r.isOpen ? 'success' : 'danger'}>{r.isOpen ? 'Enabled' : 'Disabled'}</Badge>
                          {!r.isPracticalActive && <Badge variant="neutral">Archived</Badge>}
                        </div>
                      </td>
                      <td>
                        <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/admin/progress/${r.assignmentId}`}>
                          View Details
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {rows.map((r) => (
                <div key={r.assignmentId} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <strong>#{r.practicalNumber}: {r.practicalTitle}</strong>
                    <Badge variant={r.isOpen ? 'success' : 'danger'}>{r.isOpen ? 'Enabled' : 'Disabled'}</Badge>
                  </div>
                  <div className="vll-hint" style={{ margin: '0.2rem 0 0.5rem' }}>
                    {r.academicYearLabel} · {r.batchName} · {r.subjectCode} · {r.teacherName}
                  </div>
                  <div style={{ fontSize: '0.86rem', marginBottom: '0.6rem' }}>
                    Students: <strong>{r.totalStudents}</strong> · Submitted: <strong>{r.submittedCount} ({r.submissionPct}%)</strong> ·
                    Evaluated: <strong>{r.evaluatedCount}</strong> · Pending: <strong>{r.pendingEvaluationCount}</strong>
                  </div>
                  <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/admin/progress/${r.assignmentId}`}>
                    View Details
                  </Link>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
