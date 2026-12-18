import { useState } from 'react';
import styles from './Activity.module.css';

export default function FillInBlankActivity({ question, submittedRecord, onSubmit }) {
  const [inputValue, setInputValue] = useState('');
  const isSubmitted = Boolean(submittedRecord);
  const displayValue = isSubmitted ? submittedRecord.submittedValue : inputValue;
  const inputId = `fib-input-${question.id}`;

  function handleSubmit(event) {
    event.preventDefault();
    if (!inputValue.trim() || isSubmitted) {
      return;
    }
    onSubmit(inputValue);
  }

  return (
    <form className={styles.card} onSubmit={handleSubmit}>
      <h2 className={styles.prompt}>{question.prompt}</h2>

      <div className={styles.sentenceBox}>
        <span>{question.sentenceBeforeBlank}</span>
        <span className={styles.inlineBlank}>
          {displayValue.trim() || '________'}
        </span>
        <span>{question.sentenceAfterBlank}</span>
      </div>

      {question.rootHint && (
        <p className={styles.hintText}>
          <strong>Hint:</strong> {question.rootHint}
        </p>
      )}

      <div className={styles.inputGroup}>
        <label htmlFor={inputId} className={styles.inputLabel}>
          Your answer
        </label>
        <input
          id={inputId}
          type="text"
          className={styles.textInput}
          value={displayValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Type the missing word"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          disabled={isSubmitted}
        />
      </div>

      {!isSubmitted && (
        <button
          type="submit"
          className={styles.submitButton}
          disabled={!inputValue.trim()}
        >
          Submit Answer
        </button>
      )}
    </form>
  );
}
