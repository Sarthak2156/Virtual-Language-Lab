import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import FeedbackBanner from '../components/common/FeedbackBanner.jsx';
import WordBuilderActivity from '../components/activities/WordBuilderActivity.jsx';
import MultipleChoiceActivity from '../components/activities/MultipleChoiceActivity.jsx';
import FillInBlankActivity from '../components/activities/FillInBlankActivity.jsx';
import SentenceCompletionActivity from '../components/activities/SentenceCompletionActivity.jsx';
import styles from './ActivityRunnerView.module.css';

const TYPE_LABELS = {
  'word-builder': 'Word Formation',
  mcq: 'Multiple Choice',
  'fill-in-blank': 'Fill in the Blank',
  'sentence-completion': 'Sentence Completion',
};

const ACTIVITY_COMPONENTS = {
  'word-builder': WordBuilderActivity,
  mcq: MultipleChoiceActivity,
  'fill-in-blank': FillInBlankActivity,
  'sentence-completion': SentenceCompletionActivity,
};

export default function ActivityRunnerView({
  questions,
  currentIndex,
  answersByQuestionId,
  scoreSummary,
  isSaving = false,
  onSubmitAnswer,
  onPreviousQuestion,
  onNextQuestion,
  onSkipToAssignment,
}) {
  const [navNotice, setNavNotice] = useState('');
  const question = questions[currentIndex];

  if (!question) {
    return (
      <section className={styles.activityCard}>
        <p>No interactive questions are configured for this practical.</p>
        {onSkipToAssignment && (
          <div className={styles.navBar}>
            <button
              type="button"
              className={styles.nextButton}
              onClick={onSkipToAssignment}
            >
              Continue to 20-Word Assignment
            </button>
          </div>
        )}
      </section>
    );
  }

  const submittedRecord = answersByQuestionId[question.id] ?? null;
  const isFirstQuestion = currentIndex === 0;
  const isLastQuestion = currentIndex === questions.length - 1;
  const ActivityComponent = ACTIVITY_COMPONENTS[question.type];

  function handleNextClick() {
    if (isSaving) return;
    if (!submittedRecord) {
      setNavNotice('Please submit your answer for this question before continuing.');
      return;
    }
    setNavNotice('');
    onNextQuestion();
  }

  function handlePreviousClick() {
    if (isSaving || isFirstQuestion || !onPreviousQuestion) return;
    setNavNotice('');
    onPreviousQuestion();
  }

  return (
    <div className={styles.page}>
      <section className={styles.statusRow} aria-label="Assessment status">
        <StatusBadge tone="info">
          {TYPE_LABELS[question.type] ?? 'Practice'}
        </StatusBadge>
        <div className={styles.scorePills}>
          <span className={styles.scoreText}>
            Score: <strong>{scoreSummary.score}</strong> / {scoreSummary.totalQuestions}
          </span>
          <span className={styles.countText}>
            Correct: {scoreSummary.correctCount} · Incorrect: {scoreSummary.incorrectCount}
          </span>
        </div>
      </section>

      <section className={styles.activityCard}>
        <div className={styles.questionArea}>
          {ActivityComponent && (
            <ActivityComponent
              key={question.id}
              question={question}
              submittedRecord={submittedRecord}
              onSubmit={(answer) => {
                setNavNotice('');
                onSubmitAnswer(question, answer);
              }}
            />
          )}

          <FeedbackBanner feedback={submittedRecord} />

          {navNotice && (
            <p className={styles.navNotice} role="alert">
              {navNotice}
            </p>
          )}
        </div>

        <nav className={styles.navBar} aria-label="Question navigation">
          <button
            type="button"
            className={styles.prevButton}
            disabled={isFirstQuestion || isSaving}
            onClick={handlePreviousClick}
          >
            Previous
          </button>

          <span className={styles.navProgress}>
            {isSaving ? 'Saving...' : `Question ${currentIndex + 1} of ${questions.length}`}
          </span>

          <button
            type="button"
            className={styles.nextButton}
            disabled={isSaving}
            onClick={handleNextClick}
          >
            {isLastQuestion
              ? 'Continue to 20-Word Assignment'
              : 'Next Question'}
          </button>
        </nav>
      </section>
    </div>
  );
}
