import { useState } from 'react';
import OptionList from './OptionList.jsx';
import styles from './Activity.module.css';

export default function MultipleChoiceActivity({ question, submittedRecord, onSubmit }) {
  const [selectedOption, setSelectedOption] = useState('');
  const isSubmitted = Boolean(submittedRecord);
  const currentSelection = isSubmitted ? submittedRecord.submittedValue : selectedOption;

  function handleSubmit(event) {
    event.preventDefault();
    if (!selectedOption || isSubmitted) {
      return;
    }
    onSubmit(selectedOption);
  }

  return (
    <form className={styles.card} onSubmit={handleSubmit}>
      <h2 className={styles.prompt}>{question.prompt}</h2>

      <OptionList
        label="Multiple choice options"
        options={question.options}
        selectedValue={currentSelection}
        correctAnswer={question.correctAnswer}
        isSubmitted={isSubmitted}
        onSelect={setSelectedOption}
      />

      {!isSubmitted && (
        <button
          type="submit"
          className={styles.submitButton}
          disabled={!selectedOption}
        >
          Submit Answer
        </button>
      )}
    </form>
  );
}
