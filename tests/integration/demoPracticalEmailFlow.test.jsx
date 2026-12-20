import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import StudentPracticalRunnerPage from '../../src/features/student/StudentPracticalRunnerPage.jsx';
import StudentSubmissionStatusPage from '../../src/features/student/StudentSubmissionStatusPage.jsx';
import TeacherReviewPage from '../../src/features/teacher/TeacherReviewPage.jsx';
import * as api from '../../src/lib/api.js';

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    studentFetchPracticalWorkspace: vi.fn(),
    studentSaveResponse: vi.fn(),
    studentSubmitAttempt: vi.fn(),
    teacherFetchAttemptReview: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const scenarioFixture = {
  company: 'ByteCraft Technologies',
  hrManager: 'Ms. Neha Sharma',
  hrEmail: 'neha.sharma@bytecraft.demo.vll',
  role: 'Web Development Intern',
  duration: '6 Weeks',
  skill: 'HTML, CSS, JavaScript',
  project: 'Student Attendance Management System',
  challenge: 'Explain how you contributed to a team project and what module you personally developed.',
};

const activitiesFixture = [
  {
    id: 'act-1',
    sort_order: 1,
    activity_type: 'single_choice',
    grading_mode: 'auto',
    prompt: 'Activity A — Q1. Which subject line is most appropriate?',
    config_json: { options: [{ id: 'c', text: 'C. Application for Software Development Internship' }] },
    max_marks: 1,
  },
  {
    id: 'act-8',
    sort_order: 8,
    activity_type: 'email_draft',
    grading_mode: 'manual',
    prompt: 'Activity C — Q8. Write a professional email.',
    config_json: { fields: ['to', 'subject', 'body', 'signature'], suggestedWords: '120-180' },
    max_marks: 12,
  },
];

