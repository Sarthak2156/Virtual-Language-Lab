import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import { getPracticalById } from '../content/registry.js';
import {
  fetchTeacherDashboardData,
  resetStudentPasswordAsTeacher,
  updatePracticalRubric,
} from '../services/teacherService.js';
import TeacherReviewView from './TeacherReviewView.jsx';
import styles from './TeacherDashboardView.module.css';

const SUBMISSION_FILTERS = [
  { id: 'all', label: 'All Students' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'not_submitted', label: 'Not Submitted' },
  { id: 'pending', label: 'Pending Evaluation' },
  { id: 'evaluated', label: 'Evaluated' },
  { id: 'resubmission', label: 'Resubmission Enabled' },
];

function computeStudentAssignmentStatus(studentAttempts, resubPermission) {
  const latest = studentAttempts[0] ?? null;
  const hasPrevious = studentAttempts.length > 1;
  const isResubEnabled = Boolean(resubPermission?.is_enabled);

  if (isResubEnabled) {
    return { key: 'resubmission', label: 'Resubmission Enabled', tone: 'info', latest };
  }
  if (!latest || latest.status === 'in_progress') {
    return { key: 'not_submitted', label: 'Not Submitted', tone: 'neutral', latest };
  }
  if (latest.status === 'evaluated') {
    return { key: 'evaluated', label: 'Evaluated', tone: 'success', latest };
  }
  if (hasPrevious && latest.status === 'submitted') {
    return {
      key: 'pending',
      label: 'Resubmitted · Pending Evaluation',
      tone: 'info',
      latest,
    };
  }
  return { key: 'pending', label: 'Pending Evaluation', tone: 'info', latest };
}

