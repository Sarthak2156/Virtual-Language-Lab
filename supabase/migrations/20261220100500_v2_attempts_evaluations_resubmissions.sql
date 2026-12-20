-- ============================================================================
-- Migration 005: Attempts, responses, evaluations, rubric scores & resubmissions
-- ============================================================================

begin;

create table public.resubmission_permissions (
  id uuid primary key default gen_random_uuid(),
  practical_assignment_id uuid not null references public.practical_assignments(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  granted_by uuid not null references public.profiles(id) on delete restrict,
  reason text not null default '',
  granted_at timestamptz not null default now(),
  consumed_at timestamptz,
  consumed_by_attempt_id uuid,
  is_revoked boolean not null default false,
  constraint resub_consumed_revoked_exclusive check (
    not (consumed_at is not null and is_revoked = true)
  )
);

create unique index resub_one_active_per_student_assignment_uidx
  on public.resubmission_permissions (practical_assignment_id, student_id)
  where consumed_at is null and is_revoked = false;

create table public.student_attempts (
  id uuid primary key default gen_random_uuid(),
  practical_assignment_id uuid not null references public.practical_assignments(id) on delete restrict,
  practical_version_id uuid not null references public.practical_versions(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  batch_id_snapshot uuid not null references public.batches(id) on delete restrict,
  attempt_number integer not null check (attempt_number > 0),
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'evaluated')),
  is_late boolean not null default false,
  auto_score numeric(6, 2),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  resubmission_permission_id uuid references public.resubmission_permissions(id) on delete restrict,
  updated_at timestamptz not null default now(),
  constraint sa_unique_attempt_number unique (practical_assignment_id, student_id, attempt_number),
  constraint sa_submitted_at_check check (
    (status = 'in_progress' and submitted_at is null)
    or (status in ('submitted', 'evaluated') and submitted_at is not null)
  )
);

create unique index sa_one_in_progress_per_student_assignment_uidx
  on public.student_attempts (practical_assignment_id, student_id)
  where status = 'in_progress';

create index sa_student_status_idx on public.student_attempts (student_id, status);
create index sa_assignment_status_idx on public.student_attempts (practical_assignment_id, status);

alter table public.resubmission_permissions
  add constraint resub_consumed_by_attempt_fk
  foreign key (consumed_by_attempt_id) references public.student_attempts(id) on delete restrict;

create trigger sa_set_updated_at
  before update on public.student_attempts
  for each row execute function private.set_updated_at();

create table public.attempt_responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.student_attempts(id) on delete cascade,
  activity_id uuid not null references public.practical_activities(id) on delete restrict,
  response_json jsonb not null default '{}'::jsonb,
  is_correct boolean,
  auto_marks numeric(6, 2),
  updated_at timestamptz not null default now(),
  constraint ar_unique_attempt_activity unique (attempt_id, activity_id)
);

create index ar_attempt_idx on public.attempt_responses (attempt_id);

create trigger ar_set_updated_at
  before update on public.attempt_responses
  for each row execute function private.set_updated_at();

-- Ensure attempt_responses.activity_id belongs to the attempt's pinned practical_version
create or replace function private.validate_attempt_response()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_attempt_ver uuid;
  v_attempt_status text;
  v_act_ver uuid;
begin
  select practical_version_id, status
  into v_attempt_ver, v_attempt_status
  from public.student_attempts
  where id = new.attempt_id;

  if v_attempt_ver is null then
    raise exception 'Attempt not found.';
  end if;

  if (select auth.uid()) is not null and v_attempt_status <> 'in_progress' then
    raise exception 'Cannot modify responses after the attempt has been submitted.';
  end if;

  select practical_version_id into v_act_ver
  from public.practical_activities
  where id = new.activity_id;

  if v_act_ver is null or v_act_ver <> v_attempt_ver then
    raise exception 'Activity does not belong to this attempt''s practical version.';
  end if;

  -- Prevent clients from forging auto-grading results
  if (select auth.uid()) is not null then
    new.is_correct := case when tg_op = 'UPDATE' then old.is_correct else null end;
    new.auto_marks := case when tg_op = 'UPDATE' then old.auto_marks else null end;
  end if;

  return new;
end;
$$;

create trigger ar_validate
  before insert or update on public.attempt_responses
  for each row execute function private.validate_attempt_response();

create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references public.student_attempts(id) on delete restrict,
  evaluated_by uuid not null references public.profiles(id) on delete restrict,
  total_marks numeric(6, 2) not null check (total_marks >= 0),
  max_marks numeric(6, 2) not null check (max_marks > 0),
  feedback text not null default '',
  is_published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eval_marks_range check (total_marks <= max_marks)
);

create index eval_evaluator_published_idx on public.evaluations (evaluated_by, is_published);

create trigger eval_set_updated_at
  before update on public.evaluations
  for each row execute function private.set_updated_at();

create table public.activity_rubric_scores (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.evaluations(id) on delete cascade,
  activity_id uuid not null references public.practical_activities(id) on delete restrict,
  marks_awarded numeric(6, 2) not null check (marks_awarded >= 0),
  remarks text not null default '',
  constraint rubric_unique_eval_activity unique (evaluation_id, activity_id)
);

commit;
