-- ============================================================================
-- Migration 030: Secure Student Response Saving via SECURITY DEFINER RPC
--   Fixes: "permission denied for table attempt_responses" when authenticated
--   students save or submit responses while keeping attempt_responses locked
--   to SELECT-only for authenticated clients.
-- ============================================================================

begin;

-- Ensure authenticated has SELECT only on attempt_responses (no direct INSERT/UPDATE/DELETE)
revoke insert, update, delete on table public.attempt_responses from public, anon, authenticated;
grant select on table public.attempt_responses to authenticated;

create or replace function public.save_student_response(
  p_attempt_id uuid,
  p_activity_id uuid,
  p_response_json jsonb default '{}'::jsonb
)
returns public.attempt_responses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_att public.student_attempts%rowtype;
  v_assign public.practical_assignments%rowtype;
  v_prac_active boolean;
  v_act_ver uuid;
  v_saved public.attempt_responses%rowtype;
begin
  if not private.is_student() then
    raise exception 'Only active students with an updated password can save responses.';
  end if;

  if p_attempt_id is null or p_activity_id is null then
    raise exception 'Attempt ID and activity ID are required.';
  end if;

  if p_response_json is not null and jsonb_typeof(p_response_json) <> 'object' then
    raise exception 'Response payload must be a JSON object.';
  end if;

  select * into v_att
  from public.student_attempts
  where id = p_attempt_id
  for update;

  if not found then
    raise exception 'Attempt not found.';
  end if;

  if v_att.student_id <> v_uid then
    raise exception 'You can only save responses for your own attempt.';
  end if;

  if v_att.status <> 'in_progress' then
    raise exception 'Cannot modify responses after the attempt has been submitted.';
  end if;

  select * into v_assign
  from public.practical_assignments
  where id = v_att.practical_assignment_id;

  if not found or not v_assign.is_open then
    raise exception 'This practical is currently disabled by the administrator.';
  end if;

  select is_active into v_prac_active
  from public.practicals
  where id = v_assign.practical_id;

  if v_prac_active is distinct from true then
    raise exception 'This practical has been archived.';
  end if;

  select practical_version_id into v_act_ver
  from public.practical_activities
  where id = p_activity_id;

  if v_act_ver is null or v_act_ver <> v_att.practical_version_id then
    raise exception 'Activity does not belong to this attempt''s practical version.';
  end if;

  insert into public.attempt_responses (
    attempt_id, activity_id, response_json, is_correct, auto_marks
  )
  values (
    p_attempt_id, p_activity_id, coalesce(p_response_json, '{}'::jsonb), null, null
  )
  on conflict (attempt_id, activity_id) do update
    set response_json = excluded.response_json,
        is_correct = null,
        auto_marks = null
  returning * into v_saved;

  return v_saved;
end;
$$;

revoke all on function public.save_student_response(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_student_response(uuid, uuid, jsonb) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
