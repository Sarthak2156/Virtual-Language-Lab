-- ============================================================================
-- Migration 037: Harden publish_practical_version() Against Visually Empty
--                Rich-Text HTML Prompts (e.g. <p></p>, <p><br></p>, &nbsp;)
--   Preserves all existing validation, authorization, immutability, and
--   audit logging from Migration 027.
-- ============================================================================

begin;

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
  v_prompt_text text;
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

    v_prompt_text := trim(
      regexp_replace(
        replace(replace(coalesce(v_act.prompt, ''), '&nbsp;', ' '), '&#160;', ' '),
        '<[^>]+>',
        ' ',
        'g'
      )
    );
    if v_prompt_text = '' then
      raise exception 'Question #% prompt cannot be empty.', v_act.sort_order;
    end if;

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

revoke all on function public.publish_practical_version(uuid) from public, anon;
grant execute on function public.publish_practical_version(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
