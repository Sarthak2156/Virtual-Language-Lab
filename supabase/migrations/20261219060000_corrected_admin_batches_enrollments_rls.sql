-- ============================================================================
-- Migration: 20261219060000_corrected_admin_batches_enrollments_rls.sql
-- Purpose:   Audited & corrected migration for Admin role, Teacher-Batch
--            allocation, Student single-batch membership, Student Pre-Enrollment
--            (CSV/Manual), Enrollment-linked Auth signup, Submission Locking,
--            and Controlled Resubmission.
-- Safety:    Preserves all existing tables (profiles, practicals,
--            practical_activities, practical_attempts, practical_submissions,
--            teacher_evaluations) and all existing rows. No DROP TABLE / TRUNCATE.
--            Does NOT add profiles.batch_id.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Extend public.profiles safely (preserve existing data & role check)
-- ----------------------------------------------------------------------------
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check check (role in ('student', 'teacher', 'admin')),
  add column if not exists designation text,
  add column if not exists is_active boolean not null default true;

create index if not exists profiles_role_active_idx
  on public.profiles (role, is_active);

-- ----------------------------------------------------------------------------
-- 2. Batches table
-- ----------------------------------------------------------------------------
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  department text,
  semester text,
  academic_year text,
  subject_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists batches_active_idx
  on public.batches (is_active);

-- ----------------------------------------------------------------------------
-- 3. Teacher-Batch allocation table (1 teacher -> many batches, many -> many)
-- ----------------------------------------------------------------------------
create table if not exists public.teacher_batches (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  subject_code text,
  created_at timestamptz not null default now(),
  unique (teacher_id, batch_id)
);

create index if not exists teacher_batches_teacher_idx
  on public.teacher_batches (teacher_id);
create index if not exists teacher_batches_batch_idx
  on public.teacher_batches (batch_id);

-- ----------------------------------------------------------------------------
-- 4. Student-Batch membership table (1 student -> at most 1 batch)
--    Keeps public.profiles free of batch_id.
-- ----------------------------------------------------------------------------
create table if not exists public.student_batches (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_batches_student_idx
  on public.student_batches (student_id);
create index if not exists student_batches_batch_idx
  on public.student_batches (batch_id);

-- ----------------------------------------------------------------------------
-- 5. Student Pre-Enrollment Records (separate from auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  enrollment_number text not null unique,
  full_name text not null,
  email text not null unique,
  branch text,
  semester text,
  batch_id uuid references public.batches(id) on delete set null,
  linked_profile_id uuid unique references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'registered', 'inactive')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_enrollments_batch_idx
  on public.student_enrollments (batch_id);
create unique index if not exists student_enrollments_email_ci_uidx
  on public.student_enrollments (lower(email));
create unique index if not exists student_enrollments_number_ci_uidx
  on public.student_enrollments (upper(enrollment_number));

-- ----------------------------------------------------------------------------
-- 6. Controlled Resubmission Permissions
-- ----------------------------------------------------------------------------
create table if not exists public.resubmission_permissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  practical_id text not null references public.practicals(id) on delete restrict,
  is_enabled boolean not null default false,
  granted_by uuid references public.profiles(id) on delete set null,
  reason text,
  granted_at timestamptz not null default now(),
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, practical_id)
);

create index if not exists resubmission_permissions_student_idx
  on public.resubmission_permissions (student_id);
create index if not exists resubmission_permissions_practical_idx
  on public.resubmission_permissions (practical_id);

-- ----------------------------------------------------------------------------
-- 7. Updated_at triggers on new tables
-- ----------------------------------------------------------------------------
drop trigger if exists batches_set_updated_at on public.batches;
create trigger batches_set_updated_at
  before update on public.batches
  for each row execute function private.set_updated_at();

drop trigger if exists student_batches_set_updated_at on public.student_batches;
create trigger student_batches_set_updated_at
  before update on public.student_batches
  for each row execute function private.set_updated_at();

drop trigger if exists student_enrollments_set_updated_at on public.student_enrollments;
create trigger student_enrollments_set_updated_at
  before update on public.student_enrollments
  for each row execute function private.set_updated_at();

drop trigger if exists resubmission_permissions_set_updated_at on public.resubmission_permissions;
create trigger resubmission_permissions_set_updated_at
  before update on public.resubmission_permissions
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Security Helper Functions (private schema, strict role separation)
-- ----------------------------------------------------------------------------

