-- ============================================================================
-- Migration 012: Transactional academic year creation & current-year switching
--   Prevents 23505 unique constraint errors on academic_years_single_current_uidx
--   when creating or switching the current academic year.
-- ============================================================================

begin;

create or replace function public.create_academic_year_safe(
  p_label text,
  p_starts_on date default null,
  p_ends_on date default null,
  p_is_current boolean default false
)
returns public.academic_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_clean_label text := trim(coalesce(p_label, ''));
  v_row public.academic_years%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can create academic years.';
  end if;
  if v_clean_label = '' then
    raise exception 'Academic year label is required.';
  end if;

  if coalesce(p_is_current, false) then
    update public.academic_years
    set is_current = false
    where is_current = true;
  end if;

  insert into public.academic_years (label, starts_on, ends_on, is_current, is_active, created_by)
  values (v_clean_label, p_starts_on, p_ends_on, coalesce(p_is_current, false), true, v_uid)
  returning * into v_row;

  perform private.write_audit_log(
    v_uid, 'academic_year.created', 'academic_year', v_row.id,
    jsonb_build_object('label', v_row.label, 'is_current', v_row.is_current)
  );

  return v_row;
end;
$$;

create or replace function public.set_current_academic_year(p_year_id uuid)
returns public.academic_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.academic_years%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can change the current academic year.';
  end if;

  update public.academic_years set is_current = false where is_current = true and id <> p_year_id;

  update public.academic_years
  set is_current = true
  where id = p_year_id
  returning * into v_row;

  if not found then
    raise exception 'Academic year not found.';
  end if;

  perform private.write_audit_log(
    v_uid, 'academic_year.set_current', 'academic_year', v_row.id,
    jsonb_build_object('label', v_row.label)
  );

  return v_row;
end;
$$;

revoke all on function public.create_academic_year_safe(text, date, date, boolean) from public, anon;
grant execute on function public.create_academic_year_safe(text, date, date, boolean) to authenticated;

revoke all on function public.set_current_academic_year(uuid) from public, anon;
grant execute on function public.set_current_academic_year(uuid) to authenticated;

grant execute on function public.create_academic_year_safe(text, date, date, boolean) to service_role;
grant execute on function public.set_current_academic_year(uuid) to service_role;

commit;

notify pgrst, 'reload schema';
