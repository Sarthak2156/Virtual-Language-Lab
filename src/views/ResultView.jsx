import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './ResultView.module.css';

export default function ResultView({
  practical,
  result,
  isSubmissionLocked = false,
  resubmissionEnabled = false,
  onReviewAssignment,
  onRequestRestart,
  onBackToDashboard,
}) {
  const {
    totalQuestions,
    correctCount,
    incorrectCount,
    score,
    percentage,
    performanceLabel,
    incorrectItems,
  } = result;

  return (
    <div className={styles.page}>
      <section className={styles.summaryCard} aria-labelledby="result-heading">
        <div className={styles.topRow}>
          <StatusBadge tone="success">✓ Completed</StatusBadge>
          <span className={styles.courseMeta}>
            Practical {practical.number} · {practical.subjectCode}
          </span>
        </div>

        <h1 id="result-heading" className={styles.title}>
          {practical.title}
        </h1>
        <p className={styles.completionText}>
          You have completed the interactive practice and reviewed the 20-word
          assignment.
        </p>

        <div className={styles.scoreBox}>
          <div className={styles.scoreMain}>
            <span className={styles.scoreValue}>
              {score} / {totalQuestions}
            </span>
            <span className={styles.percentValue}>{percentage}%</span>
          </div>
          <StatusBadge tone={percentage >= 60 ? 'success' : 'info'}>
            {performanceLabel}
          </StatusBadge>
        </div>

        <div className={styles.statsGrid}>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>Total Questions</span>
            <strong className={styles.statNumber}>{totalQuestions}</strong>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>Correct Answers</span>
            <strong className={`${styles.statNumber} ${styles.correctNum}`}>
              {correctCount}
            </strong>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>Incorrect Answers</span>
            <strong className={`${styles.statNumber} ${styles.incorrectNum}`}>
              {incorrectCount}
            </strong>
          </div>
        </div>

        <p className={styles.disclaimer}>
          Note: This score is for self-assessment practice only and does not
          represent official faculty grading.
        </p>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onReviewAssignment}
          >
            Review 20-Word Assignment
          </button>
          {isSubmissionLocked ? (
            onBackToDashboard && (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={onBackToDashboard}
              >
                Back to Dashboard
              </button>
            )
          ) : (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={onRequestRestart}
            >
              {resubmissionEnabled ? 'Start Resubmission' : 'Restart Practical'}
            </button>
          )}
        </div>
      </section>

      <section className={styles.reviewCard} aria-labelledby="review-heading">
        <h2 id="review-heading" className={styles.reviewHeading}>
          Review Incorrect Answers ({incorrectItems.length})
        </h2>

        {incorrectItems.length === 0 ? (
          <p className={styles.perfectText}>
            Excellent work! You answered every question correctly—no incorrect
            answers to review.
          </p>
        ) : (
          <ul className={styles.reviewList}>
            {incorrectItems.map(({ question, record }) => (
              <li key={question.id} className={styles.reviewItem}>
                <p className={styles.reviewPrompt}>{question.prompt}</p>
                {question.sentenceBeforeBlank !== undefined && (
                  <p className={styles.reviewSentence}>
                    {question.sentenceBeforeBlank}
                    <strong>____</strong>
                    {question.sentenceAfterBlank}
                  </p>
                )}
                <p className={styles.wrongLine}>
                  <strong>✕ Your answer:</strong> {record.submittedValue}
                </p>
                <p className={styles.rightLine}>
                  <strong>✓ Correct answer:</strong> {record.correctAnswer}
                </p>
                {record.explanation && (
                  <p className={styles.explanation}>{record.explanation}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
