import styles from './Activity.module.css';

const LETTERS = ['A', 'B', 'C', 'D'];

export default function OptionList({
  label,
  options,
  selectedValue,
  correctAnswer,
  isSubmitted,
  onSelect,
}) {
  return (
    <div className={styles.optionList} role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const isSelected = selectedValue === option;
        const isCorrectOption = isSubmitted && option === correctAnswer;
        const isWrongSelected = isSubmitted && isSelected && option !== correctAnswer;

        let stateClass = '';
        if (isCorrectOption) {
          stateClass = styles.optionCorrect;
        } else if (isWrongSelected) {
          stateClass = styles.optionIncorrect;
        } else if (isSelected) {
          stateClass = styles.optionSelected;
        }

        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={isSubmitted}
            className={`${styles.optionButton} ${stateClass}`}
            onClick={() => onSelect(option)}
          >
            <span className={styles.optionLeft}>
              <span className={styles.optionLetter} aria-hidden="true">
                {LETTERS[index] ?? index + 1}
              </span>
              <span>{option}</span>
            </span>

            {isCorrectOption && (
              <span className={styles.statusMark} aria-label="Correct option">
                ✓
              </span>
            )}
            {isWrongSelected && (
              <span className={styles.statusMark} aria-label="Incorrect selection">
                ✕
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
