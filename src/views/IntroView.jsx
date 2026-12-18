import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './IntroView.module.css';

function ConceptCard({ badgeLabel, section, isPrefix }) {
  return (
    <article className={styles.conceptCard}>
      <div className={styles.conceptHeader}>
        <StatusBadge tone="info">{badgeLabel}</StatusBadge>
        <h2 className={styles.cardHeading}>{section.title}</h2>
      </div>

      <p className={styles.definition}>{section.definition}</p>
      <p className={styles.explanation}>{section.explanation}</p>

      <h3 className={styles.examplesTitle}>Examples</h3>
      <ul className={styles.exampleList}>
        {section.examples.map((ex) => (
          <li key={`${ex.rootWord}-${ex.resultingWord}`} className={styles.exampleItem}>
            <div className={styles.formulaRow}>
              {isPrefix ? (
                <>
                  <span className={styles.affixChip}>{ex.affix}</span>
                  <span aria-hidden="true">+</span>
                  <span className={styles.rootChip}>{ex.rootWord}</span>
                </>
              ) : (
                <>
                  <span className={styles.rootChip}>{ex.rootWord}</span>
                  <span aria-hidden="true">+</span>
                  <span className={styles.affixChip}>{ex.affix}</span>
                </>
              )}
              <span aria-hidden="true">→</span>
              <strong className={styles.resultWord}>{ex.resultingWord}</strong>
            </div>
            {ex.meaning && (
              <p className={styles.exampleMeaning}>Meaning: {ex.meaning}</p>
            )}
          </li>
        ))}
      </ul>
    </article>
  );
}

export default function IntroView({ practical, onContinue }) {
  const { intro } = practical;

  return (
    <div className={styles.page}>
      <section className={styles.headerCard}>
        <p className={styles.kicker}>
          Practical {practical.number} · {practical.subjectCode}
        </p>
        <h1 className={styles.title}>{practical.title}</h1>
        <p className={styles.lead}>{intro.rootWordExplanation}</p>
      </section>

      <div className={styles.conceptGrid}>
        <ConceptCard badgeLabel="Before Root" section={intro.prefix} isPrefix />
        <ConceptCard badgeLabel="After Root" section={intro.suffix} isPrefix={false} />
      </div>

      <section className={styles.instructionsCard} aria-labelledby="instructions-heading">
        <h2 id="instructions-heading" className={styles.cardHeading}>
          How to Complete This Practical
        </h2>
        <ol className={styles.instructionList}>
          {intro.learningInstructions.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      </section>

      <div className={styles.footerActions}>
        <button
          type="button"
          className={styles.primaryButton}
          onClick={onContinue}
        >
          Explore Root Words
        </button>
      </div>
    </div>
  );
}