export default function TeacherDashboardView({ profile }) {
  const [data, setData] = useState({
    batches: [],
    teacherBatches: [],
    studentBatches: [],
    students: [],
    teachers: [],
    practicals: [],
    attempts: [],
    submissions: [],
    evaluations: [],
    resubmissionPermissions: [],
    passwordResetRequests: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [teacherTempPwdInfo, setTeacherTempPwdInfo] = useState(null);

  // Batch -> Assignment / Student drill-down state
  const [selectedBatchId, setSelectedBatchId] = useState(null);
  const [batchViewMode, setBatchViewMode] = useState('assignments'); // 'assignments' | 'students'
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [studentListSearch, setStudentListSearch] = useState('');
  const [selectedPracticalId, setSelectedPracticalId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reviewTarget, setReviewTarget] = useState(null);

  // Rubric configuration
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

  // Map student_id -> batch_id from student_batches (preserving profiles without batch_id)
  const batchIdByStudentId = new Map();
  for (const sb of data.studentBatches ?? []) {
    batchIdByStudentId.set(sb.student_id, sb.batch_id);
  }
  const getStudentBatchId = (studentId) => batchIdByStudentId.get(studentId) ?? null;

  // Batches allocated to this teacher (or all batches if coordinator)
  const myBatchIds = new Set(
    data.teacherBatches
      .filter((tb) => tb.teacher_id === profile?.id)
      .map((tb) => tb.batch_id),
  );

  const allocatedBatches = data.batches.filter((b) => myBatchIds.has(b.id));

  const allocatedStudents = data.students.filter((s) =>
    myBatchIds.has(getStudentBatchId(s.id)),
  );

  const p8Row = data.practicals.find((p) => p.id === 'practical-8');
  const activeRubric =
    Array.isArray(p8Row?.rubric_config) && p8Row.rubric_config.length > 0
      ? p8Row.rubric_config
      : practical8Def?.defaultRubric ?? [];

  // Overview metrics computed strictly across allocated students
  const allocatedStudentIds = new Set(allocatedStudents.map((s) => s.id));
  const latestAttemptsByKey = new Map();
  const allAttemptsByKey = new Map();

  for (const att of data.attempts) {
    if (!allocatedStudentIds.has(att.student_id)) continue;
    const key = `${att.student_id}::${att.practical_id}`;
    if (!allAttemptsByKey.has(key)) {
      allAttemptsByKey.set(key, []);
    }
    allAttemptsByKey.get(key).push(att);
    if (!latestAttemptsByKey.has(key)) {
      latestAttemptsByKey.set(key, att);
    }
  }

  let overviewSubmitted = 0;
  let overviewPending = 0;
  let overviewEvaluated = 0;
  for (const att of latestAttemptsByKey.values()) {
    if (att.status === 'submitted') {
      overviewSubmitted += 1;
      overviewPending += 1;
    } else if (att.status === 'evaluated') {
      overviewSubmitted += 1;
      overviewEvaluated += 1;
    }
  }

  const overviewResubEnabled = data.resubmissionPermissions.filter(
    (rp) => allocatedStudentIds.has(rp.student_id) && rp.is_enabled === true,
  ).length;

  // Individual Submission Evaluation view
  if (reviewTarget) {
    const { student, practical, attempt } = reviewTarget;
    const key = `${student.id}::${practical.id}`;
    const previousAttempts = allAttemptsByKey.get(key) ?? [];
    const attemptSubmissions = attempt
      ? data.submissions.filter((s) => s.attempt_id === attempt.id)
      : [];
    const attemptEvaluations = attempt
      ? data.evaluations.filter((ev) => ev.attempt_id === attempt.id)
      : [];
    const resubPerm =
      data.resubmissionPermissions.find(
        (rp) => rp.student_id === student.id && rp.practical_id === practical.id,
      ) ?? null;
    const batchObj = data.batches.find((b) => b.id === getStudentBatchId(student.id));
    const pracDef = getPracticalById(practical.id);

    return (
      <TeacherReviewView
        student={student}
        batchName={batchObj?.name ?? 'Unassigned'}
        practicalDef={pracDef}
        rubricCriteria={activeRubric}
        attempt={attempt}
        previousAttempts={previousAttempts}
        submissions={attemptSubmissions}
        evaluations={attemptEvaluations}
        resubmissionPermission={resubPerm}
        teacherId={profile.id}
        onSaved={loadData}
        onBack={() => setReviewTarget(null)}
      />
    );
  }

  const selectedBatch =
    allocatedBatches.find((b) => b.id === selectedBatchId) ?? null;
  const selectedPractical =
    data.practicals.find((p) => p.id === selectedPracticalId) ?? null;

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

  // Batch students & filtered student list for selected assignment
  const batchStudents = selectedBatch
    ? allocatedStudents.filter((s) => getStudentBatchId(s.id) === selectedBatch.id)
    : [];

  const query = searchQuery.trim().toLowerCase();
  const filteredBatchStudents = batchStudents.filter((student) => {
    const matchesQuery =
      !query ||
      String(student.full_name ?? '').toLowerCase().includes(query) ||
      String(student.roll_number ?? '').toLowerCase().includes(query) ||
      String(student.email ?? '').toLowerCase().includes(query);
    if (!matchesQuery || !selectedPractical) return matchesQuery;

    const key = `${student.id}::${selectedPractical.id}`;
    const studentAttempts = allAttemptsByKey.get(key) ?? [];
    const resubPerm = data.resubmissionPermissions.find(
      (rp) =>
        rp.student_id === student.id && rp.practical_id === selectedPractical.id,
    );
    const statusInfo = computeStudentAssignmentStatus(studentAttempts, resubPerm);

    if (statusFilter === 'all') return true;
    if (statusFilter === 'submitted') {
      return (
        statusInfo.latest?.status === 'submitted' ||
        statusInfo.latest?.status === 'evaluated'
      );
    }
    return statusInfo.key === statusFilter;
  });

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
              Manage your allocated batches, review student submissions, award
              marks, and control assignment resubmissions.
            </p>
          </div>
          <div className={styles.heroButtons}>
            <button
              type="button"
              className={styles.outlineButton}
              onClick={() => setIsRubricOpen((prev) => !prev)}
            >
              {isRubricOpen ? 'Hide Rubric' : 'Configure Rubric'}
            </button>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className={styles.errorBanner} role="alert">
          <strong>✕ Error:</strong> {errorMsg}
        </div>
      )}

      {/* A. Overview Summary Cards */}
      <section className={styles.statsGrid} aria-label="Teacher overview metrics">
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Allocated Batches</span>
          <strong className={styles.statValue}>{allocatedBatches.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Allocated Students</span>
          <strong className={styles.statValue}>{allocatedStudents.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Assignments</span>
          <strong className={styles.statValue}>{data.practicals.length}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Submitted</span>
          <strong className={styles.statValue}>{overviewSubmitted}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Pending Evaluation</span>
          <strong className={styles.statValue}>{overviewPending}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Evaluated</span>
          <strong className={styles.statValue}>{overviewEvaluated}</strong>
        </div>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Resubmission Enabled</span>
          <strong className={styles.statValue}>{overviewResubEnabled}</strong>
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

      {/* Scoped Password Reset Requests for Allocated Batches */}
      {(data.passwordResetRequests ?? []).some((r) => r.status === 'pending') && (
        <section className={styles.card} aria-label="Student password reset requests">
          <h2 className={styles.sectionHeading}>
            Password Reset Requests (Allocated Batches)
          </h2>
          {teacherTempPwdInfo && (
            <div className={styles.successBanner} role="status">
              Temporary Password for <strong>{teacherTempPwdInfo.enrollmentNumber}</strong>:{' '}
              <code>{teacherTempPwdInfo.temporaryPassword}</code> — student will be forced to
              change it on next login.
            </div>
          )}
          <div className={styles.studentList}>
            {data.passwordResetRequests
              .filter((r) => r.status === 'pending' && r.student_id)
              .map((req) => (
                <article key={req.id} className={styles.studentRow}>
                  <div className={styles.studentInfo}>
                    <div className={styles.studentName}>
                      Enrollment: {req.enrollment_number || req.identifier_submitted}
                    </div>
                    <div className={styles.studentMeta}>
                      Requested: {new Date(req.created_at).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={async () => {
                      try {
                        const res = await resetStudentPasswordAsTeacher({
                          studentId: req.student_id,
                          requestId: req.id,
                        });
                        setTeacherTempPwdInfo(res);
                        await loadData();
                      } catch (err) {
                        setErrorMsg(err.message || 'Could not reset password.');
                      }
                    }}
                  >
                    Verify &amp; Reset Password
                  </button>
                </article>
              ))}
          </div>
        </section>
      )}

      {/* Batch -> Assignment -> Student Evaluation Workflow */}
      <section className={styles.card} aria-labelledby="workflow-heading">
          {/* Breadcrumbs */}
          <nav className={styles.breadcrumbs} aria-label="Evaluation breadcrumbs">
            <button
              type="button"
              className={styles.crumbButton}
              onClick={() => {
                setSelectedBatchId(null);
                setSelectedPracticalId(null);
                setSelectedStudentId(null);
                setBatchViewMode('assignments');
              }}
            >
              All Allocated Batches
            </button>
            {selectedBatch && (
              <>
                <span aria-hidden="true">/</span>
                <button
                  type="button"
                  className={styles.crumbButton}
                  onClick={() => {
                    setSelectedPracticalId(null);
                    setSelectedStudentId(null);
                  }}
                >
                  {selectedBatch.name}
                </button>
              </>
            )}
            {selectedStudentId && (
              <>
                <span aria-hidden="true">/</span>
                <span className={styles.crumbCurrent}>
                  {batchStudents.find((s) => s.id === selectedStudentId)?.full_name || 'Student Details'}
                </span>
              </>
            )}
            {selectedPractical && (
              <>
                <span aria-hidden="true">/</span>
                <span className={styles.crumbCurrent}>
                  Practical {selectedPractical.practical_number}
                </span>
              </>
            )}
          </nav>

          {/* STEP 1: Batch-wise Section */}
          {!selectedBatch && (
            <>
              <div className={styles.rosterHeader}>
                <h2 id="workflow-heading" className={styles.sectionHeading}>
                  Select an Allocated Batch
                </h2>
                {isLoading && <span className={styles.loadingText}>Loading...</span>}
              </div>

              {allocatedBatches.length === 0 ? (
                <p className={styles.emptyText}>
                  No batches are allocated to your account yet. Contact your
                  department coordinator to assign student batches.
                </p>
              ) : (
                <div className={styles.batchGrid}>
                  {allocatedBatches.map((batch) => {
                    const bStudents = allocatedStudents.filter(
                      (s) => getStudentBatchId(s.id) === batch.id,
                    );
                    const bStudentIds = new Set(bStudents.map((s) => s.id));
                    const totalSlots = bStudents.length * data.practicals.length;
                    let bSubmitted = 0;
                    let bPending = 0;
                    let bEvaluated = 0;

                    for (const att of latestAttemptsByKey.values()) {
                      if (!bStudentIds.has(att.student_id)) continue;
                      if (att.status === 'submitted') {
                        bSubmitted += 1;
                        bPending += 1;
                      } else if (att.status === 'evaluated') {
                        bSubmitted += 1;
                        bEvaluated += 1;
                      }
                    }

                    const completionPct =
                      totalSlots > 0 ? Math.round((bSubmitted / totalSlots) * 100) : 0;

                    const allocSubject =
                      data.teacherBatches.find(
                        (tb) => tb.batch_id === batch.id && tb.teacher_id === profile?.id,
                      )?.subject_code || batch.subject_code;

                    return (
                      <article key={batch.id} className={styles.batchCard}>
                        <div className={styles.pracRow}>
                          <h3 className={styles.studentName}>{batch.name}</h3>
                          <StatusBadge tone="info">
                            {bStudents.length} Students
                          </StatusBadge>
                        </div>
                        <p className={styles.studentMeta}>
                          {batch.department || 'Diploma Engineering'}
                          {batch.semester ? ` · ${batch.semester}` : ''}
                          {allocSubject ? ` · Subject: ${allocSubject}` : ''}
                        </p>
                        <div className={styles.batchMetrics}>
                          <span>Completion: {completionPct}%</span>
                          <span>Pending: {bPending}</span>
                          <span>Evaluated: {bEvaluated}</span>
                        </div>
                        <button
                          type="button"
                          className={styles.primaryButton}
                          onClick={() => {
                            setSelectedBatchId(batch.id);
                            setSelectedPracticalId(null);
                          }}
                        >
                          Open Batch
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* STEP 2: Assignment-wise or Student-wise Section for Selected Batch */}
          {selectedBatch && !selectedPractical && !selectedStudentId && (
            <>
              <div className={styles.rosterHeader}>
                <h2 id="workflow-heading" className={styles.sectionHeading}>
                  {batchViewMode === 'students'
                    ? `Students in ${selectedBatch.name}`
                    : `Assignments for ${selectedBatch.name}`}
                </h2>
                <div className={styles.heroButtons}>
                  <button
                    type="button"
                    className={
                      batchViewMode === 'students'
                        ? styles.primaryButton
                        : styles.outlineButton
                    }
                    onClick={() => setBatchViewMode('students')}
                  >
                    Students in Batch
                  </button>
                  <button
                    type="button"
                    className={
                      batchViewMode === 'assignments'
                        ? styles.primaryButton
                        : styles.outlineButton
                    }
                    onClick={() => setBatchViewMode('assignments')}
                  >
                    Assignments
                  </button>
                  <button
                    type="button"
                    className={styles.outlineButton}
                    onClick={() => {
                      setSelectedBatchId(null);
                      setSelectedStudentId(null);
                      setStudentListSearch('');
                    }}
                  >
                    Change Batch
                  </button>
                </div>
              </div>

              {batchViewMode === 'students' ? (
                <>
                  <input
                    type="search"
                    aria-label="Search students in batch"
                    className={styles.input}
                    placeholder="Search by student name or enrollment number..."
                    value={studentListSearch}
                    onChange={(e) => setStudentListSearch(e.target.value)}
                  />
                  {batchStudents.filter((s) => {
                    const q = studentListSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(s.full_name ?? '').toLowerCase().includes(q) ||
                      String(s.roll_number ?? '').toLowerCase().includes(q)
                    );
                  }).length === 0 ? (
                    <p className={styles.emptyText}>
                      No students found in {selectedBatch.name}.
                    </p>
                  ) : (
                    <div className={styles.studentList}>
                      {batchStudents
                        .filter((s) => {
                          const q = studentListSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            String(s.full_name ?? '').toLowerCase().includes(q) ||
                            String(s.roll_number ?? '').toLowerCase().includes(q)
                          );
                        })
                        .map((student) => {
                          const completedCount = data.practicals.filter((prac) => {
                            const att = latestAttemptsByKey.get(`${student.id}::${prac.id}`);
                            return att?.status === 'submitted' || att?.status === 'evaluated';
                          }).length;
                          return (
                            <article key={student.id} className={styles.studentRow}>
                              <div className={styles.studentInfo}>
                                <div className={styles.studentName}>
                                  {student.full_name || student.email}
                                </div>
                                <div className={styles.studentMeta}>
                                  Enrollment: {student.roll_number || '—'} ·{' '}
                                  {student.department || '—'} · Completed: {completedCount}/
                                  {data.practicals.length}
                                </div>
                              </div>
                              <button
                                type="button"
                                className={styles.primaryButton}
                                onClick={() => setSelectedStudentId(student.id)}
                              >
                                View Student Details
                              </button>
                            </article>
                          );
                        })}
                    </div>
                  )}
                </>
              ) : (
              <div className={styles.batchGrid}>
                {data.practicals.map((prac) => {
                  let submittedCnt = 0;
                  let evaluatedCnt = 0;
                  let pendingCnt = 0;
                  let resubCnt = 0;

                  for (const st of batchStudents) {
                    const key = `${st.id}::${prac.id}`;
                    const info = computeStudentAssignmentStatus(
                      allAttemptsByKey.get(key) ?? [],
                      data.resubmissionPermissions.find(
                        (rp) => rp.student_id === st.id && rp.practical_id === prac.id,
                      ),
                    );
                    if (info.latest?.status === 'submitted') {
                      submittedCnt += 1;
                      pendingCnt += 1;
                    } else if (info.latest?.status === 'evaluated') {
                      submittedCnt += 1;
                      evaluatedCnt += 1;
                    }
                    if (info.key === 'resubmission') {
                      resubCnt += 1;
                    }
                  }

                  const notSubmittedCnt = Math.max(0, batchStudents.length - submittedCnt);

                  return (
                    <article key={prac.id} className={styles.batchCard}>
                      <div className={styles.pracRow}>
                        <span className={styles.courseTag}>
                          Course Code {prac.subject_code}
                        </span>
                        <StatusBadge tone="info">
                          Practical {prac.practical_number}
                        </StatusBadge>
                      </div>
                      <h3 className={styles.studentName}>{prac.title}</h3>
                      <div className={styles.batchMetrics}>
                        <span>Students: {batchStudents.length}</span>
                        <span>Submitted: {submittedCnt}</span>
                        <span>Not Submitted: {notSubmittedCnt}</span>
                        <span>Pending Eval: {pendingCnt}</span>
                        <span>Evaluated: {evaluatedCnt}</span>
                        <span>Resubmission: {resubCnt}</span>
                      </div>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => {
                          setSelectedPracticalId(prac.id);
                          setStatusFilter('all');
                          setSearchQuery('');
                        }}
                      >
                        View Student Submissions
                      </button>
                    </article>
                  );
                })}
              </div>
              )}
            </>
          )}

          {/* STEP 2B: Individual Student Academic Details */}
          {selectedBatch && selectedStudentId && !selectedPractical && (() => {
            const student = batchStudents.find((s) => s.id === selectedStudentId);
            if (!student) {
              return (
                <p className={styles.emptyText}>
                  Student is not in the selected allocated batch.
                </p>
              );
            }
            return (
              <>
                <div className={styles.rosterHeader}>
                  <div>
                    <h2 id="workflow-heading" className={styles.sectionHeading}>
                      {student.full_name || student.email}
                    </h2>
                    <p className={styles.studentMeta}>
                      Enrollment: {student.roll_number || '—'} · Batch: {selectedBatch.name} ·{' '}
                      {student.department || '—'} · {student.semester || '—'} · {student.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={styles.outlineButton}
                    onClick={() => setSelectedStudentId(null)}
                  >
                    Back to Students
                  </button>
                </div>

                <div className={styles.studentList}>
                  {data.practicals.map((prac) => {
                    const history = allAttemptsByKey.get(`${student.id}::${prac.id}`) ?? [];
                    const resub = data.resubmissionPermissions.find(
                      (rp) => rp.student_id === student.id && rp.practical_id === prac.id,
                    );
                    const info = computeStudentAssignmentStatus(history, resub);
                    const latest = info.latest;
                    return (
                      <article key={prac.id} className={styles.studentRow}>
                        <div className={styles.studentInfo}>
                          <div className={styles.studentName}>
                            Practical {prac.practical_number}: {prac.title}
                          </div>
                          <div className={styles.studentMeta}>
                            Status: <strong>{info.label}</strong> · Attempts: {history.length}
                            {latest && (
                              <>
                                {' '}· Marks:{' '}
                                {latest.teacher_marks !== null && latest.teacher_marks !== undefined
                                  ? `${latest.teacher_marks}/${latest.max_marks}`
                                  : `${latest.auto_score ?? 0}/${latest.auto_max_score ?? latest.max_marks}`}
                                {latest.teacher_feedback
                                  ? ` · Feedback: "${latest.teacher_feedback}"`
                                  : ''}
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={styles.primaryButton}
                          onClick={() =>
                            setReviewTarget({
                              student,
                              practical: prac,
                              attempt: latest,
                            })
                          }
                        >
                          {latest ? 'Evaluate / History' : 'Manage / Resubmission'}
                        </button>
                      </article>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {/* STEP 3: Student Submission List for Selected Batch + Assignment */}
          {selectedBatch && selectedPractical && (
            <>
              <div className={styles.rosterHeader}>
                <h2 id="workflow-heading" className={styles.sectionHeading}>
                  {selectedBatch.name} · Practical {selectedPractical.practical_number}:{' '}
                  {selectedPractical.title}
                </h2>
                <button
                  type="button"
                  className={styles.outlineButton}
                  onClick={() => setSelectedPracticalId(null)}
                >
                  Back to Assignments
                </button>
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
                    placeholder="Search by student name or enrollment number..."
                  />
                </div>

                <div
                  className={styles.filterBar}
                  role="group"
                  aria-label="Filter student submission status"
                >
                  {SUBMISSION_FILTERS.map((tab) => (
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

              {filteredBatchStudents.length === 0 ? (
                <p className={styles.emptyText}>
                  No students match the current search or filter.
                </p>
              ) : (
                <div className={styles.studentList}>
                  {filteredBatchStudents.map((student) => {
                    const key = `${student.id}::${selectedPractical.id}`;
                    const studentAttempts = allAttemptsByKey.get(key) ?? [];
                    const resubPerm = data.resubmissionPermissions.find(
                      (rp) =>
                        rp.student_id === student.id &&
                        rp.practical_id === selectedPractical.id,
                    );
                    const statusInfo = computeStudentAssignmentStatus(
                      studentAttempts,
                      resubPerm,
                    );
                    const att = statusInfo.latest;
                    const submittedAtText = att?.submitted_at
                      ? new Date(att.submitted_at).toLocaleString()
                      : '—';

                    return (
                      <article key={student.id} className={styles.studentCard}>
                        <div className={styles.studentTop}>
                          <div>
                            <h3 className={styles.studentName}>
                              {student.full_name || student.email}
                            </h3>
                            <p className={styles.studentMeta}>
                              Enrollment: {student.roll_number || '—'} · Submitted:{' '}
                              {submittedAtText}
                            </p>
                          </div>
                          <StatusBadge tone={statusInfo.tone}>
                            {statusInfo.label}
                          </StatusBadge>
                        </div>

                        <div className={styles.studentBottom}>
                          <div className={styles.pracScore}>
                            <span>
                              Marks:{' '}
                              <strong>
                                {att?.teacher_marks != null
                                  ? `${Number(att.teacher_marks)} / ${Number(att.max_marks)}`
                                  : att && selectedPractical.id === 'practical-3'
                                    ? `${Number(att.auto_score)} / ${Number(att.auto_max_score)} (Auto)`
                                    : '—'}
                              </strong>
                            </span>
                            {' · '}
                            <span>
                              Feedback:{' '}
                              <strong>
                                {att?.teacher_feedback ? 'Provided' : 'None yet'}
                              </strong>
                            </span>
                          </div>

                          <button
                            type="button"
                            className={styles.reviewButton}
                            onClick={() =>
                              setReviewTarget({
                                student,
                                practical: selectedPractical,
                                attempt: att,
                              })
                            }
                          >
                            {att ? 'Evaluate / Manage' : 'Manage / Resubmission'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
    </div>
  );
}