-- Admin check (strictly role = 'admin' and active)
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
      and p.is_active = true
  );
$$;

revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

-- Teacher check (kept strictly separate from Admin: role = 'teacher' and active)
create or replace function private.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'teacher'
      and p.is_active = true
  );
$$;

revoke execute on function private.is_teacher() from public, anon;
grant execute on function private.is_teacher() to authenticated;

-- Active teacher owns student via shared active batch
create or replace function private.teacher_owns_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_batches sb
    join public.teacher_batches tb on tb.batch_id = sb.batch_id
    join public.batches b on b.id = sb.batch_id
    join public.profiles tp on tp.id = tb.teacher_id
    where sb.student_id = target_student_id
      and tb.teacher_id = (select auth.uid())
      and b.is_active = true
      and tp.role = 'teacher'
      and tp.is_active = true
  );
$$;

revoke execute on function private.teacher_owns_student(uuid) from public, anon;
grant execute on function private.teacher_owns_student(uuid) to authenticated;

-- Student is allocated to target active teacher via their active batch
create or replace function private.student_assigned_teacher(target_teacher_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_batches sb
    join public.teacher_batches tb on tb.batch_id = sb.batch_id
    join public.batches b on b.id = sb.batch_id
    join public.profiles tp on tp.id = tb.teacher_id
    where sb.student_id = (select auth.uid())
      and tb.teacher_id = target_teacher_id
      and b.is_active = true
      and tp.role = 'teacher'
      and tp.is_active = true
  );
$$;

revoke execute on function private.student_assigned_teacher(uuid) from public, anon;
grant execute on function private.student_assigned_teacher(uuid) to authenticated;

-- Student can insert a new practical attempt only if:
--   1. Caller is the student (and active)
--   2. Target practical exists and is active
--   3. No other 'in_progress' attempt exists for this practical
--   4. Either no 'submitted'/'evaluated' attempt exists yet, OR an active
--      resubmission_permissions row exists for (student_id, practical_id)
create or replace function private.student_can_create_attempt(
  target_student_id uuid,
  target_practical_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) = target_student_id
  and exists (
    select 1
    from public.profiles sp
    where sp.id = target_student_id
      and sp.role = 'student'
      and sp.is_active = true
  )
  and exists (
    select 1
    from public.practicals p
    where p.id = target_practical_id
      and p.is_active = true
  )
  and not exists (
    select 1
    from public.practical_attempts inp
    where inp.student_id = target_student_id
      and inp.practical_id = target_practical_id
      and inp.status = 'in_progress'
  )
  and (
    not exists (
      select 1
      from public.practical_attempts a
      where a.student_id = target_student_id
        and a.practical_id = target_practical_id
        and a.status in ('submitted', 'evaluated')
    )
    or exists (
      select 1
      from public.resubmission_permissions rp
      where rp.student_id = target_student_id
        and rp.practical_id = target_practical_id
        and rp.is_enabled = true
    )
  );
$$;

revoke execute on function private.student_can_create_attempt(uuid, text) from public, anon;
grant execute on function private.student_can_create_attempt(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Enrollment-Linked Auth Signup, Profile Protection & Resubmission Triggers
-- ----------------------------------------------------------------------------

-- Replaces existing private.handle_new_user() in-place without duplicating
-- the on_auth_user_created trigger on auth.users.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  v_roll text := nullif(trim(new.raw_user_meta_data ->> 'roll_number'), '');
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), '');
  v_dept text := nullif(trim(new.raw_user_meta_data ->> 'department'), '');
  v_sem text := nullif(trim(new.raw_user_meta_data ->> 'semester'), '');
  v_is_admin_provisioned boolean :=
    coalesce(new.raw_app_meta_data ->> 'provisioned_by_admin', 'false') = 'true';
  v_enrollment record;
  v_enrollment_found boolean := false;
