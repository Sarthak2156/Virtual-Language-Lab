import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
}

/**
 * Fetch active practicals, the student's attempts, latest submissions for Practical 3,
 * and any published teacher evaluations from Supabase.
 * RLS enforces that students only receive their own records.
 * @param {string} studentId
 * @returns {Promise<{ practicals: Array<object>, attempts: Array<object>, latestP3Submissions: Array<object>, publishedEvaluations: Array<object> }>}
 */
export async function fetchStudentDashboardData(studentId) {
  ensureConfigured();
  if (!studentId) {
    throw new Error('Student ID is required to load dashboard data.');
  }

  const [practicalsRes, attemptsRes, evaluationsRes, resubRes] = await Promise.all([
    supabase
      .from('practicals')
      .select(
        'id, practical_number, subject_code, subject_name, title, description, evaluation_type, max_marks, rubric_config, is_active',
      )
      .eq('is_active', true)
      .order('practical_number', { ascending: true }),
    supabase
      .from('practical_attempts')
      .select(
        'id, student_id, practical_id, attempt_number, status, current_stage, current_question_index, auto_score, auto_max_score, teacher_marks, max_marks, percentage, teacher_feedback, submitted_at, evaluated_at, created_at, updated_at',
      )
      .eq('student_id', studentId)
      .order('attempt_number', { ascending: false }),
    supabase
      .from('teacher_evaluations')
      .select(
        'id, submission_id, attempt_id, rubric_scores, marks_awarded, max_marks, feedback, is_published, evaluated_at',
      )
      .eq('student_id', studentId)
      .eq('is_published', true)
      .order('evaluated_at', { ascending: false }),
    supabase
      .from('resubmission_permissions')
      .select('id, practical_id, is_enabled, reason, granted_at, consumed_at')
      .eq('student_id', studentId),
  ]);

  if (practicalsRes.error) {
    throw new Error(practicalsRes.error.message || 'Unable to load practicals.');
  }
  if (attemptsRes.error) {
    throw new Error(attemptsRes.error.message || 'Unable to load practical attempts.');
  }
  if (evaluationsRes.error) {
    throw new Error(evaluationsRes.error.message || 'Unable to load teacher evaluations.');
  }

  const attempts = attemptsRes.data ?? [];
  const latestP3Attempt = attempts.find((a) => a.practical_id === 'practical-3') ?? null;
  const latestP8Attempt = attempts.find((a) => a.practical_id === 'practical-8') ?? null;

  let latestP3Submissions = [];
  if (latestP3Attempt) {
    const subsRes = await supabase
      .from('practical_submissions')
      .select(
        'id, attempt_id, practical_id, activity_id, submission_type, response_data, is_correct, auto_score, is_submitted, submitted_at',
      )
      .eq('attempt_id', latestP3Attempt.id)
      .eq('student_id', studentId);

    if (subsRes.error) {
      throw new Error(subsRes.error.message || 'Unable to load saved answers.');
    }
    latestP3Submissions = subsRes.data ?? [];
  }

  let latestP8Submissions = [];
  if (latestP8Attempt) {
    const p8SubsRes = await supabase
      .from('practical_submissions')
      .select(
        'id, attempt_id, practical_id, activity_id, submission_type, response_data, is_submitted, submitted_at',
      )
      .eq('attempt_id', latestP8Attempt.id)
      .eq('student_id', studentId);

    if (p8SubsRes.error) {
      throw new Error(p8SubsRes.error.message || 'Unable to load saved email drafts.');
    }
    latestP8Submissions = p8SubsRes.data ?? [];
  }

  return {
    practicals: practicalsRes.data ?? [],
    attempts,
    latestP3Submissions,
    latestP8Submissions,
    publishedEvaluations: evaluationsRes.data ?? [],
    resubmissionPermissions: resubRes?.error ? [] : resubRes?.data ?? [],
  };
}

/**
 * Create a new attempt row in practical_attempts when a student starts or retries a practical.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function createPracticalAttempt({
  studentId,
  practicalId,
  attemptNumber,
  autoMaxScore = 16,
  maxMarks = 16,
}) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('practical_attempts')
    .insert({
      student_id: studentId,
      practical_id: practicalId,
      attempt_number: attemptNumber,
      status: 'in_progress',
      current_stage: 'intro',
      current_question_index: 0,
      auto_score: 0,
      auto_max_score: autoMaxScore,
      max_marks: maxMarks,
      percentage: 0,
    })
    .select(
      'id, student_id, practical_id, attempt_number, status, current_stage, current_question_index, auto_score, auto_max_score, percentage, created_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not start practical attempt.');
  }
  return data;
}

/**
 * Update stage, current question index, and running auto score on an in-progress attempt.
 * @param {string} attemptId
 * @param {string} studentId
 * @param {object} updates
 * @returns {Promise<object>}
 */
export async function updatePracticalAttemptProgress(attemptId, studentId, updates) {
  ensureConfigured();
  const payload = {};
  if (updates.currentStage !== undefined) {
    payload.current_stage = updates.currentStage;
  }
  if (updates.currentQuestionIndex !== undefined) {
    payload.current_question_index = updates.currentQuestionIndex;
  }
  if (updates.autoScore !== undefined) {
    payload.auto_score = updates.autoScore;
  }
  if (updates.percentage !== undefined) {
    payload.percentage = updates.percentage;
  }

  const { data, error } = await supabase
    .from('practical_attempts')
    .update(payload)
    .eq('id', attemptId)
    .eq('student_id', studentId)
    .select('id, current_stage, current_question_index, auto_score, percentage, status')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not save practical progress.');
  }
  return data;
}

