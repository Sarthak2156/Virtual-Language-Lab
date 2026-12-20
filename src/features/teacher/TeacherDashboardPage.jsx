import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { teacherFetchDashboard } from '../../lib/api.js';
import {
  computeTeacherBatchSummaries,
  computeTeacherOverviewStats,
} from './teacherMetrics.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function TeacherDashboardPage({ section = 'overview' }) {
  const { profile } = useAuth();
  const [data, setData] = useState({
    allocations: [],
    assignments: [],
    attempts: [],
    memberships: [],
    permissions: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [evalFilter, setEvalFilter] = useState('submitted');

  useEffect(() => {
    teacherFetchDashboard(profile.id)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [profile.id]);

  if (loading) return <LoadingState message="Loading teacher portal…" />;

  const stats = computeTeacherOverviewStats(data);
  const batches = computeTeacherBatchSummaries(data);
  const filteredAttempts = data.attempts.filter((a) =>
    evalFilter === 'all' ? true : a.status === evalFilter,
  );

  const pageMeta = {
    overview: {
      title: 'Teacher Dashboard',
      subtitle: 'Overview of your allocated batches, student progress, assignments, and evaluations.',
    },
    batches: {
      title: 'My Allocated Batches',
      subtitle: 'Open any batch to view its assigned subjects, student counts, and practicals.',
    },
    assignments: {
      title: 'My Assignments',
      subtitle: 'Manage student submissions, evaluations, and resubmissions across your batches.',
    },
    evaluations: {
      title: 'Evaluations Queue',
      subtitle: 'Review pending submissions and published evaluations across your allocated batches.',
    },
  }[section] ?? { title: 'Teacher Dashboard', subtitle: '' };

  return (
    <div>
      <PageHeader title={pageMeta.title} subtitle={pageMeta.subtitle} />
      <Alert variant="error">{error}</Alert>

      {section === 'overview' && (
        <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
          <StatCard label="Allocated Batches" value={stats.allocatedBatches} />
          <StatCard label="Allocated Students" value={stats.allocatedStudents} />
          <StatCard label="Total Assignments" value={stats.totalAssignments} />
          <StatCard label="Submitted Submissions" value={stats.submittedSubmissions} />
          <StatCard label="Pending Submissions" value={stats.pendingSubmissions} />
          <StatCard label="Pending Evaluations" value={stats.pendingEvaluations} />
          <StatCard label="Evaluated Submissions" value={stats.evaluatedSubmissions} />
          <StatCard label="Resubmission Enabled" value={stats.resubmissionEnabledCount} />
        </div>
      )}

      {(section === 'overview' || section === 'batches') && (
        <div className="vll-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <h2 className="vll-section-title" style={{ margin: 0 }}>Allocated Batches</h2>
            {section === 'overview' && batches.length > 0 && (
              <Link to="/teacher/batches" className="vll-btn vll-btn-secondary vll-btn-sm">
                View All Batches
              </Link>
            )}
          </div>

          {batches.length === 0 ? (
            <EmptyState message="No batches or subjects are currently allocated to you." />
          ) : (
            <div className="vll-grid vll-grid-2">
              {batches.map((b) => (
                <div
                  key={b.batchId}
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.65rem',
                    background: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-heading-primary)' }}>
                        {b.batch?.name}
                      </div>
                      <div className="vll-hint">
                        {b.batch?.department} · Semester {b.batch?.semester}
                      </div>
                    </div>
                    <Badge variant={b.batch?.is_active !== false ? 'success' : 'danger'}>
                      {b.batch?.is_active !== false ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>

                  <div className="vll-actions" style={{ gap: '0.35rem' }}>
                    {b.subjects.map((s) => (
                      <Badge key={s.id} variant="info">
                        {s.code} — {s.name}
                      </Badge>
                    ))}
                  </div>

                  <div className="vll-grid vll-grid-3" style={{ gap: '0.5rem', background: 'var(--color-bg-subtle)', padding: '0.6rem', borderRadius: 'var(--radius-sm)' }}>
                    <div>
                      <div className="vll-hint">Students</div>
                      <strong>{b.studentCount}</strong>
                    </div>
                    <div>
                      <div className="vll-hint">Assignments</div>
                      <strong>{b.assignmentCount}</strong>
                    </div>
                    <div>
                      <div className="vll-hint">Submitted / Eval</div>
                      <strong>{b.submittedCount} / {b.evaluatedCount}</strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <span className="vll-hint">
                      Pending Review: <strong>{b.pendingEvaluationCount}</strong>
                      {b.resubmissionCount > 0 ? ` · Resubmission: ${b.resubmissionCount}` : ''}
                    </span>
                    <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/batches/${b.batchId}`}>
                      Open Batch
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'assignments' && (
        <div className="vll-card">
          <h2 className="vll-section-title">All Assigned Practicals</h2>
          {data.assignments.length === 0 ? (
            <EmptyState message="No practicals have been assigned to your allocated batches yet." />
          ) : (
            <>
              <div className="vll-desktop-table vll-table-wrap">
                <table className="vll-table">
                  <thead>
                    <tr>
                      <th>Assignment</th>
                      <th>Batch</th>
                      <th>Subject</th>
                      <th>Due Date</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.assignments.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <strong>#{a.practicals?.number}: {a.practicals?.title}</strong>
                          <div className="vll-hint">v{a.practical_versions?.version_number} · {a.practical_versions?.max_marks} marks</div>
                        </td>
                        <td>{a.batches?.name}</td>
                        <td>{a.subjects?.code} — {a.subjects?.name}</td>
                        <td className="vll-hint">{formatDateTime(a.due_at)}</td>
                        <td>
                          <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/assignments/${a.id}`}>
                            Manage / Evaluate
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="vll-mobile-cards">
                {data.assignments.map((a) => (
                  <div key={a.id} className="vll-card" style={{ margin: 0, padding: '0.9rem' }}>
                    <strong>#{a.practicals?.number}: {a.practicals?.title}</strong>
                    <div className="vll-hint" style={{ margin: '0.25rem 0 0.5rem' }}>
                      {a.batches?.name} · {a.subjects?.code} · Due: {formatDateTime(a.due_at)}
                    </div>
                    <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/assignments/${a.id}`}>
                      Manage / Evaluate
                    </Link>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {(section === 'overview' || section === 'evaluations') && (
        <div className="vll-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <h2 className="vll-section-title" style={{ margin: 0 }}>
              {section === 'overview' ? 'Recent Submissions & Evaluations' : 'Submissions Queue'}
            </h2>
            <select
              aria-label="Filter submissions by status"
              className="vll-select"
              style={{ width: 'auto' }}
              value={evalFilter}
              onChange={(e) => setEvalFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="submitted">Pending Evaluation</option>
              <option value="evaluated">Evaluated</option>
              <option value="in_progress">In Progress (Draft)</option>
            </select>
          </div>

          {filteredAttempts.length === 0 ? (
            <EmptyState message="No submissions match the selected filter." />
          ) : (
            <>
              <div className="vll-desktop-table vll-table-wrap">
                <table className="vll-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Batch / Subject</th>
                      <th>Practical</th>
                      <th>Attempt</th>
                      <th>Status</th>
                      <th>Marks</th>
                      <th>Submitted</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAttempts.map((a) => {
                      const ev = Array.isArray(a.evaluations) ? a.evaluations[0] : a.evaluations;
                      return (
                        <tr key={a.id}>
                          <td>
                            <strong>{a.profiles?.enrollment_number}</strong>
                            <div className="vll-hint">{a.profiles?.full_name}</div>
                          </td>
                          <td>{a.practical_assignments?.batches?.name} · {a.practical_assignments?.subjects?.code}</td>
                          <td>#{a.practical_assignments?.practicals?.number}: {a.practical_assignments?.practicals?.title}</td>
                          <td>#{a.attempt_number}</td>
                          <td>
                            <div className="vll-actions" style={{ gap: '0.25rem' }}>
                              <Badge variant={a.status === 'evaluated' ? 'success' : a.status === 'submitted' ? 'warning' : 'neutral'}>
                                {a.status}
                              </Badge>
                              {a.is_late && <Badge variant="danger">Late</Badge>}
                            </div>
                          </td>
                          <td>
                            {ev
                              ? `${ev.total_marks}/${ev.max_marks} ${ev.is_published ? '(Published)' : '(Draft)'}`
                              : a.auto_score != null ? `Auto: ${a.auto_score}` : '—'}
                          </td>
                          <td className="vll-hint">{formatDateTime(a.submitted_at)}</td>
                          <td>
                            <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/attempts/${a.id}`}>
                              Evaluate
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="vll-mobile-cards">
                {filteredAttempts.map((a) => {
                  const ev = Array.isArray(a.evaluations) ? a.evaluations[0] : a.evaluations;
                  return (
                    <div key={a.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <strong>{a.profiles?.enrollment_number}</strong>
                        <Badge variant={a.status === 'evaluated' ? 'success' : a.status === 'submitted' ? 'warning' : 'neutral'}>
                          {a.status}
                        </Badge>
                      </div>
                      <div className="vll-hint">{a.profiles?.full_name}</div>
                      <div style={{ fontSize: '0.88rem', margin: '0.35rem 0' }}>
                        #{a.practical_assignments?.practicals?.number}: {a.practical_assignments?.practicals?.title}
                      </div>
                      <div className="vll-hint" style={{ marginBottom: '0.5rem' }}>
                        {a.practical_assignments?.batches?.name} · {a.practical_assignments?.subjects?.code} · Attempt #{a.attempt_number}
                        {ev ? ` · ${ev.total_marks}/${ev.max_marks}` : ''}
                      </div>
                      <Link className="vll-btn vll-btn-primary vll-btn-sm" to={`/teacher/attempts/${a.id}`}>
                        Evaluate / Review
                      </Link>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
