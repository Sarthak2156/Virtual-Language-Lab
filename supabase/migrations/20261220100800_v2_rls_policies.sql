-- ============================================================================
-- Migration 008: Row Level Security policies for all V2 public tables
-- ============================================================================

begin;

alter table public.profiles enable row level security;
alter table public.academic_years enable row level security;
alter table public.batches enable row level security;
alter table public.subjects enable row level security;
alter table public.student_batch_memberships enable row level security;
alter table public.teacher_subject_assignments enable row level security;
alter table public.practicals enable row level security;
alter table public.practical_versions enable row level security;
alter table public.practical_activities enable row level security;
alter table public.practical_assignments enable row level security;
alter table public.student_attempts enable row level security;
alter table public.attempt_responses enable row level security;
alter table public.evaluations enable row level security;
alter table public.activity_rubric_scores enable row level security;
alter table public.resubmission_permissions enable row level security;
alter table public.password_reset_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- Revoke anon access across all application tables
revoke all on all tables in schema public from anon;

-- ---- PROFILES ----
-- Users may always read their own profile (needed to render forced password change screen)
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select private.is_admin()));

create policy profiles_select_teacher_students on public.profiles
  for select to authenticated
  using (
    (select private.is_teacher())
    and role = 'student'
    and exists (
      select 1
      from public.student_batch_memberships sbm
      where sbm.student_id = profiles.id
        and private.teacher_owns_batch(sbm.batch_id)
    )
  );

create policy profiles_select_student_teachers on public.profiles
  for select to authenticated
  using (
    (select private.is_student())
    and role = 'teacher'
    and exists (
      select 1
      from public.teacher_subject_assignments tsa
      where tsa.teacher_id = profiles.id
        and tsa.is_active = true
        and private.student_in_active_batch(tsa.batch_id)
    )
  );

create policy profiles_update_admin on public.profiles
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- ACADEMIC YEARS ----
create policy ay_select_active_users on public.academic_years
  for select to authenticated
  using ((select private.is_active_and_password_current()));

create policy ay_manage_admin on public.academic_years
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- BATCHES ----
create policy batches_select_admin on public.batches
  for select to authenticated
  using ((select private.is_admin()));

create policy batches_select_teacher on public.batches
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_batch(id));

create policy batches_select_student on public.batches
  for select to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1 from public.student_batch_memberships sbm
      where sbm.batch_id = batches.id
        and sbm.student_id = (select auth.uid())
    )
  );

create policy batches_manage_admin on public.batches
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- SUBJECTS ----
create policy subjects_select_admin on public.subjects
  for select to authenticated
  using ((select private.is_admin()));

create policy subjects_select_teacher on public.subjects
  for select to authenticated
  using (
    (select private.is_teacher())
    and exists (
      select 1 from public.teacher_subject_assignments tsa
      where tsa.subject_id = subjects.id
        and tsa.teacher_id = (select auth.uid())
        and tsa.is_active = true
    )
  );

create policy subjects_select_student on public.subjects
  for select to authenticated
  using (
    (select private.is_student())
    and (
      exists (
        select 1 from public.practical_assignments pa
        where pa.subject_id = subjects.id
          and private.student_in_active_batch(pa.batch_id)
      )
      or exists (
        select 1 from public.teacher_subject_assignments tsa
        where tsa.subject_id = subjects.id
          and tsa.is_active = true
          and private.student_in_active_batch(tsa.batch_id)
      )
    )
  );

create policy subjects_manage_admin on public.subjects
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- STUDENT BATCH MEMBERSHIPS ----
create policy sbm_select_admin on public.student_batch_memberships
  for select to authenticated
  using ((select private.is_admin()));

create policy sbm_select_teacher on public.student_batch_memberships
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_batch(batch_id));

create policy sbm_select_own on public.student_batch_memberships
  for select to authenticated
  using ((select private.is_student()) and student_id = (select auth.uid()));

create policy sbm_manage_admin on public.student_batch_memberships
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- TEACHER SUBJECT ASSIGNMENTS ----
create policy tsa_select_admin on public.teacher_subject_assignments
  for select to authenticated
  using ((select private.is_admin()));

create policy tsa_select_teacher_own on public.teacher_subject_assignments
  for select to authenticated
  using ((select private.is_teacher()) and teacher_id = (select auth.uid()));

create policy tsa_select_student_batch on public.teacher_subject_assignments
  for select to authenticated
  using (
    (select private.is_student())
    and is_active = true
    and private.student_in_active_batch(batch_id)
  );

create policy tsa_manage_admin on public.teacher_subject_assignments
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- PRACTICALS & PRACTICAL VERSIONS ----
create policy practicals_select_admin on public.practicals
  for select to authenticated
  using ((select private.is_admin()));

create policy practicals_select_teacher on public.practicals
  for select to authenticated
  using (
    (select private.is_teacher())
    and exists (
      select 1 from public.practical_assignments pa
      where pa.practical_id = practicals.id
        and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    )
  );

create policy practicals_select_student on public.practicals
  for select to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1 from public.practical_assignments pa
      where pa.practical_id = practicals.id
        and private.student_in_active_batch(pa.batch_id)
    )
  );

create policy practicals_manage_admin on public.practicals
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy pv_select_admin on public.practical_versions
  for select to authenticated
  using ((select private.is_admin()));

create policy pv_select_teacher on public.practical_versions
  for select to authenticated
  using (
    (select private.is_teacher())
    and status in ('published', 'archived')
    and exists (
      select 1 from public.practical_assignments pa
      where pa.practical_version_id = practical_versions.id
        and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    )
  );

