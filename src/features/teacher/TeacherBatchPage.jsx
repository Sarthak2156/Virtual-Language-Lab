import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { teacherFetchDashboard } from '../../lib/api.js';
import {
  computeBatchAssignmentsSummary,
  computeTeacherBatchSummaries,
} from './teacherMetrics.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function TeacherBatchPage() {
  const { batchId } = useParams();
  const { profile } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    teacherFetchDashboard(profile.id)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [profile.id]);

  if (loading) return <LoadingState message="Loading batch details…" />;
  if (error) return <Alert variant="error">{error}</Alert>;

  const batches = computeTeacherBatchSummaries(data);
  const batchSummary = batches.find((b) => b.batchId === batchId);

  if (!batchSummary) {
    return (
      <div className="vll-card">
        <Alert variant="error">This batch is not allocated to your account or does not exist.</Alert>
        <Link to="/teacher/batches" className="vll-btn vll-btn-secondary vll-btn-sm">
          Back to My Batches
        </Link>
      </div>
    );
  }

  const assignmentRows = computeBatchAssignmentsSummary({
    batchId,
    assignments: data.assignments,
    attempts: data.attempts,
    memberships: data.memberships,
    permissions: data.permissions,
  });

  return (
    <div>
      <PageHeader
        title={`Batch: ${batchSummary.batch?.name}`}
        subtitle={`${batchSummary.batch?.department} · Semester ${batchSummary.batch?.semester}`}
        actions={
          <Link to="/teacher/batches" className="vll-btn vll-btn-secondary vll-btn-sm">
            Back to My Batches
          </Link>
        }
      />

      <div className="vll-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        <Badge variant={batchSummary.batch?.is_active !== false ? 'success' : 'danger'}>
          {batchSummary.batch?.is_active !== false ? 'Active Batch' : 'Inactive Batch'}
        </Badge>
        {batchSummary.subjects.map((s) => (
          <Badge key={s.id} variant="info">{s.code} — {s.name}</Badge>
        ))}
      </div>

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Total Students" value={batchSummary.studentCount} />
        <StatCard label="Assignments" value={batchSummary.assignmentCount} />
        <StatCard label="Pending Review" value={batchSummary.pendingEvaluationCount} />
        <StatCard label="Evaluated" value={batchSummary.evaluatedCount} />
      </div>

      <div className="vll-card">
        <h2 className="vll-section-title">Batch Practical Assignments</h2>
        {assignmentRows.length === 0 ? (
          <EmptyState message="No practicals have been assigned to this batch for your subjects yet." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Assignment</th>
                    <th>Subject</th>
                    <th>Assigned / Due</th>
                    <th>Students</th>
                    <th>Submitted / Not Sub</th>
                    <th>Pending Eval / Eval</th>
                    <th>Resubmissions</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {assignmentRows.map((row) => {
                    const a = row.assignment;
                    return (
                      <tr key={a.id}>
                        <td>
                          <strong>#{a.practicals?.number}: {a.practicals?.title}</strong>
                          <div className="vll-hint">v{a.practical_versions?.version_number} · {a.practical_versions?.max_marks} marks</div>
                        </td>
                        <td>{a.subjects?.code}</td>
                        <td className="vll-hint">
                          <div>Assigned: {formatDateTime(a.created_at)}</div>
                          <div>Due: {formatDateTime(a.due_at)}</div>
                        </td>
                        <td>{row.totalStudents}</td>
                        <td>
                          <Badge variant="info">{row.submittedCount} submitted</Badge>{' '}
                          <Badge variant="neutral">{row.notSubmittedCount} pending</Badge>
                        </td>
                        <td>
                          <Badge variant={row.pendingEvaluationCount > 0 ? 'warning' : 'neutral'}>
                            {row.pendingEvaluationCount} pending
                          </Badge>{' '}
                          <Badge variant="success">{row.evaluatedCount} evaluated</Badge>
                        </td>
                        <td>
                          {row.activeResubmissions > 0
                            ? <Badge variant="warning">{row.activeResubmissions} active</Badge>
                            : '—'}
                        </td>
                        <td>
                          <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/assignments/${a.id}`}>
                            Manage / Evaluate
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {assignmentRows.map((row) => {
                const a = row.assignment;
                return (
                  <div key={a.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <strong>#{a.practicals?.number}: {a.practicals?.title}</strong>
                      <Badge variant="info">{a.subjects?.code}</Badge>
                    </div>
                    <div className="vll-hint" style={{ margin: '0.25rem 0 0.5rem' }}>
                      Due: {formatDateTime(a.due_at)} · {row.totalStudents} students
                    </div>
                    <div className="vll-actions" style={{ gap: '0.35rem', marginBottom: '0.65rem' }}>
                      <Badge variant="info">{row.submittedCount} submitted</Badge>
                      <Badge variant="neutral">{row.notSubmittedCount} not submitted</Badge>
                      <Badge variant="warning">{row.pendingEvaluationCount} to grade</Badge>
                      <Badge variant="success">{row.evaluatedCount} evaluated</Badge>
                    </div>
                    <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/assignments/${a.id}`}>
                      Manage / Evaluate
                    </Link>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
