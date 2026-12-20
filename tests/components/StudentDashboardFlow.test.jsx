import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import practical3 from '../../src/content/practicals/practical-3.json';

// Stateful in-memory fake Supabase backend used to test the full
// Auth -> Student Dashboard -> Practical 3 -> Logout -> Login -> Restore journey.
const mockDb = {
  users: [],
  currentUser: null,
  practicals: [
    {
      id: 'practical-3',
      practical_number: 3,
      subject_code: '7G502',
      subject_name: 'Communication Skills (English)',
      title: 'Formulate 20 Words Using Prefix and Suffix',
      description: 'Prefix and suffix practice.',
      evaluation_type: 'automatic',
      max_marks: 16,
      is_active: true,
    },
    {
      id: 'practical-8',
      practical_number: 8,
      subject_code: '7G602',
      subject_name: 'Professional Communication',
      title: 'Draft an E-mail Correctly',
      description: 'Four formal workplace emails.',
      evaluation_type: 'teacher_rubric',
      max_marks: 20,
      is_active: true,
    },
  ],
  attempts: [],
  submissions: [],
  evaluations: [],
};

const authListeners = new Set();

vi.mock('../../src/lib/supabaseClient.js', () => {
  const supabase = {
    auth: {
      signUp: async ({ email, password, options }) => {
        const id = '11111111-1111-4111-8111-111111111111';
        const user = { id, email };
        const profile = {
          id,
          email,
          full_name: options?.data?.full_name ?? '',
          role: 'student',
          roll_number: options?.data?.roll_number ?? null,
          department: options?.data?.department ?? null,
          semester: options?.data?.semester ?? null,
        };
        mockDb.users.push({ user, password, profile });
        mockDb.currentUser = user;
        return { data: { user, session: { access_token: 'tok', user } }, error: null };
      },
      signInWithPassword: async ({ email, password }) => {
        const found = mockDb.users.find(
          (u) => u.user.email === email && u.password === password,
        );
        if (!found) {
          return { data: { user: null, session: null }, error: { message: 'Invalid login' } };
        }
        mockDb.currentUser = found.user;
        return {
          data: { user: found.user, session: { access_token: 'tok', user: found.user } },
          error: null,
        };
      },
      updateUser: async ({ password }) => {
        const found = mockDb.users.find((u) => u.user.id === mockDb.currentUser?.id);
        if (found && password) found.password = password;
        return { data: { user: mockDb.currentUser }, error: null };
      },
      signOut: async () => {
        mockDb.currentUser = null;
        return { error: null };
      },
      getSession: async () => ({
        data: {
          session: mockDb.currentUser ? { access_token: 'tok', user: mockDb.currentUser } : null,
        },
      }),
      getUser: async () => ({
        data: { user: mockDb.currentUser },
        error: null,
      }),
      onAuthStateChange: (cb) => {
        authListeners.add(cb);
        return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
      },
    },
    functions: {
      invoke: async (name, { body }) => {
        if (name === 'student-onboarding') {
          if (body.action === 'complete-password-setup') {
            const found = mockDb.users.find((u) => u.user.id === mockDb.currentUser?.id);
            if (!found) {
              return { data: { error: 'Unauthorized' }, error: null };
            }
            found.password = body.newPassword;
            found.profile = {
              ...found.profile,
              must_change_password: false,
              password_reset_required: false,
            };
            return { data: { profile: found.profile }, error: null };
          }

          const idVal = String(body.identifier ?? '').trim().toUpperCase();
          let found = mockDb.users.find((u) => u.profile.roll_number === idVal);
          if (!found && idVal === '246001' && body.password === '246001') {
            const id = '11111111-1111-4111-8111-111111111111';
            const internalEmail = '246001@student.vll.local';
            const user = { id, email: internalEmail };
            const profile = {
              id,
              email: null,
              full_name: '',
              role: 'student',
              roll_number: '246001',
              department: null,
              semester: '2',
              must_change_password: true,
              profile_completed: false,
              is_active: true,
            };
            found = { user, password: body.password, profile };
            mockDb.users.push(found);
          }
          if (!found) {
            return { data: { error: 'Invalid login credentials.' }, error: null };
          }
          return { data: { authEmail: found.user.email }, error: null };
        }
        return { data: null, error: null };
      },
    },
    rpc: async (fnName, params) => {
      const found = mockDb.users.find((u) => u.user.id === mockDb.currentUser?.id);
      if (!found) return { data: null, error: { message: 'Not authenticated' } };
      if (fnName === 'complete_student_password_setup') {
        found.profile = { ...found.profile, must_change_password: false, password_reset_required: false };
        return { data: found.profile, error: null };
      }
      if (fnName === 'complete_student_profile_setup') {
        found.profile = {
          ...found.profile,
          first_name: params.p_first_name,
          middle_name: params.p_middle_name,
          surname: params.p_surname,
          full_name: [params.p_first_name, params.p_middle_name, params.p_surname].filter(Boolean).join(' '),
          department: params.p_department,
          semester: '2',
          email: params.p_email || null,
          profile_completed: true,
        };
        return { data: found.profile, error: null };
      }
      return { data: null, error: null };
    },
    from: (table) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: (_col, val) => ({
              maybeSingle: async () => ({
                data: mockDb.users.find((u) => u.profile.id === val)?.profile ?? null,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'practicals') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: mockDb.practicals, error: null }),
            }),
          }),
        };
      }
      if (table === 'practical_attempts') {
        return {
          select: () => ({
            eq: (_col, studentId) => ({
              order: async () => ({
                data: mockDb.attempts
                  .filter((a) => a.student_id === studentId)
                  .sort((a, b) => b.attempt_number - a.attempt_number),
                error: null,
              }),
            }),
          }),
          insert: (row) => ({
            select: () => ({
              single: async () => {
                const created = {
                  ...row,
                  id: `attempt-${mockDb.attempts.length + 1}`,
                  created_at: new Date().toISOString(),
                };
                mockDb.attempts.push(created);
                return { data: created, error: null };
              },
            }),
          }),
          update: (updates) => ({
            eq: (_c1, attemptId) => ({
              eq: (_c2, studentId) => ({
                select: () => ({
                  single: async () => {
                    const idx = mockDb.attempts.findIndex(
                      (a) => a.id === attemptId && a.student_id === studentId,
                    );
                    if (idx === -1) return { data: null, error: { message: 'Not found' } };
                    mockDb.attempts[idx] = { ...mockDb.attempts[idx], ...updates };
                    return { data: mockDb.attempts[idx], error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'practical_submissions') {
        return {
          select: () => ({
            eq: (_c1, attemptId) => ({
              eq: (_c2, studentId) => ({
                then: undefined,
                data: mockDb.submissions.filter(
                  (s) => s.attempt_id === attemptId && s.student_id === studentId,
                ),
                error: null,
              }),
            }),
          }),
          upsert: (row) => ({
            select: () => ({
              single: async () => {
                const existingIdx = mockDb.submissions.findIndex(
                  (s) =>
                    s.attempt_id === row.attempt_id && s.activity_id === row.activity_id,
                );
                const saved = { ...row, id: `sub-${mockDb.submissions.length + 1}` };
                if (existingIdx >= 0) mockDb.submissions[existingIdx] = saved;
                else mockDb.submissions.push(saved);
                return { data: saved, error: null };
              },
            }),
          }),
        };
      }
      if (table === 'teacher_evaluations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: mockDb.evaluations, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'resubmission_permissions') {
        return {
          select: () => ({
            eq: async () => ({
              data: mockDb.resubmissions ?? [],
              error: null,
            }),
          }),
        };
      }
      return {};
    },
  };

  // Fix practical_submissions select().eq().eq() returning a Promise
  const origFrom = supabase.from;
  supabase.from = (table) => {
    if (table === 'practical_submissions') {
      return {
        ...origFrom(table),
        select: () => ({
          eq: (_c1, attemptId) => ({
            eq: async (_c2, studentId) => ({
              data: mockDb.submissions.filter(
                (s) => s.attempt_id === attemptId && s.student_id === studentId,
              ),
              error: null,
            }),
          }),
        }),
      };
    }
    return origFrom(table);
  };

  return { isSupabaseConfigured: true, supabase };
});

const { default: App } = await import('../../src/App.jsx');

describe('Phase 3 End-to-End Student Dashboard & Practical 3 Supabase Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockDb.users = [];
    mockDb.currentUser = null;
    mockDb.attempts = [];
    mockDb.submissions = [];
    mockDb.evaluations = [];
  });

  it('registers student, displays dashboard (7G502 & 7G602), completes Practical 3, logs out, logs in, and restores Supabase results', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    // 1. First-time student login using Enrollment Number as initial password
    await user.type(await screen.findByLabelText(/Username \/ Enrollment Number \/ Email/i), '246001');
    await user.type(screen.getByLabelText('Password'), '246001');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    // 1b. Mandatory password change screen
    expect(await screen.findByRole('heading', { name: 'Mandatory Password Change' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('New Password'), 'Strong@123');
    await user.type(screen.getByLabelText('Confirm New Password'), 'Strong@123');
    await user.click(screen.getByRole('button', { name: 'Save New Password' }));

    // 1c. Profile completion screen (Semester strictly read-only = 2, optional email omitted)
    expect(await screen.findByRole('heading', { name: 'Complete Your Student Profile' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Semester \(Read-only\)/i)).toBeDisabled();
    expect(screen.getByLabelText(/Semester \(Read-only\)/i)).toHaveValue('2');
    await user.type(screen.getByLabelText(/First Name/i), 'Priya');
    await user.type(screen.getByLabelText(/Surname/i), 'Deshpande');
    await user.selectOptions(screen.getByLabelText(/Department/i), 'Computer Engineering');
    await user.click(screen.getByRole('button', { name: 'Save Profile & Continue' }));

    // 2. Student Dashboard displays profile, 7G502 & 7G602, Practical 3 & Practical 8 active
    expect(await screen.findByText(/Welcome, Priya Deshpande/i)).toBeInTheDocument();
    expect(screen.getByText('246001')).toBeInTheDocument();
    expect(screen.getByText(/7G502 · Communication Skills/i)).toBeInTheDocument();
    expect(screen.getByText(/7G602 · Professional Communication/i)).toBeInTheDocument();
    expect(screen.getByText(/Draft an E-mail Correctly/i)).toBeInTheDocument();

    // 3. Start Practical 3 (creates attempt in Supabase)
    const p3CardStart = screen
      .getByRole('heading', { name: /Formulate 20 Words Using Prefix and Suffix/i })
      .closest('article');
    await user.click(within(p3CardStart).getByRole('button', { name: 'Start Practical' }));
    expect(mockDb.attempts).toHaveLength(1);
    expect(mockDb.attempts[0].practical_id).toBe('practical-3');

    await user.click(screen.getByRole('button', { name: 'Explore Root Words' }));
    await user.click(screen.getByRole('button', { name: 'Start Interactive Practice' }));

    // 4. Answer all 16 questions -> saved into practical_submissions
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
    }

    expect(mockDb.submissions).toHaveLength(16);

    // 5. Finish Practical -> updates Supabase attempt status = 'submitted', score = 16, 100%
    await user.click(
      screen.getByRole('button', { name: 'Finish Practical & View Result' }),
    );
    expect(mockDb.attempts[0].status).toBe('submitted');
    expect(mockDb.attempts[0].auto_score).toBe(16);
    expect(mockDb.attempts[0].percentage).toBe(100);

    // 6. Log out (clears localStorage) & unmount
    await user.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(await screen.findByRole('button', { name: 'Login' })).toBeInTheDocument();
    expect(window.localStorage.getItem('vll_progress_v1')).toBeNull();
    unmount();

    // 7. Re-render app and log in again with Enrollment Number + new password -> verify saved score & status load from Supabase
    render(<App />);
    await user.type(await screen.findByLabelText(/Username \/ Enrollment Number \/ Email/i), '246001');
    await user.type(screen.getByLabelText('Password'), 'Strong@123');
    await user.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByText(/Welcome, Priya Deshpande/i)).toBeInTheDocument();

    const p3Card = screen
      .getByRole('heading', { name: /Formulate 20 Words Using Prefix and Suffix/i })
      .closest('article');
    expect(within(p3Card).getByText('Submitted · Completed')).toBeInTheDocument();
    expect(within(p3Card).getByText(/16 \/ 16 \(100%\)/i)).toBeInTheDocument();
    expect(within(p3Card).getByText(/Auto-scored \(Submitted\)/i)).toBeInTheDocument();

    // Clicking View Last Result restores the 16/16 result directly from Supabase, and Restart is locked
    expect(
      within(p3Card).queryByRole('button', { name: /Retry Practical|Start Resubmission/i }),
    ).not.toBeInTheDocument();
    await user.click(within(p3Card).getByRole('button', { name: 'View Last Result' }));
    const summarySection = screen
      .getByRole('heading', { name: /Formulate 20 Words/i })
      .closest('section');
    expect(within(summarySection).getByText('16 / 16')).toBeInTheDocument();
    expect(within(summarySection).getByText('100%')).toBeInTheDocument();
    expect(
      within(summarySection).queryByRole('button', { name: 'Restart Practical' }),
    ).not.toBeInTheDocument();
  }, 20000);
});
