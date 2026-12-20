-- ============================================================================
-- Migration 004: Data-driven practicals, immutable versions, activities,
--                assignments, and safe student view (no answer keys)
-- ============================================================================

begin;

create table public.practicals (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete restrict,
  number integer not null check (number > 0),
  title text not null check (length(trim(title)) > 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practicals_unique_subject_number unique (subject_id, number)
);

create trigger practicals_set_updated_at
  before update on public.practicals
  for each row execute function private.set_updated_at();

create table public.practical_versions (
  id uuid primary key default gen_random_uuid(),
  practical_id uuid not null references public.practicals(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  title text not null check (length(trim(title)) > 0),
  description text not null default '',
  instructions text not null default '',
  practical_type text not null check (practical_type in ('objective', 'written', 'mixed')),
  max_marks numeric(6, 2) not null check (max_marks > 0),
  config_json jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  published_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pv_unique_number unique (practical_id, version_number)
);

create index pv_practical_status_idx on public.practical_versions (practical_id, status);

create trigger pv_set_updated_at
  before update on public.practical_versions
  for each row execute function private.set_updated_at();

-- Published and archived versions are IMMUTABLE (only published -> archived allowed)
create or replace function private.protect_published_practical_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('published', 'archived') then
      raise exception 'Published or archived practical versions cannot be deleted.';
    end if;
    return old;
  end if;

  if old.status = 'archived' then
    raise exception 'Archived practical versions are immutable.';
  end if;

  if old.status = 'published' then
    if new.status = 'archived'
       and new.practical_id = old.practical_id
       and new.version_number = old.version_number
       and new.title = old.title
       and new.description = old.description
       and new.instructions = old.instructions
       and new.practical_type = old.practical_type
       and new.max_marks = old.max_marks
       and new.config_json = old.config_json
       and new.published_at is not distinct from old.published_at
       and new.published_by is not distinct from old.published_by then
      return new;
    end if;
    raise exception 'Published practical versions are immutable. Create a new draft version to make changes.';
  end if;

  return new;
end;
$$;

create trigger pv_protect_published
  before update or delete on public.practical_versions
  for each row execute function private.protect_published_practical_version();

create table public.practical_activities (
  id uuid primary key default gen_random_uuid(),
  practical_version_id uuid not null references public.practical_versions(id) on delete cascade,
  sort_order integer not null check (sort_order > 0),
  activity_type text not null check (
    activity_type in (
      'single_choice',
      'multiple_choice',
      'short_answer',
      'long_answer',
      'command_text',
      'email_draft'
    )
  ),
  grading_mode text not null check (grading_mode in ('auto', 'manual')),
  prompt text not null check (length(trim(prompt)) > 0),
  config_json jsonb not null default '{}'::jsonb,
  answer_key_json jsonb,
  max_marks numeric(6, 2) not null check (max_marks >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pa_unique_order unique (practical_version_id, sort_order),
  constraint pa_auto_requires_key check (grading_mode <> 'auto' or answer_key_json is not null)
);

create index pa_version_sort_idx on public.practical_activities (practical_version_id, sort_order);

create trigger pa_set_updated_at
  before update on public.practical_activities
  for each row execute function private.set_updated_at();

-- Activities belonging to published/archived versions cannot be modified
create or replace function private.protect_published_activities()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_version_id uuid := case when tg_op = 'DELETE' then old.practical_version_id else new.practical_version_id end;
begin
  select status into v_status from public.practical_versions where id = v_version_id;
  if v_status in ('published', 'archived') then
    raise exception 'Cannot modify activities belonging to a published or archived practical version.';
  end if;

  if tg_op = 'UPDATE' and new.practical_version_id <> old.practical_version_id then
    select status into v_status from public.practical_versions where id = old.practical_version_id;
    if v_status in ('published', 'archived') then
      raise exception 'Cannot move activities out of a published or archived practical version.';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger pa_protect_published
  before insert or update or delete on public.practical_activities
  for each row execute function private.protect_published_activities();

-- Assignments pin each (practical, batch) to an exact published practical_version
create table public.practical_assignments (
  id uuid primary key default gen_random_uuid(),
  practical_id uuid not null references public.practicals(id) on delete restrict,
  practical_version_id uuid not null references public.practical_versions(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  due_at timestamptz,
  is_open boolean not null default true,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint passign_unique_practical_batch unique (practical_id, batch_id)
);

create index passign_batch_subject_open_idx
  on public.practical_assignments (batch_id, subject_id, is_open);

create trigger passign_set_updated_at
  before update on public.practical_assignments
  for each row execute function private.set_updated_at();

create or replace function private.validate_practical_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prac_subject uuid;
  v_ver_prac uuid;
  v_ver_status text;
begin
  select subject_id into v_prac_subject from public.practicals where id = new.practical_id;
  if v_prac_subject is null or v_prac_subject <> new.subject_id then
    raise exception 'Assignment subject_id must match the practical subject.';
  end if;

  select practical_id, status into v_ver_prac, v_ver_status
  from public.practical_versions
  where id = new.practical_version_id;

  if v_ver_prac is null or v_ver_prac <> new.practical_id then
    raise exception 'Assignment practical_version_id must belong to the specified practical.';
  end if;
  if v_ver_status <> 'published' then
    raise exception 'Only published practical versions can be assigned to a batch.';
  end if;

  return new;
end;
$$;

create trigger passign_validate
  before insert or update on public.practical_assignments
  for each row execute function private.validate_practical_assignment();

commit;
