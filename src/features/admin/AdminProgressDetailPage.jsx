import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  adminFetchAssignmentDetail,
  adminSetAssignmentAvailability,
} from '../../lib/api.js';
import { buildAssignmentStudentRoster } from '../teacher/teacherMetrics.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function AdminProgressDetailPage() {
  const { assignmentId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function load() {
    try {
      setError('');
      setData(await adminFetchAssignmentDetail(assignmentId));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [assignmentId]);

  async function handleToggle() {
    if (!data?.assignment) return;
    const nextOpen = !data.assignment.is_open;
    if (!window.confirm(`${nextOpen ? 'Enable' : 'Disable'} this practical for students in ${data.assignment.batches?.name}?`)) {
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await adminSetAssignmentAvailability(assignmentId, nextOpen);
      setSuccess(`Practical is now ${nextOpen ? 'Enabled' : 'Disabled'}.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingState message="Loading practical progress details…" />;
  if (!data) return <Alert variant="error">{error || 'Practical assignment not found.'}</Alert>;

  const { assignment, teacher } = data;
  const roster = buildAssignmentStudentRoster(data);
  const submittedCount = roster.filter((r) => r.isSubmitted).length;
  const evaluatedCount = roster.filter((r) => r.isEvaluated).length;
  const pendingEvalCount = roster.filter((r) => r.isPendingEval).length;
  const resubCount = roster.filter((r) => r.isResubmission).length;
  const submissionPct = roster.length > 0 ? Math.round((submittedCount / roster.length) * 100) : 0;

  return (
    <div>
      <PageHeader
        title={`#${assignment.practicals?.number}: ${assignment.practical_versions?.title ?? assignment.practicals?.title}`}
        subtitle={`${assignment.batches?.academic_years?.label ?? ''} · ${assignment.batches?.name} · ${assignment.subjects?.code} — ${assignment.subjects?.name} · Teacher: ${teacher?.full_name ?? 'Unassigned'}`}
        actions={
          <>
            <Link to="/admin/progress" className="vll-btn vll-btn-secondary vll-btn-sm">Back to Progress</Link>
            <button
              type="button"
              className={`vll-btn vll-btn-sm ${assignment.is_open ? 'vll-btn-danger' : 'vll-btn-primary'}`}
              disabled={busy}
              onClick={handleToggle}
            >
              {assignment.is_open ? 'Disable Practical' : 'Enable Practical'}
            </button>
          </>
        }
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        <Badge variant="info">Max Marks: {assignment.practical_versions?.max_marks}</Badge>
        <Badge variant="info">Version v{assignment.practical_versions?.version_number}</Badge>
        <Badge variant="info">{assignment.practical_versions?.status}</Badge>
        <Badge variant={assignment.is_open ? 'success' : 'danger'}>
          {assignment.is_open ? 'Enabled' : 'Disabled'}
        </Badge>
        <span className="vll-hint">Due: {formatDateTime(assignment.due_at)}</span>
      </div>

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Total Students" value={roster.length} />
        <StatCard label="Submitted" value={`${submittedCount} (${submissionPct}%)`} />
        <StatCard label="Evaluated / Pending" value={`${evaluatedCount} / ${pendingEvalCount}`} />
        <StatCard label="Resubmission Activity" value={resubCount} />
      </div>

      <div className="vll-card">
        <h2 className="vll-section-title">Student-Level Progress (Read-Only Monitoring)</h2>
        {roster.length === 0 ? (
          <EmptyState message="No active students enrolled in this batch." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Student Name</th>
                    <th>Enrollment No.</th>
                    <th>Submission Status</th>
                    <th>Submission Date</th>
                    <th>Attempt</th>
                    <th>Evaluation Status</th>
                    <th>Marks</th>
                    <th>Resubmission</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((row) => (
                    <tr key={row.studentId}>
                      <td>{row.studentName}</td>
                      <td><strong>{row.enrollmentNumber}</strong></td>
                      <td><Badge variant={row.isEvaluated ? 'success' : row.isPendingEval ? 'warning' : 'neutral'}>{row.submissionStatus}</Badge></td>
                      <td className="vll-hint">{formatDateTime(row.submittedAt)}</td>
                      <td>{row.latestAttempt ? `#${row.latestAttempt.attempt_number}` : '—'}</td>
                      <td><Badge variant={row.evaluationStatus === 'Published' ? 'success' : row.evaluationStatus === 'Draft Saved' ? 'warning' : 'neutral'}>{row.evaluationStatus}</Badge></td>
                      <td>
                        {row.evaluation?.is_published
                          ? `${row.evaluation.total_marks} / ${row.evaluation.max_marks}`
                          : row.evaluation ? 'Draft (hidden)' : '—'}
                      </td>
                      <td>
                        {row.activePermission ? <Badge variant="warning">Enabled</Badge> : row.attemptCount > 1 ? `Attempt #${row.attemptCount}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {roster.map((row) => (
                <div key={row.studentId} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <strong>{row.enrollmentNumber}</strong>
                    <Badge variant={row.isEvaluated ? 'success' : row.isPendingEval ? 'warning' : 'neutral'}>{row.submissionStatus}</Badge>
                  </div>
                  <div className="vll-hint">{row.studentName} · Attempt {row.latestAttempt ? `#${row.latestAttempt.attempt_number}` : '—'}</div>
                  <div style={{ fontSize: '0.86rem', marginTop: '0.35rem' }}>
                    Eval: <strong>{row.evaluationStatus}</strong> · Marks:{' '}
                    <strong>{row.evaluation?.is_published ? `${row.evaluation.total_marks}/${row.evaluation.max_marks}` : '—'}</strong>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
