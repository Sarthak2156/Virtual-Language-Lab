begin;

create or replace function public.admin_update_practical_assignment_due_date(
  p_assignment_id uuid,
  p_due_at timestamptz
)
returns public.practical_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assignment public.practical_assignments%rowtype;
  v_old_due_at timestamptz;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can edit practical assignments.';
  end if;

  select * into v_assignment
  from public.practical_assignments
  where id = p_assignment_id
  for update;

  if not found then
    raise exception 'Practical assignment not found.';
  end if;

  v_old_due_at := v_assignment.due_at;

  update public.practical_assignments
  set due_at = p_due_at
  where id = p_assignment_id
  returning * into v_assignment;

  perform private.write_audit_log(
    v_uid,
    'practical_assignment.due_date_updated',
    'practical_assignment',
    v_assignment.id,
    jsonb_build_object(
      'practical_id', v_assignment.practical_id,
      'batch_id', v_assignment.batch_id,
      'old_due_at', v_old_due_at,
      'new_due_at', v_assignment.due_at
    )
  );

  return v_assignment;
end;
$$;

revoke all on function public.admin_update_practical_assignment_due_date(uuid, timestamptz) from public, anon;
grant execute on function public.admin_update_practical_assignment_due_date(uuid, timestamptz) to authenticated;
grant execute on function public.admin_update_practical_assignment_due_date(uuid, timestamptz) to service_role;

commit;

notify pgrst, 'reload schema';