begin
  -- 0. Trusted service-role teacher provisioning path (public signup cannot set raw_app_meta_data).
  --    Explicitly bypasses student_enrollments linking & student_batches allocation,
  --    rejects conflicting student enrollment emails, and assigns role = 'teacher' directly.
  if v_is_admin_provisioned then
    if exists (
      select 1
      from public.student_enrollments se
      where lower(se.email) = v_email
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
    where upper(se.enrollment_number) = upper(v_roll)
    limit 1
    for update;

    if found then
      v_enrollment_found := true;
      if v_enrollment.linked_profile_id is not null then
        raise exception 'This enrollment number is already registered to an account.';
      end if;
      if lower(v_enrollment.email) <> v_email then
        raise exception 'Enrollment number does not match the pre-enrolled email address.';
      end if;
      if v_enrollment.status = 'inactive' then
        raise exception 'This enrollment record is currently inactive.';
      end if;
    end if;
  end if;

  -- 2. Fallback: lock & validate pre-enrollment by email (catches inactive/already-linked too)
  if not v_enrollment_found and v_email <> '' then
    select * into v_enrollment
    from public.student_enrollments se
    where lower(se.email) = v_email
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
      if v_roll is not null and upper(v_enrollment.enrollment_number) <> upper(v_roll) then
        raise exception 'Email is pre-enrolled under a different enrollment number.';
      end if;
    end if;
  end if;

  -- 2b. Block public student signup if no valid pending pre-enrollment or active batch exists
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

  -- 4. Link pre-enrollment record and assign batch strictly (no silent overwrite)
  update public.student_enrollments
  set linked_profile_id = new.id,
      status = 'registered'
  where id = v_enrollment.id;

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

-- Protect role, activation status, id, and student academic identity fields
create or replace function private.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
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
    if new.email is distinct from old.email then
      raise exception 'Email cannot be changed directly in profiles.';
    end if;
    if old.role = 'student' then
      if new.roll_number is distinct from old.roll_number then
        raise exception 'Enrollment/Roll number cannot be changed by a student.';
      end if;
      if new.department is distinct from old.department then
        raise exception 'Branch/Department cannot be changed by a student.';
      end if;
      if new.semester is distinct from old.semester then
        raise exception 'Semester cannot be changed by a student.';
      end if;
      if new.designation is distinct from old.designation then
        raise exception 'Designation cannot be changed by a student.';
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

drop trigger if exists protect_profile_role_trigger on public.profiles;
create trigger protect_profile_role_trigger
  before update on public.profiles
  for each row execute function private.protect_profile_role();

-- Protect immutable attempt keys, valid status transitions, and evaluation columns
-- Verified base constraints: status in ('in_progress', 'submitted', 'evaluated'),
-- teacher_marks numeric(6,2) >= 0, max_marks numeric(6,2) > 0.
create or replace function private.protect_attempt_evaluation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status not in ('in_progress', 'submitted', 'evaluated') then
    raise exception 'Invalid attempt status: %.', new.status;
  end if;

  if new.teacher_marks is not null and (new.teacher_marks < 0 or new.teacher_marks > new.max_marks) then
    raise exception 'Teacher marks must be between 0 and max_marks (%).', new.max_marks;
  end if;

  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id
       or new.student_id is distinct from old.student_id
       or new.practical_id is distinct from old.practical_id
       or new.attempt_number is distinct from old.attempt_number then
      raise exception 'Attempt identity and attempt number cannot be modified.';
    end if;

    if not (select private.is_teacher()) then
      -- Student allowed transitions: in_progress -> in_progress | submitted
      if old.status <> 'in_progress' or new.status not in ('in_progress', 'submitted') then
        raise exception 'Invalid status transition for student attempt.';
      end if;
      if new.teacher_marks is distinct from old.teacher_marks
         or new.teacher_feedback is distinct from old.teacher_feedback
         or new.evaluated_by is distinct from old.evaluated_by
         or new.evaluated_at is distinct from old.evaluated_at then
        raise exception 'Only authorized teachers or administrators can modify evaluation fields.';
      end if;
    else
      -- Teacher allowed transitions:
      --   in_progress -> in_progress (cannot evaluate before submission)
      --   submitted   -> submitted | evaluated
      --   evaluated   -> evaluated (cannot revert to submitted or in_progress)
      if new.evaluated_by is not null and new.evaluated_by <> (select auth.uid()) then
        raise exception 'Teachers cannot assign evaluation records to another evaluator.';
      end if;
      if old.status = 'in_progress' and new.status <> 'in_progress' then
        raise exception 'In-progress attempts must be submitted by the student before evaluation.';
      end if;
      if old.status = 'submitted' and new.status not in ('submitted', 'evaluated') then
        raise exception 'Teachers cannot revert a submitted attempt back to in_progress.';
      end if;
      if old.status = 'evaluated' and new.status <> 'evaluated' then
        raise exception 'Teachers cannot revert an evaluated attempt status.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_attempt_evaluation_trigger on public.practical_attempts;
create trigger protect_attempt_evaluation_trigger
  before update on public.practical_attempts
  for each row execute function private.protect_attempt_evaluation();

-- Protect immutable submission keys and lock edits once attempt is submitted/evaluated
create or replace function private.protect_submission_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id
       or new.attempt_id is distinct from old.attempt_id
       or new.student_id is distinct from old.student_id
       or new.practical_id is distinct from old.practical_id
       or new.activity_id is distinct from old.activity_id then
      raise exception 'Submission identity fields cannot be modified.';
    end if;

    if exists (
      select 1
      from public.practical_attempts a
      where a.id = old.attempt_id
        and a.status in ('submitted', 'evaluated')
    ) and not (select private.is_teacher()) then
      raise exception 'Submissions belonging to a submitted or evaluated attempt are locked.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_submission_identity_trigger on public.practical_submissions;
create trigger protect_submission_identity_trigger
  before update on public.practical_submissions
  for each row execute function private.protect_submission_identity();

-- Validate submission cross-table linkage against actual attempt & activity rows
create or replace function private.validate_submission_linkage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.practical_attempts a
    where a.id = new.attempt_id
      and a.student_id = new.student_id
      and a.practical_id = new.practical_id
  ) then
    raise exception 'Submission attempt_id, student_id, and practical_id do not match an existing attempt.';
  end if;

  if not exists (
    select 1
    from public.practical_activities act
    where act.id = new.activity_id
      and act.practical_id = new.practical_id
  ) then
    raise exception 'Submission activity_id does not belong to practical_id.';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_submission_linkage_trigger on public.practical_submissions;
