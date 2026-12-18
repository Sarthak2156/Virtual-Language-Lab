import { useState } from 'react';
import OptionList from './OptionList.jsx';
import styles from './Activity.module.css';

export default function SentenceCompletionActivity({
  question,
  submittedRecord,
  onSubmit,
}) {
  const [selectedWord, setSelectedWord] = useState('');
  const isSubmitted = Boolean(submittedRecord);
  const currentSelection = isSubmitted ? submittedRecord.submittedValue : selectedWord;

  function handleSubmit(event) {
    event.preventDefault();
    if (!selectedWord || isSubmitted) {
      return;
    }
    onSubmit(selectedWord);
  }

  return (
    <form className={styles.card} onSubmit={handleSubmit}>
      <h2 className={styles.prompt}>{question.prompt}</h2>

      <div className={styles.sentenceBox}>
        <span>{question.sentenceBeforeBlank}</span>
        <span className={styles.inlineBlank}>
          {currentSelection || '________'}
        </span>
        <span>{question.sentenceAfterBlank}</span>
      </div>

      <OptionList
        label="Sentence completion options"
        options={question.options}
        selectedValue={currentSelection}
        correctAnswer={question.correctAnswer}
        isSubmitted={isSubmitted}
        onSelect={setSelectedWord}
      />

      {!isSubmitted && (
        <button
          type="submit"
          className={styles.submitButton}
          disabled={!selectedWord}
        >
          Submit Answer
        </button>
      )}
    </form>
  );
}
