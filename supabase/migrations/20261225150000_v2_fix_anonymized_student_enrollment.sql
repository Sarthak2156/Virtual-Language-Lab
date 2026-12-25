
begin;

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
  v_audit_count integer;
  v_profile_anonymized boolean := false;
begin
  if p_actor_id is null or p_target_user_id is null then
    raise exception 'Actor and target user IDs are required.';
  end if;

  if p_actor_id = p_target_user_id then
    raise exception 'You cannot delete your own currently logged-in Admin account.';
  end if;

  select *
  into v_target
  from public.profiles
  where id = p_target_user_id
  for update;

  if not found then
    raise exception 'Target user profile not found.';
  end if;

  if v_target.role = 'admin' and v_target.is_active then
    select count(*)
    into v_active_admins
    from public.profiles
    where role = 'admin'
      and is_active = true
      and id <> p_target_user_id;

    if v_active_admins = 0 then
      raise exception 'Cannot delete the last active Admin account.';
    end if;
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts
  where student_id = p_target_user_id;

  select count(*) into v_eval_count
  from public.evaluations
  where evaluated_by = p_target_user_id;

  select count(*) into v_alloc_count
  from public.teacher_subject_assignments
  where teacher_id = p_target_user_id;

  select count(*) into v_membership_count
  from public.student_batch_memberships
  where student_id = p_target_user_id;

  select count(*) into v_audit_count
  from public.audit_logs
  where actor_id = p_target_user_id;

  if (
    v_attempt_count > 0
    or v_eval_count > 0
    or v_alloc_count > 0
  )
  and not coalesce(p_confirm_academic_cleanup, false) then
    raise exception
      'User has academic history (% attempt(s), % evaluation(s), % allocation(s)). Confirm permanent test cleanup explicitly.',
      v_attempt_count, v_eval_count, v_alloc_count;
  end if;

  -- Clean up dependent test/academic records atomically.
  -- Immutable audit_logs are intentionally never updated or deleted.
  update public.resubmission_permissions
  set consumed_by_attempt_id = null
  where student_id = p_target_user_id
     or granted_by = p_target_user_id;

  delete from public.activity_rubric_scores
  where evaluation_id in (
    select e.id
    from public.evaluations e
    left join public.student_attempts sa
      on sa.id = e.attempt_id
    where e.evaluated_by = p_target_user_id
       or sa.student_id = p_target_user_id
  );

  delete from public.evaluations
  where evaluated_by = p_target_user_id
     or attempt_id in (
       select id
       from public.student_attempts
       where student_id = p_target_user_id
     );

  delete from public.attempt_responses
  where attempt_id in (
    select id
    from public.student_attempts
    where student_id = p_target_user_id
  );

  delete from public.student_attempts
  where student_id = p_target_user_id;

  delete from public.resubmission_permissions
  where student_id = p_target_user_id
     or granted_by = p_target_user_id;

  delete from public.student_batch_memberships
  where student_id = p_target_user_id;

  delete from public.teacher_subject_assignments
  where teacher_id = p_target_user_id;

  delete from public.notifications
  where recipient_id = p_target_user_id;

  delete from public.password_reset_requests
  where user_id = p_target_user_id;

  if v_audit_count > 0 then
    -- Preserve the profile UUID as the historical audit actor.
    -- Remove personal profile data and disable this account.
    update public.profiles
set
  full_name = 'Deleted account ' || left(id::text, 8),
  enrollment_number = case
    when v_target.role = 'student'
      then 'DELETED-' || replace(p_target_user_id::text, '-', '')
    else null
  end,
  email = case
    when v_target.role in ('admin', 'teacher')
      then 'deleted-' || replace(p_target_user_id::text, '-', '') || '@vll.invalid'
    else null
  end,
      department = null,
      designation = null,
      first_name = null,
      middle_name = null,
      surname = null,
      branch = null,
      is_active = false,
      must_change_password = false,
      password_changed_at = null,
      profile_completed = false,
      updated_at = now()
    where id = p_target_user_id;

    v_profile_anonymized := true;
  else
    -- No audit rows reference this profile, so physical deletion is safe.
    delete from public.profiles
    where id = p_target_user_id;
  end if;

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
      'deleted_memberships', v_membership_count,
      'preserved_audit_history', v_audit_count,
      'profile_anonymized', v_profile_anonymized
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'profileAnonymized', v_profile_anonymized,
    'preservedAuditHistory', v_audit_count,
    'role', v_target.role,
    'deletedAttempts', v_attempt_count,
    'deletedEvaluations', v_eval_count,
    'deletedAllocations', v_alloc_count,
    'deletedMemberships', v_membership_count
  );
end;
$$;

revoke all on function
  public.delete_test_user_profile(uuid, uuid, boolean)
from public, anon, authenticated;

grant execute on function
  public.delete_test_user_profile(uuid, uuid, boolean)
to service_role;

commit;

notify pgrst, 'reload schema';
