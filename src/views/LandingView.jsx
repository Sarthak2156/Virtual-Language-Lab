import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './LandingView.module.css';

export default function LandingView({
  practicals,
  savedAttempt,
  onStartPractical,
  onResumePractical,
}) {
  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <StatusBadge tone="info">Government Polytechnic, Chhatrapati Sambhajinagar</StatusBadge>
        <h1 className={styles.title}>Virtual Language Lab</h1>
        <p className={styles.subtitle}>
          Interactive, mobile-first English vocabulary and communication practice
          designed to match your prescribed diploma syllabus.
        </p>
      </section>

      <section aria-labelledby="catalogue-heading" className={styles.section}>
        <h2 id="catalogue-heading" className={styles.sectionHeading}>
          Available Practical
        </h2>

        <div className={styles.cardList}>
          {practicals.length === 0 ? (
            <p className={styles.cardDesc}>No practicals are available right now.</p>
          ) : (
            practicals.map((practical) => {
            const isActive = practical.status === 'active';
            const canResume =
              isActive &&
              savedAttempt &&
              savedAttempt.activePracticalId === practical.id &&
              savedAttempt.stage !== 'landing';

            return (
              <article key={practical.id} className={styles.card}>
                <div className={styles.cardTop}>
                  <div className={styles.metaGroup}>
                    <span className={styles.courseTag}>
                      {practical.subjectName} · Course Code {practical.subjectCode}
                    </span>
                    <StatusBadge tone={isActive ? 'success' : 'neutral'}>
                      {isActive ? 'Available Now' : 'Coming Soon'}
                    </StatusBadge>
                  </div>

                  <p className={styles.practicalNumber}>
                    Practical {practical.number}
                  </p>
                  <h3 className={styles.cardTitle}>{practical.title}</h3>
                  <p className={styles.cardDesc}>{practical.shortDescription}</p>
                </div>

                <ul className={styles.highlights}>
                  <li>Prefix, suffix &amp; root word introduction</li>
                  <li>4 interactive exercise types with instant feedback</li>
                  <li>Mandatory 20-word assignment with meanings &amp; examples</li>
                  <li>Automatic score summary &amp; incorrect answer review</li>
                </ul>

                <div className={styles.actions}>
                  {canResume && (
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={onResumePractical}
                    >
                      Resume Practical
                    </button>
                  )}

                  {isActive && (
                    <button
                      type="button"
                      className={canResume ? styles.secondaryButton : styles.primaryButton}
                      onClick={() => onStartPractical(practical.id)}
                    >
                      {canResume ? 'Start Fresh' : 'Start Practical'}
                    </button>
                  )}
                </div>
              </article>
            );
          })
          )}
        </div>
      </section>
    </div>
  );
}
