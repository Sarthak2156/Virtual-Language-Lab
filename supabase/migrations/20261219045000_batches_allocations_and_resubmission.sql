-- ============================================================================
-- Migration: Admin Role, Teacher-Batch Allocation, Student Pre-Enrollment
--            (CSV & Manual), Automatic Batch Inheritance, Submission Locking
--            & Controlled Resubmission (Preserves all existing data)
-- ============================================================================

-- 1. Extend public.profiles role constraint & safe status/designation columns
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check check (role in ('student', 'teacher', 'admin')),
  add column if not exists designation text,
  add column if not exists is_active boolean not null default true;

-- 2. Batches table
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

-- 3. Teacher-Batch allocation table (supports multiple teachers & multiple batches)
create table if not exists public.teacher_batches (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  subject_code text,
  created_at timestamptz not null default now(),
  unique (teacher_id, batch_id)
);

create index if not exists teacher_batches_teacher_idx on public.teacher_batches (teacher_id);
create index if not exists teacher_batches_batch_idx on public.teacher_batches (batch_id);

-- 4. Student-Batch membership table (keeps public.profiles free of batch_id)
create table if not exists public.student_batches (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_batches_student_idx on public.student_batches (student_id);
create index if not exists student_batches_batch_idx on public.student_batches (batch_id);

-- 5. Student Pre-Enrollment Records (CSV & Manual Entry before Auth Signup)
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

create index if not exists student_enrollments_batch_idx on public.student_enrollments (batch_id);
create index if not exists student_enrollments_email_idx on public.student_enrollments (lower(email));
create index if not exists student_enrollments_number_idx on public.student_enrollments (upper(enrollment_number));

-- 6. Resubmission permissions table (teacher/admin-controlled per student + practical)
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

-- Updated_at triggers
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

-- ============================================================================
-- 7. Security Helper Functions in non-exposed private schema
-- ============================================================================

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
      and is_active = true
  );
$$;

revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('teacher', 'admin')
      and is_active = true
  );
$$;

revoke execute on function private.is_teacher() from public, anon;
grant execute on function private.is_teacher() to authenticated;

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
    where sb.student_id = target_student_id
      and tb.teacher_id = (select auth.uid())
  );
$$;

revoke execute on function private.teacher_owns_student(uuid) from public, anon;
grant execute on function private.teacher_owns_student(uuid) to authenticated;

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
    where sb.student_id = (select auth.uid())
      and tb.teacher_id = target_teacher_id
  );
$$;

revoke execute on function private.student_assigned_teacher(uuid) from public, anon;
grant execute on function private.student_assigned_teacher(uuid) to authenticated;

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

-- ============================================================================
-- 8. Enrollment Linking, Automatic Batch Inheritance & Anti-Tampering Triggers
-- ============================================================================

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_roll text := nullif(trim(new.raw_user_meta_data ->> 'roll_number'), '');
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), '');
  v_dept text := nullif(trim(new.raw_user_meta_data ->> 'department'), '');
  v_sem text := nullif(trim(new.raw_user_meta_data ->> 'semester'), '');
  v_enrollment record;
begin
  -- Prevent claiming an existing enrollment record belonging to a different email or already linked
  if v_roll is not null then
    select * into v_enrollment
    from public.student_enrollments
    where upper(enrollment_number) = upper(v_roll)
    limit 1;

    if found then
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

  -- Fallback: check pre-enrollment by email if roll_number was not matched
  if v_enrollment is null and v_email <> '' then
    select * into v_enrollment
    from public.student_enrollments
    where lower(email) = v_email
      and linked_profile_id is null
      and status = 'pending'
    limit 1;
  end if;

  -- Always force role = 'student' on public signup
  insert into public.profiles (
    id,
    email,
    full_name,
    role,
    roll_number,
    department,
    semester
  )
  values (
    new.id,
    v_email,
    coalesce(nullif(v_name, ''), v_enrollment.full_name, ''),
    'student',
    coalesce(v_enrollment.enrollment_number, v_roll),
    coalesce(v_enrollment.branch, v_dept),
    coalesce(v_enrollment.semester, v_sem)
  );

  -- Link pre-enrollment record and inherit batch allocation automatically
  if v_enrollment.id is not null then
    update public.student_enrollments
    set linked_profile_id = new.id,
        status = 'registered'
    where id = v_enrollment.id;

    if v_enrollment.batch_id is not null then
      insert into public.student_batches (student_id, batch_id, assigned_by)
      values (new.id, v_enrollment.batch_id, v_enrollment.created_by)
      on conflict (student_id) do update
        set batch_id = excluded.batch_id;
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.role is distinct from old.role then
      raise exception 'Role changes are restricted to authorized administrators.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Account activation status can only be changed by an administrator.';
    end if;
    if new.id is distinct from old.id then
      raise exception 'Profile id cannot be modified.';
    end if;
    if old.role = 'student'
       and old.roll_number is not null
       and new.roll_number is distinct from old.roll_number then
      raise exception 'Enrollment/Roll number cannot be changed once assigned.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.protect_locked_attempt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_teacher()) then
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

create or replace function private.consume_resubmission_on_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.attempt_number > 1 then
    update public.resubmission_permissions
    set is_enabled = false,
        consumed_at = now()
    where student_id = new.student_id
      and practical_id = new.practical_id
      and is_enabled = true;
  end if;
  return new;
