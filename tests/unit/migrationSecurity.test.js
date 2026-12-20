import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = path.resolve(
  'supabase/migrations/20261219060000_corrected_admin_batches_enrollments_rls.sql',
);
const EDGE_FN_PATH = path.resolve(
  'supabase/functions/admin-provision-teacher/index.ts',
);

const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
const sqlNoComments = sql
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const edgeFn = fs.readFileSync(EDGE_FN_PATH, 'utf8');

describe('Static SQL migration & Edge Function security checks (local, NOT live Postgres RLS)', () => {
  it('wraps DDL in a transaction and reloads PostgREST schema cache without destructive drops', () => {
    expect(sql).toMatch(/^\s*begin;/m);
    expect(sql).toMatch(/^\s*commit;/m);
    expect(sql).toMatch(/notify\s+pgrst,\s*'reload schema';/i);
    expect(sqlNoComments).not.toMatch(/\bdrop\s+table\b/i);
    expect(sqlNoComments).not.toMatch(/\btruncate\b/i);
    expect(sqlNoComments).not.toMatch(/\badd\s+column\b.*\bbatch_id\b/i);
  });

  it('creates explicit BEFORE UPDATE/INSERT triggers for all protection functions', () => {
    expect(sql).toMatch(
      /create trigger protect_profile_role_trigger[\s\S]*?before update on public\.profiles[\s\S]*?execute function private\.protect_profile_role\(\);/i,
    );
    expect(sql).toMatch(
      /create trigger protect_attempt_evaluation_trigger[\s\S]*?before update on public\.practical_attempts[\s\S]*?execute function private\.protect_attempt_evaluation\(\);/i,
    );
    expect(sql).toMatch(
      /create trigger protect_submission_identity_trigger[\s\S]*?before update on public\.practical_submissions[\s\S]*?execute function private\.protect_submission_identity\(\);/i,
    );
    expect(sql).toMatch(
      /create trigger protect_evaluation_identity_trigger[\s\S]*?before update on public\.teacher_evaluations[\s\S]*?execute function private\.protect_evaluation_identity\(\);/i,
    );
    expect(sql).toMatch(
      /create trigger protect_locked_attempt_trigger[\s\S]*?before update on public\.practical_attempts[\s\S]*?execute function private\.protect_locked_attempt\(\);/i,
    );
    expect(sql).toMatch(
      /create trigger prepare_and_consume_attempt_trigger[\s\S]*?before insert on public\.practical_attempts[\s\S]*?execute function private\.prepare_and_consume_attempt\(\);/i,
    );
  });

  it('does not create a duplicate on_auth_user_created trigger', () => {
    expect(sql).not.toMatch(/create trigger on_auth_user_created/i);
    expect(sql).toMatch(/create or replace function private\.handle_new_user\(\)/i);
  });

  it('keeps Admin and Teacher authorization strictly separated and checks is_active', () => {
    const isAdminBlock = sql.match(
      /create or replace function private\.is_admin\(\)[\s\S]*?\$\$;/i,
    )?.[0];
    const isTeacherBlock = sql.match(
      /create or replace function private\.is_teacher\(\)[\s\S]*?\$\$;/i,
    )?.[0];

    expect(isAdminBlock).toBeTruthy();
    expect(isAdminBlock).toMatch(/p\.role = 'admin'/i);
    expect(isAdminBlock).toMatch(/p\.is_active = true/i);
    expect(isAdminBlock).toMatch(/set search_path = ''/i);

    expect(isTeacherBlock).toBeTruthy();
    expect(isTeacherBlock).toMatch(/p\.role = 'teacher'/i);
    expect(isTeacherBlock).not.toMatch(/'admin'/i);
    expect(isTeacherBlock).toMatch(/p\.is_active = true/i);
    expect(isTeacherBlock).toMatch(/set search_path = ''/i);
  });

  it('eliminates ambiguous self-comparing batch_id subqueries in RLS policies', () => {
    expect(sql).not.toMatch(/sb\.batch_id\s*=\s*batch_id\b/i);
    expect(sql).not.toMatch(/tb\.batch_id\s*=\s*batch_id\b/i);
    expect(sql).toMatch(/sb\.batch_id = public\.teacher_batches\.batch_id/i);
    expect(sql).toMatch(/tb\.batch_id = public\.student_batches\.batch_id/i);
    expect(sql).toMatch(/tb\.batch_id = public\.student_enrollments\.batch_id/i);
  });

  it('drops all legacy broad permissive policies before creating scoped replacements', () => {
    const legacyPolicies = [
      'profiles_select_own_or_teacher',
      'profiles_update_own',
      'practicals_select_authenticated',
      'practicals_update_teacher',
      'practical_activities_select_authenticated',
      'attempts_select_own_or_teacher',
      'attempts_insert_student_own',
      'attempts_update_own_or_teacher',
      'submissions_select_own_or_teacher',
      'submissions_insert_student_own',
      'submissions_update_student_own',
      'evaluations_select_published_own_or_teacher',
      'evaluations_insert_teacher',
      'evaluations_update_teacher',
      'evaluations_delete_teacher',
    ];
    for (const name of legacyPolicies) {
      expect(sql).toContain(`drop policy if exists "${name}"`);
    }
  });

  it('restricts practicals INSERT/UPDATE/DELETE strictly to Admin', () => {
    expect(sql).toMatch(
      /create policy "practicals_insert_admin"[\s\S]*?with check \(\(select private\.is_admin\(\)\)\);/i,
    );
    expect(sql).toMatch(
      /create policy "practicals_update_admin"[\s\S]*?using \(\(select private\.is_admin\(\)\)\)[\s\S]*?with check \(\(select private\.is_admin\(\)\)\);/i,
    );
    expect(sql).toMatch(
      /create policy "practicals_delete_admin"[\s\S]*?using \(\(select private\.is_admin\(\)\)\);/i,
    );
    expect(sql).not.toMatch(/create policy "practicals_manage_admin_or_teacher"/i);
  });

  it('enforces single-use resubmission consumption and server-side attempt_number', () => {
    expect(sql).toMatch(/pg_advisory_xact_lock/i);
    expect(sql).toMatch(/new\.attempt_number := v_max_attempt \+ 1;/i);
    expect(sql).toMatch(/set is_enabled = false,\s*consumed_at = now\(\)/i);
    expect(sql).toMatch(/if not found then\s*raise exception 'Resubmission permission is required/i);
  });

  it('assigns role=teacher directly on trusted admin provisioning and blocks student enrollment email conflicts', () => {
    const handleFn = sql.match(
      /create or replace function private\.handle_new_user\(\)[\s\S]*?\$\$;/i,
    )?.[0];
    expect(handleFn).toBeTruthy();
    expect(handleFn).toMatch(/new\.raw_app_meta_data\s*->>\s*'provisioned_by_admin'/i);
    expect(handleFn).toMatch(/from public\.student_enrollments se[\s\S]*?lower\(se\.email\)\s*=\s*v_email/i);
    expect(handleFn).toMatch(/cannot be provisioned as a teacher/i);
    expect(handleFn).toMatch(/'teacher'/i);
    expect(handleFn).toMatch(/return new;\s*end if;/i);
  });

  it('requires pending enrollment and active batch on public signup and locks against duplicates/inactive rows', () => {
    const handleFn = sql.match(
      /create or replace function private\.handle_new_user\(\)[\s\S]*?\$\$;/i,
    )?.[0];
    expect(handleFn).toMatch(/for update;/i);
    expect(handleFn).toMatch(/v_enrollment\.linked_profile_id is not null/i);
    expect(handleFn).toMatch(/v_enrollment\.status\s*=\s*'inactive'/i);
    expect(handleFn).toMatch(/v_enrollment\.status\s*<>\s*'pending'/i);
    expect(handleFn).toMatch(/b\.is_active = true/i);
    expect(handleFn).toMatch(/'student'/i);
  });

  it('blocks student role escalation and protected profile field changes', () => {
    const fn = sql.match(
      /create or replace function private\.protect_profile_role\(\)[\s\S]*?\$\$;/i,
    )?.[0];
    expect(fn).toBeTruthy();
    for (const col of [
      'id',
      'role',
      'is_active',
      'email',
      'roll_number',
      'department',
      'semester',
      'designation',
    ]) {
      expect(fn).toContain(`new.${col} is distinct from old.${col}`);
    }
  });

  it('enforces valid attempt status transitions, marks bounds, and immutable keys', () => {
    const fn = sql.match(
      /create or replace function private\.protect_attempt_evaluation\(\)[\s\S]*?\$\$;/i,
    )?.[0];
    expect(fn).toBeTruthy();
    expect(fn).toMatch(/new\.status not in \('in_progress', 'submitted', 'evaluated'\)/i);
    expect(fn).toMatch(/new\.teacher_marks < 0 or new\.teacher_marks > new\.max_marks/i);
    expect(fn).toMatch(/new\.attempt_number is distinct from old\.attempt_number/i);
    expect(fn).toMatch(/old\.status <> 'in_progress' or new\.status not in \('in_progress', 'submitted'\)/i);
    expect(fn).toMatch(/old\.status = 'in_progress' and new\.status <> 'in_progress'/i);
    expect(sql).toMatch(
      /create policy "attempts_update_scoped"[\s\S]*?and status in \('in_progress', 'submitted'\)/i,
    );
  });

  it('hardens admin-provision-teacher Edge Function CORS, validation, conflict check, and failure cleanup', () => {
    expect(edgeFn).not.toMatch(/inviteUserByEmail/);
    expect(edgeFn).not.toMatch(/'Access-Control-Allow-Origin':\s*'\*'/);
    expect(edgeFn).toMatch(/ALLOWED_ORIGIN/);
    expect(edgeFn).toMatch(/req\.method !== 'POST'/);
    expect(edgeFn).toMatch(/EMAIL_REGEX/);
    expect(edgeFn).toMatch(/from\('student_enrollments'\)/);
    expect(edgeFn).toMatch(/409/);
    expect(edgeFn).toMatch(/app_metadata:\s*\{\s*provisioned_by_admin:\s*'true'\s*\}/);
    expect(edgeFn).toMatch(/auth\.admin\.deleteUser\(newlyCreatedUserId\)/);
    expect(edgeFn).toMatch(/resetPasswordForEmail/);
    expect(edgeFn).toMatch(/callerProfile\.role !== 'admin'/);
  });

  it('enforces active batch and active teacher checks in ownership helpers and batch policies', () => {
    const ownsBlock = sql.match(
      /create or replace function private\.teacher_owns_student[\s\S]*?\$\$;/i,
    )?.[0];
    const assignedBlock = sql.match(
      /create or replace function private\.student_assigned_teacher[\s\S]*?\$\$;/i,
    )?.[0];

    expect(ownsBlock).toMatch(/join public\.batches b on b\.id = sb\.batch_id/i);
    expect(ownsBlock).toMatch(/b\.is_active = true/i);
    expect(assignedBlock).toMatch(/join public\.batches b on b\.id = sb\.batch_id/i);
    expect(assignedBlock).toMatch(/b\.is_active = true/i);

    expect(sql).toMatch(
      /create policy "batches_select_scoped"[\s\S]*?public\.batches\.is_active = true[\s\S]*?\(select private\.is_teacher\(\)\)/i,
    );
    expect(sql).toMatch(
      /create policy "enrollments_select_admin_or_batch_teacher"[\s\S]*?\(select private\.is_teacher\(\)\)[\s\S]*?b\.is_active = true/i,
    );
  });

  it('hardens 20261219070000 against unassigned record checks, silent batch overwrites, and email races', () => {
    const m7 = fs.readFileSync(
      path.resolve('supabase/migrations/20261219070000_email_uniqueness_and_role_conflict_guards.sql'),
      'utf8',
    );
    expect(m7).toMatch(/v_enrollment_found boolean := false;/i);
    expect(m7).not.toMatch(/if\s+v_enrollment\s+is\s+null/i);
    expect(m7).not.toMatch(/if\s+v_enrollment\.id\s+is\s+null/i);
    expect(m7).not.toMatch(/on conflict \(student_id\) do update/i);
    expect(m7).toMatch(/Student already has an existing batch allocation/i);
    expect(m7).toMatch(/profiles_email_ci_uidx[\s\S]*?where email is not null/i);
    expect(m7).toMatch(/student_enrollments_email_norm_uidx/i);
    expect(m7).toMatch(/least\(v_old_email,\s*v_email\)/i);
    expect(m7).toMatch(/greatest\(v_old_email,\s*v_email\)/i);
  });

  it('enforces strict final audit rules in 20261219060000 (active practical, linkage, resubmission identity, admin-only eval delete)', () => {
    expect(sql).toMatch(/v_enrollment_found boolean := false;/i);
    expect(sql).not.toMatch(/on conflict \(student_id\) do update/i);
    expect(sql).toMatch(/from public\.practicals p[\s\S]*?where p\.id = target_practical_id[\s\S]*?and p\.is_active = true/i);
    expect(sql).toMatch(/Teachers cannot revert a submitted attempt back to in_progress/i);
    expect(sql).toMatch(/Teachers cannot revert an evaluated attempt status/i);
    expect(sql).toMatch(/create trigger validate_submission_linkage_trigger/i);
    expect(sql).toMatch(/create trigger protect_resubmission_identity_trigger/i);
    expect(sql).toMatch(/create policy "evaluations_delete_admin"[\s\S]*?using \(\(select private\.is_admin\(\)\)\);/i);
    expect(sql).not.toMatch(/create policy "evaluations_delete_scoped_teacher"/i);
  });
});
