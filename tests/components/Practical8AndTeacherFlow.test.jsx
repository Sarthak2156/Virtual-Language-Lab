import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import practical8 from '../../src/content/practicals/practical-8.json';
import EmailPracticalView from '../../src/views/EmailPracticalView.jsx';
import TeacherDashboardView from '../../src/views/TeacherDashboardView.jsx';

const {
  mockSaveEmailDraftSubmission,
  mockSubmitPractical8Attempt,
  mockFetchTeacherDashboardData,
  mockSaveEmailEvaluation,
  mockUpdateAttemptEvaluationSummary,
  mockUpdatePracticalRubric,
} = vi.hoisted(() => ({
  mockSaveEmailDraftSubmission: vi.fn(async (args) => ({
    id: `sub-${args.activityId}`,
    ...args,
  })),
  mockSubmitPractical8Attempt: vi.fn(async () => ({
    id: 'p8-att-1',
    status: 'submitted',
  })),
  mockFetchTeacherDashboardData: vi.fn(),
  mockSaveEmailEvaluation: vi.fn(async (args) => ({
    id: `eval-${args.submissionId}`,
    ...args,
  })),
  mockUpdateAttemptEvaluationSummary: vi.fn(async (args) => ({
    id: args.attemptId,
    status: args.publish ? 'evaluated' : 'submitted',
  })),
  mockUpdatePracticalRubric: vi.fn(async () => ({})),
}));

vi.mock('../../src/services/practicalService.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    saveEmailDraftSubmission: mockSaveEmailDraftSubmission,
    submitPractical8Attempt: mockSubmitPractical8Attempt,
  };
});

vi.mock('../../src/services/teacherService.js', () => ({
  fetchTeacherDashboardData: mockFetchTeacherDashboardData,
  saveEmailEvaluation: mockSaveEmailEvaluation,
  updateAttemptEvaluationSummary: mockUpdateAttemptEvaluationSummary,
  updatePracticalRubric: mockUpdatePracticalRubric,
}));

describe('Practical 8 Workspace & Copy-Paste Deterrent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('displays guide/etiquette, enforces copy-paste deterrent on writing fields, validates and submits 4 emails', async () => {
    const user = userEvent.setup();
    render(
      <EmailPracticalView
        practical={practical8}
        studentId="student-1"
        attempt={{ id: 'p8-att-1', status: 'in_progress' }}
        savedSubmissions={[]}
        publishedEvaluations={[]}
        canSyncCloud
        onSyncComplete={vi.fn()}
        onBackToDashboard={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Professional Email Writing Guide' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Open Email Workspace \(Situation 1\)/i }),
    );

    // Trigger paste on Subject -> blocked with exact notice
    const subjectInput = screen.getByLabelText(/Subject/i);
    fireEvent.paste(subjectInput);
    expect(
      screen.getByText(
        'Please type your answer manually. Copy-paste is disabled for this activity.',
      ),
    ).toBeInTheDocument();

    // Fill all 4 emails cleanly via typing
    for (let idx = 0; idx < practical8.scenarios.length; idx += 1) {
      const scenario = practical8.scenarios[idx];
      if (idx > 0) {
        await user.click(
          screen.getByRole('tab', { name: new RegExp(`Email ${scenario.number}`) }),
        );
      }

      await user.type(
        screen.getByLabelText(/Recipient \(To\)/i),
        `contact${scenario.number}@company.in`,
      );
      await user.type(
        screen.getByLabelText(/Subject/i),
        `Formal Request Regarding Situation ${scenario.number}`,
      );
      await user.type(screen.getByLabelText(/Greeting/i), 'Dear Sir/Madam,');
      await user.type(
        screen.getByLabelText(/Email Body/i),
        'I am writing politely to share complete details regarding this workplace communication task.',
      );
      await user.type(
        screen.getByLabelText(/Closing/i),
        'Yours sincerely, Aarav Patil',
      );
    }

    await user.click(screen.getByRole('button', { name: 'Submit All 4 Emails' }));
    expect(mockSaveEmailDraftSubmission).toHaveBeenCalledTimes(4);
    expect(mockSubmitPractical8Attempt).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/All 4 formal emails have been submitted/i),
    ).toBeInTheDocument();
  }, 15000);
});

