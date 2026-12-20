-- ============================================================================
-- Migration 019: Complete Academic Records Lifecycle Management
--   1. Academic Years: archive/restore, prevent new batches in archived years,
--      dependency preview & safe delete for unused academic years.
--   2. Subjects: archive/restore, prevent new practicals/assignments in archived
--      subjects, dependency preview & safe delete for unused subjects.
--   3. Teacher Subject Allocations: archive/restore with full validation,
--      dependency preview & safe delete for unused allocations.
-- ============================================================================

begin;

-- ============================================================================
-- 1. ACADEMIC YEARS LIFECYCLE
-- ============================================================================

create or replace function private.validate_batch_academic_year()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_year_active boolean;
begin
  if tg_op = 'INSERT' or new.academic_year_id is distinct from old.academic_year_id then
    select is_active into v_year_active
    from public.academic_years
    where id = new.academic_year_id;

    if v_year_active is distinct from true then
      raise exception 'Cannot create or move a batch under an archived academic year.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists batches_validate_academic_year on public.batches;
create trigger batches_validate_academic_year
  before insert or update of academic_year_id on public.batches
  for each row execute function private.validate_batch_academic_year();

create or replace function public.set_current_academic_year(p_year_id uuid)
returns public.academic_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.academic_years%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can change the current academic year.';
  end if;

  select * into v_row from public.academic_years where id = p_year_id for update;
  if not found then
    raise exception 'Academic year not found.';
  end if;
  if v_row.is_active is distinct from true then
    raise exception 'Archived academic years cannot be set as current. Restore the academic year first.';
  end if;

  update public.academic_years set is_current = false where is_current = true and id <> p_year_id;

  update public.academic_years
  set is_current = true
  where id = p_year_id
  returning * into v_row;

  perform private.write_audit_log(
    v_uid, 'academic_year.set_current', 'academic_year', v_row.id,
    jsonb_build_object('label', v_row.label)
  );

  return v_row;
end;
$$;

create or replace function public.set_academic_year_archive_status(
  p_year_id uuid,
  p_is_active boolean
)
returns public.academic_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_next_active boolean := coalesce(p_is_active, false);
  v_updated public.academic_years%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can archive or restore academic years.';
  end if;

  update public.academic_years
  set is_active = v_next_active,
      is_current = case when v_next_active then is_current else false end
  where id = p_year_id
  returning * into v_updated;

  if not found then
    raise exception 'Academic year not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_active then 'academic_year.restored' else 'academic_year.archived' end,
    'academic_year',
    v_updated.id,
    jsonb_build_object('label', v_updated.label, 'is_active', v_updated.is_active, 'is_current', v_updated.is_current)
  );

  return v_updated;
end;
$$;

