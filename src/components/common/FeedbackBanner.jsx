import styles from './FeedbackBanner.module.css';

export default function FeedbackBanner({ feedback }) {
  if (!feedback) {
    return null;
  }

  const isCorrect = Boolean(feedback.isCorrect);

  return (
    <div
      className={`${styles.banner} ${isCorrect ? styles.correct : styles.incorrect}`}
      role="status"
      aria-live="polite"
    >
      <div className={styles.titleRow}>
        <span className={styles.icon} aria-hidden="true">
          {isCorrect ? '✓' : '✕'}
        </span>
        <strong className={styles.heading}>
          {isCorrect ? 'Correct!' : 'Incorrect'}
        </strong>
      </div>

      {!isCorrect && feedback.correctAnswer && (
        <p className={styles.detail}>
          <strong>Correct answer:</strong> {feedback.correctAnswer}
        </p>
      )}

      {feedback.resultingWord && (
        <p className={styles.detail}>
          <strong>Resulting word:</strong> {feedback.resultingWord}
          {feedback.resultingMeaning ? ` — ${feedback.resultingMeaning}` : ''}
        </p>
      )}

      {feedback.explanation && (
        <p className={styles.explanation}>{feedback.explanation}</p>
      )}
    </div>
  );
}
