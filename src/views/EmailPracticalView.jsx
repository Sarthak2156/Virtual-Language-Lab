import { useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import {
  EMPTY_EMAIL_DRAFT,
  VALIDATION_DISCLAIMER,
  validateEmailDraft,
} from '../engine/emailValidation.js';
import { loadEmailDrafts, saveEmailDrafts } from '../engine/storage.js';
import { createNoPasteHandlers } from '../utils/noPaste.js';
import {
  saveEmailDraftSubmission,
  submitPractical8Attempt,
} from '../services/practicalService.js';
import styles from './EmailPracticalView.module.css';

function buildInitialDrafts(scenarios, savedSubmissions, studentId) {
  const localDrafts = loadEmailDrafts(studentId) ?? {};
  const byActivityId = {};

  for (const scenario of scenarios) {
    const cloudSub = savedSubmissions.find((s) => s.activity_id === scenario.id);
    if (cloudSub?.response_data) {
      byActivityId[scenario.id] = {
        recipient: cloudSub.response_data.recipient ?? '',
        subject: cloudSub.response_data.subject ?? '',
        greeting: cloudSub.response_data.greeting ?? '',
        body: cloudSub.response_data.body ?? '',
        closing: cloudSub.response_data.closing ?? '',
      };
    } else if (localDrafts[scenario.id]) {
      byActivityId[scenario.id] = {
        ...EMPTY_EMAIL_DRAFT,
        ...localDrafts[scenario.id],
      };
    } else {
      byActivityId[scenario.id] = { ...EMPTY_EMAIL_DRAFT };
    }
  }
  return byActivityId;
}

export default function EmailPracticalView({
  practical,
  studentId,
  attempt,
  savedSubmissions = [],
  publishedEvaluations = [],
  canSyncCloud = true,
  onSyncComplete,
  onBackToDashboard,
}) {
  const scenarios = practical.scenarios ?? [];
  const [activeTab, setActiveTab] = useState(
    attempt && (attempt.status === 'submitted' || attempt.status === 'evaluated')
      ? scenarios[0]?.id ?? 'intro'
      : 'intro',
  );
  const [draftsByScenario, setDraftsByScenario] = useState(() =>
    buildInitialDrafts(scenarios, savedSubmissions, studentId),
  );
  const [validationResults, setValidationResults] = useState({});
  const [pasteNotice, setPasteNotice] = useState('');
  const [statusBanner, setStatusBanner] = useState({ type: '', text: '' });
  const [isSaving, setIsSaving] = useState(false);

  const isLocked =
    attempt?.status === 'submitted' || attempt?.status === 'evaluated';

  const noPasteHandlers = createNoPasteHandlers((notice) => {
    setPasteNotice(notice);
  });

  useEffect(() => {
    if (studentId && !isLocked) {
      saveEmailDrafts(studentId, draftsByScenario);
    }
  }, [draftsByScenario, isLocked, studentId]);

  const currentScenario = scenarios.find((s) => s.id === activeTab) ?? null;
  const currentDraft = currentScenario
    ? draftsByScenario[currentScenario.id] ?? EMPTY_EMAIL_DRAFT
    : EMPTY_EMAIL_DRAFT;

  const currentSubmission = currentScenario
    ? savedSubmissions.find((s) => s.activity_id === currentScenario.id) ?? null
    : null;

  const currentEvaluation = currentSubmission
    ? publishedEvaluations.find((ev) => ev.submission_id === currentSubmission.id) ??
      null
    : null;

  function handleFieldChange(scenarioId, field, value) {
    if (isLocked) return;
    setPasteNotice('');
    setStatusBanner({ type: '', text: '' });
    setDraftsByScenario((prev) => ({
      ...prev,
      [scenarioId]: {
        ...(prev[scenarioId] ?? EMPTY_EMAIL_DRAFT),
        [field]: value,
      },
    }));
  }

  function handleValidateCurrent() {
    if (!currentScenario) return;
    const result = validateEmailDraft(currentDraft);
    setValidationResults((prev) => ({
      ...prev,
      [currentScenario.id]: result,
    }));
    if (result.isValid) {
      setStatusBanner({
        type: 'success',
        text: `Situation ${currentScenario.number} passed basic field checks (${result.passedFields}/${result.checkedFields} fields complete).`,
      });
    } else {
      setStatusBanner({
        type: 'error',
        text: 'Please review the highlighted fields before submitting.',
      });
    }
  }

  async function handleSaveDraft() {
    if (!currentScenario || isLocked) return;
    setStatusBanner({ type: '', text: '' });
    saveEmailDrafts(studentId, draftsByScenario);

    if (!canSyncCloud || !attempt?.id) {
      setStatusBanner({
        type: 'success',
        text: `Draft saved locally for Situation ${currentScenario.number}.`,
      });
      return;
    }

    try {
      setIsSaving(true);
      const validationSummary = validateEmailDraft(currentDraft);
      await saveEmailDraftSubmission({
        attemptId: attempt.id,
        studentId,
        activityId: currentScenario.id,
        draft: currentDraft,
        validationSummary,
        isSubmitted: false,
      });
      if (onSyncComplete) await onSyncComplete();
      setStatusBanner({
        type: 'success',
        text: `Draft saved for Situation ${currentScenario.number}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err.message || 'Could not save draft to Supabase.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSubmitAll() {
    if (isLocked) return;
    const allChecks = {};
    let firstInvalidId = null;

    for (const scenario of scenarios) {
      const check = validateEmailDraft(draftsByScenario[scenario.id]);
      allChecks[scenario.id] = check;
      if (!check.isValid && !firstInvalidId) {
        firstInvalidId = scenario.id;
      }
    }

    setValidationResults(allChecks);

    if (firstInvalidId) {
      setActiveTab(firstInvalidId);
      setStatusBanner({
        type: 'error',
        text: 'All four workplace emails must pass basic field checks before final submission.',
      });
      return;
    }

    if (!canSyncCloud || !attempt?.id) {
      setStatusBanner({
        type: 'error',
        text: 'An active Supabase session is required to submit Practical 8.',
      });
      return;
    }

    try {
      setIsSaving(true);
      for (const scenario of scenarios) {
        await saveEmailDraftSubmission({
          attemptId: attempt.id,
          studentId,
          activityId: scenario.id,
          draft: draftsByScenario[scenario.id],
          validationSummary: allChecks[scenario.id],
          isSubmitted: true,
        });
      }
      await submitPractical8Attempt({ attemptId: attempt.id, studentId });
      if (onSyncComplete) await onSyncComplete();
      setStatusBanner({
        type: 'success',
        text: 'All 4 formal emails have been submitted for teacher rubric evaluation!',
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err.message || 'Could not submit emails. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  const currentValidation = currentScenario
    ? validationResults[currentScenario.id] ?? null
    : null;

  return (
    <div className={styles.page}>
      <section className={styles.headerCard}>
        <div className={styles.headerTop}>
          <div>
            <StatusBadge tone={isLocked ? 'success' : 'info'}>
              {attempt?.status === 'evaluated'
                ? '✓ Evaluated by Teacher'
                : isLocked
                  ? '✓ Submitted · Pending Review'
                  : `Practical ${practical.number} · ${practical.subjectCode}`}
            </StatusBadge>
            <h1 className={styles.title}>{practical.title}</h1>
            <p className={styles.subtitle}>{practical.shortDescription}</p>
          </div>
          <button
            type="button"
            className={styles.backButton}
            onClick={onBackToDashboard}
          >
            Back to Dashboard
          </button>
        </div>

        <div className={styles.tabBar} role="tablist" aria-label="Practical 8 sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'intro'}
            className={`${styles.tabButton} ${
              activeTab === 'intro' ? styles.tabActive : ''
            }`}
            onClick={() => setActiveTab('intro')}
          >
            Guide &amp; Etiquette
          </button>
          {scenarios.map((scenario) => {
            const check = validateEmailDraft(draftsByScenario[scenario.id]);
            return (
              <button
                key={scenario.id}
                type="button"
                role="tab"
                aria-selected={activeTab === scenario.id}
                className={`${styles.tabButton} ${
                  activeTab === scenario.id ? styles.tabActive : ''
                }`}
                onClick={() => {
                  setActiveTab(scenario.id);
                  setStatusBanner({ type: '', text: '' });
                }}
              >
                Email {scenario.number} {check.isValid ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </section>

      {attempt?.status === 'evaluated' && (
        <section className={styles.resultBanner} aria-label="Overall teacher evaluation">
          <div className={styles.resultHeader}>
            <strong>
              Final Marks: {Number(attempt.teacher_marks ?? 0)} /{' '}
              {Number(attempt.max_marks ?? 20)} ({Math.round(Number(attempt.percentage ?? 0))}%)
            </strong>
            <StatusBadge tone="success">Evaluated</StatusBadge>
          </div>
          {attempt.teacher_feedback && (
            <p className={styles.feedbackText}>
              <strong>Overall Teacher Feedback:</strong> {attempt.teacher_feedback}
            </p>
          )}
        </section>
      )}

      {activeTab === 'intro' ? (
        <div className={styles.introStack}>
          <section className={styles.card}>
            <h2 className={styles.sectionHeading}>Professional Email Writing Guide</h2>
            <p className={styles.lead}>{practical.intro.overview}</p>
            <ol className={styles.instructionList}>
              {practical.intro.instructions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ol>
          </section>

          <section className={styles.card}>
            <h2 className={styles.sectionHeading}>Email Structure</h2>
            <div className={styles.partGrid}>
              {practical.intro.structureParts.map((part) => (
                <article key={part.name} className={styles.partBox}>
                  <h3 className={styles.partTitle}>{part.name}</h3>
                  <p className={styles.partDesc}>{part.guidance}</p>
                  <p className={styles.partExample}>
                    <strong>Example:</strong> {part.example}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.sectionHeading}>Ethics &amp; Etiquette Rules</h2>
            <ul className={styles.instructionList}>
              {practical.intro.etiquetteRules.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
            </ul>
            <div className={styles.actionRow}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => setActiveTab(scenarios[0]?.id ?? 'intro')}
              >
                Open Email Workspace (Situation 1)
              </button>
            </div>
          </section>
        </div>
      ) : (
        currentScenario && (
          <section className={styles.card} aria-label={currentScenario.title}>
            <div className={styles.scenarioHeader}>
              <StatusBadge tone="info">
                Situation {currentScenario.number} of {scenarios.length} · Max{' '}
                {currentScenario.maxMarks} Marks
              </StatusBadge>
              <h2 className={styles.sectionHeading}>{currentScenario.title}</h2>
              <p className={styles.scenarioPrompt}>{currentScenario.prompt}</p>
            </div>

            {currentEvaluation && (
              <div className={styles.evalCard}>
                <div className={styles.evalTop}>
                  <strong>
                    Teacher Marks: {Number(currentEvaluation.marks_awarded)} /{' '}
                    {Number(currentEvaluation.max_marks)}
                  </strong>
                  <StatusBadge tone="success">Published</StatusBadge>
                </div>
                {Array.isArray(currentEvaluation.rubric_scores) &&
                  currentEvaluation.rubric_scores.length > 0 && (
                    <ul className={styles.rubricList}>
                      {currentEvaluation.rubric_scores.map((item) => (
                        <li key={item.id}>
                          {item.label}: {item.score} / {item.maxScore}
                        </li>
                      ))}
                    </ul>
                  )}
                <p className={styles.feedbackText}>
                  <strong>Feedback:</strong>{' '}
                  {currentEvaluation.feedback || 'No written remarks added.'}
                </p>
              </div>
            )}

            <p className={styles.disclaimer}>{VALIDATION_DISCLAIMER}</p>

            {pasteNotice && (
              <div className={styles.noticeBanner} role="status" aria-live="polite">
                {pasteNotice}
              </div>
            )}

            {statusBanner.text && (
              <div
                className={
                  statusBanner.type === 'error'
                    ? styles.errorBanner
                    : styles.successBanner
                }
                role={statusBanner.type === 'error' ? 'alert' : 'status'}
              >
                {statusBanner.text}
              </div>
            )}

            <div className={styles.form}>
              <div className={styles.field}>
                <label htmlFor={`p8-recipient-${currentScenario.id}`} className={styles.label}>
                  Recipient (To)
                </label>
                <input
                  id={`p8-recipient-${currentScenario.id}`}
                  type="email"
                  className={styles.input}
                  value={currentDraft.recipient}
                  onChange={(e) =>
                    handleFieldChange(currentScenario.id, 'recipient', e.target.value)
                  }
                  placeholder={currentScenario.recipientHint}
                  disabled={isLocked}
                />
                {currentValidation?.errors?.recipient && (
                  <span className={styles.fieldError}>
                    {currentValidation.errors.recipient}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor={`p8-subject-${currentScenario.id}`} className={styles.label}>
                  Subject <span className={styles.manualTag}>(Manual typing only)</span>
                </label>
                <input
                  id={`p8-subject-${currentScenario.id}`}
                  type="text"
                  className={styles.input}
                  value={currentDraft.subject}
                  onChange={(e) =>
                    handleFieldChange(currentScenario.id, 'subject', e.target.value)
                  }
                  placeholder="Write a clear, concise formal subject"
                  disabled={isLocked}
                  {...noPasteHandlers}
                />
                {currentValidation?.errors?.subject && (
                  <span className={styles.fieldError}>
                    {currentValidation.errors.subject}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor={`p8-greeting-${currentScenario.id}`} className={styles.label}>
                  Greeting / Salutation{' '}
                  <span className={styles.manualTag}>(Manual typing only)</span>
                </label>
                <input
                  id={`p8-greeting-${currentScenario.id}`}
                  type="text"
                  className={styles.input}
                  value={currentDraft.greeting}
                  onChange={(e) =>
                    handleFieldChange(currentScenario.id, 'greeting', e.target.value)
                  }
                  placeholder="e.g., Dear Sir/Madam,"
                  disabled={isLocked}
                  {...noPasteHandlers}
                />
                {currentValidation?.errors?.greeting && (
                  <span className={styles.fieldError}>
                    {currentValidation.errors.greeting}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor={`p8-body-${currentScenario.id}`} className={styles.label}>
                  Email Body <span className={styles.manualTag}>(Manual typing only)</span>
                </label>
                <textarea
                  id={`p8-body-${currentScenario.id}`}
                  rows={6}
                  className={styles.textarea}
                  value={currentDraft.body}
                  onChange={(e) =>
                    handleFieldChange(currentScenario.id, 'body', e.target.value)
                  }
                  placeholder="Compose your formal message clearly with purpose, key details, and a polite request..."
                  disabled={isLocked}
                  {...noPasteHandlers}
                />
                {currentValidation?.errors?.body && (
                  <span className={styles.fieldError}>
                    {currentValidation.errors.body}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label htmlFor={`p8-closing-${currentScenario.id}`} className={styles.label}>
                  Closing &amp; Sign-Off{' '}
                  <span className={styles.manualTag}>(Manual typing only)</span>
                </label>
                <textarea
                  id={`p8-closing-${currentScenario.id}`}
                  rows={3}
                  className={styles.textarea}
                  value={currentDraft.closing}
                  onChange={(e) =>
                    handleFieldChange(currentScenario.id, 'closing', e.target.value)
                  }
                  placeholder="e.g., Yours sincerely,&#10;Aarav Patil (Roll No. 24CO101)"
                  disabled={isLocked}
                  {...noPasteHandlers}
                />
                {currentValidation?.errors?.closing && (
                  <span className={styles.fieldError}>
                    {currentValidation.errors.closing}
                  </span>
                )}
              </div>

              {!isLocked && (
                <div className={styles.workspaceActions}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={handleValidateCurrent}
                    disabled={isSaving}
                  >
                    Validate Fields
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={handleSaveDraft}
                    disabled={isSaving}
                  >
                    {isSaving ? 'Saving...' : 'Save Draft'}
                  </button>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={handleSubmitAll}
                    disabled={isSaving}
                  >
                    Submit All 4 Emails
                  </button>
                </div>
              )}
            </div>
          </section>
        )
      )}
    </div>
  );
}
