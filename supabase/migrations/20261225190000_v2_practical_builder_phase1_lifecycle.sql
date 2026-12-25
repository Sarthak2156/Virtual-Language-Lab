-- ============================================================================
-- Migration 036: Practical Builder Phase 1 Lifecycle & Safety Improvements
--   A. Fix clone_practical_version() to preserve is_required and prevent
--      uncontrolled accumulation of multiple drafts per practical.
--   C. Add create_practical_with_draft() for atomic practical + v1 draft creation.
--   E. Add delete_unassigned_draft_practical() for safe deletion of unassigned
--      draft-only practicals with zero history.
--   F. Add delete_draft_practical_version() for deleting a secondary draft
--      version without affecting published versions, assignments, or history.
--   H. Add assign_practical_to_batch() RPC and harden validate_practical_assignment()
--      to block silent practical_version_id overwrites when student history exists.
-- ============================================================================

begin;

-- A & F. Fix clone_practical_version: preserve is_required & prevent duplicate drafts
create or replace function public.clone_practical_version(p_source_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_src public.practical_versions%rowtype;
  v_existing_draft public.practical_versions%rowtype;
  v_next_num integer;
  v_new public.practical_versions%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can clone practical versions.';
  end if;

  select * into v_src
  from public.practical_versions
  where id = p_source_version_id;

  if not found then
    raise exception 'Source practical version not found.';
  end if;

  -- Lock parent practical to serialize concurrent clone requests
  perform 1
  from public.practicals
  where id = v_src.practical_id
  for update;

  select * into v_existing_draft
  from public.practical_versions
  where practical_id = v_src.practical_id
    and status = 'draft'
  order by version_number desc
  limit 1;

  if found then
    raise exception 'A draft version (v%) already exists for this practical. Edit or delete the existing draft before cloning another.',
      v_existing_draft.version_number;
  end if;

  select coalesce(max(version_number), 0) + 1 into v_next_num
  from public.practical_versions
  where practical_id = v_src.practical_id;

  insert into public.practical_versions (
    practical_id, version_number, status, title, description, instructions,
    practical_type, max_marks, config_json, created_by
  )
  values (
    v_src.practical_id, v_next_num, 'draft', v_src.title, v_src.description,
    v_src.instructions, v_src.practical_type, v_src.max_marks, v_src.config_json, v_uid
  )
  returning * into v_new;

  insert into public.practical_activities (
    practical_version_id, sort_order, activity_type, grading_mode, is_required,
    prompt, config_json, answer_key_json, max_marks
  )
  select
    v_new.id, sort_order, activity_type, grading_mode, is_required,
    prompt, config_json, answer_key_json, max_marks
  from public.practical_activities
  where practical_version_id = v_src.id
  order by sort_order;

  perform private.write_audit_log(
    v_uid, 'practical_version.cloned', 'practical_version', v_new.id,
    jsonb_build_object('source_version_id', v_src.id, 'version_number', v_next_num)
  );

  return v_new;
end;
$$;

revoke all on function public.clone_practical_version(uuid) from public, anon;
grant execute on function public.clone_practical_version(uuid) to authenticated, service_role;

-- C. Atomic practical + initial draft version creation
create or replace function public.create_practical_with_draft(
  p_subject_id uuid,
  p_number integer,
  p_title text,
  p_description text default '',
  p_instructions text default '',
  p_practical_type text default 'mixed',
  p_max_marks numeric default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subject public.subjects%rowtype;
  v_title text := trim(coalesce(p_title, ''));
  v_practical public.practicals%rowtype;
  v_version public.practical_versions%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can create practicals.';
  end if;

  if p_subject_id is null then
    raise exception 'Subject is required.';
  end if;

  select * into v_subject
  from public.subjects
  where id = p_subject_id
  for update;

  if not found or not v_subject.is_active then
    raise exception 'Selected subject was not found or is archived.';
  end if;

  if p_number is null or p_number <= 0 then
    raise exception 'Practical number must be greater than 0.';
  end if;

  if length(v_title) = 0 then
    raise exception 'Practical title is required.';
  end if;

  if p_practical_type not in ('objective', 'written', 'mixed') then
    raise exception 'Invalid practical type.';
  end if;

  if p_max_marks is null or p_max_marks <= 0 then
    raise exception 'Total marks must be greater than 0.';
  end if;

  begin
    insert into public.practicals (
      subject_id, number, title, is_active, created_by
    )
    values (
      p_subject_id, p_number, v_title, true, v_uid
    )
    returning * into v_practical;
  exception
    when unique_violation then
      raise exception 'Practical #% already exists for subject %.', p_number, v_subject.code;
  end;

  insert into public.practical_versions (
    practical_id, version_number, status, title, description, instructions,
    practical_type, max_marks, created_by
  )
  values (
    v_practical.id, 1, 'draft', v_title, coalesce(p_description, ''),
    coalesce(p_instructions, ''), p_practical_type, p_max_marks, v_uid
  )
  returning * into v_version;

  perform private.write_audit_log(
    v_uid,
    'practical.created_with_draft',
    'practical',
    v_practical.id,
    jsonb_build_object(
      'subject_id', p_subject_id,
      'number', p_number,
      'title', v_title,
      'version_id', v_version.id,
      'version_number', 1,
      'max_marks', p_max_marks
    )
  );

  return jsonb_build_object(
    'practical', to_jsonb(v_practical),
    'version', to_jsonb(v_version)
  );
end;
$$;

revoke all on function public.create_practical_with_draft(uuid, integer, text, text, text, text, numeric) from public, anon;
grant execute on function public.create_practical_with_draft(uuid, integer, text, text, text, text, numeric) to authenticated, service_role;

-- E. Safe deletion of unassigned draft-only practicals
create or replace function public.delete_unassigned_draft_practical(
  p_practical_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prac public.practicals%rowtype;
  v_assign_count integer := 0;
  v_non_draft_count integer := 0;
  v_attempt_count integer := 0;
  v_eval_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can delete unassigned draft practicals.';
  end if;

  select * into v_prac
  from public.practicals
  where id = p_practical_id
  for update;

  if not found then
    raise exception 'Practical not found.';
  end if;

  select count(*) into v_assign_count
  from public.practical_assignments
  where practical_id = p_practical_id;

  if v_assign_count > 0 then
    raise exception 'Deletion blocked: this practical has % batch assignment(s). Manage or archive it in Practical & Assignment Management.', v_assign_count;
  end if;

  select count(*) into v_non_draft_count
  from public.practical_versions
  where practical_id = p_practical_id
    and status <> 'draft';

  if v_non_draft_count > 0 then
    raise exception 'Deletion blocked: published or archived versions cannot be permanently deleted. Archive the practical instead.';
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts sa
  join public.practical_versions pv on pv.id = sa.practical_version_id
  where pv.practical_id = p_practical_id;

  select count(*) into v_eval_count
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.practical_versions pv on pv.id = sa.practical_version_id
  where pv.practical_id = p_practical_id;

  if v_attempt_count > 0 or v_eval_count > 0 then
    raise exception 'Deletion blocked: student attempt or evaluation history exists.';
  end if;

  delete from public.practical_activities
  where practical_version_id in (
    select id from public.practical_versions where practical_id = p_practical_id
  );

  delete from public.practical_versions
  where practical_id = p_practical_id;

  delete from public.practicals
  where id = p_practical_id;

  perform private.write_audit_log(
    v_uid,
    'practical.deleted_unassigned_draft',
    'practical',
    p_practical_id,
    jsonb_build_object(
      'subject_id', v_prac.subject_id,
      'number', v_prac.number,
      'title', v_prac.title
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'practical_id', p_practical_id
  );
end;
$$;

revoke all on function public.delete_unassigned_draft_practical(uuid) from public, anon;
grant execute on function public.delete_unassigned_draft_practical(uuid) to authenticated, service_role;

-- F. Safe deletion of an individual draft version (preserves published versions & history)
create or replace function public.delete_draft_practical_version(
  p_version_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver public.practical_versions%rowtype;
  v_other_versions integer := 0;
  v_assign_count integer := 0;
  v_attempt_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can delete draft versions.';
  end if;

  select * into v_ver
  from public.practical_versions
  where id = p_version_id
  for update;

  if not found then
    raise exception 'Practical version not found.';
  end if;

  if v_ver.status <> 'draft' then
    raise exception 'Only draft versions can be deleted (current status: %).', v_ver.status;
  end if;

  perform 1
  from public.practicals
  where id = v_ver.practical_id
  for update;

  select count(*) into v_other_versions
  from public.practical_versions
  where practical_id = v_ver.practical_id
    and id <> p_version_id;

  if v_other_versions = 0 then
    raise exception 'Cannot delete the only version of a practical. Use Delete Unassigned Draft Practical instead.';
  end if;

  select count(*) into v_assign_count
  from public.practical_assignments
  where practical_version_id = p_version_id;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_version_id = p_version_id;

  if v_assign_count > 0 or v_attempt_count > 0 then
    raise exception 'Deletion blocked: this version is referenced by assignments or student attempts.';
  end if;

  delete from public.practical_activities
  where practical_version_id = p_version_id;

  delete from public.practical_versions
  where id = p_version_id;

  perform private.write_audit_log(
    v_uid,
    'practical_version.deleted_draft',
    'practical_version',
    p_version_id,
    jsonb_build_object(
      'practical_id', v_ver.practical_id,
      'version_number', v_ver.version_number,
      'title', v_ver.title
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'version_id', p_version_id,
    'practical_id', v_ver.practical_id
  );
end;
$$;

revoke all on function public.delete_draft_practical_version(uuid) from public, anon;
grant execute on function public.delete_draft_practical_version(uuid) to authenticated, service_role;

-- H. Assignment version overwrite safety (trigger + secure RPC)
create or replace function private.validate_practical_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prac_subject uuid;
  v_ver_prac uuid;
  v_ver_status text;
  v_attempt_count integer := 0;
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

  if tg_op = 'UPDATE' and new.practical_version_id is distinct from old.practical_version_id then
    select count(*) into v_attempt_count
    from public.student_attempts
    where practical_assignment_id = old.id;

    if v_attempt_count > 0 then
      raise exception 'Cannot replace the assigned practical version because student submission history exists for this batch assignment. Create a new practical or an explicit version migration instead.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.assign_practical_to_batch(
  p_practical_id uuid,
  p_version_id uuid,
  p_batch_id uuid,
  p_subject_id uuid,
  p_due_at timestamptz default null
)
returns public.practical_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prac public.practicals%rowtype;
  v_batch public.batches%rowtype;
  v_ver public.practical_versions%rowtype;
  v_existing public.practical_assignments%rowtype;
  v_saved public.practical_assignments%rowtype;
  v_attempt_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can assign practicals to batches.';
  end if;

  select * into v_prac from public.practicals where id = p_practical_id;
  if not found or not v_prac.is_active then
    raise exception 'Practical not found or is archived.';
  end if;

  if v_prac.subject_id <> p_subject_id then
    raise exception 'Assignment subject_id must match the practical subject.';
  end if;

  select * into v_batch from public.batches where id = p_batch_id;
  if not found or not v_batch.is_active then
    raise exception 'Batch not found or is archived.';
  end if;

  select * into v_ver from public.practical_versions where id = p_version_id;
  if not found or v_ver.practical_id <> p_practical_id or v_ver.status <> 'published' then
    raise exception 'Only a published version of this practical can be assigned.';
  end if;

  select * into v_existing
  from public.practical_assignments
  where practical_id = p_practical_id
    and batch_id = p_batch_id
  for update;

  if found then
    if v_existing.practical_version_id is distinct from p_version_id then
      select count(*) into v_attempt_count
      from public.student_attempts
      where practical_assignment_id = v_existing.id;

      if v_attempt_count > 0 then
        raise exception 'Cannot replace the assigned practical version because student submission history exists for this batch assignment. Create a new practical or an explicit version migration instead.';
      end if;
    end if;

    update public.practical_assignments
    set
      practical_version_id = p_version_id,
      due_at = p_due_at,
      is_open = true,
      assigned_by = v_uid
    where id = v_existing.id
    returning * into v_saved;
  else
    insert into public.practical_assignments (
      practical_id, practical_version_id, batch_id, subject_id, due_at, is_open, assigned_by
    )
    values (
      p_practical_id, p_version_id, p_batch_id, p_subject_id, p_due_at, true, v_uid
    )
    returning * into v_saved;
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_existing.id is not null then 'practical_assignment.updated' else 'practical_assignment.assigned' end,
    'practical_assignment',
    v_saved.id,
    jsonb_build_object(
      'practical_id', p_practical_id,
      'practical_version_id', p_version_id,
      'batch_id', p_batch_id,
      'due_at', p_due_at
    )
  );

  return v_saved;
end;
$$;

revoke all on function public.assign_practical_to_batch(uuid, uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.assign_practical_to_batch(uuid, uuid, uuid, uuid, timestamptz) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
