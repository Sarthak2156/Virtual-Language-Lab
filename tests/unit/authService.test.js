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

const { registerStudent, signInWithRole, updateOwnProfile, fetchProfile, fetchStudentAllocation } =
  await import('../../src/services/authService.js');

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
    ).rejects.toThrow('This account is registered as a Student. Please use Student Login.');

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
    ).rejects.toThrow('This account is registered as a Teacher. Please use Teacher Login.');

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

  it('allows an authorized admin to sign in via Teacher Login and rejects admin on Student Login', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: 'a1' }, session: { access_token: 'tok' } },
      error: null,
    });
    mockProfileSelect({ id: 'a1', role: 'admin', full_name: 'Lab Admin', is_active: true });

    const okRes = await signInWithRole({
      email: 'admin@2156gmail.com',
      password: 'secret',
      expectedRole: 'teacher',
    });
    expect(okRes.profile.role).toBe('admin');
    expect(mockSignOut).not.toHaveBeenCalled();

    mockSignOut.mockResolvedValue({ error: null });
    await expect(
      signInWithRole({
        email: 'admin@2156gmail.com',
        password: 'secret',
        expectedRole: 'student',
      }),
    ).rejects.toThrow('This account is registered as an Administrator. Please use Teacher Login.');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('rejects deactivated accounts at sign-in', async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: 't2' }, session: { access_token: 'tok' } },
      error: null,
    });
    mockProfileSelect({ id: 't2', role: 'teacher', full_name: 'Inactive Prof', is_active: false });
    mockSignOut.mockResolvedValue({ error: null });

    await expect(
      signInWithRole({
        email: 'inactive@college.edu',
        password: 'secret',
        expectedRole: 'teacher',
      }),
    ).rejects.toThrow('This account is currently deactivated. Please contact the administrator.');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('never sends role, batch_id, or roll_number when student updates own profile', async () => {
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

    await updateOwnProfile(
      'u1',
      {
        fullName: 'Updated Name',
        rollNumber: '99HACK',
        batch_id: 'batch-hack',
        semester: 'Sem 3',
        role: 'teacher',
      },
      'student',
    );

    const payload = mockUpdate.mock.calls[0][0];
    expect(payload.role).toBeUndefined();
    expect(payload.batch_id).toBeUndefined();
    expect(payload.roll_number).toBeUndefined();
    expect(payload.semester).toBeUndefined();
    expect(payload.department).toBeUndefined();
    expect(payload.full_name).toBe('Updated Name');
  });

  it('fetches profile without selecting nonexistent batch_id and loads student allocation via student_batches', async () => {
    const selectCalls = [];
    mockFrom.mockImplementation((table) => {
      if (table === 'profiles') {
        return {
          select: (cols) => {
            selectCalls.push(cols);
            return {
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 's1', role: 'student', full_name: 'Aarav' },
                  error: null,
                }),
              }),
              in: () => ({
                eq: async () => ({
                  data: [{ id: 't1', full_name: 'Prof. Kulkarni', email: 'prof@college.edu' }],
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === 'student_batches') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { batch_id: 'b1' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'batches') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'b1', name: 'CO-2A' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'teacher_batches') {
        return {
          select: () => ({
            eq: async () => ({ data: [{ teacher_id: 't1' }], error: null }),
          }),
        };
      }
      return {};
    });

    const profile = await fetchProfile('s1');
    expect(selectCalls[0]).not.toContain('batch_id');
    expect(selectCalls[0]).not.toContain('is_coordinator');

    const alloc = await fetchStudentAllocation(profile);
    expect(alloc.batch?.name).toBe('CO-2A');
    expect(alloc.teachers).toHaveLength(1);
    expect(alloc.teachers[0].full_name).toBe('Prof. Kulkarni');
  });
});
