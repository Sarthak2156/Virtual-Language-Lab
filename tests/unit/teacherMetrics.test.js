import { describe, expect, it } from 'vitest';
import {
  buildAssignmentStudentRoster,
  computeBatchAssignmentsSummary,
  computeEvaluationBreakdown,
  computeTeacherBatchSummaries,
  computeTeacherOverviewStats,
  filterAssignmentRoster,
} from '../../src/features/teacher/teacherMetrics.js';

describe('Teacher Dashboard & Assignment Metrics', () => {
  const allocations = [
    { id: 'al1', batch_id: 'b1', subject_id: 's1', batches: { id: 'b1', name: 'S1', department: 'CO', semester: 2, is_active: true }, subjects: { id: 's1', code: '7G502', name: 'Communication Skills' } },
    { id: 'al2', batch_id: 'b1', subject_id: 's2', batches: { id: 'b1', name: 'S1', department: 'CO', semester: 2, is_active: true }, subjects: { id: 's2', code: '7G602', name: 'Professional Comm' } },
  ];

  const memberships = [
    { id: 'm1', batch_id: 'b1', student_id: 'st1', is_active: true, profiles: { id: 'st1', enrollment_number: 'CO24001', full_name: 'Aarav' } },
    { id: 'm2', batch_id: 'b1', student_id: 'st2', is_active: true, profiles: { id: 'st2', enrollment_number: 'CO24002', full_name: 'CO24002' } },
    { id: 'm3', batch_id: 'b1', student_id: 'st3', is_active: true, profiles: { id: 'st3', enrollment_number: 'CO24003', full_name: 'Diya' } },
  ];

  const assignments = [
    { id: 'a1', batch_id: 'b1', subject_id: 's1', created_at: '2026-12-01T00:00:00Z', due_at: null, practicals: { number: 3, title: 'Prefixes' }, subjects: { code: '7G502', name: 'Communication Skills' }, practical_versions: { version_number: 1, max_marks: 10 } },
  ];

  const attempts = [
    // st1 evaluated + resubmitted once
    { id: 'att1', practical_assignment_id: 'a1', student_id: 'st1', attempt_number: 1, status: 'evaluated', is_late: false, submitted_at: '2026-12-02T10:00:00Z', evaluations: [{ id: 'ev1', total_marks: 8, max_marks: 10, is_published: true }] },
    // st2 submitted, draft evaluation saved (not published)
    { id: 'att2', practical_assignment_id: 'a1', student_id: 'st2', attempt_number: 1, status: 'submitted', is_late: true, submitted_at: '2026-12-03T10:00:00Z', evaluations: [{ id: 'ev2', total_marks: 6, max_marks: 10, is_published: false }] },
    // st3 has not started
  ];

  const permissions = [
    { id: 'p1', practical_assignment_id: 'a1', student_id: 'st1', consumed_at: null, is_revoked: false },
  ];

  it('computes accurate overview statistics from real allocations, students, attempts, and resubmissions', () => {
    const stats = computeTeacherOverviewStats({ allocations, assignments, attempts, memberships, permissions });
    expect(stats).toEqual({
      allocatedBatches: 1,
      allocatedStudents: 3,
      totalAssignments: 1,
      submittedSubmissions: 2,
      pendingSubmissions: 1,
      pendingEvaluations: 1,
      evaluatedSubmissions: 1,
      resubmissionEnabledCount: 1,
    });
  });

  it('aggregates batch cards and batch assignment summaries accurately', () => {
    const batches = computeTeacherBatchSummaries({ allocations, assignments, attempts, memberships, permissions });
    expect(batches).toHaveLength(1);
    expect(batches[0].subjects).toHaveLength(2);
    expect(batches[0].studentCount).toBe(3);
    expect(batches[0].assignmentCount).toBe(1);
    expect(batches[0].submittedCount).toBe(2);
    expect(batches[0].pendingEvaluationCount).toBe(1);
    expect(batches[0].evaluatedCount).toBe(1);
    expect(batches[0].resubmissionCount).toBe(1);

    const rows = computeBatchAssignmentsSummary({ batchId: 'b1', assignments, attempts, memberships, permissions });
    expect(rows[0]).toMatchObject({
      totalStudents: 3,
      submittedCount: 2,
      notSubmittedCount: 1,
      pendingEvaluationCount: 1,
      evaluatedCount: 1,
      activeResubmissions: 1,
    });
  });

  it('builds assignment roster and filters by submission, evaluation, draft/published, and resubmission', () => {
    const roster = buildAssignmentStudentRoster({
      assignment: assignments[0],
      memberships,
      attempts,
      permissions,
    });
    expect(roster).toHaveLength(3);
    expect(roster[0]).toMatchObject({ enrollmentNumber: 'CO24001', evaluationStatus: 'Published', isEvaluated: true, isResubmission: true });
    expect(roster[1]).toMatchObject({ enrollmentNumber: 'CO24002', studentName: 'Pending profile', evaluationStatus: 'Draft Saved', isPendingEval: true });
    expect(roster[2]).toMatchObject({ enrollmentNumber: 'CO24003', submissionStatus: 'Not Submitted', isNotSubmitted: true });

    expect(filterAssignmentRoster(roster, 'submitted')).toHaveLength(2);
    expect(filterAssignmentRoster(roster, 'not_submitted')).toHaveLength(1);
    expect(filterAssignmentRoster(roster, 'pending_evaluation')).toHaveLength(1);
    expect(filterAssignmentRoster(roster, 'evaluated')).toHaveLength(1);
    expect(filterAssignmentRoster(roster, 'resubmission')).toHaveLength(1);
    expect(filterAssignmentRoster(roster, 'all', 'CO24002')).toHaveLength(1);
  });

  it('computes auto-graded, multi-question manual, and final total score breakdown accurately', () => {
    const acts = [
      { id: 'q1', grading_mode: 'auto', max_marks: 2 },
      { id: 'q2', grading_mode: 'auto', max_marks: 2 },
      { id: 'q3', grading_mode: 'manual', max_marks: 6 },
      { id: 'q4', grading_mode: 'manual', max_marks: 10 },
    ];
    const resps = [
      { activity_id: 'q1', auto_marks: 2 },
      { activity_id: 'q2', auto_marks: 0 },
    ];

    expect(
      computeEvaluationBreakdown({
        activities: acts,
        responses: resps,
        rubric: {
          q3: { marks_awarded: 5 },
          q4: { marks_awarded: 8 },
        },
      }),
    ).toEqual({
      autoEarned: 2,
      autoMax: 4,
      manualAwarded: 13,
      manualMax: 16,
      finalTotal: 15,
      totalMax: 20,
    });

    // Missing responses yield 0/4 auto (no attemptAutoScore fallback)
    expect(
      computeEvaluationBreakdown({
        activities: acts,
        responses: [],
        rubric: { q3: { marks_awarded: 4 }, q4: { marks_awarded: 6 } },
      }),
    ).toEqual({
      autoEarned: 0,
      autoMax: 4,
      manualAwarded: 10,
      manualMax: 16,
      finalTotal: 10,
      totalMax: 20,
    });
  });
});
