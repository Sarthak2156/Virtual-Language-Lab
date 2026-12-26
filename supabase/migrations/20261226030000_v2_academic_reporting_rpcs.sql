-- ============================================================================
-- Migration 034 (V6 Phase A): Secure Academic Reporting RPCs
--   Provides role-scoped, server-aggregated, paginated reporting RPCs for
--   Admin, Teacher, and Student academic reports without PostgREST 1,000-row
--   truncation.
--
--   Contract notes:
--     - `summary` always represents overall KPIs for the authorized & filtered
--       scope (academic year, batch, subject, teacher, practical, search)
--       prior to `status` row filtering and pagination.
--     - Official `avg_percentage` and published mark totals aggregate ONLY
--       published evaluations (`is_published = true`). Draft evaluations stay
--       visible only to authorized Admin/Teacher row views and are never
--       exposed to Students.
--
--   RPCs:
--     1. public.admin_get_academic_report(...)
--     2. public.teacher_get_academic_report(...)
--     3. public.student_get_academic_report(...)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Admin Academic Report RPC
-- ----------------------------------------------------------------------------
create or replace function public.admin_get_academic_report(
  p_report_type text default 'practical_results',
  p_filters jsonb default '{}'::jsonb,
  p_sort_by text default 'default',
  p_sort_dir text default 'desc',
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report_type text := lower(trim(coalesce(p_report_type, 'practical_results')));
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_sort_by text := lower(trim(coalesce(p_sort_by, 'default')));
  v_sort_dir text := case when lower(trim(coalesce(p_sort_dir, 'desc'))) = 'asc' then 'asc' else 'desc' end;
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_page_size integer := least(500, greatest(1, coalesce(p_page_size, 50)));
  v_offset integer := (v_page - 1) * v_page_size;

  v_academic_year_id uuid;
  v_batch_id uuid;
  v_subject_id uuid;
  v_teacher_id uuid;
  v_practical_id uuid;
  v_status text := lower(trim(coalesce(v_filters ->> 'status', '')));
  v_search text := replace(
    replace(
      replace(lower(trim(coalesce(v_filters ->> 'search', ''))), '\', '\\'),
      '%',
      '\%'
    ),
    '_',
    '\_'
  );

  v_summary jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total_count bigint := 0;
begin
  if not private.is_admin() then
    raise exception 'Forbidden: active administrator account required.';
  end if;

  if v_report_type not in ('overview', 'batch_performance', 'subject_performance', 'practical_results', 'pending_evaluation') then
    raise exception 'Invalid report type: %.', v_report_type;
  end if;

  if jsonb_typeof(v_filters) <> 'object' then
    raise exception 'Filters must be a JSON object.';
  end if;

  if trim(coalesce(v_filters ->> 'academic_year_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_academic_year_id := (v_filters ->> 'academic_year_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'batch_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_batch_id := (v_filters ->> 'batch_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'subject_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_subject_id := (v_filters ->> 'subject_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'teacher_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_teacher_id := (v_filters ->> 'teacher_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'practical_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_practical_id := (v_filters ->> 'practical_id')::uuid;
  end if;

  create temp table if not exists pg_temp._vll_admin_roster_tmp (
    assignment_id uuid,
    practical_id uuid,
    practical_number integer,
    practical_title text,
    batch_id uuid,
    batch_name text,
    batch_department text,
    batch_semester integer,
    batch_is_active boolean,
    academic_year_id uuid,
    academic_year_label text,
    subject_id uuid,
    subject_code text,
    subject_name text,
    teacher_id uuid,
    teacher_name text,
    student_id uuid,
    enrollment_number text,
    student_name text,
    attempt_id uuid,
    attempt_number integer,
    submission_status text,
    is_late boolean,
    submitted_at timestamptz,
    auto_score numeric(6, 2),
    total_marks numeric(6, 2),
    max_marks numeric(6, 2),
    percentage numeric(6, 2),
    evaluation_status text,
    is_published boolean,
    published_at timestamptz
  ) on commit drop;
  truncate table pg_temp._vll_admin_roster_tmp;

  insert into pg_temp._vll_admin_roster_tmp
  with latest_attempts as (
    select distinct on (sa.practical_assignment_id, sa.student_id)
      sa.id,
      sa.practical_assignment_id,
      sa.practical_version_id,
      sa.student_id,
      sa.batch_id_snapshot,
      sa.attempt_number,
      sa.status,
      sa.is_late,
      sa.auto_score,
      sa.submitted_at
    from public.student_attempts sa
    order by sa.practical_assignment_id, sa.student_id, sa.attempt_number desc
  ),
  assignment_students as (
    select pa.id as assignment_id, sbm.student_id
    from public.practical_assignments pa
    join public.student_batch_memberships sbm
      on sbm.batch_id = pa.batch_id
     and sbm.is_active = true
    union
    select la.practical_assignment_id as assignment_id, la.student_id
    from latest_attempts la
  )
  select
    pa.id as assignment_id,
    pr.id as practical_id,
    pr.number as practical_number,
    coalesce(pv.title, pr.title) as practical_title,
    coalesce(la.batch_id_snapshot, pa.batch_id) as batch_id,
    b.name as batch_name,
    b.department as batch_department,
    b.semester as batch_semester,
    b.is_active as batch_is_active,
    ay.id as academic_year_id,
    ay.label as academic_year_label,
    s.id as subject_id,
    s.code as subject_code,
    s.name as subject_name,
    tsa.teacher_id,
    coalesce(tp.full_name, 'Unassigned') as teacher_name,
    st.id as student_id,
    st.enrollment_number,
    st.full_name as student_name,
    la.id as attempt_id,
    la.attempt_number,
    case
      when la.id is null then 'not_submitted'
      else la.status
    end as submission_status,
    coalesce(la.is_late, false) as is_late,
    la.submitted_at,
    la.auto_score,
    ev.total_marks,
    coalesce(ev.max_marks, pv.max_marks) as max_marks,
    case
      when ev.total_marks is not null and coalesce(ev.max_marks, pv.max_marks, 0) > 0
        then round((ev.total_marks / coalesce(ev.max_marks, pv.max_marks)) * 100.0, 2)
      else null
    end as percentage,
    case
      when ev.id is not null and ev.is_published then 'published'
      when ev.id is not null then 'draft_saved'
      when la.status = 'submitted' then 'pending_evaluation'
      else 'not_evaluated'
    end as evaluation_status,
    coalesce(ev.is_published, false) as is_published,
    ev.published_at
  from assignment_students ast
  join public.practical_assignments pa on pa.id = ast.assignment_id
  join public.practicals pr on pr.id = pa.practical_id
  left join latest_attempts la
    on la.practical_assignment_id = pa.id
   and la.student_id = ast.student_id
  join public.practical_versions pv on pv.id = coalesce(la.practical_version_id, pa.practical_version_id)
  join public.subjects s on s.id = pa.subject_id
  join public.profiles st on st.id = ast.student_id
  join public.batches b on b.id = coalesce(la.batch_id_snapshot, pa.batch_id)
  join public.academic_years ay on ay.id = b.academic_year_id
  left join public.teacher_subject_assignments tsa
    on tsa.batch_id = pa.batch_id
   and tsa.subject_id = pa.subject_id
   and tsa.is_active = true
  left join public.profiles tp on tp.id = tsa.teacher_id
  left join public.evaluations ev on ev.attempt_id = la.id
  where (v_academic_year_id is null or ay.id = v_academic_year_id)
    and (v_batch_id is null or coalesce(la.batch_id_snapshot, pa.batch_id) = v_batch_id)
    and (v_subject_id is null or s.id = v_subject_id)
    and (v_teacher_id is null or tsa.teacher_id = v_teacher_id)
    and (v_practical_id is null or pr.id = v_practical_id)
    and (
      v_search = ''
      or lower(coalesce(st.full_name, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(st.enrollment_number, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(pr.title, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(b.name, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(s.code, '')) like '%' || v_search || '%' escape '\'
    );

  select jsonb_build_object(
    'total_records', count(*),
    'unique_students', count(distinct student_id),
    'unique_assignments', count(distinct assignment_id),
    'submitted_count', count(*) filter (where submission_status in ('submitted', 'evaluated')),
    'pending_submission_count', count(*) filter (where submission_status in ('not_submitted', 'in_progress')),
    'evaluated_count', count(*) filter (where submission_status = 'evaluated'),
    'published_count', count(*) filter (where evaluation_status = 'published'),
    'pending_evaluation_count', count(*) filter (where submission_status = 'submitted'),
    'late_count', count(*) filter (where is_late = true and submission_status in ('submitted', 'evaluated')),
    'avg_percentage', (
      case
        when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
          then round(
            (sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
             / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)) * 100.0,
            2
          )
        else null
      end
    )
  )
  into v_summary
  from pg_temp._vll_admin_roster_tmp;

  if v_report_type = 'overview' then
    v_total_count := 1;
    v_rows := jsonb_build_array(v_summary);
    return jsonb_build_object(
      'report_type', v_report_type,
      'summary', v_summary,
      'rows', v_rows,
      'total_count', v_total_count,
      'page', v_page,
      'page_size', v_page_size
    );
  end if;

  if v_report_type = 'batch_performance' then
    select count(*) into v_total_count
    from (select 1 from pg_temp._vll_admin_roster_tmp group by batch_id) g;

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select
        batch_id,
        batch_name,
        academic_year_label,
        batch_department,
        batch_semester,
        batch_is_active,
        count(distinct student_id) as student_count,
        count(distinct assignment_id) as assignment_count,
        count(*) filter (where submission_status in ('submitted', 'evaluated')) as submitted_count,
        count(*) filter (where submission_status = 'evaluated') as evaluated_count,
        count(*) filter (where submission_status = 'submitted') as pending_evaluation_count,
        count(*) filter (where is_late = true and submission_status in ('submitted', 'evaluated')) as late_count,
        coalesce(sum(total_marks) filter (where is_published = true and total_marks is not null), 0) as total_obtained_marks,
        coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null), 0) as total_evaluated_max_marks,
        case
          when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then round(
              (sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
               / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)) * 100.0,
              2
            )
          else null
        end as avg_percentage
      from pg_temp._vll_admin_roster_tmp
      group by batch_id, batch_name, academic_year_label, batch_department, batch_semester, batch_is_active
      order by
        case when v_sort_by = 'avg_percentage' and v_sort_dir = 'asc' then
          case when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0) / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
            else null end
        end asc nulls last,
        case when v_sort_by = 'avg_percentage' and v_sort_dir = 'desc' then
          case when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0) / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
            else null end
        end desc nulls last,
        batch_name asc,
        batch_id asc
      limit v_page_size offset v_offset
    ) t;

  elsif v_report_type = 'subject_performance' then
    select count(*) into v_total_count
    from (select 1 from pg_temp._vll_admin_roster_tmp group by subject_id) g;

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select
        subject_id,
        subject_code,
        subject_name,
        count(distinct batch_id) as batch_count,
        count(distinct practical_id) as practical_count,
        count(*) filter (where submission_status in ('submitted', 'evaluated')) as submitted_count,
        count(*) filter (where submission_status = 'evaluated') as evaluated_count,
        count(*) filter (where submission_status = 'submitted') as pending_evaluation_count,
        case
          when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then round(
              (sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
               / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)) * 100.0,
              2
            )
          else null
        end as avg_percentage
      from pg_temp._vll_admin_roster_tmp
      group by subject_id, subject_code, subject_name
      order by
        case when v_sort_by = 'avg_percentage' and v_sort_dir = 'asc' then
          case when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0) / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
            else null end
        end asc nulls last,
        case when v_sort_by = 'avg_percentage' and v_sort_dir = 'desc' then
          case when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0) / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
            else null end
        end desc nulls last,
        subject_code asc,
        subject_id asc
      limit v_page_size offset v_offset
    ) t;

  elsif v_report_type = 'pending_evaluation' then
    select count(*) into v_total_count
    from pg_temp._vll_admin_roster_tmp
    where submission_status = 'submitted' or evaluation_status = 'draft_saved';

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select *
      from pg_temp._vll_admin_roster_tmp
      where submission_status = 'submitted' or evaluation_status = 'draft_saved'
      order by
        case when v_sort_dir = 'desc' and v_sort_by = 'submitted_at' then submitted_at end desc nulls last,
        submitted_at asc nulls last,
        assignment_id asc,
        student_id asc
      limit v_page_size offset v_offset
    ) t;

  else
    -- practical_results
    select count(*) into v_total_count
    from pg_temp._vll_admin_roster_tmp
    where v_status = ''
       or (v_status in ('not_submitted', 'in_progress', 'submitted', 'evaluated') and submission_status = v_status)
       or (v_status in ('pending_evaluation', 'draft_saved', 'published') and evaluation_status = v_status);

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select *
      from pg_temp._vll_admin_roster_tmp
      where v_status = ''
         or (v_status in ('not_submitted', 'in_progress', 'submitted', 'evaluated') and submission_status = v_status)
         or (v_status in ('pending_evaluation', 'draft_saved', 'published') and evaluation_status = v_status)
      order by
        case when v_sort_by = 'enrollment_number' and v_sort_dir = 'asc' then enrollment_number end asc nulls last,
        case when v_sort_by = 'enrollment_number' and v_sort_dir = 'desc' then enrollment_number end desc nulls last,
        case when v_sort_by = 'percentage' and v_sort_dir = 'asc' then percentage end asc nulls last,
        case when v_sort_by = 'percentage' and v_sort_dir = 'desc' then percentage end desc nulls last,
        case when v_sort_by = 'submitted_at' and v_sort_dir = 'asc' then submitted_at end asc nulls last,
        case when v_sort_by = 'submitted_at' and v_sort_dir = 'desc' then submitted_at end desc nulls last,
        practical_number asc,
        enrollment_number asc nulls last,
        assignment_id asc,
        student_id asc
      limit v_page_size offset v_offset
    ) t;
  end if;

  return jsonb_build_object(
    'report_type', v_report_type,
    'summary', v_summary,
    'rows', v_rows,
    'total_count', v_total_count,
    'page', v_page,
    'page_size', v_page_size
  );
