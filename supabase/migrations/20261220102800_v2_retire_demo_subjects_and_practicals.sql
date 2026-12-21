-- ============================================================================
-- Migration 028: Safe Demo Subjects & Practicals Retirement (PC101 & PCO/7G502)
--   1. Narrowly scoped cleanup of demo subjects (PC101, 7G502, PCO) and all
--      dependent practicals, versions, activities, assignments, attempts,
--      responses, evaluations, rubric scores, resubmission permissions, and
--      subject teacher allocations in strict FK order.
--   2. Does NOT globally disable pv_protect_published or pa_protect_published;
--      uses a migration-only auth.uid() IS NULL + transaction-local guard that
--      is immediately removed before COMMIT.
--   3. Retires obsolete demo scenario functions (get_practical_scenario and
--      get_demo_email_scenario).
--   4. Preserves all user profiles, academic years, batches, student batch
--      memberships, and immutable audit_logs.
-- ============================================================================

begin;

-- Narrowly allow privileged SQL migration execution (auth.uid() IS NULL and
-- session_user in postgres/supabase_admin) to delete ONLY PC101/7G502/PCO
-- demo versions and activities during this transaction, without a custom GUC
-- and without disabling triggers globally.
create or replace function private.protect_published_practical_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if (select auth.uid()) is null
       and (pg_catalog.pg_has_role(session_user, 'postgres', 'member') or session_user in ('postgres', 'supabase_admin'))
       and exists (
         select 1
         from public.practicals p
         join public.subjects s on s.id = p.subject_id
         where p.id = old.practical_id
           and upper(trim(s.code)) in ('PC101', '7G502', 'PCO')
       ) then
      return old;
    end if;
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

create or replace function private.protect_published_activities()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_version_id uuid := case when tg_op = 'DELETE' then old.practical_version_id else new.practical_version_id end;
begin
  if tg_op = 'DELETE'
     and (select auth.uid()) is null
     and (pg_catalog.pg_has_role(session_user, 'postgres', 'member') or session_user in ('postgres', 'supabase_admin'))
     and exists (
       select 1
       from public.practical_versions pv
       join public.practicals p on p.id = pv.practical_id
       join public.subjects s on s.id = p.subject_id
       where pv.id = old.practical_version_id
         and upper(trim(s.code)) in ('PC101', '7G502', 'PCO')
     ) then
    return old;
  end if;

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

do $$
declare
  v_subject_ids uuid[];
  v_practical_ids uuid[];
  v_version_ids uuid[];
  v_activity_ids uuid[];
  v_assignment_ids uuid[];
  v_attempt_ids uuid[];
  v_evaluation_ids uuid[];
begin
  select coalesce(array_agg(id), array[]::uuid[])
  into v_subject_ids
  from public.subjects
  where upper(trim(code)) in ('PC101', '7G502', 'PCO');

  if cardinality(v_subject_ids) = 0 then
    return;
  end if;

  select coalesce(array_agg(id), array[]::uuid[])
  into v_practical_ids
  from public.practicals
  where subject_id = any(v_subject_ids);

  select coalesce(array_agg(id), array[]::uuid[])
  into v_version_ids
  from public.practical_versions
  where practical_id = any(v_practical_ids);

  select coalesce(array_agg(id), array[]::uuid[])
  into v_activity_ids
  from public.practical_activities
  where practical_version_id = any(v_version_ids);

  select coalesce(array_agg(id), array[]::uuid[])
  into v_assignment_ids
  from public.practical_assignments
  where practical_id = any(v_practical_ids)
     or subject_id = any(v_subject_ids);

  select coalesce(array_agg(id), array[]::uuid[])
  into v_attempt_ids
  from public.student_attempts
  where practical_assignment_id = any(v_assignment_ids)
     or practical_version_id = any(v_version_ids);

  select coalesce(array_agg(id), array[]::uuid[])
  into v_evaluation_ids
  from public.evaluations
  where attempt_id = any(v_attempt_ids);

  -- 1. Rubric scores & evaluations
  delete from public.activity_rubric_scores
  where evaluation_id = any(v_evaluation_ids)
     or activity_id = any(v_activity_ids);

  delete from public.evaluations
  where id = any(v_evaluation_ids);

  -- 2. Attempt responses, resubmission permissions & attempts
  delete from public.attempt_responses
  where attempt_id = any(v_attempt_ids)
     or activity_id = any(v_activity_ids);

  delete from public.resubmission_permissions
  where practical_assignment_id = any(v_assignment_ids);

  delete from public.student_attempts
  where id = any(v_attempt_ids);

  -- 3. Practical assignments, activities, versions & practicals
  delete from public.practical_assignments
  where id = any(v_assignment_ids);

  delete from public.practical_activities
  where id = any(v_activity_ids);

  delete from public.practical_versions
  where id = any(v_version_ids);

  delete from public.practicals
  where id = any(v_practical_ids);

  -- 4. Subject teacher allocations & demo subjects
  delete from public.teacher_subject_assignments
  where subject_id = any(v_subject_ids);

  delete from public.subjects
  where id = any(v_subject_ids);

  -- 5. Clean up notifications pointing to deleted demo assignments or attempts
  delete from public.notifications n
  where exists (
    select 1 from unnest(v_assignment_ids) as aid
    where n.link_path like '%' || aid::text || '%'
  ) or exists (
    select 1 from unnest(v_attempt_ids) as attid
    where n.link_path like '%' || attid::text || '%'
  );

  perform private.write_audit_log(
    null,
    'demo.retired',
    'subject',
    null,
    jsonb_build_object(
      'retired_subjects', cardinality(v_subject_ids),
      'retired_practicals', cardinality(v_practical_ids),
      'retired_attempts', cardinality(v_attempt_ids)
    )
  );
end;
$$;

-- Immediately restore strict immutability trigger functions before COMMIT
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

-- Retire obsolete demo scenario functions
drop function if exists public.get_practical_scenario(uuid, uuid);
drop function if exists private.get_demo_email_scenario(uuid, uuid);

commit;

notify pgrst, 'reload schema';
