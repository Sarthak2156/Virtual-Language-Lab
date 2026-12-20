import { useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import styles from './StudentDashboardView.module.css';

const SUBJECTS = [
  { code: 'all', label: 'All Subjects' },
  { code: '7G502', label: '7G502 · Communication Skills (English)' },
  { code: '7G602', label: '7G602 · Professional Communication' },
];

function getPracticalStatusInfo(attempt, evaluationType, resubmissionEnabled) {
  if (resubmissionEnabled) {
    return { label: 'Resubmission Available', tone: 'info' };
  }
  if (!attempt) {
    return { label: 'Not Started', tone: 'neutral' };
  }
  if (attempt.status === 'evaluated') {
    return { label: 'Evaluated', tone: 'success' };
  }
  if (attempt.status === 'submitted') {
    return evaluationType === 'automatic'
      ? { label: 'Submitted · Completed', tone: 'success' }
      : { label: 'Submitted · Pending Evaluation', tone: 'info' };
  }
  return { label: 'In Progress', tone: 'info' };
}

function getEvaluationStatusText(attempt, evaluationType, resubmissionEnabled) {
  if (resubmissionEnabled) {
    return 'Teacher enabled resubmission';
  }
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
    ? 'Auto-scored (Submitted)'
    : 'Awaiting teacher evaluation';
}

export default function StudentDashboardView({
  profile,
  allocation = { batch: null, teachers: [] },
  practicals,
  attempts = [],
  publishedEvaluations = [],
  resubmissionPermissions = [],
  localSavedAttempt = null,
  cloudSavedAttempt = null,
  isLoading = false,
  syncError = '',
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

  const submittedCount = practicalList.filter((p) => {
    const a = latestByPracticalId[p.id];
    return a && (a.status === 'submitted' || a.status === 'evaluated');
  }).length;

  const evaluatedCount = practicalList.filter((p) => {
    const a = latestByPracticalId[p.id];
    return a && a.status === 'evaluated';
  }).length;

  const pendingCount = Math.max(0, practicalList.length - submittedCount);

  const teacherNames =
    allocation?.teachers?.length > 0
      ? allocation.teachers.map((t) => t.full_name || t.email).join(', ')
      : 'Not assigned yet';

  const filteredPracticals =
    selectedSubject === 'all'
      ? practicalList
      : practicalList.filter((p) => p.subject_code === selectedSubject);

  return (
    <div className={styles.page}>
      {/* Compact Student Strip (Assignments stay immediately visible above the fold) */}
      <section className={styles.compactBanner} aria-labelledby="student-welcome-heading">
        <div className={styles.bannerTop}>
          <div>
            <h1 id="student-welcome-heading" className={styles.title}>
              Welcome, {profile?.full_name || profile?.email || 'Student'}
            </h1>
            <p className={styles.compactMeta}>
              <span>
                <strong>Enrollment:</strong> {profile?.roll_number || '—'}
              </span>
              <span>·</span>
              <span>
                <strong>Branch:</strong> {profile?.department || '—'}
              </span>
              <span>·</span>
              <span>
                <strong>Batch:</strong> {allocation?.batch?.name || 'Unassigned'}
              </span>
              <span>·</span>
              <span>
                <strong>Teacher:</strong> {teacherNames}
              </span>
            </p>
          </div>
          <div className={styles.progressBadge}>
            <span className={styles.progressNum}>
              {submittedCount} / {practicalList.length}
            </span>
            <span className={styles.progressLabel}>Submitted</span>
          </div>
        </div>
      </section>

      {syncError && (
        <div className={styles.warningBanner} role="alert">
          <strong>Notice:</strong> {syncError}
        </div>
      )}

      {/* Compact Assignment Progress Summary */}
      <section aria-label="Assignment progress summary" className={styles.statsGrid}>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Total Practicals</span>
          <strong className={styles.statValue}>{practicalList.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Pending</span>
          <strong className={styles.statValue}>{pendingCount}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Submitted</span>
          <strong className={styles.statValue}>{submittedCount}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Evaluated</span>
          <strong className={styles.statValue}>{evaluatedCount}</strong>
        </div>
      </section>

      {/* Main Focus: Practicals & Assignments */}
      <section aria-labelledby="practicals-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="practicals-heading" className={styles.sectionHeading}>
            Practical Assignments
          </h2>
          {isLoading && <span className={styles.loadingText}>Syncing...</span>}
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
            const resubPermission = resubmissionPermissions.find(
              (rp) => rp.practical_id === practical.id && rp.is_enabled === true,
            );
            const resubmissionEnabled = Boolean(resubPermission);

            const statusInfo = getPracticalStatusInfo(
              latestAttempt,
              practical.evaluation_type,
              resubmissionEnabled,
            );

            const isSubmittedOrEvaluated =
              latestAttempt &&
              (latestAttempt.status === 'submitted' ||
                latestAttempt.status === 'evaluated');

            const activeResume = isPractical3
              ? cloudSavedAttempt && cloudSavedAttempt.stage !== 'landing'
                ? cloudSavedAttempt
                : localSavedAttempt &&
                    localSavedAttempt.activePracticalId === 'practical-3' &&
                    localSavedAttempt.stage !== 'landing'
                  ? localSavedAttempt
                  : null
              : null;

            const progressPercent = latestAttempt
              ? isSubmittedOrEvaluated
                ? 100
                : Math.min(90, Math.round(latestAttempt.percentage ?? 0))
              : 0;

            return (
              <article key={practical.id} className={styles.card}>
                <div className={styles.metaGroup}>
                  <span className={styles.courseTag}>
                    {practical.subject_name} · Course Code {practical.subject_code}
                  </span>
                  <StatusBadge tone={statusInfo.tone}>{statusInfo.label}</StatusBadge>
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
                        ? latestAttempt.teacher_marks != null
                          ? `${Number(latestAttempt.teacher_marks)} / ${Number(latestAttempt.max_marks || practical.max_marks)} (${Math.round(Number(latestAttempt.percentage ?? 0))}%)`
                          : `${Number(latestAttempt.auto_score)} / ${Number(latestAttempt.auto_max_score || practical.max_marks)} (${Math.round(Number(latestAttempt.percentage ?? 0))}%)`
                        : latestAttempt?.teacher_marks != null
                          ? `${Number(latestAttempt.teacher_marks)} / ${Number(practical.max_marks)} (${Math.round(Number(latestAttempt.percentage ?? 0))}%)`
                          : '—'}
                    </strong>
                  </div>
                  <div>
                    <span className={styles.detailLabel}>Evaluation Status</span>
                    <strong className={styles.detailValue}>
                      {getEvaluationStatusText(
                        latestAttempt,
                        practical.evaluation_type,
                        resubmissionEnabled,
                      )}
                    </strong>
                  </div>
                </div>

                {latestAttempt && (
                  <div className={styles.progressBlock}>
                    <div className={styles.progressMeta}>
                      <span>Progress (Attempt #{latestAttempt.attempt_number})</span>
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

                {resubmissionEnabled && resubPermission?.reason && (
                  <div className={styles.feedbackBox}>
                    <strong>Resubmission Note:</strong> {resubPermission.reason}
                  </div>
                )}

                {isPractical3 ? (
                  <div className={styles.actions}>
                    {!latestAttempt && !activeResume && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => onStartPractical(practical.id)}
                      >
                        Start Practical
                      </button>
                    )}

                    {!isSubmittedOrEvaluated && activeResume && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => onResumePractical(activeResume)}
                      >
                        Resume Practical
                      </button>
                    )}

                    {isSubmittedOrEvaluated && activeResume && (
                      <button
                        type="button"
                        className={
                          resubmissionEnabled ? styles.secondaryButton : styles.primaryButton
                        }
                        onClick={() => onResumePractical(activeResume)}
                      >
                        View Last Result
                      </button>
                    )}

                    {isSubmittedOrEvaluated && resubmissionEnabled && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => onStartPractical(practical.id)}
                      >
                        Start Resubmission
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={styles.actions}>
                    {(!isSubmittedOrEvaluated || !latestAttempt) && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() =>
                          onOpenPractical8 && onOpenPractical8(latestAttempt, false)
                        }
                      >
                        {!latestAttempt ? 'Start Practical' : 'Continue Email Drafts'}
                      </button>
                    )}

                    {isSubmittedOrEvaluated && (
                      <button
                        type="button"
                        className={
                          resubmissionEnabled ? styles.secondaryButton : styles.primaryButton
                        }
                        onClick={() =>
                          onOpenPractical8 && onOpenPractical8(latestAttempt, false)
                        }
                      >
                        {latestAttempt.status === 'evaluated'
                          ? 'View Marks & Feedback'
                          : 'View Submission'}
                      </button>
                    )}

                    {isSubmittedOrEvaluated && resubmissionEnabled && (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() =>
                          onOpenPractical8 && onOpenPractical8(latestAttempt, true)
                        }
                      >
                        Start Resubmission
                      </button>
                    )}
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
          Submission History &amp; Teacher Feedback
        </h2>

        {attempts.length === 0 ? (
          <p className={styles.emptyText}>
            No practical attempts recorded yet. Start Practical 3 or Practical 8 above.
          </p>
        ) : (
          <ul className={styles.historyList}>
            {attempts.map((attempt) => {
              const prac = practicalList.find((p) => p.id === attempt.practical_id);
              const evalType = prac?.evaluation_type ?? 'automatic';
              const badge = getPracticalStatusInfo(attempt, evalType, false);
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
                        {getEvaluationStatusText(attempt, evalType, false)}
                      </p>
                    </div>
                    <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                  </div>

                  <p className={styles.historyScore}>
                    Score:{' '}
                    <strong>
                      {attempt.teacher_marks != null
                        ? `${Number(attempt.teacher_marks)} / ${Number(attempt.max_marks || prac?.max_marks || 20)}`
                        : evalType === 'automatic'
                          ? `${Number(attempt.auto_score)} / ${Number(attempt.auto_max_score || prac?.max_marks || 16)}`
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
    </div>
  );
}
