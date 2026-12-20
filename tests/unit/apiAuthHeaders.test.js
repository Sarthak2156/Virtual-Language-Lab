import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetSession, mockRefreshSession, mockInvoke } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockInvoke: vi.fn(),
}));

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: mockGetSession,
      refreshSession: mockRefreshSession,
    },
    functions: {
      invoke: mockInvoke,
    },
  },
}));

import {
  adminBulkCreateStudents,
  adminCreateUser,
  adminResetPassword,
  completePasswordChange,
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
});
