-- ============================================================================
-- Migration 026: Fix ar_validate Trigger Wiping Auto-Graded Marks &
--                Recompute Auto-Score Reliably on Submit and Evaluation
--   Root cause:
--     private.validate_attempt_response() (trigger ar_validate on
--     attempt_responses) reset new.is_correct and new.auto_marks to
--     old.is_correct / old.auto_marks (NULL) whenever auth.uid() was non-null,
--     even when called inside SECURITY DEFINER submit_student_attempt().
--   Fix:
--     1. Allow trusted server-side grading inside private.validate_attempt_response()
--        only when transaction-local vll.approved_auto_grade = 'true'.
--     2. Extract private.grade_attempt_auto_responses(uuid) and invoke it from
--        both submit_student_attempt() and save_evaluation() (for submitted or
--        ungraded attempts) so attempt_responses.is_correct, auto_marks, and
--        student_attempts.auto_score are always persisted and consistent.
--     3. Non-destructively backfill existing submitted/evaluated attempts whose
--        auto-graded attempt_responses still have auto_marks IS NULL.
-- ============================================================================

begin;

create or replace function private.validate_attempt_response()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt_ver uuid;
  v_attempt_status text;
  v_act_ver uuid;
  v_approved_grade text := coalesce(current_setting('vll.approved_auto_grade', true), '');
begin
  select practical_version_id, status
  into v_attempt_ver, v_attempt_status
  from public.student_attempts
  where id = new.attempt_id;

  if v_attempt_ver is null then
    raise exception 'Attempt not found.';
  end if;

  if (select auth.uid()) is not null
     and v_approved_grade <> 'true'
     and v_attempt_status <> 'in_progress' then
    raise exception 'Cannot modify responses after the attempt has been submitted.';
  end if;

  select practical_version_id into v_act_ver
  from public.practical_activities
  where id = new.activity_id;

  if v_act_ver is null or v_act_ver <> v_attempt_ver then
    raise exception 'Activity does not belong to this attempt''s practical version.';
  end if;

  -- Prevent clients from forging auto-grading results; only trusted server RPCs
  -- setting transaction-local vll.approved_auto_grade = 'true' may write them.
  if (select auth.uid()) is not null and v_approved_grade <> 'true' then
    new.is_correct := case when tg_op = 'UPDATE' then old.is_correct else null end;
    new.auto_marks := case when tg_op = 'UPDATE' then old.auto_marks else null end;
  end if;

  return new;
end;
$$;

