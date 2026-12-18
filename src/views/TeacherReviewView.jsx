import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import { calculateRubricTotal } from '../engine/emailValidation.js';
import {
  saveEmailEvaluation,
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
  practical8Def,
  rubricCriteria,
  attempt,
  submissions = [],
  evaluations = [],
  teacherId,
  onSaved,
  onBack,
}) {
  const scenarios = practical8Def?.scenarios ?? [];
  const [reviewsByScenario, setReviewsByScenario] = useState(() =>
    buildInitialReviewState(scenarios, submissions, evaluations, rubricCriteria),
  );
  const [overallFeedback, setOverallFeedback] = useState(
    attempt?.teacher_feedback ?? '',
  );
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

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

  const perEmailTotals = scenarios.map((scenario) => {
    const review = reviewsByScenario[scenario.id] ?? { scores: {} };
    return calculateRubricTotal(rubricCriteria, review.scores);
  });

  const combinedMarks = perEmailTotals.reduce((acc, t) => acc + t.totalAwarded, 0);
  const combinedMax = perEmailTotals.reduce((acc, t) => acc + t.totalMax, 0) || 20;

  async function handlePersistEvaluation(publish) {
    if (!attempt?.id) return;
    setStatusMsg({ type: '', text: '' });
    setIsSaving(true);

    try {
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
                : 'Pending Teacher Evaluation'}
            </StatusBadge>
            <h1 className={styles.title}>
              Review Practical 8: {student.full_name || student.email}
            </h1>
            <p className={styles.subtitle}>
              Roll No: {student.roll_number || '—'} ·{' '}
              {student.department || 'Diploma Engineering'} ·{' '}
              {student.semester || '—'}
            </p>
          </div>
          <button type="button" className={styles.backButton} onClick={onBack}>
            Back to Students
          </button>
        </div>

        <div className={styles.summaryStrip}>
          <span>
            Total Marks: <strong>{combinedMarks} / {combinedMax}</strong>
          </span>
          <span>
            Emails Submitted:{' '}
            <strong>
              {submissions.filter((s) => s.is_submitted).length} / {scenarios.length}
            </strong>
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

      {scenarios.map((scenario, idx) => {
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

      <section className={styles.publishCard}>
        <h2 className={styles.rubricHeading}>Overall Practical Feedback &amp; Publish</h2>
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
    </div>
  );
}
