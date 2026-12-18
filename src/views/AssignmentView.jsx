import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './AssignmentView.module.css';

export default function AssignmentView({ assignment, onComplete }) {
  const [filter, setFilter] = useState('all');

  const prefixCount = assignment.filter((w) => w.affixType === 'prefix').length;
  const suffixCount = assignment.filter((w) => w.affixType === 'suffix').length;

  const visibleEntries =
    filter === 'all'
      ? assignment
      : assignment.filter((w) => w.affixType === filter);

  return (
    <div className={styles.page}>
      <section className={styles.headerCard}>
        <StatusBadge tone="info">Mandatory Syllabus Reference</StatusBadge>
        <h1 className={styles.title}>
          20-Word Practical Assignment ({assignment.length} Words)
        </h1>
        <p className={styles.subtitle}>
          Review all {assignment.length} prefix and suffix words with their root
          words, meanings, and example sentences. Reading this assignment does
          not change your quiz score.
        </p>

        <div className={styles.filterBar} role="group" aria-label="Filter assignment words">
          <button
            type="button"
            className={`${styles.filterButton} ${
              filter === 'all' ? styles.filterActive : ''
            }`}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            All ({assignment.length})
          </button>
          <button
            type="button"
            className={`${styles.filterButton} ${
              filter === 'prefix' ? styles.filterActive : ''
            }`}
            aria-pressed={filter === 'prefix'}
            onClick={() => setFilter('prefix')}
          >
            Prefixes ({prefixCount})
          </button>
          <button
            type="button"
            className={`${styles.filterButton} ${
              filter === 'suffix' ? styles.filterActive : ''
            }`}
            aria-pressed={filter === 'suffix'}
            onClick={() => setFilter('suffix')}
          >
            Suffixes ({suffixCount})
          </button>
        </div>
      </section>

      {visibleEntries.length === 0 ? (
        <div className={styles.wordCard}>
          <p className={styles.subtitle}>No assignment words match this filter.</p>
        </div>
      ) : (
        <>
          {/* Mobile stacked card list */}
          <div className={styles.mobileCards}>
        {visibleEntries.map((entry) => (
          <article key={entry.id} className={styles.wordCard}>
            <div className={styles.wordCardHeader}>
              <span className={styles.serial}>#{entry.serialNo}</span>
              <StatusBadge tone="neutral">
                {entry.affixType === 'prefix' ? 'Prefix' : 'Suffix'}: {entry.affix}
              </StatusBadge>
            </div>

            <div className={styles.wordPair}>
              <div>
                <span className={styles.metaLabel}>Root Word</span>
                <p className={styles.rootWord}>{entry.rootWord}</p>
                <p className={styles.meaning}>{entry.rootMeaning}</p>
              </div>
              <div>
                <span className={styles.metaLabel}>Formed Word</span>
                <p className={styles.formedWord}>{entry.formedWord}</p>
                <p className={styles.meaning}>{entry.formedMeaning}</p>
              </div>
            </div>

            <p className={styles.example}>
              <strong>Example:</strong> {entry.exampleSentence}
            </p>
          </article>
        ))}
      </div>

      {/* Tablet/desktop structured table */}
      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Root Word &amp; Meaning</th>
              <th scope="col">Affix</th>
              <th scope="col">Formed Word &amp; Meaning</th>
              <th scope="col">Example Sentence</th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.serialNo}</td>
                <td>
                  <strong>{entry.rootWord}</strong>
                  <div className={styles.tableSub}>{entry.rootMeaning}</div>
                </td>
                <td>
                  <span className={styles.affixCode}>{entry.affix}</span>
                  <div className={styles.tableSub}>{entry.affixType}</div>
                </td>
                <td>
                  <strong className={styles.formedWord}>{entry.formedWord}</strong>
                  <div className={styles.tableSub}>{entry.formedMeaning}</div>
                </td>
                <td>{entry.exampleSentence}</td>
              </tr>
            ))}
            </tbody>
          </table>
          </div>
        </>
      )}

      <div className={styles.footerActions}>
        <button type="button" className={styles.primaryButton} onClick={onComplete}>
          Finish Practical &amp; View Result
        </button>
      </div>
    </div>
  );
}
