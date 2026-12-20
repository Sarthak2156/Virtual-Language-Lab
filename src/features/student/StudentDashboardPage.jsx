import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { studentFetchDashboard } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function StudentDashboardPage() {
  const { profile } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    studentFetchDashboard(profile.id)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [profile.id]);

  if (loading) return <LoadingState message="Loading your dashboard…" />;

  const assignments = (data?.assignments ?? []).filter((a) => a.practicals?.is_active !== false);
  const attempts = data?.attempts ?? [];
  const evaluations = data?.evaluations ?? [];
  const activePerms = data?.activePermissions ?? [];
  const activeBatch = data?.activeMembership?.batches ?? null;

  const submittedCount = attempts.filter((a) => a.status !== 'in_progress').length;
  const publishedCount = evaluations.length;

  return (
    <div>
      <PageHeader
        title={`Welcome, ${profile?.full_name}`}
        subtitle={
          activeBatch
            ? `${activeBatch.name} · ${activeBatch.department} · Semester ${activeBatch.semester} (${activeBatch.academic_years?.label ?? ''})`
            : 'No active batch assigned yet. Contact your administrator.'
        }
      />
      <Alert variant="error">{error}</Alert>

      {profile?.enrollment_number && profile?.full_name === profile?.enrollment_number && (
        <Alert variant="info">
          Your account was pre-enrolled with your Enrollment Number. Please{' '}
          <Link to="/profile" style={{ fontWeight: 700, textDecoration: 'underline' }}>
            complete your profile details
          </Link>{' '}
          (full name, department, and optional email).
        </Alert>
      )}

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Enrollment No." value={profile?.enrollment_number || '—'} />
        <StatCard label="Assigned Practicals" value={assignments.length} />
        <StatCard label="Submitted Attempts" value={submittedCount} />
        <StatCard label="Published Results" value={publishedCount} />
      </div>

      {data?.teachers?.length > 0 && (
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>My Subjects & Teachers</h2>
          <div className="vll-grid vll-grid-3">
            {data.teachers.map((t) => (
              <div key={t.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.75rem' }}>
                <div style={{ fontWeight: 700, color: 'var(--color-navy)' }}>{t.subjects?.code}</div>
                <div style={{ fontSize: '0.9rem' }}>{t.subjects?.name}</div>
                <div className="vll-hint">Teacher: {t.profiles?.full_name}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vll-card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Assigned Practicals</h2>
        {assignments.length === 0 ? (
          <EmptyState message="No practicals have been assigned to your batch yet." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead><tr><th>Practical</th><th>Subject</th><th>Due Date</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {assignments.map((a) => {
                    const latest = attempts.find((at) => at.practical_assignment_id === a.id);
                    const hasPerm = activePerms.some((p) => p.practical_assignment_id === a.id);
                    const pubEval = latest ? evaluations.find((ev) => ev.attempt_id === latest.id) : null;
                    return (
                      <tr key={a.id}>
                        <td>
                          <strong>#{a.practicals?.number}: {a.practical_versions?.title ?? a.practicals?.title}</strong>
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
                              <Badge variant={latest.status === 'submitted' ? 'warning' : 'info'}>
                                {latest.status === 'submitted' ? 'Submitted — Awaiting Evaluation' : latest.status}
                              </Badge>
                            ) : (
                              <Badge variant="neutral">{a.is_open ? 'Not Started' : 'Unavailable'}</Badge>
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
              {assignments.map((a) => {
                const latest = attempts.find((at) => at.practical_assignment_id === a.id);
                const hasPerm = activePerms.some((p) => p.practical_assignment_id === a.id);
                const pubEval = latest ? evaluations.find((ev) => ev.attempt_id === latest.id) : null;
                return (
                  <div key={a.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <strong>#{a.practicals?.number}: {a.practical_versions?.title ?? a.practicals?.title}</strong>
                      {pubEval ? (
                        <Badge variant="success">{pubEval.total_marks}/{pubEval.max_marks}</Badge>
                      ) : latest ? (
                        <Badge variant={latest.status === 'submitted' ? 'warning' : 'info'}>
                          {latest.status === 'submitted' ? 'Awaiting Evaluation' : latest.status}
                        </Badge>
                      ) : (
                        <Badge variant="neutral">{a.is_open ? 'Pending' : 'Unavailable'}</Badge>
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
    </div>
  );
}