describe('Demo Practical 1: Professional Email Writing', () => {
  it('displays assigned scenario, prefills To, enforces single-attempt warning & confirmation modal for student', async () => {
    const inProgressWorkspace = {
      assignment: {
        id: 'pa-1',
        is_open: true,
        practicals: { number: 1, title: 'Professional Email Writing' },
        subjects: { code: 'PC101', name: 'Professional Communication' },
        practical_versions: {
          version_number: 1,
          title: 'Professional Email Writing',
          practical_type: 'mixed',
          max_marks: 20,
          config_json: { maxAttempts: 1, hasScenario: true },
        },
      },
      activities: activitiesFixture,
      attempts: [{ id: 'att-1', attempt_number: 1, status: 'in_progress' }],
      activeAttempt: { id: 'att-1', attempt_number: 1, status: 'in_progress' },
      responses: [],
      evaluation: null,
      rubricScores: [],
      hasResubmissionPermission: false,
      scenario: scenarioFixture,
    };

    const submittedWorkspace = {
      ...inProgressWorkspace,
      attempts: [{ id: 'att-1', attempt_number: 1, status: 'submitted', submitted_at: '2026-12-20T17:00:00Z', is_late: false }],
      activeAttempt: { id: 'att-1', attempt_number: 1, status: 'submitted', submitted_at: '2026-12-20T17:00:00Z', is_late: false },
    };

    api.studentFetchPracticalWorkspace
      .mockResolvedValueOnce(inProgressWorkspace)
      .mockResolvedValueOnce(submittedWorkspace);
    api.studentSaveResponse.mockResolvedValue({});
    api.studentSubmitAttempt.mockResolvedValue({ id: 'att-1', status: 'submitted', is_late: false });

    render(
      <MemoryRouter initialEntries={['/student/practicals/pa-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<StudentPracticalRunnerPage />} />
          <Route path="/student/practicals/:assignmentId/status" element={<StudentSubmissionStatusPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Your Assigned Scenario/i);
    expect(screen.getByText(/ByteCraft Technologies/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ms\. Neha Sharma/i).length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue('neha.sharma@bytecraft.demo.vll')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Signature$/i)).toBeInTheDocument();
    expect(screen.getByText(/This practical allows only one final submission/i)).toBeInTheDocument();

    // Paste deterrent on Email Body
    const emailBody = screen.getByLabelText(/^Email Body$/i);
    fireEvent.paste(emailBody);
    expect(screen.getByText(/Pasting content is disabled for this activity/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Submit Practical/i }));
    await screen.findByText(/Confirm Final Submission/i);
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => expect(api.studentSubmitAttempt).toHaveBeenCalledWith('att-1'));
    await screen.findByText(/Practical Submitted Successfully/i);
    expect(screen.getAllByText(/Submitted — Awaiting Teacher Evaluation/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Pending Teacher Evaluation/i)).toBeInTheDocument();
  });

  it('displays marks, feedback, and rubric breakdown on student status page after teacher evaluation', async () => {
    api.studentFetchPracticalWorkspace.mockResolvedValueOnce({
      assignment: {
        id: 'pa-1',
        is_open: true,
        practicals: { number: 1, title: 'Professional Email Writing' },
        subjects: { code: 'PC101', name: 'Professional Communication' },
        practical_versions: {
          version_number: 1,
          title: 'Professional Email Writing',
          practical_type: 'mixed',
          max_marks: 20,
          config_json: { maxAttempts: 1, hasScenario: true },
        },
      },
      activities: activitiesFixture,
      attempts: [{ id: 'att-1', attempt_number: 1, status: 'evaluated', submitted_at: '2026-12-20T17:00:00Z' }],
      activeAttempt: { id: 'att-1', attempt_number: 1, status: 'evaluated', submitted_at: '2026-12-20T17:00:00Z' },
      responses: [],
      evaluation: {
        id: 'ev-1',
        total_marks: 17,
        max_marks: 20,
        feedback: 'Well-structured internship email with clear project details.',
        published_at: '2026-12-20T18:00:00Z',
        profiles: { full_name: 'Prof. Sharma' },
      },
      rubricScores: [{ id: 'rs-1', activity_id: 'act-8', marks_awarded: 10, remarks: 'Polite closing' }],
      hasResubmissionPermission: false,
      scenario: scenarioFixture,
    });

    render(
      <MemoryRouter initialEntries={['/student/practicals/pa-1/status']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId/status" element={<StudentSubmissionStatusPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Practical Evaluated/i);
    expect(screen.getByText(/Score: 17 \/ 20/i)).toBeInTheDocument();
    expect(screen.getByText(/Well-structured internship email/i)).toBeInTheDocument();
    expect(screen.getByText(/Prof\. Sharma/i)).toBeInTheDocument();
    expect(screen.getByText(/10 \/ 12/i)).toBeInTheDocument();
  });

  it('shows assigned scenario and 20-mark rubric to teacher and hides resubmission button for single-attempt practical', async () => {
    api.teacherFetchAttemptReview.mockResolvedValue({
      attempt: {
        id: 'att-1',
        practical_assignment_id: 'pa-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'submitted',
        auto_score: 7,
        profiles: { full_name: 'Aarav Patil', enrollment_number: '246009' },
        practical_assignments: {
          batches: { name: 'S1' },
          subjects: { code: 'PC101', name: 'Professional Communication' },
          practicals: { number: 1, title: 'Professional Email Writing' },
        },
        practical_versions: {
          version_number: 1,
          max_marks: 20,
          config_json: { maxAttempts: 1, hasScenario: true },
        },
      },
      activities: activitiesFixture,
      responses: [
        {
          activity_id: 'act-8',
          response_json: {
            to: 'neha.sharma@bytecraft.demo.vll',
            subject: 'Application for Web Development Internship',
            body: 'Dear Ms. Sharma, I am writing to apply...',
            signature: 'Sincerely, Aarav Patil',
          },
        },
      ],
      evaluation: null,
      rubricScores: [],
      permissions: [],
      attemptHistory: [],
      scenario: scenarioFixture,
      rubricCriteria: [
        { id: 'r1', label: 'Subject line and email format', maxMarks: 2 },
        { id: 'r2', label: 'Professional greeting and tone', maxMarks: 2 },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/teacher/attempts/att-1']}>
        <Routes>
          <Route path="/teacher/attempts/:attemptId" element={<TeacherReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Student's Assigned Scenario/i);
    expect(screen.getByText(/Evaluation Rubric Criteria \(20 Marks Total\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Subject line and email format/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enable Resubmission/i })).not.toBeInTheDocument();
  });
});
