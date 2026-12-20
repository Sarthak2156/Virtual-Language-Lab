-- ============================================================================
-- Migration 015: Allow update_own_student_profile() RPC through
--                private.protect_profile_columns() using a transaction-local flag
--   Fixes: "Protected profile fields can only be modified by an authorized
--           administrator or server workflow." when a student saves their
--           full_name, optional email, and department via the RPC.
--   Security: Direct REST updates remain blocked (and RLS profiles_update_admin
--             blocks non-admin direct updates). Protected columns (role,
--             enrollment_number, is_active, must_change_password, etc.) remain
--             unconditionally immutable for non-admins.
-- ============================================================================

begin;

create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := false;
  v_via_student_rpc text := coalesce(current_setting('vll.approved_student_profile_update', true), '');
begin
  -- service_role / SQL migrations run with auth.uid() = NULL
  if v_uid is null then
    return new;
  end if;

  select exists (
    select 1 from public.profiles p
    where p.id = v_uid
      and p.role = 'admin'
      and p.is_active = true
      and p.must_change_password = false
  ) into v_is_admin;

  if not v_is_admin then
    -- Protected identity & security fields are NEVER editable by non-admins
    if new.id is distinct from old.id
       or new.role is distinct from old.role
       or new.enrollment_number is distinct from old.enrollment_number
       or new.is_active is distinct from old.is_active
       or new.must_change_password is distinct from old.must_change_password
       or new.password_changed_at is distinct from old.password_changed_at
       or new.created_by is distinct from old.created_by
       or new.designation is distinct from old.designation then
      raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
    end if;

    -- email and department can only be updated via the validated student RPC
    if not (v_via_student_rpc = 'true' and old.role = 'student') then
      if new.email is distinct from old.email
         or new.department is distinct from old.department then
        raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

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

  -- Authorize only this transaction-local RPC update for email & department
  perform set_config('vll.approved_student_profile_update', 'true', true);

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