create or replace function public.get_academic_year_delete_preview(p_year_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year public.academic_years%rowtype;
  v_batches integer;
  v_memberships integer;
  v_allocations integer;
  v_assignments integer;
  v_attempts integer;
  v_evaluations integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can inspect academic year dependencies.';
  end if;

  select * into v_year from public.academic_years where id = p_year_id;
  if not found then
    raise exception 'Academic year not found.';
  end if;

  select count(*) into v_batches
  from public.batches
  where academic_year_id = p_year_id;

  select count(*) into v_memberships
  from public.student_batch_memberships sbm
  join public.batches b on b.id = sbm.batch_id
  where b.academic_year_id = p_year_id;

  select count(*) into v_allocations
  from public.teacher_subject_assignments tsa
  join public.batches b on b.id = tsa.batch_id
  where b.academic_year_id = p_year_id;

  select count(*) into v_assignments
  from public.practical_assignments pa
  join public.batches b on b.id = pa.batch_id
  where b.academic_year_id = p_year_id;

  select count(*) into v_attempts
  from public.student_attempts sa
  join public.batches b on b.id = sa.batch_id_snapshot
  where b.academic_year_id = p_year_id;

  select count(*) into v_evaluations
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.batches b on b.id = sa.batch_id_snapshot
  where b.academic_year_id = p_year_id;

  return jsonb_build_object(
    'yearId', v_year.id,
    'label', v_year.label,
    'isCurrent', v_year.is_current,
    'isActive', v_year.is_active,
    'batches', v_batches,
    'studentMemberships', v_memberships,
    'teacherAllocations', v_allocations,
    'practicalAssignments', v_assignments,
    'studentAttempts', v_attempts,
    'evaluations', v_evaluations,
    'canDelete', (v_batches = 0)
  );
end;
$$;

create or replace function public.delete_test_academic_year(p_year_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_year public.academic_years%rowtype;
  v_batches integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can permanently delete academic years.';
  end if;

  select * into v_year from public.academic_years where id = p_year_id for update;
  if not found then
    raise exception 'Academic year not found.';
  end if;

  select count(*) into v_batches from public.batches where academic_year_id = p_year_id;
  if v_batches > 0 then
    raise exception 'This academic year still contains % batch(es). Archive it or remove its test batches first.', v_batches;
  end if;

  delete from public.academic_years where id = p_year_id;

  perform private.write_audit_log(
    v_uid,
    'academic_year.deleted',
    'academic_year',
    p_year_id,
    jsonb_build_object('label', v_year.label)
  );

  return jsonb_build_object('deleted', true, 'yearId', p_year_id, 'label', v_year.label);
end;
$$;

revoke all on function public.set_academic_year_archive_status(uuid, boolean) from public, anon;
grant execute on function public.set_academic_year_archive_status(uuid, boolean) to authenticated, service_role;

revoke all on function public.get_academic_year_delete_preview(uuid) from public, anon;
grant execute on function public.get_academic_year_delete_preview(uuid) to authenticated, service_role;

revoke all on function public.delete_test_academic_year(uuid) from public, anon;
grant execute on function public.delete_test_academic_year(uuid) to authenticated, service_role;

-- ============================================================================
-- 2. SUBJECTS LIFECYCLE
-- ============================================================================

create or replace function private.validate_practical_subject()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_subject_active boolean;
begin
  if tg_op = 'INSERT' or new.subject_id is distinct from old.subject_id then
    select is_active into v_subject_active from public.subjects where id = new.subject_id;
    if v_subject_active is distinct from true then
      raise exception 'Cannot create or move a practical under an archived subject.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists practicals_validate_subject on public.practicals;
create trigger practicals_validate_subject
  before insert or update of subject_id on public.practicals
  for each row execute function private.validate_practical_subject();

create or replace function private.validate_practical_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prac_subject uuid;
  v_ver_prac uuid;
  v_ver_status text;
  v_batch_active boolean;
  v_subject_active boolean;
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

  if tg_op = 'INSERT'
     or new.batch_id is distinct from old.batch_id
     or (new.is_open = true and coalesce(old.is_open, false) = false) then
    select is_active into v_batch_active from public.batches where id = new.batch_id;
    if v_batch_active is distinct from true then
      raise exception 'Cannot assign or open a practical for an archived batch.';
    end if;
  end if;

  if tg_op = 'INSERT'
     or new.subject_id is distinct from old.subject_id
     or (new.is_open = true and coalesce(old.is_open, false) = false) then
    select is_active into v_subject_active from public.subjects where id = new.subject_id;
    if v_subject_active is distinct from true then
      raise exception 'Cannot assign or open a practical for an archived subject.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.set_subject_archive_status(
  p_subject_id uuid,
  p_is_active boolean
)
returns public.subjects
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated public.subjects%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can archive or restore subjects.';
  end if;

  update public.subjects
  set is_active = coalesce(p_is_active, false)
  where id = p_subject_id
  returning * into v_updated;

  if not found then
    raise exception 'Subject not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_active then 'subject.restored' else 'subject.archived' end,
    'subject',
    v_updated.id,
    jsonb_build_object('code', v_updated.code, 'name', v_updated.name, 'is_active', v_updated.is_active)
  );

  return v_updated;
end;
$$;

