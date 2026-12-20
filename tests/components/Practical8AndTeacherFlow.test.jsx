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
  mockSetResubmissionPermission,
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
  mockSetResubmissionPermission: vi.fn(async (args) => ({
    id: 'resub-1',
    ...args,
  })),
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
  setResubmissionPermission: mockSetResubmissionPermission,
  createBatch: vi.fn(),
  allocateTeacherToBatch: vi.fn(),
  removeTeacherAllocation: vi.fn(),
  assignStudentToBatch: vi.fn(),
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

describe('Teacher Batch-Wise Dashboard, Per-Email Rubric Evaluation & Resubmission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchTeacherDashboardData.mockResolvedValue({
      batches: [
        { id: 'b1', name: 'CO-2A', department: 'Computer Engineering', semester: 'Sem 2' },
        { id: 'b2', name: 'ME-2A', department: 'Mechanical Engineering', semester: 'Sem 2' },
      ],
      teacherBatches: [{ id: 'tb1', teacher_id: 'teacher-1', batch_id: 'b1' }],
      studentBatches: [
        { id: 'sb1', student_id: 's1', batch_id: 'b1' },
        { id: 'sb2', student_id: 's2', batch_id: 'b1' },
        { id: 'sb3', student_id: 's3', batch_id: 'b2' },
      ],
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
          department: 'Computer Engineering',
          semester: 'Sem 2',
        },
        {
          id: 's3',
          email: 'other@college.edu',
          full_name: 'Unallocated Student',
          role: 'student',
          roll_number: '24ME101',
          department: 'Mechanical Engineering',
          semester: 'Sem 2',
        },
      ],
      teachers: [],
      practicals: [
        {
          id: 'practical-3',
          practical_number: 3,
          subject_code: '7G502',
          title: 'Formulate 20 Words Using Prefix and Suffix',
        },
        {
          id: 'practical-8',
          practical_number: 8,
          subject_code: '7G602',
          title: 'Draft an E-mail Correctly',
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
          submitted_at: '2026-12-19T10:00:00.000Z',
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
      resubmissionPermissions: [],
    });
  });

  it('scopes to allocated batch, navigates Batch -> Assignment -> Students, grades 4 emails, and enables resubmission', async () => {
    const user = userEvent.setup();
    render(
      <TeacherDashboardView
        profile={{ id: 'teacher-1', full_name: 'Prof. Kulkarni', role: 'teacher', is_coordinator: false }}
      />,
    );

    // Teacher sees only allocated batch CO-2A (not ME-2A)
    expect(await screen.findByText('CO-2A')).toBeInTheDocument();
    expect(screen.queryByText('ME-2A')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open Batch' }));
    expect(screen.getByText('Assignments for CO-2A')).toBeInTheDocument();

    // Verify batch-scoped Students in Batch -> Individual Student Academic Details workflow
    await user.click(screen.getByRole('button', { name: 'Students in Batch' }));
    expect(screen.getByText('Students in CO-2A')).toBeInTheDocument();
    expect(screen.getByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.queryByText('Unallocated Student')).not.toBeInTheDocument();
    const aaravRow = screen.getByText('Aarav Patil').closest('article');
    await user.click(within(aaravRow).getByRole('button', { name: 'View Student Details' }));
    expect(screen.getByText(/Enrollment: 24CO101/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to Students' }));
    await user.click(screen.getByRole('button', { name: 'Assignments' }));

    const p8Card = screen
      .getByRole('heading', { name: /Draft an E-mail Correctly/i })
      .closest('article');
    await user.click(within(p8Card).getByRole('button', { name: 'View Student Submissions' }));

    // Shows both submitted (Aarav) and Not Submitted (Sneha), never Unallocated Student
    expect(screen.getByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.getByText('Sneha Joshi')).toBeInTheDocument();
    expect(screen.queryByText('Unallocated Student')).not.toBeInTheDocument();

    // Filter to Pending Evaluation -> shows Aarav only
    await user.click(screen.getByRole('button', { name: 'Pending Evaluation' }));
    expect(screen.getByText('Aarav Patil')).toBeInTheDocument();
    expect(screen.queryByText('Sneha Joshi')).not.toBeInTheDocument();

    // Open individual evaluation
    await user.click(screen.getByRole('button', { name: /Evaluate \/ Manage/i }));
    expect(
      screen.getByRole('heading', { name: /Practical 8: Aarav Patil/i }),
    ).toBeInTheDocument();

    // Score Email 1 and publish
    const email1Card = screen.getByText('Email 1 of 4').closest('article');
    const scoreInputs = within(email1Card).getAllByRole('spinbutton');
    await user.clear(scoreInputs[0]);
    await user.type(scoreInputs[0], '1');
    const fbInput = within(email1Card).getByLabelText(/Written Feedback for Email 1/i);
    fireEvent.paste(fbInput);
    expect(screen.queryByText(/Copy-paste is disabled/i)).not.toBeInTheDocument();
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

    // Enable Resubmission
    await user.type(
      screen.getByLabelText(/Resubmission instruction/i),
      'Please improve Email 2 closing.',
    );
    await user.click(screen.getByRole('button', { name: 'Enable Resubmission' }));
    expect(mockSetResubmissionPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        studentId: 's1',
        practicalId: 'practical-8',
        teacherId: 'teacher-1',
        isEnabled: true,
      }),
    );
  });
});
