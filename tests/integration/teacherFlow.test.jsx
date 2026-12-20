import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const { mockFetchDashboard, mockFetchAssignment } = vi.hoisted(() => ({
  mockFetchDashboard: vi.fn(),
  mockFetchAssignment: vi.fn(),
}));

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => ({
    profile: { id: 't1', role: 'teacher', full_name: 'Prof. Kulkarni', is_active: true, must_change_password: false },
    logout: vi.fn(),
  }),
}));

vi.mock('../../src/lib/api.js', () => ({
  teacherFetchDashboard: mockFetchDashboard,
  teacherFetchAssignmentManagement: mockFetchAssignment,
}));

import TeacherDashboardPage from '../../src/features/teacher/TeacherDashboardPage.jsx';
import TeacherAssignmentPage from '../../src/features/teacher/TeacherAssignmentPage.jsx';

describe('Teacher Dashboard & Assignment Management UI Integration', () => {
  it('renders allocated batches and dynamic stats from teacherFetchDashboard', async () => {
    mockFetchDashboard.mockResolvedValue({
      allocations: [
        {
          id: 'al1',
          batch_id: 'b1',
          subject_id: 's1',
          batches: { id: 'b1', name: 'S1', department: 'CO', semester: 2, is_active: true },
          subjects: { id: 's1', code: '7G502', name: 'Communication Skills' },
        },
      ],
      memberships: [
        { id: 'm1', batch_id: 'b1', student_id: 'st1', is_active: true, profiles: { id: 'st1', enrollment_number: 'CO24001', full_name: 'Aarav' } },
      ],
      assignments: [
        { id: 'a1', batch_id: 'b1', subject_id: 's1', created_at: '2026-12-01T00:00:00Z', due_at: null, practicals: { number: 3, title: 'Prefixes' }, subjects: { code: '7G502', name: 'Communication Skills' }, practical_versions: { version_number: 1, max_marks: 10 } },
      ],
      attempts: [
        { id: 'att1', practical_assignment_id: 'a1', student_id: 'st1', attempt_number: 1, status: 'submitted', is_late: false, submitted_at: '2026-12-02T10:00:00Z', profiles: { id: 'st1', enrollment_number: 'CO24001', full_name: 'Aarav' }, practical_assignments: { batches: { name: 'S1' }, subjects: { code: '7G502' }, practicals: { number: 3, title: 'Prefixes' } }, evaluations: [] },
      ],
      permissions: [],
    });

    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <Routes>
          <Route path="/teacher" element={<TeacherDashboardPage section="overview" />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Allocated Batches' })).toBeInTheDocument());
    expect(screen.getByText('S1')).toBeInTheDocument();
    expect(screen.getByText('7G502 — Communication Skills')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Batch/i })).toHaveAttribute('href', '/teacher/batches/b1');
  });

  it('filters assignment student roster by status tabs', async () => {
    const user = userEvent.setup();
    mockFetchAssignment.mockResolvedValue({
      assignment: {
        id: 'a1',
        batch_id: 'b1',
        subject_id: 's1',
        due_at: null,
        batches: { id: 'b1', name: 'S1' },
        subjects: { code: '7G502', name: 'Communication Skills' },
        practicals: { number: 3, title: 'Prefixes' },
        practical_versions: { title: 'Prefixes', max_marks: 10 },
      },
      memberships: [
        { id: 'm1', student_id: 'st1', is_active: true, profiles: { id: 'st1', enrollment_number: 'CO24001', full_name: 'Aarav' } },
        { id: 'm2', student_id: 'st2', is_active: true, profiles: { id: 'st2', enrollment_number: 'CO24002', full_name: 'Diya' } },
      ],
      attempts: [
        { id: 'att1', practical_assignment_id: 'a1', student_id: 'st1', attempt_number: 1, status: 'submitted', is_late: false, submitted_at: '2026-12-02T10:00:00Z', profiles: { id: 'st1', enrollment_number: 'CO24001', full_name: 'Aarav' }, evaluations: [] },
      ],
      permissions: [],
    });

    render(
      <MemoryRouter initialEntries={['/teacher/assignments/a1']}>
        <Routes>
          <Route path="/teacher/assignments/:assignmentId" element={<TeacherAssignmentPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getAllByText('CO24001').length).toBeGreaterThan(0));
    expect(screen.getAllByText('CO24002').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: /Not Submitted \(1\)/i }));
    expect(screen.queryByText('CO24001')).not.toBeInTheDocument();
    expect(screen.getAllByText('CO24002').length).toBeGreaterThan(0);
  });
});
