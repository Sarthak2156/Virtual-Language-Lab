import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import StudentDashboardPage from '../../src/features/student/StudentDashboardPage.jsx';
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
    studentFetchDashboard: vi.fn(),
    fetchNotifications: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('Student App-Style Dashboard, Bell & Bottom Navigation', () => {
  it('renders notification bell with unread count, bottom nav without sidebar, My Tasks Continue/View Tasks, and /student/tasks', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      logout: vi.fn(),
      profile: {
        id: 'stu-1',
        role: 'student',
        full_name: 'Aarav Kulkarni',
        enrollment_number: '246009',
        department: 'Computer Engineering',
        branch: 'CO',
        is_active: true,
        profile_completed: true,
      },
    });

    api.fetchNotifications.mockResolvedValue([
      { id: 'n1', title: 'New Practical', is_read: false },
      { id: 'n2', title: 'Result Published', is_read: false },
      { id: 'n3', title: 'Old Note', is_read: true },
    ]);

    api.studentFetchDashboard.mockResolvedValue({
      activeMembership: {
        batches: {
          name: 'CO-A',
          department: 'Computer Engineering',
          semester: 4,
          academic_years: { label: '2026-27' },
        },
      },
      teachers: [
        {
          id: 't1',
          subjects: { code: 'ENG101', name: 'Communication Skills' },
          profiles: { full_name: 'Prof. Sharma' },
        },
      ],
      assignments: [
        {
          id: 'asg-1',
          is_open: true,
          due_at: '2026-12-30T10:00:00Z',
          practicals: { number: 1, title: 'Phonetics Lab', is_active: true },
          practical_versions: { title: 'Phonetics Lab', max_marks: 20, version_number: 1 },
          subjects: { code: 'ENG101' },
        },
      ],
      attempts: [
        { id: 'att-1', practical_assignment_id: 'asg-1', status: 'in_progress', is_late: false },
      ],
      evaluations: [],
      activePermissions: [],
    });

    render(
      <MemoryRouter initialEntries={['/student']}>
        <Routes>
          <Route path="/student" element={<PortalLayout><StudentDashboardPage section="home" /></PortalLayout>} />
          <Route path="/student/tasks" element={<PortalLayout><StudentDashboardPage section="tasks" /></PortalLayout>} />
          <Route path="/notifications" element={<PortalLayout><div>Notifications Screen</div></PortalLayout>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('My Tasks');
    expect(screen.getByText('Ready to improve your communication skills today?')).toBeInTheDocument();
    expect(screen.getByText('1 pending')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/student/practicals/asg-1');

    // Bottom nav exists with all 5 items and no left sidebar, no header Sign Out, header bell present
    expect(document.querySelector('.vll-sidebar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign Out' })).not.toBeInTheDocument();
    const headerBell = screen.getByRole('link', { name: 'Notifications (2 unread)' });
    expect(headerBell).toHaveClass('vll-bell-btn');
    expect(headerBell).toHaveTextContent('2');

    const bottomNav = screen.getByRole('navigation', { name: 'Student navigation' });
    expect(bottomNav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Tasks' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Results' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument();
    expect(document.querySelector('.vll-student-bottom-dot')).not.toBeNull();

    // Bottom nav Notifications icon also shows unread count (2)
    const notifBadge = screen.getByLabelText('2 unread');
    expect(notifBadge).toHaveTextContent('2');

    // Navigate to My Tasks and verify filter buttons + header bell persists
    fireEvent.click(screen.getByRole('link', { name: 'My Tasks' }));
    await screen.findByText('Assigned Practicals');
    expect(screen.getAllByText('#1: Phonetics Lab').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pending' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Graded' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notifications (2 unread)' })).toHaveClass('vll-bell-btn');

    // Navigate via header bell to Notifications
    fireEvent.click(screen.getByRole('link', { name: 'Notifications (2 unread)' }));
    await screen.findByText('Notifications Screen');
  });
});