create trigger validate_submission_linkage_trigger
  before insert or update on public.practical_submissions
  for each row execute function private.validate_submission_linkage();

-- Protect resubmission_permissions identity & attribution fields after creation
create or replace function private.protect_resubmission_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id
       or new.student_id is distinct from old.student_id
       or new.practical_id is distinct from old.practical_id
       or new.granted_by is distinct from old.granted_by
       or new.granted_at is distinct from old.granted_at then
      raise exception 'Resubmission permission identity and attribution fields cannot be modified.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_resubmission_identity_trigger on public.resubmission_permissions;
create trigger protect_resubmission_identity_trigger
  before update on public.resubmission_permissions
  for each row execute function private.protect_resubmission_identity();

-- Protect immutable teacher evaluation keys and evaluator identity
create or replace function private.protect_evaluation_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id
       or new.submission_id is distinct from old.submission_id
       or new.attempt_id is distinct from old.attempt_id
       or new.student_id is distinct from old.student_id then
      raise exception 'Evaluation linkage fields cannot be modified.';
    end if;
    if new.teacher_id is distinct from old.teacher_id then
      raise exception 'Only administrators may reassign an evaluator.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_evaluation_identity_trigger on public.teacher_evaluations;
create trigger protect_evaluation_identity_trigger
  before update on public.teacher_evaluations
  for each row execute function private.protect_evaluation_identity();

-- Lock submitted/evaluated attempts against student edits
create or replace function private.protect_locked_attempt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not (select private.is_teacher())
     and not (select private.is_admin()) then
    if old.status in ('submitted', 'evaluated') then
      raise exception 'Submitted or evaluated attempts are locked. Request teacher resubmission permission.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_locked_attempt_trigger on public.practical_attempts;
create trigger protect_locked_attempt_trigger
  before update on public.practical_attempts
  for each row execute function private.protect_locked_attempt();

-- Server-side attempt_number assignment + atomic resubmission consumption
-- Prevents client-side attempt_number=1 spoofing to bypass consumption.
create or replace function private.prepare_and_consume_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max_attempt integer;
begin
  -- Serialize concurrent attempt creation per (student_id, practical_id)
  perform pg_advisory_xact_lock(
    hashtext(new.student_id::text || ':' || new.practical_id)
  );

  select coalesce(max(a.attempt_number), 0)
  into v_max_attempt
  from public.practical_attempts a
  where a.student_id = new.student_id
    and a.practical_id = new.practical_id;

  new.attempt_number := v_max_attempt + 1;

  if new.attempt_number > 1 then
    update public.resubmission_permissions rp
    set is_enabled = false,
        consumed_at = now()
    where rp.student_id = new.student_id
      and rp.practical_id = new.practical_id
      and rp.is_enabled = true;

    if not found then
      raise exception 'Resubmission permission is required before starting another attempt.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists consume_resubmission_trigger on public.practical_attempts;
