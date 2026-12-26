import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { studentFetchDashboard } from '../../lib/api.js';
import { formatDateTime, formatPracticalDisplayTitle } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

function LanguageLabIllustration() {
  return (
    <img
      src="/assets/student-communication.jpg"
      alt="Students communicating and learning in the Virtual Language Lab"
      className="vll-student-hero-art"
    />
  );
}

export default function StudentDashboardPage({ section = 'home' }) {
  const { profile } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [taskFilter, setTaskFilter] = useState('all');

  useEffect(() => {
    studentFetchDashboard(profile.id)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [profile.id]);

  if (loading) return <LoadingState message="Loading your learning space…" />;

  const assignments = (data?.assignments ?? []).filter((a) => a.practicals?.is_active !== false);
  const attempts = data?.attempts ?? [];
  const evaluations = data?.evaluations ?? [];
  const activePerms = data?.activePermissions ?? [];
  const activeBatch = data?.activeMembership?.batches ?? null;

  const inProgressAssignment = assignments.find((a) => {
    const latest = attempts.find((at) => at.practical_assignment_id === a.id);
    return a.is_open && latest?.status === 'in_progress';
  });

  const pendingAssignments = assignments.filter((a) => {
    const latest = attempts.find((at) => at.practical_assignment_id === a.id);
    const hasPerm = activePerms.some((p) => p.practical_assignment_id === a.id);
    if (!a.is_open) return false;
    if (!latest) return true;
    return latest.status === 'in_progress' || hasPerm;
  });

  const completedCount = assignments.filter((a) => {
    const latest = attempts.find((at) => at.practical_assignment_id === a.id);
    return latest && (latest.status === 'submitted' || latest.status === 'evaluated');
  }).length;

  const progressPct = assignments.length > 0 ? Math.round((completedCount / assignments.length) * 100) : 0;

  if (section === 'tasks') {
    const filteredAssignments = assignments.filter((a) => {
      const latest = attempts.find((at) => at.practical_assignment_id === a.id);
      const pubEval = latest ? evaluations.find((ev) => ev.attempt_id === latest.id) : null;
      if (taskFilter === 'pending') {
        return !pubEval && (!latest || latest.status === 'in_progress');
      }
      if (taskFilter === 'graded') {
        return Boolean(pubEval);
      }
      return true;
    });

    return (
      <div className="vll-student-home">
        <PageHeader
          title="My Tasks"
          subtitle="Open an assigned practical to start, continue your draft, or check status."
        />
        <Alert variant="error">{error}</Alert>

        <div className="vll-card vll-student-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.85rem' }}>
            <h2 className="vll-section-title" style={{ margin: 0 }}>Assigned Practicals</h2>
            <div className="vll-actions" role="tablist" aria-label="Filter tasks" style={{ gap: '0.4rem' }}>
              {[
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'graded', label: 'Graded' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={taskFilter === tab.id}
                  className={`vll-btn vll-btn-sm ${taskFilter === tab.id ? 'vll-btn-primary' : 'vll-btn-secondary'}`}
                  onClick={() => setTaskFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAssignments.length === 0 ? (
            <EmptyState
              message={
                assignments.length === 0
                  ? 'No practicals have been assigned to your batch yet.'
                  : 'No tasks match this filter.'
              }
            />
          ) : (
            <>
              <div className="vll-desktop-table vll-table-wrap">
                <table className="vll-table">
                  <thead><tr><th>Practical</th><th>Subject</th><th>Due Date</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {filteredAssignments.map((a) => {
                      const latest = attempts.find((at) => at.practical_assignment_id === a.id);
                      const hasPerm = activePerms.some((p) => p.practical_assignment_id === a.id);
                      const pubEval = latest ? evaluations.find((ev) => ev.attempt_id === latest.id) : null;
                      const titleText = formatPracticalDisplayTitle(a.practical_versions?.title ?? a.practicals?.title);
                      return (
                        <tr key={a.id}>
                          <td>
                            <strong>#{a.practicals?.number}: {titleText}</strong>
                            <div className="vll-hint">{a.practical_versions?.max_marks} marks · v{a.practical_versions?.version_number}</div>
                          </td>
                          <td>{a.subjects?.code}</td>
                          <td className="vll-hint">{formatDateTime(a.due_at)}</td>
                          <td>
                            <div className="vll-actions" style={{ gap: '0.25rem' }}>
                              {!a.is_open && <Badge variant="danger">Disabled</Badge>}
                              {pubEval ? (
                                <Badge variant="success">Evaluated ({pubEval.total_marks}/{pubEval.max_marks})</Badge>
                              ) : latest ? (
                                <Badge variant={latest.status === 'submitted' ? 'info' : 'warning'}>
                                  {latest.status === 'submitted' ? 'Submitted — Awaiting Evaluation' : 'In Progress'}
                                </Badge>
                              ) : (
                                <Badge variant="warning">{a.is_open ? 'Pending' : 'Unavailable'}</Badge>
                              )}
                              {latest?.is_late && <Badge variant="danger">Late</Badge>}
                              {hasPerm && a.is_open && <Badge variant="warning">Resubmission Allowed</Badge>}
                            </div>
                          </td>
                          <td>
                            {!a.is_open && !latest ? (
                              <span className="vll-hint">Currently unavailable</span>
                            ) : (
                              <Link
                                className="vll-btn vll-btn-primary vll-btn-sm"
                                to={
                                  latest && latest.status !== 'in_progress' && !(hasPerm && a.is_open)
                                    ? `/student/practicals/${a.id}/status`
                                    : `/student/practicals/${a.id}`
                                }
                              >
                                {!latest ? 'Start' : latest.status === 'in_progress' && a.is_open ? 'Continue' : hasPerm && a.is_open ? 'Resubmit' : 'View Status'}
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="vll-mobile-cards">
                {filteredAssignments.map((a) => {
                  const latest = attempts.find((at) => at.practical_assignment_id === a.id);
                  const hasPerm = activePerms.some((p) => p.practical_assignment_id === a.id);
                  const pubEval = latest ? evaluations.find((ev) => ev.attempt_id === latest.id) : null;
                  const titleText = formatPracticalDisplayTitle(a.practical_versions?.title ?? a.practicals?.title);
                  return (
                    <div key={a.id} className="vll-student-mobile-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                        <strong>#{a.practicals?.number}: {titleText}</strong>
                        {pubEval ? (
                          <Badge variant="success">{pubEval.total_marks}/{pubEval.max_marks}</Badge>
                        ) : latest ? (
                          <Badge variant={latest.status === 'submitted' ? 'info' : 'warning'}>
                            {latest.status === 'submitted' ? 'Submitted' : 'In Progress'}
                          </Badge>
                        ) : (
                          <Badge variant="warning">{a.is_open ? 'Pending' : 'Unavailable'}</Badge>
                        )}
                      </div>
                      <div className="vll-hint" style={{ margin: '0.25rem 0 0.5rem' }}>
                        {a.subjects?.code} · {a.practical_versions?.max_marks} marks · Due: {formatDateTime(a.due_at)}
                      </div>
                      <div className="vll-actions" style={{ gap: '0.35rem', marginBottom: '0.6rem' }}>
                        {!a.is_open && <Badge variant="danger">Disabled</Badge>}
                        {latest?.is_late && <Badge variant="danger">Late</Badge>}
                        {hasPerm && a.is_open && <Badge variant="warning">Resubmission Allowed</Badge>}
                      </div>
                      {!a.is_open && !latest ? (
                        <span className="vll-hint">Currently unavailable</span>
                      ) : (
                        <Link
                          className="vll-btn vll-btn-primary"
                          style={{ width: '100%' }}
                          to={
                            latest && latest.status !== 'in_progress' && !(hasPerm && a.is_open)
                              ? `/student/practicals/${a.id}/status`
                              : `/student/practicals/${a.id}`
                          }
                        >
                          {!latest ? 'Start Practical' : latest.status === 'in_progress' && a.is_open ? 'Continue Draft' : hasPerm && a.is_open ? 'Start Resubmission' : 'View Status'}
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {data?.teachers?.length > 0 && (
          <div className="vll-card vll-student-card">
            <h2 className="vll-section-title" style={{ marginTop: 0 }}>My Subjects &amp; Faculty</h2>
            <div className="vll-grid vll-grid-3">
              {data.teachers.map((t) => (
                <div key={t.id} className="vll-student-subject-card">
                  <div style={{ fontWeight: 700, color: 'var(--color-navy)' }}>{t.subjects?.code}</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 600 }}>{t.subjects?.name}</div>
                  <div className="vll-hint">Faculty: {t.profiles?.full_name}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="vll-student-home">
      <section className="vll-student-hero">
        <div className="vll-student-hero-content">
          <h1 className="vll-student-hero-title">Hi, {profile?.full_name} 👋</h1>
          <p className="vll-student-hero-note">
            Ready to improve your communication skills today?
          </p>
          <h2 className="vll-student-app-title">Virtual Language Lab</h2>
          <div className="vll-student-academic-card">
            {activeBatch ? (
              <>
                <span>Batch: {activeBatch.name}</span>
                {profile?.branch || activeBatch.department ? (
                  <span>· {profile?.branch || activeBatch.department}</span>
                ) : null}
                <span>· Semester {activeBatch.semester}</span>
                {activeBatch.academic_years?.label ? (
                  <span>· {activeBatch.academic_years.label}</span>
                ) : null}
              </>
            ) : (
              <span>No active batch assigned yet. Contact your administrator.</span>
            )}
          </div>
        </div>
        <LanguageLabIllustration />
      </section>

      <Alert variant="error">{error}</Alert>

      {profile?.enrollment_number && profile?.full_name === profile?.enrollment_number && (
        <Alert variant="info">
          Your account was pre-enrolled with your Enrollment Number. Please{' '}
          <Link to="/profile" style={{ fontWeight: 700, textDecoration: 'underline' }}>
            complete your profile details
          </Link>{' '}
          (full name, branch, and optional email).
        </Alert>
      )}

      <section className="vll-student-tasks-card">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--color-navy-dark)' }}>📚 My Tasks</h2>
            {pendingAssignments.length > 0 ? (
              <Badge variant="warning">{pendingAssignments.length} pending</Badge>
            ) : (
              <Badge variant="success">All caught up</Badge>
            )}
          </div>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: '0.94rem' }}>
            Practicals and assignments waiting for you
          </p>
        </div>
        <div className="vll-student-quick-links">
          {inProgressAssignment ? (
            <>
              <Link
                className="vll-btn vll-btn-primary"
                to={`/student/practicals/${inProgressAssignment.id}`}
              >
                Continue
              </Link>
              <Link className="vll-btn vll-btn-secondary" to="/student/tasks">
                View Tasks
              </Link>
            </>
          ) : (
            <Link className="vll-btn vll-btn-primary" to="/student/tasks">
              {pendingAssignments.length > 0 ? 'Start Learning' : 'View Tasks'}
            </Link>
          )}
        </div>
      </section>

      <div className="vll-student-stats-2">
        <StatCard label="Enrollment No." value={profile?.enrollment_number || '—'} />
        <StatCard label="Assigned Practicals" value={assignments.length} />
      </div>

      {assignments.length > 0 && (
        <div className="vll-card vll-student-card" style={{ padding: '0.9rem 1.15rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.45rem' }}>
            <span className="vll-hint" style={{ margin: 0 }}>
              <strong>{completedCount}</strong> of <strong>{assignments.length}</strong> practicals submitted
            </span>
            <span className="vll-hint" style={{ margin: 0 }}>
              {evaluations.length} result{evaluations.length === 1 ? '' : 's'} published
            </span>
          </div>
          <div className="vll-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="vll-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
