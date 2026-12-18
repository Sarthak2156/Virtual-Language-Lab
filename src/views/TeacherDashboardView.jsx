import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import { getPracticalById } from '../content/registry.js';
import {
  fetchTeacherDashboardData,
  updatePracticalRubric,
} from '../services/teacherService.js';
import TeacherReviewView from './TeacherReviewView.jsx';
import styles from './TeacherDashboardView.module.css';

const STATUS_FILTERS = [
  { id: 'all', label: 'All Students' },
  { id: 'pending', label: 'Pending Review' },
  { id: 'reviewed', label: 'Reviewed' },
];

export default function TeacherDashboardView({ profile }) {
  const [data, setData] = useState({
    students: [],
    practicals: [],
    attempts: [],
    submissions: [],
    evaluations: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [isRubricOpen, setIsRubricOpen] = useState(false);
  const [rubricDraft, setRubricDraft] = useState([]);
  const [rubricMsg, setRubricMsg] = useState('');

  const practical8Def = getPracticalById('practical-8');

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      setErrorMsg('');
      const res = await fetchTeacherDashboardData();
      setData(res);
      const p8Row = res.practicals.find((p) => p.id === 'practical-8');
      const criteria =
        Array.isArray(p8Row?.rubric_config) && p8Row.rubric_config.length > 0
          ? p8Row.rubric_config
          : practical8Def?.defaultRubric ?? [];
      setRubricDraft(criteria);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load teacher dashboard data.');
    } finally {
      setIsLoading(false);
    }
  }, [practical8Def]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const p8Row = data.practicals.find((p) => p.id === 'practical-8');
  const activeRubric =
    Array.isArray(p8Row?.rubric_config) && p8Row.rubric_config.length > 0
      ? p8Row.rubric_config
      : practical8Def?.defaultRubric ?? [];

  // Map latest attempt per student & practical
  const getLatestAttempt = (studentId, practicalId) =>
    data.attempts.find(
      (a) => a.student_id === studentId && a.practical_id === practicalId,
    ) ?? null;

  const pendingSubmissionsList = data.attempts.filter(
    (a) => a.practical_id === 'practical-8' && a.status === 'submitted',
  );
  const reviewedSubmissionsList = data.attempts.filter(
    (a) => a.practical_id === 'practical-8' && a.status === 'evaluated',
  );

  if (reviewTarget) {
    const attemptSubmissions = data.submissions.filter(
      (s) => s.attempt_id === reviewTarget.attempt.id,
    );
    const attemptEvaluations = data.evaluations.filter(
      (ev) => ev.attempt_id === reviewTarget.attempt.id,
    );

    return (
      <TeacherReviewView
        student={reviewTarget.student}
        practical8Def={practical8Def}
        rubricCriteria={activeRubric}
        attempt={reviewTarget.attempt}
        submissions={attemptSubmissions}
        evaluations={attemptEvaluations}
        teacherId={profile.id}
        onSaved={loadData}
        onBack={() => setReviewTarget(null)}
      />
    );
  }

  const query = searchQuery.trim().toLowerCase();
  const filteredStudents = data.students.filter((student) => {
    const matchesSearch =
      !query ||
      String(student.full_name ?? '').toLowerCase().includes(query) ||
      String(student.roll_number ?? '').toLowerCase().includes(query) ||
      String(student.email ?? '').toLowerCase().includes(query) ||
      String(student.department ?? '').toLowerCase().includes(query);

    if (!matchesSearch) return false;

    const p8Attempt = getLatestAttempt(student.id, 'practical-8');
    if (statusFilter === 'pending') {
      return p8Attempt?.status === 'submitted';
    }
    if (statusFilter === 'reviewed') {
      return p8Attempt?.status === 'evaluated';
    }
    return true;
  });

  const selectedStudent =
    data.students.find((s) => s.id === selectedStudentId) ?? null;

  async function handleSaveRubric(event) {
    event.preventDefault();
    setRubricMsg('');
    const perEmailMax = rubricDraft.reduce(
      (sum, item) => sum + (Number(item.maxScore) || 0),
      0,
    );
    const totalPracticalMax = perEmailMax * 4;
    try {
      await updatePracticalRubric('practical-8', rubricDraft, totalPracticalMax);
      await loadData();
      setRubricMsg(`Rubric saved (${perEmailMax} marks/email · ${totalPracticalMax} total).`);
    } catch (err) {
      setRubricMsg(err.message || 'Could not update rubric.');
    }
  }

  return (
    <div className={styles.page}>
      <section className={styles.heroCard}>
        <div className={styles.heroTop}>
          <div>
            <StatusBadge tone="info">Faculty Portal</StatusBadge>
            <h1 className={styles.title}>
              Welcome, {profile?.full_name || profile?.email}
            </h1>
            <p className={styles.subtitle}>
              Monitor student practical progress, review Practical 8 formal emails,
              award rubric marks, and publish feedback.
            </p>
          </div>
          <button
            type="button"
            className={styles.outlineButton}
            onClick={() => setIsRubricOpen((prev) => !prev)}
          >
            {isRubricOpen ? 'Hide Rubric Settings' : 'Configure Rubric'}
          </button>
        </div>
      </section>

      {errorMsg && (
        <div className={styles.errorBanner} role="alert">
          <strong>✕ Error:</strong> {errorMsg}
        </div>
      )}

      {/* Metrics Summary */}
      <section className={styles.statsGrid} aria-label="Teacher overview metrics">
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Total Registered Students</span>
          <strong className={styles.statValue}>{data.students.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Pending Submissions</span>
          <strong className={styles.statValue}>{pendingSubmissionsList.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Reviewed Submissions</span>
          <strong className={styles.statValue}>{reviewedSubmissionsList.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Active Practicals</span>
          <strong className={styles.statValue}>{data.practicals.length}</strong>
        </div>
      </section>

      {/* Configurable Practical 8 Rubric */}
      {isRubricOpen && (
        <section className={styles.card} aria-label="Configure Practical 8 rubric">
          <h2 className={styles.sectionHeading}>
            Configurable Practical 8 Rubric (Per Email)
          </h2>
          <form className={styles.rubricForm} onSubmit={handleSaveRubric}>
            {rubricDraft.map((item, idx) => (
              <div key={item.id} className={styles.rubricConfigRow}>
                <input
                  type="text"
                  aria-label={`Criterion ${idx + 1} label`}
                  className={styles.input}
                  value={item.label}
                  onChange={(e) => {
                    const next = [...rubricDraft];
                    next[idx] = { ...item, label: e.target.value };
                    setRubricDraft(next);
                  }}
                />
                <input
                  type="number"
                  min={0.5}
                  max={10}
                  step={0.5}
                  aria-label={`Criterion ${idx + 1} max marks`}
                  className={styles.maxInput}
                  value={item.maxScore}
                  onChange={(e) => {
                    const next = [...rubricDraft];
                    next[idx] = { ...item, maxScore: Number(e.target.value) || 0 };
                    setRubricDraft(next);
                  }}
                />
              </div>
            ))}
            {rubricMsg && <p className={styles.rubricNote}>{rubricMsg}</p>}
            <button type="submit" className={styles.primaryButton}>
              Save Rubric Configuration
            </button>
          </form>
        </section>
      )}

      {/* Search & Filter */}
      <section className={styles.card} aria-labelledby="roster-heading">
        <div className={styles.rosterHeader}>
          <h2 id="roster-heading" className={styles.sectionHeading}>
            Registered Students &amp; Practical Performance
          </h2>
          {isLoading && <span className={styles.loadingText}>Loading...</span>}
        </div>

        <div className={styles.controlsRow}>
          <div className={styles.searchField}>
            <label htmlFor="teacher-student-search" className="sr-only">
              Search students
            </label>
            <input
              id="teacher-student-search"
              type="search"
              className={styles.input}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by student name, roll number, department, or email..."
            />
          </div>

          <div className={styles.filterBar} role="group" aria-label="Filter submissions">
            {STATUS_FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`${styles.filterButton} ${
                  statusFilter === tab.id ? styles.filterActive : ''
                }`}
                aria-pressed={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <p className={styles.emptyText}>
            No students match the current search or filter.
          </p>
        ) : (
          <div className={styles.studentList}>
            {filteredStudents.map((student) => {
              const p3 = getLatestAttempt(student.id, 'practical-3');
              const p8 = getLatestAttempt(student.id, 'practical-8');
              const isExpanded = selectedStudent?.id === student.id;

              return (
                <article key={student.id} className={styles.studentCard}>
                  <div className={styles.studentTop}>
                    <div>
                      <h3 className={styles.studentName}>
                        {student.full_name || 'Unnamed Student'}
                      </h3>
                      <p className={styles.studentMeta}>
                        Roll: {student.roll_number || '—'} ·{' '}
                        {student.department || '—'} · {student.semester || '—'} ·{' '}
                        {student.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={styles.outlineButton}
                      onClick={() =>
                        setSelectedStudentId(isExpanded ? null : student.id)
                      }
                    >
                      {isExpanded ? 'Hide Details' : 'Student Details'}
                    </button>
                  </div>

                  <div className={styles.practicalGrid}>
                    <div className={styles.pracBox}>
                      <div className={styles.pracRow}>
                        <strong>Practical 3 (7G502)</strong>
                        <StatusBadge
                          tone={
                            p3?.status === 'submitted' || p3?.status === 'evaluated'
                              ? 'success'
                              : p3
                                ? 'info'
                                : 'neutral'
                          }
                        >
                          {!p3
                            ? 'Not Started'
                            : p3.status === 'in_progress'
                              ? 'In Progress'
                              : 'Completed'}
                        </StatusBadge>
                      </div>
                      <p className={styles.pracScore}>
                        Auto Score:{' '}
                        {p3
                          ? `${Number(p3.auto_score)} / ${Number(p3.auto_max_score || 16)} (${Math.round(Number(p3.percentage ?? 0))}%)`
                          : '—'}
                      </p>
                    </div>

                    <div className={styles.pracBox}>
                      <div className={styles.pracRow}>
                        <strong>Practical 8 (7G602)</strong>
                        <StatusBadge
                          tone={
                            p8?.status === 'evaluated'
                              ? 'success'
                              : p8?.status === 'submitted'
                                ? 'info'
                                : 'neutral'
                          }
                        >
                          {!p8
                            ? 'Not Started'
                            : p8.status === 'evaluated'
                              ? 'Evaluated'
                              : p8.status === 'submitted'
                                ? 'Pending Review'
                                : 'Draft Saved'}
                        </StatusBadge>
                      </div>
                      <p className={styles.pracScore}>
                        Marks:{' '}
                        {p8?.teacher_marks != null
                          ? `${Number(p8.teacher_marks)} / ${Number(p8.max_marks || 20)} (${Math.round(Number(p8.percentage ?? 0))}%)`
                          : 'Not graded yet'}
                      </p>
                      {p8 && (p8.status === 'submitted' || p8.status === 'evaluated') && (
                        <button
                          type="button"
                          className={styles.reviewButton}
                          onClick={() => setReviewTarget({ student, attempt: p8 })}
                        >
                          {p8.status === 'evaluated'
                            ? 'Edit Marks & Feedback'
                            : 'Review & Grade Emails'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className={styles.detailsPanel}>
                      <p>
                        <strong>Registered Email:</strong> {student.email}
                      </p>
                      <p>
                        <strong>Practical 3 Attempts:</strong>{' '}
                        {
                          data.attempts.filter(
                            (a) =>
                              a.student_id === student.id &&
                              a.practical_id === 'practical-3',
                          ).length
                        }
                      </p>
                      <p>
                        <strong>Practical 8 Evaluation Status:</strong>{' '}
                        {p8 ? p8.status : 'Not started'}
                      </p>
                      {p8?.teacher_feedback && (
                        <p>
                          <strong>Published Feedback:</strong> {p8.teacher_feedback}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