drop trigger if exists prepare_and_consume_attempt_trigger on public.practical_attempts;
create trigger prepare_and_consume_attempt_trigger
  before insert on public.practical_attempts
  for each row execute function private.prepare_and_consume_attempt();

-- ----------------------------------------------------------------------------
-- 10. Row Level Security (RLS), Legacy Policy Cleanup & Least-Privilege Grants
--     Explicitly drops all 15 known broad legacy policies from the live
--     inventory so no permissive policy can OR-bypass the scoped rules below.
-- ----------------------------------------------------------------------------
alter table public.batches enable row level security;
alter table public.teacher_batches enable row level security;
alter table public.student_batches enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.resubmission_permissions enable row level security;

revoke all on public.batches, public.teacher_batches, public.student_batches,
  public.student_enrollments, public.resubmission_permissions from anon;

grant select, insert, update, delete on public.batches to authenticated;
grant select, insert, update, delete on public.teacher_batches to authenticated;
grant select, insert, update, delete on public.student_batches to authenticated;
grant select, insert, update, delete on public.student_enrollments to authenticated;
grant select, insert, update on public.resubmission_permissions to authenticated;
grant insert, delete on public.practicals to authenticated;

-- PROFILES
drop policy if exists "profiles_select_own_or_teacher" on public.profiles;
drop policy if exists "profiles_select_scoped" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_update_own_or_coordinator" on public.profiles;
drop policy if exists "profiles_update_own_or_admin" on public.profiles;

create policy "profiles_select_scoped"
  on public.profiles for select
  to authenticated
  using (
    (select auth.uid()) = id
    or (select private.is_admin())
    or (select private.teacher_owns_student(id))
    or (role = 'teacher' and (select private.student_assigned_teacher(id)))
  );

create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()))
  with check ((select auth.uid()) = id or (select private.is_admin()));

-- PRACTICALS & PRACTICAL_ACTIVITIES (Admin-only write/delete; authenticated read)
drop policy if exists "practicals_select_authenticated" on public.practicals;
drop policy if exists "practicals_update_teacher" on public.practicals;
drop policy if exists "practicals_manage_admin_or_teacher" on public.practicals;
drop policy if exists "practicals_insert_admin" on public.practicals;
drop policy if exists "practicals_update_admin" on public.practicals;
drop policy if exists "practicals_delete_admin" on public.practicals;
drop policy if exists "practical_activities_select_authenticated" on public.practical_activities;

create policy "practicals_select_authenticated"
  on public.practicals for select
  to authenticated
  using (
    is_active = true
    or (select private.is_teacher())
    or (select private.is_admin())
  );

create policy "practicals_insert_admin"
  on public.practicals for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "practicals_update_admin"
  on public.practicals for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "practicals_delete_admin"
  on public.practicals for delete
  to authenticated
  using ((select private.is_admin()));

create policy "practical_activities_select_authenticated"
  on public.practical_activities for select
  to authenticated
  using (
    exists (
      select 1 from public.practicals p
      where p.id = public.practical_activities.practical_id
        and (p.is_active = true or (select private.is_teacher()) or (select private.is_admin()))
    )
  );

-- BATCHES (explicit table alias `batches.id`)
drop policy if exists "batches_select_scoped" on public.batches;
drop policy if exists "batches_manage_coordinator" on public.batches;
drop policy if exists "batches_manage_admin" on public.batches;

create policy "batches_select_scoped"
  on public.batches for select
  to authenticated
  using (
    (select private.is_admin())
    or (
      public.batches.is_active = true
      and (select private.is_teacher())
      and exists (
        select 1 from public.teacher_batches tb
        where tb.batch_id = public.batches.id
          and tb.teacher_id = (select auth.uid())
      )
    )
    or (
      public.batches.is_active = true
      and exists (
        select 1 from public.student_batches sb
        where sb.batch_id = public.batches.id
          and sb.student_id = (select auth.uid())
      )
    )
  );

