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
    teacherSaveEvaluation: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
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
    prompt: 'Q1. What is the primary purpose of a professional email when applying for an internship?',
    config_json: {
      options: [
        { id: 'a', text: 'A. To communicate casually with friends.' },
        { id: 'b', text: 'B. To formally introduce yourself and communicate your application clearly.' },
      ],
    },
    max_marks: 1,
  },
  {
    id: 'act-8',
    sort_order: 8,
    activity_type: 'email_draft',
    grading_mode: 'manual',
    prompt: 'Q8. Write a complete formal internship application email.',
    config_json: { fields: ['to', 'subject', 'body', 'signature'], suggestedWords: '120-180', noPrefill: true },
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
    expect(screen.getByText(/0 of 2 activities answered/i)).toBeInTheDocument();
    expect(screen.getByText(/ByteCraft Technologies/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ms\. Neha Sharma/i).length).toBeGreaterThan(0);
    // No prefilled To field when noPrefill: true
    expect(screen.getByLabelText(/^To$/i)).toHaveValue('');
    expect(screen.getByLabelText(/^Signature$/i)).toBeInTheDocument();
    expect(screen.getByText(/This practical allows only one final submission/i)).toBeInTheDocument();

    // Paste & drop deterrents on Email Body
    const emailBody = screen.getByLabelText(/^Email Body$/i);
    fireEvent.paste(emailBody);
    expect(screen.getByText(/Pasting content is disabled for this activity/i)).toBeInTheDocument();
    fireEvent.keyDown(emailBody, { key: 'v', ctrlKey: true });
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
    expect(screen.getAllByText(/10 \/ 12/i).length).toBeGreaterThan(0);
  });

  it('shows assigned scenario, 20-mark rubric, auto/manual/final score breakdown, draft save, and publish for teacher', async () => {
    const teacherActivities = [
      { ...activitiesFixture[0], max_marks: 8 },
      activitiesFixture[1],
    ];
    const teacherReviewBase = {
      attempt: {
        id: 'att-1',
        practical_assignment_id: 'pa-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'submitted',
        auto_score: 5,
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
      activities: teacherActivities,
      responses: [
        { activity_id: 'act-1', response_json: { selectedOptionId: 'c' }, is_correct: true, auto_marks: 5 },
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
        { id: 'c1', label: 'Correct recipient, salutation, and subject', maxMarks: 2 },
        { id: 'c2', label: 'Clear purpose and internship role', maxMarks: 2 },
        { id: 'c3', label: 'Relevant skills and project details', maxMarks: 2 },
        { id: 'c4', label: 'Correct company and scenario details', maxMarks: 2 },
        { id: 'c5', label: 'Professional tone, grammar, and organization', maxMarks: 2 },
        { id: 'c6', label: 'Proper closing, signature, and resume attachment mention', maxMarks: 2 },
      ],
      answerKeysByActivity: {
        'act-1': { correctOptionId: 'b' },
      },
    };
    api.teacherFetchAttemptReview
      .mockResolvedValueOnce(teacherReviewBase)
      .mockResolvedValue({
        ...teacherReviewBase,
        evaluation: { id: 'ev-1', total_marks: 15, max_marks: 20, feedback: 'Good structure.', is_published: false },
        rubricScores: [{ activity_id: 'act-8', marks_awarded: 10, remarks: '' }],
      });
    api.teacherSaveEvaluation.mockResolvedValue({ id: 'ev-1' });

    render(
      <MemoryRouter initialEntries={['/teacher/attempts/att-1']}>
        <Routes>
          <Route path="/teacher/attempts/:attemptId" element={<TeacherReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Student's Assigned Scenario/i);
    expect(screen.getByText(/Email Writing Rubric \(12 Marks Total\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Correct recipient, salutation, and subject/i)).toBeInTheDocument();
    expect(screen.getByText(/Expected Answer:/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enable Resubmission/i })).not.toBeInTheDocument();

    // Verify Auto (5/8), Email (0/12), Final (5/20) breakdown
    expect(screen.getAllByText('5 / 8').length).toBeGreaterThan(0);
    expect(screen.getByText('0 / 12')).toBeInTheDocument();
    expect(screen.getByText('5 / 20')).toBeInTheDocument();

    // Score via 6-criterion rubric (5 criteria * 2 = 10/12)
    fireEvent.change(screen.getByLabelText(/Correct recipient, salutation, and subject/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Clear purpose and internship role/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Relevant skills and project details/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Correct company and scenario details/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Professional tone, grammar, and organization/i), { target: { value: '2' } });
    expect(screen.getByText('10 / 12')).toBeInTheDocument();
    expect(screen.getByText('15 / 20')).toBeInTheDocument();

    // Out-of-range manual email marks (> 12) rejected before calling RPC
    fireEvent.change(screen.getByLabelText(/Email Writing Marks/i), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await screen.findByText(/marks must be between 0 and 12/i);
    expect(api.teacherSaveEvaluation).not.toHaveBeenCalled();

    // Enter 10/12 for Email Writing -> Final total updates to 15/20
    fireEvent.change(screen.getByLabelText(/Email Writing Marks/i), { target: { value: '10' } });
    expect(screen.getByText('10 / 12')).toBeInTheDocument();
    expect(screen.getByText('15 / 20')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Teacher Feedback/i), { target: { value: 'Good structure.' } });

    // Save Draft
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() =>
      expect(api.teacherSaveEvaluation).toHaveBeenCalledWith({
        attemptId: 'att-1',
        totalMarks: 15,
        feedback: 'Good structure.',
        publish: false,
        rubric: [{ activity_id: 'act-8', marks_awarded: 10, remarks: '' }],
      }),
    );

    // Publish
    fireEvent.click(screen.getByRole('button', { name: /Publish Marks & Feedback/i }));
    await waitFor(() =>
      expect(api.teacherSaveEvaluation).toHaveBeenCalledWith({
        attemptId: 'att-1',
        totalMarks: 15,
        feedback: 'Good structure.',
        publish: true,
        rubric: [{ activity_id: 'act-8', marks_awarded: 10, remarks: '' }],
      }),
    );
  });
});
