-- ============================================================================
-- Migration: 20261220050000_allow_nullable_student_profile_email.sql
-- Purpose:   Fix PostgreSQL 23502 ("null value in column email of relation
--            profiles violates not-null constraint") during first-time student
--            onboarding when no email is present on student_enrollments.
--            Allows profiles.email to be NULL for students while strictly
--            requiring non-empty emails for teacher and admin accounts.
-- Safety:    Forward-only, non-destructive. Preserves all existing users,
--            profiles, enrollments, batches, submissions, and RLS policies.
-- ============================================================================

begin;

-- 1. Safely normalize any blank student profile emails to NULL before adding
--    the non-empty CHECK constraint (does not touch teacher/admin rows).
update public.profiles
set email = null
where role = 'student'
  and email is not null
  and trim(email) = '';

-- 2. Allow profiles.email to be NULL for students onboarded by enrollment number.
alter table public.profiles
  alter column email drop not null;

-- 3. Enforce non-empty email when provided, and require email for teacher/admin.
alter table public.profiles
  drop constraint if exists profiles_email_non_empty_check;

alter table public.profiles
  add constraint profiles_email_non_empty_check
  check (email is null or length(trim(email)) > 0);

alter table public.profiles
  drop constraint if exists profiles_email_required_for_staff_check;

alter table public.profiles
  add constraint profiles_email_required_for_staff_check
  check (
    role = 'student'
    or (email is not null and length(trim(email)) > 0)
  );

-- 4. Recreate profiles_email_ci_uidx atomically so the final definition is
--    guaranteed to be case-insensitive, trimmed, and partial (WHERE email IS NOT NULL).
drop index if exists public.profiles_email_ci_uidx;

create unique index profiles_email_ci_uidx
  on public.profiles (lower(trim(email)))
  where email is not null;

-- 5. Update private.handle_new_user() preserving all existing provisioning,
--    enrollment, and security behavior while validating batch allocation
--    and resolved email uniqueness BEFORE any profile/enrollment mutations.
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
  v_resolved_student_email text;
begin
  if v_email = '' then
    raise exception 'Account email cannot be empty.';
  end if;

  perform pg_advisory_xact_lock(hashtext('vll_email:' || v_email));

  -- (a) Trusted Admin teacher provisioning (email strictly required, no internal student domain)
  if v_is_admin_provisioned then
    if v_is_internal_student_email then
      raise exception 'Teacher accounts require a valid external email address.';
    end if;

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

  if v_profile_email is not null and v_enrollment.email is not null
     and lower(trim(v_enrollment.email)) <> v_profile_email then
    raise exception 'Enrollment number does not match the pre-enrolled email address.';
  end if;

  v_resolved_student_email := coalesce(
    v_profile_email,
    nullif(lower(trim(v_enrollment.email)), '')
  );

  if v_resolved_student_email is not null and exists (
    select 1 from public.profiles p
    where p.email is not null and lower(trim(p.email)) = v_resolved_student_email
  ) then
    raise exception 'This email address is already registered to an account.';
  end if;

  if v_enrollment.batch_id is null or not exists (
    select 1 from public.batches b
    where b.id = v_enrollment.batch_id and b.is_active = true
  ) then
    raise exception 'Pre-enrollment requires an active batch assignment.';
  end if;

  -- Validate existing batch allocation BEFORE any profile or enrollment mutations
  if exists (select 1 from public.student_batches sb where sb.student_id = new.id) then
    raise exception 'Student already has an existing batch allocation.';
  end if;

  insert into public.profiles (
    id, email, full_name, role, roll_number, department, semester, is_active,
    must_change_password, profile_completed
  )
  values (
    new.id,
    v_resolved_student_email,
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
      email = coalesce(v_resolved_student_email, email),
      full_name = coalesce(nullif(v_name, ''), full_name),
      branch = coalesce(v_dept, branch),
      semester = coalesce(nullif(trim(semester), ''), '2')
  where id = v_enrollment.id;

  insert into public.student_batches (student_id, batch_id, assigned_by)
  values (new.id, v_enrollment.batch_id, v_enrollment.created_by);

  return new;
end;
$$;

commit;

notify pgrst, 'reload schema';
