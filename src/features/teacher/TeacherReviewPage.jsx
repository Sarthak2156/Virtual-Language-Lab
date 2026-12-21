import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  teacherFetchAttemptReview,
  teacherGrantResubmission,
  teacherSaveEvaluation,
} from '../../lib/api.js';
import ActivityReviewRenderer from '../practical-engine/ActivityReviewRenderer.jsx';
import { computeEvaluationBreakdown } from './teacherMetrics.js';
import { formatDateTime, validateMarksRange } from '../../lib/validation.js';
import { Alert, Badge, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

export default function TeacherReviewPage() {
  const { attemptId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [totalMarks, setTotalMarks] = useState('');
  const [feedback, setFeedback] = useState('');
  const [rubric, setRubric] = useState({});
  const [criterionScores, setCriterionScores] = useState({});
  const [saving, setSaving] = useState(false);

  const [resubOpen, setResubOpen] = useState(false);
  const [resubReason, setResubReason] = useState('');

  async function load() {
    try {
      setError('');
      const res = await teacherFetchAttemptReview(attemptId);
      setData(res);
      setFeedback(res.evaluation?.feedback ?? '');
      const map = {};
      for (const r of res.rubricScores ?? []) {
        map[r.activity_id] = { marks_awarded: r.marks_awarded, remarks: r.remarks };
      }
      const manualActs = (res.activities ?? []).filter((a) => a.grading_mode === 'manual');
      if (res.evaluation && manualActs.length === 1 && map[manualActs[0].id]?.marks_awarded === undefined) {
        const autoBreakdown = computeEvaluationBreakdown({
          activities: res.activities ?? [],
          responses: res.responses ?? [],
          rubric: {},
          attemptAutoScore: res.attempt?.auto_score,
        });
        const inferredManual = Math.max(
          0,
          Math.min(Number(manualActs[0].max_marks) || 0, Number(res.evaluation.total_marks) - autoBreakdown.autoEarned),
        );
        map[manualActs[0].id] = { ...(map[manualActs[0].id] ?? {}), marks_awarded: inferredManual };
      }
      setRubric(map);
      setCriterionScores({});
      const initialBreakdown = computeEvaluationBreakdown({
        activities: res.activities ?? [],
        responses: res.responses ?? [],
        rubric: map,
        attemptAutoScore: res.attempt?.auto_score,
      });
      setTotalMarks(initialBreakdown.finalTotal);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [attemptId]);

  async function handleSave(publish) {
    setError('');
    setSuccess('');
    const maxMarks = data.attempt.practical_versions?.max_marks ?? 0;
    const activitiesList = data.activities ?? [];
    const manualActs = activitiesList.filter((a) => a.grading_mode === 'manual');

    for (const act of manualActs) {
      const raw = rubric[act.id]?.marks_awarded;
      const val = raw === '' || raw === null || raw === undefined ? 0 : Number(raw);
      if (!Number.isFinite(val) || val < 0 || val > Number(act.max_marks)) {
        setError(`Activity #${act.sort_order} marks must be between 0 and ${act.max_marks}.`);
        return;
      }
    }

    const breakdown = computeEvaluationBreakdown({
      activities: activitiesList,
      responses: data.responses ?? [],
      rubric,
      attemptAutoScore: data.attempt.auto_score,
    });
    const computedTotal = manualActs.length > 0 ? breakdown.finalTotal : Number(totalMarks);

    const marksErr = validateMarksRange(computedTotal, maxMarks);
    if (marksErr) {
      setError(marksErr);
      return;
    }

    const rubricArray = manualActs.map((act) => ({
      activity_id: act.id,
      marks_awarded: Number(rubric[act.id]?.marks_awarded || 0),
      remarks: rubric[act.id]?.remarks ?? '',
    }));

    setSaving(true);
    try {
      await teacherSaveEvaluation({
        attemptId,
        totalMarks: computedTotal,
        feedback,
        publish,
        rubric: rubricArray,
      });
      setSuccess(publish ? 'Evaluation published to student.' : 'Evaluation draft saved.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleGrantResub(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await teacherGrantResubmission({
        assignmentId: data.attempt.practical_assignment_id,
        studentId: data.attempt.student_id,
        reason: resubReason,
      });
      setResubOpen(false);
      setResubReason('');
      setSuccess('One-time resubmission permission granted. Previous attempts remain preserved.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <LoadingState message="Loading student submission…" />;
  if (!data) return <Alert variant="error">{error || 'Submission not found.'}</Alert>;

  const { attempt, activities, responses, evaluation, permissions, attemptHistory = [], scenario = null, rubricCriteria = [], answerKeysByActivity = {} } = data;
  const maxMarks = attempt.practical_versions?.max_marks ?? 0;
  const isSingleAttempt = Number(attempt.practical_versions?.config_json?.maxAttempts) === 1;
  const hasActivePerm = permissions.some((p) => !p.consumed_at && !p.is_revoked);
  const canGrantResubmission = attempt.status !== 'in_progress' && !hasActivePerm && !isSingleAttempt;
  const manualActivities = activities.filter((a) => a.grading_mode === 'manual');
  const scoreBreakdown = computeEvaluationBreakdown({
    activities,
    responses,
    rubric,
    attemptAutoScore: attempt.auto_score,
  });

  function handleCriterionChange(activityId, criterionId, value) {
    const num = Number(value);
    const nextCriteria = { ...criterionScores, [criterionId]: num };
    setCriterionScores(nextCriteria);
    const sum = rubricCriteria.reduce((acc, c) => acc + (Number(nextCriteria[c.id]) || 0), 0);
    setRubric((prev) => ({
      ...prev,
      [activityId]: { ...prev[activityId], marks_awarded: sum },
    }));
  }

  return (
    <div>
      <PageHeader
        title={`Review: #${attempt.practical_assignments?.practicals?.number} ${attempt.practical_assignments?.practicals?.title}`}
        subtitle={`${attempt.profiles?.full_name} (${attempt.profiles?.enrollment_number}) · ${attempt.practical_assignments?.batches?.name} · Attempt #${attempt.attempt_number}`}
        actions={
          <>
            <Link
              to={`/teacher/assignments/${attempt.practical_assignment_id}`}
              className="vll-btn vll-btn-secondary vll-btn-sm"
            >
              Back to Assignment
            </Link>
            {canGrantResubmission && (
              <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" onClick={() => setResubOpen(true)}>
                Enable Resubmission
              </button>
            )}
          </>
        }
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        <Badge variant="info">Version v{attempt.practical_versions?.version_number}</Badge>
        <Badge variant="info">Attempt #{attempt.attempt_number}</Badge>
        <Badge variant={attempt.status === 'evaluated' ? 'success' : attempt.status === 'submitted' ? 'warning' : 'neutral'}>
          {attempt.status}
        </Badge>
        {attempt.is_late && <Badge variant="danger">Late Submission</Badge>}
        {hasActivePerm && <Badge variant="warning">Resubmission Enabled</Badge>}
        {attempt.auto_score != null && <Badge variant="success">Auto Score: {attempt.auto_score}</Badge>}
        <span className="vll-hint">Submitted: {formatDateTime(attempt.submitted_at)}</span>
      </div>

      {scenario && (
        <div className="vll-card" style={{ borderColor: 'var(--color-navy)', background: 'var(--color-bg-subtle)' }}>
          <h2 className="vll-section-title" style={{ marginTop: 0 }}>Student&apos;s Assigned Scenario</h2>
          <div className="vll-grid vll-grid-2" style={{ gap: '0.5rem', fontSize: '0.9rem' }}>
            <div><strong>Company:</strong> {scenario.company}</div>
            <div><strong>HR Manager:</strong> {scenario.hrManager}</div>
            {scenario.hrEmail && <div><strong>HR Email:</strong> {scenario.hrEmail}</div>}
            <div><strong>Role:</strong> {scenario.role}</div>
            <div><strong>Duration:</strong> {scenario.duration}</div>
            <div><strong>Skill:</strong> {scenario.skill}</div>
            <div><strong>Project:</strong> {scenario.project}</div>
          </div>
          <div style={{ marginTop: '0.5rem', fontSize: '0.9rem' }}>
            <strong>Special Requirement / Challenge:</strong> {scenario.challenge}
          </div>
        </div>
      )}

      {rubricCriteria.length > 0 && (
        <div className="vll-card">
          <h2 className="vll-section-title" style={{ marginTop: 0 }}>
            Email Writing Rubric ({rubricCriteria.reduce((acc, c) => acc + (Number(c.maxMarks) || 0), 0)} Marks Total)
          </h2>
          <p className="vll-hint" style={{ marginTop: 0 }}>
            Score each criterion (0–2 marks) below or enter the total Email Writing Marks directly. Objective Auto Marks: <strong>{scoreBreakdown.autoEarned} / {scoreBreakdown.autoMax}</strong>.
          </p>
          <div className="vll-grid vll-grid-2" style={{ gap: '0.5rem', fontSize: '0.88rem' }}>
            {rubricCriteria.map((c) => {
              const targetManualId = manualActivities[0]?.id;
              return (
                <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.45rem 0.65rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)' }}>
                  <span>{c.label} <span className="vll-hint">(max {c.maxMarks})</span></span>
                  {targetManualId ? (
                    <select
                      aria-label={c.label}
                      className="vll-select"
                      style={{ width: 'auto', minWidth: '72px', padding: '0.3rem 0.45rem' }}
                      value={criterionScores[c.id] ?? ''}
                      onChange={(e) => handleCriterionChange(targetManualId, c.id, e.target.value)}
                    >
                      <option value="">—</option>
                      {Array.from({ length: (Number(c.maxMarks) || 2) + 1 }, (_, n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  ) : (
                    <strong>{c.maxMarks} marks</strong>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {attemptHistory.length > 1 && (
        <div className="vll-card">
          <h2 className="vll-section-title">Attempt History (Preserved)</h2>
          <div className="vll-actions" style={{ gap: '0.45rem' }}>
            {attemptHistory.map((h) => {
              const ev = Array.isArray(h.evaluations) ? h.evaluations[0] : h.evaluations;
              return (
                <Link
                  key={h.id}
                  to={`/teacher/attempts/${h.id}`}
                  className={`vll-btn vll-btn-sm ${h.id === attempt.id ? 'vll-btn-primary' : 'vll-btn-secondary'}`}
                >
                  Attempt #{h.attempt_number} ({h.status}{ev ? ` · ${ev.total_marks}/${ev.max_marks}` : ''})
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="vll-card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>Submitted Responses</h2>
        {activities.map((act) => {
          const resp = responses.find((r) => r.activity_id === act.id);
          const key = answerKeysByActivity?.[act.id];
          let expectedText = null;
          if (act.grading_mode === 'auto' && key) {
            if (act.activity_type === 'single_choice') {
              const targetId = String(key.correctOptionId ?? key.correct_option_id ?? '').trim().toLowerCase();
              const opt = (act.config_json?.options ?? []).find((o) => String(o.id ?? '').trim().toLowerCase() === targetId);
              expectedText = opt ? opt.text : targetId;
            } else if (key.mode === 'scenario_details') {
              expectedText = 'At least 2 matching details from the student’s assigned scenario (2 marks; 1 detail = 1 mark).';
            }
          }
          return (
            <div key={act.id}>
              <ActivityReviewRenderer activity={act} responseRow={resp} />
              {expectedText && (
                <div className="vll-hint" style={{ marginTop: '0.3rem', marginBottom: '0.4rem' }}>
                  <strong>Expected Answer:</strong> {expectedText}
                </div>
              )}
              {act.grading_mode === 'manual' && (
                <div className="vll-form-grid" style={{ paddingBottom: '0.75rem', borderBottom: '1px dashed var(--color-border)' }}>
                  <div className="vll-field">
                    <label htmlFor={`rub-m-${act.id}`}>
                      {act.activity_type === 'email_draft' ? 'Email Writing Marks' : 'Manual Evaluation Marks'} (max {act.max_marks})
                    </label>
                    <input
                      id={`rub-m-${act.id}`}
                      type="number"
                      min="0"
                      max={act.max_marks}
                      step="0.5"
                      className="vll-input"
                      value={rubric[act.id]?.marks_awarded ?? ''}
                      onChange={(e) =>
                        setRubric((prev) => ({
                          ...prev,
                          [act.id]: { ...prev[act.id], marks_awarded: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div className="vll-field">
                    <label htmlFor={`rub-r-${act.id}`}>Activity Remark (Optional)</label>
                    <input
                      id={`rub-r-${act.id}`}
                      className="vll-input"
                      value={rubric[act.id]?.remarks ?? ''}
                      onChange={(e) =>
                        setRubric((prev) => ({
                          ...prev,
                          [act.id]: { ...prev[act.id], remarks: e.target.value },
                        }))
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {attempt.status !== 'in_progress' && (
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
            Final Evaluation {evaluation?.is_published ? <Badge variant="success">Published</Badge> : evaluation ? <Badge variant="warning">Draft</Badge> : null}
          </h2>
          <div className="vll-grid vll-grid-3" style={{ gap: '0.6rem', marginBottom: '0.85rem' }}>
            <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
              <div className="vll-hint">Auto-graded marks</div>
              <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>
                {scoreBreakdown.autoEarned} / {scoreBreakdown.autoMax}
              </strong>
            </div>
            <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', background: 'var(--color-bg-subtle)' }}>
              <div className="vll-hint">Email writing marks</div>
              <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy)' }}>
                {scoreBreakdown.manualAwarded} / {scoreBreakdown.manualMax}
              </strong>
            </div>
            <div style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--color-navy)', borderRadius: 'var(--radius-sm)', background: 'var(--color-primary-soft)' }}>
              <div className="vll-hint">Final total</div>
              <strong style={{ fontSize: '1.05rem', color: 'var(--color-navy-dark)' }}>
                {manualActivities.length > 0 ? scoreBreakdown.finalTotal : totalMarks} / {maxMarks}
              </strong>
            </div>
          </div>
          {manualActivities.length === 0 && (
            <div className="vll-form-grid" style={{ marginBottom: '0.85rem' }}>
              <div className="vll-field">
                <label htmlFor="ev-marks">Total Marks (out of {maxMarks})</label>
                <input id="ev-marks" type="number" min="0" max={maxMarks} step="0.5" className="vll-input" value={totalMarks} onChange={(e) => setTotalMarks(e.target.value)} />
              </div>
            </div>
          )}
          <div className="vll-field" style={{ marginBottom: '1rem' }}>
            <label htmlFor="ev-feedback">Teacher Feedback</label>
            <textarea id="ev-feedback" className="vll-textarea" value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Provide constructive feedback for the student…" />
          </div>
          <div className="vll-sticky-actions">
            <button type="button" className="vll-btn vll-btn-secondary" disabled={saving} onClick={() => handleSave(false)}>
              Save Draft
            </button>
            <button type="button" className="vll-btn vll-btn-primary" disabled={saving} onClick={() => handleSave(true)}>
              Publish Marks & Feedback
            </button>
          </div>
        </div>
      )}

      <Modal open={resubOpen} title="Grant Controlled Resubmission" onClose={() => setResubOpen(false)}>
        <form onSubmit={handleGrantResub} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="resub-reason">Reason / Instructions</label>
            <textarea id="resub-reason" className="vll-textarea" value={resubReason} onChange={(e) => setResubReason(e.target.value)} placeholder="Explain what the student should improve…" required />
          </div>
          <p className="vll-hint">This grants exactly one new attempt. All prior attempts and evaluations are retained.</p>
          <button type="submit" className="vll-btn vll-btn-primary">Confirm Resubmission</button>
        </form>
      </Modal>
    </div>
  );
}
