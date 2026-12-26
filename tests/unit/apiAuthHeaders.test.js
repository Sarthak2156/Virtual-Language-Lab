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
  resolveMediaAccessUrls,
  studentSaveResponse,
  uploadMediaFile,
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

  it('deduplicates concurrent refreshSession calls and never returns a stale token when refresh fails', async () => {
    const expiredAt = Math.floor(Date.now() / 1000) - 5;
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'stale-expired-jwt', expires_at: expiredAt } },
      error: null,
    });

    let resolveRefresh;
    mockRefreshSession.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    mockInvoke.mockResolvedValue({
      data: {
        urls: {
          '11111111-1111-4111-8111-111111111111': { url: 'https://signed.example/1.png', mediaKind: 'image' },
          '22222222-2222-4222-8222-222222222222': { url: 'https://signed.example/2.png', mediaKind: 'image' },
        },
      },
      error: null,
    });

    const p1 = resolveMediaAccessUrls(['11111111-1111-4111-8111-111111111111']);
    const p2 = resolveMediaAccessUrls(['22222222-2222-4222-8222-222222222222']);

    await Promise.resolve();
    resolveRefresh({
      data: { session: { access_token: 'shared-fresh-jwt', expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockInvoke).toHaveBeenNthCalledWith(
      1,
      'media-access',
      expect.objectContaining({ headers: { Authorization: 'Bearer shared-fresh-jwt' } }),
    );
    expect(mockInvoke).toHaveBeenNthCalledWith(
      2,
      'media-access',
      expect.objectContaining({ headers: { Authorization: 'Bearer shared-fresh-jwt' } }),
    );
    expect(r1['11111111-1111-4111-8111-111111111111'].url).toBe('https://signed.example/1.png');
    expect(r2['22222222-2222-4222-8222-222222222222'].url).toBe('https://signed.example/2.png');

    // Failed refresh must NOT send stale-expired-jwt and must clear in-flight promise
    mockInvoke.mockClear();
    mockRefreshSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Refresh expired' } });
    await expect(
      resolveMediaAccessUrls(['33333333-3333-4333-8333-333333333333']),
    ).rejects.toThrow(/session has expired/i);
    expect(mockInvoke).not.toHaveBeenCalled();

    // Subsequent call after failed refresh can retry refresh cleanly
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: { access_token: 'recovered-jwt', expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    mockInvoke.mockResolvedValueOnce({
      data: { urls: { '33333333-3333-4333-8333-333333333333': { url: 'https://signed.example/3.png' } } },
      error: null,
    });
    const recovered = await resolveMediaAccessUrls(['33333333-3333-4333-8333-333333333333']);
    expect(recovered['33333333-3333-4333-8333-333333333333'].url).toBe('https://signed.example/3.png');
  });

  it('retries once after refreshing on HTTP 401 and does not retry indefinitely or on non-401 errors', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'initial-jwt', expires_at: futureExp } },
      error: null,
    });

    const err401 = new Error('Edge Function returned a non-2xx status code');
    err401.context = new Response(JSON.stringify({ error: 'Unauthorized: valid session required.' }), { status: 401 });

    // Case 1: 401 -> refresh -> succeeds on single retry
    mockInvoke
      .mockResolvedValueOnce({ data: null, error: err401 })
      .mockResolvedValueOnce({
        data: { urls: { '44444444-4444-4444-8444-444444444444': { url: 'https://signed.example/4.png' } } },
        error: null,
      });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: { access_token: 'retried-jwt', expires_at: futureExp } },
      error: null,
    });

    const res = await resolveMediaAccessUrls(['44444444-4444-4444-8444-444444444444']);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledTimes(2);
    expect(mockInvoke).toHaveBeenNthCalledWith(
      2,
      'media-access',
      expect.objectContaining({ headers: { Authorization: 'Bearer retried-jwt' } }),
    );
    expect(res['44444444-4444-4444-8444-444444444444'].url).toBe('https://signed.example/4.png');

    // Case 2: Retry also returns 401 -> stops after 1 retry and surfaces clear error
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'initial-jwt', expires_at: futureExp } },
      error: null,
    });
    const err401a = new Error('Edge Function returned a non-2xx status code');
    err401a.context = new Response(JSON.stringify({ error: 'Unauthorized: valid session required.' }), { status: 401 });
    const err401b = new Error('Edge Function returned a non-2xx status code');
    err401b.context = new Response(JSON.stringify({ error: 'Unauthorized: valid session required.' }), { status: 401 });

    mockInvoke
      .mockResolvedValueOnce({ data: null, error: err401a })
      .mockResolvedValueOnce({ data: null, error: err401b });
    mockRefreshSession.mockResolvedValueOnce({
      data: { session: { access_token: 'retried-jwt-2', expires_at: futureExp } },
      error: null,
    });

    await expect(resolveMediaAccessUrls(['55555555-5555-4555-8555-555555555555'])).rejects.toThrow(
      /Unauthorized: valid session required/i,
    );
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledTimes(2);

    // Case 3: Non-401 error (e.g., 403) does NOT trigger refresh or retry
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'initial-jwt', expires_at: futureExp } },
      error: null,
    });
    const err403 = new Error('Edge Function returned a non-2xx status code');
    err403.context = new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    mockInvoke.mockResolvedValueOnce({ data: null, error: err403 });

    await expect(resolveMediaAccessUrls(['66666666-6666-4666-8666-666666666666'])).rejects.toThrow(/Forbidden/i);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('uploadMediaFile uploads to Drive resumableUploadUrl and passes driveFileId when present or falls back cleanly when empty', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 600;
    const origFetch = globalThis.fetch;

    try {
      // Case 1: Drive PUT returns JSON with id
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: 'adm-jwt', expires_at: futureExp } },
        error: null,
      });
      mockInvoke
        .mockResolvedValueOnce({
          data: {
            mediaId: 'm-1',
            resumableUploadUrl: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=u1',
          },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { mediaId: 'm-1', uploadStatus: 'verified', backupStatus: 'backed_up' },
          error: null,
        });

      const fetchSpy1 = vi.fn(async () => new Response(JSON.stringify({ id: 'drv-put-1' }), { status: 200 }));
      globalThis.fetch = fetchSpy1;

      const file = new File(['abc'], 'diagram.png', { type: 'image/png' });
      const res1 = await uploadMediaFile({
        file,
        scope: 'question_attachment',
        mediaKind: 'image',
        versionId: 'ver-1',
      });
      expect(res1.mediaId).toBe('m-1');
      expect(fetchSpy1).toHaveBeenCalledWith(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=u1',
        expect.objectContaining({ method: 'PUT' }),
      );
      expect(mockInvoke).toHaveBeenNthCalledWith(2, 'media-upload-finalize', {
        body: { mediaId: 'm-1', driveFileId: 'drv-put-1' },
        headers: { Authorization: 'Bearer adm-jwt' },
      });

      // Case 2: Drive PUT returns empty body -> falls back to { mediaId } only
      vi.clearAllMocks();
      mockGetSession.mockResolvedValue({
        data: { session: { access_token: 'adm-jwt', expires_at: futureExp } },
        error: null,
      });
      mockInvoke
        .mockResolvedValueOnce({
          data: {
            mediaId: 'm-2',
            resumableUploadUrl: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=u2',
          },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { mediaId: 'm-2', uploadStatus: 'verified', backupStatus: 'backed_up' },
          error: null,
        });

      globalThis.fetch = vi.fn(async () => new Response('', { status: 200 }));
      const res2 = await uploadMediaFile({
        file,
        scope: 'question_attachment',
        mediaKind: 'image',
        versionId: 'ver-1',
      });
      expect(res2.mediaId).toBe('m-2');
      expect(mockInvoke).toHaveBeenNthCalledWith(2, 'media-upload-finalize', {
        body: { mediaId: 'm-2' },
        headers: { Authorization: 'Bearer adm-jwt' },
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
