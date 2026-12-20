import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

import { createStudentOnboardingHandler } from '../../supabase/functions/student-onboarding/index.ts';
import { createProvisionTeacherHandler } from '../../supabase/functions/admin-provision-teacher/index.ts';

function createOnboardingMocks({
  existingProfile = null,
  enrollment = {
    id: 'enr-1',
    enrollment_number: '246009',
    batch_id: 'batch-s1',
    status: 'pending',
    linked_profile_id: null,
  },
  batch = { id: 'batch-s1', is_active: true },
  authUserEmail = '246009@student.vll.local',
} = {}) {
  const createUser = vi.fn().mockResolvedValue({
    data: { user: { id: 'stu-new' } },
    error: null,
  });
  const getUserById = vi.fn().mockResolvedValue({
    data: { user: { id: existingProfile?.id ?? 'stu-1', email: authUserEmail } },
    error: null,
  });

  const adminClient = {
    from: vi.fn((table) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            ilike: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: existingProfile, error: null }),
            }),
            eq: () => ({
              ilike: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: existingProfile, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'student_enrollments') {
        return {
          select: () => ({
            ilike: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: enrollment, error: null }),
            }),
          }),
        };
      }
      if (table === 'batches') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: batch, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
    auth: {
      admin: {
        getUserById,
        createUser,
        updateUserById: vi.fn(),
      },
    },
  };

  const handler = createStudentOnboardingHandler({
    allowedOrigin: 'https://virtual-language-lab.netlify.app',
    isConfigured: () => true,
    createCallerClient: () => ({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    }),
    createAdminClient: () => adminClient,
  });

  return { handler, createUser, getUserById };
}

function makeOnboardingPost(payload) {
  return new Request('https://example.supabase.co/functions/v1/student-onboarding', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://virtual-language-lab.netlify.app',
    },
    body: JSON.stringify(payload),
  });
}