create or replace function public.get_subject_delete_preview(p_subject_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subj public.subjects%rowtype;
  v_practicals integer;
  v_allocations integer;
  v_assignments integer;
  v_attempts integer;
  v_evaluations integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can inspect subject dependencies.';
  end if;

  select * into v_subj from public.subjects where id = p_subject_id;
  if not found then
    raise exception 'Subject not found.';
  end if;

  select count(*) into v_practicals from public.practicals where subject_id = p_subject_id;
  select count(*) into v_allocations from public.teacher_subject_assignments where subject_id = p_subject_id;
  select count(*) into v_assignments from public.practical_assignments where subject_id = p_subject_id;

  select count(*) into v_attempts
  from public.student_attempts sa
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.subject_id = p_subject_id;

  select count(*) into v_evaluations
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.subject_id = p_subject_id;

  return jsonb_build_object(
    'subjectId', v_subj.id,
    'code', v_subj.code,
    'name', v_subj.name,
    'semester', v_subj.semester,
    'isActive', v_subj.is_active,
    'practicals', v_practicals,
    'teacherAllocations', v_allocations,
    'practicalAssignments', v_assignments,
    'studentAttempts', v_attempts,
    'evaluations', v_evaluations,
    'canDelete', (v_practicals = 0 and v_allocations = 0 and v_assignments = 0)
  );
end;
$$;

create or replace function public.delete_test_subject(p_subject_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subj public.subjects%rowtype;
  v_practicals integer;
  v_allocations integer;
  v_assignments integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can permanently delete subjects.';
  end if;

  select * into v_subj from public.subjects where id = p_subject_id for update;
  if not found then
    raise exception 'Subject not found.';
  end if;

  select count(*) into v_assignments from public.practical_assignments where subject_id = p_subject_id;
  if v_assignments > 0 then
    raise exception 'This subject is referenced by % practical assignment(s). Archive it instead.', v_assignments;
  end if;

  select count(*) into v_practicals from public.practicals where subject_id = p_subject_id;
  if v_practicals > 0 then
    raise exception 'This subject is referenced by % practical(s). Archive it instead.', v_practicals;
  end if;

  select count(*) into v_allocations from public.teacher_subject_assignments where subject_id = p_subject_id;
  if v_allocations > 0 then
    raise exception 'This subject is referenced by % teacher allocation(s). Archive it instead.', v_allocations;
  end if;

  delete from public.subjects where id = p_subject_id;

  perform private.write_audit_log(
    v_uid,
    'subject.deleted',
    'subject',
    p_subject_id,
    jsonb_build_object('code', v_subj.code, 'name', v_subj.name)
  );

  return jsonb_build_object('deleted', true, 'subjectId', p_subject_id, 'code', v_subj.code);
end;
$$;

revoke all on function public.set_subject_archive_status(uuid, boolean) from public, anon;
grant execute on function public.set_subject_archive_status(uuid, boolean) to authenticated, service_role;

revoke all on function public.get_subject_delete_preview(uuid) from public, anon;
grant execute on function public.get_subject_delete_preview(uuid) to authenticated, service_role;

revoke all on function public.delete_test_subject(uuid) from public, anon;
grant execute on function public.delete_test_subject(uuid) to authenticated, service_role;

-- ============================================================================
-- 3. TEACHER SUBJECT ALLOCATIONS LIFECYCLE
-- ============================================================================

create or replace function public.set_teacher_allocation_archive_status(
  p_allocation_id uuid,
  p_is_active boolean
)
returns public.teacher_subject_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_next_active boolean := coalesce(p_is_active, false);
  v_alloc public.teacher_subject_assignments%rowtype;
  v_batch_active boolean;
  v_subject_active boolean;
  v_teacher_active boolean;
  v_conflict_exists boolean;
  v_updated public.teacher_subject_assignments%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can archive or restore teacher allocations.';
  end if;

  select * into v_alloc
  from public.teacher_subject_assignments
  where id = p_allocation_id
  for update;

  if not found then
    raise exception 'Teacher allocation not found.';
  end if;

  if v_next_active then
    select is_active into v_batch_active from public.batches where id = v_alloc.batch_id;
    if v_batch_active is distinct from true then
      raise exception 'Cannot restore allocation because the batch is archived.';
    end if;

    select is_active into v_subject_active from public.subjects where id = v_alloc.subject_id;
    if v_subject_active is distinct from true then
      raise exception 'Cannot restore allocation because the subject is archived.';
    end if;

    select (role = 'teacher' and is_active = true) into v_teacher_active
    from public.profiles
    where id = v_alloc.teacher_id;
    if v_teacher_active is distinct from true then
      raise exception 'Cannot restore allocation because the teacher account is inactive.';
    end if;

    select exists (
      select 1
      from public.teacher_subject_assignments
      where batch_id = v_alloc.batch_id
        and subject_id = v_alloc.subject_id
        and is_active = true
        and id <> p_allocation_id
    ) into v_conflict_exists;

    if v_conflict_exists then
      raise exception 'Cannot restore because an active teacher allocation already exists for this batch and subject.';
    end if;
  end if;

  update public.teacher_subject_assignments
  set is_active = v_next_active,
      ended_at = case when v_next_active then null else coalesce(ended_at, now()) end
  where id = p_allocation_id
  returning * into v_updated;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_active then 'teacher_allocation.restored' else 'teacher_allocation.archived' end,
    'teacher_subject_assignment',
    v_updated.id,
    jsonb_build_object(
      'teacher_id', v_updated.teacher_id,
      'batch_id', v_updated.batch_id,
      'subject_id', v_updated.subject_id,
      'is_active', v_updated.is_active
    )
  );

  return v_updated;
end;
$$;

create or replace function public.get_teacher_allocation_delete_preview(p_allocation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc public.teacher_subject_assignments%rowtype;
  v_teacher_name text;
  v_batch_name text;
  v_subject_code text;
  v_subject_name text;
  v_assignments integer;
  v_attempts integer;
  v_evaluations integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can inspect teacher allocation dependencies.';
  end if;

  select * into v_alloc from public.teacher_subject_assignments where id = p_allocation_id;
  if not found then
    raise exception 'Teacher allocation not found.';
  end if;

  select full_name into v_teacher_name from public.profiles where id = v_alloc.teacher_id;
  select name into v_batch_name from public.batches where id = v_alloc.batch_id;
  select code, name into v_subject_code, v_subject_name from public.subjects where id = v_alloc.subject_id;

  select count(*) into v_assignments
  from public.practical_assignments
  where batch_id = v_alloc.batch_id and subject_id = v_alloc.subject_id;

  select count(*) into v_attempts
  from public.student_attempts sa
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.batch_id = v_alloc.batch_id and pa.subject_id = v_alloc.subject_id;

  select count(*) into v_evaluations
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.batch_id = v_alloc.batch_id and pa.subject_id = v_alloc.subject_id;

  return jsonb_build_object(
    'allocationId', v_alloc.id,
    'teacherName', coalesce(v_teacher_name, '—'),
    'batchName', coalesce(v_batch_name, '—'),
    'subjectCode', coalesce(v_subject_code, '—'),
    'subjectName', coalesce(v_subject_name, ''),
    'isActive', v_alloc.is_active,
    'practicalAssignments', v_assignments,
    'studentAttempts', v_attempts,
    'evaluations', v_evaluations,
    'canDelete', (v_assignments = 0 and v_attempts = 0 and v_evaluations = 0)
  );
end;
$$;

create or replace function public.delete_test_teacher_allocation(p_allocation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_alloc public.teacher_subject_assignments%rowtype;
  v_assignments integer;
  v_attempts integer;
  v_evaluations integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can permanently delete teacher allocations.';
  end if;

  select * into v_alloc from public.teacher_subject_assignments where id = p_allocation_id for update;
  if not found then
    raise exception 'Teacher allocation not found.';
  end if;

  select count(*) into v_assignments
  from public.practical_assignments
  where batch_id = v_alloc.batch_id and subject_id = v_alloc.subject_id;

  select count(*) into v_attempts
  from public.student_attempts sa
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.batch_id = v_alloc.batch_id and pa.subject_id = v_alloc.subject_id;

  select count(*) into v_evaluations
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.practical_assignments pa on pa.id = sa.practical_assignment_id
  where pa.batch_id = v_alloc.batch_id and pa.subject_id = v_alloc.subject_id;

  if v_assignments > 0 or v_attempts > 0 or v_evaluations > 0 then
    raise exception 'Cannot delete because academic records depend on this allocation (% assignment(s), % attempt(s), % evaluation(s)). Archive it instead.', v_assignments, v_attempts, v_evaluations;
  end if;

  delete from public.teacher_subject_assignments where id = p_allocation_id;

  perform private.write_audit_log(
    v_uid,
    'teacher_allocation.deleted',
    'teacher_subject_assignment',
    p_allocation_id,
    jsonb_build_object(
      'teacher_id', v_alloc.teacher_id,
      'batch_id', v_alloc.batch_id,
      'subject_id', v_alloc.subject_id
    )
  );

  return jsonb_build_object('deleted', true, 'allocationId', p_allocation_id);
end;
$$;

revoke all on function public.set_teacher_allocation_archive_status(uuid, boolean) from public, anon;
grant execute on function public.set_teacher_allocation_archive_status(uuid, boolean) to authenticated, service_role;

revoke all on function public.get_teacher_allocation_delete_preview(uuid) from public, anon;
grant execute on function public.get_teacher_allocation_delete_preview(uuid) to authenticated, service_role;

revoke all on function public.delete_test_teacher_allocation(uuid) from public, anon;
grant execute on function public.delete_test_teacher_allocation(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
