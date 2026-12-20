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
    adminSetAcademicYearArchiveStatus: vi.fn(),
    adminFetchAcademicYearDeletePreview: vi.fn(),
    adminDeleteTestAcademicYear: vi.fn(),
    adminSetSubjectArchiveStatus: vi.fn(),
    adminFetchSubjectDeletePreview: vi.fn(),
    adminDeleteTestSubject: vi.fn(),
    adminSetTeacherAllocationArchiveStatus: vi.fn(),
    adminFetchTeacherAllocationDeletePreview: vi.fn(),
    adminDeleteTestTeacherAllocation: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const academicsFixture = {
  academicYears: [
    { id: 'y-active', label: '2026-27', starts_on: '2026-07-01', ends_on: '2027-05-31', is_current: true, is_active: true },
    { id: 'y-arch', label: '2024-25', starts_on: '2024-07-01', ends_on: '2025-05-31', is_current: false, is_active: false },
  ],
  batches: [
    { id: 'b-1', name: 'S1', department: 'Computer Engineering', semester: 3, academic_year_id: 'y-active', academic_years: { label: '2026-27' }, is_active: true },
  ],
  subjects: [
    { id: 's-active', code: '7G502', name: 'Communication Skills', semester: 3, is_active: true },
    { id: 's-arch', code: '7G101', name: 'Old English', semester: 1, is_active: false },
  ],
  assignments: [
    {
      id: 'tsa-active',
      batch_id: 'b-1',
      subject_id: 's-active',
      is_active: true,
      assigned_at: '2026-12-01T10:00:00Z',
      profiles: { id: 't-1', full_name: 'Prof. Sharma', email: 'sharma@gpcs.edu' },
      batches: { name: 'S1', department: 'Computer Engineering', semester: 3 },
      subjects: { code: '7G502', name: 'Communication Skills' },
    },
    {
      id: 'tsa-arch',
      batch_id: 'b-1',
      subject_id: 's-active',
      is_active: false,
      assigned_at: '2026-11-01T10:00:00Z',
      ended_at: '2026-11-30T10:00:00Z',
      profiles: { id: 't-2', full_name: 'Prof. Kulkarni', email: 'kulkarni@gpcs.edu' },
      batches: { name: 'S1', department: 'Computer Engineering', semester: 3 },
      subjects: { code: '7G502', name: 'Communication Skills' },
    },
  ],
  teachers: [
    { id: 't-1', full_name: 'Prof. Sharma', email: 'sharma@gpcs.edu', is_active: true },
    { id: 't-2', full_name: 'Prof. Kulkarni', email: 'kulkarni@gpcs.edu', is_active: true },
  ],
  memberships: [],
};

describe('Admin Academic Years, Subjects & Teacher Allocations Lifecycle UI', () => {
  it('filters archived allocations, blocks unsafe deletion, and surfaces restore conflict errors', async () => {
    api.adminFetchAcademics.mockResolvedValue(academicsFixture);
    api.adminSetTeacherAllocationArchiveStatus.mockRejectedValue(
      new Error('Cannot restore because an active teacher allocation already exists for this batch and subject.'),
    );
    api.adminFetchTeacherAllocationDeletePreview.mockResolvedValue({
      allocationId: 'tsa-active',
      teacherName: 'Prof. Sharma',
      batchName: 'S1',
      subjectCode: '7G502',
      subjectName: 'Communication Skills',
      isActive: true,
      practicalAssignments: 2,
      studentAttempts: 5,
      evaluations: 3,
      canDelete: false,
    });

    render(
      <MemoryRouter>
        <AdminAcademicsPage />
      </MemoryRouter>,
    );

    await screen.findByText(/Batches, Subjects & Teacher Allocations/i);

    // Archived subject is excluded from Assign Teacher subject dropdown
    const subjSelect = screen.getByLabelText(/^Subject$/i);
    expect(subjSelect).toHaveTextContent('7G502 — Communication Skills');
    expect(subjSelect).not.toHaveTextContent('7G101');

    // Active allocation shown, archived allocation hidden by default
    expect(screen.getAllByText('Prof. Sharma').length).toBeGreaterThan(0);
    expect(screen.queryByText('Prof. Kulkarni')).not.toBeInTheDocument();

    // Switch to Archived allocations and test restore conflict error
    fireEvent.change(screen.getByLabelText(/Lifecycle View/i), { target: { value: 'archived' } });
    expect(screen.getAllByText('Prof. Kulkarni').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /^Restore$/i })[0]);
    await screen.findByText(/active teacher allocation already exists/i);

    // Switch back to Active and verify dependency protection blocks Delete
    fireEvent.change(screen.getByLabelText(/Lifecycle View/i), { target: { value: 'active' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete$/i })[0]);
    await screen.findByText(/Permanently Delete Teacher Allocation/i);
    expect(screen.getByText(/Cannot delete: academic records/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Permanent Delete/i })).toBeDisabled();
  });

  it('supports Academic Year and Subject archive/restore, excludes archived years from Create Batch, and allows safe unused delete', async () => {
    api.adminFetchAcademics.mockResolvedValue(academicsFixture);
    api.adminSetSubjectArchiveStatus.mockResolvedValue({ id: 's-active', is_active: false });
    api.adminSetAcademicYearArchiveStatus.mockResolvedValue({ id: 'y-arch', is_active: true });
    api.adminFetchAcademicYearDeletePreview.mockResolvedValue({
      yearId: 'y-arch',
      label: '2024-25',
      isCurrent: false,
      isActive: false,
      batches: 0,
      studentMemberships: 0,
      teacherAllocations: 0,
      practicalAssignments: 0,
      studentAttempts: 0,
      evaluations: 0,
      canDelete: true,
    });
    api.adminDeleteTestAcademicYear.mockResolvedValue({ deleted: true, yearId: 'y-arch', label: '2024-25' });

    render(
      <MemoryRouter>
        <AdminAcademicsPage />
      </MemoryRouter>,
    );

    await screen.findByText(/Batches, Subjects & Teacher Allocations/i);

    // Archived year excluded from Create Batch year dropdown
    fireEvent.click(screen.getByRole('button', { name: /^Batches$/i }));
    const batchYearSelect = screen.getByLabelText(/Academic Year/i);
    expect(batchYearSelect).toHaveTextContent('2026-27');
    expect(batchYearSelect).not.toHaveTextContent('2024-25');

    // Subjects tab: Archive active subject
    fireEvent.click(screen.getByRole('button', { name: /^Subjects$/i }));
    expect(screen.getAllByText('7G502').length).toBeGreaterThan(0);
    expect(screen.queryByText('7G101')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /^Archive$/i })[0]);
    await waitFor(() => expect(api.adminSetSubjectArchiveStatus).toHaveBeenCalledWith('s-active', false));

    // Academic Years tab: View archived year and safely delete unused year
    fireEvent.click(screen.getByRole('button', { name: /^Academic Years$/i }));
    fireEvent.change(screen.getByLabelText(/Lifecycle View/i), { target: { value: 'archived' } });
    expect(screen.getAllByText('2024-25').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete$/i })[0]);
    await screen.findByText(/Permanently Delete Academic Year/i);

    fireEvent.click(screen.getByRole('checkbox', { name: /I confirm permanently deleting this unused record/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Permanent Delete/i }));
    await waitFor(() => expect(api.adminDeleteTestAcademicYear).toHaveBeenCalledWith('y-arch'));
  });
});
