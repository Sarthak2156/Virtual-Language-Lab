import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationsDir = path.resolve('supabase/migrations');
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
const allSql = files.map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8')).join('\n\n');

describe('V2 SQL Migrations Static Security Audit', () => {
  it('contains 43 clean ordered V2 migrations', () => {
    expect(files.length).toBe(43);
  });

  it('enables RLS on every public application table and revokes anon access', () => {
    const expectedTables = [
      'profiles',
      'academic_years',
      'batches',
      'subjects',
      'student_batch_memberships',
      'teacher_subject_assignments',
      'practicals',
      'practical_versions',
      'practical_activities',
      'practical_assignments',
      'student_attempts',
      'attempt_responses',
      'evaluations',
      'activity_rubric_scores',
      'resubmission_permissions',
      'password_reset_requests',
      'notifications',
      'audit_logs',
    ];
    for (const tbl of expectedTables) {
      expect(allSql).toMatch(new RegExp(`alter table public\\.${tbl} enable row level security;`, 'i'));
    }
    expect(allSql).toMatch(/revoke all on all tables in schema public from anon;/i);
  });

  it('protects answer keys from student access and enforces immutability', () => {
    const viewBlock = allSql.match(/create or replace view public\.student_practical_activities[\s\S]*?;/i)?.[0] ?? '';
    expect(viewBlock).toBeTruthy();
    expect(viewBlock).not.toMatch(/answer_key_json/i);
    expect(allSql).not.toMatch(/create policy .*student.* on public\.practical_activities/i);
    expect(allSql).toMatch(/create trigger pv_protect_published/i);
    expect(allSql).toMatch(/create trigger pa_protect_published/i);
  });

  it('enforces single active batch per student, single active teacher per (batch, subject), and single draft attempt', () => {
    expect(allSql).toMatch(/sbm_one_active_per_student_uidx[\s\S]*?where is_active = true/i);
    expect(allSql).toMatch(/tsa_one_active_per_batch_subject_uidx[\s\S]*?\(batch_id, subject_id\)[\s\S]*?where is_active = true/i);
    expect(allSql).toMatch(/sa_one_in_progress_per_student_assignment_uidx[\s\S]*?where status = 'in_progress'/i);
  });

  it('enforces tamper-resistant audit logs and mandatory password-change RLS gating', () => {
    expect(allSql).toMatch(/create trigger audit_logs_immutable/i);
    expect(allSql).not.toMatch(/create policy .*insert.* on public\.audit_logs/i);
    expect(allSql).toMatch(/private\.is_active_and_password_current\(\)/i);
    expect(allSql).not.toMatch(/password_plain|plaintext_password|temp_password\s+text/i);
  });

  it('enforces audit hardening: service_role-only rate-limit RPCs, rubric validation, and soft-deactivation policies', () => {
    expect(allSql).toMatch(/revoke all on function public\.check_and_bump_rate_limit\(text, integer, integer\) from public, anon, authenticated;/i);
    expect(allSql).toMatch(/grant execute on function public\.check_and_bump_rate_limit\(text, integer, integer\) to service_role;/i);
    expect(allSql).toMatch(/Published evaluations cannot be reverted to draft/i);
    expect(allSql).toMatch(/Rubric activity does not belong to this attempt/i);
    expect(allSql).toMatch(/drop policy if exists batches_manage_admin on public\.batches;/i);
    expect(allSql).toMatch(/create or replace function public\.create_academic_year_safe/i);
    expect(allSql).toMatch(/grant all on all tables in schema public to service_role;/i);
    expect(allSql).toMatch(/grant select, insert, update on table public\.batches to authenticated;/i);
    expect(allSql).toMatch(/grant select, insert, update on table public\.academic_years to authenticated;/i);
    expect(allSql).toMatch(/grant select, insert, update, delete on table public\.notifications to authenticated;/i);
    expect(allSql).toMatch(/grant select on table public\.audit_logs to authenticated;/i);
    expect(allSql).toMatch(/create trigger notifications_protect_columns/i);
    expect(allSql).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(allSql).not.toMatch(/with check\s*\(\s*true\s*\)/i);
    expect(allSql).toMatch(/create or replace function public\.update_own_student_profile/i);
    expect(allSql).toMatch(/perform set_config\('vll\.approved_student_profile_update', 'true', true\);/i);
    expect(allSql).toMatch(/if not \(v_via_student_rpc = 'true' and old\.role = 'student'\) then/i);
    expect(allSql).toMatch(/create or replace function public\.set_practical_assignment_availability/i);
    expect(allSql).toMatch(/This practical is currently disabled by the administrator/i);
    expect(allSql).toMatch(/create or replace function public\.set_practical_archive_status/i);
    expect(allSql).toMatch(/create or replace function public\.delete_test_practical_assignment/i);
    expect(allSql).toMatch(/revoke all on function public\.delete_test_user_profile\(uuid, uuid, boolean\) from public, anon, authenticated;/i);
    expect(allSql).toMatch(/grant execute on function public\.delete_test_user_profile\(uuid, uuid, boolean\) to service_role;/i);
    expect(allSql).toMatch(/create or replace function public\.set_batch_archive_status/i);
    expect(allSql).toMatch(/create or replace function public\.get_batch_delete_preview/i);
    expect(allSql).toMatch(/create or replace function public\.delete_test_batch/i);
    expect(allSql).toMatch(/Cannot assign or open a practical for an archived batch/i);
    expect(allSql).toMatch(/create or replace function public\.set_academic_year_archive_status/i);
    expect(allSql).toMatch(/create or replace function public\.get_academic_year_delete_preview/i);
    expect(allSql).toMatch(/create or replace function public\.delete_test_academic_year/i);
    expect(allSql).toMatch(/create or replace function public\.set_subject_archive_status/i);
    expect(allSql).toMatch(/create or replace function public\.get_subject_delete_preview/i);
    expect(allSql).toMatch(/create or replace function public\.delete_test_subject/i);
    expect(allSql).toMatch(/create or replace function public\.set_teacher_allocation_archive_status/i);
    expect(allSql).toMatch(/create or replace function public\.get_teacher_allocation_delete_preview/i);
    expect(allSql).toMatch(/create or replace function public\.delete_test_teacher_allocation/i);
    expect(allSql).toMatch(/Cannot create or move a batch under an archived academic year/i);
    expect(allSql).toMatch(/Cannot restore because an active teacher allocation already exists for this batch and subject/i);
    expect(allSql).toMatch(/create or replace function public\.get_practical_scenario/i);
    expect(allSql).toMatch(/create or replace function private\.get_demo_email_scenario/i);
    expect(allSql).toMatch(/This practical allows only one final submission per student/i);
    expect(allSql).toMatch(/This practical allows only one final submission\. Resubmission cannot be granted/i);
    expect(allSql).toMatch(/Professional Email Writing/i);
    expect(allSql).toMatch(/create or replace function private\.validate_attempt_response\(\)[\s\S]*?security definer/i);
    expect(allSql).toMatch(/create policy rubric_select_student_published on public\.activity_rubric_scores/i);
    expect(allSql).toMatch(/Final total \(%\) must equal auto-graded marks \(%\) plus manual marks \(%\)/i);
    expect(allSql).toMatch(/selected_option_id/i);
    expect(allSql).toMatch(/Rubric must be a JSON array/i);
    expect(allSql).toMatch(/Duplicate activity ID \(%\) in rubric/i);
    expect(allSql).toMatch(/Rubric marks can only be provided for manual activities/i);
    expect(allSql).toMatch(/Incomplete rubric: expected scores for all % manual activity\/activities/i);
    expect(allSql).toMatch(/revoke all on function public\.save_evaluation\(uuid, numeric, text, boolean, jsonb\) from public, anon/i);
    expect(allSql).toMatch(/jsonb_typeof\(v_resp\.response_json -> 'selectedOptionIds'\) = 'array'/i);
    expect(allSql).toMatch(/Invalid activity_id format in rubric/i);
    expect(allSql).toMatch(/Invalid numeric marks_awarded value \(%\) in rubric/i);
    expect(allSql).toMatch(/Only submitted or evaluated attempts can be evaluated/i);
    expect(allSql).toMatch(/delete from public\.activity_rubric_scores where evaluation_id = v_eval\.id;/i);
    expect(allSql).toMatch(/set status = 'archived'[\s\S]*?where practical_id = v_practical_id/i);
    expect(allSql).toMatch(/Correct recipient, salutation, and subject/i);
    expect(allSql).toMatch(/"noPrefill":true/i);
    expect(allSql).toMatch(/create or replace function public\.update_own_profile/i);
    expect(allSql).toMatch(/revoke all on function public\.update_own_profile\(text, text, text, text, text, text, text\) from public, anon;/i);
    expect(allSql).toMatch(/add column if not exists profile_completed boolean not null default false/i);
    expect(allSql).toMatch(/email = case when v_existing\.role = 'student' then v_email else email end/i);
    expect(allSql).toMatch(/Staff login email cannot be modified from Profile/i);
    expect(allSql).toMatch(/create or replace function private\.grade_attempt_auto_responses/i);
    expect(allSql).toMatch(/perform set_config\('vll\.approved_auto_grade', 'true', true\);/i);
    expect(allSql).toMatch(/revoke all on function private\.grade_attempt_auto_responses\(uuid\) from public, anon, authenticated;/i);
    expect(allSql).toMatch(/perform private\.grade_attempt_auto_responses\(p_attempt_id\);/i);
    expect(allSql).toMatch(/revoke insert, update on table public\.attempt_responses from authenticated;/i);
    expect(allSql).toMatch(/grant insert \(attempt_id, activity_id, response_json\) on table public\.attempt_responses to authenticated;/i);
    expect(allSql).toMatch(/grant update \(response_json\) on table public\.attempt_responses to authenticated;/i);
    expect(allSql).toMatch(/add column if not exists is_required boolean not null default true/i);
    expect(allSql).toMatch(/add constraint pa_activity_type_check check/i);
    expect(allSql).toMatch(/Question #% is required\. Please provide an answer before submitting/i);
    expect(allSql).toMatch(/drop function if exists public\.get_practical_scenario\(uuid, uuid\);/i);
    expect(allSql).toMatch(/drop function if exists private\.get_demo_email_scenario\(uuid, uuid\);/i);
    expect(allSql).not.toMatch(/disable trigger/i);
    expect(allSql).toMatch(/create or replace function public\.reorder_draft_activities/i);
    expect(allSql).toMatch(/Only draft practical versions can be reordered/i);
    expect(allSql).toMatch(/Duplicate or null question IDs are not allowed/i);
    expect(allSql).toMatch(/One or more question IDs do not belong to this practical version/i);
    expect(allSql).toMatch(/Incomplete question list: all % question\(s\) in this draft version must be included/i);
    expect(allSql).toMatch(/revoke all on function public\.reorder_draft_activities\(uuid, uuid\[\]\) from public, anon;/i);
    expect(allSql).toMatch(/options must each have a valid ID and non-empty text/i);
    expect(allSql).toMatch(/contains duplicate option IDs/i);
    expect(allSql).toMatch(/Sort order overflow: cannot compute temporary offset/i);
    expect(allSql).toMatch(/set sort_order = v_offset \+ u\.ord::integer/i);
    expect(allSql).toMatch(/revoke insert, update, delete on table public\.attempt_responses from public, anon, authenticated;/i);
    expect(allSql).toMatch(/create or replace function public\.save_student_response/i);
    expect(allSql).toMatch(/You can only save responses for your own attempt/i);
    expect(allSql).toMatch(/revoke all on function public\.save_student_response\(uuid, uuid, jsonb\) from public, anon;/i);
    expect(allSql).toMatch(/grant execute on function public\.save_student_response\(uuid, uuid, jsonb\) to authenticated, service_role;/i);
    expect(allSql).toMatch(/create or replace function public\.create_practical_with_draft/i);
    expect(allSql).toMatch(/create or replace function public\.delete_unassigned_draft_practical/i);
    expect(allSql).toMatch(/create or replace function public\.delete_draft_practical_version/i);
    expect(allSql).toMatch(/create or replace function public\.assign_practical_to_batch/i);
    expect(allSql).toMatch(/practical_version_id, sort_order, activity_type, grading_mode, is_required,/i);
    expect(allSql).toMatch(/Cannot replace the assigned practical version because student submission history exists/i);
    expect(allSql).toMatch(/revoke all on function public\.delete_unassigned_draft_practical\(uuid\) from public, anon;/i);
    expect(allSql).toMatch(/revoke all on function public\.assign_practical_to_batch\(uuid, uuid, uuid, uuid, timestamptz\) from public, anon;/i);
    expect(allSql).toMatch(/Question #% prompt cannot be empty\./i);
    expect(allSql).toMatch(/revoke all on function public\.publish_practical_version\(uuid\) from public, anon;/i);
    expect(allSql).toMatch(/create table if not exists public\.media_assets/i);
    expect(allSql).toMatch(/alter table public\.media_assets enable row level security;/i);
    expect(allSql).toMatch(/revoke all on table public\.media_assets from public, anon, authenticated;/i);
    expect(allSql).toMatch(/must be backed up to Google Drive before publishing/i);
    expect(allSql).toMatch(/create or replace function public\.admin_get_media_backup_summary/i);
    expect(allSql).toMatch(/cannot reference student response media/i);
    expect(allSql).toMatch(/practical_version_id uuid references public\.practical_versions\(id\) on delete set null/i);
    expect(allSql).toMatch(/check \(backup_status in \('pending', 'backing_up', 'backed_up', 'failed'\)\)/i);
    expect(allSql).toMatch(/delete from public\.practical_version_media[\s\S]*?delete from public\.media_assets ma/i);

    const mediaGrantMatch = allSql.match(/grant select \(([^)]+)\) on table public\.media_assets to authenticated;/i);
    expect(mediaGrantMatch).toBeTruthy();
    const grantedCols = mediaGrantMatch[1];
    expect(grantedCols).not.toMatch(/\bstorage_path\b/i);
    expect(grantedCols).not.toMatch(/\bdrive_file_id\b/i);
    expect(grantedCols).not.toMatch(/\bdrive_folder_id\b/i);
    expect(grantedCols).not.toMatch(/\bsha256\b/i);

    const mig032 = fs.readFileSync(
      path.join(migrationsDir, '20261226010000_v2_harden_submit_attempt_media_validation.sql'),
      'utf8',
    );
    expect(mig032).toMatch(/set search_path = ''/i);
    expect(mig032).toMatch(/security definer/i);
    expect(mig032).toMatch(/v_media_asset\.scope <> 'student_response'/i);
    expect(mig032).toMatch(/v_media_asset\.upload_status <> 'verified'/i);
    expect(mig032).toMatch(/v_media_asset\.owner_id <> v_uid/i);
    expect(mig032).toMatch(/v_media_asset\.attempt_id is distinct from p_attempt_id/i);
    expect(mig032).toMatch(/v_media_asset\.activity_id is distinct from v_act\.id/i);
    expect(mig032).toMatch(/v_media_asset\.media_kind <> v_expected_kind/i);
    expect(mig032).toMatch(/revoke all on function public\.submit_student_attempt\(uuid\) from public, anon;/i);
    expect(mig032).toMatch(/grant execute on function public\.submit_student_attempt\(uuid\) to authenticated, service_role;/i);

    const mig033 = fs.readFileSync(
      path.join(migrationsDir, '20261226020000_v2_media_resilience_metadata.sql'),
      'utf8',
    );
    expect(mig033).toMatch(/storage_state text not null default 'cached'/i);
    expect(mig033).toMatch(/check \(storage_state in \('staging', 'cached', 'hydrating', 'evicted'\)\)/i);
    expect(mig033).toMatch(/storage_evicted_at timestamptz/i);
    expect(mig033).toMatch(/last_accessed_at timestamptz/i);
    expect(mig033).toMatch(/backup_next_retry_at timestamptz/i);
    expect(mig033).toMatch(/media_assets_backup_retry_idx/i);
    expect(mig033).not.toMatch(/grant select.*on table public\.media_assets/i);

    const mig034 = fs.readFileSync(
      path.join(migrationsDir, '20261226030000_v2_academic_reporting_rpcs.sql'),
      'utf8',
    );
    expect(mig034).toMatch(/create or replace function public\.admin_get_academic_report/i);
    expect(mig034).toMatch(/create or replace function public\.teacher_get_academic_report/i);
    expect(mig034).toMatch(/create or replace function public\.student_get_academic_report/i);
    expect(mig034).toMatch(/if not private\.is_admin\(\) then/i);
    expect(mig034).toMatch(/if not private\.is_teacher\(\) then/i);
    expect(mig034).toMatch(/private\.teacher_owns_batch_subject/i);
    expect(mig034).toMatch(/Forbidden: you are not allocated to this subject\./i);
    expect(mig034).toMatch(/if not private\.is_student\(\) then/i);
    expect(mig034).toMatch(/ev\.is_published = true/i);
    expect(mig034).toMatch(/batch_id_snapshot/i);
    expect(mig034).toMatch(/revoke all on function public\.admin_get_academic_report\(text, jsonb, text, text, integer, integer\) from public, anon;/i);
    expect(mig034).toMatch(/revoke all on function public\.teacher_get_academic_report\(text, jsonb, text, text, integer, integer\) from public, anon;/i);
    expect(mig034).toMatch(/revoke all on function public\.student_get_academic_report\(jsonb, text, text, integer, integer\) from public, anon;/i);

    const mig035 = fs.readFileSync(
      path.join(migrationsDir, '20261226040000_v2_drive_primary_media_storage.sql'),
      'utf8',
    );
    expect(mig035).toMatch(/alter table public\.media_assets[\s\S]*?alter column storage_path drop not null/i);
    expect(mig035).toMatch(/add constraint media_assets_storage_state_check/i);
    expect(mig035).toMatch(/check \(storage_state in \('staging', 'cached', 'hydrating', 'evicted', 'drive_primary'\)\)/i);
    expect(mig035).toMatch(/media_assets_storage_state_idx/i);
    expect(mig035).toMatch(/media_assets_drive_file_idx/i);
    expect(mig035).not.toMatch(/grant select.*on table public\.media_assets/i);
    expect(mig035).not.toMatch(/delete from storage\.buckets|drop policy/i);

    const mig036 = fs.readFileSync(
      path.join(migrationsDir, '20261226050000_v2_media_migration_reporting.sql'),
      'utf8',
    );
    expect(mig036).toMatch(/create or replace function public\.admin_get_media_backup_summary/i);
    expect(mig036).toMatch(/if not private\.is_admin\(\) then/i);
    expect(mig036).toMatch(/drivePrimaryCount/i);
    expect(mig036).toMatch(/legacyStorageCount/i);
    expect(mig036).toMatch(/missingDriveCount/i);
    expect(mig036).toMatch(/cleanupCandidateCount/i);
    expect(mig036).toMatch(/revoke all on function public\.admin_get_media_backup_summary\(\) from public, anon;/i);
  });
});
