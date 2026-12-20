import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProfileView from '../../src/views/ProfileView.jsx';
import AdminDashboardView from '../../src/views/AdminDashboardView.jsx';

const mockFetchOwnProfileUpdateRequests = vi.fn();
const mockSubmitProfileUpdateRequest = vi.fn();

vi.mock('../../src/services/authService.js', () => ({
  fetchOwnProfileUpdateRequests: (...args) => mockFetchOwnProfileUpdateRequests(...args),
  submitProfileUpdateRequest: (...args) => mockSubmitProfileUpdateRequest(...args),
}));

const mockFetchAdminDashboardData = vi.fn();
const mockReviewProfileUpdateRequestAdmin = vi.fn();

vi.mock('../../src/services/adminService.js', () => ({
  fetchAdminDashboardData: (...args) => mockFetchAdminDashboardData(...args),
  reviewProfileUpdateRequestAdmin: (...args) => mockReviewProfileUpdateRequestAdmin(...args),
  provisionTeacherAccount: vi.fn(),
  updateUserProfileAdmin: vi.fn(),
  createBatchWithTeacher: vi.fn(),
  updateBatchAdmin: vi.fn(),
  allocateTeacherToBatchAdmin: vi.fn(),
  removeTeacherAllocationAdmin: vi.fn(),
  importEnrollmentRecords: vi.fn(),
  assignEnrollmentBatchAdmin: vi.fn(),
  assignStudentBatchAdmin: vi.fn(),
  setEnrollmentStatusAdmin: vi.fn(),
  deleteEnrollmentAdmin: vi.fn(),
  updatePracticalAdmin: vi.fn(),
}));

describe('Controlled Student Profile Update Requests & One-Time Edit', () => {
  it('keeps student profile read-only by default and supports Request Profile Update', async () => {
    const user = userEvent.setup();
    mockFetchOwnProfileUpdateRequests.mockResolvedValueOnce([]);
    mockSubmitProfileUpdateRequest.mockResolvedValueOnce({
      id: 'req-1',
      status: 'pending',
    });
    mockFetchOwnProfileUpdateRequests.mockResolvedValueOnce([
      {
        id: 'req-1',
        status: 'pending',
        proposed_values: { full_name: 'Aarav S. Patil' },
        reason: 'Middle initial correction',
      },
    ]);

    render(
      <ProfileView
        profile={{
          id: 's1',
          email: 'aarav@college.edu',
          full_name: 'Aarav Patil',
          role: 'student',
          roll_number: '246009',
          department: 'CO',
          semester: 'Sem 2',
        }}
        allocation={{ batch: { id: 'b1', name: 'S1' }, teachers: [{ full_name: 'Prof. Kulkarni' }] }}
        onSave={vi.fn()}
        onApplyApprovedUpdate={vi.fn()}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/Full Name \(Read-only\)/i)).toBeDisabled();
    expect(screen.getByLabelText(/Enrollment \/ Roll Number/i)).toBeDisabled();
    expect(screen.getByLabelText(/Assigned Batch/i)).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Request Profile Update' }));
    const proposedInput = screen.getByLabelText('Proposed Full Name');
    await user.clear(proposedInput);
    await user.type(proposedInput, 'Aarav S. Patil');
    await user.type(screen.getByLabelText('Reason for Change'), 'Middle initial correction');
    await user.click(screen.getByRole('button', { name: 'Submit Update Request' }));

    expect(mockSubmitProfileUpdateRequest).toHaveBeenCalledWith({
      studentId: 's1',
      currentValues: { full_name: 'Aarav Patil' },
      proposedValues: { full_name: 'Aarav S. Patil' },
      reason: 'Middle initial correction',
    });
    expect(await screen.findByText(/Profile update request submitted/i)).toBeInTheDocument();
  });

  it('allows one-time editing of approved fields and returns to read-only after saving', async () => {
    const user = userEvent.setup();
    const mockApply = vi.fn(async () => ({ id: 's1', full_name: 'Aarav S. Patil', role: 'student' }));
    mockFetchOwnProfileUpdateRequests
      .mockResolvedValueOnce([
        {
          id: 'req-1',
          status: 'approved',
          approved_fields: ['full_name'],
          proposed_values: { full_name: 'Aarav S. Patil' },
          reason: 'Spelling fix',
          review_note: 'Approved by Admin',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'req-1',
          status: 'completed',
          approved_fields: ['full_name'],
          proposed_values: { full_name: 'Aarav S. Patil' },
          reason: 'Spelling fix',
        },
      ]);

    render(
      <ProfileView
        profile={{
          id: 's1',
          email: 'aarav@college.edu',
          full_name: 'Aarav Patil',
          role: 'student',
          roll_number: '246009',
        }}
        onSave={vi.fn()}
        onApplyApprovedUpdate={mockApply}
        onBack={vi.fn()}
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Edit Approved Fields' }));
    expect(screen.getByLabelText(/Approved Editable Field: Full Name/i)).toHaveValue('Aarav S. Patil');
    await user.click(screen.getByRole('button', { name: /Save Approved Update/i }));

    expect(mockApply).toHaveBeenCalledWith({
      requestId: 'req-1',
      newValues: { full_name: 'Aarav S. Patil' },
    });
    expect(await screen.findByText(/Your profile is now read-only again/i)).toBeInTheDocument();
  });
});

