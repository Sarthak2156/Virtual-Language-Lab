import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import StudentResultsPage from '../../src/features/student/StudentResultsPage.jsx';
import { RequireRole } from '../../src/app/RouteGuards.jsx';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import * as api from '../../src/lib/api.js';
import * as exportUtils from '../../src/lib/exportUtils.js';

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
    studentFetchDashboard: vi.fn(),
    studentFetchAcademicReport: vi.fn(),
  };
});

vi.mock('../../src/lib/exportUtils.js', async () => {
  const actual = await vi.importActual('../../src/lib/exportUtils.js');
  return {
    ...actual,
    exportReportToCsv: vi.fn(() => ({ filename: 'student.csv' })),
    exportReportToPdf: vi.fn(async () => ({ filename: 'student.pdf', pageCount: 1 })),
    exportReportToXlsx: vi.fn(async () => ({ filename: 'student.xlsx', byteLength: 1000 })),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('V6 Phase E: Student Results Dashboard & Exports', () => {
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

  it('loads KPIs, hides draft/pending marks, supports subject/practical/status filters, pagination, and published-only CSV/PDF/XLSX exports', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'stu-1', role: 'student', full_name: 'Aarav Kulkarni', is_active: true, profile_completed: true },
    });

    api.studentFetchDashboard.mockResolvedValue({
      assignments: [
        {
          id: 'asg-1',
          subject_id: 'sub-1',
          practical_id: 'prac-1',
          subjects: { code: 'ENG101', name: 'Communication Skills' },
          practicals: { number: 1, title: 'Phonetics Lab' },
        },
        {
          id: 'asg-2',
          subject_id: 'sub-2',
          practical_id: 'prac-2',
          subjects: { code: 'ENG102', name: 'Technical Writing' },
          practicals: { number: 2, title: 'Resume Drafting' },
        },
      ],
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
      submitted_at: '2026-12-20T10:00:00Z',
      total_marks: 18,
      max_marks: 20,
      percentage: 90,
      evaluation_status: 'published',
      feedback: 'Clear pronunciation',
      published_at: '2026-12-21T09:00:00Z',
    };

    const pendingOrDraftRow = {
      assignment_id: 'asg-2',
      practical_id: 'prac-2',
      practical_number: 2,
      practical_title: 'Resume Drafting',
      subject_id: 'sub-2',
      subject_code: 'ENG102',
      subject_name: 'Technical Writing',
      attempt_id: 'att-2',
      attempt_number: 1,
      submission_status: 'submitted',
      is_late: false,
      submitted_at: '2026-12-22T11:00:00Z',
      // Even if a draft value were ever present, UI must hide non-published marks/feedback
      total_marks: 14,
      max_marks: 20,
      percentage: 70,
      evaluation_status: 'pending_evaluation',
      feedback: 'Secret draft feedback',
      published_at: null,
    };

    api.studentFetchAcademicReport.mockImplementation(async ({ filters = {}, page = 1 }) => {
      if (filters.status === 'published') {
        return {
          summary: {
            total_assigned: 2,
            submitted_count: 2,
            published_count: 1,
            pending_count: 1,
            total_obtained_marks: 18,
            total_published_max_marks: 20,
            overall_percentage: 90,
          },
          rows: [publishedRow],
          total_count: 1,
          page: 1,
          page_size: 25,
        };
      }
      return {
        summary: {
          total_assigned: 2,
          submitted_count: 2,
          published_count: 1,
          pending_count: 1,
          total_obtained_marks: 18,
          total_published_max_marks: 20,
          overall_percentage: 90,
        },
        rows: page === 1 ? [publishedRow, pendingOrDraftRow] : [pendingOrDraftRow],
        total_count: 30,
        page,
        page_size: 25,
      };
    });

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

    await screen.findAllByText('Clear pronunciation');
    expect(screen.getAllByText('90%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('18 / 20').length).toBeGreaterThan(0);
    // Draft/pending marks and feedback must never be rendered
    expect(screen.queryByText('Secret draft feedback')).toBeNull();
    expect(screen.queryByText('70%')).toBeNull();

    // Ensure no student_id filter is ever sent
    expect(api.studentFetchAcademicReport).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: {},
        page: 1,
        pageSize: 25,
      }),
    );

    // Filter by Subject + Status
    fireEvent.change(screen.getByLabelText('Filter by subject'), { target: { value: 'sub-1' } });
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'published' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(api.studentFetchAcademicReport).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: { subject_id: 'sub-1', status: 'published' },
          page: 1,
          pageSize: 25,
        }),
      );
    });

    // Reset filters
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => {
      expect(screen.getByText('Showing page 1 of 2 (30 records)')).toBeTruthy();
    });

    // Pagination Next
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.studentFetchAcademicReport).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, pageSize: 25 }),
      );
    });

    // Practical filter
    fireEvent.change(screen.getByLabelText('Filter by practical'), { target: { value: 'prac-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => {
      expect(screen.getAllByText('Clear pronunciation').length).toBeGreaterThan(0);
      expect(screen.queryByText('ENG102')).toBeNull();
      expect(screen.getByText('Showing page 1 of 1 (1 record)')).toBeTruthy();
    });

    // Reset before exports
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await screen.findAllByText('Clear pronunciation');

    // CSV, PDF, XLSX exports (must only include published rows)
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    await waitFor(() => {
      expect(exportUtils.exportReportToCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          rows: [publishedRow],
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => {
      expect(exportUtils.exportReportToPdf).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Student Academic Results Report',
          rows: [publishedRow],
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Download XLSX' }));
    await waitFor(() => {
      expect(exportUtils.exportReportToXlsx).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Student Academic Results Report',
          rows: [publishedRow],
        }),
      );
    });
  });

  it('handles no-published-results and error states gracefully', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'stu-1', role: 'student', full_name: 'Aarav Kulkarni', is_active: true, profile_completed: true },
    });

    api.studentFetchDashboard.mockResolvedValue({ assignments: [] });
    api.studentFetchAcademicReport.mockResolvedValueOnce({
      summary: {
        total_assigned: 0,
        submitted_count: 0,
        published_count: 0,
        pending_count: 0,
        total_obtained_marks: 0,
        total_published_max_marks: 0,
        overall_percentage: null,
      },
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

    await screen.findByText('No results have been published yet.');
    expect(screen.getByRole('button', { name: 'Download CSV' }).disabled).toBe(true);

    // Trigger error on filter apply
    api.studentFetchAcademicReport.mockRejectedValueOnce(new Error('Forbidden: active student with updated password required.'));
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'published' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await screen.findByText('Forbidden: active student with updated password required.');
  });
});
