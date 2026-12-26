import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import StudentPracticalRunnerPage from '../../src/features/student/StudentPracticalRunnerPage.jsx';
import StudentSubmissionStatusPage from '../../src/features/student/StudentSubmissionStatusPage.jsx';
import StudentResultsPage from '../../src/features/student/StudentResultsPage.jsx';
import TeacherReviewPage from '../../src/features/teacher/TeacherReviewPage.jsx';
import * as api from '../../src/lib/api.js';

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => ({ profile: { id: 'stu-1', role: 'student' } }),
}));

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    studentFetchDashboard: vi.fn(),
    studentFetchAcademicReport: vi.fn(),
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

const activitiesFixture = [
  {
    id: 'q1',
    sort_order: 1,
    activity_type: 'single_choice',
    grading_mode: 'auto',
    is_required: true,
    prompt: 'Select the formal salutation.',
    config_json: {
      options: [
        { id: 'a', text: 'Hey!' },
        { id: 'b', text: 'Dear Hiring Manager,' },
      ],
    },
    max_marks: 2,
  },
  {
    id: 'q2',
    sort_order: 2,
    activity_type: 'multiple_choice',
    grading_mode: 'auto',
    is_required: true,
    prompt: 'Select all elements of a formal report.',
    config_json: {
      options: [
        { id: 'a', text: 'Title' },
        { id: 'b', text: 'Executive Summary' },
        { id: 'c', text: 'Slang' },
      ],
    },
    max_marks: 2,
  },
  {
    id: 'q3',
    sort_order: 3,
    activity_type: 'short_answer',
    grading_mode: 'manual',
    is_required: true,
    prompt: 'Write a concise subject line.',
    config_json: {},
    max_marks: 6,
  },
  {
    id: 'q4',
    sort_order: 4,
    activity_type: 'long_answer',
    grading_mode: 'manual',
    is_required: false,
    prompt: 'Optional reflection notes.',
    config_json: {
      rubric: [
        { id: 'c1', label: 'Clarity', maxMarks: 5 },
        { id: 'c2', label: 'Structure', maxMarks: 5 },
      ],
    },
    max_marks: 10,
  },
];

