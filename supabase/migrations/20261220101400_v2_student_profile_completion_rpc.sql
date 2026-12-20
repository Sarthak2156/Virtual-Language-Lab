-- ============================================================================
-- Migration 014: Student self-service profile completion RPC
--   Allows an active student who has already completed mandatory password change
--   (must_change_password = false) to update their own full_name, optional email,
--   and department without weakening protect_profile_columns() or RLS.
-- ============================================================================

begin;

create or replace function public.update_own_student_profile(
  p_full_name text,
  p_email text default null,
  p_department text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := trim(coalesce(p_full_name, ''));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_dept text := nullif(trim(coalesce(p_department, '')), '');
  v_updated public.profiles%rowtype;
begin
  if not private.is_student() then
    raise exception 'You must complete mandatory password setup before updating your profile.';
  end if;

  if v_name = '' then
    raise exception 'Full name is required.';
  end if;

  if v_email is not null then
    if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or v_email like '%@students.vll.internal' then
      raise exception 'Please enter a valid email address.';
    end if;

    if exists (
      select 1
      from public.profiles p
      where p.id <> v_uid
        and p.email is not null
        and lower(trim(p.email)) = v_email
    ) then
      raise exception 'This email address is already linked to another account.';
    end if;
  end if;

  update public.profiles
  set full_name = v_name,
      email = v_email,
      department = coalesce(v_dept, department)
  where id = v_uid
    and role = 'student'
  returning * into v_updated;

  if not found then
    raise exception 'Student profile not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    'profile.completed_by_student',
    'profile',
    v_uid,
    jsonb_build_object('has_email', v_email is not null)
  );

  return v_updated;
end;
$$;

revoke all on function public.update_own_student_profile(text, text, text) from public, anon;
grant execute on function public.update_own_student_profile(text, text, text) to authenticated;
grant execute on function public.update_own_student_profile(text, text, text) to service_role;

commit;

notify pgrst, 'reload schema';
