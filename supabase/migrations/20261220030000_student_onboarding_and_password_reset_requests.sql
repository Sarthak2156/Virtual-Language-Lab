-- ============================================================================
-- Migration: 20261220030000_student_onboarding_and_password_reset_requests.sql
-- Purpose:
--   1. Add first-time student onboarding columns to public.profiles
--      (preserving existing students with profile_completed = true,
--      must_change_password = false).
--   2. Support enrollment-number Auth provisioning (no compulsory student email
--      verification), mandatory password change, and read-only Semester = 2.
--   3. Add public.password_reset_requests table with scoped Admin/Teacher RLS
--      and non-enumerating public submission RPC.
--   4. Protect all new onboarding/semester columns in private.protect_profile_role().
-- Safety:
--   Additive / backward-compatible. Does NOT drop tables or delete existing
--   profiles, batches, practicals, attempts, submissions, or evaluations.
-- Rollback notes:
--   To revert only the new objects: drop table if exists public.password_reset_requests;
--   drop function if exists public.submit_password_reset_request(text),
--     public.complete_student_password_setup(),
--     public.complete_student_profile_setup(text, text, text, text, text);
-- ============================================================================

begin;

-- 1. Extend public.profiles safely (existing users default to completed = true)
alter table public.profiles
  add column if not exists first_name text,
  add column if not exists middle_name text,
  add column if not exists surname text,
  add column if not exists must_change_password boolean not null default false,
  add column if not exists profile_completed boolean not null default true,
  add column if not exists password_reset_required boolean not null default false,
  add column if not exists setup_completed_at timestamptz;

-- 2. Password Reset Requests table (Admin + Batch-Scoped Teacher review)
create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.profiles(id) on delete cascade,
  enrollment_number text,
  identifier_submitted text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'completed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists password_reset_requests_student_idx
  on public.password_reset_requests (student_id);
create index if not exists password_reset_requests_status_idx
  on public.password_reset_requests (status);

drop trigger if exists password_reset_requests_set_updated_at on public.password_reset_requests;
create trigger password_reset_requests_set_updated_at
  before update on public.password_reset_requests
  for each row execute function private.set_updated_at();

alter table public.password_reset_requests enable row level security;
revoke all on public.password_reset_requests from anon;
grant select, update on public.password_reset_requests to authenticated;

drop policy if exists "reset_requests_select_admin_or_scoped_teacher" on public.password_reset_requests;
drop policy if exists "reset_requests_update_admin_or_scoped_teacher" on public.password_reset_requests;

create policy "reset_requests_select_admin_or_scoped_teacher"
  on public.password_reset_requests for select
  to authenticated
  using (
    (select private.is_admin())
    or (
      student_id is not null
      and (select private.teacher_owns_student(student_id))
    )
  );

create policy "reset_requests_update_admin_or_scoped_teacher"
  on public.password_reset_requests for update
  to authenticated
  using (
    (select private.is_admin())
    or (
      student_id is not null
      and (select private.teacher_owns_student(student_id))
    )
  )
  with check (
    (select private.is_admin())
    or (
      student_id is not null
      and (select private.teacher_owns_student(student_id))
    )
  );

-- 3. Non-enumerating public RPC for Forgot Password submission
--    Never reveals whether an enrollment number or email exists.
create or replace function public.submit_password_reset_request(p_identifier text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := trim(coalesce(p_identifier, ''));
  v_student_id uuid;
  v_roll text;
begin
  if v_clean = '' then
    raise exception 'Please enter your Enrollment Number or Email.';
  end if;

  if position('@' in v_clean) > 0 then
    select p.id, p.roll_number
    into v_student_id, v_roll
    from public.profiles p
    where p.role = 'student'
      and p.email is not null
      and lower(trim(p.email)) = lower(v_clean)
    limit 1;
  else
    select p.id, p.roll_number
    into v_student_id, v_roll
    from public.profiles p
    where p.role = 'student'
      and p.roll_number is not null
      and upper(trim(p.roll_number)) = upper(v_clean)
    limit 1;
  end if;

  -- Only create a visible request if a matching student account exists;
  -- always return the same generic response to prevent account enumeration.
  if v_student_id is not null then
    -- Avoid duplicate open pending requests for the same student
    if not exists (
      select 1
      from public.password_reset_requests r
      where r.student_id = v_student_id
        and r.status = 'pending'
    ) then
      insert into public.password_reset_requests (
        student_id,
        enrollment_number,
        identifier_submitted,
        status
      )
      values (
        v_student_id,
        v_roll,
        v_clean,
        'pending'
      );
    end if;
  end if;

  return jsonb_build_object(
    'submitted', true,
    'message', 'Your password reset request has been submitted. Please contact your respective subject teacher. Your password will be updated after verification.'
  );
end;
$$;

revoke execute on function public.submit_password_reset_request(text) from public;
grant execute on function public.submit_password_reset_request(text) to anon, authenticated;

-- 4. Update private.handle_new_user() to support:
--    (a) Admin teacher provisioning (raw_app_meta_data.provisioned_by_admin = 'true')
--    (b) First-time student onboarding via student-onboarding Edge Function
--        (raw_app_meta_data.provisioned_student_enrollment = 'true')
--    (c) Legacy pre-enrolled public signup
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  v_is_internal_student_email boolean := v_email like '%@student.vll.local';
  v_profile_email text := case when v_is_internal_student_email then null else nullif(v_email, '') end;
  v_roll text := nullif(upper(trim(coalesce(
    new.raw_app_meta_data ->> 'enrollment_number',
    new.raw_user_meta_data ->> 'roll_number'
  ))), '');
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), '');
  v_dept text := nullif(trim(new.raw_user_meta_data ->> 'department'), '');
  v_sem text := nullif(trim(new.raw_user_meta_data ->> 'semester'), '');
  v_is_admin_provisioned boolean :=
    coalesce(new.raw_app_meta_data ->> 'provisioned_by_admin', 'false') = 'true';
  v_is_student_onboarding boolean :=
    coalesce(new.raw_app_meta_data ->> 'provisioned_student_enrollment', 'false') = 'true';
  v_enrollment record;
  v_enrollment_found boolean := false;
