/**
 * Pure aggregation & filtering helpers for Admin Practical & Assignment Management
 * and Academic Progress views. Uses identical latest-attempt-per-student counting
 * rules as teacherMetrics.js so Admin and Teacher dashboards always stay consistent.
 */

function getLatestAttemptsMap(attempts = []) {
  const map = new Map();
  for (const att of attempts) {
    const key = `${att.practical_assignment_id}::${att.student_id}`;
    const prev = map.get(key);
    if (!prev || Number(att.attempt_number) > Number(prev.attempt_number)) {
      map.set(key, att);
    }
  }
  return map;
}

export function computeAdminProgressRows({
  assignments = [],
  allocations = [],
  memberships = [],
  attempts = [],
  permissions = [],
}) {
  const studentsByBatch = new Map();
  for (const m of memberships) {
    if (m.is_active === false) continue;
    if (!studentsByBatch.has(m.batch_id)) studentsByBatch.set(m.batch_id, new Set());
    studentsByBatch.get(m.batch_id).add(m.student_id);
  }

  const teacherByBatchSubject = new Map();
  for (const al of allocations) {
    if (al.is_active === false) continue;
    teacherByBatchSubject.set(`${al.batch_id}::${al.subject_id}`, al.profiles ?? { id: al.teacher_id, full_name: 'Assigned Teacher' });
  }

  const latestMap = getLatestAttemptsMap(attempts);

  return assignments.map((a) => {
    const rosterIds = new Set(studentsByBatch.get(a.batch_id) ?? []);
    let totalAttempts = 0;
    for (const att of attempts) {
      if (att.practical_assignment_id === a.id) {
        totalAttempts += 1;
        rosterIds.add(att.student_id);
      }
    }

    let submittedCount = 0;
    let evaluatedCount = 0;
    let pendingEvaluationCount = 0;

    for (const sid of rosterIds) {
      const latest = latestMap.get(`${a.id}::${sid}`);
      if (!latest || latest.status === 'in_progress') continue;
      if (latest.status === 'submitted') {
        submittedCount += 1;
        pendingEvaluationCount += 1;
      } else if (latest.status === 'evaluated') {
        submittedCount += 1;
        evaluatedCount += 1;
      }
    }

    const activeResubmissions = permissions.filter(
      (p) => p.practical_assignment_id === a.id && !p.consumed_at && !p.is_revoked,
    ).length;

    const totalStudents = rosterIds.size;
    const submissionPct = totalStudents > 0 ? Math.round((submittedCount / totalStudents) * 100) : 0;
    const teacher = teacherByBatchSubject.get(`${a.batch_id}::${a.subject_id}`) ?? null;

    return {
      assignmentId: a.id,
      assignment: a,
      academicYearId: a.batches?.academic_year_id ?? '',
      academicYearLabel: a.batches?.academic_years?.label ?? '—',
      batchId: a.batch_id,
      batchName: a.batches?.name ?? '—',
      isBatchActive: a.batches?.is_active !== false,
      subjectId: a.subject_id,
      subjectCode: a.subjects?.code ?? '—',
      subjectName: a.subjects?.name ?? '',
      teacherId: teacher?.id ?? '',
      teacherName: teacher?.full_name ?? 'Unassigned',
      practicalId: a.practical_id,
      practicalNumber: a.practicals?.number ?? 0,
      practicalTitle: a.practical_versions?.title ?? a.practicals?.title ?? 'Practical',
      isPracticalActive: a.practicals?.is_active !== false,
      maxMarks: a.practical_versions?.max_marks ?? 0,
      publicationStatus: a.practical_versions?.status ?? 'published',
      isOpen: Boolean(a.is_open),
      totalStudents,
      submittedCount,
      submissionPct,
      evaluatedCount,
      pendingEvaluationCount,
      activeResubmissions,
      totalAttempts,
    };
  });
}

export function computeAdminProgressOverview({
  batches = [],
  memberships = [],
  versions = [],
  progressRows = [],
}) {
  const activeBatches = batches.filter((b) => b.is_active !== false).length;
  const allocatedStudents = new Set(
    memberships.filter((m) => m.is_active !== false).map((m) => m.student_id),
  ).size;
  const publishedPracticals = new Set(
    versions.filter((v) => v.status === 'published').map((v) => v.practical_id),
  ).size;

  let totalSubmissions = 0;
  let totalEvaluated = 0;
  let pendingEvaluation = 0;
  let awaitingResubmission = 0;

  for (const row of progressRows) {
    totalSubmissions += row.submittedCount;
    totalEvaluated += row.evaluatedCount;
    pendingEvaluation += row.pendingEvaluationCount;
    awaitingResubmission += row.activeResubmissions;
  }

  return {
    activeBatches,
    allocatedStudents,
    publishedPracticals,
    totalSubmissions,
    totalEvaluated,
    pendingEvaluation,
    awaitingResubmission,
  };
}

export function filterAdminProgressRows(rows = [], filters = {}) {
  const q = String(filters.search ?? '').trim().toLowerCase();
  return rows.filter((r) => {
    if (filters.academicYearId && r.academicYearId !== filters.academicYearId) return false;
    if (filters.batchId && r.batchId !== filters.batchId) return false;
    if (filters.subjectId && r.subjectId !== filters.subjectId) return false;
    if (filters.teacherId && r.teacherId !== filters.teacherId) return false;
    if (filters.practicalId && r.practicalId !== filters.practicalId) return false;
    if (filters.publicationStatus && r.publicationStatus !== filters.publicationStatus) return false;
    if (filters.archiveStatus === 'active' && !r.isPracticalActive) return false;
    if (filters.archiveStatus === 'archived' && r.isPracticalActive) return false;
    if (filters.availability === 'enabled' && !r.isOpen) return false;
    if (filters.availability === 'disabled' && r.isOpen) return false;

    if (filters.submissionStatus === 'has_submissions' && r.submittedCount === 0) return false;
    if (filters.submissionStatus === 'no_submissions' && r.submittedCount > 0) return false;

    if (filters.evaluationStatus === 'pending_eval' && r.pendingEvaluationCount === 0) return false;
    if (filters.evaluationStatus === 'fully_evaluated' && !(r.submittedCount > 0 && r.pendingEvaluationCount === 0)) {
      return false;
    }

    if (!q) return true;
    return (
      String(r.practicalTitle).toLowerCase().includes(q) ||
      String(r.practicalNumber).includes(q) ||
      String(r.subjectCode).toLowerCase().includes(q) ||
      String(r.batchName).toLowerCase().includes(q) ||
      String(r.teacherName).toLowerCase().includes(q)
    );
  });
}
