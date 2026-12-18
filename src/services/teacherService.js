import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
}

/**
 * Fetch registered students, practicals, attempts, submissions, and evaluations
 * for authorized teachers. RLS enforces teacher-only access.
 * @returns {Promise<{ students: Array<object>, practicals: Array<object>, attempts: Array<object>, submissions: Array<object>, evaluations: Array<object> }>}
 */
export async function fetchTeacherDashboardData() {
  ensureConfigured();

  const [studentsRes, practicalsRes, attemptsRes, submissionsRes, evalsRes] =
    await Promise.all([
      supabase
        .from('profiles')
        .select('id, email, full_name, role, roll_number, department, semester, created_at')
        .eq('role', 'student')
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
        .order('updated_at', { ascending: false }),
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
    ]);

  if (studentsRes.error) {
    throw new Error(studentsRes.error.message || 'Unable to load registered students.');
  }
  if (practicalsRes.error) {
    throw new Error(practicalsRes.error.message || 'Unable to load practicals.');
  }
  if (attemptsRes.error) {
    throw new Error(attemptsRes.error.message || 'Unable to load practical attempts.');
  }
  if (submissionsRes.error) {
    throw new Error(submissionsRes.error.message || 'Unable to load submissions.');
  }
  if (evalsRes.error) {
    throw new Error(evalsRes.error.message || 'Unable to load teacher evaluations.');
  }

  return {
    students: studentsRes.data ?? [],
    practicals: practicalsRes.data ?? [],
    attempts: attemptsRes.data ?? [],
    submissions: submissionsRes.data ?? [],
    evaluations: evalsRes.data ?? [],
  };
}

/**
 * Save or publish rubric evaluation for a single student submission (e.g., 1 of 4 emails).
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
 * Update the overall attempt marks, percentage, feedback, and status ('evaluated' or 'submitted').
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