begin
  if v_email = '' then
    raise exception 'Account email cannot be empty.';
  end if;

  perform pg_advisory_xact_lock(hashtext('vll_email:' || v_email));

  -- (a) Trusted Admin teacher provisioning
  if v_is_admin_provisioned then
    if exists (
      select 1
      from public.student_enrollments se
      where se.email is not null
        and lower(trim(se.email)) = v_email
    ) then
      raise exception 'This email matches an existing student enrollment record and cannot be provisioned as a teacher.';
    end if;

    insert into public.profiles (
      id, email, full_name, role, department, designation, is_active,
      must_change_password, profile_completed
    )
    values (
      new.id, v_email, nullif(v_name, ''), 'teacher', v_dept,
      nullif(trim(new.raw_user_meta_data ->> 'designation'), ''), true,
      false, true
    );
    return new;
  end if;

  -- (b) & (c) Student account creation (requires valid pending enrollment)
  if v_roll is null then
    raise exception 'A valid pre-enrolled Enrollment Number is required.';
  end if;

  perform pg_advisory_xact_lock(hashtext('vll_roll:' || v_roll));

  select * into v_enrollment
  from public.student_enrollments se
  where upper(trim(se.enrollment_number)) = v_roll
  limit 1
  for update;

  if found then
    v_enrollment_found := true;
  end if;

  if not v_enrollment_found then
    raise exception 'Enrollment number % was not found in pre-enrollment records.', v_roll;
  end if;
  if v_enrollment.linked_profile_id is not null then
    raise exception 'This enrollment number is already registered to an account.';
  end if;
  if v_enrollment.status = 'inactive' then
    raise exception 'This enrollment record is currently inactive.';
  end if;
  if v_enrollment.status <> 'pending' then
    raise exception 'This enrollment record is not eligible for registration (status: %).', v_enrollment.status;
  end if;

  if v_profile_email is not null then
    if v_enrollment.email is not null and lower(trim(v_enrollment.email)) <> v_profile_email then
      raise exception 'Enrollment number does not match the pre-enrolled email address.';
    end if;
    if exists (
      select 1 from public.profiles p
      where p.email is not null and lower(trim(p.email)) = v_profile_email
    ) then
      raise exception 'This email address is already registered to an account.';
    end if;
  end if;

  if v_enrollment.batch_id is null or not exists (
    select 1 from public.batches b
    where b.id = v_enrollment.batch_id and b.is_active = true
  ) then
    raise exception 'Pre-enrollment requires an active batch assignment.';
  end if;

  insert into public.profiles (
    id, email, full_name, role, roll_number, department, semester, is_active,
    must_change_password, profile_completed
  )
  values (
    new.id,
    coalesce(v_profile_email, v_enrollment.email),
    coalesce(nullif(v_name, ''), nullif(v_enrollment.full_name, ''), ''),
    'student',
    v_enrollment.enrollment_number,
    coalesce(v_dept, v_enrollment.branch),
    coalesce(nullif(trim(v_enrollment.semester), ''), nullif(v_sem, ''), '2'),
    true,
    v_is_student_onboarding,
    not v_is_student_onboarding
  );

  update public.student_enrollments
  set linked_profile_id = new.id,
      status = 'registered',
      email = coalesce(v_profile_email, email),
      full_name = coalesce(nullif(v_name, ''), full_name),
      branch = coalesce(v_dept, branch),
      semester = coalesce(nullif(trim(semester), ''), '2')
  where id = v_enrollment.id;

  if exists (select 1 from public.student_batches sb where sb.student_id = new.id) then
    raise exception 'Student already has an existing batch allocation.';
  end if;

  insert into public.student_batches (student_id, batch_id, assigned_by)
  values (new.id, v_enrollment.batch_id, v_enrollment.created_by);

  return new;
