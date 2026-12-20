import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import { calculateRubricTotal } from '../engine/emailValidation.js';
import {
  saveEmailEvaluation,
  setResubmissionPermission,
  updateAttemptEvaluationSummary,
} from '../services/teacherService.js';
import styles from './TeacherReviewView.module.css';

function buildInitialReviewState(scenarios, submissions, evaluations, rubricCriteria) {
  const byScenario = {};

  for (const scenario of scenarios) {
    const sub = submissions.find((s) => s.activity_id === scenario.id) ?? null;
    const existingEval = sub
      ? evaluations.find((ev) => ev.submission_id === sub.id) ?? null
      : null;

    const scores = {};
    for (const crit of rubricCriteria) {
      const savedCrit = Array.isArray(existingEval?.rubric_scores)
        ? existingEval.rubric_scores.find((r) => r.id === crit.id)
        : null;
      scores[crit.id] = savedCrit ? Number(savedCrit.score) : 0;
    }

    byScenario[scenario.id] = {
      scores,
      feedback: existingEval?.feedback ?? '',
      isPublished: Boolean(existingEval?.is_published),
    };
  }
  return byScenario;
}

export default function TeacherReviewView({
  student,
  batchName = 'Assigned Batch',
  practicalDef,
  rubricCriteria = [],
  attempt,
  previousAttempts = [],
  submissions = [],
  evaluations = [],
  resubmissionPermission = null,
  teacherId,
  onSaved,
  onBack,
}) {
  const isPractical8 = practicalDef?.id === 'practical-8';
  const scenarios = practicalDef?.scenarios ?? [];
  const p3Questions = practicalDef?.assessment ?? [];

  const [reviewsByScenario, setReviewsByScenario] = useState(() =>
    isPractical8
      ? buildInitialReviewState(scenarios, submissions, evaluations, rubricCriteria)
      : {},
  );
  const [p3Marks, setP3Marks] = useState(
    attempt?.teacher_marks != null
      ? Number(attempt.teacher_marks)
      : Number(attempt?.auto_score ?? 0),
  );
  const [overallFeedback, setOverallFeedback] = useState(
    attempt?.teacher_feedback ?? '',
  );
  const [resubReason, setResubReason] = useState(resubmissionPermission?.reason ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const isResubEnabled = Boolean(resubmissionPermission?.is_enabled);

  function handleCriterionChange(scenarioId, criterionId, maxScore, rawVal) {
    const num = Number(rawVal);
    const clamped = Number.isFinite(num)
      ? Math.min(maxScore, Math.max(0, num))
      : 0;
    setStatusMsg({ type: '', text: '' });
    setReviewsByScenario((prev) => ({
      ...prev,
      [scenarioId]: {
        ...prev[scenarioId],
        scores: {
          ...prev[scenarioId].scores,
          [criterionId]: clamped,
        },
      },
    }));
  }

  function handleFeedbackChange(scenarioId, text) {
    setStatusMsg({ type: '', text: '' });
    setReviewsByScenario((prev) => ({
      ...prev,
      [scenarioId]: {
        ...prev[scenarioId],
        feedback: text,
      },
    }));
  }

  const perEmailTotals = isPractical8
    ? scenarios.map((scenario) => {
        const review = reviewsByScenario[scenario.id] ?? { scores: {} };
        return calculateRubricTotal(rubricCriteria, review.scores);
      })
    : [];

  const combinedMarks = isPractical8
    ? perEmailTotals.reduce((acc, t) => acc + t.totalAwarded, 0)
    : Math.min(
        Number(attempt?.max_marks ?? p3Questions.length ?? 16),
        Math.max(0, Number(p3Marks) || 0),
      );
  const combinedMax = isPractical8
    ? perEmailTotals.reduce((acc, t) => acc + t.totalMax, 0) || 20
    : Number(attempt?.max_marks ?? p3Questions.length ?? 16);

  async function handlePersistEvaluation(publish) {
    if (!attempt?.id) return;
    setStatusMsg({ type: '', text: '' });
    setIsSaving(true);

    try {
      if (isPractical8) {
        for (const scenario of scenarios) {
          const sub = submissions.find((s) => s.activity_id === scenario.id);
          if (!sub) continue;

          const review = reviewsByScenario[scenario.id];
          const { totalAwarded, totalMax } = calculateRubricTotal(
            rubricCriteria,
            review.scores,
          );

          const rubricPayload = rubricCriteria.map((crit) => ({
            id: crit.id,
            label: crit.label,
            maxScore: crit.maxScore,
            score: Number(review.scores[crit.id] ?? 0),
          }));

          await saveEmailEvaluation({
            submissionId: sub.id,
            attemptId: attempt.id,
            studentId: student.id,
            teacherId,
            rubricScores: rubricPayload,
            marksAwarded: totalAwarded,
            maxMarks: totalMax,
            feedback: review.feedback,
            isPublished: publish,
          });
        }
      }

      await updateAttemptEvaluationSummary({
        attemptId: attempt.id,
        teacherId,
        teacherMarks: combinedMarks,
        maxMarks: combinedMax,
        teacherFeedback: overallFeedback,
        publish,
      });

      if (onSaved) await onSaved();
      setStatusMsg({
        type: 'success',
        text: publish
          ? 'Marks and feedback published to the student dashboard!'
          : 'Evaluation draft saved.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Could not save evaluation.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleToggleResubmission(enable) {
    setStatusMsg({ type: '', text: '' });
    setIsSaving(true);
    try {
      await setResubmissionPermission({
        studentId: student.id,
        practicalId: practicalDef.id,
        teacherId,
        isEnabled: enable,
        reason: resubReason,
      });
      if (onSaved) await onSaved();
      setStatusMsg({
        type: 'success',
        text: enable
          ? 'Resubmission enabled for this student and assignment.'
          : 'Resubmission disabled.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.message || 'Could not update resubmission permission.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  const submittedTime = attempt?.submitted_at
    ? new Date(attempt.submitted_at).toLocaleString()
    : 'Not yet submitted';

  return (
    <div className={styles.page}>
      <section className={styles.headerCard}>
        <div className={styles.headerTop}>
          <div>
            <StatusBadge
              tone={attempt?.status === 'evaluated' ? 'success' : 'info'}
            >
              {attempt?.status === 'evaluated'
                ? '✓ Evaluated & Published'
                : attempt?.status === 'submitted'
                  ? 'Pending Teacher Evaluation'
                  : attempt?.status === 'in_progress'
                    ? 'In Progress'
                    : 'Not Submitted'}
            </StatusBadge>
            <h1 className={styles.title}>
              Practical {practicalDef?.number}: {student.full_name || student.email}
            </h1>
            <p className={styles.subtitle}>
              Enrollment: {student.roll_number || '—'} · Batch: {batchName} ·{' '}
              {student.department || 'Diploma Engineering'}
            </p>
            <p className={styles.subtitle}>
              Submitted: {submittedTime} · Attempt #{attempt?.attempt_number ?? 1}
            </p>
          </div>
          <button type="button" className={styles.backButton} onClick={onBack}>
            Back to Student List
          </button>
        </div>

        <div className={styles.summaryStrip}>
          <span>
            Assignment: <strong>{practicalDef?.title}</strong>
          </span>
          <span>
            Marks: <strong>{combinedMarks} / {combinedMax}</strong>
          </span>
        </div>
      </section>

      {statusMsg.text && (
        <div
          className={
            statusMsg.type === 'error' ? styles.errorBanner : styles.successBanner
          }
          role={statusMsg.type === 'error' ? 'alert' : 'status'}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Controlled Resubmission Management */}
      <section className={styles.resubCard} aria-label="Resubmission control">
        <div className={styles.resubTop}>
          <div>
            <h2 className={styles.rubricHeading}>Controlled Resubmission</h2>
            <p className={styles.prompt}>
              Assignments lock after submission. Enable resubmission only if this
              student needs to revise or reattempt this assignment.
            </p>
          </div>
          <StatusBadge tone={isResubEnabled ? 'info' : 'neutral'}>
            {isResubEnabled ? 'Resubmission Enabled' : 'Locked After Submission'}
          </StatusBadge>
        </div>

        <div className={styles.resubRow}>
          <input
            type="text"
            className={styles.resubInput}
            aria-label="Resubmission instruction or reason"
            value={resubReason}
            onChange={(e) => setResubReason(e.target.value)}
            placeholder="Optional note for student (e.g., Revise greeting and body etiquette)"
          />
          {isResubEnabled ? (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isSaving}
              onClick={() => handleToggleResubmission(false)}
            >
              Disable Resubmission
            </button>
          ) : (
            <button
              type="button"
              className={styles.primaryButton}
              disabled={isSaving}
              onClick={() => handleToggleResubmission(true)}
            >
              Enable Resubmission
            </button>
          )}
        </div>
      </section>

      {/* Previous Attempts History */}
      {previousAttempts.length > 1 && (
        <section className={styles.publishCard}>
          <h2 className={styles.rubricHeading}>
            Previous Attempts ({previousAttempts.length - 1})
          </h2>
          <ul className={styles.historyList}>
            {previousAttempts
              .filter((a) => a.id !== attempt?.id)
              .map((prev) => (
                <li key={prev.id}>
                  Attempt #{prev.attempt_number} — Status: <strong>{prev.status}</strong> ·{' '}
                  Marks:{' '}
                  {prev.teacher_marks != null
                    ? `${Number(prev.teacher_marks)} / ${Number(prev.max_marks)}`
                    : `${Number(prev.auto_score)} / ${Number(prev.auto_max_score)}`}
                  {prev.teacher_feedback ? ` — "${prev.teacher_feedback}"` : ''}
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Practical 8: 4 Formal Emails + Rubric */}
      {isPractical8 &&
        scenarios.map((scenario, idx) => {
          const sub = submissions.find((s) => s.activity_id === scenario.id) ?? null;
          const emailData = sub?.response_data ?? null;
          const review = reviewsByScenario[scenario.id] ?? { scores: {}, feedback: '' };
          const totals = perEmailTotals[idx];

          return (
            <article key={scenario.id} className={styles.emailCard}>
              <div className={styles.emailHeader}>
                <div>
                  <span className={styles.kicker}>Email {scenario.number} of 4</span>
                  <h2 className={styles.emailTitle}>{scenario.title}</h2>
                </div>
                <StatusBadge tone={sub ? 'info' : 'neutral'}>
                  Score: {totals.totalAwarded} / {totals.totalMax}
                </StatusBadge>
              </div>

              <p className={styles.prompt}>{scenario.prompt}</p>

              {!emailData ? (
                <p className={styles.emptyDraft}>
                  No email draft found for this situation.
                </p>
              ) : (
                <div className={styles.emailPreview}>
                  <p>
                    <strong>To:</strong> {emailData.recipient || '—'}
                  </p>
                  <p>
                    <strong>Subject:</strong> {emailData.subject || '—'}
                  </p>
                  <p>
                    <strong>Greeting:</strong> {emailData.greeting || '—'}
                  </p>
                  <div className={styles.bodyBlock}>
                    <strong>Body:</strong>
                    <p className={styles.bodyText}>{emailData.body || '—'}</p>
                  </div>
                  <p className={styles.closingBlock}>
                    <strong>Closing:</strong> {emailData.closing || '—'}
                  </p>
                </div>
              )}

              <div className={styles.rubricPanel}>
                <h3 className={styles.rubricHeading}>Rubric Evaluation</h3>
                <div className={styles.rubricGrid}>
                  {rubricCriteria.map((crit) => {
                    const inputId = `rubric-${scenario.id}-${crit.id}`;
                    return (
                      <div key={crit.id} className={styles.rubricRow}>
                        <label htmlFor={inputId} className={styles.rubricLabel}>
                          {crit.label} (Max {crit.maxScore})
                        </label>
                        <input
                          id={inputId}
                          type="number"
                          min={0}
                          max={crit.maxScore}
                          step={0.5}
                          className={styles.scoreInput}
                          value={review.scores[crit.id] ?? 0}
                          onChange={(e) =>
                            handleCriterionChange(
                              scenario.id,
                              crit.id,
                              crit.maxScore,
                              e.target.value,
                            )
                          }
                        />
                      </div>
                    );
                  })}
                </div>

                <div className={styles.feedbackField}>
                  <label
                    htmlFor={`fb-${scenario.id}`}
                    className={styles.rubricLabel}
                  >
                    Written Feedback for Email {scenario.number}
                  </label>
                  <textarea
                    id={`fb-${scenario.id}`}
                    rows={2}
                    className={styles.textarea}
                    value={review.feedback}
                    onChange={(e) =>
                      handleFeedbackChange(scenario.id, e.target.value)
                    }
                    placeholder="Provide constructive feedback on tone, clarity, structure, and etiquette..."
                  />
                </div>
              </div>
            </article>
          );
        })}

      {/* Practical 3: Objective Answers + Teacher Evaluation */}
      {!isPractical8 && (
        <section className={styles.emailCard} aria-label="Submitted Practical 3 answers">
          <h2 className={styles.rubricHeading}>
            Submitted Answers ({submissions.length} / {p3Questions.length})
          </h2>
          {submissions.length === 0 ? (
            <p className={styles.emptyDraft}>
              No submitted answers recorded for this attempt yet.
            </p>
          ) : (
            <ul className={styles.p3AnswerList}>
              {p3Questions.map((q, idx) => {
                const sub = submissions.find((s) => s.activity_id === q.id);
                const resp = sub?.response_data ?? {};
                return (
                  <li key={q.id} className={styles.p3AnswerItem}>
                    <div className={styles.p3Top}>
                      <strong>
                        Q{idx + 1}. {q.prompt}
                      </strong>
                      <StatusBadge
                        tone={
                          !sub ? 'neutral' : sub.is_correct ? 'success' : 'error'
                        }
                      >
                        {!sub ? 'Unanswered' : sub.is_correct ? '✓ Correct' : '✕ Incorrect'}
                      </StatusBadge>
                    </div>
                    {sub && (
                      <p className={styles.p3Meta}>
                        Student Answer: <strong>{resp.submittedValue || '—'}</strong> ·
                        Expected: <strong>{resp.correctAnswer || '—'}</strong>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Overall Evaluation & Publish */}
      {attempt && (
        <section className={styles.publishCard}>
          <h2 className={styles.rubricHeading}>
            Overall Evaluation &amp; Publish
          </h2>

          {!isPractical8 && (
            <div className={styles.rubricRow}>
              <label htmlFor="p3-teacher-marks" className={styles.rubricLabel}>
                Final Marks (Auto Score: {Number(attempt.auto_score ?? 0)} / {combinedMax})
              </label>
              <input
                id="p3-teacher-marks"
                type="number"
                min={0}
                max={combinedMax}
                step={0.5}
                className={styles.scoreInput}
                value={p3Marks}
                onChange={(e) => setP3Marks(e.target.value)}
              />
            </div>
          )}

          <div className={styles.feedbackField}>
            <label htmlFor="overall-teacher-feedback" className={styles.rubricLabel}>
              Overall Summary Feedback
            </label>
            <textarea
              id="overall-teacher-feedback"
              rows={3}
              className={styles.textarea}
              value={overallFeedback}
              onChange={(e) => setOverallFeedback(e.target.value)}
              placeholder="Summarize overall strengths and areas for improvement..."
            />
          </div>

          <div className={styles.publishActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isSaving}
              onClick={() => handlePersistEvaluation(false)}
            >
              Save Draft Marks
            </button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={isSaving}
              onClick={() => handlePersistEvaluation(true)}
            >
              {isSaving ? 'Publishing...' : 'Publish Marks & Feedback'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
