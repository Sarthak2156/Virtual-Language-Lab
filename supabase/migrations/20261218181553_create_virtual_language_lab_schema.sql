-- Non-exposed private schema for helper & trigger functions
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 1. User Profiles & Student Details
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'student' check (role in ('student', 'teacher')),
  roll_number text unique,
  department text,
  semester text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles (role);
create index profiles_email_idx on public.profiles (email);

-- 2. Practicals Catalogue
create table public.practicals (
  id text primary key,
  practical_number integer not null,
  subject_code text not null,
  subject_name text not null,
  title text not null,
  description text not null,
  evaluation_type text not null check (evaluation_type in ('automatic', 'teacher_rubric', 'hybrid')),
  max_marks numeric(6,2) not null default 20 check (max_marks > 0),
  rubric_config jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Practical Activities / Questions
create table public.practical_activities (
  id text primary key,
  practical_id text not null references public.practicals(id) on delete cascade,
  activity_type text not null,
  sort_order integer not null,
  title text not null,
  prompt text not null,
  config jsonb not null default '{}'::jsonb,
  max_marks numeric(6,2) not null default 1 check (max_marks >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index practical_activities_practical_sort_idx
  on public.practical_activities (practical_id, sort_order);

-- 4. Student Practical Attempts & Results
create table public.practical_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  practical_id text not null references public.practicals(id) on delete restrict,
  attempt_number integer not null default 1 check (attempt_number >= 1),
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'evaluated')),
  current_stage text not null default 'intro',
  current_question_index integer not null default 0 check (current_question_index >= 0),
  auto_score numeric(6,2) not null default 0 check (auto_score >= 0),
  auto_max_score numeric(6,2) not null default 0 check (auto_max_score >= 0),
  teacher_marks numeric(6,2) check (teacher_marks >= 0),
  max_marks numeric(6,2) not null default 20 check (max_marks > 0),
  percentage numeric(5,2) not null default 0 check (percentage >= 0 and percentage <= 100),
  teacher_feedback text,
  evaluated_by uuid references public.profiles(id) on delete set null,
  submitted_at timestamptz,
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, practical_id, attempt_number)
);

create index practical_attempts_student_idx on public.practical_attempts (student_id);
create index practical_attempts_practical_idx on public.practical_attempts (practical_id);
create index practical_attempts_evaluated_by_idx on public.practical_attempts (evaluated_by);
create index practical_attempts_status_idx on public.practical_attempts (status);

-- 5. Student Answers & Submissions (Objective Answers + Email Drafts)
create table public.practical_submissions (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.practical_attempts(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  practical_id text not null references public.practicals(id) on delete restrict,
  activity_id text not null references public.practical_activities(id) on delete restrict,
  submission_type text not null check (submission_type in ('objective_answer', 'email_draft')),
  response_data jsonb not null default '{}'::jsonb,
  is_correct boolean,
  auto_score numeric(6,2) not null default 0 check (auto_score >= 0),
  is_submitted boolean not null default false,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attempt_id, activity_id)
);

create index practical_submissions_attempt_idx on public.practical_submissions (attempt_id);
create index practical_submissions_student_idx on public.practical_submissions (student_id);
create index practical_submissions_practical_idx on public.practical_submissions (practical_id);
create index practical_submissions_activity_idx on public.practical_submissions (activity_id);

