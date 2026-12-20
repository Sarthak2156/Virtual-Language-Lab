import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../src/App.jsx';
import practical3 from '../../src/content/practicals/practical-3.json';
import { STORAGE_KEY } from '../../src/engine/storage.js';
import ActivityRunnerView from '../../src/views/ActivityRunnerView.jsx';
import RootWordsView from '../../src/views/RootWordsView.jsx';
import AssignmentView from '../../src/views/AssignmentView.jsx';
import LandingView from '../../src/views/LandingView.jsx';

const MOCK_STUDENT_AUTH = {
  user: { id: 'student-1', email: 'student@college.edu' },
  profile: {
    id: 'student-1',
    email: 'student@college.edu',
    full_name: 'Aarav Patil',
    role: 'student',
    roll_number: '24CO101',
    department: 'Computer Engineering',
    semester: 'Sem 2',
  },
};

describe('Virtual Language Lab — Practical 3 Full Flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('completes all navigation, all 4 question types, assignment, review, and restart', async () => {
    const user = userEvent.setup();
    render(<App initialAuth={MOCK_STUDENT_AUTH} />);

    // 1. Compact Student Dashboard Home Screen (no prominent Edit Profile button)
    expect(
      screen.getByRole('heading', { name: /Welcome, Aarav Patil/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Profile' })).not.toBeInTheDocument();
    expect(screen.getByText('24CO101')).toBeInTheDocument();

    const practicalCard = screen
      .getByRole('heading', { name: /Formulate 20 Words Using Prefix and Suffix/i })
      .closest('article');
    expect(within(practicalCard).getByText(/Communication Skills \(English\)/i)).toBeInTheDocument();
    expect(within(practicalCard).getByText(/Course Code 7G502/i)).toBeInTheDocument();
    expect(within(practicalCard).getByText('Practical 3')).toBeInTheDocument();

    await user.click(within(practicalCard).getByRole('button', { name: 'Start Practical' }));

    // 2. Introduction -> Root Words -> Back to Intro -> Root Words
    expect(screen.getByRole('heading', { name: 'What is a Prefix?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What is a Suffix?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Explore Root Words' }));

    expect(screen.getByRole('heading', { name: /Root Words & Meanings/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to Introduction' }));
    expect(screen.getByRole('heading', { name: 'What is a Prefix?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Explore Root Words' }));

    // Filter Root Words
    await user.click(screen.getByRole('button', { name: 'Prefixes' }));
    expect(screen.getByText('unhappy')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suffixes' }));
    expect(screen.getByText('teacher')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All Words' }));

    await user.click(screen.getByRole('button', { name: 'Start Interactive Practice' }));

    // 3. Answer all 16 questions (verify Previous/Next navigation bar too)
    for (let i = 0; i < practical3.assessment.length; i += 1) {
      const q = practical3.assessment[i];
      const navBar = screen.getByRole('navigation', { name: 'Question navigation' });
      expect(within(navBar).getByText(`Question ${i + 1} of 16`)).toBeInTheDocument();
      if (i === 0) {
        expect(within(navBar).getByRole('button', { name: 'Previous' })).toBeDisabled();
      }

      if (q.type === 'word-builder') {
        const submitBtn = screen.getByRole('button', { name: 'Submit Word' });
        expect(submitBtn).toBeDisabled();
        await user.click(screen.getByRole('radio', { name: q.correctAffix }));
        expect(screen.getByText(q.expectedWord)).toBeInTheDocument();
        await user.click(submitBtn);
        expect(screen.getByText('Correct!')).toBeInTheDocument();
        expect(screen.getByText(new RegExp(q.resultingMeaning, 'i'))).toBeInTheDocument();
      } else if (q.type === 'mcq') {
        const submitBtn = screen.getByRole('button', { name: 'Submit Answer' });
        expect(submitBtn).toBeDisabled();
        const chosenOption =
          q.id === 'q-mcq-1'
            ? q.options.find((opt) => opt !== q.correctAnswer)
            : q.correctAnswer;
        await user.click(screen.getByRole('radio', { name: new RegExp(chosenOption, 'i') }));
        await user.click(submitBtn);
        expect(
          screen.getByText(q.id === 'q-mcq-1' ? 'Incorrect' : 'Correct!'),
        ).toBeInTheDocument();
      } else if (q.type === 'fill-in-blank') {
        const submitBtn = screen.getByRole('button', { name: 'Submit Answer' });
        const input = screen.getByLabelText('Your answer');
        await user.type(input, '   ');
        expect(submitBtn).toBeDisabled();
        await user.clear(input);
        await user.type(input, `  ${q.expectedAnswer.toUpperCase()}  `);
        await user.click(submitBtn);
        expect(screen.getByText('Correct!')).toBeInTheDocument();
      } else if (q.type === 'sentence-completion') {
        const submitBtn = screen.getByRole('button', { name: 'Submit Answer' });
        expect(submitBtn).toBeDisabled();
        await user.click(screen.getByRole('radio', { name: new RegExp(q.correctAnswer, 'i') }));
        await user.click(submitBtn);
        expect(screen.getByText('Correct!')).toBeInTheDocument();
      }

      const nextLabel =
        i === practical3.assessment.length - 1
          ? 'Continue to 20-Word Assignment'
          : 'Next Question';
      await user.click(screen.getByRole('button', { name: nextLabel }));
      if (i === 0) {
        // Test Previous navigation returns to Question 1 cleanly, then Next advances to Question 2
        await user.click(screen.getByRole('button', { name: 'Previous' }));
        expect(
          within(screen.getByRole('navigation', { name: 'Question navigation' })).getByText(
            'Question 1 of 16',
          ),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Next Question' }));
      }
    }

    // 4. 20-Word Assignment Page & Filters
    expect(
      screen.getByRole('heading', { name: /20-Word Practical Assignment \(20 Words\)/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Prefixes (10)' }));
    await user.click(screen.getByRole('button', { name: 'Suffixes (10)' }));
    await user.click(screen.getByRole('button', { name: 'All (20)' }));

    await user.click(
      screen.getByRole('button', { name: 'Finish Practical & View Result' }),
    );

    // 5. Result Page, Review Incorrect Answers & Review 20-Word Assignment
    expect(screen.getByText('15 / 16')).toBeInTheDocument();
    expect(screen.getByText('94%')).toBeInTheDocument();
    expect(screen.getByText('Excellent')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');

    const reviewHeading = screen.getByRole('heading', {
      name: /Review Incorrect Answers \(1\)/i,
    });
    const reviewSection = reviewHeading.closest('section');
    expect(within(reviewSection).getByText(/Before the root word/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review 20-Word Assignment' }));
    expect(
      screen.getByRole('heading', { name: /20-Word Practical Assignment \(20 Words\)/i }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Finish Practical & View Result' }),
    );

    // 6. Restart Confirmation Dialog (Escape key + cancel preserves, confirm resets)
    await user.click(screen.getByRole('button', { name: 'Restart Practical' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restart Practical' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep Progress' }),
    );
    expect(screen.getByText('15 / 16')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restart Practical' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes, Restart' }),
    );

    expect(screen.getByRole('heading', { name: 'What is a Prefix?' })).toBeInTheDocument();
    const savedAfterRestart = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(savedAfterRestart.answersByQuestionId).toEqual({});
    expect(savedAfterRestart.currentQuestionIndex).toBe(0);
  }, 15000);

  it('shows 100% celebratory message when all 16 answers are correct', async () => {
    const user = userEvent.setup();
    render(<App initialAuth={MOCK_STUDENT_AUTH} />);

    const p3Card = screen
      .getByRole('heading', { name: /Formulate 20 Words Using Prefix and Suffix/i })
      .closest('article');
    await user.click(within(p3Card).getByRole('button', { name: 'Start Practical' }));
    await user.click(screen.getByRole('button', { name: 'Explore Root Words' }));
    await user.click(screen.getByRole('button', { name: 'Start Interactive Practice' }));

    for (let i = 0; i < practical3.assessment.length; i += 1) {
      const q = practical3.assessment[i];
      if (q.type === 'word-builder') {
        await user.click(screen.getByRole('radio', { name: q.correctAffix }));
        await user.click(screen.getByRole('button', { name: 'Submit Word' }));
      } else if (q.type === 'fill-in-blank') {
        await user.type(screen.getByLabelText('Your answer'), q.expectedAnswer);
        await user.click(screen.getByRole('button', { name: 'Submit Answer' }));
      } else {
        await user.click(screen.getByRole('radio', { name: new RegExp(q.correctAnswer, 'i') }));
        await user.click(screen.getByRole('button', { name: 'Submit Answer' }));
      }
      const nextLabel =
        i === practical3.assessment.length - 1
          ? 'Continue to 20-Word Assignment'
          : 'Next Question';
      await user.click(screen.getByRole('button', { name: nextLabel }));
      if (i === 0) {
        // Test Previous navigation returns to Question 1 cleanly, then Next advances to Question 2
        await user.click(screen.getByRole('button', { name: 'Previous' }));
        expect(
          within(screen.getByRole('navigation', { name: 'Question navigation' })).getByText(
            'Question 1 of 16',
          ),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Next Question' }));
      }
    }

    await user.click(
      screen.getByRole('button', { name: 'Finish Practical & View Result' }),
    );

    const summaryCard = screen.getByRole('heading', { name: /Formulate 20 Words/i }).closest('section');
    expect(within(summaryCard).getByText('16 / 16')).toBeInTheDocument();
    expect(within(summaryCard).getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/Review Incorrect Answers \(0\)/i)).toBeInTheDocument();
    expect(screen.getByText(/no incorrect answers to review/i)).toBeInTheDocument();
  }, 15000);

  it('persists, restores, and clamps out-of-bounds localStorage states safely', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App initialAuth={MOCK_STUDENT_AUTH} />);

    const p3Card = screen
      .getByRole('heading', { name: /Formulate 20 Words Using Prefix and Suffix/i })
      .closest('article');
    await user.click(within(p3Card).getByRole('button', { name: 'Start Practical' }));
    await user.click(screen.getByRole('button', { name: 'Explore Root Words' }));
    expect(screen.getByRole('heading', { name: /Root Words & Meanings/i })).toBeInTheDocument();

    unmount();
    render(<App initialAuth={MOCK_STUDENT_AUTH} />);
    expect(screen.getByRole('heading', { name: /Root Words & Meanings/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Home' }));
    expect(screen.getByRole('button', { name: 'Resume Practical' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume Practical' }));
    expect(screen.getByRole('heading', { name: /Root Words & Meanings/i })).toBeInTheDocument();

    // Out-of-bounds currentQuestionIndex in localStorage clamps safely instead of blank screen
    unmount();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        activePracticalId: 'practical-3',
        stage: 'activities',
        currentQuestionIndex: 999,
        answersByQuestionId: {},
        isCompleted: false,
      }),
    );
    render(<App initialAuth={MOCK_STUDENT_AUTH} />);
    expect(
      within(screen.getByRole('navigation', { name: 'Question navigation' })).getByText(
        'Question 16 of 16',
      ),
    ).toBeInTheDocument();
  });

  it('renders graceful fallbacks for empty states', () => {
    const { unmount } = render(
      <LandingView
        practicals={[]}
        savedAttempt={null}
        onStartPractical={() => {}}
        onResumePractical={() => {}}
      />,
    );
    expect(screen.getByText(/No practicals are available right now/i)).toBeInTheDocument();
    unmount();

    const { unmount: unmountRW } = render(
      <RootWordsView rootWords={[]} onBack={() => {}} onContinue={() => {}} />,
    );
    expect(screen.getByText(/No root words available for this filter/i)).toBeInTheDocument();
    unmountRW();

    const { unmount: unmountAssign } = render(
      <AssignmentView assignment={[]} onComplete={() => {}} />,
    );
    expect(screen.getByText(/No assignment words match this filter/i)).toBeInTheDocument();
    unmountAssign();

    render(
      <ActivityRunnerView
        questions={[]}
        currentIndex={0}
        answersByQuestionId={{}}
        scoreSummary={{ totalQuestions: 0, score: 0, correctCount: 0, incorrectCount: 0 }}
        onSubmitAnswer={() => {}}
        onNextQuestion={() => {}}
        onSkipToAssignment={() => {}}
      />,
    );
    expect(screen.getByText(/No interactive questions are configured/i)).toBeInTheDocument();
  });
});
