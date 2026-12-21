-- ============================================================================
-- Migration 024: Structured Name Fields, Department & Branch, and Mandatory
--                First-Time Profile Completion Gate
--   1. Adds first_name, middle_name, surname, branch, and server-computed
--      profile_completed to public.profiles.
--   2. Safely backfills structured name fields from existing full_name records
--      (excluding placeholder enrollment_number names) without data loss.
--   3. Syncs full_name and profile_completed in private.normalize_profile_fields().
--   4. Updates private.protect_profile_columns() and adds update_own_profile()
--      SECURITY DEFINER RPC for all active users (student, teacher, admin)
--      after mandatory password change, keeping role/status/enrollment immutable.
-- ============================================================================

begin;

alter table public.profiles
  add column if not exists first_name text,
  add column if not exists middle_name text,
  add column if not exists surname text,
  add column if not exists branch text,
  add column if not exists profile_completed boolean not null default false;

-- Safe backfill of structured name fields from existing full_name values
do $$
declare
  rec record;
  v_parts text[];
  v_len integer;
  v_first text;
  v_middle text;
  v_surname text;
begin
  for rec in
    select id, full_name, enrollment_number
    from public.profiles
    where first_name is null
      and surname is null
      and full_name is not null
      and trim(full_name) <> ''
      and trim(full_name) <> coalesce(trim(enrollment_number), '')
  loop
    v_parts := regexp_split_to_array(trim(rec.full_name), '\s+');
    v_len := coalesce(array_length(v_parts, 1), 0);

    if v_len = 1 then
      v_first := v_parts[1];
      v_middle := null;
      v_surname := null;
    elsif v_len = 2 then
      v_first := v_parts[1];
      v_middle := null;
      v_surname := v_parts[2];
    elsif v_len >= 3 then
      v_first := v_parts[1];
      v_middle := array_to_string(v_parts[2:(v_len - 1)], ' ');
      v_surname := v_parts[v_len];
    else
      v_first := null;
      v_middle := null;
      v_surname := null;
    end if;

    update public.profiles
    set first_name = v_first,
        middle_name = v_middle,
        surname = v_surname
    where id = rec.id;
  end loop;
end;
$$;

-- Recompute profile_completed for existing rows
update public.profiles
set profile_completed = (
  nullif(trim(coalesce(first_name, '')), '') is not null
  and nullif(trim(coalesce(surname, '')), '') is not null
  and (role = 'student' or nullif(trim(coalesce(department, '')), '') is not null)
  and nullif(trim(coalesce(branch, '')), '') is not null
  and (role = 'student' or nullif(trim(coalesce(email, '')), '') is not null)
);

-- Normalize structured name, academic fields, computed full_name, and profile_completed
create or replace function private.normalize_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.enrollment_number is not null then
    new.enrollment_number := nullif(upper(trim(new.enrollment_number)), '');
  end if;
  if new.email is not null then
    new.email := nullif(lower(trim(new.email)), '');
  end if;

  new.first_name := nullif(trim(coalesce(new.first_name, '')), '');
  new.middle_name := nullif(trim(coalesce(new.middle_name, '')), '');
  new.surname := nullif(trim(coalesce(new.surname, '')), '');
  new.department := nullif(trim(coalesce(new.department, '')), '');
  new.branch := nullif(trim(coalesce(new.branch, '')), '');
  new.designation := nullif(trim(coalesce(new.designation, '')), '');

  if new.first_name is not null and new.surname is not null then
    new.full_name := trim(concat_ws(' ', new.first_name, new.middle_name, new.surname));
  elsif new.first_name is not null then
    new.full_name := trim(concat_ws(' ', new.first_name, new.middle_name));
  else
    new.full_name := trim(coalesce(new.full_name, ''));
  end if;

  new.profile_completed := (
    new.first_name is not null
    and new.surname is not null
    and (new.role = 'student' or new.department is not null)
    and new.branch is not null
    and (new.role = 'student' or new.email is not null)
  );

  return new;
end;
$$;

-- Protect sensitive profile columns; allow vetted own-profile RPCs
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
  v_via_own_rpc text := coalesce(current_setting('vll.approved_own_profile_update', true), '');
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
       or new.created_by is distinct from old.created_by then
      raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
    end if;

    if old.role = 'student' and new.designation is distinct from old.designation then
      raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
    end if;

    if old.role <> 'student' and new.email is distinct from old.email then
      raise exception 'Staff login email cannot be modified from Profile.';
    end if;

    if not (v_via_own_rpc = 'true' or (v_via_student_rpc = 'true' and old.role = 'student')) then
      if new.email is distinct from old.email
         or new.department is distinct from old.department
         or new.branch is distinct from old.branch
         or new.designation is distinct from old.designation
         or new.first_name is distinct from old.first_name
         or new.middle_name is distinct from old.middle_name
         or new.surname is distinct from old.surname
         or new.full_name is distinct from old.full_name
         or new.profile_completed is distinct from old.profile_completed then
        raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- Unified validated RPC for any active user (student, teacher, admin) to complete or edit their own profile
