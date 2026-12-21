import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  studentFetchPracticalWorkspace,
  studentSaveResponse,
  studentStartAttempt,
  studentSubmitAttempt,
} from '../../lib/api.js';
import ActivityRenderer from '../practical-engine/ActivityRenderer.jsx';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

export default function StudentPracticalRunnerPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  async function load() {
    try {
      setError('');
      const res = await studentFetchPracticalWorkspace(assignmentId);
      setData(res);
      const map = {};
      for (const r of res.responses ?? []) {
        map[r.activity_id] = r.response_json;
      }
      setDrafts(map);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDrafts({});
    setData(null);
    setLoading(true);
    load();
  }, [assignmentId]);

  async function handleStartOrResubmit() {
    setError(''); setSuccess(''); setBusy(true);
    try {
      await studentStartAttempt(assignmentId);
      setSuccess('Attempt started. Save your draft progress anytime before submitting.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDrafts() {
    if (!data?.activeAttempt) return;
    setError(''); setSuccess(''); setBusy(true);
    try {
      for (const act of data.activities) {
        if (drafts[act.id] !== undefined) {
          await studentSaveResponse({
            attemptId: data.activeAttempt.id,
            activityId: act.id,
            responseJson: drafts[act.id],
          });
        }
      }
      setSuccess('Draft responses saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function executeSubmit() {
    if (!data?.activeAttempt) return;
    setConfirmSubmitOpen(false);
    setError(''); setSuccess(''); setBusy(true);
    try {
      for (const act of data.activities) {
        if (drafts[act.id] !== undefined) {
          await studentSaveResponse({
            attemptId: data.activeAttempt.id,
            activityId: act.id,
            responseJson: drafts[act.id],
          });
        }
      }
      await studentSubmitAttempt(data.activeAttempt.id);
      navigate(`/student/practicals/${assignmentId}/status`, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit() {
    if (!data?.activeAttempt) return;
    setConfirmSubmitOpen(true);
  }

  if (loading) return <LoadingState message="Loading practical workspace…" />;
  if (!data) return <Alert variant="error">{error || 'Practical not found.'}</Alert>;

  const { assignment, activities, attempts, activeAttempt, evaluation, hasResubmissionPermission, scenario } = data;
  const version = assignment.practical_versions;
  const isSingleAttempt = Number(version?.config_json?.maxAttempts) === 1;
  const isAvailable = Boolean(assignment.is_open);
  const isDraftEditable = isAvailable && activeAttempt?.status === 'in_progress';

  if (activeAttempt && activeAttempt.status !== 'in_progress' && (isSingleAttempt || !hasResubmissionPermission)) {
    navigate(`/student/practicals/${assignmentId}/status`, { replace: true });
    return <LoadingState message="Loading submission status…" />;
  }

  return (
    <div>
      <PageHeader
        title={`#${assignment.practicals?.number}: ${version?.title ?? assignment.practicals?.title}`}
        subtitle={`${assignment.subjects?.code} — ${assignment.subjects?.name} · v${version?.version_number} · ${version?.max_marks} marks`}
        actions={<Link to="/student" className="vll-btn vll-btn-secondary vll-btn-sm">Back to Dashboard</Link>}
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>
      {!isAvailable && (
        <Alert variant="warning">
          This practical is currently disabled by the administrator. New attempts and submissions are paused, while your existing submissions and published results remain preserved.
        </Alert>
      )}

      <div className="vll-card">
        <div className="vll-actions" style={{ marginBottom: '0.6rem', alignItems: 'center' }}>
          <Badge variant="info">{version?.practical_type}</Badge>
          {assignment.due_at && <Badge variant="warning">Due: {formatDateTime(assignment.due_at)}</Badge>}
          {activeAttempt && (
            <Badge variant={activeAttempt.status === 'evaluated' ? 'success' : activeAttempt.status === 'submitted' ? 'warning' : 'info'}>
              Attempt #{activeAttempt.attempt_number}: {activeAttempt.status}
            </Badge>
          )}
          {activeAttempt?.is_late && <Badge variant="danger">Late</Badge>}
        </div>
        {version?.description && <p style={{ margin: '0.35rem 0' }}>{version.description}</p>}
        {version?.instructions && (
          <div style={{ background: 'var(--color-bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)', marginTop: '0.5rem', whiteSpace: 'pre-wrap' }}>
            <strong>Instructions:</strong> {version.instructions}
          </div>
        )}

        {!activeAttempt && isAvailable && (
          <div style={{ marginTop: '1rem' }}>
            <button type="button" className="vll-btn vll-btn-primary" disabled={busy} onClick={handleStartOrResubmit}>
              {busy ? 'Starting…' : 'Start Practical'}
            </button>
          </div>
        )}

        {activeAttempt && !isDraftEditable && isAvailable && hasResubmissionPermission && !isSingleAttempt && (
          <div style={{ marginTop: '1rem' }}>
            <Alert variant="warning">Your teacher has granted one resubmission opportunity.</Alert>
            <button type="button" className="vll-btn vll-btn-primary" disabled={busy} onClick={handleStartOrResubmit}>
              Start Resubmission Attempt
            </button>
          </div>
        )}
      </div>

      {scenario && (
        <div className="vll-card" style={{ borderColor: 'var(--color-navy)', background: 'var(--color-bg-subtle)' }}>
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
            Your Assigned Scenario
          </h2>
          <div className="vll-grid vll-grid-2" style={{ gap: '0.55rem', fontSize: '0.92rem' }}>
            <div><strong>Company:</strong> {scenario.company}</div>
            <div><strong>HR Manager:</strong> {scenario.hrManager}</div>
            {scenario.hrEmail && <div><strong>HR Email:</strong> {scenario.hrEmail}</div>}
            <div><strong>Internship Role:</strong> {scenario.role}</div>
            <div><strong>Duration:</strong> {scenario.duration}</div>
            <div><strong>Technical Skill to Highlight:</strong> {scenario.skill}</div>
            <div><strong>Academic Project / Achievement:</strong> {scenario.project}</div>
          </div>
          <div style={{ marginTop: '0.6rem', fontSize: '0.92rem' }}>
            <strong>Special Requirement / Challenge:</strong> {scenario.challenge}
          </div>
        </div>
      )}

      {evaluation && (
        <div className="vll-card" style={{ borderColor: 'var(--color-success-border)', background: 'var(--color-success-bg)' }}>
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-success-text)' }}>
            Published Result: {evaluation.total_marks} / {evaluation.max_marks}
          </h2>
          {evaluation.feedback && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{evaluation.feedback}</p>}
        </div>
      )}

      {activeAttempt && (
        <div style={{ marginTop: '1rem' }}>
          {activities.length > 0 && (() => {
            const answeredCount = activities.filter((act) => {
              const val = drafts[act.id];
              if (!val) return false;
              if (act.activity_type === 'single_choice') return Boolean(val.selectedOptionId);
              if (act.activity_type === 'multiple_choice') return Array.isArray(val.selectedOptionIds) && val.selectedOptionIds.length > 0;
              if (act.activity_type === 'email_draft') return Boolean(val.subject?.trim() || val.body?.trim());
              return Boolean(val.text?.trim());
            }).length;
            const pct = Math.round((answeredCount / activities.length) * 100);
            return (
              <div className="vll-card" style={{ padding: '0.85rem 1.1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem', marginBottom: '0.4rem' }}>
                  <strong>Progress</strong>
                  <span>{answeredCount} of {activities.length} activities answered ({pct}%)</span>
                </div>
                <div style={{ height: '8px', background: 'var(--color-bg-subtle)', borderRadius: '9999px', overflow: 'hidden', border: '1px solid var(--color-border)' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: 'var(--color-primary)', transition: 'width 0.2s ease' }} />
                </div>
              </div>
            );
          })()}
          {activities.map((act) => (
            <ActivityRenderer
              key={act.id}
              activity={act}
              value={drafts[act.id]}
              scenario={scenario}
              disabled={!isDraftEditable || busy}
              onChange={(val) => setDrafts((prev) => ({ ...prev, [act.id]: val }))}
            />
          ))}

          {isDraftEditable && (
            <div className="vll-card">
              {isSingleAttempt && (
                <Alert variant="warning">
                  This practical allows only one final submission. Once submitted, your answers cannot be changed. Please review your responses carefully before submitting.
                </Alert>
              )}
              <div className="vll-actions">
                <button type="button" className="vll-btn vll-btn-secondary" disabled={busy} onClick={handleSaveDrafts}>
                  {busy ? 'Saving…' : 'Save Draft'}
                </button>
                <button type="button" className="vll-btn vll-btn-primary" disabled={busy} onClick={handleSubmit}>
                  {busy ? 'Submitting…' : 'Submit Practical'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {attempts.length > 1 && (
        <div className="vll-card" style={{ marginTop: '1rem' }}>
          <h2 style={{ marginTop: 0, fontSize: '1rem', color: 'var(--color-navy)' }}>Attempt History</h2>
          <div className="vll-desktop-table vll-table-wrap">
            <table className="vll-table">
              <thead><tr><th>Attempt</th><th>Status</th><th>Auto Score</th><th>Submitted</th></tr></thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <td>#{a.attempt_number}</td>
                    <td><Badge variant="neutral">{a.status}</Badge> {a.is_late && <Badge variant="danger">Late</Badge>}</td>
                    <td>{a.auto_score ?? '—'}</td>
                    <td className="vll-hint">{formatDateTime(a.submitted_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="vll-mobile-cards">
            {attempts.map((a) => (
              <div key={a.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.8rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong>Attempt #{a.attempt_number}</strong>
                  <div className="vll-actions" style={{ gap: '0.25rem' }}>
                    <Badge variant="neutral">{a.status}</Badge>
                    {a.is_late && <Badge variant="danger">Late</Badge>}
                  </div>
                </div>
                <div className="vll-hint" style={{ marginTop: '0.25rem' }}>
                  Auto Score: {a.auto_score ?? '—'} · Submitted: {formatDateTime(a.submitted_at)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={confirmSubmitOpen} title="Confirm Final Submission" onClose={() => !busy && setConfirmSubmitOpen(false)}>
        <div style={{ display: 'grid', gap: '0.85rem' }}>
          <Alert variant="warning">
            {isSingleAttempt
              ? 'This practical allows only one final submission. Once submitted, your answers cannot be changed. Please review your responses carefully before submitting.'
              : 'Submit your practical now? You will not be able to edit this attempt after submitting.'}
          </Alert>
          <div className="vll-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="vll-btn vll-btn-secondary" disabled={busy} onClick={() => setConfirmSubmitOpen(false)}>
              Review Answers
            </button>
            <button type="button" className="vll-btn vll-btn-primary" disabled={busy} onClick={executeSubmit}>
              {busy ? 'Submitting…' : 'Confirm & Submit'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