create policy pv_select_student on public.practical_versions
  for select to authenticated
  using (
    (select private.is_student())
    and status in ('published', 'archived')
    and (
      exists (
        select 1 from public.practical_assignments pa
        where pa.practical_version_id = practical_versions.id
          and private.student_in_active_batch(pa.batch_id)
      )
      or exists (
        select 1 from public.student_attempts sa
        where sa.practical_version_id = practical_versions.id
          and sa.student_id = (select auth.uid())
      )
    )
  );

create policy pv_manage_admin on public.practical_versions
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- PRACTICAL ACTIVITIES (ADMIN ONLY DIRECT ACCESS — answer_key_json protected!) ----
-- Students MUST read via public.student_practical_activities view (no answer_key_json).
create policy pa_manage_admin on public.practical_activities
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- PRACTICAL ASSIGNMENTS ----
create policy passign_select_admin on public.practical_assignments
  for select to authenticated
  using ((select private.is_admin()));

create policy passign_select_teacher on public.practical_assignments
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_batch_subject(batch_id, subject_id));

create policy passign_select_student on public.practical_assignments
  for select to authenticated
  using ((select private.is_student()) and private.student_in_active_batch(batch_id));

create policy passign_manage_admin on public.practical_assignments
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- STUDENT ATTEMPTS (created/submitted strictly via validated RPCs) ----
create policy sa_select_admin on public.student_attempts
  for select to authenticated
  using ((select private.is_admin()));

create policy sa_select_teacher on public.student_attempts
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_assignment(practical_assignment_id));

create policy sa_select_student_own on public.student_attempts
  for select to authenticated
  using ((select private.is_student()) and student_id = (select auth.uid()));

-- ---- ATTEMPT RESPONSES ----
create policy ar_select_admin on public.attempt_responses
  for select to authenticated
  using ((select private.is_admin()));

create policy ar_select_teacher on public.attempt_responses
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_attempt(attempt_id));

create policy ar_select_student_own on public.attempt_responses
  for select to authenticated
  using ((select private.is_student()) and private.student_owns_attempt(attempt_id));

create policy ar_insert_student_draft on public.attempt_responses
  for insert to authenticated
  with check (
    (select private.is_student())
    and exists (
      select 1 from public.student_attempts sa
      where sa.id = attempt_responses.attempt_id
        and sa.student_id = (select auth.uid())
        and sa.status = 'in_progress'
    )
  );

create policy ar_update_student_draft on public.attempt_responses
  for update to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1 from public.student_attempts sa
      where sa.id = attempt_responses.attempt_id
        and sa.student_id = (select auth.uid())
        and sa.status = 'in_progress'
    )
  )
  with check (
    (select private.is_student())
    and exists (
      select 1 from public.student_attempts sa
      where sa.id = attempt_responses.attempt_id
        and sa.student_id = (select auth.uid())
        and sa.status = 'in_progress'
    )
  );

-- ---- EVALUATIONS (published-only visibility for students) ----
create policy eval_select_admin on public.evaluations
  for select to authenticated
  using ((select private.is_admin()));

create policy eval_select_teacher on public.evaluations
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_attempt(attempt_id));

create policy eval_select_student_published on public.evaluations
  for select to authenticated
  using (
    (select private.is_student())
    and is_published = true
    and private.student_owns_attempt(attempt_id)
  );

-- ---- ACTIVITY RUBRIC SCORES ----
create policy rubric_select_admin on public.activity_rubric_scores
  for select to authenticated
  using ((select private.is_admin()));

create policy rubric_select_teacher on public.activity_rubric_scores
  for select to authenticated
  using (
    (select private.is_teacher())
    and exists (
      select 1 from public.evaluations e
      where e.id = activity_rubric_scores.evaluation_id
        and private.teacher_owns_attempt(e.attempt_id)
    )
  );

create policy rubric_select_student_published on public.activity_rubric_scores
  for select to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1 from public.evaluations e
      where e.id = activity_rubric_scores.evaluation_id
        and e.is_published = true
        and private.student_owns_attempt(e.attempt_id)
    )
  );

-- ---- RESUBMISSION PERMISSIONS ----
create policy resub_select_admin on public.resubmission_permissions
  for select to authenticated
  using ((select private.is_admin()));

create policy resub_select_teacher on public.resubmission_permissions
  for select to authenticated
  using ((select private.is_teacher()) and private.teacher_owns_assignment(practical_assignment_id));

create policy resub_select_student_own on public.resubmission_permissions
  for select to authenticated
  using ((select private.is_student()) and student_id = (select auth.uid()));

-- ---- PASSWORD RESET REQUESTS (Admin reads/manages; submissions go through RPC) ----
create policy prr_manage_admin on public.password_reset_requests
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- NOTIFICATIONS ----
create policy notif_select_own on public.notifications
  for select to authenticated
  using (recipient_id = (select auth.uid()) and (select private.is_active_and_password_current()));

create policy notif_update_read_own on public.notifications
  for update to authenticated
  using (recipient_id = (select auth.uid()) and (select private.is_active_and_password_current()))
  with check (recipient_id = (select auth.uid()) and (select private.is_active_and_password_current()));

create policy notif_manage_admin on public.notifications
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---- AUDIT LOGS (Admin SELECT only; zero client writes) ----
create policy audit_select_admin on public.audit_logs
  for select to authenticated
  using ((select private.is_admin()));

commit;