-- 6. Teacher Evaluations (Per-Email Rubric Marks & Feedback)
create table public.teacher_evaluations (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.practical_submissions(id) on delete cascade,
  attempt_id uuid not null references public.practical_attempts(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  rubric_scores jsonb not null default '[]'::jsonb,
  marks_awarded numeric(6,2) not null check (marks_awarded >= 0),
  max_marks numeric(6,2) not null default 5 check (max_marks > 0),
  feedback text not null default '',
  is_published boolean not null default false,
  evaluated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index teacher_evaluations_submission_idx on public.teacher_evaluations (submission_id);
create index teacher_evaluations_attempt_idx on public.teacher_evaluations (attempt_id);
create index teacher_evaluations_student_idx on public.teacher_evaluations (student_id);
create index teacher_evaluations_teacher_idx on public.teacher_evaluations (teacher_id);

-- Private helper functions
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
      and role = 'teacher'
  );
$$;

revoke execute on function private.is_teacher() from public, anon;
grant execute on function private.is_teacher() to authenticated;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Force 'student' role on every public signup; teacher provisioning is admin-only
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    'student',
    nullif(trim(new.raw_user_meta_data ->> 'roll_number'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'department'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'semester'), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Prevent client-side role escalation on profiles
create or replace function private.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if new.role is distinct from old.role then
      raise exception 'Role changes are restricted to administrative provisioning.';
    end if;
    if new.id is distinct from old.id then
      raise exception 'Profile id cannot be modified.';
    end if;
  end if;
  return new;
end;
$$;

create trigger protect_profile_role_trigger
  before update on public.profiles
  for each row execute function private.protect_profile_role();

-- Prevent students from modifying teacher evaluation fields on practical_attempts
create or replace function private.protect_attempt_evaluation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_teacher()) then
    if new.teacher_marks is distinct from old.teacher_marks
       or new.teacher_feedback is distinct from old.teacher_feedback
       or new.evaluated_by is distinct from old.evaluated_by
       or new.evaluated_at is distinct from old.evaluated_at
       or new.status = 'evaluated' then
      raise exception 'Only authorized teachers may evaluate attempts.';
    end if;
  end if;
  return new;
end;
$$;

create trigger protect_attempt_evaluation_trigger
  before update on public.practical_attempts
  for each row execute function private.protect_attempt_evaluation();

-- Updated_at triggers
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger practicals_set_updated_at
  before update on public.practicals
  for each row execute function private.set_updated_at();

create trigger practical_activities_set_updated_at
  before update on public.practical_activities
  for each row execute function private.set_updated_at();

create trigger practical_attempts_set_updated_at
  before update on public.practical_attempts
  for each row execute function private.set_updated_at();

create trigger practical_submissions_set_updated_at
  before update on public.practical_submissions
  for each row execute function private.set_updated_at();

create trigger teacher_evaluations_set_updated_at
  before update on public.teacher_evaluations
  for each row execute function private.set_updated_at();

-- Enable Row Level Security on all public tables
alter table public.profiles enable row level security;
alter table public.practicals enable row level security;
alter table public.practical_activities enable row level security;
alter table public.practical_attempts enable row level security;
alter table public.practical_submissions enable row level security;
alter table public.teacher_evaluations enable row level security;

-- Lock down anon access and grant explicit authenticated privileges
revoke all on public.profiles, public.practicals, public.practical_activities,
  public.practical_attempts, public.practical_submissions, public.teacher_evaluations from anon;

grant select, update on public.profiles to authenticated;
grant select, update on public.practicals to authenticated;
grant select on public.practical_activities to authenticated;
grant select, insert, update on public.practical_attempts to authenticated;
grant select, insert, update on public.practical_submissions to authenticated;
grant select, insert, update, delete on public.teacher_evaluations to authenticated;

-- RLS Policies: profiles
create policy "profiles_select_own_or_teacher"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or (select private.is_teacher()));

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- RLS Policies: practicals & practical_activities
create policy "practicals_select_authenticated"
  on public.practicals for select
  to authenticated
  using (is_active = true or (select private.is_teacher()));

create policy "practicals_update_teacher"
  on public.practicals for update
  to authenticated
  using ((select private.is_teacher()))
  with check ((select private.is_teacher()));

create policy "practical_activities_select_authenticated"
  on public.practical_activities for select
  to authenticated
  using (
    exists (
      select 1 from public.practicals p
      where p.id = practical_id and (p.is_active = true or (select private.is_teacher()))
    )
  );

-- RLS Policies: practical_attempts
create policy "attempts_select_own_or_teacher"
  on public.practical_attempts for select
  to authenticated
  using ((select auth.uid()) = student_id or (select private.is_teacher()));

create policy "attempts_insert_student_own"
  on public.practical_attempts for insert
  to authenticated
  with check (
    (select auth.uid()) = student_id
    and status in ('in_progress', 'submitted')
    and teacher_marks is null
    and teacher_feedback is null
    and evaluated_by is null
    and evaluated_at is null
  );

create policy "attempts_update_own_or_teacher"
  on public.practical_attempts for update
  to authenticated
  using ((select auth.uid()) = student_id or (select private.is_teacher()))
  with check ((select auth.uid()) = student_id or (select private.is_teacher()));

-- RLS Policies: practical_submissions
create policy "submissions_select_own_or_teacher"
  on public.practical_submissions for select
  to authenticated
  using ((select auth.uid()) = student_id or (select private.is_teacher()));

create policy "submissions_insert_student_own"
  on public.practical_submissions for insert
  to authenticated
  with check (
    (select auth.uid()) = student_id
    and exists (
      select 1 from public.practical_attempts a
      where a.id = attempt_id and a.student_id = (select auth.uid())
    )
  );

create policy "submissions_update_student_own"
  on public.practical_submissions for update
  to authenticated
  using ((select auth.uid()) = student_id)
  with check ((select auth.uid()) = student_id);

-- RLS Policies: teacher_evaluations
create policy "evaluations_select_published_own_or_teacher"
  on public.teacher_evaluations for select
  to authenticated
  using (
    ((select auth.uid()) = student_id and is_published = true)
    or (select private.is_teacher())
  );

create policy "evaluations_insert_teacher"
  on public.teacher_evaluations for insert
  to authenticated
  with check ((select private.is_teacher()) and teacher_id = (select auth.uid()));

create policy "evaluations_update_teacher"
  on public.teacher_evaluations for update
  to authenticated
  using ((select private.is_teacher()))
  with check ((select private.is_teacher()));

create policy "evaluations_delete_teacher"
  on public.teacher_evaluations for delete
  to authenticated
  using ((select private.is_teacher()));
