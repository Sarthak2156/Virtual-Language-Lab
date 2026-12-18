import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AuthView from '../../src/views/AuthView.jsx';
import App from '../../src/App.jsx';

vi.mock('../../src/services/teacherService.js', () => ({
  fetchTeacherDashboardData: vi.fn(async () => ({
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
    practicals: [
      { id: 'practical-3', practical_number: 3, subject_code: '7G502' },
      { id: 'practical-8', practical_number: 8, subject_code: '7G602', rubric_config: [] },
    ],
    attempts: [],
    submissions: [],
    evaluations: [],
  })),
  saveEmailEvaluation: vi.fn(),
  updateAttemptEvaluationSummary: vi.fn(),
  updatePracticalRubric: vi.fn(),
}));

describe('Authentication & Role Views', () => {
  it('renders college-branded AuthView with original logo, exact description, and tabs without MSBTE claims', () => {
    render(
      <AuthView
        isConfigured
        onLoginStudent={vi.fn()}
        onRegisterStudent={vi.fn()}
        onLoginTeacher={vi.fn()}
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
    expect(screen.getByRole('tab', { name: 'Student Login' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Student Registration' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Teacher Login' })).toBeInTheDocument();
    expect(screen.queryByText(/MSBTE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Autonomous Diploma Engineering Institute/i)).not.toBeInTheDocument();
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
    expect(await screen.findByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Practical' })).not.toBeInTheDocument();
  });
});
