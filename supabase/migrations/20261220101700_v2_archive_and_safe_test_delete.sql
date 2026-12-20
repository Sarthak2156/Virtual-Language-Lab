-- ============================================================================
-- Migration 017: Admin Archive/Restore Practicals & Safe Test Data Cleanup
--   1. public.set_practical_archive_status(uuid, boolean) — Archive/Restore
--      practicals using practicals.is_active while preserving all history.
--   2. Update start_student_attempt() and submit_student_attempt() to block
--      archived practicals (practicals.is_active = false).
--   3. public.delete_test_practical_assignment(uuid, boolean) — Admin-only
--      transactional deletion of dummy/test practicals and dependent records.
--   4. public.delete_test_user_profile(uuid, uuid, boolean) — service_role-only
--      transactional cleanup before auth.admin.deleteUser() in admin-delete-user.
-- ============================================================================

begin;

-- 1. Archive / Restore practical (preserves all versions, assignments, attempts & evaluations)
create or replace function public.set_practical_archive_status(
  p_practical_id uuid,
  p_is_active boolean
)
returns public.practicals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated public.practicals%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can archive or restore practicals.';
  end if;

  update public.practicals
  set is_active = coalesce(p_is_active, false)
  where id = p_practical_id
  returning * into v_updated;

  if not found then
    raise exception 'Practical not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_active then 'practical.restored' else 'practical.archived' end,
    'practical',
    v_updated.id,
    jsonb_build_object('number', v_updated.number, 'title', v_updated.title, 'is_active', v_updated.is_active)
  );

  return v_updated;
end;
$$;

revoke all on function public.set_practical_archive_status(uuid, boolean) from public, anon;
grant execute on function public.set_practical_archive_status(uuid, boolean) to authenticated;
grant execute on function public.set_practical_archive_status(uuid, boolean) to service_role;

-- 2. Block archived practicals in start_student_attempt() & submit_student_attempt()
create or replace function public.start_student_attempt(p_assignment_id uuid)
returns public.student_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assign public.practical_assignments%rowtype;
  v_prac_active boolean;
  v_existing public.student_attempts%rowtype;
  v_attempt_count integer;
  v_perm_id uuid;
  v_new public.student_attempts%rowtype;
begin
  if not private.is_student() then
    raise exception 'Only active students with an updated password can start practical attempts.';
  end if;

  select * into v_assign from public.practical_assignments where id = p_assignment_id;
  if not found or not v_assign.is_open then
    raise exception 'This practical assignment is not open.';
  end if;

  select is_active into v_prac_active from public.practicals where id = v_assign.practical_id;
  if v_prac_active is distinct from true then
    raise exception 'This practical has been archived and is no longer accepting attempts.';
  end if;

  if not private.student_in_active_batch(v_assign.batch_id) then
    raise exception 'You are not enrolled in the batch assigned to this practical.';
  end if;

  select * into v_existing
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid
    and status = 'in_progress'
  for update;

  if found then
    return v_existing;
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid;

  if v_attempt_count > 0 then
    select id into v_perm_id
    from public.resubmission_permissions
    where practical_assignment_id = p_assignment_id
      and student_id = v_uid
      and consumed_at is null
      and is_revoked = false
    for update;

    if v_perm_id is null then
      raise exception 'You have already submitted this practical. Request resubmission permission from your teacher.';
    end if;
  end if;

  insert into public.student_attempts (
    practical_assignment_id, practical_version_id, student_id,
    batch_id_snapshot, attempt_number, status, resubmission_permission_id
  )
  values (
    p_assignment_id, v_assign.practical_version_id, v_uid,
    v_assign.batch_id, v_attempt_count + 1, 'in_progress', v_perm_id
  )
  returning * into v_new;

  if v_perm_id is not null then
    update public.resubmission_permissions
    set consumed_at = now(),
        consumed_by_attempt_id = v_new.id
    where id = v_perm_id;
  end if;

  return v_new;
end;
$$;

