import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { studentFetchPracticalWorkspace } from '../../lib/api.js';
import { formatPercentage } from '../../lib/reporting.js';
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

  if (loading) return <LoadingState message="Loading practical result…" />;
  if (!data) return <Alert variant="error">{error || 'Practical result not found.'}</Alert>;

  const { assignment, activeAttempt, evaluation, rubricScores = [], activities = [] } = data;
  const version = assignment.practical_versions;
  const isEvaluated = Boolean(evaluation) || activeAttempt.status === 'evaluated';

  return (
    <div className="vll-student-home">
      <PageHeader
        title={isEvaluated ? '🎉 Practical Result' : 'Practical Submitted'}
        subtitle={`${assignment.subjects?.code ? `${assignment.subjects.code} — ` : ''}${assignment.subjects?.name ?? ''}`}
        actions={<Link to="/student/results" className="vll-btn vll-btn-secondary vll-btn-sm">Back to Results</Link>}
      />

      <Alert variant="error">{error}</Alert>

      <div
        className="vll-card vll-student-card"
        style={{
          borderColor: isEvaluated ? 'var(--color-success-border)' : '#93c5fd',
          background: isEvaluated ? 'var(--color-success-bg)' : '#f8fbff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--color-navy-dark)' }}>
              #{assignment.practicals?.number}: {version?.title ?? assignment.practicals?.title}
            </h2>
            <p style={{ margin: '0.35rem 0 0', color: 'var(--color-text-secondary)', fontSize: '0.94rem' }}>
              {isEvaluated
                ? 'Great work! Your teacher has evaluated your submission.'
                : 'Your answers have been submitted. Your teacher will review and publish your result soon.'}
            </p>
          </div>
          <Badge variant={isEvaluated ? 'success' : 'info'}>
            {isEvaluated ? 'Evaluated' : 'Awaiting Evaluation'}
          </Badge>
        </div>
      </div>

      {isEvaluated && evaluation && (() => {
        const autoMax = activities
          .filter((a) => a.grading_mode === 'auto')
          .reduce((acc, a) => acc + (Number(a.max_marks) || 0), 0);
        const manualMax = activities
          .filter((a) => a.grading_mode === 'manual')
          .reduce((acc, a) => acc + (Number(a.max_marks) || 0), 0);
        const manualAwarded = rubricScores.reduce((acc, r) => acc + (Number(r.marks_awarded) || 0), 0);
        const autoEarned = Number(activeAttempt.auto_score ?? 0);
        const pct = Number(evaluation.max_marks) > 0
          ? (Number(evaluation.total_marks) / Number(evaluation.max_marks)) * 100
          : null;

        return (
          <div className="vll-card vll-student-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
              <div>
                <div className="vll-hint">Marks Obtained</div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--color-success-text)' }}>
                  Score: {evaluation.total_marks} / {evaluation.max_marks}
                </div>
              </div>
              {pct !== null && (
                <Badge variant="success">{formatPercentage(pct)}</Badge>
              )}
            </div>

            {autoMax > 0 && manualMax > 0 && (
              <div className="vll-grid vll-grid-3" style={{ gap: '0.6rem', marginBottom: '0.9rem' }}>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
                  <div className="vll-hint">Auto Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>{autoEarned} / {autoMax}</strong>
                </div>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
                  <div className="vll-hint">Manual Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>{manualAwarded} / {manualMax}</strong>
                </div>
                <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-success-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-success-bg)' }}>
                  <div className="vll-hint">Final Marks</div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--color-success-text)' }}>{evaluation.total_marks} / {evaluation.max_marks}</strong>
                </div>
              </div>
            )}

            {evaluation.feedback ? (
              <div style={{ background: 'var(--color-bg-subtle)', padding: '0.9rem', borderRadius: 'var(--radius-sm)', whiteSpace: 'pre-wrap' }}>
                <strong>Teacher Feedback:</strong>
                <div style={{ marginTop: '0.35rem' }}>{evaluation.feedback}</div>
              </div>
            ) : (
              <p className="vll-hint" style={{ margin: 0 }}>No written feedback provided.</p>
            )}
          </div>
        );
      })()}

      {data.rubricScores?.length > 0 && (
        <div className="vll-card vll-student-card">
          <h2 className="vll-section-title" style={{ marginTop: 0 }}>Question Remarks</h2>
          <div className="vll-grid" style={{ gap: '0.55rem' }}>
            {data.rubricScores.map((rs, idx) => {
              const act = activities.find((a) => a.id === rs.activity_id);
              return (
                <div key={rs.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.65rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Question #{act?.sort_order ?? idx + 1}</strong>
                    <Badge variant="info">{rs.marks_awarded} / {act?.max_marks ?? '—'}</Badge>
                  </div>
                  {rs.remarks && <div className="vll-hint" style={{ marginTop: '0.25rem' }}>{rs.remarks}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
