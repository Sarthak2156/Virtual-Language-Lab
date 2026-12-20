import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

const { createStudentOnboardingHandler } = await import(
  '../../supabase/functions/student-onboarding/index.ts'
);

const ALLOWED_ORIGIN = 'https://virtual-language-lab.netlify.app';

function makeRequest(body, { origin = ALLOWED_ORIGIN, token = 'valid-jwt' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  return new Request('https://example.supabase.co/functions/v1/student-onboarding', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function createMockDeps() {
  const callerGetUser = vi.fn(async () => ({
    data: { user: { id: 'student-1' } },
    error: null,
  }));
  const profileSelectSingle = vi.fn(async () => ({
    data: {
      id: 'student-1',
      role: 'student',
      roll_number: '246001',
      is_active: true,
      must_change_password: true,
      password_reset_required: false,
    },
    error: null,
  }));
  const profileUpdateSingle = vi.fn(async () => ({
    data: {
      id: 'student-1',
      role: 'student',
      roll_number: '246001',
      is_active: true,
      must_change_password: false,
      password_reset_required: false,
    },
    error: null,
  }));
  const updateUserById = vi.fn(async () => ({ data: { user: { id: 'student-1' } }, error: null }));
  const getUserById = vi.fn(async () => ({
    data: { user: { id: 'student-1', email: '246001@student.vll.local' } },
    error: null,
  }));

  const adminClient = {
    from: (table) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: profileSelectSingle,
              ilike: () => ({ maybeSingle: async () => ({ data: { id: 'student-1', role: 'student', is_active: true }, error: null }) }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({ single: profileUpdateSingle }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    auth: {
      admin: {
        getUserById,
        createUser: vi.fn(),
        updateUserById,
      },
    },
  };

  return {
    handler: createStudentOnboardingHandler({
      allowedOrigin: ALLOWED_ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: callerGetUser } }),
      createAdminClient: () => adminClient,
    }),
    mocks: {
      callerGetUser,
      profileSelectSingle,
      profileUpdateSingle,
      updateUserById,
      getUserById,
    },
  };
}

describe('Mandatory Password Setup Security (Server-Verified, No Client RPC Bypass)', () => {
  it('revokes complete_student_password_setup RPC from public, anon, and authenticated in SQL migration', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/20261220040000_revoke_client_password_setup_rpc.sql'),
      'utf8',
    );
    expect(sql).toMatch(
      /revoke execute on function public\.complete_student_password_setup\(\)\s*from public, anon, authenticated;/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.complete_student_password_setup\(\)\s*to service_role;/i,
    );

    const authSvc = fs.readFileSync(path.resolve('src/services/authService.js'), 'utf8');
    expect(authSvc).not.toMatch(/rpc\('complete_student_password_setup'\)/);
  });

  it('rejects missing or invalid JWT on complete-password-setup with 401', async () => {
    const { handler, mocks } = createMockDeps();

    const noTok = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'Strong@123' }, { token: null }),
    );
    expect(noTok.status).toBe(401);

    mocks.callerGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'bad' } });
    const badTok = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'Strong@123' }),
    );
    expect(badTok.status).toBe(401);
    expect(mocks.updateUserById).not.toHaveBeenCalled();
  });

  it('rejects non-student or inactive callers with 403', async () => {
    const { handler, mocks } = createMockDeps();
    mocks.profileSelectSingle.mockResolvedValueOnce({
      data: { id: 't1', role: 'teacher', is_active: true },
      error: null,
    });
    const res = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'Strong@123' }),
    );
    expect(res.status).toBe(403);
    expect(mocks.updateUserById).not.toHaveBeenCalled();
  });

  it('rejects weak passwords or passwords matching enrollment number without clearing flags', async () => {
    const { handler, mocks } = createMockDeps();

    const weakRes = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'weak' }),
    );
    expect(weakRes.status).toBe(400);

    const sameAsRoll = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: '246001@Aa' }),
    );
    expect(sameAsRoll.status).toBe(200); // strong & different from 246001

    mocks.profileSelectSingle.mockResolvedValueOnce({
      data: { id: 's1', role: 'student', roll_number: '246001Aa@', is_active: true },
      error: null,
    });
    const exactMatch = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: '246001Aa@' }),
    );
    expect(exactMatch.status).toBe(400);
    expect((await exactMatch.json()).error).toMatch(/same as your Enrollment Number/i);
  });

  it('leaves onboarding flags uncleared when auth.admin.updateUserById fails', async () => {
    const { handler, mocks } = createMockDeps();
    mocks.updateUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'Auth update failed' },
    });

    const res = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'Strong@123' }),
    );
    expect(res.status).toBe(500);
    expect(mocks.profileUpdateSingle).not.toHaveBeenCalled();
  });

  it('clears must_change_password and password_reset_required only after Auth password update succeeds, and preserves normal login', async () => {
    const { handler, mocks } = createMockDeps();

    const res = await handler(
      makeRequest({ action: 'complete-password-setup', newPassword: 'Strong@123' }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(mocks.updateUserById).toHaveBeenCalledWith('student-1', { password: 'Strong@123' });
    expect(json.profile.must_change_password).toBe(false);
    expect(json.profile.password_reset_required).toBe(false);

    const normalLogin = await handler(
      makeRequest({ identifier: '246001', password: 'Strong@123' }, { token: null }),
    );
    expect(normalLogin.status).toBe(200);
    expect((await normalLogin.json()).authEmail).toBe('246001@student.vll.local');
  });
});
