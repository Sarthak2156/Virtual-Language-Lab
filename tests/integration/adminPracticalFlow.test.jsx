import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const {
  mockFetchManagement,
  mockSetAvailability,
  mockSetArchiveStatus,
  mockDeleteTestPractical,
  mockUpdateAssignmentDueDate,
} = vi.hoisted(() => ({
  mockFetchManagement: vi.fn(),
  mockSetAvailability: vi.fn(),
  mockSetArchiveStatus: vi.fn(),
  mockDeleteTestPractical: vi.fn(),
  mockUpdateAssignmentDueDate: vi.fn(),
}));

vi.mock('../../src/lib/api.js', () => ({
  adminFetchPracticalManagement: mockFetchManagement,
  adminSetAssignmentAvailability: mockSetAvailability,
  adminSetPracticalArchiveStatus: mockSetArchiveStatus,
  adminDeleteTestPractical: mockDeleteTestPractical,
  adminUpdateAssignmentDueDate: mockUpdateAssignmentDueDate,
  adminFetchMediaBackupHealth: vi.fn().mockResolvedValue(null),
  adminCheckDriveHealth: vi.fn(),
  adminRetryFailedMediaBackups: vi.fn(),
}));

import AdminPracticalManagementPage from '../../src/features/admin/AdminPracticalManagementPage.jsx';
import AdminProgressPage from '../../src/features/admin/AdminProgressPage.jsx';

const SAMPLE_PAYLOAD = {
  academicYears: [{ id: 'ay1', label: '2026-27', is_current: true }],
  batches: [{ id: 'b1', name: 'CO-A', academic_year_id: 'ay1', is_active: true, academic_years: { id: 'ay1', label: '2026-27' } }],
  subjects: [{ id: 's1', code: 'ENG', name: 'Communication', is_active: true }],
  practicals: [
    { id: 'p1', number: 1, title: 'Listening Lab', subject_id: 's1', is_active: true },
    { id: 'p2', number: 2, title: 'Archived Lab', subject_id: 's1', is_active: false },
  ],
  versions: [
    { id: 'pv1', practical_id: 'p1', version_number: 1, status: 'published', title: 'Listening Lab', max_marks: 20 },
    { id: 'pv2', practical_id: 'p2', version_number: 1, status: 'published', title: 'Archived Lab', max_marks: 20 },
  ],
  assignments: [
    {
      id: 'a1',
      practical_id: 'p1',
      practical_version_id: 'pv1',
      batch_id: 'b1',
      subject_id: 's1',
      is_open: true,
      practicals: { id: 'p1', number: 1, title: 'Listening Lab', is_active: true },
      practical_versions: { id: 'pv1', version_number: 1, status: 'published', title: 'Listening Lab', max_marks: 20 },
      batches: { id: 'b1', name: 'CO-A', academic_year_id: 'ay1', academic_years: { id: 'ay1', label: '2026-27' } },
      subjects: { id: 's1', code: 'ENG', name: 'Communication' },
    },
    {
      id: 'a2',
      practical_id: 'p2',
      practical_version_id: 'pv2',
      batch_id: 'b1',
      subject_id: 's1',
      is_open: true,
      practicals: { id: 'p2', number: 2, title: 'Archived Lab', is_active: false },
      practical_versions: { id: 'pv2', version_number: 1, status: 'published', title: 'Archived Lab', max_marks: 20 },
      batches: { id: 'b1', name: 'CO-A', academic_year_id: 'ay1', academic_years: { id: 'ay1', label: '2026-27' } },
      subjects: { id: 's1', code: 'ENG', name: 'Communication' },
    },
  ],
  allocations: [{ id: 'al1', batch_id: 'b1', subject_id: 's1', is_active: true, profiles: { id: 't1', full_name: 'Teacher A' } }],
  memberships: [{ id: 'm1', batch_id: 'b1', student_id: 'st1', is_active: true }],
  attempts: [],
  permissions: [],
};

