import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import { formatEdgeFunctionError } from '../utils/edgeFunctionError.js';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
}

/**
 * Fetch batches, teacher-batch allocations, students, practicals, attempts,
 * submissions, evaluations, and resubmission permissions scoped by RLS.
 * @returns {Promise<object>}
 */
export async function fetchTeacherDashboardData() {
  ensureConfigured();

  const [
    batchesRes,
    teacherBatchesRes,
    studentBatchesRes,
    studentsRes,
    teachersRes,
    practicalsRes,
    attemptsRes,
    submissionsRes,
    evalsRes,
    resubRes,
    resetReqRes,
  ] = await Promise.all([
    supabase
      .from('batches')
      .select('id, name, department, semester, academic_year, subject_code, is_active')
      .order('name', { ascending: true }),
    supabase
      .from('teacher_batches')
      .select('id, teacher_id, batch_id, subject_code'),
    supabase
      .from('student_batches')
      .select('id, student_id, batch_id'),
    supabase
      .from('profiles')
      .select(
        'id, email, full_name, role, roll_number, department, semester, created_at',
      )
      .eq('role', 'student')
      .order('full_name', { ascending: true }),
    supabase
      .from('profiles')
      .select('id, email, full_name, role, department')
      .eq('role', 'teacher')
      .order('full_name', { ascending: true }),
    supabase
      .from('practicals')
      .select(
        'id, practical_number, subject_code, subject_name, title, evaluation_type, max_marks, rubric_config, is_active',
      )
      .order('practical_number', { ascending: true }),
    supabase
      .from('practical_attempts')
      .select(
        'id, student_id, practical_id, attempt_number, status, current_stage, auto_score, auto_max_score, teacher_marks, max_marks, percentage, teacher_feedback, evaluated_by, submitted_at, evaluated_at, updated_at',
      )
      .order('attempt_number', { ascending: false }),
    supabase
      .from('practical_submissions')
      .select(
        'id, attempt_id, student_id, practical_id, activity_id, submission_type, response_data, is_correct, auto_score, is_submitted, submitted_at',
      ),
    supabase
      .from('teacher_evaluations')
      .select(
        'id, submission_id, attempt_id, student_id, teacher_id, rubric_scores, marks_awarded, max_marks, feedback, is_published, evaluated_at',
      ),
    supabase
      .from('resubmission_permissions')
      .select('id, student_id, practical_id, is_enabled, granted_by, reason, granted_at, consumed_at'),
    supabase
      .from('password_reset_requests')
      .select('id, student_id, enrollment_number, identifier_submitted, status, reviewed_by, review_note, created_at, reviewed_at, completed_at')
      .order('created_at', { ascending: false }),
  ]);

  const errors = [
    batchesRes.error,
    teacherBatchesRes.error,
    studentsRes.error,
    practicalsRes.error,
    attemptsRes.error,
    submissionsRes.error,
    evalsRes.error,
  ].filter(Boolean);

  if (errors.length > 0) {
    throw new Error(errors[0].message || 'Unable to load teacher dashboard data.');
  }

  return {
    batches: batchesRes.data ?? [],
    teacherBatches: teacherBatchesRes.data ?? [],
    studentBatches: studentBatchesRes.error ? [] : studentBatchesRes.data ?? [],
    students: studentsRes.data ?? [],
    teachers: teachersRes.error ? [] : teachersRes.data ?? [],
    practicals: practicalsRes.data ?? [],
    attempts: attemptsRes.data ?? [],
    submissions: submissionsRes.data ?? [],
    evaluations: evalsRes.data ?? [],
    resubmissionPermissions: resubRes.error ? [] : resubRes.data ?? [],
    passwordResetRequests: resetReqRes?.error ? [] : resetReqRes?.data ?? [],
  };
}

