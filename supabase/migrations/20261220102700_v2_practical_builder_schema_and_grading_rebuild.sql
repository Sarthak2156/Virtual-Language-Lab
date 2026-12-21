-- ============================================================================
-- Migration 027: Practical Builder Schema Extensions & Authoritative
--                Server-Side Grading / Evaluation Rebuild
--   1. Add is_required to public.practical_activities and expand
--      activity_type CHECK to support Phase 1 & future media upload types.
--   2. Harden attempt_responses privileges (authenticated may only INSERT/UPDATE
--      response_json, never is_correct or auto_marks).
--   3. Replace publish_practical_version() with strict validation of
--      practical_type, options, answer keys, and rubric criteria.
--   4. Replace private.grade_attempt_auto_responses() & submit_student_attempt()
--      with generic, demo-free objective grading and is_required enforcement.
--   5. Replace save_evaluation() with server-verified auto + multi-manual
--      rubric validation and authoritative total computation.
-- ============================================================================

begin;

-- 1. Schema extensions on public.practical_activities
alter table public.practical_activities
  add column if not exists is_required boolean not null default true;

do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'practical_activities'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%activity_type%'
  loop
    execute format('alter table public.practical_activities drop constraint %I', v_conname);
  end loop;
end;
$$;

alter table public.practical_activities
  add constraint pa_activity_type_check check (
    activity_type in (
      'single_choice',
      'multiple_choice',
      'short_answer',
      'long_answer',
      'command_text',
      'email_draft',
      'image_upload',
      'audio_upload',
      'video_upload',
      'document_upload'
    )
  );

-- 2. Harden attempt_responses column privileges & trigger
revoke insert, update on table public.attempt_responses from public, anon, authenticated;
grant select on table public.attempt_responses to authenticated;
grant insert (attempt_id, activity_id, response_json) on table public.attempt_responses to authenticated;
grant update (response_json) on table public.attempt_responses to authenticated;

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

  if (select auth.uid()) is not null and v_approved_grade <> 'true' then
    new.is_correct := case when tg_op = 'UPDATE' then old.is_correct else null end;
    new.auto_marks := case when tg_op = 'UPDATE' then old.auto_marks else null end;
  end if;

  return new;
end;
$$;