create policy "batches_manage_admin"
  on public.batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- TEACHER_BATCHES (explicit `public.teacher_batches.batch_id`)
drop policy if exists "teacher_batches_select_scoped" on public.teacher_batches;
drop policy if exists "teacher_batches_manage_coordinator" on public.teacher_batches;
drop policy if exists "teacher_batches_manage_admin" on public.teacher_batches;

create policy "teacher_batches_select_scoped"
  on public.teacher_batches for select
  to authenticated
  using (
    (select private.is_admin())
    or (
      teacher_id = (select auth.uid())
      and (select private.is_teacher())
      and exists (
        select 1 from public.batches b
        where b.id = public.teacher_batches.batch_id
          and b.is_active = true
      )
    )
    or exists (
      select 1 from public.student_batches sb
      join public.batches b on b.id = sb.batch_id
      where sb.batch_id = public.teacher_batches.batch_id
        and sb.student_id = (select auth.uid())
        and b.is_active = true
    )
  );

create policy "teacher_batches_manage_admin"
  on public.teacher_batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- STUDENT_BATCHES (explicit `public.student_batches.batch_id`)
drop policy if exists "student_batches_select_scoped" on public.student_batches;
drop policy if exists "student_batches_manage_coordinator" on public.student_batches;
drop policy if exists "student_batches_manage_admin" on public.student_batches;

create policy "student_batches_select_scoped"
  on public.student_batches for select
  to authenticated
  using (
    (select private.is_admin())
    or student_id = (select auth.uid())
    or (
      (select private.is_teacher())
      and exists (
        select 1 from public.teacher_batches tb
        join public.batches b on b.id = tb.batch_id
        where tb.batch_id = public.student_batches.batch_id
          and tb.teacher_id = (select auth.uid())
          and b.is_active = true
      )
    )
  );

create policy "student_batches_manage_admin"
  on public.student_batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- STUDENT_ENROLLMENTS (explicit `public.student_enrollments.batch_id`)
drop policy if exists "enrollments_select_admin_or_batch_teacher" on public.student_enrollments;
drop policy if exists "enrollments_manage_admin" on public.student_enrollments;

create policy "enrollments_select_admin_or_batch_teacher"
  on public.student_enrollments for select
  to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_teacher())
      and exists (
        select 1 from public.teacher_batches tb
        join public.batches b on b.id = tb.batch_id
        where tb.batch_id = public.student_enrollments.batch_id
          and tb.teacher_id = (select auth.uid())
          and b.is_active = true
      )
    )
  );

create policy "enrollments_manage_admin"
  on public.student_enrollments for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- PRACTICAL_ATTEMPTS
drop policy if exists "attempts_select_own_or_teacher" on public.practical_attempts;
drop policy if exists "attempts_insert_student_own" on public.practical_attempts;
drop policy if exists "attempts_update_own_or_teacher" on public.practical_attempts;
drop policy if exists "attempts_select_scoped" on public.practical_attempts;
drop policy if exists "attempts_insert_student_locked" on public.practical_attempts;
drop policy if exists "attempts_update_scoped" on public.practical_attempts;