create or replace function private.grade_attempt_auto_responses(p_attempt_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_att public.student_attempts%rowtype;
  v_act record;
  v_resp record;
  v_is_correct boolean;
  v_marks numeric(6, 2);
  v_auto_total numeric(6, 2) := 0;
  v_has_auto boolean := false;
  v_expected_arr jsonb;
  v_actual_arr jsonb;
  v_actual_str text;
  v_expected_str text;
  v_case_sensitive boolean;
  v_scenario jsonb;
  v_matches integer;
begin
  select * into v_att
  from public.student_attempts
  where id = p_attempt_id
  for update;

  if not found then
    raise exception 'Attempt not found.';
  end if;

  perform set_config('vll.approved_auto_grade', 'true', true);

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

      if found then
        if v_act.answer_key_json is not null
           and jsonb_typeof(v_act.answer_key_json) = 'object'
           and v_resp.response_json is not null
           and jsonb_typeof(v_resp.response_json) = 'object' then

          if v_act.activity_type = 'single_choice' then
            v_expected_str := lower(trim(coalesce(
              v_act.answer_key_json ->> 'correctOptionId',
              v_act.answer_key_json ->> 'correct_option_id',
              ''
            )));
            v_actual_str := lower(trim(coalesce(
              v_resp.response_json ->> 'selectedOptionId',
              v_resp.response_json ->> 'selected_option_id',
              v_resp.response_json ->> 'optionId',
              v_resp.response_json ->> 'value',
              ''
            )));
            v_is_correct := (v_expected_str <> '' and v_actual_str = v_expected_str);

          elsif v_act.activity_type = 'multiple_choice' then
            if jsonb_typeof(v_act.answer_key_json -> 'correctOptionIds') = 'array'
               and jsonb_typeof(v_resp.response_json -> 'selectedOptionIds') = 'array' then
              select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
              into v_expected_arr
              from jsonb_array_elements_text(v_act.answer_key_json -> 'correctOptionIds') as x;

              select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
              into v_actual_arr
              from jsonb_array_elements_text(v_resp.response_json -> 'selectedOptionIds') as x;

              v_is_correct := (jsonb_array_length(v_expected_arr) > 0 and v_actual_arr = v_expected_arr);
            end if;

          elsif v_act.activity_type = 'command_text' then
            if jsonb_typeof(v_act.answer_key_json -> 'acceptedAnswers') = 'array'
               and jsonb_typeof(v_resp.response_json -> 'text') = 'string' then
              v_case_sensitive := coalesce((v_act.answer_key_json ->> 'caseSensitive')::boolean, false);
              v_actual_str := trim(coalesce(v_resp.response_json ->> 'text', ''));
              if not v_case_sensitive then
                v_actual_str := lower(v_actual_str);
              end if;
              v_is_correct := exists (
                select 1
                from jsonb_array_elements_text(v_act.answer_key_json -> 'acceptedAnswers') as a
                where (case when v_case_sensitive then trim(a) else lower(trim(a)) end) = v_actual_str
              );
            end if;

          elsif v_act.activity_type = 'short_answer'
                and coalesce(v_act.answer_key_json ->> 'mode', '') = 'scenario_details' then
            if jsonb_typeof(v_resp.response_json -> 'text') = 'string' then
              v_scenario := private.get_demo_email_scenario(v_att.student_id, v_att.practical_assignment_id);
              v_actual_str := lower(trim(coalesce(v_resp.response_json ->> 'text', '')));
              v_matches := 0;

              if v_actual_str <> '' and v_scenario is not null then
                if position(lower(v_scenario ->> 'company') in v_actual_str) > 0 then v_matches := v_matches + 1; end if;
                if position(lower(v_scenario ->> 'role') in v_actual_str) > 0 then v_matches := v_matches + 1; end if;
                if position(lower(v_scenario ->> 'duration') in v_actual_str) > 0 then v_matches := v_matches + 1; end if;
                if position(lower(v_scenario ->> 'project') in v_actual_str) > 0 then v_matches := v_matches + 1; end if;
                if position(lower(replace(replace(v_scenario ->> 'hrManager', 'Ms. ', ''), 'Mr. ', '')) in v_actual_str) > 0 then
                  v_matches := v_matches + 1;
                end if;
                if exists (
                  select 1
                  from unnest(string_to_array(lower(v_scenario ->> 'skill'), ',')) as tok
                  where length(trim(tok)) >= 2 and position(trim(tok) in v_actual_str) > 0
                ) then
                  v_matches := v_matches + 1;
                end if;
              end if;

              if v_matches >= 2 then
                v_is_correct := true;
                v_marks := v_act.max_marks;
              elsif v_matches = 1 then
                v_is_correct := false;
                v_marks := least(1, v_act.max_marks);
              end if;
            end if;
          end if;

          if v_is_correct and v_marks = 0 then
            v_marks := v_act.max_marks;
          end if;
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
  set auto_score = case when v_has_auto then v_auto_total else null end
  where id = p_attempt_id;

  return case when v_has_auto then v_auto_total else 0 end;
end;
$$;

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
  v_is_late boolean := false;
  v_teacher_id uuid;
  v_submitted_at timestamptz := now();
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

  perform private.grade_attempt_auto_responses(p_attempt_id);

  update public.student_attempts
  set status = 'submitted',
      submitted_at = v_submitted_at,
      is_late = v_is_late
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
  v_existing public.evaluations%rowtype;
  v_eval public.evaluations%rowtype;
  v_item jsonb;
  v_act_id_text text;
  v_act_id uuid;
  v_act_max numeric(6, 2);
  v_act_mode text;
  v_marks_text text;
  v_rubric_marks numeric(6, 2);
  v_auto_earned numeric(6, 2) := 0;
  v_manual_max numeric(6, 2) := 0;
  v_manual_count integer := 0;
  v_manual_rubric_sum numeric(6, 2) := 0;
  v_seen_ids uuid[] := array[]::uuid[];
  v_validated_rubric jsonb := '[]'::jsonb;
begin
  if not (private.is_admin() or (private.is_teacher() and private.teacher_owns_attempt(p_attempt_id))) then
    raise exception 'You are not authorized to evaluate this attempt.';
  end if;

  select * into v_att from public.student_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'Attempt not found.';
  end if;
  if v_att.status not in ('submitted', 'evaluated') then
    raise exception 'Only submitted or evaluated attempts can be evaluated (current status: %).', v_att.status;
  end if;

  select * into v_existing from public.evaluations where attempt_id = p_attempt_id for update;
  if found and v_existing.is_published and not p_publish then
    raise exception 'Published evaluations cannot be reverted to draft.';
  end if;

  -- Recompute server-verified auto-graded marks when submitted or missing auto_marks
  if v_att.status = 'submitted' or exists (
    select 1
    from public.practical_activities pa
    join public.attempt_responses ar
      on ar.activity_id = pa.id and ar.attempt_id = p_attempt_id
    where pa.practical_version_id = v_att.practical_version_id
      and pa.grading_mode = 'auto'
      and ar.auto_marks is null
  ) then
    perform private.grade_attempt_auto_responses(p_attempt_id);
  end if;

  select max_marks into v_max_marks
  from public.practical_versions
  where id = v_att.practical_version_id;

  select coalesce(sum(coalesce(ar.auto_marks, 0)), 0)
  into v_auto_earned
  from public.practical_activities pa
  left join public.attempt_responses ar
    on ar.activity_id = pa.id and ar.attempt_id = p_attempt_id
  where pa.practical_version_id = v_att.practical_version_id
    and pa.grading_mode = 'auto';

  select count(*), coalesce(sum(pa.max_marks), 0)
  into v_manual_count, v_manual_max
  from public.practical_activities pa
  where pa.practical_version_id = v_att.practical_version_id
    and pa.grading_mode = 'manual';

  if p_total_marks is null or p_total_marks < 0 or p_total_marks > v_max_marks then
    raise exception 'Marks must be between 0 and %.', v_max_marks;
  end if;

  if p_rubric is not null and jsonb_typeof(p_rubric) <> 'array' then
    raise exception 'Rubric must be a JSON array.';
  end if;

  if p_rubric is not null and jsonb_array_length(p_rubric) > 0 then
    for v_item in select * from jsonb_array_elements(p_rubric)
    loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'Each rubric entry must be a JSON object.';
      end if;

      v_act_id_text := trim(coalesce(v_item ->> 'activity_id', ''));
      if v_act_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Invalid activity_id format in rubric.';
      end if;
      v_act_id := v_act_id_text::uuid;

      if v_act_id = any(v_seen_ids) then
        raise exception 'Duplicate activity ID (%) in rubric.', v_act_id;
      end if;
      v_seen_ids := array_append(v_seen_ids, v_act_id);

      if (v_item -> 'marks_awarded') is null
         or jsonb_typeof(v_item -> 'marks_awarded') not in ('number', 'string') then
        raise exception 'Each rubric entry must include numeric marks_awarded.';
      end if;

      v_marks_text := trim(v_item ->> 'marks_awarded');
      if v_marks_text !~ '^-?\d+(\.\d+)?$' then
        raise exception 'Invalid numeric marks_awarded value (%) in rubric.', v_marks_text;
      end if;
      v_rubric_marks := v_marks_text::numeric(6, 2);

      if (v_item -> 'remarks') is not null
         and jsonb_typeof(v_item -> 'remarks') not in ('string', 'null') then
        raise exception 'Invalid remarks value in rubric.';
      end if;

      select max_marks, grading_mode
      into v_act_max, v_act_mode
      from public.practical_activities
      where id = v_act_id
        and practical_version_id = v_att.practical_version_id;

      if v_act_max is null then
        raise exception 'Rubric activity does not belong to this attempt''s practical version.';
      end if;
      if v_act_mode <> 'manual' then
        raise exception 'Rubric marks can only be provided for manual activities.';
      end if;
      if v_rubric_marks < 0 or v_rubric_marks > v_act_max then
        raise exception 'Rubric marks (%) must be between 0 and %.', v_rubric_marks, v_act_max;
      end if;

      v_manual_rubric_sum := v_manual_rubric_sum + v_rubric_marks;
      v_validated_rubric := v_validated_rubric || jsonb_build_array(
        jsonb_build_object(
          'activity_id', v_act_id,
          'marks_awarded', v_rubric_marks,
          'remarks', coalesce(v_item ->> 'remarks', '')
        )
      );
    end loop;
  end if;

  if v_manual_count > 0 then
    if cardinality(v_seen_ids) <> v_manual_count then
      raise exception 'Incomplete rubric: expected scores for all % manual activity/activities.', v_manual_count;
    end if;
    if abs(p_total_marks - (v_auto_earned + v_manual_rubric_sum)) > 0.01 then
      raise exception 'Final total (%) must equal auto-graded marks (%) plus manual marks (%).', p_total_marks, v_auto_earned, v_manual_rubric_sum;
    end if;
  elsif abs(p_total_marks - v_auto_earned) > 0.01 then
    raise exception 'Final total (%) must equal auto-graded marks (%).', p_total_marks, v_auto_earned;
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

  delete from public.activity_rubric_scores where evaluation_id = v_eval.id;
  if jsonb_array_length(v_validated_rubric) > 0 then
    for v_item in select * from jsonb_array_elements(v_validated_rubric)
    loop
      insert into public.activity_rubric_scores (evaluation_id, activity_id, marks_awarded, remarks)
      values (
        v_eval.id,
        (v_item ->> 'activity_id')::uuid,
        (v_item ->> 'marks_awarded')::numeric(6, 2),
        coalesce(v_item ->> 'remarks', '')
      );
    end loop;
  end if;

  if p_publish then
    update public.student_attempts set status = 'evaluated' where id = p_attempt_id;

    if not coalesce(v_existing.is_published, false) then
      insert into public.notifications (recipient_id, type, title, message, link_path)
      values (
        v_att.student_id, 'result_published', 'Practical Result Published',
        'Your marks and teacher feedback are now available.',
        '/student/results'
      );
    end if;
  end if;

  perform private.write_audit_log(
    v_uid,
    case when p_publish then 'evaluation.published' else 'evaluation.draft_saved' end,
    'evaluation', v_eval.id,
    jsonb_build_object(
      'attempt_id', p_attempt_id,
      'auto_earned', v_auto_earned,
      'total_marks', p_total_marks
    )
  );

  return v_eval;
end;
$$;

-- Non-destructive backfill for existing submitted/evaluated attempts with ungraded auto responses
do $$
declare
  v_att_id uuid;
begin
  for v_att_id in
    select distinct sa.id
    from public.student_attempts sa
    join public.practical_activities pa
      on pa.practical_version_id = sa.practical_version_id
     and pa.grading_mode = 'auto'
    join public.attempt_responses ar
      on ar.attempt_id = sa.id
     and ar.activity_id = pa.id
    where sa.status in ('submitted', 'evaluated')
      and ar.auto_marks is null
  loop
    perform private.grade_attempt_auto_responses(v_att_id);
  end loop;
end;
$$;

revoke all on function private.grade_attempt_auto_responses(uuid) from public, anon, authenticated;
grant execute on function private.grade_attempt_auto_responses(uuid) to service_role;

-- Defense-in-depth: authenticated clients may only insert/update response_json,
-- never is_correct or auto_marks (even if attempting to manipulate custom GUCs).
revoke insert, update on table public.attempt_responses from authenticated;
grant select on table public.attempt_responses to authenticated;
grant insert (attempt_id, activity_id, response_json) on table public.attempt_responses to authenticated;
grant update (response_json) on table public.attempt_responses to authenticated;

revoke all on function public.submit_student_attempt(uuid) from public, anon;
grant execute on function public.submit_student_attempt(uuid) to authenticated, service_role;

revoke all on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) from public, anon;
grant execute on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