end;
$$;

drop trigger if exists consume_resubmission_trigger on public.practical_attempts;
create trigger consume_resubmission_trigger
  after insert on public.practical_attempts
  for each row execute function private.consume_resubmission_on_attempt();

-- ============================================================================
-- 9. Row Level Security (RLS) — Admin, Teacher (Batch-Scoped), Student
-- ============================================================================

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

create policy "profiles_select_scoped"
  on public.profiles for select
  to authenticated
  using (
    (select auth.uid()) = id
    or (select private.is_admin())
    or (select private.teacher_owns_student(id))
    or (role = 'teacher' and (select private.student_assigned_teacher(id)))
  );

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()))
  with check ((select auth.uid()) = id or (select private.is_admin()));

-- PRACTICALS (Admin manages; teachers update rubrics)
drop policy if exists "practicals_select_authenticated" on public.practicals;
drop policy if exists "practicals_update_teacher" on public.practicals;
drop policy if exists "practicals_manage_admin_or_teacher" on public.practicals;
drop policy if exists "practicals_insert_admin" on public.practicals;

create policy "practicals_select_authenticated"
  on public.practicals for select
  to authenticated
  using (is_active = true or (select private.is_teacher()));

create policy "practicals_manage_admin_or_teacher"
  on public.practicals for update
  to authenticated
  using ((select private.is_teacher()))
  with check ((select private.is_teacher()));

create policy "practicals_insert_admin"
  on public.practicals for insert
  to authenticated
  with check ((select private.is_admin()));

-- BATCHES
drop policy if exists "batches_select_scoped" on public.batches;
drop policy if exists "batches_manage_coordinator" on public.batches;
drop policy if exists "batches_manage_admin" on public.batches;

create policy "batches_select_scoped"
  on public.batches for select
  to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.teacher_batches tb
      where tb.batch_id = id and tb.teacher_id = (select auth.uid())
    )
    or exists (
      select 1 from public.student_batches sb
      where sb.batch_id = id and sb.student_id = (select auth.uid())
    )
  );

create policy "batches_manage_admin"
  on public.batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- TEACHER_BATCHES
drop policy if exists "teacher_batches_select_scoped" on public.teacher_batches;
drop policy if exists "teacher_batches_manage_coordinator" on public.teacher_batches;
drop policy if exists "teacher_batches_manage_admin" on public.teacher_batches;

create policy "teacher_batches_select_scoped"
  on public.teacher_batches for select
  to authenticated
  using (
    (select private.is_admin())
    or teacher_id = (select auth.uid())
    or exists (
      select 1 from public.student_batches sb
      where sb.batch_id = batch_id and sb.student_id = (select auth.uid())
    )
  );

create policy "teacher_batches_manage_admin"
  on public.teacher_batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- STUDENT_BATCHES
drop policy if exists "student_batches_select_scoped" on public.student_batches;
drop policy if exists "student_batches_manage_coordinator" on public.student_batches;
drop policy if exists "student_batches_manage_admin" on public.student_batches;

create policy "student_batches_select_scoped"
  on public.student_batches for select
  to authenticated
  using (
    (select private.is_admin())
    or student_id = (select auth.uid())
    or exists (
      select 1 from public.teacher_batches tb
      where tb.batch_id = batch_id and tb.teacher_id = (select auth.uid())
    )
  );

create policy "student_batches_manage_admin"
  on public.student_batches for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- STUDENT_ENROLLMENTS (Admin manages; teachers can read enrollments for their allocated batches)
drop policy if exists "enrollments_select_admin_or_batch_teacher" on public.student_enrollments;
drop policy if exists "enrollments_manage_admin" on public.student_enrollments;

create policy "enrollments_select_admin_or_batch_teacher"
  on public.student_enrollments for select
  to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.teacher_batches tb
      where tb.batch_id = batch_id and tb.teacher_id = (select auth.uid())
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
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  )
  with check (
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

-- PRACTICAL_SUBMISSIONS
drop policy if exists "submissions_select_own_or_teacher" on public.practical_submissions;
drop policy if exists "submissions_update_student_own" on public.practical_submissions;
drop policy if exists "submissions_select_scoped" on public.practical_submissions;
drop policy if exists "submissions_update_student_unlocked" on public.practical_submissions;

create policy "submissions_select_scoped"
  on public.practical_submissions for select
  to authenticated
  using (
    (select auth.uid()) = student_id
    or (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

create policy "submissions_update_student_unlocked"
  on public.practical_submissions for update
  to authenticated
  using (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.practical_attempts a
      where a.id = attempt_id and a.status = 'in_progress'
    )
  )
  with check (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.practical_attempts a
      where a.id = attempt_id and a.status = 'in_progress'
    )
  );

-- TEACHER_EVALUATIONS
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
    (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

-- Refresh PostgREST schema cache so new tables and columns are immediately visible
notify pgrst, 'reload schema';

create policy "evaluations_delete_scoped_teacher"
  on public.teacher_evaluations for delete
  to authenticated
  using (
    (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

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
    (select private.is_admin())
    or (select private.teacher_owns_student(student_id))
  );

-- Refresh PostgREST schema cache so new tables and columns are immediately visible
notify pgrst, 'reload schema';
