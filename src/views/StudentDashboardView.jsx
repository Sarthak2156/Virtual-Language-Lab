import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './StudentDashboardView.module.css';

const SUBJECTS = [
  { code: 'all', label: 'All Subjects' },
  { code: '7G502', label: '7G502 · Communication Skills (English)' },
  { code: '7G602', label: '7G602 · Professional Communication' },
];

function getAttemptStatusLabel(attempt, evaluationType) {
  if (!attempt) {
    return { label: 'Not Started', tone: 'neutral' };
  }
  if (attempt.status === 'evaluated') {
    return { label: 'Evaluated', tone: 'success' };
  }
  if (attempt.status === 'submitted') {
    return evaluationType === 'automatic'
      ? { label: 'Completed', tone: 'success' }
      : { label: 'Submitted · Pending Review', tone: 'info' };
  }
  return { label: 'In Progress', tone: 'info' };
}

function getEvaluationStatusText(attempt, evaluationType) {
  if (!attempt) {
    return 'Not attempted yet';
  }
  if (attempt.status === 'in_progress') {
    return 'Attempt in progress';
  }
  if (attempt.status === 'evaluated') {
    return 'Evaluated by teacher';
  }
  return evaluationType === 'automatic'
    ? 'Auto-scored (Complete)'
    : 'Awaiting teacher evaluation';
}