describe('Teacher Dashboard & Per-Email Rubric Evaluation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchTeacherDashboardData.mockResolvedValue({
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
        {
          id: 's2',
          email: 'sneha@college.edu',
          full_name: 'Sneha Joshi',
          role: 'student',
          roll_number: '24CO102',
          department: 'Mechanical Engineering',
          semester: 'Sem 2',
        },
      ],
      practicals: [
        { id: 'practical-3', practical_number: 3, subject_code: '7G502' },
        {
          id: 'practical-8',
          practical_number: 8,
          subject_code: '7G602',
          rubric_config: practical8.defaultRubric,
        },
      ],
      attempts: [
        {
          id: 'att-p3-1',
          student_id: 's1',
          practical_id: 'practical-3',
          attempt_number: 1,
          status: 'submitted',
          auto_score: 15,
          auto_max_score: 16,
          percentage: 94,
        },
        {
          id: 'att-p8-1',
          student_id: 's1',
          practical_id: 'practical-8',
          attempt_number: 1,
          status: 'submitted',
          max_marks: 20,
          percentage: 0,
        },
      ],
      submissions: practical8.scenarios.map((sc) => ({
        id: `sub-${sc.id}`,
        attempt_id: 'att-p8-1',
        student_id: 's1',
        practical_id: 'practical-8',
        activity_id: sc.id,
        is_submitted: true,
        response_data: {
          recipient: 'hr@company.in',
          subject: `Subject ${sc.number}`,
          greeting: 'Dear Sir/Madam,',
          body: 'Detailed polite formal email body written by student.',
          closing: 'Yours sincerely, Aarav',
        },
      })),
      evaluations: [],
    });
  });

  it('supports student search, pending filter, separate 4-email review, and publishing marks & feedback', async () => {
    const user = userEvent.setup();
    render(
      <TeacherDashboardView
        profile={{ id: 'teacher-1', full_name: 'Prof. Kulkarni', role: 'teacher' }}
      />,
    );

    expect(await screen.findByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.getByText('Sneha Joshi')).toBeInTheDocument();

    // Filter to Pending Review -> shows Aarav only
    await user.click(screen.getByRole('button', { name: 'Pending Review' }));
    expect(screen.getByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.queryByText('Sneha Joshi')).not.toBeInTheDocument();

    // Open Review & Grade Emails
    await user.click(screen.getByRole('button', { name: /Review & Grade Emails/i }));
    expect(
      screen.getByRole('heading', { name: /Review Practical 8: Aarav Patil/i }),
    ).toBeInTheDocument();

    // All 4 email cards present
    expect(screen.getByText('Email 1 of 4')).toBeInTheDocument();
    expect(screen.getByText('Email 4 of 4')).toBeInTheDocument();

    // Score Email 1 criteria and add teacher feedback (paste must NOT be blocked on teacher feedback)
    const email1Card = screen.getByText('Email 1 of 4').closest('article');
    const scoreInputs = within(email1Card).getAllByRole('spinbutton');
    await user.clear(scoreInputs[0]);
    await user.type(scoreInputs[0], '1');
    const fbInput = within(email1Card).getByLabelText(/Written Feedback for Email 1/i);
    fireEvent.paste(fbInput);
    expect(
      screen.queryByText(/Copy-paste is disabled/i),
    ).not.toBeInTheDocument();
    await user.type(fbInput, 'Clear subject line and polite tone.');

    await user.type(
      screen.getByLabelText('Overall Summary Feedback'),
      'Well-structured workplace emails.',
    );

    await user.click(screen.getByRole('button', { name: 'Publish Marks & Feedback' }));

    expect(mockSaveEmailEvaluation).toHaveBeenCalledTimes(4);
    expect(mockUpdateAttemptEvaluationSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: 'att-p8-1',
        teacherId: 'teacher-1',
        publish: true,
      }),
    );
    expect(
      await screen.findByText(/Marks and feedback published/i),
    ).toBeInTheDocument();
  });
});
