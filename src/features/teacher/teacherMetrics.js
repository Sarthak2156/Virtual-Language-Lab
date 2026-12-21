/**
 * Pure aggregation & filtering helpers for Teacher Dashboard, Open Batch,
 * and Assignment Management views. Calculated strictly from real Supabase data.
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

export function computeTeacherOverviewStats({
  allocations = [],
  assignments = [],
  attempts = [],
  memberships = [],
  permissions = [],
}) {
  const allocatedBatchIds = new Set(allocations.map((a) => a.batch_id).filter(Boolean));
  const activeStudentsByBatch = new Map();
  const uniqueStudents = new Set();

  for (const m of memberships) {
    if (m.is_active === false) continue;
    if (!allocatedBatchIds.has(m.batch_id)) continue;
    uniqueStudents.add(m.student_id);
    if (!activeStudentsByBatch.has(m.batch_id)) activeStudentsByBatch.set(m.batch_id, new Set());
    activeStudentsByBatch.get(m.batch_id).add(m.student_id);
  }

  const latestMap = getLatestAttemptsMap(attempts);
  let submittedSubmissions = 0;
  let pendingSubmissions = 0;
  let pendingEvaluations = 0;
  let evaluatedSubmissions = 0;

  for (const assign of assignments) {
    const rosterIds = new Set(activeStudentsByBatch.get(assign.batch_id) ?? []);
    for (const att of latestMap.values()) {
      if (att.practical_assignment_id === assign.id) {
        rosterIds.add(att.student_id);
      }
    }

    for (const studentId of rosterIds) {
      const latest = latestMap.get(`${assign.id}::${studentId}`);
      if (!latest || latest.status === 'in_progress') {
        pendingSubmissions += 1;
      } else if (latest.status === 'submitted') {
        submittedSubmissions += 1;
        pendingEvaluations += 1;
      } else if (latest.status === 'evaluated') {
        submittedSubmissions += 1;
        evaluatedSubmissions += 1;
      }
    }
  }

  const resubmissionEnabledCount = permissions.filter(
    (p) => !p.consumed_at && p.is_revoked !== true,
  ).length;

  return {
    allocatedBatches: allocatedBatchIds.size,
    allocatedStudents: uniqueStudents.size,
    totalAssignments: assignments.length,
    submittedSubmissions,
    pendingSubmissions,
    pendingEvaluations,
    evaluatedSubmissions,
    resubmissionEnabledCount,
  };
}

export function computeTeacherBatchSummaries({
  allocations = [],
  assignments = [],
  attempts = [],
  memberships = [],
  permissions = [],
}) {
  const byBatch = new Map();

  for (const al of allocations) {
    if (!al.batch_id) continue;
    if (!byBatch.has(al.batch_id)) {
      byBatch.set(al.batch_id, {
        batchId: al.batch_id,
        batch: al.batches ?? { id: al.batch_id, name: 'Batch' },
        subjects: [],
        studentIds: new Set(),
        assignmentIds: new Set(),
        submittedCount: 0,
        pendingEvaluationCount: 0,
        evaluatedCount: 0,
        resubmissionCount: 0,
      });
    }
    const entry = byBatch.get(al.batch_id);
    if (al.subjects && !entry.subjects.some((s) => s.id === al.subjects.id)) {
      entry.subjects.push(al.subjects);
    }
  }

  for (const m of memberships) {
    if (m.is_active === false) continue;
    const entry = byBatch.get(m.batch_id);
    if (entry) entry.studentIds.add(m.student_id);
  }

  const latestMap = getLatestAttemptsMap(attempts);
  for (const assign of assignments) {
    const entry = byBatch.get(assign.batch_id);
    if (!entry) continue;
    entry.assignmentIds.add(assign.id);

    for (const att of latestMap.values()) {
      if (att.practical_assignment_id !== assign.id) continue;
      if (att.status === 'submitted') {
        entry.submittedCount += 1;
        entry.pendingEvaluationCount += 1;
      } else if (att.status === 'evaluated') {
        entry.submittedCount += 1;
        entry.evaluatedCount += 1;
      }
    }
  }

  for (const p of permissions) {
    if (p.consumed_at || p.is_revoked) continue;
    const assign = assignments.find((a) => a.id === p.practical_assignment_id);
    const entry = assign ? byBatch.get(assign.batch_id) : null;
    if (entry) entry.resubmissionCount += 1;
  }

  return Array.from(byBatch.values()).map((b) => ({
    ...b,
    studentCount: b.studentIds.size,
    assignmentCount: b.assignmentIds.size,
  }));
}

export function computeBatchAssignmentsSummary({
  batchId,
  assignments = [],
  attempts = [],
  memberships = [],
  permissions = [],
}) {
  const batchStudents = new Set(
    memberships.filter((m) => m.batch_id === batchId && m.is_active !== false).map((m) => m.student_id),
  );
  const latestMap = getLatestAttemptsMap(attempts);

  return assignments
    .filter((a) => a.batch_id === batchId)
    .map((assign) => {
      const rosterIds = new Set(batchStudents);
      for (const att of latestMap.values()) {
        if (att.practical_assignment_id === assign.id) rosterIds.add(att.student_id);
      }

      let submittedCount = 0;
      let notSubmittedCount = 0;
      let pendingEvaluationCount = 0;
      let evaluatedCount = 0;

      for (const sid of rosterIds) {
        const latest = latestMap.get(`${assign.id}::${sid}`);
        if (!latest || latest.status === 'in_progress') {
          notSubmittedCount += 1;
        } else if (latest.status === 'submitted') {
          submittedCount += 1;
          pendingEvaluationCount += 1;
        } else if (latest.status === 'evaluated') {
          submittedCount += 1;
          evaluatedCount += 1;
        }
      }

      const activeResubmissions = permissions.filter(
        (p) => p.practical_assignment_id === assign.id && !p.consumed_at && !p.is_revoked,
      ).length;

      return {
        assignment: assign,
        totalStudents: rosterIds.size,
        submittedCount,
        notSubmittedCount,
        pendingEvaluationCount,
        evaluatedCount,
        activeResubmissions,
      };
    });
}

export function buildAssignmentStudentRoster({
  assignment,
  memberships = [],
  attempts = [],
  permissions = [],
}) {
  const studentMap = new Map();

  for (const m of memberships) {
    if (m.profiles?.id) {
      studentMap.set(m.profiles.id, m.profiles);
    }
  }
  for (const att of attempts) {
    if (att.profiles?.id && !studentMap.has(att.profiles.id)) {
      studentMap.set(att.profiles.id, att.profiles);
    }
  }

  const latestMap = getLatestAttemptsMap(attempts);

  return Array.from(studentMap.values())
    .map((student) => {
      const latest = latestMap.get(`${assignment.id}::${student.id}`) ?? null;
      const studentAttempts = attempts
        .filter((a) => a.student_id === student.id && a.practical_assignment_id === assignment.id)
        .sort((a, b) => Number(b.attempt_number) - Number(a.attempt_number));
      const activePerm = permissions.find(
        (p) => p.student_id === student.id && !p.consumed_at && !p.is_revoked,
      ) ?? null;

      const isSubmitted = latest && (latest.status === 'submitted' || latest.status === 'evaluated');
      const isPendingEval = latest?.status === 'submitted';
      const isEvaluated = latest?.status === 'evaluated';
      const isResubmission = Boolean(activePerm) || (latest && Number(latest.attempt_number) > 1);

      const evaluation = Array.isArray(latest?.evaluations)
        ? latest.evaluations[0] ?? null
        : latest?.evaluations ?? null;

      let evaluationStatus = 'Not Evaluated';
      if (evaluation?.is_published) evaluationStatus = 'Published';
      else if (evaluation) evaluationStatus = 'Draft Saved';

      let submissionStatus = 'Not Submitted';
      if (latest?.status === 'in_progress') submissionStatus = 'In Progress';
      else if (latest?.status === 'submitted') submissionStatus = latest.is_late ? 'Submitted (Late)' : 'Submitted';
      else if (latest?.status === 'evaluated') submissionStatus = latest.is_late ? 'Evaluated (Late)' : 'Evaluated';

      return {
        studentId: student.id,
        enrollmentNumber: student.enrollment_number || '—',
        studentName:
          student.full_name && student.full_name !== student.enrollment_number
            ? student.full_name
            : 'Pending profile',
        latestAttempt: latest,
        attemptCount: studentAttempts.length,
        submissionStatus,
        submittedAt: latest?.submitted_at ?? null,
        isLate: Boolean(latest?.is_late),
        evaluation,
        evaluationStatus,
        activePermission: activePerm,
        isSubmitted: Boolean(isSubmitted),
        isNotSubmitted: !isSubmitted,
        isPendingEval: Boolean(isPendingEval),
        isEvaluated: Boolean(isEvaluated),
        isResubmission: Boolean(isResubmission),
      };
    })
    .sort((a, b) => a.enrollmentNumber.localeCompare(b.enrollmentNumber));
}

export function filterAssignmentRoster(roster = [], filterKey = 'all', searchQuery = '') {
  const q = searchQuery.trim().toLowerCase();
  return roster.filter((row) => {
    if (filterKey === 'submitted' && !row.isSubmitted) return false;
    if (filterKey === 'not_submitted' && !row.isNotSubmitted) return false;
    if (filterKey === 'pending_evaluation' && !row.isPendingEval) return false;
    if (filterKey === 'evaluated' && !row.isEvaluated) return false;
    if (filterKey === 'resubmission' && !row.isResubmission) return false;

    if (!q) return true;
    return (
      row.enrollmentNumber.toLowerCase().includes(q) ||
      row.studentName.toLowerCase().includes(q)
    );
  });
}

export function computeEvaluationBreakdown({
  activities = [],
  responses = [],
  rubric = {},
  attemptAutoScore = null,
}) {
  let autoMax = 0;
  let autoFromResponses = 0;
  let hasResponseAutoMarks = false;
  let manualMax = 0;
  let manualAwarded = 0;

  for (const act of activities) {
    const actMax = Number(act.max_marks) || 0;
    if (act.grading_mode === 'auto') {
      autoMax += actMax;
      const resp = responses.find((r) => r.activity_id === act.id);
      if (resp && resp.auto_marks !== null && resp.auto_marks !== undefined) {
        hasResponseAutoMarks = true;
        autoFromResponses += Number(resp.auto_marks) || 0;
      }
    } else {
      manualMax += actMax;
      const raw = rubric?.[act.id]?.marks_awarded;
      const val = raw === '' || raw === null || raw === undefined ? 0 : Number(raw);
      if (Number.isFinite(val) && val > 0) {
        manualAwarded += val;
      }
    }
  }

  const autoEarned = hasResponseAutoMarks
    ? autoFromResponses
    : Number(attemptAutoScore ?? 0) || 0;
  const finalTotal = Number((autoEarned + manualAwarded).toFixed(2));
  const totalMax = Number((autoMax + manualMax).toFixed(2));

  return {
    autoEarned: Number(autoEarned.toFixed(2)),
    autoMax: Number(autoMax.toFixed(2)),
    manualAwarded: Number(manualAwarded.toFixed(2)),
    manualMax: Number(manualMax.toFixed(2)),
    finalTotal,
    totalMax,
  };
}