describe('Admin Practical Management, Archive, Delete & Academic Progress UI', () => {
  it('hides archived practicals by default, supports Archive/Restore, and requires explicit confirmation for Delete', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockFetchManagement.mockResolvedValue(SAMPLE_PAYLOAD);
    mockSetAvailability.mockResolvedValue({ id: 'a1', is_open: false });
    mockSetArchiveStatus.mockResolvedValue({ id: 'p1', is_active: false });
    mockDeleteTestPractical.mockResolvedValue({ deleted: true });

    render(
      <MemoryRouter initialEntries={['/admin/practicals']}>
        <Routes>
          <Route path="/admin/practicals" element={<AdminPracticalManagementPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Practical & Assignment Management')).toBeInTheDocument());
    expect(screen.queryByText(/New Practical/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Listening Lab').length).toBeGreaterThan(0);
    // Archived Lab is hidden by default under Active filter
    expect(screen.queryByText('Archived Lab')).not.toBeInTheDocument();

    // Archive active practical
    await user.click(screen.getAllByRole('button', { name: 'Archive' })[0]);
    expect(mockSetArchiveStatus).toHaveBeenCalledWith('p1', false);

    // Switch filter to Archived and restore
    await user.selectOptions(screen.getByLabelText('Lifecycle View'), 'archived');
    expect(screen.getAllByText('Archived Lab').length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: 'Restore' })[0]);
    expect(mockSetArchiveStatus).toHaveBeenCalledWith('p2', true);

    // Delete requires explicit confirmation checkbox inside dialog
    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    const permDeleteBtn = screen.getByRole('button', { name: 'Permanently Delete' });
    expect(permDeleteBtn).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    expect(permDeleteBtn).toBeEnabled();
    await user.click(permDeleteBtn);
    expect(mockDeleteTestPractical).toHaveBeenCalledWith('a2', false);
  });

  it('keeps archived practicals visible in Academic Progress for historical records', async () => {
    mockFetchManagement.mockResolvedValue(SAMPLE_PAYLOAD);

    render(
      <MemoryRouter initialEntries={['/admin/progress']}>
        <Routes>
          <Route path="/admin/progress" element={<AdminProgressPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Academic Progress')).toBeInTheDocument());
    expect(screen.getAllByText('Listening Lab').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Archived Lab').length).toBeGreaterThan(0);
  });

  it('edits and clears an assignment due date via adminUpdateAssignmentDueDate', async () => {
    const user = userEvent.setup();
    mockFetchManagement.mockResolvedValue({
      ...SAMPLE_PAYLOAD,
      assignments: [
        {
          id: 'a1',
          practical_id: 'p1',
          practical_version_id: 'pv1',
          batch_id: 'b1',
          is_open: true,
          due_at: '2026-12-30T10:30:00.000Z',
        },
      ],
    });
    mockUpdateAssignmentDueDate.mockResolvedValue({ id: 'a1', due_at: '2027-01-15T14:00:00.000Z' });

    render(
      <MemoryRouter initialEntries={['/admin/practicals']}>
        <Routes>
          <Route path="/admin/practicals" element={<AdminPracticalManagementPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Practical & Assignment Management')).toBeInTheDocument());

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const input = screen.getByLabelText(/New Due Date/i);
    await user.clear(input);
    await user.type(input, '2027-01-15T14:00');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockUpdateAssignmentDueDate).toHaveBeenCalledWith(
        'a1',
        new Date('2027-01-15T14:00').toISOString(),
      ),
    );

    // Reopen and clear deadline
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    await user.click(screen.getByRole('button', { name: 'Clear Deadline' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mockUpdateAssignmentDueDate).toHaveBeenCalledWith('a1', null));
  });

  it('disables Delete and explains why when student submission history exists', async () => {
    mockFetchManagement.mockResolvedValue({
      ...SAMPLE_PAYLOAD,
      assignments: [
        { id: 'a1', practical_id: 'p1', practical_version_id: 'pv1', batch_id: 'b1', is_open: true, due_at: null },
      ],
      attempts: [
        { id: 'att1', practical_assignment_id: 'a1', status: 'submitted' },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/admin/practicals']}>
        <Routes>
          <Route path="/admin/practicals" element={<AdminPracticalManagementPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Practical & Assignment Management')).toBeInTheDocument());

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
    expect(deleteButtons.length).toBeGreaterThan(0);
    for (const btn of deleteButtons) {
      expect(btn).toBeDisabled();
    }
    expect(
      screen.getAllByText(
        'Student submission history exists. This assignment cannot be deleted; archive the practical instead.',
      ).length,
    ).toBeGreaterThan(0);
  });
});
