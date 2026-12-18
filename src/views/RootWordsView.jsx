import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './RootWordsView.module.css';

const FILTERS = [
  { id: 'all', label: 'All Words' },
  { id: 'prefix', label: 'Prefixes' },
  { id: 'suffix', label: 'Suffixes' },
];

export default function RootWordsView({ rootWords, onBack, onContinue }) {
  const [filter, setFilter] = useState('all');

  const visibleWords =
    filter === 'all'
      ? rootWords
      : rootWords.filter((item) => item.affixType === filter);

  return (
    <div className={styles.page}>
      <section className={styles.headerCard}>
        <h1 className={styles.title}>Root Words &amp; Meanings</h1>
        <p className={styles.subtitle}>
          Study how adding a prefix or suffix transforms each root word before
          starting the interactive practice.
        </p>

        <div className={styles.filterBar} role="group" aria-label="Filter root words">
          {FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`${styles.filterButton} ${
                filter === tab.id ? styles.filterActive : ''
              }`}
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      <div className={styles.grid}>
        {visibleWords.length === 0 ? (
          <p className={styles.meaning}>No root words available for this filter.</p>
        ) : (
          visibleWords.map((entry) => (
          <article key={entry.id} className={styles.card}>
            <div className={styles.cardTop}>
              <div>
                <span className={styles.label}>Root Word</span>
                <h2 className={styles.rootTitle}>{entry.rootWord}</h2>
                <p className={styles.meaning}>{entry.rootMeaning}</p>
              </div>
              <StatusBadge tone="info">
                {entry.affixType === 'prefix' ? 'Prefix' : 'Suffix'}: {entry.affix}
              </StatusBadge>
            </div>

            <div className={styles.resultBox}>
              <span className={styles.label}>Formed Word</span>
              <p className={styles.formedWord}>{entry.resultingWord}</p>
              <p className={styles.meaning}>{entry.resultingMeaning}</p>
              {entry.exampleSentence && (
                <p className={styles.example}>
                  <strong>Example:</strong> {entry.exampleSentence}
                </p>
              )}
            </div>
          </article>
        ))
        )}
      </div>

      <div className={styles.footerActions}>
        <button type="button" className={styles.secondaryButton} onClick={onBack}>
          Back to Introduction
        </button>
        <button type="button" className={styles.primaryButton} onClick={onContinue}>
          Start Interactive Practice
        </button>
      </div>
    </div>
  );
}
