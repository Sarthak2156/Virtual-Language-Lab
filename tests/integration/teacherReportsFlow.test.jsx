import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TeacherReportsPage from '../../src/features/teacher/TeacherReportsPage.jsx';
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
    teacherFetchDashboard: vi.fn(),
    teacherFetchAcademicReport: vi.fn(),
  };
});

vi.mock('../../src/lib/exportUtils.js', async () => {
  const actual = await vi.importActual('../../src/lib/exportUtils.js');
  return {
    ...actual,
    exportReportToCsv: vi.fn(() => ({ filename: 'teacher.csv' })),
    exportReportToPdf: vi.fn(async () => ({ filename: 'teacher.pdf', pageCount: 1 })),
    exportReportToXlsx: vi.fn(async () => ({ filename: 'teacher.xlsx', byteLength: 1000 })),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('V6 Phase D: Teacher Academic Reports UI', () => {
  it('blocks non-teacher users from /teacher/reports', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'stu-1', role: 'student', full_name: 'Student A', is_active: true, profile_completed: true },
    });

    render(
      <MemoryRouter initialEntries={['/teacher/reports']}>
        <Routes>
          <Route
            path="/teacher/reports"
            element={
              <RequireRole roles={['teacher']}>
                <TeacherReportsPage />
              </RequireRole>
            }
          />
          <Route path="/student" element={<div>Student Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Student Home');
  });

  it('loads allocated batch/subject filters, KPIs, tabs, pagination, and CSV/PDF/XLSX exports', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 't-1', role: 'teacher', full_name: 'Prof. Sharma', is_active: true, profile_completed: true },
    });

    api.teacherFetchDashboard.mockResolvedValue({
      allocations: [
        {
          batch_id: 'b-alloc-1',
          subject_id: 's-alloc-1',
          batches: { id: 'b-alloc-1', name: 'CO-A' },
          subjects: { id: 's-alloc-1', code: 'PC101', name: 'Communication' },
        },
      ],
      assignments: [
        {
          id: 'asg-1',
          practical_id: 'p-1',
          practicals: { number: 1, title: 'Email Writing' },
        },
      ],
    });

    api.teacherFetchAcademicReport.mockResolvedValue({
      report_type: 'student_results',
      summary: {
        unique_students: 18,
        submitted_count: 15,
        evaluated_count: 12,
        published_count: 10,
        pending_evaluation_count: 3,
        avg_percentage: 81.25,
      },
      rows: [
        {
          assignment_id: 'asg-1',
          student_id: 'stu-1',
          enrollment_number: '24001',
          student_name: 'Riya Deshmukh',
          batch_name: 'CO-A',
          subject_code: 'PC101',
          practical_number: 1,
          practical_title: 'Email Writing',
          submission_status: 'evaluated',
          evaluation_status: 'published',
          is_published: true,
          total_marks: 16,
          max_marks: 20,
          percentage: 80,
          feedback: 'Good tone.',
        },
      ],
      total_count: 30,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/teacher/reports']}>
        <Routes>
          <Route
            path="/teacher/reports"
            element={
              <PortalLayout>
                <TeacherReportsPage />
              </PortalLayout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Academic Reports' })).toHaveAttribute('href', '/teacher/reports');
    await screen.findByText('81.25%');
    expect(screen.getByText('Assigned Batches')).toBeInTheDocument();
    expect(screen.getByText('Assigned Subjects')).toBeInTheDocument();
    expect(screen.getAllByText('Riya Deshmukh').length).toBeGreaterThan(0);

    // Filter by Allocated Batch
    fireEvent.change(screen.getByLabelText('Allocated Batch'), { target: { value: 'b-alloc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }));

    await waitFor(() => {
      expect(api.teacherFetchAcademicReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          reportType: 'student_results',
          filters: expect.objectContaining({ batch_id: 'b-alloc-1' }),
          page: 1,
        }),
      );
    });

    // Pagination Next
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.teacherFetchAcademicReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      );
    });

    // Switch to Batch & Subject Performance tab
    api.teacherFetchAcademicReport.mockResolvedValue({
      report_type: 'batch_subject_performance',
      summary: { unique_students: 18, submitted_count: 15, evaluated_count: 12, published_count: 10, pending_evaluation_count: 3, avg_percentage: 81.25 },
      rows: [
        {
          batch_id: 'b-alloc-1',
          batch_name: 'CO-A',
          subject_code: 'PC101',
          subject_name: 'Communication',
          practical_number: 1,
          practical_title: 'Email Writing',
          student_count: 18,
          submitted_count: 15,
          evaluated_count: 12,
          pending_evaluation_count: 3,
          avg_percentage: 81.25,
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Batch & Subject Performance' }));
    await screen.findByText('Communication');

    // Exports
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await screen.findByText(/Exported 1 record\(s\) as CSV/i);
    expect(exportUtils.exportReportToCsv).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    await screen.findByText(/Exported 1 record\(s\) as PDF/i);
    expect(exportUtils.exportReportToPdf).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Export XLSX' }));
    await screen.findByText(/Exported 1 record\(s\) as XLSX/i);
    expect(exportUtils.exportReportToXlsx).toHaveBeenCalledTimes(1);
  });

  it('handles authorization errors and empty states gracefully', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 't-1', role: 'teacher', full_name: 'Prof. Sharma', is_active: true, profile_completed: true },
    });
    api.teacherFetchDashboard.mockResolvedValue({ allocations: [], assignments: [] });
    api.teacherFetchAcademicReport.mockRejectedValueOnce(
      new Error('Forbidden: you are not allocated to this batch and subject.'),
    );

    render(
      <MemoryRouter initialEntries={['/teacher/reports']}>
        <TeacherReportsPage />
      </MemoryRouter>,
    );

    await screen.findByText('Forbidden: you are not allocated to this batch and subject.');

    api.teacherFetchAcademicReport.mockResolvedValueOnce({
      report_type: 'student_results',
      summary: {},
      rows: [],
      total_count: 0,
      page: 1,
      page_size: 25,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await screen.findByText('No report records match the selected filters.');
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });
});