export default function StudentDashboardView({
  profile,
  practicals,
  attempts = [],
  publishedEvaluations = [],
  localSavedAttempt = null,
  cloudSavedAttempt = null,
  isLoading = false,
  syncError = '',
  onOpenProfile,
  onStartPractical,
  onResumePractical,
  onOpenPractical8,
}) {
  const [selectedSubject, setSelectedSubject] = useState('all');

  const practicalList =
    practicals.length > 0
      ? practicals
      : [
          {
            id: 'practical-3',
            practical_number: 3,
            subject_code: '7G502',
            subject_name: 'Communication Skills (English)',
            title: 'Formulate 20 Words Using Prefix and Suffix',
            description:
              'Learn how prefixes and suffixes change root words, practice across four interactive exercise types, and review the 20-word assignment.',
            evaluation_type: 'automatic',
            max_marks: 16,
          },
          {
            id: 'practical-8',
            practical_number: 8,
            subject_code: '7G602',
            subject_name: 'Professional Communication',
            title: 'Draft an E-mail Correctly',
            description:
              'Write four formal workplace emails applying professional email structure, ethics, and etiquette for teacher rubric evaluation.',
            evaluation_type: 'teacher_rubric',
            max_marks: 20,
          },
        ];

  const latestByPracticalId = {};
  for (const attempt of attempts) {
    if (!latestByPracticalId[attempt.practical_id]) {
      latestByPracticalId[attempt.practical_id] = attempt;
    }
  }

  const completedCount = practicalList.filter((p) => {
    const a = latestByPracticalId[p.id];
    return a && (a.status === 'submitted' || a.status === 'evaluated');
  }).length;

  const attemptedCount = Object.keys(latestByPracticalId).length;
  const pendingCount = Math.max(0, practicalList.length - completedCount);
  const latestP3 = latestByPracticalId['practical-3'] ?? null;

  const filteredPracticals =
    selectedSubject === 'all'
      ? practicalList
      : practicalList.filter((p) => p.subject_code === selectedSubject);

  return (
    <div className={styles.page}>
      {/* Student Profile Summary Card */}
      <section className={styles.heroCard} aria-labelledby="student-welcome-heading">
        <div className={styles.heroTop}>
          <div>
            <StatusBadge tone="info">Student Portal</StatusBadge>
            <h1 id="student-welcome-heading" className={styles.title}>
              Welcome, {profile?.full_name || profile?.email || 'Student'}
            </h1>
            <p className={styles.subtitle}>
              Track your syllabus practicals, progress, automatic scores, and
              teacher feedback.
            </p>
          </div>
          {onOpenProfile && (
            <button
              type="button"
              className={styles.outlineButton}
              onClick={onOpenProfile}
            >
              Edit Profile
            </button>
          )}
        </div>

        <dl className={styles.profileMeta}>
          <div>
            <dt>Email</dt>
            <dd>{profile?.email || '—'}</dd>
          </div>
          <div>
            <dt>Roll No.</dt>
            <dd>{profile?.roll_number || 'Not set'}</dd>
          </div>
          <div>
            <dt>Department</dt>
            <dd>{profile?.department || 'Not set'}</dd>
          </div>
          <div>
            <dt>Semester</dt>
            <dd>{profile?.semester || 'Not set'}</dd>
          </div>
        </dl>
      </section>

      {syncError && (
        <div className={styles.warningBanner} role="alert">
          <strong>Sync Notice:</strong> {syncError}
        </div>
      )}

      {/* Progress & Score Overview Tiles */}
      <section aria-label="Practical summary metrics" className={styles.statsGrid}>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Available Practicals</span>
          <strong className={styles.statValue}>{practicalList.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Attempted</span>
          <strong className={styles.statValue}>{attemptedCount}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Completed</span>
          <strong className={styles.statValue}>{completedCount}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Pending</span>
          <strong className={styles.statValue}>{pendingCount}</strong>
        </div>
      </section>

      {/* Subjects & Practical Cards */}
      <section aria-labelledby="practicals-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="practicals-heading" className={styles.sectionHeading}>
            Subjects &amp; Practical Activities
          </h2>
          {isLoading && <span className={styles.loadingText}>Syncing with Supabase...</span>}
        </div>

        <div className={styles.filterBar} role="group" aria-label="Filter by subject">
          {SUBJECTS.map((subj) => (
            <button
              key={subj.code}
              type="button"
              className={`${styles.filterButton} ${
                selectedSubject === subj.code ? styles.filterActive : ''
              }`}
              aria-pressed={selectedSubject === subj.code}
              onClick={() => setSelectedSubject(subj.code)}
            >
              {subj.label}
            </button>
          ))}
        </div>

        <div className={styles.cardList}>
          {filteredPracticals.map((practical) => {
            const isPractical3 = practical.id === 'practical-3';
            const latestAttempt = latestByPracticalId[practical.id] ?? null;
            const statusInfo = getAttemptStatusLabel(
              latestAttempt,
              practical.evaluation_type,
            );

            // Check resumable state for Practical 3 (cloud first, then local fallback)
            const activeResume = isPractical3
              ? cloudSavedAttempt && cloudSavedAttempt.stage !== 'landing'
                ? cloudSavedAttempt
                : localSavedAttempt &&
                    localSavedAttempt.activePracticalId === 'practical-3' &&
                    localSavedAttempt.stage !== 'landing'
                  ? localSavedAttempt
                  : null
              : null;

            const isCompleted =
              latestAttempt &&
              (latestAttempt.status === 'submitted' ||
                latestAttempt.status === 'evaluated');

            const progressPercent = latestAttempt
              ? isCompleted
                ? 100
                : Math.min(90, Math.round(latestAttempt.percentage ?? 0))
              : 0;

            return (
              <article key={practical.id} className={styles.card}>
                <div className={styles.metaGroup}>
                  <span className={styles.courseTag}>
                    {practical.subject_name} · Course Code {practical.subject_code}
                  </span>
                  <StatusBadge tone={statusInfo.tone}>
                    {statusInfo.label}
                  </StatusBadge>
                </div>

                <p className={styles.practicalNumber}>
                  Practical {practical.practical_number}
                </p>
                <h3 className={styles.cardTitle}>{practical.title}</h3>
                <p className={styles.cardDesc}>{practical.description}</p>

                <div className={styles.detailStrip}>
                  <div>
                    <span className={styles.detailLabel}>Score</span>
                    <strong className={styles.detailValue}>
                      {latestAttempt && isPractical3
                        ? `${Number(latestAttempt.auto_score)} / ${Number(latestAttempt.auto_max_score || practical.max_marks)} (${Math.round(Number(latestAttempt.percentage ?? 0))}%)`
                        : latestAttempt?.teacher_marks != null
                          ? `${Number(latestAttempt.teacher_marks)} / ${Number(practical.max_marks)} (${Math.round(Number(latestAttempt.percentage ?? 0))}%)`
                          : '—'}
                    </strong>
                  </div>
                  <div>
                    <span className={styles.detailLabel}>Evaluation Status</span>
                    <strong className={styles.detailValue}>
                      {getEvaluationStatusText(latestAttempt, practical.evaluation_type)}
                    </strong>
                  </div>
                </div>

                {latestAttempt && (
                  <div className={styles.progressBlock}>
                    <div className={styles.progressMeta}>
                      <span>Progress</span>
                      <span>{progressPercent}%</span>
                    </div>
                    <div className={styles.progressTrack}>
                      <div
                        className={styles.progressFill}
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                )}

                {latestAttempt?.teacher_feedback && (
                  <div className={styles.feedbackBox}>
                    <strong>Teacher Feedback:</strong> {latestAttempt.teacher_feedback}
                  </div>
                )}

                {isPractical3 ? (
                  <div className={styles.actions}>
                    {activeResume && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => onResumePractical(activeResume)}
                      >
                        {isCompleted ? 'View Last Result' : 'Resume Practical'}
                      </button>
                    )}

                    <button
                      type="button"
                      className={activeResume ? styles.secondaryButton : styles.primaryButton}
                      onClick={() => onStartPractical(practical.id)}
                    >
                      {activeResume
                        ? isCompleted
                          ? 'Retry Practical'
                          : 'Start Fresh'
                        : 'Start Practical'}
                    </button>
                  </div>
                ) : (
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() =>
                        onOpenPractical8 && onOpenPractical8(latestAttempt)
                      }
                    >
                      {!latestAttempt
                        ? 'Start Practical'
                        : latestAttempt.status === 'evaluated'
                          ? 'View Marks & Feedback'
                          : latestAttempt.status === 'submitted'
                            ? 'View Submission'
                            : 'Continue Email Drafts'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Attempt History & Teacher Feedback */}
      <section aria-labelledby="history-heading" className={styles.historyCard}>
        <h2 id="history-heading" className={styles.sectionHeading}>
          Attempt History &amp; Teacher Feedback
        </h2>

        {attempts.length === 0 ? (
          <p className={styles.emptyText}>
            No practical attempts recorded yet. Start Practical 3 above to save
            your progress and score to your student profile.
          </p>
        ) : (
          <ul className={styles.historyList}>
            {attempts.map((attempt) => {
              const prac = practicalList.find((p) => p.id === attempt.practical_id);
              const evalType = prac?.evaluation_type ?? 'automatic';
              const badge = getAttemptStatusLabel(attempt, evalType);
              const relatedEvals = publishedEvaluations.filter(
                (ev) => ev.attempt_id === attempt.id,
              );

              return (
                <li key={attempt.id} className={styles.historyItem}>
                  <div className={styles.historyTop}>
                    <div>
                      <strong>
                        {prac
                          ? `Practical ${prac.practical_number}: ${prac.title}`
                          : attempt.practical_id}
                      </strong>
                      <p className={styles.historyMeta}>
                        Attempt #{attempt.attempt_number} ·{' '}
                        {getEvaluationStatusText(attempt, evalType)}
                      </p>
                    </div>
                    <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                  </div>

                  <p className={styles.historyScore}>
                    Score:{' '}
                    <strong>
                      {evalType === 'automatic'
                        ? `${Number(attempt.auto_score)} / ${Number(attempt.auto_max_score || prac?.max_marks || 16)}`
                        : attempt.teacher_marks != null
                          ? `${Number(attempt.teacher_marks)} / ${Number(attempt.max_marks || prac?.max_marks || 20)}`
                          : 'Pending teacher evaluation'}
                    </strong>
                    {(evalType === 'automatic' || attempt.teacher_marks != null) &&
                      ` (${Math.round(Number(attempt.percentage ?? 0))}%)`}
                  </p>

                  {attempt.teacher_feedback && (
                    <p className={styles.historyFeedback}>
                      <strong>Teacher Feedback:</strong> {attempt.teacher_feedback}
                    </p>
                  )}

                  {relatedEvals.length > 0 && (
                    <ul className={styles.evalSubList}>
                      {relatedEvals.map((ev) => (
                        <li key={ev.id}>
                          Marks: {Number(ev.marks_awarded)} / {Number(ev.max_marks)} —{' '}
                          {ev.feedback || 'Evaluated'}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {latestP3 && (
        <p className={styles.footerNote}>
          Latest Practical 3 record synced from Supabase (Attempt #{latestP3.attempt_number}).
        </p>
      )}
    </div>
  );
}
