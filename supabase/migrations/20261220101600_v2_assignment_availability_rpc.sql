
-- ============================================================================
-- Migration 016: Admin Practical Assignment Availability RPC & Submit Guard
--   1. Adds public.set_practical_assignment_availability(uuid, boolean) for
--      Admin-only enable/disable of practical_assignments.is_open with audit log.
--   2. Updates submit_student_attempt() to block new submissions when a
--      practical assignment is disabled (is_open = false), while preserving
--      all historical attempts, marks, feedback, and version records.
-- ============================================================================

begin;

create or replace function public.set_practical_assignment_availability(
  p_assignment_id uuid,
  p_is_open boolean
)
returns public.practical_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated public.practical_assignments%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can enable or disable practical assignments.';
  end if;

  update public.practical_assignments
  set is_open = coalesce(p_is_open, false)
  where id = p_assignment_id
  returning * into v_updated;

  if not found then
    raise exception 'Practical assignment not found.';
  end if;

  perform private.write_audit_log(
    v_uid,
    case when v_updated.is_open then 'practical_assignment.enabled' else 'practical_assignment.disabled' end,
    'practical_assignment',
    v_updated.id,
    jsonb_build_object(
      'practical_id', v_updated.practical_id,
      'batch_id', v_updated.batch_id,
      'is_open', v_updated.is_open
    )
  );

  return v_updated;
end;
$$;

revoke all on function public.set_practical_assignment_availability(uuid, boolean) from public, anon;
grant execute on function public.set_practical_assignment_availability(uuid, boolean) to authenticated;
grant execute on function public.set_practical_assignment_availability(uuid, boolean) to service_role;

-- Update submit_student_attempt() so disabled assignments cannot receive new submissions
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

  if not found or not v_assign.is_open then
    raise exception 'This practical is currently disabled by the administrator.';
  end if;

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

commit;

notify pgrst, 'reload schema';
