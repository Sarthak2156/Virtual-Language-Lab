import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BRANCHES,
  composeFullName,
  DEPARTMENTS,
  isProfileComplete,
  splitFullName,
} from '../../src/lib/academics.js';

const mockUseAuth = vi.fn();

const mockStudentFetchDashboard = vi.fn();

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../src/lib/api.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    studentFetchDashboard: (...args) => mockStudentFetchDashboard(...args),
  };
});

import ProfilePage from '../../src/features/student/ProfilePage.jsx';
import StudentDashboardPage from '../../src/features/student/StudentDashboardPage.jsx';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import { RequireRole } from '../../src/app/RouteGuards.jsx';

describe('Profile Completion & Profile Management Enhancement', () => {
  beforeEach(() => {
    mockUseAuth.mockReset();
  });

  it('provides all 12 required departments, separate branches, and name helpers', () => {
    expect(DEPARTMENTS).toHaveLength(12);
    expect(DEPARTMENTS).toContain('Automobile Engineering');
    expect(DEPARTMENTS).toContain('Artificial Intelligence & Machine Learning');
    expect(DEPARTMENTS).toContain('Workshop');
    expect(BRANCHES.length).toBeGreaterThan(0);

    expect(composeFullName({ firstName: 'Aarav', middleName: 'Rajesh', surname: 'Patil' })).toBe(
      'Aarav Rajesh Patil',
    );
    expect(composeFullName({ firstName: 'Aarav', middleName: '', surname: 'Patil' })).toBe('Aarav Patil');
    expect(splitFullName('Aarav Rajesh Patil')).toEqual({
      firstName: 'Aarav',
      middleName: 'Rajesh',
      surname: 'Patil',
    });
    expect(splitFullName('246009', '246009')).toEqual({
      firstName: '',
      middleName: '',
      surname: '',
    });

    expect(isProfileComplete({ role: 'student', profile_completed: false })).toBe(false);
    expect(isProfileComplete({ role: 'student', profile_completed: true })).toBe(true);
  });

  it('blocks dashboard routes and redirects incomplete profiles to /profile', () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: {
        id: 'stu-1',
        role: 'student',
        enrollment_number: '246009',
        full_name: '246009',
        is_active: true,
        must_change_password: false,
        profile_completed: false,
      },
    });

    render(
      <MemoryRouter initialEntries={['/student']}>
        <Routes>
          <Route
            path="/student"
            element={
              <RequireRole roles={['student']}>
                <div>Student Dashboard</div>
              </RequireRole>
            }
          />
          <Route path="/profile" element={<div>Mandatory Profile Completion</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('Student Dashboard')).not.toBeInTheDocument();
    expect(screen.getByText('Mandatory Profile Completion')).toBeInTheDocument();
  });

  it('shows red mandatory banner for incomplete profile, saves structured fields, and redirects to role home', async () => {
    const user = userEvent.setup();
    const saveProfile = vi.fn().mockResolvedValue({
      id: 'stu-1',
      role: 'student',
      enrollment_number: '246009',
      first_name: 'Aarav',
      middle_name: null,
      surname: 'Patil',
      full_name: 'Aarav Patil',
      department: 'Computer Engineering',
      branch: 'Computer Engineering',
      profile_completed: true,
    });

    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: {
        id: 'stu-1',
        role: 'student',
        enrollment_number: '246009',
        full_name: '246009',
        email: '',
        department: '',
        branch: '',
        is_active: true,
        must_change_password: false,
        profile_completed: false,
      },
      saveProfile,
      finishPasswordChange: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/student" element={<div>Student Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Complete your profile to continue. All required details must be filled in.');
    expect(screen.queryByLabelText(/Department/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/First Name/i), 'Aarav');
    await user.type(screen.getByLabelText(/Surname/i), 'Patil');
    await user.type(screen.getByLabelText(/Email \(Optional\)/i), 'aarav.patil@example.com');
    await user.selectOptions(screen.getByLabelText(/Branch/i), 'Computer Engineering');
    await user.click(screen.getByRole('button', { name: /Save & Continue/i }));

    await waitFor(() => {
      expect(saveProfile).toHaveBeenCalledWith({
        firstName: 'Aarav',
        middleName: '',
        surname: 'Patil',
        email: 'aarav.patil@example.com',
        department: '',
        branch: 'Computer Engineering',
        designation: '',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Student Home')).toBeInTheDocument();
    });
  });

  it('renders locked-by-default view for complete profiles and supports Edit Profile and Change Password', async () => {
    const user = userEvent.setup();
    const saveProfile = vi.fn().mockResolvedValue({
      id: 'tch-1',
      role: 'teacher',
      first_name: 'Meera',
      middle_name: 'S',
      surname: 'Deshmukh',
      full_name: 'Meera S Deshmukh',
      email: 'meera@gpcs.edu',
      department: 'Science and Humanities',
      branch: 'First Year / Common',
      designation: 'Senior Lecturer',
      profile_completed: true,
    });
    const finishPasswordChange = vi.fn().mockResolvedValue({ id: 'tch-1', role: 'teacher' });

    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: {
        id: 'tch-1',
        role: 'teacher',
        first_name: 'Meera',
        middle_name: '',
        surname: 'Deshmukh',
        full_name: 'Meera Deshmukh',
        email: 'meera@gpcs.edu',
        department: 'Science and Humanities',
        branch: 'First Year / Common',
        designation: 'Lecturer',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
      saveProfile,
      finishPasswordChange,
    });

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Locked-by-default read-only view
    expect(screen.getByText('Meera Deshmukh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Profile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change Password' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/First Name/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Current Password/i)).not.toBeInTheDocument();

    // Open Edit Profile & test Cancel
    await user.click(screen.getByRole('button', { name: 'Edit Profile' }));
    expect(screen.getByLabelText(/First Name/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(/First Name/i)).not.toBeInTheDocument();

    // Open Edit Profile & Save Changes (staff login email must be disabled/read-only, Department & Branch visible)
    await user.click(screen.getByRole('button', { name: 'Edit Profile' }));
    expect(screen.getByLabelText(/Department/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Branch/i)).toBeInTheDocument();
    const staffEmailInput = screen.getByLabelText(/Login Email/i);
    expect(staffEmailInput).toBeDisabled();
    expect(screen.getByText('Login email cannot be changed from Profile.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Middle Name/i), 'S');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(saveProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: 'Meera',
          middleName: 'S',
          surname: 'Deshmukh',
          email: 'meera@gpcs.edu',
        }),
      );
      expect(screen.getByRole('status')).toHaveTextContent('Profile successfully updated.');
    });

    // Open Change Password & submit
    await user.click(screen.getByRole('button', { name: 'Change Password' }));
    await user.type(screen.getByLabelText(/Current Password/i), 'OldPass@123');
    await user.type(screen.getByLabelText(/^New Password/i), 'NewStrong@456');
    await user.type(screen.getByLabelText(/Confirm New Password/i), 'NewStrong@456');
    await user.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(finishPasswordChange).toHaveBeenCalledWith('NewStrong@456', 'OldPass@123');
      expect(screen.getByRole('status')).toHaveTextContent('Password successfully updated.');
    });
  });

  it('renders college-branded student header and simplified 2-card Student Dashboard', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      logout: vi.fn(),
      profile: {
        id: 'stu-1',
        role: 'student',
        enrollment_number: '246009',
        first_name: 'Aarav',
        surname: 'Patil',
        full_name: 'Aarav Patil',
        branch: 'Computer Engineering',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
    });
    mockStudentFetchDashboard.mockResolvedValue({
      activeMembership: {
        batches: { name: 'S1', department: 'Computer Engineering', semester: 1, academic_years: { label: '2026-27' } },
      },
      teachers: [],
      assignments: [{ id: 'a-1', is_open: true, practicals: { number: 1, title: 'Email', is_active: true }, practical_versions: { title: 'Email', max_marks: 20, version_number: 1 }, subjects: { code: 'PC101' } }],
      attempts: [{ id: 'att-1', practical_assignment_id: 'a-1', status: 'submitted' }],
      evaluations: [{ id: 'ev-1', attempt_id: 'att-1', total_marks: 18, max_marks: 20 }],
      activePermissions: [],
    });

    render(
      <MemoryRouter initialEntries={['/student']}>
        <Routes>
          <Route
            path="/student"
            element={
              <PortalLayout>
                <StudentDashboardPage />
              </PortalLayout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('Enrollment No.');

    expect(document.querySelector('.vll-portal-banner')).toBeNull();
    const topbar = document.querySelector('.vll-topbar-compact');
    expect(topbar).toHaveTextContent('Government Polytechnic, Chhatrapati Sambhajinagar');
    expect(topbar).not.toHaveTextContent('Virtual Language Lab');
    expect(document.querySelector('.vll-student-app-title')).toHaveTextContent('Virtual Language Lab');
    expect(screen.queryByText('Role: STUDENT')).not.toBeInTheDocument();

    const statLabels = Array.from(document.querySelectorAll('.vll-stat-label')).map((el) => el.textContent);
    expect(statLabels).toEqual(['Enrollment No.', 'Assigned Practicals']);
    expect(screen.getByText('246009')).toBeInTheDocument();
    expect(screen.queryByText('Submitted Attempts')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Results' })).toBeInTheDocument();
  });
});