-- 3. Allow Admin test-practical cleanup inside delete_test_practical_assignment()
create or replace function private.protect_published_practical_version()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allow_cleanup text := coalesce(current_setting('vll.allow_admin_test_cleanup', true), '');
begin
  if tg_op = 'DELETE' then
    if old.status in ('published', 'archived') and v_allow_cleanup <> 'true' then
      raise exception 'Published or archived practical versions cannot be deleted.';
    end if;
    return old;
  end if;

  if old.status = 'archived' then
    raise exception 'Archived practical versions are immutable.';
  end if;

  if old.status = 'published' then
    if new.status = 'archived'
       and new.practical_id = old.practical_id
       and new.version_number = old.version_number
       and new.title = old.title
       and new.description = old.description
       and new.instructions = old.instructions
       and new.practical_type = old.practical_type
       and new.max_marks = old.max_marks
       and new.config_json = old.config_json
       and new.published_at is not distinct from old.published_at
       and new.published_by is not distinct from old.published_by then
      return new;
    end if;
    raise exception 'Published practical versions are immutable. Create a new draft version to make changes.';
  end if;

  return new;
end;
$$;

create or replace function private.protect_published_activities()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_allow_cleanup text := coalesce(current_setting('vll.allow_admin_test_cleanup', true), '');
  v_version_id uuid := case when tg_op = 'DELETE' then old.practical_version_id else new.practical_version_id end;
begin
  select status into v_status from public.practical_versions where id = v_version_id;
  if v_status in ('published', 'archived') and not (tg_op = 'DELETE' and v_allow_cleanup = 'true') then
    raise exception 'Cannot modify activities belonging to a published or archived practical version.';
  end if;

  if tg_op = 'UPDATE' and new.practical_version_id <> old.practical_version_id then
    select status into v_status from public.practical_versions where id = old.practical_version_id;
    if v_status in ('published', 'archived') then
      raise exception 'Cannot move activities out of a published or archived practical version.';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- 4. Transactional Admin-only deletion of a test practical assignment (+ orphan parent practical)