create or replace function public.update_own_profile(
  p_first_name text,
  p_middle_name text default null,
  p_surname text default null,
  p_email text default null,
  p_department text default null,
  p_branch text default null,
  p_designation text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing public.profiles%rowtype;
  v_first text := nullif(trim(coalesce(p_first_name, '')), '');
  v_middle text := nullif(trim(coalesce(p_middle_name, '')), '');
  v_surname text := nullif(trim(coalesce(p_surname, '')), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_dept text := nullif(trim(coalesce(p_department, '')), '');
  v_branch text := nullif(trim(coalesce(p_branch, '')), '');
  v_desig text := nullif(trim(coalesce(p_designation, '')), '');
  v_allowed_departments text[] := array[
    'Automobile Engineering',
    'Civil Engineering',
    'Computer Engineering',
    'Dress Designing and Garment Manufacturing',
    'Electrical Engineering',
    'Electronic and Telecommunication Engineering',
    'Information Technology',
    'Mechanical Engineering',
    'Artificial Intelligence & Machine Learning',
    'Science and Humanities',
    'Applied Mechanics',
    'Workshop'
  ];
  v_updated public.profiles%rowtype;
begin
  if not private.is_active_and_password_current() then
    raise exception 'You must complete mandatory password setup before updating your profile.';
  end if;

  select * into v_existing
  from public.profiles
  where id = v_uid
    and is_active = true;

  if not found then
    raise exception 'Active user profile not found.';
  end if;

  if v_first is null then
    raise exception 'First name is required.';
  end if;
  if v_surname is null then
    raise exception 'Surname is required.';
  end if;
  if v_existing.role <> 'student' and (v_dept is null or not (v_dept = any(v_allowed_departments))) then
    raise exception 'Please select a valid department.';
  end if;
  if v_branch is null then
    raise exception 'Branch is required.';
  end if;

  if v_existing.role = 'student' and v_email is not null then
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

  perform set_config('vll.approved_own_profile_update', 'true', true);

  update public.profiles
  set first_name = v_first,
      middle_name = v_middle,
      surname = v_surname,
      email = case when v_existing.role = 'student' then v_email else email end,
      department = case when v_existing.role = 'student' then department else v_dept end,
      branch = v_branch,
      designation = case when v_existing.role = 'student' then designation else v_desig end
  where id = v_uid
  returning * into v_updated;

  perform private.write_audit_log(
    v_uid,
    case when v_existing.profile_completed then 'profile.updated' else 'profile.completed' end,
    'profile',
    v_uid,
    jsonb_build_object(
      'role', v_existing.role,
      'department', v_dept,
      'branch', v_branch,
      'has_email', (case when v_existing.role = 'student' then v_email else v_existing.email end) is not null
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.update_own_profile(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.update_own_profile(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_profile(text, text, text, text, text, text, text) to service_role;

-- Backwards-compatible wrapper for legacy callers of update_own_student_profile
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
  v_parts text[];
  v_len integer;
  v_first text;
  v_middle text;
  v_surname text;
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
      select 1 from public.profiles p
      where p.id <> v_uid and p.email is not null and lower(trim(p.email)) = v_email
    ) then
      raise exception 'This email address is already linked to another account.';
    end if;
  end if;

  v_parts := regexp_split_to_array(v_name, '\s+');
  v_len := coalesce(array_length(v_parts, 1), 0);
  if v_len = 1 then
    v_first := v_parts[1];
    v_middle := null;
    v_surname := null;
  elsif v_len = 2 then
    v_first := v_parts[1];
    v_middle := null;
    v_surname := v_parts[2];
  else
    v_first := v_parts[1];
    v_middle := array_to_string(v_parts[2:(v_len - 1)], ' ');
    v_surname := v_parts[v_len];
  end if;

  perform set_config('vll.approved_student_profile_update', 'true', true);

  update public.profiles
  set first_name = coalesce(v_first, first_name),
      middle_name = v_middle,
      surname = coalesce(v_surname, surname),
      full_name = v_name,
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

commit;

notify pgrst, 'reload schema';
