import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetSession, mockRefreshSession, mockInvoke, mockSignInWithPassword, mockSetSession, mockFrom, mockRpc } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockInvoke: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSetSession: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: mockGetSession,
      refreshSession: mockRefreshSession,
      signInWithPassword: mockSignInWithPassword,
      setSession: mockSetSession,
    },
    functions: {
      invoke: mockInvoke,
    },
    from: mockFrom,
    rpc: mockRpc,
  },
}));

import {
  adminBulkCreateStudents,
  adminCreateUser,
  adminResetPassword,
  completePasswordChange,
  loginWithIdentifier,
  studentSaveResponse,
} from '../../src/lib/api.js';

describe('Authenticated Edge Function Invocation Headers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends explicit Authorization Bearer access_token on adminCreateUser, adminBulkCreateStudents, adminResetPassword, and completePasswordChange', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'fresh-jwt-123', expires_at: futureExp } },
      error: null,
    });
    mockInvoke.mockResolvedValue({
      data: { profile: { id: 'u1' }, createdCount: 1, reset: true },
      error: null,
    });

    await adminCreateUser({ role: 'teacher', fullName: 'Prof. A', email: 'a@college.edu', tempPassword: 'Strong@2026' });
    expect(mockInvoke).toHaveBeenCalledWith(
      'admin-create-user',
      expect.objectContaining({
        headers: { Authorization: 'Bearer fresh-jwt-123' },
      }),
    );

    await adminBulkCreateStudents({ students: [] });
    expect(mockInvoke).toHaveBeenCalledWith(
      'admin-create-user',
      expect.objectContaining({
        headers: { Authorization: 'Bearer fresh-jwt-123' },
      }),
    );

    await adminResetPassword({ userId: 'u1', tempPassword: 'Strong@2026' });
    expect(mockInvoke).toHaveBeenCalledWith(
      'admin-reset-password',
      expect.objectContaining({
        headers: { Authorization: 'Bearer fresh-jwt-123' },
      }),
    );

    await completePasswordChange('Strong@2026');
    expect(mockInvoke).toHaveBeenCalledWith(
      'complete-password-change',
      expect.objectContaining({
        headers: { Authorization: 'Bearer fresh-jwt-123' },
      }),
    );
  });

  it('refreshes expiring session before invoking Edge Function and throws clearly when unauthenticated', async () => {
    const expiredAt = Math.floor(Date.now() / 1000) - 10;
    mockGetSession.mockResolvedValueOnce({
      data: { session: { access_token: 'stale-jwt', expires_at: expiredAt } },
      error: null,
    });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: { access_token: 'refreshed-jwt-456', expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    mockInvoke.mockResolvedValueOnce({
      data: { profile: { id: 't1', role: 'teacher' } },
      error: null,
    });

    await adminCreateUser({ role: 'teacher', fullName: 'Prof. B', email: 'b@college.edu', tempPassword: 'Strong@2026' });
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith(
      'admin-create-user',
      expect.objectContaining({
        headers: { Authorization: 'Bearer refreshed-jwt-456' },
      }),
    );

    mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    mockRefreshSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'No session' } });
    await expect(
      adminCreateUser({ role: 'student', fullName: 'S1', enrollmentNumber: '246009', tempPassword: 'Strong@2026' }),
    ).rejects.toThrow(/session has expired/i);
  });

  it('routes student enrollment login to student-login Edge Function without calling signInWithPassword directly', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        session: { access_token: 'stu-acc', refresh_token: 'stu-ref' },
        user: { id: 'stu-1' },
      },
      error: null,
    });
    mockSetSession.mockResolvedValueOnce({
      data: { user: { id: 'stu-1' }, session: { access_token: 'stu-acc' } },
      error: null,
    });
    mockFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: 'stu-1', role: 'student', enrollment_number: '246009', is_active: true },
            error: null,
          }),
        }),
      }),
    });

    const result = await loginWithIdentifier(' 246009 ', 'Temp@1234');
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
    expect(mockInvoke).toHaveBeenCalledWith('student-login', {
      body: { enrollmentNumber: '246009', password: 'Temp@1234' },
    });
    expect(result.profile.role).toBe('student');
  });

  it('routes staff email login to auth.signInWithPassword directly', async () => {
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: { id: 'adm-1' }, session: { access_token: 'adm-acc' } },
      error: null,
    });
    mockFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: 'adm-1', role: 'admin', is_active: true },
            error: null,
          }),
        }),
      }),
    });

    const result = await loginWithIdentifier('Admin@GPCS.edu', 'Admin@1234');
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: 'admin@gpcs.edu',
      password: 'Admin@1234',
    });
    expect(result.profile.role).toBe('admin');
  });

  it('saves student responses via save_student_response RPC without direct attempt_responses table writes', async () => {
    const savedRow = { id: 'resp-1', attempt_id: 'att-1', activity_id: 'act-1', response_json: { selectedOptionId: 'a' } };
    mockRpc.mockResolvedValueOnce({ data: savedRow, error: null });

    const res = await studentSaveResponse({
      attemptId: 'att-1',
      activityId: 'act-1',
      responseJson: { selectedOptionId: 'a' },
    });

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('save_student_response', {
      p_attempt_id: 'att-1',
      p_activity_id: 'act-1',
      p_response_json: { selectedOptionId: 'a' },
    });
    expect(res).toEqual(savedRow);
  });
});