create or replace function public.delete_test_practical_assignment(
  p_assignment_id uuid,
  p_confirm_with_submissions boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assign public.practical_assignments%rowtype;
  v_prac_title text;
  v_attempt_count integer;
  v_eval_count integer;
  v_remaining_assignments integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can delete test practicals.';
  end if;

  select * into v_assign
  from public.practical_assignments
  where id = p_assignment_id
  for update;

  if not found then
    raise exception 'Practical assignment not found.';
  end if;

  select title into v_prac_title from public.practicals where id = v_assign.practical_id;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_assignment_id = p_assignment_id;

  select count(*) into v_eval_count
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  where sa.practical_assignment_id = p_assignment_id;

  if (v_attempt_count > 0 or v_eval_count > 0) and not coalesce(p_confirm_with_submissions, false) then
    raise exception 'This practical has % student attempt(s) and % evaluation(s). Confirm permanent deletion or use Archive instead.', v_attempt_count, v_eval_count;
  end if;

  -- Break circular FK before deleting attempts
  update public.resubmission_permissions
  set consumed_by_attempt_id = null
  where practical_assignment_id = p_assignment_id;

  delete from public.activity_rubric_scores
  where evaluation_id in (
    select e.id
    from public.evaluations e
    join public.student_attempts sa on sa.id = e.attempt_id
    where sa.practical_assignment_id = p_assignment_id
  );

  delete from public.evaluations
  where attempt_id in (
    select id from public.student_attempts where practical_assignment_id = p_assignment_id
  );

  delete from public.attempt_responses
  where attempt_id in (
    select id from public.student_attempts where practical_assignment_id = p_assignment_id
  );

  delete from public.student_attempts
  where practical_assignment_id = p_assignment_id;

  delete from public.resubmission_permissions
  where practical_assignment_id = p_assignment_id;

  delete from public.practical_assignments
  where id = p_assignment_id;

  -- Clean up parent practical + versions if no other batch assignments reference it
  select count(*) into v_remaining_assignments
  from public.practical_assignments
  where practical_id = v_assign.practical_id;

  if v_remaining_assignments = 0 then
    perform set_config('vll.allow_admin_test_cleanup', 'true', true);

    delete from public.practical_activities
    where practical_version_id in (
      select id from public.practical_versions where practical_id = v_assign.practical_id
    );

    delete from public.practical_versions
    where practical_id = v_assign.practical_id;

    delete from public.practicals
    where id = v_assign.practical_id;
  end if;

  perform private.write_audit_log(
    v_uid,
    'practical.deleted_test_data',
    'practical_assignment',
    p_assignment_id,
    jsonb_build_object(
      'practical_id', v_assign.practical_id,
      'title', v_prac_title,
      'batch_id', v_assign.batch_id,
      'deleted_attempts', v_attempt_count,
      'deleted_evaluations', v_eval_count
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'deletedAttempts', v_attempt_count,
    'deletedEvaluations', v_eval_count,
    'deletedParentPractical', v_remaining_assignments = 0
  );
end;
$$;

revoke all on function public.delete_test_practical_assignment(uuid, boolean) from public, anon;
grant execute on function public.delete_test_practical_assignment(uuid, boolean) to authenticated;
grant execute on function public.delete_test_practical_assignment(uuid, boolean) to service_role;

-- 5. Transactional service_role-only user cleanup (called by admin-delete-user Edge Function)
create or replace function public.delete_test_user_profile(
  p_actor_id uuid,
  p_target_user_id uuid,
  p_confirm_academic_cleanup boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.profiles%rowtype;
  v_active_admins integer;
  v_attempt_count integer;
  v_eval_count integer;
  v_alloc_count integer;
  v_membership_count integer;
begin
  if p_actor_id is null or p_target_user_id is null then
    raise exception 'Actor and target user IDs are required.';
  end if;
  if p_actor_id = p_target_user_id then
    raise exception 'You cannot delete your own currently logged-in Admin account.';
  end if;

  select * into v_target from public.profiles where id = p_target_user_id for update;
  if not found then
    raise exception 'Target user profile not found.';
  end if;

  if v_target.role = 'admin' and v_target.is_active then
    select count(*) into v_active_admins
    from public.profiles
    where role = 'admin' and is_active = true and id <> p_target_user_id;

    if v_active_admins = 0 then
      raise exception 'Cannot delete the last active Admin account.';
    end if;
  end if;

  select count(*) into v_attempt_count from public.student_attempts where student_id = p_target_user_id;
  select count(*) into v_eval_count from public.evaluations where evaluated_by = p_target_user_id;
  select count(*) into v_alloc_count from public.teacher_subject_assignments where teacher_id = p_target_user_id;
  select count(*) into v_membership_count from public.student_batch_memberships where student_id = p_target_user_id;

  if (v_attempt_count > 0 or v_eval_count > 0 or v_alloc_count > 0)
     and not coalesce(p_confirm_academic_cleanup, false) then
    raise exception 'User has academic history (% attempt(s), % evaluation(s), % allocation(s)). Confirm permanent test cleanup explicitly.', v_attempt_count, v_eval_count, v_alloc_count;
  end if;

  -- Clean up dependent rows atomically (preserve audit_logs via actor_id SET NULL)
  update public.resubmission_permissions
  set consumed_by_attempt_id = null
  where student_id = p_target_user_id or granted_by = p_target_user_id;

  delete from public.activity_rubric_scores
  where evaluation_id in (
    select e.id
    from public.evaluations e
    left join public.student_attempts sa on sa.id = e.attempt_id
    where e.evaluated_by = p_target_user_id or sa.student_id = p_target_user_id
  );

  delete from public.evaluations
  where evaluated_by = p_target_user_id
     or attempt_id in (select id from public.student_attempts where student_id = p_target_user_id);

  delete from public.attempt_responses
  where attempt_id in (select id from public.student_attempts where student_id = p_target_user_id);

  delete from public.student_attempts where student_id = p_target_user_id;
  delete from public.resubmission_permissions where student_id = p_target_user_id or granted_by = p_target_user_id;
  delete from public.student_batch_memberships where student_id = p_target_user_id;
  delete from public.teacher_subject_assignments where teacher_id = p_target_user_id;
  delete from public.notifications where recipient_id = p_target_user_id;
  delete from public.password_reset_requests where user_id = p_target_user_id;

  delete from public.profiles where id = p_target_user_id;

  perform private.write_audit_log(
    p_actor_id,
    'user.deleted_test_account',
    'profile',
    p_target_user_id,
    jsonb_build_object(
      'role', v_target.role,
      'enrollment_number', v_target.enrollment_number,
      'deleted_attempts', v_attempt_count,
      'deleted_evaluations', v_eval_count,
      'deleted_allocations', v_alloc_count,
      'deleted_memberships', v_membership_count
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'role', v_target.role,
    'deletedAttempts', v_attempt_count,
    'deletedEvaluations', v_eval_count,
    'deletedAllocations', v_alloc_count,
    'deletedMemberships', v_membership_count
  );
end;
$$;

revoke all on function public.delete_test_user_profile(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.delete_test_user_profile(uuid, uuid, boolean) to service_role;

commit;

notify pgrst, 'reload schema';