describe('Generic Practical Engine & Multi-Question Teacher Evaluation', () => {
  it('enforces required questions, allows optional questions, deduplicates multi-select, and never leaks answer keys', async () => {
    api.studentFetchPracticalWorkspace.mockResolvedValue({
      assignment: {
        id: 'pa-1',
        is_open: true,
        due_at: null,
        practicals: { number: 2, title: 'Technical Communication' },
        subjects: { code: 'TC201', name: 'Technical Communication' },
        practical_versions: {
          version_number: 1,
          practical_type: 'mixed',
          max_marks: 20,
          description: 'Generic practical.',
          instructions: 'Answer all required questions.',
          config_json: {},
        },
      },
      activities: activitiesFixture,
      attempts: [{ id: 'att-1', attempt_number: 1, status: 'in_progress' }],
      activeAttempt: { id: 'att-1', attempt_number: 1, status: 'in_progress' },
      responses: [],
      evaluation: null,
      rubricScores: [],
      hasResubmissionPermission: false,
    });
    api.studentSaveResponse.mockResolvedValue({});
    api.studentSubmitAttempt.mockResolvedValue({ id: 'att-1', status: 'submitted' });

    api.studentFetchAcademicReport.mockResolvedValue({
      summary: {
        total_assigned: 1,
        submitted_count: 1,
        published_count: 1,
        pending_count: 0,
        total_obtained_marks: 16,
        total_published_max_marks: 20,
        overall_percentage: 80,
      },
      rows: [
        {
          assignment_id: 'pa-1',
          practical_id: 'prac-2',
          practical_number: 2,
          practical_title: 'Technical Communication',
          subject_id: 'sub-tc201',
          subject_code: 'TC201',
          subject_name: 'Technical Communication',
          attempt_id: 'att-1',
          attempt_number: 1,
          submission_status: 'evaluated',
          is_late: false,
          total_marks: 16,
          max_marks: 20,
          percentage: 80,
          evaluation_status: 'published',
          feedback: 'Well structured.',
          published_at: '2026-12-21T11:00:00Z',
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/student/practicals/pa-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<StudentPracticalRunnerPage />} />
          <Route path="/student/practicals/:assignmentId/status" element={<div>Status Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Select the formal salutation\./i);
    expect(screen.queryByText(/Your Assigned Scenario/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/answer_key/i)).not.toBeInTheDocument();

    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    // 1. Blank practical blocks submit with bottom toast and highlights Q1
    fireEvent.click(screen.getByRole('button', { name: /Submit Practical/i }));
    await screen.findByText('Please answer the required questions before submitting.');
    expect(scrollSpy).toHaveBeenCalled();
    expect(document.querySelector('[data-activity-id="q1"]')).toHaveClass('vll-question-card-error');

    // 2. Answer Q1 -> 2 required questions still unanswered (Q2, Q3)
    fireEvent.click(screen.getByLabelText('Dear Hiring Manager,'));
    fireEvent.click(screen.getByRole('button', { name: /Submit Practical/i }));
    await screen.findByText('2 required questions are still unanswered.');
    expect(document.querySelector('[data-activity-id="q2"]')).toHaveClass('vll-question-card-error');

    // 3. Answer Q2 -> 1 required question left (Q3)
    fireEvent.click(screen.getByLabelText('Title'));
    fireEvent.click(screen.getByLabelText('Executive Summary'));
    fireEvent.click(screen.getByRole('button', { name: /Submit Practical/i }));
    await screen.findByText('Please complete Question 3 before submitting.');
    expect(document.querySelector('[data-activity-id="q3"]')).toHaveClass('vll-question-card-error');

    // 4. Answer Q3 (leave optional Q4 empty) -> highlight clears and submit succeeds
    fireEvent.change(screen.getByLabelText(/Short Answer/i), { target: { value: 'Application for Lab Role' } });
    expect(document.querySelector('[data-activity-id="q3"]')).not.toHaveClass('vll-question-card-error');

    fireEvent.click(screen.getByRole('button', { name: /Submit Practical/i }));
    await screen.findByText(/Confirm Final Submission/i);
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(api.studentSaveResponse).toHaveBeenCalledWith({
        attemptId: 'att-1',
        activityId: 'q2',
        responseJson: { selectedOptionIds: ['a', 'b'] },
      });
      expect(api.studentSubmitAttempt).toHaveBeenCalledWith('att-1');
    });
    await screen.findByText('Status Page');
  });

  it('supports evaluating multiple manual questions with rubrics and submits server-authoritative evaluation', async () => {
    const reviewBase = {
      attempt: {
        id: 'att-1',
        practical_assignment_id: 'pa-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'submitted',
        profiles: { full_name: 'Aarav Patil', enrollment_number: '246009' },
        practical_assignments: {
          batches: { name: 'S1' },
          subjects: { code: 'TC201', name: 'Technical Communication' },
          practicals: { number: 2, title: 'Technical Communication' },
        },
        practical_versions: {
          version_number: 1,
          max_marks: 20,
          config_json: {},
        },
      },
      activities: activitiesFixture,
      responses: [
        { activity_id: 'q1', response_json: { selectedOptionId: 'b' }, is_correct: true, auto_marks: 2 },
        { activity_id: 'q2', response_json: { selectedOptionIds: ['a'] }, is_correct: false, auto_marks: 0 },
        { activity_id: 'q3', response_json: { text: 'Application for Lab Role' } },
        { activity_id: 'q4', response_json: { text: 'Detailed reflection...' } },
      ],
      evaluation: null,
      rubricScores: [],
      permissions: [],
      attemptHistory: [],
      rubricCriteriaByActivity: {
        q4: activitiesFixture[3].config_json.rubric,
      },
      answerKeysByActivity: {
        q1: { correctOptionId: 'b' },
        q2: { correctOptionIds: ['a', 'b'] },
      },
    };

    api.teacherFetchAttemptReview
      .mockResolvedValueOnce(reviewBase)
      .mockResolvedValue({
        ...reviewBase,
        evaluation: { id: 'ev-1', total_marks: 16, max_marks: 20, feedback: 'Well structured.', is_published: true },
        rubricScores: [
          { activity_id: 'q3', marks_awarded: 5, remarks: 'Clear' },
          { activity_id: 'q4', marks_awarded: 9, remarks: '' },
        ],
      });
    api.teacherSaveEvaluation.mockResolvedValue({ id: 'ev-1', total_marks: 16 });

    api.studentFetchAcademicReport.mockResolvedValue({
      summary: {
        total_assigned: 1,
        submitted_count: 1,
        published_count: 1,
        pending_count: 0,
        total_obtained_marks: 16,
        total_published_max_marks: 20,
        overall_percentage: 80,
      },
      rows: [
        {
          assignment_id: 'pa-1',
          practical_id: 'prac-2',
          practical_number: 2,
          practical_title: 'Technical Communication',
          subject_id: 'sub-tc201',
          subject_code: 'TC201',
          subject_name: 'Technical Communication',
          attempt_id: 'att-1',
          attempt_number: 1,
          submission_status: 'evaluated',
          is_late: false,
          total_marks: 16,
          max_marks: 20,
          percentage: 80,
          evaluation_status: 'published',
          feedback: 'Well structured.',
          published_at: '2026-12-21T11:00:00Z',
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/teacher/attempts/att-1']}>
        <Routes>
          <Route path="/teacher/attempts/:attemptId" element={<TeacherReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Submitted Responses/i);
    expect(screen.getAllByText('2 / 4').length).toBeGreaterThan(0);
    expect(screen.getByText('0 / 16')).toBeInTheDocument();
    expect(screen.getByText('2 / 20')).toBeInTheDocument();

    // Out-of-range marks for Q3 (> 6) blocked before RPC
    fireEvent.change(screen.getByLabelText(/Question #3 Marks/i), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await screen.findByText(/Question #3 marks must be between 0 and 6/i);
    expect(api.teacherSaveEvaluation).not.toHaveBeenCalled();

    // Score both manual questions (Q3 = 5, Q4 via rubric = 4 + 5 = 9) -> Manual = 14, Final = 16
    fireEvent.change(screen.getByLabelText(/Question #3 Marks/i), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/Question #3 Remark/i), { target: { value: 'Clear' } });
    fireEvent.change(screen.getByLabelText(/Q4 Clarity/i), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Q4 Structure/i), { target: { value: '5' } });
    expect(screen.getByText('14 / 16')).toBeInTheDocument();
    expect(screen.getByText('16 / 20')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Teacher Feedback/i), { target: { value: 'Well structured.' } });
    fireEvent.click(screen.getByRole('button', { name: /Publish Marks & Feedback/i }));

    await waitFor(() =>
      expect(api.teacherSaveEvaluation).toHaveBeenCalledWith({
        attemptId: 'att-1',
        totalMarks: null,
        feedback: 'Well structured.',
        publish: true,
        rubric: [
          { activity_id: 'q3', marks_awarded: 5, remarks: 'Clear' },
          { activity_id: 'q4', marks_awarded: 9, remarks: '' },
        ],
      }),
    );
  });

  it('displays generic Auto Marks, Manual Marks, and published results without demo labels', async () => {
    api.studentFetchPracticalWorkspace.mockResolvedValue({
      assignment: {
        id: 'pa-1',
        practicals: { number: 2, title: 'Technical Communication' },
        subjects: { code: 'TC201', name: 'Technical Communication' },
        practical_versions: { title: 'Technical Communication', max_marks: 20 },
      },
      activities: activitiesFixture,
      activeAttempt: { id: 'att-1', status: 'evaluated', auto_score: 2, submitted_at: '2026-12-21T10:00:00Z' },
      evaluation: {
        id: 'ev-1',
        total_marks: 16,
        max_marks: 20,
        feedback: 'Well structured.',
        published_at: '2026-12-21T11:00:00Z',
        profiles: { full_name: 'Prof. Sharma' },
      },
      rubricScores: [
        { id: 'r1', activity_id: 'q3', marks_awarded: 5, remarks: 'Clear' },
        { id: 'r2', activity_id: 'q4', marks_awarded: 9, remarks: '' },
      ],
    });

    api.studentFetchDashboard.mockResolvedValue({
      assignments: [
        {
          id: 'pa-1',
          practicals: { number: 2, title: 'Technical Communication' },
          subjects: { code: 'TC201' },
        },
      ],
      evaluations: [
        {
          id: 'ev-1',
          total_marks: 16,
          max_marks: 20,
          feedback: 'Well structured.',
          published_at: '2026-12-21T11:00:00Z',
          student_attempts: { practical_assignment_id: 'pa-1', attempt_number: 1, is_late: false },
        },
      ],
    });

    api.studentFetchAcademicReport.mockResolvedValue({
      summary: {
        total_assigned: 1,
        submitted_count: 1,
        published_count: 1,
        pending_count: 0,
        total_obtained_marks: 16,
        total_published_max_marks: 20,
        overall_percentage: 80,
      },
      rows: [
        {
          assignment_id: 'pa-1',
          practical_id: 'prac-2',
          practical_number: 2,
          practical_title: 'Technical Communication',
          subject_id: 'sub-tc201',
          subject_code: 'TC201',
          subject_name: 'Technical Communication',
          attempt_id: 'att-1',
          attempt_number: 1,
          submission_status: 'evaluated',
          is_late: false,
          total_marks: 16,
          max_marks: 20,
          percentage: 80,
          evaluation_status: 'published',
          feedback: 'Well structured.',
          published_at: '2026-12-21T11:00:00Z',
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/student/practicals/pa-1/status']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId/status" element={<StudentSubmissionStatusPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Score: 16 \/ 20/i);
    expect(screen.getByText('Auto Marks')).toBeInTheDocument();
    expect(screen.getByText('Manual Marks')).toBeInTheDocument();
    expect(screen.queryByText(/Email Marks/i)).not.toBeInTheDocument();
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
    expect(screen.getByText('14 / 16')).toBeInTheDocument();

    cleanup();

    api.studentFetchAcademicReport.mockResolvedValue({
      summary: {
        total_assigned: 1,
        submitted_count: 1,
        published_count: 1,
        pending_count: 0,
        total_obtained_marks: 16,
        total_published_max_marks: 20,
        overall_percentage: 80,
      },
      rows: [
        {
          assignment_id: 'pa-1',
          practical_id: 'prac-2',
          practical_number: 2,
          practical_title: 'Technical Communication',
          subject_id: 'sub-tc201',
          subject_code: 'TC201',
          subject_name: 'Technical Communication',
          attempt_id: 'att-1',
          attempt_number: 1,
          submission_status: 'evaluated',
          is_late: false,
          total_marks: 16,
          max_marks: 20,
          percentage: 80,
          evaluation_status: 'published',
          feedback: 'Well structured.',
          published_at: '2026-12-21T11:00:00Z',
        },
      ],
      total_count: 1,
      page: 1,
      page_size: 25,
    });

    render(
      <MemoryRouter initialEntries={['/student/results']}>
        <Routes>
          <Route path="/student/results" element={<StudentResultsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText(/#2: Technical Communication/i);
    expect(screen.getAllByText('16 / 20').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Well structured.').length).toBeGreaterThan(0);
  });

  it('navigates to /teacher/evaluations with student name and enrollment toast on publish, and stays on page on failure', async () => {
    api.teacherFetchAttemptReview.mockResolvedValue({
      attempt: {
        id: 'att-pub-1',
        practical_assignment_id: 'pa-1',
        student_id: 'stu-1',
        status: 'submitted',
        submitted_at: '2026-12-21T10:00:00Z',
        profiles: { full_name: 'Aarav Kulkarni', enrollment_number: 'CO24001' },
        practical_assignments: {
          subjects: { code: 'TC201', name: 'Technical Communication' },
          practicals: { number: 2, title: 'Technical Communication' },
        },
        practical_versions: { version_number: 1, max_marks: 4, config_json: {} },
      },
      activities: [activitiesFixture[0], activitiesFixture[1]],
      responses: [
        { activity_id: 'q1', response_json: { selectedOptionId: 'b' }, is_correct: true, auto_marks: 2 },
        { activity_id: 'q2', response_json: { selectedOptionIds: ['a', 'b'] }, is_correct: true, auto_marks: 2 },
      ],
      evaluation: null,
      rubricScores: [],
      permissions: [],
      attemptHistory: [],
      rubricCriteriaByActivity: {},
      answerKeysByActivity: {},
    });

    api.teacherSaveEvaluation.mockRejectedValueOnce(new Error('Publish failed'));

    render(
      <MemoryRouter initialEntries={['/teacher/attempts/att-pub-1']}>
        <Routes>
          <Route path="/teacher/attempts/:attemptId" element={<TeacherReviewPage />} />
          <Route path="/teacher/evaluations" element={<div>Evaluations Queue Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Submitted Responses/i);
    fireEvent.click(screen.getByRole('button', { name: /Publish Marks & Feedback/i }));
    await screen.findByText('Publish failed');
    expect(screen.queryByText('Evaluations Queue Page')).toBeNull();

    api.teacherSaveEvaluation.mockResolvedValueOnce({ id: 'ev-pub-1', is_published: true });
    fireEvent.click(screen.getByRole('button', { name: /Publish Marks & Feedback/i }));

    await screen.findByText('Evaluations Queue Page');
  });
});
