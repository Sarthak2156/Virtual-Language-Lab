import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFrom = vi.fn();

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: mockFrom,
  },
}));

const {
  fetchStudentDashboardData,
  createPracticalAttempt,
  updatePracticalAttemptProgress,
  saveObjectiveSubmission,
  completePracticalAttempt,
  mapAttemptToLabState,
} = await import('../../src/services/practicalService.js');

describe('practicalService Supabase operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches practicals, student attempts, latest Practical 3 submissions, and published evaluations', async () => {
    mockFrom.mockImplementation((table) => {
      if (table === 'practicals') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 'practical-3', practical_number: 3, subject_code: '7G502' }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'practical_attempts') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: 'att-1',
                    practical_id: 'practical-3',
                    attempt_number: 1,
                    status: 'submitted',
                    auto_score: 14,
                    auto_max_score: 16,
                    percentage: 88,
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'teacher_evaluations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'practical_submissions') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [
                  {
                    activity_id: 'q-wb-1',
                    is_correct: true,
                    response_data: {
                      submittedValue: 'im- (impossible)',
                      rawInput: 'im-',
                      correctAnswer: 'im- (impossible)',
                    },
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'resubmission_permissions') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      return {};
    });

    const data = await fetchStudentDashboardData('student-uuid-1');
    expect(data.practicals).toHaveLength(1);
    expect(data.attempts).toHaveLength(1);
    expect(data.latestP3Submissions).toHaveLength(1);
    expect(data.publishedEvaluations).toEqual([]);
  });

  it('creates an attempt and saves objective submissions via upsert', async () => {
    const insertSingle = vi.fn(async () => ({
      data: { id: 'att-new', practical_id: 'practical-3', attempt_number: 1 },
      error: null,
    }));
    const upsertSingle = vi.fn(async () => ({
      data: { id: 'sub-1', activity_id: 'q-wb-1', is_correct: true },
      error: null,
    }));
    const updateSingle = vi.fn(async () => ({
      data: { id: 'att-new', status: 'submitted', auto_score: 16 },
      error: null,
    }));

    mockFrom.mockImplementation((table) => {
      if (table === 'practical_attempts') {
        return {
          insert: () => ({ select: () => ({ single: insertSingle }) }),
          update: () => ({
            eq: () => ({
              eq: () => ({ select: () => ({ single: updateSingle }) }),
            }),
          }),
        };
      }
      if (table === 'practical_submissions') {
        return {
          upsert: () => ({ select: () => ({ single: upsertSingle }) }),
        };
      }
      if (table === 'resubmission_permissions') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      return {};
    });

    const created = await createPracticalAttempt({
      studentId: 'student-1',
      practicalId: 'practical-3',
      attemptNumber: 1,
    });
    expect(created.id).toBe('att-new');

    const sub = await saveObjectiveSubmission({
      attemptId: 'att-new',
      studentId: 'student-1',
      practicalId: 'practical-3',
      activityId: 'q-wb-1',
      record: {
        submittedValue: 'im- (impossible)',
        rawInput: 'im-',
        isCorrect: true,
        correctAnswer: 'im- (impossible)',
      },
    });
    expect(sub.activity_id).toBe('q-wb-1');

    const prog = await updatePracticalAttemptProgress('att-new', 'student-1', {
      currentStage: 'activities',
      currentQuestionIndex: 2,
      autoScore: 2,
      percentage: 13,
    });
    expect(prog.id).toBe('att-new');

    const done = await completePracticalAttempt({
      attemptId: 'att-new',
      studentId: 'student-1',
      autoScore: 16,
      autoMaxScore: 16,
      percentage: 100,
    });
    expect(done.status).toBe('submitted');
  });

  it('maps Supabase attempt + submissions rows into LabState cleanly', () => {
    expect(mapAttemptToLabState(null, [])).toBeNull();

    const mapped = mapAttemptToLabState(
      {
        id: 'att-42',
        practical_id: 'practical-3',
        attempt_number: 2,
        status: 'submitted',
        current_stage: 'result',
        current_question_index: 15,
      },
      [
        {
          activity_id: 'q-mcq-1',
          is_correct: true,
          response_data: {
            submittedValue: 'Before the root word',
            correctAnswer: 'Before the root word',
            explanation: 'Prefix comes before.',
          },
        },
      ],
    );

    expect(mapped).toMatchObject({
      attemptId: 'att-42',
      attemptNumber: 2,
      activePracticalId: 'practical-3',
      stage: 'result',
      currentQuestionIndex: 15,
      isCompleted: true,
    });
    expect(mapped.answersByQuestionId['q-mcq-1'].isCorrect).toBe(true);
  });
});
