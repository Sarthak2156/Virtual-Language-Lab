import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { teacherFetchAssignmentManagement } from '../../lib/api.js';
import {
  buildAssignmentStudentRoster,
  filterAssignmentRoster,
} from './teacherMetrics.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function TeacherAssignmentPage() {
  const { assignmentId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterKey, setFilterKey] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    teacherFetchAssignmentManagement(assignmentId)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [assignmentId]);

  if (loading) return <LoadingState message="Loading assignment roster…" />;
  if (error || !data) {
    return (
      <div className="vll-card">
        <Alert variant="error">{error || 'Assignment not found or unauthorized.'}</Alert>
        <Link to="/teacher" className="vll-btn vll-btn-secondary vll-btn-sm">Back to Dashboard</Link>
      </div>
    );
  }

  const { assignment } = data;
  const roster = buildAssignmentStudentRoster(data);
  const filtered = filterAssignmentRoster(roster, filterKey, search);

  const counts = {
    all: roster.length,
    submitted: roster.filter((r) => r.isSubmitted).length,
    not_submitted: roster.filter((r) => r.isNotSubmitted).length,
    pending_evaluation: roster.filter((r) => r.isPendingEval).length,
    evaluated: roster.filter((r) => r.isEvaluated).length,
    resubmission: roster.filter((r) => r.isResubmission).length,
  };

  const tabs = [
    { key: 'all', label: `All Students (${counts.all})` },
    { key: 'submitted', label: `Submitted (${counts.submitted})` },
    { key: 'not_submitted', label: `Not Submitted (${counts.not_submitted})` },
    { key: 'pending_evaluation', label: `Pending Evaluation (${counts.pending_evaluation})` },
    { key: 'evaluated', label: `Evaluated (${counts.evaluated})` },
    { key: 'resubmission', label: `Resubmission (${counts.resubmission})` },
  ];

  return (
    <div>
      <PageHeader
        title={`#${assignment.practicals?.number}: ${assignment.practical_versions?.title ?? assignment.practicals?.title}`}
        subtitle={`${assignment.batches?.name} · ${assignment.subjects?.code} — ${assignment.subjects?.name} · Due: ${formatDateTime(assignment.due_at)}`}
        actions={
          <Link to={`/teacher/batches/${assignment.batch_id}`} className="vll-btn vll-btn-secondary vll-btn-sm">
            Back to Batch
          </Link>
        }
      />

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Total Students" value={counts.all} />
        <StatCard label="Submitted" value={counts.submitted} />
        <StatCard label="Pending Evaluation" value={counts.pending_evaluation} />
        <StatCard label="Evaluated" value={counts.evaluated} />
      </div>

      <div className="vll-card">
        <div className="vll-tabs" role="tablist" aria-label="Filter student submissions">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={filterKey === t.key}
              className={`vll-tab ${filterKey === t.key ? 'active' : ''}`}
              onClick={() => setFilterKey(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="vll-field" style={{ maxWidth: '340px', marginBottom: '1rem' }}>
          <label htmlFor="assign-search">Search Student</label>
          <input
            id="assign-search"
            className="vll-input"
            placeholder="Enrollment number or name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState message="No students match the selected filter." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Enrollment No.</th>
                    <th>Student Name</th>
                    <th>Submission Status</th>
                    <th>Submission Date</th>
                    <th>Evaluation Status</th>
                    <th>Marks</th>
                    <th>Resubmission</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => (
                    <tr key={row.studentId}>
                      <td><strong>{row.enrollmentNumber}</strong></td>
                      <td>{row.studentName}</td>
                      <td>
                        <Badge
                          variant={
                            row.isEvaluated
                              ? 'success'
                              : row.isPendingEval
                                ? 'warning'
                                : row.latestAttempt
                                  ? 'info'
                                  : 'neutral'
                          }
                        >
                          {row.submissionStatus}
                        </Badge>
                      </td>
                      <td className="vll-hint">{formatDateTime(row.submittedAt)}</td>
                      <td>
                        <Badge
                          variant={
                            row.evaluationStatus === 'Published'
                              ? 'success'
                              : row.evaluationStatus === 'Draft Saved'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {row.evaluationStatus}
                        </Badge>
                      </td>
                      <td>
                        {row.evaluation
                          ? `${row.evaluation.total_marks} / ${row.evaluation.max_marks}`
                          : row.latestAttempt?.auto_score != null
                            ? `Auto: ${row.latestAttempt.auto_score}`
                            : '—'}
                      </td>
                      <td>
                        {row.activePermission ? (
                          <Badge variant="warning">Enabled (Attempt #{row.attemptCount + 1})</Badge>
                        ) : row.attemptCount > 1 ? (
                          <Badge variant="info">Attempt #{row.attemptCount}</Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {row.latestAttempt && row.latestAttempt.status !== 'in_progress' ? (
                          <Link
                            className="vll-btn vll-btn-primary vll-btn-sm"
                            to={`/teacher/attempts/${row.latestAttempt.id}`}
                          >
                            {row.isEvaluated ? 'View / Update' : 'Evaluate'}
                          </Link>
                        ) : (
                          <span className="vll-hint">
                            {row.latestAttempt ? 'Draft in progress' : 'Not submitted'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {filtered.map((row) => (
                <div
                  key={row.studentId}
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.9rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <strong>{row.enrollmentNumber}</strong>
                    <Badge variant={row.isEvaluated ? 'success' : row.isPendingEval ? 'warning' : 'neutral'}>
                      {row.submissionStatus}
                    </Badge>
                  </div>
                  <div className="vll-hint" style={{ margin: '0.2rem 0 0.5rem' }}>
                    {row.studentName} · Eval: {row.evaluationStatus}
                  </div>
                  <div style={{ fontSize: '0.86rem', marginBottom: '0.6rem' }}>
                    Marks:{' '}
                    <strong>
                      {row.evaluation
                        ? `${row.evaluation.total_marks} / ${row.evaluation.max_marks}`
                        : row.latestAttempt?.auto_score != null
                          ? `Auto: ${row.latestAttempt.auto_score}`
                          : '—'}
                    </strong>
                    {row.activePermission && (
                      <div style={{ marginTop: '0.25rem' }}>
                        <Badge variant="warning">Resubmission Enabled</Badge>
                      </div>
                    )}
                  </div>
                  {row.latestAttempt && row.latestAttempt.status !== 'in_progress' ? (
                    <Link
                      className="vll-btn vll-btn-primary vll-btn-sm"
                      to={`/teacher/attempts/${row.latestAttempt.id}`}
                    >
                      {row.isEvaluated ? 'View / Update Evaluation' : 'Evaluate Submission'}
                    </Link>
                  ) : (
                    <span className="vll-hint">
                      {row.latestAttempt ? 'Draft in progress' : 'Awaiting student submission'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
