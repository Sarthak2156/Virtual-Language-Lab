-- ============================================================================
-- Migration: 20261219070000_email_uniqueness_and_role_conflict_guards.sql
-- Purpose:   Close concurrent race conditions between teacher provisioning,
--            student enrollment insert/update, and public student signup;
--            eliminate unassigned-record bugs; enforce normalized uniqueness;
--            and preserve the one-student-one-batch invariant without silent
--            overwrites.
-- Safety:    Additive only. Does NOT drop tables, truncate, or modify existing
--            student/teacher rows automatically. Run the pre-migration
--            duplicate-detection queries before executing this file.
--            Requires 20261219060000_corrected_admin_batches_enrollments_rls.sql
--            to be applied first.
-- ============================================================================

begin;

-- 1. Normalized case-insensitive unique indexes
--    All rows (including 'inactive' and 'registered' enrollments) count toward
--    uniqueness so an email cannot be duplicated or re-enrolled under a second
--    roll number or account.
--    Note: WHERE email IS NOT NULL handles nullable email safely.
create unique index if not exists profiles_email_ci_uidx
  on public.profiles (lower(trim(email)))
  where email is not null;

create unique index if not exists student_enrollments_email_norm_uidx
  on public.student_enrollments (lower(trim(email)));

create unique index if not exists student_enrollments_number_norm_uidx
  on public.student_enrollments (upper(trim(enrollment_number)));

-- 2. Prevent inserting/updating a student_enrollments row whose email already
--    belongs to a teacher or admin profile.
--    On UPDATE of email, lock both old and new normalized emails in deterministic
--    lexicographical order to prevent deadlocks and old-email signup races.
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
  new.email := v_email;
  new.enrollment_number := upper(trim(coalesce(new.enrollment_number, '')));

  if new.enrollment_number = '' then
    raise exception 'Enrollment number cannot be empty.';
  end if;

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

-- 3. Update private.handle_new_user() with:
--    - Explicit v_enrollment_found boolean (avoids unassigned-record errors)
--    - Advisory lock matching private.prevent_enrollment_email_conflict()
--    - Strict single-batch insert (NO silent ON CONFLICT DO UPDATE overwrite)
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
      where lower(trim(se.email)) = v_email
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

  -- 1. Lock & validate matching pre-enrollment by enrollment_number (if provided)
  if v_roll is not null then
    select * into v_enrollment
    from public.student_enrollments se
    where upper(trim(se.enrollment_number)) = v_roll
    limit 1
    for update;

    if found then
      v_enrollment_found := true;
      if v_enrollment.linked_profile_id is not null then
        raise exception 'This enrollment number is already registered to an account.';
      end if;
      if lower(trim(v_enrollment.email)) <> v_email then
        raise exception 'Enrollment number does not match the pre-enrolled email address.';
      end if;
      if v_enrollment.status = 'inactive' then
        raise exception 'This enrollment record is currently inactive.';
      end if;
    end if;
  end if;

  -- 2. Fallback: lock & validate pre-enrollment by email when roll lookup found no row
  if not v_enrollment_found then
    select * into v_enrollment
    from public.student_enrollments se
    where lower(trim(se.email)) = v_email
    limit 1
    for update;

    if found then
      v_enrollment_found := true;
      if v_enrollment.linked_profile_id is not null then
        raise exception 'This email is already linked to an existing student account.';
      end if;
      if v_enrollment.status = 'inactive' then
        raise exception 'This enrollment record is currently inactive.';
      end if;
      if v_roll is not null and upper(trim(v_enrollment.enrollment_number)) <> v_roll then
        raise exception 'Email is pre-enrolled under a different enrollment number.';
      end if;
    end if;
  end if;

  -- 2b. Block public student signup without valid pending pre-enrollment and active batch
  if not v_enrollment_found then
    raise exception 'No active pre-enrollment record found for this email or enrollment number. Please contact your administrator.';
  end if;
  if v_enrollment.status <> 'pending' then
    raise exception 'This enrollment record is not eligible for registration (status: %).', v_enrollment.status;
  end if;
  if v_enrollment.batch_id is null or not exists (
    select 1
    from public.batches b
    where b.id = v_enrollment.batch_id
      and b.is_active = true
  ) then
    raise exception 'Pre-enrollment requires an active batch assignment before registration.';
  end if;

  -- 3. Always force role = 'student' and is_active = true on public signup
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
    coalesce(nullif(v_name, ''), v_enrollment.full_name, ''),
    'student',
    coalesce(v_enrollment.enrollment_number, v_roll),
    coalesce(v_enrollment.branch, v_dept),
    coalesce(v_enrollment.semester, v_sem),
    true
  );

  -- 4. Link pre-enrollment record
  update public.student_enrollments
  set linked_profile_id = new.id,
      status = 'registered'
  where id = v_enrollment.id;

  -- 5. Assign student batch strictly (no silent overwrite of existing allocation)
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