describe('Student Onboarding Optional Email & Staff Required Email', () => {
  it('enforces nullable student email, staff required email, atomic index recreation, and pre-mutation batch check in SQL', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/20261220050000_allow_nullable_student_profile_email.sql'),
      'utf8',
    );
    expect(sql).toMatch(/alter table public\.profiles[\s\S]*?alter column email drop not null/i);
    expect(sql).toMatch(/profiles_email_non_empty_check/i);
    expect(sql).toMatch(
      /profiles_email_required_for_staff_check[\s\S]*?role = 'student'[\s\S]*?or \(email is not null and length\(trim\(email\)\) > 0\)/i,
    );
    expect(sql).toMatch(/drop index if exists public\.profiles_email_ci_uidx;/i);
    expect(sql).toMatch(
      /create unique index profiles_email_ci_uidx\s+on public\.profiles \(lower\(trim\(email\)\)\)\s+where email is not null;/i,
    );
    expect(sql).toMatch(/nullif\(lower\(trim\(v_enrollment\.email\)\), ''\)/i);
    expect(sql).toMatch(/Teacher accounts require a valid external email address/i);
    expect(sql).toMatch(/v_resolved_student_email is not null and exists/i);

    const studentBranch = sql.slice(sql.search(/-- \(b\) & \(c\) Student account creation/i));
    const batchCheckIdx = studentBranch.search(
      /from public\.student_batches sb where sb\.student_id = new\.id/i,
    );
    const insertProfileIdx = studentBranch.search(/insert into public\.profiles/i);
    const updateEnrollmentIdx = studentBranch.search(/update public\.student_enrollments/i);
    expect(batchCheckIdx).toBeGreaterThan(-1);
    expect(insertProfileIdx).toBeGreaterThan(batchCheckIdx);
    expect(updateEnrollmentIdx).toBeGreaterThan(batchCheckIdx);
  });

  it('provisions pre-enrolled student with no email using enrollment-number login', async () => {
    const { handler, createUser } = createOnboardingMocks();
    const res = await handler(makeOnboardingPost({ identifier: '246009', password: '246009' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      authEmail: '246009@student.vll.local',
      firstTimeProvisioned: true,
    });
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: '246009@student.vll.local',
        email_confirm: true,
        app_metadata: {
          provisioned_student_enrollment: 'true',
          enrollment_number: '246009',
        },
      }),
    );
  });

  it('resolves login for students with optional email or enrollment number', async () => {
    const { handler, createUser, getUserById } = createOnboardingMocks({
      existingProfile: { id: 'stu-opt', role: 'student', is_active: true },
      authUserEmail: '246009@student.vll.local',
    });

    const byEmailRes = await handler(
      makeOnboardingPost({ identifier: 'student@example.com', password: 'Strong@123' }),
    );
    expect(byEmailRes.status).toBe(200);
    expect(await byEmailRes.json()).toEqual({ authEmail: '246009@student.vll.local' });

    const byRollRes = await handler(
      makeOnboardingPost({ identifier: '246009', password: 'Strong@123' }),
    );
    expect(byRollRes.status).toBe(200);
    expect(await byRollRes.json()).toEqual({ authEmail: '246009@student.vll.local' });
    expect(getUserById).toHaveBeenCalledTimes(2);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('rejects invalid enrollment, inactive batch, and already-linked enrollment without creating Auth users', async () => {
    const missingEnr = createOnboardingMocks({ enrollment: null });
    const resMissing = await missingEnr.handler(
      makeOnboardingPost({ identifier: '999999', password: '999999' }),
    );
    expect(resMissing.status).toBe(401);
    expect(missingEnr.createUser).not.toHaveBeenCalled();

    const inactiveBatch = createOnboardingMocks({ batch: { id: 'batch-s1', is_active: false } });
    const resInactiveBatch = await inactiveBatch.handler(
      makeOnboardingPost({ identifier: '246009', password: '246009' }),
    );
    expect(resInactiveBatch.status).toBe(403);
    expect(inactiveBatch.createUser).not.toHaveBeenCalled();

    const linkedEnr = createOnboardingMocks({
      enrollment: {
        id: 'enr-1',
        enrollment_number: '246009',
        batch_id: 'batch-s1',
        status: 'registered',
        linked_profile_id: 'stu-existing',
      },
    });
    const resLinked = await linkedEnr.handler(
      makeOnboardingPost({ identifier: '246009', password: '246009' }),
    );
    expect(resLinked.status).toBe(409);
    expect(linkedEnr.createUser).not.toHaveBeenCalled();
  });

  it('requires a valid non-duplicate email when provisioning a teacher account', async () => {
    let existingProfileByEmail = null;
    const handler = createProvisionTeacherHandler({
      allowedOrigin: 'https://virtual-language-lab.netlify.app',
      redirectTo: 'https://virtual-language-lab.netlify.app/',
      isConfigured: () => true,
      logAudit: () => {},
      createCallerClient: () => ({
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-1' } }, error: null }),
        },
      }),
      createAdminClient: () => ({
        from: (table) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'admin-1', role: 'admin', is_active: true },
                    error: null,
                  }),
                }),
                ilike: () => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: existingProfileByEmail, error: null }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              ilike: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          };
        },
        auth: { admin: {} },
      }),
    });

    const emptyEmailRes = await handler(
      new Request('https://example.supabase.co/functions/v1/admin-provision-teacher', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
          Origin: 'https://virtual-language-lab.netlify.app',
        },
        body: JSON.stringify({ email: '', fullName: 'Prof. Test', mode: 'invite' }),
      }),
    );
    expect(emptyEmailRes.status).toBe(400);
    expect((await emptyEmailRes.json()).error).toMatch(/valid teacher email/i);

    existingProfileByEmail = { id: 'teacher-existing', role: 'teacher' };
    const dupEmailRes = await handler(
      new Request('https://example.supabase.co/functions/v1/admin-provision-teacher', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
          Origin: 'https://virtual-language-lab.netlify.app',
        },
        body: JSON.stringify({
          email: '  Prof.Test@College.EDU ',
          fullName: 'Prof. Test',
          mode: 'invite',
        }),
      }),
    );
    expect(dupEmailRes.status).toBe(409);
    expect((await dupEmailRes.json()).error).toMatch(/already exists/i);
  });
});
