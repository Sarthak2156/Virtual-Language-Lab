import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminReportsPage from '../../src/features/admin/AdminReportsPage.jsx';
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
    adminFetchAcademics: vi.fn(),
    adminFetchPracticals: vi.fn(),
    adminFetchAcademicReport: vi.fn(),
  };
});

vi.mock('../../src/lib/exportUtils.js', async () => {
  const actual = await vi.importActual('../../src/lib/exportUtils.js');
  return {
    ...actual,
    exportReportToCsv: vi.fn(() => ({ filename: 'report.csv' })),
    exportReportToPdf: vi.fn(async () => ({ filename: 'report.pdf', pageCount: 1 })),
    exportReportToXlsx: vi.fn(async () => ({ filename: 'report.xlsx', byteLength: 1200 })),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const sampleRows = [
  {
    assignment_id: 'asg-1',
    student_id: 'stu-1',
    enrollment_number: '24001',
    student_name: 'Aarav Patil',
    batch_name: 'CO-A',
    subject_code: 'PC101',
    practical_number: 1,
    practical_title: 'Email Writing',
    submission_status: 'evaluated',
    evaluation_status: 'published',
    is_published: true,
    total_marks: 18,
    max_marks: 20,
    percentage: 90,
    submitted_at: '2026-12-20T10:00:00Z',
  },
];

describe('V6 Phase C: Admin Academic Reports UI', () => {
  it('blocks non-admin users from /admin/reports and renders Academic Reports nav link for admins', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 't1', role: 'teacher', full_name: 'Prof. A', is_active: true, profile_completed: true },
    });

    render(
      <MemoryRouter initialEntries={['/admin/reports']}>
        <Routes>
          <Route
            path="/admin/reports"
            element={
              <RequireRole roles={['admin']}>
                <AdminReportsPage />
              </RequireRole>
            }
          />
          <Route path="/teacher" element={<div>Teacher Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Teacher Home');
  });

  it('loads summary KPIs, supports tabs, filters, pagination, and CSV/PDF/XLSX exports', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'adm-1', role: 'admin', full_name: 'Admin User', is_active: true, profile_completed: true },
    });

    api.adminFetchAcademics.mockResolvedValue({
      batches: [{ id: 'b-1', name: 'CO-A', is_active: true }],
      subjects: [{ id: 's-1', code: 'PC101', name: 'Professional Communication' }],
    });
    api.adminFetchPracticals.mockResolvedValue({
      practicals: [{ id: 'p-1', number: 1, title: 'Email Writing', is_active: true }],
    });
    api.adminFetchAcademicReport.mockResolvedValue({
      report_type: 'practical_results',
      summary: {
        unique_students: 35,
        published_count: 28,
        pending_evaluation_count: 4,
        avg_percentage: 84.5,
      },
      rows: sampleRows,
      total_count: 30,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/admin/reports']}>
        <Routes>
          <Route
            path="/admin/reports"
            element={
              <PortalLayout>
                <AdminReportsPage />
              </PortalLayout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Academic Reports' })).toHaveAttribute('href', '/admin/reports');
    await screen.findByText('35');
    expect(screen.getByText('84.5%')).toBeInTheDocument();
    expect(screen.getAllByText('Aarav Patil').length).toBeGreaterThan(0);

    // Filter by Batch + Search
    fireEvent.change(screen.getByLabelText('Batch'), { target: { value: 'b-1' } });
    fireEvent.change(screen.getByLabelText('Search Student / Enrollment'), { target: { value: '24001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }));

    await waitFor(() => {
      expect(api.adminFetchAcademicReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          reportType: 'practical_results',
          filters: expect.objectContaining({ batch_id: 'b-1', search: '24001' }),
          page: 1,
        }),
      );
    });

    // Pagination Next
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.adminFetchAcademicReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      );
    });

    // Switch to Batch-wise Report tab
    api.adminFetchAcademicReport.mockResolvedValue({
      report_type: 'batch_performance',
      summary: { unique_students: 35, published_count: 28, pending_evaluation_count: 4, avg_percentage: 84.5 },
      rows: [
        {
          batch_id: 'b-1',
          academic_year_label: '2026-27',
          batch_name: 'CO-A',
          batch_department: 'Computer Engineering',
          batch_semester: 3,
          student_count: 35,
          assignment_count: 2,
          submitted_count: 32,
          evaluated_count: 28,
          pending_evaluation_count: 4,
          avg_percentage: 84.5,
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Batch-wise Report' }));
    await screen.findByText('Computer Engineering');

    // Exports (CSV, PDF, XLSX)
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

  it('handles empty and error states gracefully', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: { id: 'adm-1', role: 'admin', full_name: 'Admin User', is_active: true, profile_completed: true },
    });
    api.adminFetchAcademics.mockResolvedValue({ batches: [], subjects: [] });
    api.adminFetchPracticals.mockResolvedValue({ practicals: [] });
    api.adminFetchAcademicReport.mockRejectedValueOnce(new Error('Forbidden: active administrator account required.'));

    render(
      <MemoryRouter initialEntries={['/admin/reports']}>
        <AdminReportsPage />
      </MemoryRouter>,
    );

    await screen.findByText('Forbidden: active administrator account required.');

    api.adminFetchAcademicReport.mockResolvedValueOnce({
      report_type: 'practical_results',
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
