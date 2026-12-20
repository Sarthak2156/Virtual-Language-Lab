import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthView from '../../src/views/AuthView.jsx';
import App from '../../src/App.jsx';

vi.mock('../../src/services/teacherService.js', () => ({
  fetchTeacherDashboardData: vi.fn(async () => ({
    batches: [{ id: 'b1', name: 'CO-2A', department: 'Computer Engineering', semester: 'Sem 2' }],
    teacherBatches: [{ id: 'tb1', teacher_id: 't1', batch_id: 'b1' }],
    studentBatches: [{ id: 'sb1', student_id: 's1', batch_id: 'b1' }],
    students: [
      {
        id: 's1',
        email: 'aarav@college.edu',
        full_name: 'Aarav Patil',
        role: 'student',
        roll_number: '24CO101',
        department: 'Computer Engineering',
        semester: 'Sem 2',
      },
    ],
    teachers: [],
    practicals: [
      { id: 'practical-3', practical_number: 3, subject_code: '7G502', title: 'Prefix & Suffix' },
      { id: 'practical-8', practical_number: 8, subject_code: '7G602', title: 'Draft E-mail', rubric_config: [] },
    ],
    attempts: [],
    submissions: [],
    evaluations: [],
    resubmissionPermissions: [],
  })),
  saveEmailEvaluation: vi.fn(),
  updateAttemptEvaluationSummary: vi.fn(),
  updatePracticalRubric: vi.fn(),
  setResubmissionPermission: vi.fn(),
  createBatch: vi.fn(),
  allocateTeacherToBatch: vi.fn(),
  removeTeacherAllocation: vi.fn(),
  assignStudentToBatch: vi.fn(),
}));

vi.mock('../../src/services/adminService.js', () => ({
  fetchAdminDashboardData: vi.fn(async () => ({
    teachers: [
      { id: 't1', email: 'prof@college.edu', full_name: 'Prof. Kulkarni', role: 'teacher', is_active: true },
    ],
    students: [],
    admins: [
      { id: 'a1', email: 'admin@2156gmail.com', full_name: 'Lab Admin', role: 'admin', is_active: true },
    ],
    batches: [{ id: 'b1', name: 'CO-2A', department: 'CO', semester: 'Sem 2', is_active: true }],
    teacherBatches: [{ id: 'tb1', teacher_id: 't1', batch_id: 'b1' }],
    studentBatches: [],
    enrollments: [],
    practicals: [],
    attempts: [],
    resubmissionPermissions: [],
  })),
  provisionTeacherAccount: vi.fn(),
  updateUserProfileAdmin: vi.fn(),
  createBatchWithTeacher: vi.fn(),
  updateBatchAdmin: vi.fn(),
  allocateTeacherToBatchAdmin: vi.fn(),
  removeTeacherAllocationAdmin: vi.fn(),
  importEnrollmentRecords: vi.fn(),
  assignEnrollmentBatchAdmin: vi.fn(),
  assignStudentBatchAdmin: vi.fn(),
  updatePracticalAdmin: vi.fn(),
}));

describe('Authentication & Role Views', () => {
  it('renders unified college-branded AuthView with common login and Forgot Password without role tabs or MSBTE claims', async () => {
    const user = userEvent.setup();
    render(
      <AuthView
        isConfigured
        onLoginCommon={vi.fn()}
      />,
    );

    const logo = screen.getByRole('img', {
      name: /Government Polytechnic, Chhatrapati Sambhajinagar Logo/i,
    });
    expect(logo).toHaveAttribute('src', '/college-logo.png');
    expect(
      screen.getByText(
        'Practice English and Professional Communication through interactive learning activities.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Username \/ Enrollment Number \/ Email/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forgot Password?' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByText(/MSBTE/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Forgot Password?' }));
    expect(screen.getByLabelText(/Enrollment Number or Email/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit Request' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Login' })).toBeInTheDocument();
  });

  it('forces first-time student with must_change_password onto FirstLoginPasswordView', () => {
    render(
      <App
        initialAuth={{
          user: { id: 's1', email: '246001@student.vll.local' },
          profile: {
            id: 's1',
            roll_number: '246001',
            role: 'student',
            must_change_password: true,
            profile_completed: false,
            is_active: true,
          },
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Mandatory Password Change' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Practical' })).not.toBeInTheDocument();
  });

  it('forces student with profile_completed=false onto StudentProfileCompletionView with read-only Semester 2', () => {
    render(
      <App
        initialAuth={{
          user: { id: 's1', email: '246001@student.vll.local' },
          profile: {
            id: 's1',
            roll_number: '246001',
            role: 'student',
            semester: '2',
            must_change_password: false,
            profile_completed: false,
            is_active: true,
          },
          allocation: { batch: { id: 'b1', name: 'S1' }, teachers: [] },
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Complete Your Student Profile' })).toBeInTheDocument();
    const semInput = screen.getByLabelText(/Semester \(Read-only\)/i);
    expect(semInput).toBeDisabled();
    expect(semInput).toHaveValue('2');
    expect(screen.queryByRole('button', { name: 'Start Practical' })).not.toBeInTheDocument();
  });

  it('routes an authenticated teacher exclusively to TeacherDashboardView', async () => {
    render(
      <App
        initialAuth={{
          user: { id: 't1', email: 'prof@college.edu' },
          profile: {
            id: 't1',
            email: 'prof@college.edu',
            full_name: 'Prof. Kulkarni',
            role: 'teacher',
          },
        }}
      />,
    );

    expect(screen.getByText(/Faculty Portal/i)).toBeInTheDocument();
    expect(await screen.findByText('CO-2A')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Practical' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Admin Portal/i)).not.toBeInTheDocument();
  });

  it('routes an authenticated admin exclusively to AdminDashboardView', async () => {
    render(
      <App
        initialAuth={{
          user: { id: 'a1', email: 'admin@2156gmail.com' },
          profile: {
            id: 'a1',
            email: 'admin@2156gmail.com',
            full_name: 'Lab Admin',
            role: 'admin',
            is_active: true,
          },
        }}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Admin Dashboard Overview' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Student Enrollment/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Practical' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Faculty Portal/i)).not.toBeInTheDocument();
  });
});
