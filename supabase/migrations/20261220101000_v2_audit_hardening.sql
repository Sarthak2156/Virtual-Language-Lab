-- ============================================================================
-- Migration 010: Audit Hardening
--   1. Expose atomic rate-limit RPCs strictly to service_role (keeps private
--      schema unexposed from PostgREST — fixes PGRST106 in student-login).
--   2. Harden save_evaluation(): validate every rubric activity_id belongs to
--      the attempt's practical_version_id, enforce 0..activity.max_marks, and
--      prevent reverting a published evaluation back to draft.
--   3. Enforce soft-deactivation (A5) by removing DELETE from Admin REST
--      policies on historical academic tables.
-- ============================================================================

begin;

-- 1. Service-role-only atomic rate-limit helpers
create or replace function public.check_and_bump_rate_limit(
  p_bucket text,
  p_max integer default 10,
  p_window_seconds integer default 900
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rl record;
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
begin
  if p_bucket is null or trim(p_bucket) = '' then
    return false;
  end if;

  select * into v_rl
  from private.auth_rate_limits
  where bucket_key = p_bucket
  for update;

  if found and v_rl.window_started_at > now() - v_window and v_rl.attempt_count >= p_max then
    return false;
  end if;

  insert into private.auth_rate_limits (bucket_key, attempt_count, window_started_at)
  values (p_bucket, 1, now())
  on conflict (bucket_key) do update
    set attempt_count = case
      when private.auth_rate_limits.window_started_at <= now() - v_window then 1
      else private.auth_rate_limits.attempt_count + 1
    end,
    window_started_at = case
      when private.auth_rate_limits.window_started_at <= now() - v_window then now()
      else private.auth_rate_limits.window_started_at
    end;

  return true;
end;
$$;

create or replace function public.clear_rate_limit(p_bucket text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.auth_rate_limits where bucket_key = p_bucket;
$$;

revoke all on function public.check_and_bump_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_and_bump_rate_limit(text, integer, integer) to service_role;

revoke all on function public.clear_rate_limit(text) from public, anon, authenticated;
grant execute on function public.clear_rate_limit(text) to service_role;

-- 2. Harden save_evaluation()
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
  v_act_id uuid;
  v_act_max numeric(6, 2);
  v_rubric_marks numeric(6, 2);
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

  select * into v_existing from public.evaluations where attempt_id = p_attempt_id for update;
  if found and v_existing.is_published and not p_publish then
    raise exception 'Published evaluations cannot be reverted to draft.';
  end if;

  select max_marks into v_max_marks
  from public.practical_versions
  where id = v_att.practical_version_id;

  if p_total_marks < 0 or p_total_marks > v_max_marks then
    raise exception 'Marks must be between 0 and %.', v_max_marks;
  end if;

  -- Validate every rubric item BEFORE mutating
  if jsonb_typeof(p_rubric) = 'array' then
    for v_item in select * from jsonb_array_elements(p_rubric)
    loop
      v_act_id := (v_item ->> 'activity_id')::uuid;
      v_rubric_marks := coalesce((v_item ->> 'marks_awarded')::numeric, 0);

      select max_marks into v_act_max
      from public.practical_activities
      where id = v_act_id
        and practical_version_id = v_att.practical_version_id;

      if v_act_max is null then
        raise exception 'Rubric activity does not belong to this attempt''s practical version.';
      end if;
      if v_rubric_marks < 0 or v_rubric_marks > v_act_max then
        raise exception 'Rubric marks (%) must be between 0 and %.', v_rubric_marks, v_act_max;
      end if;
    end loop;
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

-- 3. Enforce soft-deactivation (A5): remove DELETE from Admin REST policies
drop policy if exists ay_manage_admin on public.academic_years;
create policy ay_insert_admin on public.academic_years for insert to authenticated with check ((select private.is_admin()));
create policy ay_update_admin on public.academic_years for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists batches_manage_admin on public.batches;
create policy batches_insert_admin on public.batches for insert to authenticated with check ((select private.is_admin()));
create policy batches_update_admin on public.batches for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists subjects_manage_admin on public.subjects;
create policy subjects_insert_admin on public.subjects for insert to authenticated with check ((select private.is_admin()));
create policy subjects_update_admin on public.subjects for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists sbm_manage_admin on public.student_batch_memberships;
create policy sbm_insert_admin on public.student_batch_memberships for insert to authenticated with check ((select private.is_admin()));
create policy sbm_update_admin on public.student_batch_memberships for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists tsa_manage_admin on public.teacher_subject_assignments;
create policy tsa_insert_admin on public.teacher_subject_assignments for insert to authenticated with check ((select private.is_admin()));
create policy tsa_update_admin on public.teacher_subject_assignments for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists practicals_manage_admin on public.practicals;
create policy practicals_insert_admin on public.practicals for insert to authenticated with check ((select private.is_admin()));
create policy practicals_update_admin on public.practicals for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

commit;

notify pgrst, 'reload schema';
