import { describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

const { createProvisionTeacherHandler } = await import(
  '../../supabase/functions/admin-provision-teacher/index.ts'
);

const ALLOWED_ORIGIN = 'https://virtual-language-lab.netlify.app';

function createMockDeps(overrides = {}) {
  const auditEvents = [];
  const callerGetUser = vi.fn(async () => ({
    data: { user: { id: 'admin-1' } },
    error: null,
  }));
  const profileSingle = vi.fn(async () => ({
    data: { id: 'admin-1', role: 'admin', is_active: true },
    error: null,
  }));
  const enrollmentMaybeSingle = vi.fn(async () => ({ data: null, error: null }));
  const existingProfileMaybeSingle = vi.fn(async () => ({ data: null, error: null }));
  const profileUpdateSingle = vi.fn(async () => ({
    data: {
      id: 'teacher-new-1',
      email: 'prof.deshmukh@college.edu',
      full_name: 'Prof. Deshmukh',
      role: 'teacher',
      designation: 'Lecturer',
      department: 'CO',
      is_active: true,
      created_at: '2026-12-19T00:00:00Z',
    },
    error: null,
  }));
  const createUser = vi.fn(async () => ({
    data: { user: { id: 'teacher-new-1' } },
    error: null,
  }));
  const deleteUser = vi.fn(async () => ({ error: null }));
  const resetPasswordForEmail = vi.fn(async () => ({ error: null }));

  const adminClient = {
    from: (table) => {
      if (table === 'student_enrollments') {
        return {
          select: () => ({ ilike: () => ({ maybeSingle: enrollmentMaybeSingle }) }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({ single: profileSingle }),
            ilike: () => ({ maybeSingle: existingProfileMaybeSingle }),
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
      admin: { createUser, deleteUser },
      resetPasswordForEmail,
    },
  };

  const deps = {
    allowedOrigin: ALLOWED_ORIGIN,
    isConfigured: () => true,
    createCallerClient: () => ({ auth: { getUser: callerGetUser } }),
    createAdminClient: () => adminClient,
    auditLog: (entry) => auditEvents.push(entry),
    ...overrides,
  };

  return {
    deps,
    handler: createProvisionTeacherHandler(deps),
    auditEvents,
    mocks: {
      callerGetUser,
      profileSingle,
      enrollmentMaybeSingle,
      existingProfileMaybeSingle,
      profileUpdateSingle,
      createUser,
      deleteUser,
      resetPasswordForEmail,
    },
  };
}

function makeRequest(body, { origin = ALLOWED_ORIGIN, token = 'valid-jwt', method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (origin) headers.Origin = origin;
  if (token !== null) headers.Authorization = `Bearer ${token}`;

  return new Request('https://example.supabase.co/functions/v1/admin-provision-teacher', {
    method,
    headers,
    body:
      method === 'OPTIONS' || method === 'GET' || method === 'HEAD'
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });
}

const VALID_INVITE_BODY = {
  email: ' Prof.Deshmukh@College.edu ',
  fullName: 'Prof. Deshmukh',
  designation: 'Lecturer',
  department: 'CO',
  mode: 'invite',
};

describe('admin-provision-teacher Edge Function (mocked unit tests, NOT live deployment)', () => {
  it('rejects requests from disallowed origins (including OPTIONS preflight)', async () => {
    const { handler, auditEvents } = createMockDeps();
    const res = await handler(makeRequest(VALID_INVITE_BODY, { origin: 'https://evil.example.com' }));
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(auditEvents[0].reason).toBe('disallowed_origin');

    const preflight = await handler(
      makeRequest(null, { origin: 'https://evil.example.com', method: 'OPTIONS', token: null }),
    );
    expect(preflight.status).toBe(403);
  });

  it('handles valid OPTIONS preflight and rejects non-POST methods', async () => {
    const { handler } = createMockDeps();
    const preflight = await handler(makeRequest(null, { method: 'OPTIONS', token: null }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(ALLOWED_ORIGIN);

    const getRes = await handler(makeRequest(null, { method: 'GET' }));
    expect(getRes.status).toBe(405);
  });

  it('rejects missing or invalid Bearer tokens with 401', async () => {
    const { handler, mocks } = createMockDeps();
    const missing = await handler(makeRequest(VALID_INVITE_BODY, { token: null }));
    expect(missing.status).toBe(401);

    mocks.callerGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'bad jwt' } });
    const invalid = await handler(makeRequest(VALID_INVITE_BODY, { token: 'expired' }));
    expect(invalid.status).toBe(401);
  });

  it('rejects Student, Teacher, and inactive Admin callers with 403', async () => {
    const { handler, mocks } = createMockDeps();

    for (const badProfile of [
      { id: 'u1', role: 'student', is_active: true },
      { id: 'u2', role: 'teacher', is_active: true },
      { id: 'u3', role: 'admin', is_active: false },
    ]) {
      mocks.profileSingle.mockResolvedValueOnce({ data: badProfile, error: null });
      const res = await handler(makeRequest(VALID_INVITE_BODY));
      expect(res.status).toBe(403);
      expect(mocks.createUser).not.toHaveBeenCalled();
    }
  });

  it('rejects invalid JSON and malformed input fields with 400', async () => {
    const { handler } = createMockDeps();

    expect((await handler(makeRequest('{bad-json'))).status).toBe(400);
    expect((await handler(makeRequest({ ...VALID_INVITE_BODY, email: 'not-an-email' }))).status).toBe(400);
    expect((await handler(makeRequest({ ...VALID_INVITE_BODY, fullName: '  ' }))).status).toBe(400);
    expect((await handler(makeRequest({ ...VALID_INVITE_BODY, mode: 'unknown' }))).status).toBe(400);
    expect(
      (await handler(makeRequest({ ...VALID_INVITE_BODY, mode: 'password', temporaryPassword: 'short' }))).status,
    ).toBe(400);
  });

  it('rejects student enrollment email conflict and duplicate profile email with 409', async () => {
    const { handler, mocks } = createMockDeps();

    mocks.enrollmentMaybeSingle.mockResolvedValueOnce({ data: { id: 'enr-1' }, error: null });
    const enrollConflict = await handler(makeRequest(VALID_INVITE_BODY));
    expect(enrollConflict.status).toBe(409);
    expect(mocks.createUser).not.toHaveBeenCalled();

    mocks.existingProfileMaybeSingle.mockResolvedValueOnce({
      data: { id: 'prof-1', role: 'teacher' },
      error: null,
    });
    const dupConflict = await handler(makeRequest(VALID_INVITE_BODY));
    expect(dupConflict.status).toBe(409);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('handles Auth creation failure without leaking internal error details or calling deleteUser', async () => {
    const { handler, mocks } = createMockDeps();
    mocks.createUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'internal postgres secret detail' },
    });

    const res = await handler(makeRequest(VALID_INVITE_BODY));
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Unable to create teacher Auth account/i);
    expect(json.error).not.toContain('internal postgres secret detail');
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it('cleans up ONLY the newly created Auth user when profile update fails, and handles cleanup failure safely', async () => {
    const { handler, mocks, auditEvents } = createMockDeps();

    mocks.profileUpdateSingle.mockResolvedValueOnce({ data: null, error: { message: 'db fail' } });
    const res1 = await handler(makeRequest(VALID_INVITE_BODY));
    expect(res1.status).toBe(500);
    expect(mocks.deleteUser).toHaveBeenCalledWith('teacher-new-1');
    expect((await res1.json()).error).toMatch(/safely removed/i);

    mocks.profileUpdateSingle.mockResolvedValueOnce({ data: null, error: { message: 'db fail' } });
    mocks.deleteUser.mockResolvedValueOnce({ error: { message: 'cleanup failed' } });
    const res2 = await handler(makeRequest(VALID_INVITE_BODY));
    expect(res2.status).toBe(500);
    expect((await res2.json()).error).toMatch(/requires admin attention/i);
    expect(auditEvents.some((e) => e.reason === 'profile_update_and_cleanup_failed')).toBe(true);
  });

  it('validates isActive strictly as a boolean (rejects strings/numbers, accepts false, defaults to true)', async () => {
    const { handler, mocks, auditEvents } = createMockDeps();

    const strRes = await handler(makeRequest({ ...VALID_INVITE_BODY, isActive: 'false' }));
    expect(strRes.status).toBe(400);
    expect(mocks.createUser).not.toHaveBeenCalled();

    const numRes = await handler(makeRequest({ ...VALID_INVITE_BODY, isActive: 0 }));
    expect(numRes.status).toBe(400);
    expect(mocks.createUser).not.toHaveBeenCalled();

    const falseRes = await handler(makeRequest({ ...VALID_INVITE_BODY, isActive: false }));
    expect(falseRes.status).toBe(200);
    expect(auditEvents.at(-1).isActive).toBe(false);

    const omittedRes = await handler(makeRequest({ ...VALID_INVITE_BODY }));
    expect(omittedRes.status).toBe(200);
    expect(auditEvents.at(-1).isActive).toBe(true);
  });

  it('handles concurrent createUser duplicate/enrollment conflict errors with 409', async () => {
    const { handler, mocks, auditEvents } = createMockDeps();
    mocks.createUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'This email matches an existing student enrollment record' },
    });

    const res = await handler(makeRequest(VALID_INVITE_BODY));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error).toMatch(/conflict/i);
    expect(auditEvents.at(-1).reason).toBe('auth_create_conflict');
  });

  it('rejects malformed normalized emails and masks emails in audit logs', async () => {
    const { handler, auditEvents } = createMockDeps();
    expect((await handler(makeRequest({ ...VALID_INVITE_BODY, email: '   ' }))).status).toBe(400);
    expect((await handler(makeRequest({ ...VALID_INVITE_BODY, email: 'bad@@domain.com' }))).status).toBe(400);

    const okRes = await handler(makeRequest({ ...VALID_INVITE_BODY, email: '  PrOf.New@College.EDU ' }));
    expect(okRes.status).toBe(200);
    const serialized = JSON.stringify(auditEvents);
    expect(serialized).not.toContain('prof.new@college.edu');
    expect(serialized).toContain('pr***@college.edu');
  });

  it('reports honest emailRequestAccepted=false when invite password-setup email fails', async () => {
    const { handler, mocks } = createMockDeps();
    mocks.resetPasswordForEmail.mockResolvedValueOnce({ error: { message: 'SMTP down' } });

    const res = await handler(makeRequest(VALID_INVITE_BODY));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.emailRequestAccepted).toBe(false);
    expect(json.deliveryStatus).toBe('failed');
    expect(json.notice).toMatch(/failed/i);
  });

  it('succeeds in both invite and password modes with trusted app_metadata and no secret leakage in audit logs', async () => {
    const { handler, mocks, auditEvents } = createMockDeps();

    const inviteRes = await handler(makeRequest(VALID_INVITE_BODY));
    const inviteJson = await inviteRes.json();
    expect(inviteRes.status).toBe(200);
    expect(inviteJson.emailRequestAccepted).toBe(true);
    expect(inviteJson.deliveryStatus).toBe('accepted_not_confirmed');
    expect(mocks.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'prof.deshmukh@college.edu',
        app_metadata: { provisioned_by_admin: 'true' },
      }),
    );

    const pwdRes = await handler(
      makeRequest({
        ...VALID_INVITE_BODY,
        mode: 'password',
        temporaryPassword: 'StrongPassword#2026',
      }),
    );
    const pwdJson = await pwdRes.json();
    expect(pwdRes.status).toBe(200);
    expect(pwdJson.mode).toBe('password');
    expect(JSON.stringify(auditEvents)).not.toContain('StrongPassword#2026');
  });
});
