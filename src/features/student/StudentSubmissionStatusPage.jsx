import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { studentFetchPracticalWorkspace } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, LoadingState, PageHeader } from '../../components/UI.jsx';

export default function StudentSubmissionStatusPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    studentFetchPracticalWorkspace(assignmentId)
      .then((res) => {
        if (!res.activeAttempt || res.activeAttempt.status === 'in_progress') {
          navigate(`/student/practicals/${assignmentId}`, { replace: true });
          return;
        }
        setData(res);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [assignmentId, navigate]);

  if (loading) return <LoadingState message="Loading submission status…" />;
  if (!data) return <Alert variant="error">{error || 'Submission status not found.'}</Alert>;

  const { assignment, activeAttempt, evaluation, rubricScores = [], activities = [] } = data;
  const version = assignment.practical_versions;
  const isEvaluated = Boolean(evaluation) || activeAttempt.status === 'evaluated';
  const submissionRef = String(activeAttempt.id ?? '').slice(0, 8).toUpperCase();

  return (
    <div>
      <PageHeader
        title={`#${assignment.practicals?.number}: ${version?.title ?? assignment.practicals?.title}`}
        subtitle={`${assignment.subjects?.code} — ${assignment.subjects?.name} · Submission & Evaluation Status`}
        actions={<Link to="/student" className="vll-btn vll-btn-secondary vll-btn-sm">Return to Dashboard</Link>}
      />

      <Alert variant="error">{error}</Alert>

      <div
        className="vll-card"
        style={{
          borderColor: isEvaluated ? 'var(--color-success-border)' : 'var(--color-navy)',
          background: isEvaluated ? 'var(--color-success-bg)' : 'var(--color-bg-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '40px',
              height: '40px',
              borderRadius: '9999px',
              background: isEvaluated ? 'var(--color-success-border)' : 'var(--color-primary)',
              color: '#fff',
              fontWeight: 700,
              fontSize: '1.15rem',
              flexShrink: 0,
            }}
          >
            ✓
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--color-navy-dark)' }}>
              {isEvaluated ? 'Practical Evaluated' : 'Practical Submitted Successfully'}
            </h2>
            <div style={{ marginTop: '0.25rem' }}>
              <Badge variant={isEvaluated ? 'success' : 'warning'}>
                {isEvaluated ? 'Evaluated' : 'Submitted — Awaiting Teacher Evaluation'}
              </Badge>
            </div>
          </div>
        </div>

        {!isEvaluated ? (
          <p style={{ margin: '0 0 0.85rem', lineHeight: 1.55 }}>
            Your answers have been submitted successfully. Your teacher will review your submission and provide marks and feedback. You can check your evaluation here once it is completed.
          </p>
        ) : (
          <p style={{ margin: '0 0 0.85rem', lineHeight: 1.55 }}>
            Your submission has been evaluated by your teacher. Your finalized marks and feedback are shown below.
          </p>
        )}

        <div className="vll-grid vll-grid-2" style={{ gap: '0.55rem', fontSize: '0.92rem' }}>
          <div><strong>Practical Title:</strong> {version?.title ?? assignment.practicals?.title}</div>
          <div><strong>Submission Reference:</strong> {submissionRef || '—'}</div>
          <div><strong>Submitted On:</strong> {formatDateTime(activeAttempt.submitted_at)}</div>
          <div>
            <strong>Attempt Status:</strong>{' '}
            {isEvaluated ? 'Evaluated' : 'Submitted — Awaiting Teacher Evaluation'}
            {activeAttempt.is_late ? ' (Late)' : ''}
          </div>
          <div>
            <strong>Marks Status:</strong>{' '}
            {isEvaluated && evaluation
              ? `${evaluation.total_marks} / ${evaluation.max_marks}`
              : 'Pending Teacher Evaluation'}
          </div>
          <div>
            <strong>Teacher Evaluation Status:</strong>{' '}
            {isEvaluated ? 'Completed & Published' : 'Awaiting Teacher Evaluation'}
          </div>
          {isEvaluated && evaluation?.published_at && (
            <div><strong>Evaluated On:</strong> {formatDateTime(evaluation.published_at)}</div>
          )}
          {isEvaluated && evaluation?.profiles?.full_name && (
            <div><strong>Evaluated By:</strong> {evaluation.profiles.full_name}</div>
          )}
        </div>
      </div>

      {isEvaluated && evaluation && (() => {
        const autoMax = activities
          .filter((a) => a.grading_mode === 'auto')
          .reduce((acc, a) => acc + (Number(a.max_marks) || 0), 0);
        const manualMax = activities
          .filter((a) => a.grading_mode === 'manual')
          .reduce((acc, a) => acc + (Number(a.max_marks) || 0), 0);
        const manualAwarded = rubricScores.length > 0
          ? rubricScores.reduce((acc, r) => acc + (Number(r.marks_awarded) || 0), 0)
          : Math.max(0, Number(evaluation.total_marks) - Number(activeAttempt.auto_score ?? 0));
        const autoEarned = activeAttempt.auto_score != null
          ? Number(activeAttempt.auto_score)
          : Math.max(0, Number(evaluation.total_marks) - manualAwarded);

        return (
          <div className="vll-card">
            <h2 className="vll-section-title" style={{ marginTop: 0 }}>
              Marks &amp; Teacher Feedback
            </h2>
            {autoMax > 0 && manualMax > 0 && (
              <div className="vll-grid vll-grid-3" style={{ gap: '0.6rem', marginBottom: '0.85rem' }}>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
                  <div className="vll-hint">Auto Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>{autoEarned} / {autoMax}</strong>
                </div>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
                  <div className="vll-hint">Email Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>{manualAwarded} / {manualMax}</strong>
                </div>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-success-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-success-bg)' }}>
                  <div className="vll-hint">Final Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-success-text)' }}>{evaluation.total_marks} / {evaluation.max_marks}</strong>
                </div>
              </div>
            )}
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-success-text)', marginBottom: '0.6rem' }}>
              Score: {evaluation.total_marks} / {evaluation.max_marks}
            </div>
          {evaluation.feedback ? (
            <div style={{ background: 'var(--color-bg-subtle)', padding: '0.85rem', borderRadius: 'var(--radius-sm)', whiteSpace: 'pre-wrap' }}>
              <strong>Teacher Feedback:</strong>
              <div style={{ marginTop: '0.3rem' }}>{evaluation.feedback}</div>
            </div>
          ) : (
            <p className="vll-hint">No written feedback provided.</p>
          )}

          {rubricScores.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.96rem', color: 'var(--color-navy)' }}>
                Activity-Wise Rubric Breakdown
              </h3>
              <div className="vll-grid" style={{ gap: '0.45rem' }}>
                {rubricScores.map((r) => {
                  const act = activities.find((a) => a.id === r.activity_id);
                  return (
                    <div
                      key={r.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        padding: '0.5rem 0.75rem',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-sm)',
                      }}
                    >
                      <div>
                        <strong>{act ? `Activity #${act.sort_order}` : 'Activity'}</strong>
                        {r.remarks && <div className="vll-hint">{r.remarks}</div>}
                      </div>
                      <Badge variant="success">
                        {r.marks_awarded} / {act?.max_marks ?? '—'}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          </div>
        );
      })()}

      <div style={{ marginTop: '1rem' }}>
        <Link to="/student" className="vll-btn vll-btn-primary">
          Return to Student Dashboard
        </Link>
      </div>
    </div>
  );
}
