import { describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

import { createStudentLoginHandler } from '../../supabase/functions/student-login/index.ts';
import { createCompletePasswordChangeHandler } from '../../supabase/functions/complete-password-change/index.ts';
import { createAdminCreateUserHandler } from '../../supabase/functions/admin-create-user/index.ts';
import { createAdminResetPasswordHandler } from '../../supabase/functions/admin-reset-password/index.ts';
import { createAdminDeleteUserHandler } from '../../supabase/functions/admin-delete-user/index.ts';
import { createDriveHealthCheckHandler } from '../../supabase/functions/drive-health-check/index.ts';

const ORIGIN = 'https://virtual-language-lab.netlify.app';

function postJson(body, headers = {}) {
  return new Request('https://example.supabase.co/functions/v1/fn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

describe('V2 Edge Function Security Tests', () => {
  it('student-login authenticates server-side, never exposes synthetic email, and enforces RPC rate limit', async () => {
    let allowAttempt = true;
    const rpc = vi.fn(async (name) => {
      if (name === 'check_and_bump_rate_limit') return { data: allowAttempt, error: null };
      if (name === 'clear_rate_limit') return { data: null, error: null };
      return { data: null, error: null };
    });
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: {
        user: { id: 'stu-1' },
        session: {
          access_token: 'tok-access',
          refresh_token: 'tok-refresh',
          expires_at: 9999999999,
          expires_in: 3600,
          token_type: 'bearer',
        },
      },
      error: null,
    });

    const adminClient = {
      rpc,
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: 'stu-1', role: 'student', is_active: true, must_change_password: true },
              error: null,
            }),
          }),
        }),
      }),
    };

    const handler = createStudentLoginHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createAnonClient: () => ({ auth: { signInWithPassword } }),
      createAdminClient: () => adminClient,
    });

    const res = await handler(postJson({ enrollmentNumber: '246009', password: 'Temp@Password1' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(JSON.stringify(json)).not.toContain('students.vll.internal');
    expect(json.mustChangePassword).toBe(true);
    expect(rpc).toHaveBeenCalledWith('check_and_bump_rate_limit', expect.objectContaining({ p_max: 10 }));
    expect(rpc).toHaveBeenCalledWith('clear_rate_limit', expect.any(Object));
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: '246009@students.vll.internal',
      password: 'Temp@Password1',
    });

    // Simulate exhausted rate limit
    allowAttempt = false;
    const limited = await handler(postJson({ enrollmentNumber: '246009', password: 'wrong' }));
    expect(limited.status).toBe(429);
  });

  it('rejects disallowed CORS origins with 403', async () => {
    const handler = createStudentLoginHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createAnonClient: () => ({}),
      createAdminClient: () => ({}),
    });
    const res = await handler(
      postJson({ enrollmentNumber: '246009', password: 'x' }, { Origin: 'https://evil.example' }),
    );
    expect(res.status).toBe(403);

    const previewPreflight = await handler(
      new Request('https://example.supabase.co/functions/v1/student-login', {
        method: 'OPTIONS',
        headers: { Origin: 'https://rebuild-v2-clean--virtual-language-lab.netlify.app' },
      }),
    );
    expect(previewPreflight.status).toBe(204);
    expect(previewPreflight.headers.get('Access-Control-Allow-Headers')).toContain('x-supabase-api-version');
  });

  it('complete-password-change leaves must_change_password uncleared if Auth update fails', async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: { message: 'Auth failure' } });
    const profileUpdate = vi.fn();

    const handler = createCompletePasswordChangeHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      }),
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'u1', role: 'student', enrollment_number: '246009', email: null, is_active: true, must_change_password: true },
                error: null,
              }),
            }),
          }),
          update: profileUpdate,
        }),
        auth: { admin: { updateUserById } },
      }),
    });

    const res = await handler(postJson({ newPassword: 'NewStrong@2026' }, { Authorization: 'Bearer jwt' }));
    expect(res.status).toBe(500);
    expect(profileUpdate).not.toHaveBeenCalled();
  });

  it('allows an active Admin to complete mandatory first-login password change and distinguishes DB errors from 403', async () => {
    const adminId = '7e5b59ee-f0e6-4e14-8e0f-cc424b6991e8';
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const auditInsert = vi.fn().mockResolvedValue({ error: null });
    let profileLookup = {
      data: {
        id: adminId,
        role: 'admin',
        enrollment_number: null,
        email: 'admin@college.edu',
        is_active: true,
        must_change_password: true,
      },
      error: null,
    };

    const handler = createCompletePasswordChangeHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: adminId } }, error: null }) },
      }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'audit_logs') return { insert: auditInsert };
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => profileLookup,
              }),
            }),
            update: (patch) => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: { ...profileLookup.data, ...patch },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        },
        auth: { admin: { updateUserById } },
      }),
    });

    const okRes = await handler(postJson({ newPassword: 'AdminStrong@2026' }, { Authorization: 'Bearer admin-jwt' }));
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.profile.must_change_password).toBe(false);
    expect(updateUserById).toHaveBeenCalledWith(adminId, { password: 'AdminStrong@2026' });
    expect(auditInsert).toHaveBeenCalledWith(
      expect.objectContaining({ actor_id: adminId, action: 'password.changed' }),
    );

    // DB/service-role lookup error must surface as 500, not mask as 403
    profileLookup = { data: null, error: { code: '42501', message: 'permission denied' } };
    const dbErrRes = await handler(postJson({ newPassword: 'AdminStrong@2026' }, { Authorization: 'Bearer admin-jwt' }));
    expect(dbErrRes.status).toBe(500);
    expect((await dbErrRes.json()).error).toMatch(/42501/);

    // Inactive account must still be rejected with 403
    profileLookup = {
      data: { id: adminId, role: 'admin', is_active: false, must_change_password: true },
      error: null,
    };
    const inactiveRes = await handler(postJson({ newPassword: 'AdminStrong@2026' }, { Authorization: 'Bearer admin-jwt' }));
    expect(inactiveRes.status).toBe(403);
  });

  it('admin-create-user blocks callers with must_change_password=true and rolls back Auth user on profile error', async () => {
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    let actorProfile = { id: 'adm-1', role: 'admin', is_active: true, must_change_password: true };

    const handler = createAdminCreateUserHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) },
      }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: (col) => ({
                  single: async () => ({ data: actorProfile, error: null }),
                  maybeSingle: async () => ({ data: col === 'id' ? actorProfile : null, error: null }),
                }),
              }),
              insert: () => ({
                select: () => ({ single: async () => ({ data: null, error: { message: 'DB failure' } }) }),
              }),
            };
          }
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'b1', is_active: true }, error: null }) }) }),
          };
        },
        auth: {
          admin: {
            createUser: vi.fn().mockResolvedValue({ data: { user: { id: 'orphan-1' } }, error: null }),
            deleteUser,
          },
        },
      }),
    });

    const blocked = await handler(
      postJson({ role: 'student', fullName: 'A', enrollmentNumber: '246010', tempPassword: 'Strong@2026' }, { Authorization: 'Bearer jwt' }),
    );
    expect(blocked.status).toBe(403);

    actorProfile = { id: 'adm-1', role: 'admin', is_active: true, must_change_password: false };
    const rolledBack = await handler(
      postJson({ role: 'student', fullName: 'A', enrollmentNumber: '246010', tempPassword: 'Strong@2026' }, { Authorization: 'Bearer jwt' }),
    );
    expect(rolledBack.status).toBe(500);
    expect(deleteUser).toHaveBeenCalledWith('orphan-1');
  });

  it('admin-create-user passes extracted token to getUser(token) and provisions enrollment-only bulk students with initial password = enrollmentNumber', async () => {
    const getUser = vi.fn(async (token) => {
      if (token !== 'valid-admin-token') return { data: { user: null }, error: { message: 'missing token' } };
      return { data: { user: { id: 'adm-1' } }, error: null };
    });
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: 'stu-bulk-1' } }, error: null });
    let batchRow = { id: 'b1', is_active: true };

    const cleanHandler = createAdminCreateUserHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser } }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'audit_logs') return { insert: vi.fn().mockResolvedValue({ error: null }) };
          if (table === 'student_batch_memberships') return { insert: vi.fn().mockResolvedValue({ error: null }) };
          if (table === 'batches') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: batchRow, error: null }) }) }) };
          }
          return {
            select: () => ({
              eq: (col) => ({
                maybeSingle: async () => ({
                  data: col === 'id' ? { id: 'adm-1', role: 'admin', is_active: true, must_change_password: false } : null,
                  error: null,
                }),
              }),
            }),
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: { id: 'stu-bulk-1', role: 'student', enrollment_number: 'CO24001', full_name: 'CO24001', must_change_password: true },
                  error: null,
                }),
              }),
            }),
          };
        },
        auth: { admin: { createUser, deleteUser: vi.fn() } },
      }),
    });

    const res = await cleanHandler(
      postJson(
        {
          action: 'bulk-students',
          defaultBatchId: 'b1',
          students: [{ enrollmentNumber: 'CO24001' }],
        },
        { Authorization: 'Bearer valid-admin-token' },
      ),
    );
    expect(getUser).toHaveBeenCalledWith('valid-admin-token');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.createdCount).toBe(1);
    expect(body.failedCount).toBe(0);
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'co24001@students.vll.internal',
        password: 'CO24001',
        email_confirm: true,
      }),
    );

    // Server-side batch validation rejects inactive defaultBatchId
    batchRow = { id: 'b1', is_active: false };
    const badBatchRes = await cleanHandler(
      postJson(
        {
          action: 'bulk-students',
          defaultBatchId: 'b1',
          students: [{ enrollmentNumber: 'CO24002' }],
        },
        { Authorization: 'Bearer valid-admin-token' },
      ),
    );
    expect(badBatchRes.status).toBe(400);
  });

  it('admin-create-user rejects missing/expired tokens and creates single Teacher and Student with valid Admin JWT', async () => {
    const getUser = vi.fn(async (token) => {
      if (token !== 'valid-admin-jwt') return { data: { user: null }, error: { message: 'JWT expired' } };
      return { data: { user: { id: 'adm-1' } }, error: null };
    });
    const createUser = vi.fn()
      .mockResolvedValueOnce({ data: { user: { id: 'teacher-1' } }, error: null })
      .mockResolvedValueOnce({ data: { user: { id: 'student-1' } }, error: null });
    const membershipInsert = vi.fn().mockResolvedValue({ error: null });

    const handler = createAdminCreateUserHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser } }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'audit_logs') return { insert: vi.fn().mockResolvedValue({ error: null }) };
          if (table === 'student_batch_memberships') return { insert: membershipInsert };
          if (table === 'batches') {
            return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'b1', is_active: true }, error: null }) }) }) };
          }
          return {
            select: () => ({
              eq: (col) => ({
                maybeSingle: async () => ({
                  data: col === 'id' ? { id: 'adm-1', role: 'admin', is_active: true, must_change_password: false } : null,
                  error: null,
                }),
              }),
            }),
            insert: (row) => ({
              select: () => ({
                single: async () => ({ data: { ...row }, error: null }),
              }),
            }),
          };
        },
        auth: { admin: { createUser, deleteUser: vi.fn() } },
      }),
    });

    const missingTok = await handler(
      postJson({ role: 'teacher', fullName: 'T', email: 't@college.edu', tempPassword: 'Strong@2026' }),
    );
    expect(missingTok.status).toBe(401);

    const expiredTok = await handler(
      postJson(
        { role: 'teacher', fullName: 'T', email: 't@college.edu', tempPassword: 'Strong@2026' },
        { Authorization: 'Bearer expired-jwt' },
      ),
    );
    expect(expiredTok.status).toBe(401);

    const teacherRes = await handler(
      postJson(
        { role: 'teacher', fullName: 'Prof. Kulkarni', email: 'kulkarni@college.edu', department: 'English', tempPassword: 'Strong@2026' },
        { Authorization: 'Bearer valid-admin-jwt' },
      ),
    );
    expect(teacherRes.status).toBe(201);
    const teacherJson = await teacherRes.json();
    expect(teacherJson.profile).toMatchObject({ role: 'teacher', email: 'kulkarni@college.edu', must_change_password: true });

    const studentRes = await handler(
      postJson(
        { role: 'student', fullName: 'Aarav Patil', enrollmentNumber: '246030', batchId: 'b1', tempPassword: 'Strong@2026' },
        { Authorization: 'Bearer valid-admin-jwt' },
      ),
    );
    expect(studentRes.status).toBe(201);
    const studentJson = await studentRes.json();
    expect(studentJson.profile).toMatchObject({ role: 'student', enrollment_number: '246030', must_change_password: true });
    expect(membershipInsert).toHaveBeenCalledWith(
      expect.objectContaining({ student_id: 'student-1', batch_id: 'b1', is_active: true }),
    );
  });

  it('admin-reset-password forbids non-admin callers', async () => {
    const handler = createAdminResetPasswordHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 't1' } }, error: null }) },
      }),
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 't1', role: 'teacher', is_active: true, must_change_password: false },
                error: null,
              }),
            }),
          }),
        }),
        auth: { admin: {} },
      }),
    });

    const res = await handler(
      postJson({ userId: 's1', tempPassword: 'Strong@2026' }, { Authorization: 'Bearer jwt' }),
    );
    expect(res.status).toBe(403);
  });

  it('admin-delete-user blocks non-admins, blocks self-deletion, protects academic history, and deletes test user cleanly', async () => {
    let actor = { id: 'adm-1', role: 'teacher', is_active: true, must_change_password: false };
    let rpcResult = { data: { deleted: true }, error: null };
    const rpc = vi.fn(async () => rpcResult);
    const deleteUser = vi.fn().mockResolvedValue({ error: null });

    const handler = createAdminDeleteUserHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) },
      }),
      createAdminClient: () => ({
        rpc,
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: actor, error: null }),
            }),
          }),
        }),
        auth: { admin: { deleteUser } },
      }),
    });

    // Non-admin blocked
    const nonAdmin = await handler(postJson({ userId: 'stu-test' }, { Authorization: 'Bearer jwt' }));
    expect(nonAdmin.status).toBe(403);

    // Self-deletion blocked
    actor = { id: 'adm-1', role: 'admin', is_active: true, must_change_password: false };
    const selfDel = await handler(postJson({ userId: 'adm-1' }, { Authorization: 'Bearer jwt' }));
    expect(selfDel.status).toBe(400);
    expect(deleteUser).not.toHaveBeenCalled();

    // Academic history protected unless explicitly confirmed
    rpcResult = {
      data: null,
      error: { message: 'User has academic history (2 attempt(s), 0 evaluation(s), 0 allocation(s)). Confirm permanent test cleanup explicitly.' },
    };
    const protectedRes = await handler(postJson({ userId: 'stu-test' }, { Authorization: 'Bearer jwt' }));
    expect(protectedRes.status).toBe(409);
    expect(deleteUser).not.toHaveBeenCalled();

    // Confirmed test user deletion succeeds and removes Auth user
    rpcResult = { data: { deleted: true, deletedAttempts: 0 }, error: null };
    const okRes = await handler(
      postJson({ userId: 'stu-test', confirmAcademicCleanup: false }, { Authorization: 'Bearer jwt' }),
    );
    expect(okRes.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('delete_test_user_profile', {
      p_actor_id: 'adm-1',
      p_target_user_id: 'stu-test',
      p_confirm_academic_cleanup: false,
    });
    expect(deleteUser).toHaveBeenCalledWith('stu-test');
  });

  it('complete-password-change requires and verifies currentPassword for voluntary password updates', async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const signInWithPassword = vi.fn(async ({ password }) =>
      password === 'Current@123'
        ? { data: { user: { id: 'u-1' } }, error: null }
        : { data: null, error: { message: 'Invalid login credentials' } },
    );

    const handler = createCompletePasswordChangeHandler({
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({
        auth: {
          getUser: async () => ({ data: { user: { id: 'u-1', email: 'teacher@gpcs.edu' } }, error: null }),
          signInWithPassword,
        },
      }),
      createAdminClient: () => ({
        auth: { admin: { updateUserById } },
        from: (table) => {
          if (table === 'audit_logs') return { insert: async () => ({ error: null }) };
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'u-1',
                    role: 'teacher',
                    email: 'teacher@gpcs.edu',
                    is_active: true,
                    must_change_password: false,
                  },
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: { id: 'u-1', role: 'teacher', must_change_password: false, profile_completed: true },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        },
      }),
    });

    const missingCurrent = await handler(postJson({ newPassword: 'NewStrong@456' }, { Authorization: 'Bearer jwt' }));
    expect(missingCurrent.status).toBe(400);
    expect(updateUserById).not.toHaveBeenCalled();

    const wrongCurrent = await handler(
      postJson({ currentPassword: 'Wrong@123', newPassword: 'NewStrong@456' }, { Authorization: 'Bearer jwt' }),
    );
    expect(wrongCurrent.status).toBe(401);
    expect(updateUserById).not.toHaveBeenCalled();

    const validRes = await handler(
      postJson({ currentPassword: 'Current@123', newPassword: 'NewStrong@456' }, { Authorization: 'Bearer jwt' }),
    );
    expect(validRes.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith('u-1', { password: 'NewStrong@456' });
  });

  it('drive-health-check enforces Admin-only auth, CORS, and never leaks tokens, secrets, or raw Google errors', async () => {
    const driveConfig = {
      clientId: 'cid-secret-123',
      clientSecret: 'csec-super-secret-456',
      refreshToken: 'rtok-super-secret-789',
      folderId: 'fid-private-000',
    };

    const makeProfileClient = (profile) => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: profile, error: null }),
          }),
        }),
      }),
    });

    const mockFetchSuccess = vi.fn(async (url) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.live-access-token-secret', expires_in: 3599 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          id: 'fid-private-000',
          name: 'VLL-V2-Media-Backup',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    // 1. Disallowed origin -> 403
    const baseDeps = {
      allowedOrigin: ORIGIN,
      isConfigured: () => true,
      createCallerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm-1' } }, error: null }) } }),
      createAdminClient: () => makeProfileClient({ id: 'adm-1', role: 'admin', is_active: true }),
      getDriveConfig: () => driveConfig,
      fetchFn: mockFetchSuccess,
    };
    const handler = createDriveHealthCheckHandler(baseDeps);

    const badOriginRes = await handler(
      new Request('https://example.supabase.co/functions/v1/drive-health-check', {
        method: 'POST',
        headers: { Origin: 'https://evil.example.com', Authorization: 'Bearer jwt' },
      }),
    );
    expect(badOriginRes.status).toBe(403);

    // 2. Missing bearer token -> 401
    const noAuthRes = await handler(postJson({}));
    expect(noAuthRes.status).toBe(401);

    // 3. Non-admin (teacher) -> 403
    const teacherHandler = createDriveHealthCheckHandler({
      ...baseDeps,
      createAdminClient: () => makeProfileClient({ id: 'tch-1', role: 'teacher', is_active: true }),
    });
    const teacherRes = await teacherHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(teacherRes.status).toBe(403);

    // 4. Inactive admin -> 403
    const inactiveAdminHandler = createDriveHealthCheckHandler({
      ...baseDeps,
      createAdminClient: () => makeProfileClient({ id: 'adm-2', role: 'admin', is_active: false }),
    });
    const inactiveRes = await inactiveAdminHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(inactiveRes.status).toBe(403);

    // 5. Active admin healthy check -> 200 and zero secret/token leakage
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

    const okRes = await handler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(okRes.status).toBe(200);
    const okBody = await okRes.text();
    const okJson = JSON.parse(okBody);
    expect(okJson.connected).toBe(true);
    expect(okJson.folderAccessible).toBe(true);
    expect(okJson.folderName).toBe('VLL-V2-Media-Backup');

    for (const secret of [
      'cid-secret-123',
      'csec-super-secret-456',
      'rtok-super-secret-789',
      'ya29.live-access-token-secret',
      'fid-private-000',
    ]) {
      expect(okBody).not.toContain(secret);
    }
    expect(logSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
    errSpy.mockRestore();

    // 6. Missing secrets -> 503 MISSING_DRIVE_SECRETS
    const missingSecretsHandler = createDriveHealthCheckHandler({
      ...baseDeps,
      getDriveConfig: () => null,
    });
    const missingRes = await missingSecretsHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(missingRes.status).toBe(503);
    expect(await missingRes.json()).toMatchObject({
      connected: false,
      folderAccessible: false,
      errorCategory: 'MISSING_DRIVE_SECRETS',
    });

    // 7. Expired/revoked OAuth refresh token -> 503 OAUTH_TOKEN_EXPIRED_OR_REVOKED (no raw Google error leaked)
    const expiredHandler = createDriveHealthCheckHandler({
      ...baseDeps,
      fetchFn: vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Raw Google internal detail rtok-super-secret-789',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    });
    const expiredRes = await expiredHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(expiredRes.status).toBe(503);
    const expiredText = await expiredRes.text();
    expect(JSON.parse(expiredText)).toMatchObject({
      connected: false,
      folderAccessible: false,
      errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED',
    });
    expect(expiredText).not.toContain('Raw Google internal detail');
    expect(expiredText).not.toContain('rtok-super-secret-789');

    // 8. Folder inaccessible / trashed -> 503 FOLDER_NOT_FOUND_OR_INACCESSIBLE
    const missingFolderHandler = createDriveHealthCheckHandler({
      ...baseDeps,
      fetchFn: vi.fn(async (url) => {
        if (String(url).includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'ya29.ok' }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { code: 404, message: 'File not found' } }), { status: 404 });
      }),
    });
    const folderRes = await missingFolderHandler(postJson({}, { Authorization: 'Bearer jwt' }));
    expect(folderRes.status).toBe(503);
    expect(await folderRes.json()).toMatchObject({
      connected: false,
      folderAccessible: false,
      errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE',
    });
  });
});
