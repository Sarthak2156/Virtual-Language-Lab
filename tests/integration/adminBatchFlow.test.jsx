import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminAcademicsPage from '../../src/features/admin/AdminAcademicsPage.jsx';
import * as api from '../../src/lib/api.js';

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    adminFetchAcademics: vi.fn(),
    adminSetBatchArchiveStatus: vi.fn(),
    adminFetchBatchDeletePreview: vi.fn(),
    adminDeleteTestBatch: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const academicsFixture = {
  academicYears: [{ id: 'y-1', label: '2026-27', is_current: true }],
  batches: [
    {
      id: 'b-active',
      name: 'S1-TEST',
      department: 'Computer Engineering',
      semester: 3,
      academic_year_id: 'y-1',
      academic_years: { label: '2026-27' },
      is_active: true,
    },
    {
      id: 'b-archived',
      name: 'OLD-BATCH',
      department: 'IT',
      semester: 5,
      academic_year_id: 'y-1',
      academic_years: { label: '2026-27' },
      is_active: false,
    },
  ],
  subjects: [{ id: 's-1', code: '7G502', name: 'Communication Skills', is_active: true }],
  assignments: [
    {
      id: 'tsa-1',
      batch_id: 'b-active',
      subject_id: 's-1',
      is_active: true,
      assigned_at: '2026-12-01T10:00:00Z',
      profiles: { id: 't-1', full_name: 'Prof. Sharma', email: 'sharma@gpcs.edu' },
      batches: { name: 'S1-TEST', department: 'Computer Engineering', semester: 3 },
      subjects: { code: '7G502', name: 'Communication Skills' },
    },
  ],
  teachers: [{ id: 't-1', full_name: 'Prof. Sharma', email: 'sharma@gpcs.edu', is_active: true }],
  memberships: [{ id: 'm-1', batch_id: 'b-active', student_id: 'st-1', is_active: true }],
};

describe('Admin Batch Archive, Restore & Permanent Delete UI', () => {
  it('hides archived batches by default, supports Archive/Restore, and requires explicit confirmation for Delete', async () => {
    api.adminFetchAcademics.mockResolvedValue(academicsFixture);
    api.adminSetBatchArchiveStatus.mockResolvedValue({ id: 'b-active', is_active: false });
    api.adminFetchBatchDeletePreview.mockResolvedValue({
      batchId: 'b-active',
      batchName: 'S1-TEST',
      department: 'Computer Engineering',
      semester: 3,
      isActive: true,
      academicYearLabel: '2026-27',
      studentMemberships: 1,
      activeStudentMemberships: 1,
      teacherAllocations: 1,
      allocatedTeachers: [{ id: 't-1', fullName: 'Prof. Sharma', email: 'sharma@gpcs.edu' }],
      practicalAssignments: 1,
      studentAttempts: 2,
      evaluations: 1,
      resubmissionPermissions: 0,
      hasAcademicHistory: true,
    });
    api.adminDeleteTestBatch.mockResolvedValue({
      deleted: true,
      batchId: 'b-active',
      batchName: 'S1-TEST',
      deletedMemberships: 1,
      deletedAllocations: 1,
      deletedAssignments: 1,
      deletedAttempts: 2,
      deletedEvaluations: 1,
    });

    render(
      <MemoryRouter>
        <AdminAcademicsPage />
      </MemoryRouter>,
    );

    await screen.findByText(/Batches, Subjects & Teacher Allocations/i);

    fireEvent.click(screen.getByRole('button', { name: /^Batches$/i }));

    // Active batch visible, archived batch hidden by default
    expect(screen.getAllByText('S1-TEST').length).toBeGreaterThan(0);
    expect(screen.queryByText('OLD-BATCH')).not.toBeInTheDocument();

    // Switch lifecycle view to Archived
    fireEvent.change(screen.getByLabelText(/Lifecycle View/i), { target: { value: 'archived' } });
    expect(screen.getAllByText('OLD-BATCH').length).toBeGreaterThan(0);
    expect(screen.queryByText('S1-TEST')).not.toBeInTheDocument();

    // Restore archived batch
    fireEvent.click(screen.getAllByRole('button', { name: /^Restore$/i })[0]);
    await waitFor(() => expect(api.adminSetBatchArchiveStatus).toHaveBeenCalledWith('b-archived', true));

    // Switch back to Active and open Delete modal
    fireEvent.change(screen.getByLabelText(/Lifecycle View/i), { target: { value: 'active' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete$/i })[0]);

    await screen.findByText(/Permanently Delete Batch/i);
    await waitFor(() => expect(api.adminFetchBatchDeletePreview).toHaveBeenCalledWith('b-active'));
    expect(screen.getByText(/Will remain intact:/i)).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', { name: /Permanently Delete Batch/i });
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /I understand this action is permanent/i }));
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);
    await waitFor(() =>
      expect(api.adminDeleteTestBatch).toHaveBeenCalledWith({
        batchId: 'b-active',
        confirmAcademicCleanup: true,
      }),
    );
  });
});
