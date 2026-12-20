-- ============================================================================
-- Migration 009: Transactional RPCs (versioning, transfers, attempts,
--                server-side auto-grading, evaluation, resubmission, reset req)
-- ============================================================================

begin;

-- 1. Publish a draft practical version (with full validation)
create or replace function public.publish_practical_version(p_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver public.practical_versions%rowtype;
  v_count integer;
  v_sum numeric(10, 2);
  v_missing_keys integer;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can publish practical versions.';
  end if;

  select * into v_ver from public.practical_versions where id = p_version_id for update;
  if not found then
    raise exception 'Practical version not found.';
  end if;
  if v_ver.status <> 'draft' then
    raise exception 'Only draft versions can be published (current status: %).', v_ver.status;
  end if;

  select count(*), coalesce(sum(max_marks), 0),
         count(*) filter (where grading_mode = 'auto' and answer_key_json is null)
  into v_count, v_sum, v_missing_keys
  from public.practical_activities
  where practical_version_id = p_version_id;

  if v_count = 0 then
    raise exception 'Cannot publish a practical version with no activities.';
  end if;
  if v_missing_keys > 0 then
    raise exception 'All auto-graded activities must define an answer key before publishing.';
  end if;
  if v_sum <> v_ver.max_marks then
    raise exception 'Activity marks sum (%) must equal version max_marks (%).', v_sum, v_ver.max_marks;
  end if;

  update public.practical_versions
  set status = 'published',
      published_at = now(),
      published_by = v_uid
  where id = p_version_id
  returning * into v_ver;

  perform private.write_audit_log(
    v_uid, 'practical_version.published', 'practical_version', v_ver.id,
    jsonb_build_object('practical_id', v_ver.practical_id, 'version_number', v_ver.version_number)
  );

  return v_ver;
end;
$$;

-- 2. Clone any version into a new draft version (immutable history preserved)
create or replace function public.clone_practical_version(p_source_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_src public.practical_versions%rowtype;
  v_next_num integer;
  v_new public.practical_versions%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can clone practical versions.';
  end if;

  select * into v_src from public.practical_versions where id = p_source_version_id;
  if not found then
    raise exception 'Source practical version not found.';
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
    practical_version_id, sort_order, activity_type, grading_mode,
    prompt, config_json, answer_key_json, max_marks
  )
  select
    v_new.id, sort_order, activity_type, grading_mode,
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

-- 3. Atomic student batch transfer (preserves full historical membership)
create or replace function public.transfer_student_batch(
  p_student_id uuid,
  p_new_batch_id uuid,
  p_reason text default ''
)
returns public.student_batch_memberships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_batch_active boolean;
  v_old_batch_id uuid;
  v_new public.student_batch_memberships%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can transfer students between batches.';
  end if;

  select role into v_role from public.profiles where id = p_student_id;
  if v_role is distinct from 'student' then
    raise exception 'Target account is not a student.';
  end if;

  select is_active into v_batch_active from public.batches where id = p_new_batch_id;
  if v_batch_active is distinct from true then
    raise exception 'Target batch does not exist or is inactive.';
  end if;

  select batch_id into v_old_batch_id
  from public.student_batch_memberships
  where student_id = p_student_id and is_active = true
  for update;

  if v_old_batch_id = p_new_batch_id then
    raise exception 'Student is already assigned to this batch.';
  end if;

  if v_old_batch_id is not null then
    update public.student_batch_memberships
    set is_active = false,
        left_at = now(),
        transfer_reason = coalesce(nullif(trim(p_reason), ''), 'Transferred to another batch')
    where student_id = p_student_id and is_active = true;
  end if;

  insert into public.student_batch_memberships (
    student_id, batch_id, is_active, joined_at, assigned_by, transfer_reason
  )
  values (
    p_student_id, p_new_batch_id, true, now(), v_uid,
    nullif(trim(p_reason), '')
  )
  returning * into v_new;

  perform private.write_audit_log(
    v_uid, 'student.batch_transferred', 'profile', p_student_id,
    jsonb_build_object('from_batch_id', v_old_batch_id, 'to_batch_id', p_new_batch_id)
  );

  insert into public.notifications (recipient_id, type, title, message, link_path)
  values (
    p_student_id, 'batch_transfer', 'Batch Updated',
    'Your active batch assignment has been updated by the administrator.',
    '/student'
  );

  return v_new;
end;
$$;

-- 4. Atomic teacher assignment for (batch, subject) — replaces prior active teacher cleanly
create or replace function public.assign_teacher_subject(
  p_teacher_id uuid,
  p_batch_id uuid,
  p_subject_id uuid
)
returns public.teacher_subject_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_old_teacher_id uuid;
  v_new public.teacher_subject_assignments%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can assign teachers.';
  end if;

  select role into v_role from public.profiles where id = p_teacher_id and is_active = true;
  if v_role is distinct from 'teacher' then
    raise exception 'Target account must be an active teacher.';
  end if;

  if not exists (select 1 from public.batches where id = p_batch_id and is_active = true) then
    raise exception 'Target batch does not exist or is inactive.';
  end if;
  if not exists (select 1 from public.subjects where id = p_subject_id and is_active = true) then
    raise exception 'Target subject does not exist or is inactive.';
  end if;

  select teacher_id into v_old_teacher_id
  from public.teacher_subject_assignments
  where batch_id = p_batch_id and subject_id = p_subject_id and is_active = true
  for update;

  if v_old_teacher_id = p_teacher_id then
    raise exception 'This teacher is already assigned to the selected batch and subject.';
  end if;

  if v_old_teacher_id is not null then
    update public.teacher_subject_assignments
    set is_active = false, ended_at = now()
    where batch_id = p_batch_id and subject_id = p_subject_id and is_active = true;
  end if;

  insert into public.teacher_subject_assignments (
    teacher_id, batch_id, subject_id, is_active, assigned_by, assigned_at
  )
  values (p_teacher_id, p_batch_id, p_subject_id, true, v_uid, now())
  returning * into v_new;

  perform private.write_audit_log(
    v_uid, 'teacher.subject_assigned', 'teacher_subject_assignment', v_new.id,
    jsonb_build_object(
      'teacher_id', p_teacher_id,
      'previous_teacher_id', v_old_teacher_id,
      'batch_id', p_batch_id,
      'subject_id', p_subject_id
    )
  );

  insert into public.notifications (recipient_id, type, title, message, link_path)
  values (
    p_teacher_id, 'assignment_updated', 'New Batch & Subject Allocation',
    'You have been assigned a new batch and subject allocation.',
    '/teacher'
  );

  return v_new;
end;
$$;

-- 5. Start or resume a student attempt (pinned to assignment's practical_version)
create or replace function public.start_student_attempt(p_assignment_id uuid)
returns public.student_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assign public.practical_assignments%rowtype;
  v_existing public.student_attempts%rowtype;
  v_attempt_count integer;
  v_perm_id uuid;
  v_new public.student_attempts%rowtype;
begin
  if not private.is_student() then
    raise exception 'Only active students with an updated password can start practical attempts.';
  end if;

  select * into v_assign from public.practical_assignments where id = p_assignment_id;
  if not found or not v_assign.is_open then
    raise exception 'This practical assignment is not open.';
  end if;

  if not private.student_in_active_batch(v_assign.batch_id) then
    raise exception 'You are not enrolled in the batch assigned to this practical.';
  end if;

  -- Return active draft if one already exists
  select * into v_existing
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid
    and status = 'in_progress'
  for update;

  if found then
    return v_existing;
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid;

  if v_attempt_count > 0 then
    -- Subsequent attempts require an unconsumed one-time resubmission permission
    select id into v_perm_id
    from public.resubmission_permissions
    where practical_assignment_id = p_assignment_id
      and student_id = v_uid
      and consumed_at is null
      and is_revoked = false
    for update;

    if v_perm_id is null then
      raise exception 'You have already submitted this practical. Request resubmission permission from your teacher.';
    end if;
  end if;

  insert into public.student_attempts (
    practical_assignment_id, practical_version_id, student_id,
    batch_id_snapshot, attempt_number, status, resubmission_permission_id
  )
  values (
    p_assignment_id, v_assign.practical_version_id, v_uid,
    v_assign.batch_id, v_attempt_count + 1, 'in_progress', v_perm_id
  )
  returning * into v_new;

  if v_perm_id is not null then
    update public.resubmission_permissions
    set consumed_at = now(),
        consumed_by_attempt_id = v_new.id
    where id = v_perm_id;
  end if;

  return v_new;
end;
$$;

-- 6. Submit attempt & run deterministic server-side objective auto-grading
create or replace function public.submit_student_attempt(p_attempt_id uuid)
returns public.student_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_att public.student_attempts%rowtype;
  v_assign public.practical_assignments%rowtype;
  v_act record;
  v_resp record;
  v_is_correct boolean;
  v_marks numeric(6, 2);
  v_auto_total numeric(6, 2) := 0;
  v_has_auto boolean := false;
  v_is_late boolean := false;
  v_teacher_id uuid;
  v_submitted_at timestamptz := now();
  v_expected_arr jsonb;
  v_actual_arr jsonb;
  v_expected_str text;
  v_actual_str text;
  v_case_sensitive boolean;
begin
  if not private.is_student() then
    raise exception 'Only active students with an updated password can submit attempts.';
  end if;

  select * into v_att
  from public.student_attempts
  where id = p_attempt_id and student_id = v_uid
  for update;

  if not found then
    raise exception 'Attempt not found.';
  end if;
  if v_att.status <> 'in_progress' then
    raise exception 'This attempt has already been submitted.';
  end if;

  select * into v_assign
  from public.practical_assignments
  where id = v_att.practical_assignment_id;

  if v_assign.due_at is not null and v_submitted_at > v_assign.due_at then
    v_is_late := true;
  end if;

  for v_act in
    select id, activity_type, grading_mode, answer_key_json, max_marks
    from public.practical_activities
    where practical_version_id = v_att.practical_version_id
  loop
    if v_act.grading_mode = 'auto' then
      v_has_auto := true;
      v_is_correct := false;
      v_marks := 0;

      select * into v_resp
      from public.attempt_responses
      where attempt_id = p_attempt_id and activity_id = v_act.id;

      if found and v_act.answer_key_json is not null then
        if v_act.activity_type = 'single_choice' then
          v_expected_str := lower(trim(coalesce(v_act.answer_key_json ->> 'correctOptionId', '')));
          v_actual_str := lower(trim(coalesce(v_resp.response_json ->> 'selectedOptionId', '')));
          v_is_correct := (v_expected_str <> '' and v_actual_str = v_expected_str);
        elsif v_act.activity_type = 'multiple_choice' then
          select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
          into v_expected_arr
          from jsonb_array_elements_text(coalesce(v_act.answer_key_json -> 'correctOptionIds', '[]'::jsonb)) as x;

          select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
          into v_actual_arr
          from jsonb_array_elements_text(coalesce(v_resp.response_json -> 'selectedOptionIds', '[]'::jsonb)) as x;

          v_is_correct := (jsonb_array_length(v_expected_arr) > 0 and v_actual_arr = v_expected_arr);
        elsif v_act.activity_type = 'command_text' then
          v_case_sensitive := coalesce((v_act.answer_key_json ->> 'caseSensitive')::boolean, false);
          v_actual_str := trim(coalesce(v_resp.response_json ->> 'text', ''));
          if not v_case_sensitive then
            v_actual_str := lower(v_actual_str);
          end if;
          v_is_correct := exists (
            select 1
            from jsonb_array_elements_text(coalesce(v_act.answer_key_json -> 'acceptedAnswers', '[]'::jsonb)) as a
            where (case when v_case_sensitive then trim(a) else lower(trim(a)) end) = v_actual_str
          );
        end if;

        if v_is_correct then
          v_marks := v_act.max_marks;
        end if;

        update public.attempt_responses
        set is_correct = v_is_correct,
            auto_marks = v_marks
        where id = v_resp.id;

        v_auto_total := v_auto_total + v_marks;
      end if;
    end if;
  end loop;

  update public.student_attempts
  set status = 'submitted',
      submitted_at = v_submitted_at,
      is_late = v_is_late,
      auto_score = case when v_has_auto then v_auto_total else null end
  where id = p_attempt_id
  returning * into v_att;

  perform private.write_audit_log(
    v_uid, 'attempt.submitted', 'student_attempt', v_att.id,
    jsonb_build_object('assignment_id', v_att.practical_assignment_id, 'attempt_number', v_att.attempt_number, 'is_late', v_is_late)
  );

  select teacher_id into v_teacher_id
  from public.teacher_subject_assignments
  where batch_id = v_assign.batch_id
    and subject_id = v_assign.subject_id
    and is_active = true;

  if v_teacher_id is not null then
    insert into public.notifications (recipient_id, type, title, message, link_path)
    values (
      v_teacher_id, 'submission_received', 'New Practical Submission',
      case when v_is_late then 'A late practical submission is ready for review.' else 'A student submitted a practical for review.' end,
      '/teacher/attempts/' || v_att.id::text
    );
  end if;

  return v_att;
end;
$$;

-- 7. Teacher/Admin save draft or publish evaluation (+ optional rubric scores)
create or replace function public.save_evaluation(
  p_attempt_id uuid,
  p_total_marks numeric,
  p_feedback text default '',
  p_publish boolean default false,
  p_rubric jsonb default '[]'::jsonb
)
returns public.evaluations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_att public.student_attempts%rowtype;
  v_max_marks numeric(6, 2);
  v_eval public.evaluations%rowtype;
  v_item jsonb;
begin
  if not (private.is_admin() or (private.is_teacher() and private.teacher_owns_attempt(p_attempt_id))) then
    raise exception 'You are not authorized to evaluate this attempt.';
  end if;

  select * into v_att from public.student_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'Attempt not found.';
  end if;
  if v_att.status = 'in_progress' then
    raise exception 'Cannot evaluate an attempt that has not been submitted yet.';
  end if;

  select max_marks into v_max_marks
  from public.practical_versions
  where id = v_att.practical_version_id;

  if p_total_marks < 0 or p_total_marks > v_max_marks then
    raise exception 'Marks must be between 0 and %.', v_max_marks;
  end if;

  insert into public.evaluations (
    attempt_id, evaluated_by, total_marks, max_marks, feedback,
    is_published, published_at
  )
  values (
    p_attempt_id, v_uid, p_total_marks, v_max_marks, coalesce(p_feedback, ''),
    p_publish, case when p_publish then now() else null end
  )
  on conflict (attempt_id) do update
    set evaluated_by = v_uid,
        total_marks = excluded.total_marks,
        max_marks = excluded.max_marks,
        feedback = excluded.feedback,
        is_published = excluded.is_published,
        published_at = case
          when excluded.is_published then coalesce(public.evaluations.published_at, now())
          else public.evaluations.published_at
        end
  returning * into v_eval;

  if jsonb_typeof(p_rubric) = 'array' then
    delete from public.activity_rubric_scores where evaluation_id = v_eval.id;
    for v_item in select * from jsonb_array_elements(p_rubric)
    loop
      insert into public.activity_rubric_scores (evaluation_id, activity_id, marks_awarded, remarks)
      values (
        v_eval.id,
        (v_item ->> 'activity_id')::uuid,
        coalesce((v_item ->> 'marks_awarded')::numeric, 0),
        coalesce(v_item ->> 'remarks', '')
      );
    end loop;
  end if;

  if p_publish then
    update public.student_attempts set status = 'evaluated' where id = p_attempt_id;

    insert into public.notifications (recipient_id, type, title, message, link_path)
    values (
      v_att.student_id, 'result_published', 'Practical Result Published',
      'Your marks and teacher feedback are now available.',
      '/student/results'
    );
  end if;

  perform private.write_audit_log(
    v_uid,
    case when p_publish then 'evaluation.published' else 'evaluation.draft_saved' end,
    'evaluation', v_eval.id,
    jsonb_build_object('attempt_id', p_attempt_id, 'total_marks', p_total_marks)
  );

  return v_eval;
end;
$$;

-- 8. Grant one-time controlled resubmission permission
create or replace function public.grant_resubmission_permission(
  p_assignment_id uuid,
  p_student_id uuid,
  p_reason text default ''
)
returns public.resubmission_permissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_perm public.resubmission_permissions%rowtype;
begin
  if not (private.is_admin() or (private.is_teacher() and private.teacher_owns_assignment(p_assignment_id))) then
    raise exception 'You are not authorized to grant resubmission for this assignment.';
  end if;

  if not exists (
    select 1 from public.student_attempts
    where practical_assignment_id = p_assignment_id
      and student_id = p_student_id
      and status in ('submitted', 'evaluated')
  ) then
    raise exception 'Student has no submitted attempt to resubmit.';
  end if;

  insert into public.resubmission_permissions (
    practical_assignment_id, student_id, granted_by, reason
  )
  values (p_assignment_id, p_student_id, v_uid, coalesce(p_reason, ''))
  returning * into v_perm;

  perform private.write_audit_log(
    v_uid, 'resubmission.granted', 'resubmission_permission', v_perm.id,
    jsonb_build_object('assignment_id', p_assignment_id, 'student_id', p_student_id)
  );

  insert into public.notifications (recipient_id, type, title, message, link_path)
  values (
    p_student_id, 'resubmission_granted', 'Resubmission Allowed',
    'You have been granted one resubmission opportunity for an assigned practical.',
    '/student/practicals/' || p_assignment_id::text
  );

  return v_perm;
end;
$$;

-- 9. Submit password reset request (enumeration-safe, rate-limited)
create or replace function public.submit_password_reset_request(p_identifier text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := trim(coalesce(p_identifier, ''));
  v_bucket text;
  v_rl record;
  v_user_id uuid;
begin
  if v_clean = '' then
    raise exception 'Please enter your Enrollment Number or Email.';
  end if;

  v_bucket := 'prr:' || lower(v_clean);
  select * into v_rl from private.auth_rate_limits where bucket_key = v_bucket for update;
  if found and v_rl.window_started_at > now() - interval '15 minutes' and v_rl.attempt_count >= 5 then
    return jsonb_build_object(
      'submitted', true,
      'message', 'If an active account matches this identifier, your reset request has been submitted to the administrator.'
    );
  end if;

  insert into private.auth_rate_limits (bucket_key, attempt_count, window_started_at)
  values (v_bucket, 1, now())
  on conflict (bucket_key) do update
    set attempt_count = case
      when private.auth_rate_limits.window_started_at <= now() - interval '15 minutes' then 1
      else private.auth_rate_limits.attempt_count + 1
    end,
    window_started_at = case
      when private.auth_rate_limits.window_started_at <= now() - interval '15 minutes' then now()
      else private.auth_rate_limits.window_started_at
    end;

  select p.id into v_user_id
  from public.profiles p
  where p.is_active = true
    and (
      (p.email is not null and lower(trim(p.email)) = lower(v_clean))
      or (p.enrollment_number is not null and upper(trim(p.enrollment_number)) = upper(v_clean))
    )
  limit 1;

  if v_user_id is not null and not exists (
    select 1 from public.password_reset_requests
    where user_id = v_user_id and status = 'pending'
  ) then
    insert into public.password_reset_requests (user_id, identifier_submitted, status)
    values (v_user_id, v_clean, 'pending');

    perform private.write_audit_log(
      null, 'password_reset.requested', 'profile', v_user_id,
      jsonb_build_object('source', 'login_form')
    );
  end if;

  return jsonb_build_object(
    'submitted', true,
    'message', 'If an active account matches this identifier, your reset request has been submitted to the administrator.'
  );
end;
$$;

-- Restrict RPC execute grants strictly
revoke all on function public.publish_practical_version(uuid) from public, anon;
grant execute on function public.publish_practical_version(uuid) to authenticated;

revoke all on function public.clone_practical_version(uuid) from public, anon;
grant execute on function public.clone_practical_version(uuid) to authenticated;

revoke all on function public.transfer_student_batch(uuid, uuid, text) from public, anon;
grant execute on function public.transfer_student_batch(uuid, uuid, text) to authenticated;

revoke all on function public.assign_teacher_subject(uuid, uuid, uuid) from public, anon;
grant execute on function public.assign_teacher_subject(uuid, uuid, uuid) to authenticated;

revoke all on function public.start_student_attempt(uuid) from public, anon;
grant execute on function public.start_student_attempt(uuid) to authenticated;

revoke all on function public.submit_student_attempt(uuid) from public, anon;
grant execute on function public.submit_student_attempt(uuid) to authenticated;

revoke all on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) from public, anon;
grant execute on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) to authenticated;

revoke all on function public.grant_resubmission_permission(uuid, uuid, text) from public, anon;
grant execute on function public.grant_resubmission_permission(uuid, uuid, text) to authenticated;

revoke all on function public.submit_password_reset_request(text) from public;
grant execute on function public.submit_password_reset_request(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