/**
 * Save a single objective answer submission for Practical 3 (idempotent via unique constraint).
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function saveObjectiveSubmission({
  attemptId,
  studentId,
  practicalId,
  activityId,
  record,
}) {
  ensureConfigured();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('practical_submissions')
    .upsert(
      {
        attempt_id: attemptId,
        student_id: studentId,
        practical_id: practicalId,
        activity_id: activityId,
        submission_type: 'objective_answer',
        response_data: {
          submittedValue: record.submittedValue,
          rawInput: record.rawInput ?? '',
          correctAnswer: record.correctAnswer,
          resultingWord: record.resultingWord ?? '',
          resultingMeaning: record.resultingMeaning ?? '',
          explanation: record.explanation ?? '',
        },
        is_correct: Boolean(record.isCorrect),
        auto_score: record.isCorrect ? 1 : 0,
        is_submitted: true,
        submitted_at: nowIso,
      },
      { onConflict: 'attempt_id,activity_id' },
    )
    .select('id, attempt_id, activity_id, is_correct, auto_score, response_data')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not save submitted answer.');
  }
  return data;
}

/**
 * Mark a Practical 3 attempt as submitted/completed with final automatic score and percentage.
 * Note: Student accounts set status = 'submitted' per RLS/trigger rules; automatic practicals
 * display as Completed & Auto-Scored on the Student Dashboard.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function completePracticalAttempt({
  attemptId,
  studentId,
  autoScore,
  autoMaxScore,
  percentage,
}) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('practical_attempts')
    .update({
      status: 'submitted',
      current_stage: 'result',
      auto_score: autoScore,
      auto_max_score: autoMaxScore,
      percentage,
      submitted_at: new Date().toISOString(),
    })
    .eq('id', attemptId)
    .eq('student_id', studentId)
    .select(
      'id, practical_id, attempt_number, status, current_stage, auto_score, auto_max_score, percentage, submitted_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not finalize practical result.');
  }
  return data;
}

/**
 * Convert Supabase practical_attempts + practical_submissions rows into the
 * local LabReducer state shape so existing Practical 3 UI components restore seamlessly.
 * @param {object | null} attempt
 * @param {Array<object>} submissions
 * @returns {object | null}
 */
export function mapAttemptToLabState(attempt, submissions = []) {
  if (!attempt) {
    return null;
  }

  const answersByQuestionId = {};
  for (const sub of submissions) {
    const resp = sub.response_data ?? {};
    answersByQuestionId[sub.activity_id] = {
      questionId: sub.activity_id,
      rawInput: resp.rawInput ?? '',
      submittedValue: resp.submittedValue ?? '',
      isCorrect: Boolean(sub.is_correct),
      correctAnswer: resp.correctAnswer ?? '',
      resultingWord: resp.resultingWord ?? '',
      resultingMeaning: resp.resultingMeaning ?? '',
      explanation: resp.explanation ?? '',
    };
  }

  return {
    attemptId: attempt.id,
    attemptNumber: attempt.attempt_number,
    activePracticalId: attempt.practical_id,
    stage: attempt.current_stage || 'intro',
    currentQuestionIndex: attempt.current_question_index ?? 0,
    answersByQuestionId,
    isCompleted: attempt.status === 'submitted' || attempt.status === 'evaluated',
  };
}

/**
 * Save or submit an individual formal email draft for Practical 8.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function saveEmailDraftSubmission({
  attemptId,
  studentId,
  activityId,
  draft,
  validationSummary,
  isSubmitted = false,
}) {
  ensureConfigured();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('practical_submissions')
    .upsert(
      {
        attempt_id: attemptId,
        student_id: studentId,
        practical_id: 'practical-8',
        activity_id: activityId,
        submission_type: 'email_draft',
        response_data: {
          recipient: String(draft.recipient ?? '').trim(),
          subject: String(draft.subject ?? '').trim(),
          greeting: String(draft.greeting ?? '').trim(),
          body: String(draft.body ?? '').trim(),
          closing: String(draft.closing ?? '').trim(),
          validationSummary: validationSummary ?? null,
        },
        is_correct: null,
        auto_score: 0,
        is_submitted: Boolean(isSubmitted),
        submitted_at: isSubmitted ? nowIso : null,
      },
      { onConflict: 'attempt_id,activity_id' },
    )
    .select(
      'id, attempt_id, activity_id, response_data, is_submitted, submitted_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not save email draft.');
  }
  return data;
}

/**
 * Finalize and submit a Practical 8 attempt for teacher rubric evaluation.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function submitPractical8Attempt({ attemptId, studentId }) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('practical_attempts')
    .update({
      status: 'submitted',
      current_stage: 'submitted',
      submitted_at: new Date().toISOString(),
    })
    .eq('id', attemptId)
    .eq('student_id', studentId)
    .select(
      'id, practical_id, attempt_number, status, current_stage, submitted_at',
    )
    .single();

  if (error) {
    throw new Error(error.message || 'Could not submit Practical 8.');
  }
  return data;
}
