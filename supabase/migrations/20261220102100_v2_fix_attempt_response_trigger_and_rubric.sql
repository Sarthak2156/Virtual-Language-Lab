-- ============================================================================
-- Migration 021: Fix validate_attempt_response() RLS Visibility & Student
--                Published Rubric Score Access
--   Root Cause:
--     private.validate_attempt_response() was defined without SECURITY DEFINER.
--     When a student inserted/updated public.attempt_responses, the trigger
--     queried public.practical_activities under the student's RLS context, which
--     intentionally has no student SELECT policy (to protect answer_key_json).
--     As a result v_act_ver was always NULL and raised:
--     "Activity does not belong to this attempt's practical version."
--   Fix:
--     1. Make private.validate_attempt_response() SECURITY DEFINER with
--        set search_path = '' so it validates activity_id -> practical_version_id
--        server-side without exposing practical_activities or answer keys.
--     2. Allow students to SELECT their own published activity_rubric_scores
--        only after evaluations.is_published = true.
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
begin
  select practical_version_id, status
  into v_attempt_ver, v_attempt_status
  from public.student_attempts
  where id = new.attempt_id;

  if v_attempt_ver is null then
    raise exception 'Attempt not found.';
  end if;

  if (select auth.uid()) is not null and v_attempt_status <> 'in_progress' then
    raise exception 'Cannot modify responses after the attempt has been submitted.';
  end if;

  select practical_version_id into v_act_ver
  from public.practical_activities
  where id = new.activity_id;

  if v_act_ver is null or v_act_ver <> v_attempt_ver then
    raise exception 'Activity does not belong to this attempt''s practical version.';
  end if;

  -- Prevent clients from forging auto-grading results
  if (select auth.uid()) is not null then
    new.is_correct := case when tg_op = 'UPDATE' then old.is_correct else null end;
    new.auto_marks := case when tg_op = 'UPDATE' then old.auto_marks else null end;
  end if;

  return new;
end;
$$;

drop policy if exists rubric_select_student_published on public.activity_rubric_scores;
create policy rubric_select_student_published on public.activity_rubric_scores
  for select to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1
      from public.evaluations e
      where e.id = activity_rubric_scores.evaluation_id
        and e.is_published = true
        and private.student_owns_attempt(e.attempt_id)
    )
  );

commit;

notify pgrst, 'reload schema';
