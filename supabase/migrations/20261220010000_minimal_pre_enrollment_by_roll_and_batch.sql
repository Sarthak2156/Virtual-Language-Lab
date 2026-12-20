-- ============================================================================
-- Migration: 20261220010000_minimal_pre_enrollment_by_roll_and_batch.sql
-- Purpose:   Support minimal Admin student pre-enrollment using only
--            enrollment_number + batch_id. Students supply their own full_name,
--            email, branch/department, semester, and password during signup.
-- Safety:    Additive / non-destructive. Preserves all existing tables,
--            registered students, test accounts, practicals, attempts,
--            submissions, and evaluations.
--            Requires 20261219060000 and 20261219070000 to be applied first.
-- ============================================================================

begin;

-- 1. Allow minimal pre-enrollment records without pre-entered full_name or email
alter table public.student_enrollments
  alter column full_name drop not null,
  alter column email drop not null;

-- Keep normalized case-insensitive uniqueness for non-null emails only
drop index if exists public.student_enrollments_email_ci_uidx;
drop index if exists public.student_enrollments_email_norm_uidx;
create unique index if not exists student_enrollments_email_norm_uidx
  on public.student_enrollments (lower(trim(email)))
  where email is not null;

-- 2. Allow null email on pre-enrollment insert; still normalize & block conflicts
--    when an email is supplied (including UPDATE of email).
create or replace function private.prevent_enrollment_email_conflict()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := nullif(lower(trim(coalesce(new.email, ''))), '');
  v_old_email text := case
    when tg_op = 'UPDATE' then nullif(lower(trim(coalesce(old.email, ''))), '')
    else null
  end;
  v_first_lock text;
  v_second_lock text;
begin
  new.enrollment_number := upper(trim(coalesce(new.enrollment_number, '')));
  if new.enrollment_number = '' then
    raise exception 'Enrollment number cannot be empty.';
  end if;

  new.email := v_email;

  if v_email is not null then
    if tg_op = 'UPDATE' and v_old_email is not null and v_old_email <> v_email then
      v_first_lock := least(v_old_email, v_email);
      v_second_lock := greatest(v_old_email, v_email);
      perform pg_advisory_xact_lock(hashtext('vll_email:' || v_first_lock));
      perform pg_advisory_xact_lock(hashtext('vll_email:' || v_second_lock));
    else
      perform pg_advisory_xact_lock(hashtext('vll_email:' || v_email));
    end if;

    if exists (
      select 1
      from public.profiles p
      where p.email is not null
        and lower(trim(p.email)) = v_email
        and p.role in ('teacher', 'admin')
    ) then
      raise exception 'This email is already assigned to a teacher or administrator account.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_enrollment_email_conflict_trigger on public.student_enrollments;
create trigger prevent_enrollment_email_conflict_trigger
  before insert or update of email, enrollment_number on public.student_enrollments
  for each row execute function private.prevent_enrollment_email_conflict();

-- 3. Update private.handle_new_user() to support minimal pre-enrollment
--    (enrollment_number + batch_id) where students provide their own profile details.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  v_roll text := nullif(upper(trim(new.raw_user_meta_data ->> 'roll_number')), '');
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), '');
  v_dept text := nullif(trim(new.raw_user_meta_data ->> 'department'), '');
  v_sem text := nullif(trim(new.raw_user_meta_data ->> 'semester'), '');
  v_is_admin_provisioned boolean :=
    coalesce(new.raw_app_meta_data ->> 'provisioned_by_admin', 'false') = 'true';
  v_enrollment record;
  v_enrollment_found boolean := false;
begin
  if v_email = '' then
    raise exception 'Account email cannot be empty.';
  end if;

  -- Serialize all concurrent signups, teacher provisions, and enrollment writes for this email
  perform pg_advisory_xact_lock(hashtext('vll_email:' || v_email));

  -- 0. Trusted service-role teacher provisioning path (public signup cannot set raw_app_meta_data)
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
      id,
      email,
      full_name,
      role,
      department,
      designation,
      is_active
    )
    values (
      new.id,
      v_email,
      nullif(v_name, ''),
      'teacher',
      v_dept,
      nullif(trim(new.raw_user_meta_data ->> 'designation'), ''),
      true
    );

    return new;
  end if;

  -- 1. Require enrollment number for student registration
  if v_roll is null then
    raise exception 'A valid pre-enrolled Enrollment Number is required to register.';
  end if;

  -- Serialize concurrent claims against the exact same enrollment number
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
    raise exception 'Enrollment number % was not found in pre-enrollment records. Please contact your administrator.', v_roll;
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

  -- If the Admin record already specifies an email (legacy rows), enforce exact match
  if v_enrollment.email is not null and lower(trim(v_enrollment.email)) <> v_email then
    raise exception 'Enrollment number does not match the pre-enrolled email address.';
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.email is not null
      and lower(trim(p.email)) = v_email
  ) then
    raise exception 'This email address is already registered to an account.';
  end if;

  if v_enrollment.batch_id is null or not exists (
    select 1
    from public.batches b
    where b.id = v_enrollment.batch_id
      and b.is_active = true
  ) then
    raise exception 'Pre-enrollment requires an active batch assignment before registration.';
  end if;

  -- 2. Always force role = 'student' and is_active = true on public signup
  insert into public.profiles (
    id,
    email,
    full_name,
    role,
    roll_number,
    department,
    semester,
    is_active
  )
  values (
    new.id,
    v_email,
    coalesce(nullif(v_name, ''), nullif(v_enrollment.full_name, ''), ''),
    'student',
    v_enrollment.enrollment_number,
    coalesce(v_dept, v_enrollment.branch),
    coalesce(v_sem, v_enrollment.semester),
    true
  );

  -- 3. Link pre-enrollment record and store student-provided profile details
  update public.student_enrollments
  set linked_profile_id = new.id,
      status = 'registered',
      email = v_email,
      full_name = coalesce(nullif(v_name, ''), full_name),
      branch = coalesce(v_dept, branch),
      semester = coalesce(v_sem, semester)
  where id = v_enrollment.id;

  -- 4. Assign student batch strictly (no silent overwrite of existing allocation)
  if exists (
    select 1
    from public.student_batches sb
    where sb.student_id = new.id
  ) then
    raise exception 'Student already has an existing batch allocation. Use the Admin reassignment workflow.';
  end if;

  insert into public.student_batches (student_id, batch_id, assigned_by)
  values (new.id, v_enrollment.batch_id, v_enrollment.created_by);

  return new;
end;
$$;

commit;

notify pgrst, 'reload schema';
