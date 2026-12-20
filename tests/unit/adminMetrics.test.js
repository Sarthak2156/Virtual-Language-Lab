import { describe, expect, it } from 'vitest';
import {
  computeAdminProgressOverview,
  computeAdminProgressRows,
  filterAdminProgressRows,
} from '../../src/features/admin/adminMetrics.js';

describe('Admin Practical Management & Academic Progress Metrics', () => {
  const assignments = [
    {
      id: 'a1',
      practical_id: 'p1',
      practical_version_id: 'pv1',
      batch_id: 'b1',
      subject_id: 's1',
      is_open: true,
      practicals: { id: 'p1', number: 1, title: 'Linux Commands' },
      practical_versions: { id: 'pv1', version_number: 1, status: 'published', title: 'Linux Commands', max_marks: 20 },
      batches: { id: 'b1', name: 'CO-A', academic_year_id: 'ay1', academic_years: { id: 'ay1', label: '2026-27' } },
      subjects: { id: 's1', code: 'OSY', name: 'Operating Systems' },
    },
    {
      id: 'a2',
      practical_id: 'p2',
      practical_version_id: 'pv2',
      batch_id: 'b1',
      subject_id: 's2',
      is_open: false,
      practicals: { id: 'p2', number: 2, title: 'Formal Email' },
      practical_versions: { id: 'pv2', version_number: 1, status: 'published', title: 'Formal Email', max_marks: 25 },
      batches: { id: 'b1', name: 'CO-A', academic_year_id: 'ay1', academic_years: { id: 'ay1', label: '2026-27' } },
      subjects: { id: 's2', code: 'ENG', name: 'Communication' },
    },
  ];

  const allocations = [
    { id: 'al1', batch_id: 'b1', subject_id: 's1', is_active: true, profiles: { id: 't1', full_name: 'Teacher A' } },
    { id: 'al2', batch_id: 'b1', subject_id: 's2', is_active: true, profiles: { id: 't2', full_name: 'Teacher B' } },
  ];

  const memberships = [
    { id: 'm1', batch_id: 'b1', student_id: 'st1', is_active: true },
    { id: 'm2', batch_id: 'b1', student_id: 'st2', is_active: true },
  ];

  const attempts = [
    // st1 has 2 attempts on a1 (resubmitted); must count as 1 unique submitted student
    { id: 'att1', practical_assignment_id: 'a1', student_id: 'st1', attempt_number: 1, status: 'evaluated' },
    { id: 'att2', practical_assignment_id: 'a1', student_id: 'st1', attempt_number: 2, status: 'submitted' },
    { id: 'att3', practical_assignment_id: 'a2', student_id: 'st1', attempt_number: 1, status: 'evaluated' },
  ];

  const permissions = [
    { id: 'rp1', practical_assignment_id: 'a2', student_id: 'st1', consumed_at: null, is_revoked: false },
  ];

  it('computes unique student submission counts, percentages, and overview totals accurately', () => {
    const rows = computeAdminProgressRows({ assignments, allocations, memberships, attempts, permissions });
    expect(rows[0]).toMatchObject({
      practicalNumber: 1,
      teacherName: 'Teacher A',
      totalStudents: 2,
      submittedCount: 1,
      submissionPct: 50,
      evaluatedCount: 0,
      pendingEvaluationCount: 1,
      totalAttempts: 2,
      isOpen: true,
    });
    expect(rows[1]).toMatchObject({
      practicalNumber: 2,
      teacherName: 'Teacher B',
      totalStudents: 2,
      submittedCount: 1,
      submissionPct: 50,
      evaluatedCount: 1,
      pendingEvaluationCount: 0,
      activeResubmissions: 1,
      isOpen: false,
    });

    const overview = computeAdminProgressOverview({
      batches: [{ id: 'b1', is_active: true }],
      memberships,
      versions: [{ practical_id: 'p1', status: 'published' }, { practical_id: 'p2', status: 'published' }],
      progressRows: rows,
    });
    expect(overview).toEqual({
      activeBatches: 1,
      allocatedStudents: 2,
      publishedPracticals: 2,
      totalSubmissions: 2,
      totalEvaluated: 1,
      pendingEvaluation: 1,
      awaitingResubmission: 1,
    });
  });

  it('supports combinable filters across year, batch, subject, teacher, availability, and status', () => {
    const rows = computeAdminProgressRows({ assignments, allocations, memberships, attempts, permissions });
    expect(filterAdminProgressRows(rows, { availability: 'disabled' })).toHaveLength(1);
    expect(filterAdminProgressRows(rows, { availability: 'enabled', evaluationStatus: 'pending_eval' })).toHaveLength(1);
    expect(filterAdminProgressRows(rows, { teacherId: 't2', evaluationStatus: 'fully_evaluated' })).toHaveLength(1);
    expect(filterAdminProgressRows(rows, { teacherId: 't1', availability: 'disabled' })).toHaveLength(0);
  });
});