-- 3. Strict publish_practical_version(uuid)
create or replace function public.publish_practical_version(p_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver public.practical_versions%rowtype;
  v_count integer := 0;
  v_sum numeric(10, 2) := 0;
  v_act record;
  v_opts jsonb;
  v_correct_id text;
  v_correct_ids jsonb;
  v_accepted jsonb;
  v_rubric jsonb;
  v_rubric_sum numeric(10, 2);
  v_crit jsonb;
  v_crit_marks_text text;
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

  for v_act in
    select *
    from public.practical_activities
    where practical_version_id = p_version_id
    order by sort_order
  loop
    v_count := v_count + 1;
    v_sum := v_sum + coalesce(v_act.max_marks, 0);

    if v_ver.practical_type = 'objective' and v_act.grading_mode <> 'auto' then
      raise exception 'Objective practicals cannot contain manual-graded question #%.', v_act.sort_order;
    end if;
    if v_ver.practical_type = 'written' and v_act.grading_mode <> 'manual' then
      raise exception 'Written practicals cannot contain auto-graded question #%.', v_act.sort_order;
    end if;

    if v_act.grading_mode = 'auto' then
      if v_act.activity_type not in ('single_choice', 'multiple_choice', 'command_text') then
        raise exception 'Question #% (%) does not support automatic grading.', v_act.sort_order, v_act.activity_type;
      end if;
      if v_act.answer_key_json is null or jsonb_typeof(v_act.answer_key_json) <> 'object' then
        raise exception 'Question #% requires a valid answer key before publishing.', v_act.sort_order;
      end if;
    end if;

    if v_act.activity_type in ('single_choice', 'multiple_choice') then
      v_opts := v_act.config_json -> 'options';
      if v_opts is null or jsonb_typeof(v_opts) <> 'array' or jsonb_array_length(v_opts) < 2 then
        raise exception 'Question #% requires at least 2 answer options.', v_act.sort_order;
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_opts) as o
        where trim(coalesce(o ->> 'id', '')) = ''
           or trim(coalesce(o ->> 'text', '')) = ''
      ) then
        raise exception 'Question #% options must each have a valid ID and non-empty text.', v_act.sort_order;
      end if;
      if (
        select count(distinct lower(trim(o ->> 'id')))
        from jsonb_array_elements(v_opts) as o
      ) <> jsonb_array_length(v_opts) then
        raise exception 'Question #% contains duplicate option IDs.', v_act.sort_order;
      end if;

      if v_act.grading_mode = 'auto' then
        if v_act.activity_type = 'single_choice' then
          v_correct_id := lower(trim(coalesce(
            v_act.answer_key_json ->> 'correctOptionId',
            v_act.answer_key_json ->> 'correct_option_id',
            ''
          )));
          if v_correct_id = '' or not exists (
            select 1 from jsonb_array_elements(v_opts) as o
            where lower(trim(coalesce(o ->> 'id', ''))) = v_correct_id
          ) then
            raise exception 'Question #% single-choice answer key must reference a valid option.', v_act.sort_order;
          end if;
        else
          v_correct_ids := v_act.answer_key_json -> 'correctOptionIds';
          if v_correct_ids is null or jsonb_typeof(v_correct_ids) <> 'array' or jsonb_array_length(v_correct_ids) = 0 then
            raise exception 'Question #% multiple-select answer key must include at least one option.', v_act.sort_order;
          end if;
          if exists (
            select 1
            from jsonb_array_elements_text(v_correct_ids) as cid
            where not exists (
              select 1 from jsonb_array_elements(v_opts) as o
              where lower(trim(coalesce(o ->> 'id', ''))) = lower(trim(cid))
            )
          ) then
            raise exception 'Question #% multiple-select answer key references an unknown option.', v_act.sort_order;
          end if;
        end if;
      end if;
    elsif v_act.activity_type = 'command_text' and v_act.grading_mode = 'auto' then
      v_accepted := v_act.answer_key_json -> 'acceptedAnswers';
      if v_accepted is null or jsonb_typeof(v_accepted) <> 'array' or jsonb_array_length(v_accepted) = 0 then
        raise exception 'Question #% requires at least one accepted answer.', v_act.sort_order;
      end if;
    end if;

    if v_act.grading_mode = 'manual' and (v_act.config_json -> 'rubric') is not null then
      v_rubric := v_act.config_json -> 'rubric';
      if jsonb_typeof(v_rubric) <> 'array' then
        raise exception 'Question #% rubric must be an array.', v_act.sort_order;
      end if;
      v_rubric_sum := 0;
      for v_crit in select * from jsonb_array_elements(v_rubric)
      loop
        v_crit_marks_text := trim(coalesce(v_crit ->> 'maxMarks', '0'));
        if v_crit_marks_text !~ '^\d+(\.\d+)?$' then
          raise exception 'Question #% rubric criterion has invalid maxMarks.', v_act.sort_order;
        end if;
        v_rubric_sum := v_rubric_sum + v_crit_marks_text::numeric(10, 2);
      end loop;
      if v_rubric_sum > v_act.max_marks then
        raise exception 'Question #% rubric criteria total (%) exceeds question max marks (%).', v_act.sort_order, v_rubric_sum, v_act.max_marks;
      end if;
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'Cannot publish a practical version with no questions.';
  end if;
  if abs(v_sum - v_ver.max_marks) > 0.01 then
    raise exception 'Question marks sum (%) must equal version max_marks (%).', v_sum, v_ver.max_marks;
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