/**
 * Save or publish rubric evaluation for a single student submission.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function saveEmailEvaluation({
  submissionId,
  attemptId,
  studentId,
  teacherId,
  rubricScores,
  marksAwarded,
  maxMarks,
  feedback,
  isPublished,
}) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('teacher_evaluations')
    .upsert(
      {
        submission_id: submissionId,
        attempt_id: attemptId,
        student_id: studentId,
        teacher_id: teacherId,
        rubric_scores: rubricScores ?? [],
        marks_awarded: Number(marksAwarded) || 0,
        max_marks: Number(maxMarks) || 5,
        feedback: String(feedback ?? '').trim(),
        is_published: Boolean(isPublished),
        evaluated_at: new Date().toISOString(),
      },
      { onConflict: 'submission_id' },
    )
    .select(
      'id, submission_id, attempt_id, rubric_scores, marks_awarded, max_marks, feedback, is_published, evaluated_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not save email evaluation.');
  }
  return data;
}

/**
 * Update overall attempt marks, percentage, feedback, and status ('evaluated' or 'submitted').
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function updateAttemptEvaluationSummary({
  attemptId,
  teacherId,
  teacherMarks,
  maxMarks,
  teacherFeedback,
  publish,
}) {
  ensureConfigured();
  const safeMax = Math.max(1, Number(maxMarks) || 20);
  const safeMarks = Math.min(safeMax, Math.max(0, Number(teacherMarks) || 0));
  const percentage = Math.round((safeMarks / safeMax) * 100);

  const { data, error } = await supabase
    .from('practical_attempts')
    .update({
      teacher_marks: safeMarks,
      max_marks: safeMax,
      percentage,
      teacher_feedback: String(teacherFeedback ?? '').trim(),
      evaluated_by: teacherId,
      evaluated_at: new Date().toISOString(),
      status: publish ? 'evaluated' : 'submitted',
    })
    .eq('id', attemptId)
    .select(
      'id, status, teacher_marks, max_marks, percentage, teacher_feedback, evaluated_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update attempt evaluation.');
  }
  return data;
}

/**
 * Enable or disable teacher-controlled resubmission for a specific student and practical.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function setResubmissionPermission({
  studentId,
  practicalId,
  teacherId,
  isEnabled,
  reason = '',
}) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('resubmission_permissions')
    .upsert(
      {
        student_id: studentId,
        practical_id: practicalId,
        is_enabled: Boolean(isEnabled),
        granted_by: teacherId,
        reason: String(reason ?? '').trim() || null,
        granted_at: new Date().toISOString(),
      },
      { onConflict: 'student_id,practical_id' },
    )
    .select('id, student_id, practical_id, is_enabled, reason, granted_at')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update resubmission permission.');
  }
  return data;
}

/**
 * Update the configurable rubric criteria on a practical (e.g., Practical 8).
 * @param {string} practicalId
 * @param {Array<object>} rubricConfig
 * @param {number} maxMarks
 * @returns {Promise<object>}
 */
export async function updatePracticalRubric(practicalId, rubricConfig, maxMarks) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('practicals')
    .update({
      rubric_config: rubricConfig,
      max_marks: maxMarks,
    })
    .eq('id', practicalId)
    .select('id, rubric_config, max_marks')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update rubric configuration.');
  }
  return data;
}

/**
 * Coordinator-only: Create a student batch.
 */
export async function createBatch({ name, department, semester, academicYear }) {
  ensureConfigured();
  const cleanName = String(name ?? '').trim();
  if (!cleanName) {
    throw new Error('Batch name is required.');
  }

  const { data, error } = await supabase
    .from('batches')
    .insert({
      name: cleanName,
      department: String(department ?? '').trim() || null,
      semester: String(semester ?? '').trim() || null,
      academic_year: String(academicYear ?? '').trim() || null,
    })
    .select('id, name, department, semester, academic_year, is_active')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not create batch.');
  }
  return data;
}

/**
 * Coordinator-only: Allocate a teacher to a batch.
 */
export async function allocateTeacherToBatch({ teacherId, batchId, subjectCode = null }) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('teacher_batches')
    .upsert(
      {
        teacher_id: teacherId,
        batch_id: batchId,
        subject_code: subjectCode || null,
      },
      { onConflict: 'teacher_id,batch_id' },
    )
    .select('id, teacher_id, batch_id, subject_code')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not allocate teacher to batch.');
  }
  return data;
}

/**
 * Coordinator-only: Remove a teacher-batch allocation.
 */
export async function removeTeacherAllocation(allocationId) {
  ensureConfigured();
  const { error } = await supabase
    .from('teacher_batches')
    .delete()
    .eq('id', allocationId);

  if (error) {
    throw new Error(error.message || 'Could not remove teacher allocation.');
  }
}

/**
 * Coordinator-only: Assign or reassign a student to a batch via student_batches.
 */
export async function assignStudentToBatch({ studentId, batchId, assignedBy = null }) {
  ensureConfigured();
  if (!batchId) {
    const { error } = await supabase
      .from('student_batches')
      .delete()
      .eq('student_id', studentId);

    if (error) {
      throw new Error(error.message || 'Could not unassign student from batch.');
    }
    return { student_id: studentId, batch_id: null };
  }

  const { data, error } = await supabase
    .from('student_batches')
    .upsert(
      {
        student_id: studentId,
        batch_id: batchId,
        assigned_by: assignedBy || null,
      },
      { onConflict: 'student_id' },
    )
    .select('id, student_id, batch_id')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not assign student to batch.');
  }
  return data;
}

/**
 * Reset a student's password within the teacher's allocated active batches
 * via the admin-reset-student-password Edge Function.
 */
export async function resetStudentPasswordAsTeacher({
  studentId,
  requestId = '',
  reviewNote = '',
}) {
  ensureConfigured();
  const { data, error } = await supabase.functions.invoke('admin-reset-student-password', {
    body: { studentId, requestId, reviewNote },
  });
  if (error) {
    throw new Error(await formatEdgeFunctionError(error, 'admin-reset-student-password'));
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  return data;
}
