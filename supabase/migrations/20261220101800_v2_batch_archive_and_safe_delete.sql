-- ============================================================================
-- Migration 018: Admin Batch Archive / Restore & Safe Permanent Delete
--   1. public.set_batch_archive_status(uuid, boolean) — Archive/Restore
--      batches using batches.is_active while preserving memberships & history.
--   2. Harden private.validate_practical_assignment() to block assigning or
--      re-opening practicals on archived batches.
--   3. public.get_batch_delete_preview(uuid) — Admin-only dependency preview
--      before permanent deletion.
--   4. public.delete_test_batch(uuid, boolean) — Admin-only transactional
--      deletion of a test batch and batch-exclusive records while preserving
--      student/teacher profiles, Auth accounts, shared practicals, & audit logs.
-- ============================================================================

begin;

-- 1. Archive / Restore batch (preserves all memberships, attempts, evaluations & history)
create or replace function public.set_batch_archive_status(
  p_batch_id uuid,
  p_is_active boolean
)
returns public.batches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated public.batches%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can archive or restore batches.';
  end if;

  update public.batches
  set is_active = coalesce(p_is_active, false)
  where id = p_batch_id
  returning * into v_updated;

  if not found then
    raise exception 'Batch not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_active then 'batch.restored' else 'batch.archived' end,
    'batch',
    v_updated.id,
    jsonb_build_object(
      'name', v_updated.name,
      'department', v_updated.department,
      'semester', v_updated.semester,
      'academic_year_id', v_updated.academic_year_id,
      'is_active', v_updated.is_active
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.set_batch_archive_status(uuid, boolean) from public, anon;
grant execute on function public.set_batch_archive_status(uuid, boolean) to authenticated;
grant execute on function public.set_batch_archive_status(uuid, boolean) to service_role;

-- 2. Prevent assigning or opening practical assignments on archived batches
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

  return new;
end;
$$;

-- 3. Admin-only batch deletion dependency preview
create or replace function public.get_batch_delete_preview(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.batches%rowtype;
  v_year_label text;
  v_student_memberships integer;
  v_active_student_memberships integer;
  v_teacher_allocations integer;
  v_allocated_teachers jsonb;
  v_practical_assignments integer;
  v_student_attempts integer;
  v_evaluations integer;
  v_resubmission_permissions integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can inspect batch deletion dependencies.';
  end if;

  select * into v_batch from public.batches where id = p_batch_id;
  if not found then
    raise exception 'Batch not found.';
  end if;

  select label into v_year_label from public.academic_years where id = v_batch.academic_year_id;

  select count(*), count(*) filter (where is_active = true)
  into v_student_memberships, v_active_student_memberships
  from public.student_batch_memberships
  where batch_id = p_batch_id;

  select count(*) into v_teacher_allocations
  from public.teacher_subject_assignments
  where batch_id = p_batch_id;

  select coalesce(jsonb_agg(distinct jsonb_build_object('id', p.id, 'fullName', p.full_name, 'email', p.email)), '[]'::jsonb)
  into v_allocated_teachers
  from public.teacher_subject_assignments tsa
  join public.profiles p on p.id = tsa.teacher_id
  where tsa.batch_id = p_batch_id;

  select count(*) into v_practical_assignments
  from public.practical_assignments
  where batch_id = p_batch_id;

  select count(*) into v_student_attempts
  from public.student_attempts
  where batch_id_snapshot = p_batch_id
     or practical_assignment_id in (
       select id from public.practical_assignments where batch_id = p_batch_id
     );

  select count(*) into v_evaluations
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  where sa.batch_id_snapshot = p_batch_id
     or sa.practical_assignment_id in (
       select id from public.practical_assignments where batch_id = p_batch_id
     );

  select count(*) into v_resubmission_permissions
  from public.resubmission_permissions
  where practical_assignment_id in (
    select id from public.practical_assignments where batch_id = p_batch_id
  );

  return jsonb_build_object(
    'batchId', v_batch.id,
    'batchName', v_batch.name,
    'department', v_batch.department,
    'semester', v_batch.semester,
    'isActive', v_batch.is_active,
    'academicYearLabel', coalesce(v_year_label, '—'),
    'studentMemberships', v_student_memberships,
    'activeStudentMemberships', v_active_student_memberships,
    'teacherAllocations', v_teacher_allocations,
    'allocatedTeachers', v_allocated_teachers,
    'practicalAssignments', v_practical_assignments,
    'studentAttempts', v_student_attempts,
    'evaluations', v_evaluations,
    'resubmissionPermissions', v_resubmission_permissions,
    'hasAcademicHistory', (v_student_attempts > 0 or v_evaluations > 0)
  );
end;
$$;

revoke all on function public.get_batch_delete_preview(uuid) from public, anon;
grant execute on function public.get_batch_delete_preview(uuid) to authenticated;
grant execute on function public.get_batch_delete_preview(uuid) to service_role;

-- 4. Transactional Admin-only deletion of a test batch and batch-exclusive records
create or replace function public.delete_test_batch(
  p_batch_id uuid,
  p_confirm_academic_cleanup boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_batch public.batches%rowtype;
  v_membership_count integer;
  v_alloc_count integer;
  v_assignment_count integer;
  v_attempt_count integer;
  v_eval_count integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can permanently delete batches.';
  end if;

  select * into v_batch
  from public.batches
  where id = p_batch_id
  for update;

  if not found then
    raise exception 'Batch not found.';
  end if;

  select count(*) into v_membership_count
  from public.student_batch_memberships
  where batch_id = p_batch_id;

  select count(*) into v_alloc_count
  from public.teacher_subject_assignments
  where batch_id = p_batch_id;

  select count(*) into v_assignment_count
  from public.practical_assignments
  where batch_id = p_batch_id;

  select count(*) into v_attempt_count
  from public.student_attempts
  where batch_id_snapshot = p_batch_id
     or practical_assignment_id in (
       select id from public.practical_assignments where batch_id = p_batch_id
     );

  select count(*) into v_eval_count
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  where sa.batch_id_snapshot = p_batch_id
     or sa.practical_assignment_id in (
       select id from public.practical_assignments where batch_id = p_batch_id
     );

  if (v_attempt_count > 0 or v_eval_count > 0) and not coalesce(p_confirm_academic_cleanup, false) then
    raise exception 'Batch has academic history (% attempt(s), % evaluation(s)). Confirm permanent deletion explicitly or use Archive instead.', v_attempt_count, v_eval_count;
  end if;

  -- Break circular FK before deleting attempts and resubmission_permissions
  update public.resubmission_permissions
  set consumed_by_attempt_id = null
  where practical_assignment_id in (
    select id from public.practical_assignments where batch_id = p_batch_id
  )
  or consumed_by_attempt_id in (
    select id from public.student_attempts where batch_id_snapshot = p_batch_id
  );

  delete from public.activity_rubric_scores
  where evaluation_id in (
    select e.id
    from public.evaluations e
    join public.student_attempts sa on sa.id = e.attempt_id
    where sa.batch_id_snapshot = p_batch_id
       or sa.practical_assignment_id in (
         select id from public.practical_assignments where batch_id = p_batch_id
       )
  );

  delete from public.evaluations
  where attempt_id in (
    select id
    from public.student_attempts
    where batch_id_snapshot = p_batch_id
       or practical_assignment_id in (
         select id from public.practical_assignments where batch_id = p_batch_id
       )
  );

  delete from public.attempt_responses
  where attempt_id in (
    select id
    from public.student_attempts
    where batch_id_snapshot = p_batch_id
       or practical_assignment_id in (
         select id from public.practical_assignments where batch_id = p_batch_id
       )
  );

  delete from public.student_attempts
  where batch_id_snapshot = p_batch_id
     or practical_assignment_id in (
       select id from public.practical_assignments where batch_id = p_batch_id
     );

  delete from public.resubmission_permissions
  where practical_assignment_id in (
    select id from public.practical_assignments where batch_id = p_batch_id
  );

  delete from public.practical_assignments
  where batch_id = p_batch_id;

  delete from public.teacher_subject_assignments
  where batch_id = p_batch_id;

  delete from public.student_batch_memberships
  where batch_id = p_batch_id;

  delete from public.batches
  where id = p_batch_id;

  perform private.write_audit_log(
    v_uid,
    'batch.deleted_test_data',
    'batch',
    p_batch_id,
    jsonb_build_object(
      'name', v_batch.name,
      'department', v_batch.department,
      'semester', v_batch.semester,
      'academic_year_id', v_batch.academic_year_id,
      'deleted_memberships', v_membership_count,
      'deleted_allocations', v_alloc_count,
      'deleted_assignments', v_assignment_count,
      'deleted_attempts', v_attempt_count,
      'deleted_evaluations', v_eval_count
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'batchId', p_batch_id,
    'batchName', v_batch.name,
    'deletedMemberships', v_membership_count,
    'deletedAllocations', v_alloc_count,
    'deletedAssignments', v_assignment_count,
    'deletedAttempts', v_attempt_count,
    'deletedEvaluations', v_eval_count
  );
end;
$$;

revoke all on function public.delete_test_batch(uuid, boolean) from public, anon;
grant execute on function public.delete_test_batch(uuid, boolean) to authenticated;
grant execute on function public.delete_test_batch(uuid, boolean) to service_role;

commit;

notify pgrst, 'reload schema';
