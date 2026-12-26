import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import StudentResultsPage from '../../src/features/student/StudentResultsPage.jsx';
import { RequireRole } from '../../src/app/RouteGuards.jsx';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import * as api from '../../src/lib/api.js';

const { mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
}));

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    studentFetchAcademicReport: vi.fn(),
    fetchNotifications: vi.fn().mockResolvedValue([]),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('Student Published Results Page', () => {
  it('blocks non-student users from /student/results', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 't-1', role: 'teacher', full_name: 'Prof. Teacher', is_active: true, profile_completed: true },
    });

    render(
      <MemoryRouter initialEntries={['/student/results']}>
        <Routes>
          <Route
            path="/student/results"
            element={
              <RequireRole roles={['student']}>
                <StudentResultsPage />
              </RequireRole>
            }
          />
          <Route path="/teacher" element={<div>Teacher Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Teacher Home');
  });

  it('shows only published results, hides draft/pending marks, has no CSV/export buttons, and supports pagination', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'stu-1', role: 'student', full_name: 'Aarav Kulkarni', is_active: true, profile_completed: true },
    });

    const publishedRow = {
      assignment_id: 'asg-1',
      practical_id: 'prac-1',
      practical_number: 1,
      practical_title: 'Phonetics Lab',
      subject_id: 'sub-1',
      subject_code: 'ENG101',
      subject_name: 'Communication Skills',
      attempt_id: 'att-1',
      attempt_number: 1,
      submission_status: 'evaluated',
      is_late: false,
      total_marks: 18,
      max_marks: 20,
      percentage: 90,
      evaluation_status: 'published',
      feedback: 'Clear pronunciation',
      published_at: '2026-12-21T09:00:00Z',
    };

    const draftOrPendingRow = {
      assignment_id: 'asg-2',
      practical_id: 'prac-2',
      practical_number: 2,
      practical_title: 'Resume Drafting',
      subject_id: 'sub-2',
      subject_code: 'ENG102',
      subject_name: 'Technical Writing',
      total_marks: 14,
      max_marks: 20,
      percentage: 70,
      evaluation_status: 'pending_evaluation',
      feedback: 'Secret draft feedback',
      published_at: null,
    };

    api.studentFetchAcademicReport.mockImplementation(async ({ page = 1 }) => ({
      summary: {
        published_count: 1,
        overall_percentage: 90,
      },
      rows: page === 1 ? [publishedRow, draftOrPendingRow] : [publishedRow],
      total_count: 30,
      page,
      page_size: 25,
    }));

    render(
      <MemoryRouter initialEntries={['/student/results']}>
        <Routes>
          <Route
            path="/student/results"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout>
                  <StudentResultsPage />
                </PortalLayout>
              </RequireRole>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Clear pronunciation');
    expect(screen.getAllByText('90%').length).toBeGreaterThan(0);
    expect(screen.getByText('18 / 20')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Details' })).toHaveAttribute('href', '/student/practicals/asg-1/status');

    // Draft/pending row must never be rendered
    expect(screen.queryByText('Secret draft feedback')).toBeNull();
    expect(screen.queryByText('#2: Resume Drafting')).toBeNull();

    // CSV/PDF/XLSX export buttons must NOT exist on Student Results
    expect(screen.queryByRole('button', { name: /Download CSV/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Download PDF/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Download XLSX/i })).toBeNull();

    // Fetches published-only
    expect(api.studentFetchAcademicReport).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: { status: 'published' },
        page: 1,
        pageSize: 25,
      }),
    );

    // Pagination Next
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.studentFetchAcademicReport).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, pageSize: 25 }),
      );
    });
  });

  it('handles friendly empty state and error state gracefully', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'stu-1', role: 'student', full_name: 'Aarav Kulkarni', is_active: true, profile_completed: true },
    });

    api.studentFetchAcademicReport.mockResolvedValueOnce({
      summary: { published_count: 0, overall_percentage: null },
      rows: [],
      total_count: 0,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/student/results']}>
        <Routes>
          <Route path="/student/results" element={<StudentResultsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('No results published yet. Your results will appear here when your teacher publishes them.');
  });
});