end;
$$;

revoke all on function public.admin_get_academic_report(text, jsonb, text, text, integer, integer) from public, anon;
grant execute on function public.admin_get_academic_report(text, jsonb, text, text, integer, integer) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Teacher Academic Report RPC (strictly scoped to allocated batch/subject)
-- ----------------------------------------------------------------------------
create or replace function public.teacher_get_academic_report(
  p_report_type text default 'student_results',
  p_filters jsonb default '{}'::jsonb,
  p_sort_by text default 'default',
  p_sort_dir text default 'desc',
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_report_type text := lower(trim(coalesce(p_report_type, 'student_results')));
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_sort_by text := lower(trim(coalesce(p_sort_by, 'default')));
  v_sort_dir text := case when lower(trim(coalesce(p_sort_dir, 'desc'))) = 'asc' then 'asc' else 'desc' end;
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_page_size integer := least(500, greatest(1, coalesce(p_page_size, 50)));
  v_offset integer := (v_page - 1) * v_page_size;

  v_batch_id uuid;
  v_subject_id uuid;
  v_practical_id uuid;
  v_status text := lower(trim(coalesce(v_filters ->> 'status', '')));
  v_search text := replace(
    replace(
      replace(lower(trim(coalesce(v_filters ->> 'search', ''))), '\', '\\'),
      '%',
      '\%'
    ),
    '_',
    '\_'
  );

  v_summary jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total_count bigint := 0;
begin
  if not private.is_teacher() then
    raise exception 'Forbidden: active teacher account required.';
  end if;

  if v_report_type not in ('batch_subject_performance', 'student_results', 'pending_evaluation') then
    raise exception 'Invalid teacher report type: %.', v_report_type;
  end if;

  if jsonb_typeof(v_filters) <> 'object' then
    raise exception 'Filters must be a JSON object.';
  end if;

  if trim(coalesce(v_filters ->> 'batch_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_batch_id := (v_filters ->> 'batch_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'subject_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_subject_id := (v_filters ->> 'subject_id')::uuid;
  end if;
  if trim(coalesce(v_filters ->> 'practical_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_practical_id := (v_filters ->> 'practical_id')::uuid;
  end if;

  -- Enforce explicit allocation ownership when filtering by batch and/or subject
  if v_batch_id is not null and v_subject_id is not null then
    if not private.teacher_owns_batch_subject(v_batch_id, v_subject_id) then
      raise exception 'Forbidden: you are not allocated to this batch and subject.';
    end if;
  elsif v_batch_id is not null then
    if not private.teacher_owns_batch(v_batch_id) then
      raise exception 'Forbidden: you are not allocated to this batch.';
    end if;
  elsif v_subject_id is not null then
    if not exists (
      select 1
      from public.teacher_subject_assignments tsa
      where tsa.teacher_id = v_uid
        and tsa.subject_id = v_subject_id
        and tsa.is_active = true
    ) then
      raise exception 'Forbidden: you are not allocated to this subject.';
    end if;
  end if;

  create temp table if not exists pg_temp._vll_teacher_roster_tmp (
    assignment_id uuid,
    practical_id uuid,
    practical_number integer,
    practical_title text,
    batch_id uuid,
    batch_name text,
    subject_id uuid,
    subject_code text,
    subject_name text,
    student_id uuid,
    enrollment_number text,
    student_name text,
    attempt_id uuid,
    attempt_number integer,
    submission_status text,
    is_late boolean,
    submitted_at timestamptz,
    auto_score numeric(6, 2),
    total_marks numeric(6, 2),
    max_marks numeric(6, 2),
    percentage numeric(6, 2),
    evaluation_status text,
    is_published boolean,
    published_at timestamptz,
    feedback text
  ) on commit drop;
  truncate table pg_temp._vll_teacher_roster_tmp;

  insert into pg_temp._vll_teacher_roster_tmp
  with latest_attempts as (
    select distinct on (sa.practical_assignment_id, sa.student_id)
      sa.id,
      sa.practical_assignment_id,
      sa.practical_version_id,
      sa.student_id,
      sa.batch_id_snapshot,
      sa.attempt_number,
      sa.status,
      sa.is_late,
      sa.auto_score,
      sa.submitted_at
    from public.student_attempts sa
    join public.practical_assignments pa on pa.id = sa.practical_assignment_id
    where private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    order by sa.practical_assignment_id, sa.student_id, sa.attempt_number desc
  ),
  assignment_students as (
    select pa.id as assignment_id, sbm.student_id
    from public.practical_assignments pa
    join public.student_batch_memberships sbm
      on sbm.batch_id = pa.batch_id
     and sbm.is_active = true
    where private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    union
    select la.practical_assignment_id as assignment_id, la.student_id
    from latest_attempts la
  )
  select
    pa.id as assignment_id,
    pr.id as practical_id,
    pr.number as practical_number,
    coalesce(pv.title, pr.title) as practical_title,
    coalesce(la.batch_id_snapshot, pa.batch_id) as batch_id,
    b.name as batch_name,
    s.id as subject_id,
    s.code as subject_code,
    s.name as subject_name,
    st.id as student_id,
    st.enrollment_number,
    st.full_name as student_name,
    la.id as attempt_id,
    la.attempt_number,
    case when la.id is null then 'not_submitted' else la.status end as submission_status,
    coalesce(la.is_late, false) as is_late,
    la.submitted_at,
    la.auto_score,
    ev.total_marks,
    coalesce(ev.max_marks, pv.max_marks) as max_marks,
    case
      when ev.total_marks is not null and coalesce(ev.max_marks, pv.max_marks, 0) > 0
        then round((ev.total_marks / coalesce(ev.max_marks, pv.max_marks)) * 100.0, 2)
      else null
    end as percentage,
    case
      when ev.id is not null and ev.is_published then 'published'
      when ev.id is not null then 'draft_saved'
      when la.status = 'submitted' then 'pending_evaluation'
      else 'not_evaluated'
    end as evaluation_status,
    coalesce(ev.is_published, false) as is_published,
    ev.published_at,
    ev.feedback
  from assignment_students ast
  join public.practical_assignments pa on pa.id = ast.assignment_id
  join public.practicals pr on pr.id = pa.practical_id
  left join latest_attempts la
    on la.practical_assignment_id = pa.id
   and la.student_id = ast.student_id
  join public.practical_versions pv on pv.id = coalesce(la.practical_version_id, pa.practical_version_id)
  join public.subjects s on s.id = pa.subject_id
  join public.profiles st on st.id = ast.student_id
  join public.batches b on b.id = coalesce(la.batch_id_snapshot, pa.batch_id)
  left join public.evaluations ev on ev.attempt_id = la.id
  where private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    and (v_batch_id is null or pa.batch_id = v_batch_id)
    and (v_subject_id is null or pa.subject_id = v_subject_id)
    and (v_practical_id is null or pr.id = v_practical_id)
    and (
      v_search = ''
      or lower(coalesce(st.full_name, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(st.enrollment_number, '')) like '%' || v_search || '%' escape '\'
      or lower(coalesce(pr.title, '')) like '%' || v_search || '%' escape '\'
    );

  select jsonb_build_object(
    'total_records', count(*),
    'unique_students', count(distinct student_id),
    'submitted_count', count(*) filter (where submission_status in ('submitted', 'evaluated')),
    'evaluated_count', count(*) filter (where submission_status = 'evaluated'),
    'published_count', count(*) filter (where evaluation_status = 'published'),
    'pending_evaluation_count', count(*) filter (where submission_status = 'submitted'),
    'avg_percentage', (
      case
        when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
          then round(
            (sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
             / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)) * 100.0,
            2
          )
        else null
      end
    )
  )
  into v_summary
  from pg_temp._vll_teacher_roster_tmp;

  if v_report_type = 'batch_subject_performance' then
    select count(*) into v_total_count
    from (select 1 from pg_temp._vll_teacher_roster_tmp group by batch_id, subject_id, assignment_id) g;

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select
        batch_id,
        batch_name,
        subject_id,
        subject_code,
        subject_name,
        assignment_id,
        practical_number,
        practical_title,
        count(distinct student_id) as student_count,
        count(*) filter (where submission_status in ('submitted', 'evaluated')) as submitted_count,
        count(*) filter (where submission_status = 'evaluated') as evaluated_count,
        count(*) filter (where submission_status = 'submitted') as pending_evaluation_count,
        case
          when coalesce(sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0), 0) > 0
            then round(
              (sum(total_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)
               / sum(max_marks) filter (where is_published = true and total_marks is not null and max_marks > 0)) * 100.0,
              2
            )
          else null
        end as avg_percentage
      from pg_temp._vll_teacher_roster_tmp
      group by batch_id, batch_name, subject_id, subject_code, subject_name, assignment_id, practical_number, practical_title
      order by batch_name asc, subject_code asc, practical_number asc, assignment_id asc
      limit v_page_size offset v_offset
    ) t;

  elsif v_report_type = 'pending_evaluation' then
    select count(*) into v_total_count
    from pg_temp._vll_teacher_roster_tmp
    where submission_status = 'submitted' or evaluation_status = 'draft_saved';

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select *
      from pg_temp._vll_teacher_roster_tmp
      where submission_status = 'submitted' or evaluation_status = 'draft_saved'
      order by submitted_at asc nulls last, assignment_id asc, student_id asc
      limit v_page_size offset v_offset
    ) t;

  else
    select count(*) into v_total_count
    from pg_temp._vll_teacher_roster_tmp
    where v_status = ''
       or (v_status in ('not_submitted', 'in_progress', 'submitted', 'evaluated') and submission_status = v_status)
       or (v_status in ('pending_evaluation', 'draft_saved', 'published') and evaluation_status = v_status);

    select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into v_rows
    from (
      select *
      from pg_temp._vll_teacher_roster_tmp
      where v_status = ''
         or (v_status in ('not_submitted', 'in_progress', 'submitted', 'evaluated') and submission_status = v_status)
         or (v_status in ('pending_evaluation', 'draft_saved', 'published') and evaluation_status = v_status)
      order by
        case when v_sort_by = 'enrollment_number' and v_sort_dir = 'asc' then enrollment_number end asc nulls last,
        case when v_sort_by = 'enrollment_number' and v_sort_dir = 'desc' then enrollment_number end desc nulls last,
        case when v_sort_by = 'percentage' and v_sort_dir = 'asc' then percentage end asc nulls last,
        case when v_sort_by = 'percentage' and v_sort_dir = 'desc' then percentage end desc nulls last,
        practical_number asc,
        enrollment_number asc nulls last,
        assignment_id asc,
        student_id asc
      limit v_page_size offset v_offset
    ) t;
  end if;

  return jsonb_build_object(
    'report_type', v_report_type,
    'summary', v_summary,
    'rows', v_rows,
    'total_count', v_total_count,
    'page', v_page,
    'page_size', v_page_size
  );
end;
$$;

revoke all on function public.teacher_get_academic_report(text, jsonb, text, text, integer, integer) from public, anon;
grant execute on function public.teacher_get_academic_report(text, jsonb, text, text, integer, integer) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Student Personal Academic Report RPC (own published evaluations only)
-- ----------------------------------------------------------------------------
create or replace function public.student_get_academic_report(
  p_filters jsonb default '{}'::jsonb,
  p_sort_by text default 'default',
  p_sort_dir text default 'asc',
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_sort_by text := lower(trim(coalesce(p_sort_by, 'default')));
  v_sort_dir text := case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end;
  v_page integer := greatest(1, coalesce(p_page, 1));
  v_page_size integer := least(500, greatest(1, coalesce(p_page_size, 50)));
  v_offset integer := (v_page - 1) * v_page_size;

  v_subject_id uuid;
  v_status text := lower(trim(coalesce(v_filters ->> 'status', '')));

  v_summary jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total_count bigint := 0;
begin
  if not private.is_student() then
    raise exception 'Forbidden: active student with updated password required.';
  end if;

  if jsonb_typeof(v_filters) <> 'object' then
    raise exception 'Filters must be a JSON object.';
  end if;

  if trim(coalesce(v_filters ->> 'subject_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_subject_id := (v_filters ->> 'subject_id')::uuid;
  end if;

  create temp table if not exists pg_temp._vll_student_report_tmp (
    assignment_id uuid,
    practical_id uuid,
    practical_number integer,
    practical_title text,
    subject_id uuid,
    subject_code text,
    subject_name text,
    batch_id uuid,
    batch_name text,
    attempt_id uuid,
    attempt_number integer,
    submission_status text,
    is_late boolean,
    submitted_at timestamptz,
    total_marks numeric(6, 2),
    max_marks numeric(6, 2),
    percentage numeric(6, 2),
    evaluation_status text,
    feedback text,
    published_at timestamptz
  ) on commit drop;
  truncate table pg_temp._vll_student_report_tmp;

  insert into pg_temp._vll_student_report_tmp
  with my_latest_attempts as (
    select distinct on (sa.practical_assignment_id)
      sa.id,
      sa.practical_assignment_id,
      sa.practical_version_id,
      sa.batch_id_snapshot,
      sa.attempt_number,
      sa.status,
      sa.is_late,
      sa.submitted_at
    from public.student_attempts sa
    where sa.student_id = v_uid
    order by sa.practical_assignment_id, sa.attempt_number desc
  ),
  my_assignments as (
    select pa.id as assignment_id
    from public.practical_assignments pa
    join public.student_batch_memberships sbm
      on sbm.batch_id = pa.batch_id
     and sbm.student_id = v_uid
     and sbm.is_active = true
    union
    select mla.practical_assignment_id as assignment_id
    from my_latest_attempts mla
  )
  select
    pa.id as assignment_id,
    pr.id as practical_id,
    pr.number as practical_number,
    coalesce(pv.title, pr.title) as practical_title,
    s.id as subject_id,
    s.code as subject_code,
    s.name as subject_name,
    coalesce(mla.batch_id_snapshot, pa.batch_id) as batch_id,
    b.name as batch_name,
    mla.id as attempt_id,
    mla.attempt_number,
    case when mla.id is null then 'not_submitted' else mla.status end as submission_status,
    coalesce(mla.is_late, false) as is_late,
    mla.submitted_at,
    -- Strictly expose ONLY published evaluations; draft evaluations stay hidden
    ev.total_marks,
    coalesce(ev.max_marks, pv.max_marks) as max_marks,
    case
      when ev.total_marks is not null and coalesce(ev.max_marks, pv.max_marks, 0) > 0
        then round((ev.total_marks / coalesce(ev.max_marks, pv.max_marks)) * 100.0, 2)
      else null
    end as percentage,
    case
      when ev.id is not null then 'published'
      when mla.status in ('submitted', 'evaluated') then 'pending_evaluation'
      else 'not_evaluated'
    end as evaluation_status,
    ev.feedback,
    ev.published_at
  from my_assignments ma
  join public.practical_assignments pa on pa.id = ma.assignment_id
  join public.practicals pr on pr.id = pa.practical_id
  left join my_latest_attempts mla on mla.practical_assignment_id = pa.id
  join public.practical_versions pv on pv.id = coalesce(mla.practical_version_id, pa.practical_version_id)
  join public.subjects s on s.id = pa.subject_id
  join public.batches b on b.id = coalesce(mla.batch_id_snapshot, pa.batch_id)
  left join public.evaluations ev
    on ev.attempt_id = mla.id
   and ev.is_published = true
  where (v_subject_id is null or s.id = v_subject_id);

  select jsonb_build_object(
    'total_assigned', count(*),
    'submitted_count', count(*) filter (where submission_status in ('submitted', 'evaluated')),
    'published_count', count(*) filter (where evaluation_status = 'published'),
    'pending_count', count(*) filter (where evaluation_status <> 'published'),
    'total_obtained_marks', coalesce(sum(total_marks) filter (where evaluation_status = 'published'), 0),
    'total_published_max_marks', coalesce(sum(max_marks) filter (where evaluation_status = 'published'), 0),
    'overall_percentage', (
      case
        when coalesce(sum(max_marks) filter (where evaluation_status = 'published' and max_marks > 0), 0) > 0
          then round(
            (sum(total_marks) filter (where evaluation_status = 'published' and max_marks > 0)
             / sum(max_marks) filter (where evaluation_status = 'published' and max_marks > 0)) * 100.0,
            2
          )
        else null
      end
    )
  )
  into v_summary
  from pg_temp._vll_student_report_tmp;

  select count(*) into v_total_count
  from pg_temp._vll_student_report_tmp
  where v_status = ''
     or (v_status = 'published' and evaluation_status = 'published')
     or (v_status = 'pending' and evaluation_status <> 'published')
     or submission_status = v_status;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
  into v_rows
  from (
    select *
    from pg_temp._vll_student_report_tmp
    where v_status = ''
       or (v_status = 'published' and evaluation_status = 'published')
       or (v_status = 'pending' and evaluation_status <> 'published')
       or submission_status = v_status
    order by
      case when v_sort_by = 'published_at' and v_sort_dir = 'asc' then published_at end asc nulls last,
      case when v_sort_by = 'published_at' and v_sort_dir = 'desc' then published_at end desc nulls last,
      case when v_sort_by = 'percentage' and v_sort_dir = 'asc' then percentage end asc nulls last,
      case when v_sort_by = 'percentage' and v_sort_dir = 'desc' then percentage end desc nulls last,
      practical_number asc,
      assignment_id asc
    limit v_page_size offset v_offset
  ) t;

  return jsonb_build_object(
    'summary', v_summary,
    'rows', v_rows,
    'total_count', v_total_count,
    'page', v_page,
    'page_size', v_page_size
  );
end;
$$;

revoke all on function public.student_get_academic_report(jsonb, text, text, integer, integer) from public, anon;
grant execute on function public.student_get_academic_report(jsonb, text, text, integer, integer) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
