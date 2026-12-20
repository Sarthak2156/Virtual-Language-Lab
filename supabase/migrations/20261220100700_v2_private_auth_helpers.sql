-- ============================================================================
-- Migration 007: Private authorization helpers & safe student activity view
-- ============================================================================

begin;

create or replace function private.is_active_and_password_current()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'teacher'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.is_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'student'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.teacher_owns_batch_subject(p_batch_id uuid, p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_subject_assignments tsa
    join public.profiles p on p.id = tsa.teacher_id
    where tsa.teacher_id = (select auth.uid())
      and tsa.batch_id = p_batch_id
      and tsa.subject_id = p_subject_id
      and tsa.is_active = true
      and p.role = 'teacher'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.teacher_owns_batch(p_batch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_subject_assignments tsa
    join public.profiles p on p.id = tsa.teacher_id
    where tsa.teacher_id = (select auth.uid())
      and tsa.batch_id = p_batch_id
      and tsa.is_active = true
      and p.role = 'teacher'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.student_in_active_batch(p_batch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_batch_memberships sbm
    join public.profiles p on p.id = sbm.student_id
    where sbm.student_id = (select auth.uid())
      and sbm.batch_id = p_batch_id
      and sbm.is_active = true
      and p.role = 'student'
      and p.is_active = true
      and p.must_change_password = false
  );
$$;

create or replace function private.teacher_owns_assignment(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.practical_assignments pa
    where pa.id = p_assignment_id
      and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
  );
$$;

create or replace function private.teacher_owns_attempt(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_attempts sa
    where sa.id = p_attempt_id
      and private.teacher_owns_assignment(sa.practical_assignment_id)
  );
$$;

create or replace function private.student_owns_attempt(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.student_attempts sa
    where sa.id = p_attempt_id
      and sa.student_id = (select auth.uid())
      and private.is_student()
  );
$$;

-- Safe student view of activities — STRICTLY EXCLUDES answer_key_json
create or replace view public.student_practical_activities
with (security_invoker = false)
as
select
  act.id,
  act.practical_version_id,
  act.sort_order,
  act.activity_type,
  act.grading_mode,
  act.prompt,
  act.config_json,
  act.max_marks
from public.practical_activities act
join public.practical_versions pv on pv.id = act.practical_version_id
where pv.status in ('published', 'archived')
  and (
    private.is_admin()
    or (
      private.is_teacher()
      and exists (
        select 1
        from public.practical_assignments pa
        where pa.practical_version_id = pv.id
          and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
      )
    )
    or (
      private.is_student()
      and (
        exists (
          select 1
          from public.practical_assignments pa
          where pa.practical_version_id = pv.id
            and private.student_in_active_batch(pa.batch_id)
        )
        or exists (
          select 1
          from public.student_attempts sa
          where sa.practical_version_id = pv.id
            and sa.student_id = (select auth.uid())
        )
      )
    )
  );

revoke all on public.student_practical_activities from public, anon;
grant select on public.student_practical_activities to authenticated;

commit;