-- 4. Generic, demo-free server-side auto-grading engine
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
  v_expected_str text;
  v_actual_str text;
  v_case_sensitive boolean;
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
            if jsonb_typeof(v_resp.response_json -> 'selectedOptionId') = 'string' then
              v_actual_str := lower(trim(v_resp.response_json ->> 'selectedOptionId'));
            elsif jsonb_typeof(v_resp.response_json -> 'selected_option_id') = 'string' then
              v_actual_str := lower(trim(v_resp.response_json ->> 'selected_option_id'));
            else
              v_actual_str := '';
            end if;
            v_is_correct := (v_expected_str <> '' and v_actual_str = v_expected_str);

          elsif v_act.activity_type = 'multiple_choice' then
            if jsonb_typeof(v_act.answer_key_json -> 'correctOptionIds') = 'array'
               and jsonb_typeof(v_resp.response_json -> 'selectedOptionIds') = 'array' then
              select coalesce(jsonb_agg(distinct lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
              into v_expected_arr
              from jsonb_array_elements_text(v_act.answer_key_json -> 'correctOptionIds') as x
              where trim(x) <> '';

              select coalesce(jsonb_agg(distinct lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
              into v_actual_arr
              from jsonb_array_elements_text(v_resp.response_json -> 'selectedOptionIds') as x
              where trim(x) <> '';

              v_is_correct := (jsonb_array_length(v_expected_arr) > 0 and v_actual_arr = v_expected_arr);
            end if;

          elsif v_act.activity_type = 'command_text' then
            if jsonb_typeof(v_act.answer_key_json -> 'acceptedAnswers') = 'array'
               and jsonb_typeof(v_resp.response_json -> 'text') = 'string' then
              v_case_sensitive := case
                when jsonb_typeof(v_act.answer_key_json -> 'caseSensitive') = 'boolean'
                then (v_act.answer_key_json ->> 'caseSensitive')::boolean
                else false
              end;
              v_actual_str := trim(coalesce(v_resp.response_json ->> 'text', ''));
              if not v_case_sensitive then
                v_actual_str := lower(v_actual_str);
              end if;
              v_is_correct := (v_actual_str <> '') and exists (
                select 1
                from jsonb_array_elements_text(v_act.answer_key_json -> 'acceptedAnswers') as a
                where (case when v_case_sensitive then trim(a) else lower(trim(a)) end) = v_actual_str
              );
            end if;
          end if;

          if v_is_correct then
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

-- 5. Submit student attempt with is_required validation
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
  v_prac_active boolean;
  v_act record;
  v_resp_json jsonb;
  v_answered boolean;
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

  select is_active into v_prac_active from public.practicals where id = v_assign.practical_id;
  if v_prac_active is distinct from true then
    raise exception 'This practical has been archived.';
  end if;

  -- Enforce required questions
  for v_act in
    select id, sort_order, activity_type, is_required
    from public.practical_activities
    where practical_version_id = v_att.practical_version_id
      and is_required = true
    order by sort_order
  loop
    select response_json into v_resp_json
    from public.attempt_responses
    where attempt_id = p_attempt_id and activity_id = v_act.id;

    v_answered := false;
    if v_resp_json is not null and jsonb_typeof(v_resp_json) = 'object' then
      if v_act.activity_type = 'single_choice' then
        v_answered := trim(coalesce(v_resp_json ->> 'selectedOptionId', '')) <> '';
      elsif v_act.activity_type = 'multiple_choice' then
        v_answered := jsonb_typeof(v_resp_json -> 'selectedOptionIds') = 'array'
          and jsonb_array_length(v_resp_json -> 'selectedOptionIds') > 0;
      elsif v_act.activity_type in ('short_answer', 'long_answer', 'command_text') then
        v_answered := trim(coalesce(v_resp_json ->> 'text', '')) <> '';
      elsif v_act.activity_type = 'email_draft' then
        v_answered := trim(coalesce(v_resp_json ->> 'body', '')) <> '';
      else
        v_answered := trim(coalesce(v_resp_json ->> 'fileId', v_resp_json ->> 'url', '')) <> '';
      end if;
    end if;

    if not v_answered then
      raise exception 'Question #% is required. Please provide an answer before submitting.', v_act.sort_order;
    end if;
  end loop;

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

-- 6. Authoritative server-computed evaluation RPC
create or replace function public.save_evaluation(
  p_attempt_id uuid,
  p_total_marks numeric default null,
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
  v_manual_count integer := 0;
  v_manual_rubric_sum numeric(6, 2) := 0;
  v_computed_total numeric(6, 2) := 0;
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

  -- Always ensure auto-graded marks are computed authoritatively on the server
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

  select count(*)
  into v_manual_count
  from public.practical_activities pa
  where pa.practical_version_id = v_att.practical_version_id
    and pa.grading_mode = 'manual';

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

  if v_manual_count > 0 and cardinality(v_seen_ids) <> v_manual_count then
    raise exception 'Incomplete rubric: expected scores for all % manual question(s).', v_manual_count;
  end if;

  v_computed_total := v_auto_earned + v_manual_rubric_sum;
  if v_computed_total < 0 or v_computed_total > v_max_marks then
    raise exception 'Computed total (%) is outside allowed range (0..%).', v_computed_total, v_max_marks;
  end if;
  if p_total_marks is not null and abs(p_total_marks - v_computed_total) > 0.01 then
    raise exception 'Final total (%) must equal auto-graded marks (%) plus manual marks (%).', p_total_marks, v_auto_earned, v_manual_rubric_sum;
  end if;

  insert into public.evaluations (
    attempt_id, evaluated_by, total_marks, max_marks, feedback,
    is_published, published_at
  )
  values (
    p_attempt_id, v_uid, v_computed_total, v_max_marks, coalesce(p_feedback, ''),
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
      'manual_earned', v_manual_rubric_sum,
      'total_marks', v_computed_total
    )
  );

  return v_eval;
end;
$$;

revoke all on function private.grade_attempt_auto_responses(uuid) from public, anon, authenticated;
grant execute on function private.grade_attempt_auto_responses(uuid) to service_role;

revoke all on function public.publish_practical_version(uuid) from public, anon;
grant execute on function public.publish_practical_version(uuid) to authenticated, service_role;

revoke all on function public.submit_student_attempt(uuid) from public, anon;
grant execute on function public.submit_student_attempt(uuid) to authenticated, service_role;

revoke all on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) from public, anon;
grant execute on function public.save_evaluation(uuid, numeric, text, boolean, jsonb) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
