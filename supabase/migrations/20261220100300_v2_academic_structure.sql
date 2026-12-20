-- ============================================================================
-- Migration 003: Academic years, batches, subjects, memberships & allocations
-- ============================================================================

begin;

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (length(trim(label)) > 0),
  starts_on date,
  ends_on date,
  is_current boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_years_date_order check (
    starts_on is null or ends_on is null or ends_on >= starts_on
  )
);

create unique index academic_years_single_current_uidx
  on public.academic_years ((true))
  where is_current = true;

create trigger academic_years_set_updated_at
  before update on public.academic_years
  for each row execute function private.set_updated_at();

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  department text not null check (length(trim(department)) > 0),
  semester integer not null check (semester between 1 and 8),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint batches_unique_cohort unique (academic_year_id, department, semester, name)
);

create index batches_active_idx on public.batches (is_active, academic_year_id);

create trigger batches_set_updated_at
  before update on public.batches
  for each row execute function private.set_updated_at();

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  department text,
  semester integer not null check (semester between 1 and 8),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index subjects_code_ci_uidx on public.subjects (upper(trim(code)));

create trigger subjects_set_updated_at
  before update on public.subjects
  for each row execute function private.set_updated_at();

-- Student batch memberships: EXACTLY ONE active batch per student (history preserved)
create table public.student_batch_memberships (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  is_active boolean not null default true,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  assigned_by uuid references public.profiles(id) on delete set null,
  transfer_reason text,
  created_at timestamptz not null default now(),
  constraint sbm_active_left_consistency check (
    (is_active = true and left_at is null)
    or (is_active = false and left_at is not null)
  )
);

create unique index sbm_one_active_per_student_uidx
  on public.student_batch_memberships (student_id)
  where is_active = true;

create index sbm_batch_active_idx
  on public.student_batch_memberships (batch_id, is_active);

-- Teacher batch + subject assignments: EXACTLY ONE active teacher per (batch, subject)
-- A teacher may hold unlimited batches and unlimited subjects.
create table public.teacher_subject_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  is_active boolean not null default true,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint tsa_active_ended_consistency check (
    (is_active = true and ended_at is null)
    or (is_active = false and ended_at is not null)
  )
);

create unique index tsa_one_active_per_batch_subject_uidx
  on public.teacher_subject_assignments (batch_id, subject_id)
  where is_active = true;

create index tsa_teacher_active_idx
  on public.teacher_subject_assignments (teacher_id, is_active);

-- Validate role integrity on membership & assignment inserts
create or replace function private.validate_membership_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles where id = new.student_id;
  if v_role is distinct from 'student' then
    raise exception 'Only student accounts can hold batch memberships.';
  end if;
  return new;
end;
$$;

create trigger sbm_validate_student_role
  before insert or update of student_id on public.student_batch_memberships
  for each row execute function private.validate_membership_role();

create or replace function private.validate_assignment_teacher_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  select role into v_role from public.profiles where id = new.teacher_id;
  if v_role is distinct from 'teacher' then
    raise exception 'Only teacher accounts can be assigned to batch + subject allocations.';
  end if;
  return new;
end;
$$;

create trigger tsa_validate_teacher_role
  before insert or update of teacher_id on public.teacher_subject_assignments
  for each row execute function private.validate_assignment_teacher_role();

commit;
