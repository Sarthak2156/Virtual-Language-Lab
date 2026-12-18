import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSignUp = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockSignOut = vi.fn();
const mockGetSession = vi.fn();
const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      signUp: mockSignUp,
      signInWithPassword: mockSignInWithPassword,
      signOut: mockSignOut,
      getSession: mockGetSession,
      getUser: mockGetUser,
    },
    from: mockFrom,
  },
}));

const { registerStudent, signInWithRole, updateOwnProfile } = await import(
  '../../src/services/authService.js'
);

function mockProfileSelect(profileData, error = null) {
  mockFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: profileData, error }),
      }),
    }),
  });
}

describe('authService role enforcement & safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('registers a student without sending any role metadata', async () => {
    mockSignUp.mockResolvedValue({
      data: {
        user: { id: 'u1', email: 's@college.edu' },
        session: null,
      },
      error: null,
    });

    const res = await registerStudent({
      email: ' S@College.edu ',
      password: 'password123',
      fullName: 'Riya Deshmukh',
      rollNumber: '24CO105',
      department: 'Computer Engineering',
      semester: 'Sem 2',
    });

    expect(mockSignUp).toHaveBeenCalledTimes(1);
    const callArg = mockSignUp.mock.calls[0][0];
    expect(callArg.email).toBe('s@college.edu');
    expect(callArg.options.data.role).toBeUndefined();
    expect(res.requiresEmailConfirmation).toBe(true);
  });

  it('blocks a student from signing in via Teacher Login and signs out immediately', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: 'u1' }, session: { access_token: 'tok' } },
      error: null,
    });
    mockProfileSelect({ id: 'u1', role: 'student', full_name: 'Student' });
    mockSignOut.mockResolvedValue({ error: null });

    await expect(
      signInWithRole({
        email: 's@college.edu',
        password: 'password123',
        expectedRole: 'teacher',
      }),
    ).rejects.toThrow(/not authorized for Teacher access/i);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('blocks a teacher from signing in via Student Login and signs out immediately', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: 't1' }, session: { access_token: 'tok' } },
      error: null,
    });
    mockProfileSelect({ id: 't1', role: 'teacher', full_name: 'Prof. Kulkarni' });
    mockSignOut.mockResolvedValue({ error: null });

    await expect(
      signInWithRole({
        email: 'teacher@college.edu',
        password: 'password123',
        expectedRole: 'student',
      }),
    ).rejects.toThrow(/Teacher Login portal/i);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('allows an authorized teacher to sign in via Teacher Login', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: 't1' }, session: { access_token: 'tok' } },
      error: null,
    });
    mockProfileSelect({ id: 't1', role: 'teacher', full_name: 'Prof. Kulkarni' });

    const res = await signInWithRole({
      email: 'teacher@college.edu',
      password: 'password123',
      expectedRole: 'teacher',
    });

    expect(res.profile.role).toBe('teacher');
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('never sends role when updating own profile', async () => {
    const mockUpdate = vi.fn(() => ({
      eq: () => ({
        select: () => ({
          single: async () => ({
            data: { id: 'u1', full_name: 'Updated Name', role: 'student' },
            error: null,
          }),
        }),
      }),
    }));
    mockFrom.mockReturnValue({ update: mockUpdate });

    await updateOwnProfile('u1', {
      fullName: 'Updated Name',
      rollNumber: '24CO105',
      department: 'CO',
      semester: 'Sem 2',
      role: 'teacher', // attempted injection
    });

    const payload = mockUpdate.mock.calls[0][0];
    expect(payload.role).toBeUndefined();
    expect(payload.full_name).toBe('Updated Name');
  });
});
