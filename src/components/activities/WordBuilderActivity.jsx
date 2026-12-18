import { useState } from 'react';
import { buildWordFromAffix } from '../../engine/validation.js';
import styles from './Activity.module.css';

export default function WordBuilderActivity({ question, submittedRecord, onSubmit }) {
  const [selectedAffix, setSelectedAffix] = useState('');
  const isSubmitted = Boolean(submittedRecord);

  const activeAffix = isSubmitted
    ? (submittedRecord.rawInput ?? submittedRecord.submittedValue.split(' ')[0])
    : selectedAffix;

  const previewWord = buildWordFromAffix(
    question.rootWord,
    activeAffix,
    question.affixType,
  );

  function handleSubmit(event) {
    event.preventDefault();
    if (!selectedAffix || isSubmitted) {
      return;
    }
    onSubmit(selectedAffix);
  }

  return (
    <form className={styles.card} onSubmit={handleSubmit}>
      <h2 className={styles.prompt}>{question.prompt}</h2>

      <div className={styles.rootBox}>
        <span className={styles.metaLabel}>Root Word</span>
        <strong className={styles.rootWord}>{question.rootWord}</strong>
        <p className={styles.rootMeaning}>Meaning: {question.rootMeaning}</p>
      </div>

      <div className={styles.previewBox} aria-live="polite">
        <div className={styles.previewFormula}>
          {question.affixType === 'prefix' ? (
            <>
              <span className={styles.previewSlot}>{activeAffix || '___'}</span>
              <span aria-hidden="true">+</span>
              <span>{question.rootWord}</span>
            </>
          ) : (
            <>
              <span>{question.rootWord}</span>
              <span aria-hidden="true">+</span>
              <span className={styles.previewSlot}>{activeAffix || '___'}</span>
            </>
          )}
        </div>
        <p className={styles.previewResult}>
          Resulting word:{' '}
          <strong>{previewWord || 'Select a prefix or suffix below'}</strong>
        </p>
      </div>

      <div
        className={styles.chipGrid}
        role="radiogroup"
        aria-label={`Choose a ${question.affixType}`}
      >
        {question.affixOptions.map((affix) => {
          const isSelected = activeAffix === affix;
          const isCorrectChoice = isSubmitted && affix === question.correctAffix;
          const isWrongChoice =
            isSubmitted && isSelected && affix !== question.correctAffix;

          let chipClass = '';
          if (isCorrectChoice) {
            chipClass = styles.chipCorrect;
          } else if (isWrongChoice) {
            chipClass = styles.chipIncorrect;
          } else if (isSelected) {
            chipClass = styles.chipSelected;
          }

          return (
            <button
              key={affix}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isSubmitted}
              className={`${styles.chipButton} ${chipClass}`}
              onClick={() => setSelectedAffix(affix)}
            >
              {affix}
            </button>
          );
        })}
      </div>

      {!isSubmitted && (
        <button
          type="submit"
          className={styles.submitButton}
          disabled={!selectedAffix}
        >
          Submit Word
        </button>
      )}
    </form>
  );
}