describe('Admin Student Management vs Allocation & Accurate Student Classification', () => {
  it('classifies pre-enrolled registered student accurately and separates Student Management from Student Allocation', async () => {
    const user = userEvent.setup();
    mockFetchAdminDashboardData.mockResolvedValue({
      teachers: [{ id: 't1', full_name: 'Prof. Kulkarni', email: 'prof@college.edu', role: 'teacher' }],
      students: [
        {
          id: 's1',
          email: 'aarav@college.edu',
          full_name: 'Aarav Patil',
          role: 'student',
          roll_number: '246009',
          department: 'CO',
          semester: 'Sem 2',
          is_active: true,
        },
      ],
      admins: [{ id: 'a1', email: 'admin@2156gmail.com', role: 'admin' }],
      batches: [{ id: 'b1', name: 'S1', is_active: true }],
      teacherBatches: [{ id: 'tb1', teacher_id: 't1', batch_id: 'b1' }],
      studentBatches: [{ id: 'sb1', student_id: 's1', batch_id: 'b1' }],
      enrollments: [
        {
          id: 'enr-1',
          enrollment_number: '246009',
          batch_id: 'b1',
          status: 'registered',
          linked_profile_id: 's1',
        },
      ],
      practicals: [],
      attempts: [],
      resubmissionPermissions: [],
      profileRequests: [
        {
          id: 'req-1',
          student_id: 's1',
          current_values: { full_name: 'Aarav Patil' },
          proposed_values: { full_name: 'Aarav S. Patil' },
          reason: 'Name correction',
          status: 'pending',
          created_at: '2026-12-20T00:00:00Z',
        },
      ],
      authStatuses: [{ user_id: 's1', email_confirmed_at: '2026-12-20T00:05:00Z' }],
    });
    mockReviewProfileUpdateRequestAdmin.mockResolvedValue({ id: 'req-1', status: 'approved' });

    render(
      <AdminDashboardView
        profile={{ id: 'a1', email: 'admin@2156gmail.com', role: 'admin' }}
        onOpenProfile={vi.fn()}
      />,
    );

    // Open Student Management -> shows Registered + Verified + Active, NO Self-Registered section, and Profile Update Request
    await user.click(await screen.findByRole('button', { name: 'Student Management' }));
    const studentRow = screen.getByText('246009').closest('tr');
    expect(within(studentRow).getByText('Registered')).toBeInTheDocument();
    expect(within(studentRow).getByText('Verified')).toBeInTheDocument();
    expect(within(studentRow).getByText('Active')).toBeInTheDocument();
    expect(screen.queryByText(/Self-Registered Students/i)).not.toBeInTheDocument();

    const approveBtn = screen.getByRole('button', { name: 'Approve' });
    await user.click(approveBtn);
    expect(mockReviewProfileUpdateRequestAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-1', decision: 'approved', approvedFields: ['full_name'] }),
    );

    // Open Student Allocation -> distinct batch membership view
    await user.click(screen.getByRole('button', { name: 'Student Allocation' }));
    expect(screen.getByRole('heading', { name: 'Student Batch Allocation' })).toBeInTheDocument();
    const row = screen.getByText('246009').closest('tr');
    expect(within(row).getByText('Allocated')).toBeInTheDocument();
  });
});