end;
$$;

-- 5. Protect onboarding, semester, and profile fields from direct REST/client tampering
create or replace function private.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_via_rpc text := coalesce(current_setting('vll.approved_profile_update', true), '');
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id then
      raise exception 'Profile id cannot be modified.';
    end if;
    if new.role is distinct from old.role then
      raise exception 'Role changes are restricted to authorized administrators.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Account activation status can only be changed by an administrator.';
    end if;
    if new.email is distinct from old.email and v_via_rpc <> 'true' then
      raise exception 'Email cannot be changed directly in profiles.';
    end if;

    if old.role = 'student' then
      if new.roll_number is distinct from old.roll_number
         or new.semester is distinct from old.semester
         or new.designation is distinct from old.designation then
        raise exception 'Protected student academic fields (including semester) can only be changed by an administrator.';
      end if;

      if v_via_rpc <> 'true' then
        if new.department is distinct from old.department
           or new.full_name is distinct from old.full_name
           or new.first_name is distinct from old.first_name
           or new.middle_name is distinct from old.middle_name
           or new.surname is distinct from old.surname
           or new.must_change_password is distinct from old.must_change_password
           or new.profile_completed is distinct from old.profile_completed
           or new.password_reset_required is distinct from old.password_reset_required
           or new.setup_completed_at is distinct from old.setup_completed_at then
          raise exception 'Profile and setup fields cannot be modified directly.';
        end if;
      end if;
    elsif old.role = 'teacher' then
      if new.roll_number is distinct from old.roll_number then
        raise exception 'Protected teacher profile fields cannot be modified.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 6. Server-enforced RPC: Complete mandatory first-login / reset password setup
create or replace function public.complete_student_password_setup()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  perform set_config('vll.approved_profile_update', 'true', true);

  update public.profiles
  set must_change_password = false,
      password_reset_required = false
  where id = v_uid
    and role = 'student'
  returning * into v_profile;

  if not found then
    raise exception 'Student profile not found.';
  end if;

  return v_profile;
end;
$$;

revoke execute on function public.complete_student_password_setup() from public, anon;
grant execute on function public.complete_student_password_setup() to authenticated;

-- 7. Server-enforced RPC: Complete student profile setup (Semester strictly read-only = 2)
create or replace function public.complete_student_profile_setup(
  p_first_name text,
  p_middle_name text,
  p_surname text,
  p_department text,
  p_email text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_first text := trim(coalesce(p_first_name, ''));
  v_middle text := nullif(trim(coalesce(p_middle_name, '')), '');
  v_surname text := trim(coalesce(p_surname, ''));
  v_dept text := trim(coalesce(p_department, ''));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_full_name text;
  v_profile public.profiles%rowtype;
  v_allowed_depts text[] := array[
    'Automobile Engineering',
    'Civil Engineering',
    'Computer Engineering',
    'Dress Designing and Garment Manufacturing',
    'Electrical Engineering',
    'Electronics and Telecommunication Engineering',
    'Mechanical Engineering',
    'Artificial Intelligence and Machine Learning',
    'Information Technology'
  ];
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_uid
    and role = 'student'
  for update;

  if not found then
    raise exception 'Student profile not found.';
  end if;

  if v_profile.must_change_password or v_profile.password_reset_required then
    raise exception 'You must complete password setup before completing your profile.';
  end if;

  if v_first = '' or v_surname = '' then
    raise exception 'First Name and Surname are required.';
  end if;

  if not (v_dept = any(v_allowed_depts)) then
    raise exception 'Please select a valid department.';
  end if;

  if v_email is not null then
    if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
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

  v_full_name := concat_ws(' ', v_first, v_middle, v_surname);

  perform set_config('vll.approved_profile_update', 'true', true);

  update public.profiles
  set first_name = v_first,
      middle_name = v_middle,
      surname = v_surname,
      full_name = v_full_name,
      department = v_dept,
      semester = coalesce(nullif(trim(semester), ''), '2'),
      email = coalesce(v_email, email),
      profile_completed = true,
      setup_completed_at = coalesce(setup_completed_at, now())
  where id = v_uid
  returning * into v_profile;

  update public.student_enrollments
  set full_name = v_full_name,
      branch = v_dept,
      semester = v_profile.semester,
      email = coalesce(v_email, email)
  where linked_profile_id = v_uid;

  return v_profile;
end;
$$;

revoke execute on function public.complete_student_profile_setup(text, text, text, text, text) from public, anon;
grant execute on function public.complete_student_profile_setup(text, text, text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
