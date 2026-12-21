-- ============================================================================
-- Migration 025: Allow student profile completion without Department
--   Fixes: "Please select a valid department." when students complete their
--   profile with Branch only (Migration 024 was already applied on staging
--   before Department was removed from the student profile form).
-- ============================================================================

begin;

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
      'department', case when v_existing.role = 'student' then null else v_dept end,
      'branch', v_branch,
      'has_email', (case when v_existing.role = 'student' then v_email else v_existing.email end) is not null
    )
  );

  return v_updated;
end;
$$;

update public.profiles
set profile_completed = true
where role = 'student'
  and profile_completed = false
  and nullif(trim(coalesce(first_name, '')), '') is not null
  and nullif(trim(coalesce(surname, '')), '') is not null
  and nullif(trim(coalesce(branch, '')), '') is not null;

commit;

notify pgrst, 'reload schema';
