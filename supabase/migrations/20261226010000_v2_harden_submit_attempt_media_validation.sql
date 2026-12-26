-- ============================================================================
-- Migration 032: Harden submit_student_attempt() Media Validation
--   Validates that student media responses (image_upload, audio_upload,
--   video_upload) reference a verified media_assets row with:
--     - valid UUID
--     - scope = 'student_response'
--     - upload_status = 'verified'
--     - owner_id = auth.uid()
--     - attempt_id = p_attempt_id
--     - activity_id = v_act.id
--     - matching media_kind
-- ============================================================================

begin;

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
  v_media_id_text text;
  v_media_id uuid;
  v_expected_kind text;
  v_media_asset record;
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

  -- Enforce required questions and validate student media responses
  for v_act in
    select id, sort_order, activity_type, is_required
    from public.practical_activities
    where practical_version_id = v_att.practical_version_id
    order by sort_order
  loop
    select response_json into v_resp_json
    from public.attempt_responses
    where attempt_id = p_attempt_id and activity_id = v_act.id;

    if v_act.activity_type in ('image_upload', 'audio_upload', 'video_upload') then
      v_media_id_text := '';
      if v_resp_json is not null and jsonb_typeof(v_resp_json) = 'object' then
        v_media_id_text := trim(coalesce(v_resp_json ->> 'fileId', v_resp_json ->> 'mediaId', ''));
      end if;

      if v_media_id_text = '' then
        if v_act.is_required then
          raise exception 'Question #% is required. Please provide an answer before submitting.', v_act.sort_order;
        end if;
        continue;
      end if;

      if v_media_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Question #% contains an invalid media reference.', v_act.sort_order;
      end if;

      v_media_id := v_media_id_text::uuid;
      v_expected_kind := case v_act.activity_type
        when 'image_upload' then 'image'
        when 'audio_upload' then 'audio'
        else 'video'
      end;

      select id, scope, upload_status, owner_id, attempt_id, activity_id, media_kind
      into v_media_asset
      from public.media_assets
      where id = v_media_id;

      if not found then
        raise exception 'Question #% references a missing media upload.', v_act.sort_order;
      end if;
      if v_media_asset.scope <> 'student_response' then
        raise exception 'Question #% media scope is invalid.', v_act.sort_order;
      end if;
      if v_media_asset.upload_status <> 'verified' then
        raise exception 'Question #% media upload is not verified.', v_act.sort_order;
      end if;
      if v_media_asset.owner_id <> v_uid then
        raise exception 'Question #% media does not belong to you.', v_act.sort_order;
      end if;
      if v_media_asset.attempt_id is distinct from p_attempt_id then
        raise exception 'Question #% media does not belong to this attempt.', v_act.sort_order;
      end if;
      if v_media_asset.activity_id is distinct from v_act.id then
        raise exception 'Question #% media does not belong to this question.', v_act.sort_order;
      end if;
      if v_media_asset.media_kind <> v_expected_kind then
        raise exception 'Question #% media type does not match the question.', v_act.sort_order;
      end if;

      continue;
    end if;

    if not v_act.is_required then
      continue;
    end if;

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

revoke all on function public.submit_student_attempt(uuid) from public, anon;
grant execute on function public.submit_student_attempt(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