create policy "attempts_select_scoped"
  on public.practical_attempts for select
  to authenticated
  using (
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

create policy "attempts_insert_student_locked"
  on public.practical_attempts for insert
  to authenticated
  with check (
    (select private.student_can_create_attempt(student_id, practical_id))
    and status in ('in_progress', 'submitted')
    and teacher_marks is null
    and teacher_feedback is null
    and evaluated_by is null
    and evaluated_at is null
  );

create policy "attempts_update_scoped"
  on public.practical_attempts for update
  to authenticated
  using (
    (
      (select auth.uid()) = student_id
      and exists (
        select 1 from public.profiles sp
        where sp.id = (select auth.uid()) and sp.is_active = true
      )
    )
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  )
  with check (
    (
      (select auth.uid()) = student_id
      and status in ('in_progress', 'submitted')
      and exists (
        select 1 from public.profiles sp
        where sp.id = (select auth.uid()) and sp.is_active = true
      )
    )
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

-- PRACTICAL_SUBMISSIONS (block inserts/updates once attempt is locked)
drop policy if exists "submissions_select_own_or_teacher" on public.practical_submissions;
drop policy if exists "submissions_insert_student_own" on public.practical_submissions;
drop policy if exists "submissions_update_student_own" on public.practical_submissions;
drop policy if exists "submissions_select_scoped" on public.practical_submissions;
drop policy if exists "submissions_insert_student_unlocked" on public.practical_submissions;
drop policy if exists "submissions_update_student_unlocked" on public.practical_submissions;

create policy "submissions_select_scoped"
  on public.practical_submissions for select
  to authenticated
  using (
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

create policy "submissions_insert_student_unlocked"
  on public.practical_submissions for insert
  to authenticated
  with check (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.profiles sp
      where sp.id = (select auth.uid()) and sp.is_active = true
    )
    and exists (
      select 1 from public.practical_attempts a
      where a.id = public.practical_submissions.attempt_id
        and a.student_id = (select auth.uid())
        and a.status = 'in_progress'
    )
  );

create policy "submissions_update_student_unlocked"
  on public.practical_submissions for update
  to authenticated
  using (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.profiles sp
      where sp.id = (select auth.uid()) and sp.is_active = true
    )
    and exists (
      select 1 from public.practical_attempts a
      where a.id = public.practical_submissions.attempt_id
        and a.student_id = (select auth.uid())
        and a.status = 'in_progress'
    )
  )
  with check (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.profiles sp
      where sp.id = (select auth.uid()) and sp.is_active = true
    )
    and exists (
      select 1 from public.practical_attempts a
      where a.id = public.practical_submissions.attempt_id
        and a.student_id = (select auth.uid())
        and a.status = 'in_progress'
    )
  );

-- TEACHER_EVALUATIONS (cross-table integrity + batch-scoped teacher access)
drop policy if exists "evaluations_select_published_own_or_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_insert_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_update_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_delete_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_select_scoped" on public.teacher_evaluations;
drop policy if exists "evaluations_insert_scoped_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_update_scoped_teacher" on public.teacher_evaluations;
drop policy if exists "evaluations_delete_scoped_teacher" on public.teacher_evaluations;

create policy "evaluations_select_scoped"
  on public.teacher_evaluations for select
  to authenticated
  using (
    ((select auth.uid()) = student_id and is_published = true)
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

create policy "evaluations_insert_scoped_teacher"
  on public.teacher_evaluations for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and exists (
      select 1 from public.practical_submissions ps
      where ps.id = public.teacher_evaluations.submission_id
        and ps.attempt_id = public.teacher_evaluations.attempt_id
        and ps.student_id = public.teacher_evaluations.student_id
    )
    and (
      (select private.is_admin())
      or (select private.teacher_owns_student(student_id))
    )
  );

create policy "evaluations_update_scoped_teacher"
  on public.teacher_evaluations for update
  to authenticated
  using (
    (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  )
  with check (
    exists (
      select 1 from public.practical_submissions ps
      where ps.id = public.teacher_evaluations.submission_id
        and ps.attempt_id = public.teacher_evaluations.attempt_id
        and ps.student_id = public.teacher_evaluations.student_id
    )
    and (
      (select private.is_admin())
      or (
        teacher_id = (select auth.uid())
        and (select private.teacher_owns_student(student_id))
      )
    )
  );

create policy "evaluations_delete_admin"
  on public.teacher_evaluations for delete
  to authenticated
  using ((select private.is_admin()));

-- RESUBMISSION_PERMISSIONS
drop policy if exists "resubmissions_select_scoped" on public.resubmission_permissions;
drop policy if exists "resubmissions_insert_teacher" on public.resubmission_permissions;
drop policy if exists "resubmissions_update_teacher" on public.resubmission_permissions;

create policy "resubmissions_select_scoped"
  on public.resubmission_permissions for select
  to authenticated
  using (
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

create policy "resubmissions_insert_teacher"
  on public.resubmission_permissions for insert
  to authenticated
  with check (
    granted_by = (select auth.uid())
    and (
      (select private.is_admin())
      or (select private.teacher_owns_student(student_id))
    )
  );

create policy "resubmissions_update_teacher"
  on public.resubmission_permissions for update
  to authenticated
  using (
    (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  )
  with check (
    granted_by = (select auth.uid())
    and (
      (select private.is_admin())
      or (select private.teacher_owns_student(student_id))
    )
  );

commit;

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
