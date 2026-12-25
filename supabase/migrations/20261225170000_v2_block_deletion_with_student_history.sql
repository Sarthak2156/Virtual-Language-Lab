begin;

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

  select title into v_prac_title
  from public.practicals
  where id = v_assign.practical_id;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_assignment_id = p_assignment_id;

  select count(*) into v_eval_count
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  where sa.practical_assignment_id = p_assignment_id;

  if v_attempt_count > 0 or v_eval_count > 0 then
    raise exception 'Permanent deletion blocked: this assignment has % student attempt(s) and % evaluation(s). Close or archive it to preserve academic records.',
      v_attempt_count, v_eval_count;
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
    select id
    from public.student_attempts
    where practical_assignment_id = p_assignment_id
  );

  delete from public.attempt_responses
  where attempt_id in (
    select id
    from public.student_attempts
    where practical_assignment_id = p_assignment_id
  );

  delete from public.student_attempts
  where practical_assignment_id = p_assignment_id;

  delete from public.resubmission_permissions
  where practical_assignment_id = p_assignment_id;

  delete from public.practical_assignments
  where id = p_assignment_id;

  select count(*) into v_remaining_assignments
  from public.practical_assignments
  where practical_id = v_assign.practical_id;

  if v_remaining_assignments = 0 then
    perform set_config('vll.allow_admin_test_cleanup', 'true', true);

    delete from public.practical_activities
    where practical_version_id in (
      select id
      from public.practical_versions
      where practical_id = v_assign.practical_id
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

commit;
