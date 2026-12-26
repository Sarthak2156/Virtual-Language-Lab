import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  studentFetchPracticalWorkspace,
  studentSaveResponse,
  studentStartAttempt,
  studentSubmitAttempt,
} from '../../lib/api.js';
import ActivityRenderer from '../practical-engine/ActivityRenderer.jsx';
import RichTextContent from '../../components/RichTextContent.jsx';
import { isResponseProvided } from '../practical-engine/activityRegistry.js';
import {
  formatAttemptStatusLabel,
  formatDateTime,
  formatPracticalDisplayTitle,
} from '../../lib/validation.js';
import { Alert, Badge, LoadingState, Modal } from '../../components/UI.jsx';

export default function StudentPracticalRunnerPage() {
  const { assignmentId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadingMediaMap, setUploadingMediaMap] = useState({});
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [draftToast, setDraftToast] = useState('');
  const [validationToast, setValidationToast] = useState('');
  const [highlightedActivityId, setHighlightedActivityId] = useState(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const hasActiveMediaUpload = Object.keys(uploadingMediaMap).length > 0;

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
      setHasUnsavedChanges(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDrafts({});
    setData(null);
    setHasUnsavedChanges(false);
    setDraftToast('');
    setValidationToast('');
    setHighlightedActivityId(null);
    setLoading(true);
    load();
  }, [assignmentId]);

  useEffect(() => {
    if (!draftToast) return undefined;
    const timer = setTimeout(() => setDraftToast(''), 3500);
    return () => clearTimeout(timer);
  }, [draftToast]);

  useEffect(() => {
    if (!validationToast) return undefined;
    const timer = setTimeout(() => setValidationToast(''), 5000);
    return () => clearTimeout(timer);
  }, [validationToast]);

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
    if (!data?.activeAttempt || busy) return;
    setError(''); setSuccess(''); setDraftToast(''); setBusy(true);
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
      setHasUnsavedChanges(false);
      setDraftToast('Draft saved successfully');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function executeSubmit() {
    if (!data?.activeAttempt || busy) return;
    setConfirmSubmitOpen(false);
    setError(''); setSuccess(''); setDraftToast(''); setBusy(true);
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
      setHasUnsavedChanges(false);
      navigate(`/student/practicals/${assignmentId}/status`, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit() {
    if (!data?.activeAttempt || hasActiveMediaUpload) return;
    setError('');
    setDraftToast('');
    const allActivities = data.activities ?? [];
    const requiredActivities = allActivities.filter((act) => act.is_required !== false);
    const missingRequired = requiredActivities.filter((act) => !isResponseProvided(act, drafts[act.id]));

    if (missingRequired.length > 0) {
      const anyProvided = allActivities.some((act) => isResponseProvided(act, drafts[act.id]));
      let msg;
      if (!anyProvided && requiredActivities.length > 1) {
        msg = 'Please answer the required questions before submitting.';
      } else if (missingRequired.length === 1) {
        msg = `Please complete Question ${missingRequired[0].sort_order} before submitting.`;
      } else {
        msg = `${missingRequired.length} required questions are still unanswered.`;
      }
      setValidationToast(msg);
      setHighlightedActivityId(missingRequired[0].id);
      const targetEl = typeof document !== 'undefined'
        ? document.querySelector(`[data-activity-id="${missingRequired[0].id}"]`)
        : null;
      targetEl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      return;
    }

    setValidationToast('');
    setHighlightedActivityId(null);
    setConfirmSubmitOpen(true);
  }

  if (loading) return <LoadingState message="Loading practical workspace…" />;
  if (!data) return <Alert variant="error">{error || 'Practical not found.'}</Alert>;

  const { assignment, activities, attempts, activeAttempt, evaluation, hasResubmissionPermission } = data;
  const version = assignment.practical_versions;
  const isSingleAttempt = Number(version?.config_json?.maxAttempts) === 1;
  const isAvailable = Boolean(assignment.is_open);
  const isDraftEditable = isAvailable && activeAttempt?.status === 'in_progress';

  if (activeAttempt && activeAttempt.status !== 'in_progress' && (isSingleAttempt || !hasResubmissionPermission)) {
    navigate(`/student/practicals/${assignmentId}/status`, { replace: true });
    return <LoadingState message="Loading submission status…" />;
  }

  const displayTitle = formatPracticalDisplayTitle(version?.title ?? assignment.practicals?.title);
  const metadataParts = [];
  if (assignment.due_at) metadataParts.push(`Due ${formatDateTime(assignment.due_at)}`);
  if (activeAttempt) {
    metadataParts.push(`Attempt #${activeAttempt.attempt_number}`);
    const statusText = formatAttemptStatusLabel(activeAttempt.status);
    if (statusText) metadataParts.push(statusText);
    if (activeAttempt.is_late) metadataParts.push('Late');
  }

  function handleBackClick() {
    if (hasUnsavedChanges && isDraftEditable) {
      setConfirmLeaveOpen(true);
      return;
    }
    navigate('/student/tasks');
  }

  return (
    <div className="vll-attempt-page">
      <div className="vll-attempt-header">
        <button type="button" className="vll-attempt-back-link" onClick={handleBackClick}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5" />
            <path d="M12 19l-7-7 7-7" />
          </svg>
          <span>Back</span>
        </button>
        <h1 className="vll-attempt-title">
          #{assignment.practicals?.number}: {displayTitle}
        </h1>
        <p className="vll-attempt-sub">
          {assignment.subjects?.code} — {assignment.subjects?.name} · {version?.max_marks} marks
          {version?.practical_type ? ` · ${formatAttemptStatusLabel(version.practical_type)}` : ''}
        </p>
        {metadataParts.length > 0 && (
          <p className="vll-attempt-meta">{metadataParts.join(' · ')}</p>
        )}
      </div>

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>
      {!isAvailable && (
        <Alert variant="warning">
          This practical is currently disabled by the administrator. New attempts and submissions are paused, while your existing submissions and published results remain preserved.
        </Alert>
      )}

      {(version?.description || version?.instructions || !activeAttempt || (activeAttempt && !isDraftEditable && isAvailable && hasResubmissionPermission && !isSingleAttempt)) && (
        <div className="vll-card vll-student-card">
          {version?.description && (
            <div style={{ margin: '0.2rem 0' }}>
              <RichTextContent content={version.description} />
            </div>
          )}
          {version?.instructions && (
            <div style={{ background: 'var(--color-bg-subtle)', padding: '0.75rem', borderRadius: 'var(--radius-sm)', marginTop: '0.5rem' }}>
              <strong>Instructions:</strong>
              <div style={{ marginTop: '0.25rem' }}>
                <RichTextContent content={version.instructions} />
              </div>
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
        <div style={{ marginTop: '0.75rem' }}>
          {activities.length > 0 && (() => {
            const answeredCount = activities.filter((act) => isResponseProvided(act, drafts[act.id])).length;
            const pct = Math.round((answeredCount / activities.length) * 100);
            return (
              <div className="vll-attempt-progress-sticky" role="region" aria-label="Question progress">
                <div className="vll-attempt-progress-row">
                  <span>
                    <strong>Progress</strong> · {answeredCount} of {activities.length} questions answered
                  </span>
                  <strong>{pct}%</strong>
                </div>
                <div className="vll-progress-track" style={{ marginTop: '0.35rem', height: '7px' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="vll-progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })()}
          {activities.map((act) => (
            <ActivityRenderer
              key={act.id}
              activity={act}
              attemptId={activeAttempt.id}
              value={drafts[act.id]}
              disabled={!isDraftEditable || busy}
              hasError={highlightedActivityId === act.id}
              onChange={(val) => {
                setHasUnsavedChanges(true);
                if (highlightedActivityId === act.id && isResponseProvided(act, val)) {
                  setHighlightedActivityId(null);
                  setValidationToast('');
                }
                setDrafts((prev) => ({ ...prev, [act.id]: val }));
              }}
              onMediaUploadingChange={(activityId, isUp) =>
                setUploadingMediaMap((prev) => {
                  if (Boolean(prev[activityId]) === isUp) return prev;
                  const next = { ...prev };
                  if (isUp) next[activityId] = true;
                  else delete next[activityId];
                  return next;
                })
              }
            />
          ))}

          {isDraftEditable && (
            <>
              {isSingleAttempt && (
                <Alert variant="warning">
                  This practical allows only one final submission. Once submitted, your answers cannot be changed. Please review your responses carefully before submitting.
                </Alert>
              )}
              <div className="vll-attempt-bottom-stack">
                {validationToast && (
                  <div className="vll-attempt-validation-toast" role="alert" aria-live="assertive">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                    <span>{validationToast}</span>
                  </div>
                )}
                {draftToast && (
                  <div className="vll-attempt-toast" role="status" aria-live="polite">
                    {draftToast}
                  </div>
                )}
                <div className="vll-attempt-bottom-bar">
                  {hasActiveMediaUpload && (
                    <div className="vll-hint" role="status" style={{ width: '100%', margin: 0 }}>
                      Media upload in progress… Please wait before submitting.
                    </div>
                  )}
                  <div className="vll-attempt-bottom-actions">
                    <button type="button" className="vll-btn vll-btn-secondary" disabled={busy || hasActiveMediaUpload} onClick={handleSaveDrafts}>
                      {busy ? 'Saving…' : 'Save Draft'}
                    </button>
                    <button type="button" className="vll-btn vll-btn-primary" disabled={busy || hasActiveMediaUpload} onClick={handleSubmit}>
                      {busy ? 'Submitting…' : 'Submit Practical'}
                    </button>
                  </div>
                </div>
              </div>
            </>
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

      <Modal open={confirmLeaveOpen} title="Unsaved Changes" onClose={() => setConfirmLeaveOpen(false)}>
        <div style={{ display: 'grid', gap: '0.85rem' }}>
          <Alert variant="warning">
            You have unsaved changes. Leave this page without saving your draft?
          </Alert>
          <div className="vll-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="vll-btn vll-btn-secondary" onClick={() => setConfirmLeaveOpen(false)}>
              Stay Here
            </button>
            <button type="button" className="vll-btn vll-btn-primary" onClick={() => navigate('/student/tasks')}>
              Leave Without Saving
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
