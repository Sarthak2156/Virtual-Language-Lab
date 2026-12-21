-- ============================================================================
-- Recovery Script: Restore Demo Practical 1 — Professional Email Writing
-- Target: Supabase V2 Staging (pwripfseoultxxayzzaa)
-- Confirmed Scope:
--   Subject Code: PC101 | Subject Name: Professional Communication
--   Practical #1: Professional Email Writing (v1, 20 marks, 8 activities, maxAttempts: 1)
--   Existing PCO (7G502) practical1 remains completely untouched.
-- ============================================================================

begin;

do $$
declare
  v_subject_id uuid;
  v_subject_name text;
  v_practical_id uuid;
  v_existing_title text;
  v_version_id uuid;
  v_ver public.practical_versions%rowtype;
  v_activity_count integer;
  v_matched_count integer;
  v_expected_activities jsonb := '[
    {
      "sort_order": 1,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity A — Q1. Which subject line is most appropriate for an internship application?",
      "config_json": {"options":[{"id":"a","text":"A. Hey! I need an internship"},{"id":"b","text":"B. Internship"},{"id":"c","text":"C. Application for Software Development Internship – Diploma Computer Engineering Student"},{"id":"d","text":"D. Please give me a job urgently"}]},
      "answer_key_json": {"correctOptionId":"c"}
    },
    {
      "sort_order": 2,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity A — Q2. You do not personally know the HR manager. Which greeting is appropriate?",
      "config_json": {"options":[{"id":"a","text":"A. Hey bro"},{"id":"b","text":"B. Respected HR"},{"id":"c","text":"C. Dear Mr./Ms. [HR Manager''s Name]"},{"id":"d","text":"D. What''s up?"}]},
      "answer_key_json": {"correctOptionId":"c"}
    },
    {
      "sort_order": 3,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity A — Q3. Which sentence is most professional?",
      "config_json": {"options":[{"id":"a","text":"A. I want internship, please give me."},{"id":"b","text":"B. I am interested in applying for the internship opportunity at your organization."},{"id":"c","text":"C. Give me a chance because I need experience."},{"id":"d","text":"D. I am the best student so hire me."}]},
      "answer_key_json": {"correctOptionId":"b"}
    },
    {
      "sort_order": 4,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity A — Q4. You have no previous industry experience. What should you highlight?",
      "config_json": {"options":[{"id":"a","text":"A. Claim that you have 2 years of professional experience."},{"id":"b","text":"B. Academic projects, relevant technical skills, and willingness to learn."},{"id":"c","text":"C. Only your marks."},{"id":"d","text":"D. Your personal problems."}]},
      "answer_key_json": {"correctOptionId":"b"}
    },
    {
      "sort_order": 5,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity B — Q5. Identify the most appropriate purpose of the email.",
      "config_json": {"options":[{"id":"a","text":"Request consideration for the assigned internship"},{"id":"b","text":"Ask about an unrelated job vacancy"},{"id":"c","text":"Demand immediate selection"},{"id":"d","text":"Send an informal personal message"}]},
      "answer_key_json": {"correctOptionId":"a"}
    },
    {
      "sort_order": 6,
      "activity_type": "short_answer",
      "grading_mode": "auto",
      "max_marks": 2,
      "prompt": "Activity B — Q6. Identify two relevant details from your assigned scenario that should be included in your email (such as internship role, duration, skill, project, or company).",
      "config_json": {"placeholder":"Write two specific details from your assigned scenario..."},
      "answer_key_json": {"mode":"scenario_details","minMatches":2}
    },
    {
      "sort_order": 7,
      "activity_type": "single_choice",
      "grading_mode": "auto",
      "max_marks": 1,
      "prompt": "Activity B — Q7. Select the most appropriate closing sentence.",
      "config_json": {"options":[{"id":"a","text":"A. Reply fast."},{"id":"b","text":"B. I expect you to select me."},{"id":"c","text":"C. I would appreciate the opportunity to discuss my application further."},{"id":"d","text":"D. I am waiting. Don''t ignore me."}]},
      "answer_key_json": {"correctOptionId":"c"}
    },
    {
      "sort_order": 8,
      "activity_type": "email_draft",
      "grading_mode": "manual",
      "max_marks": 12,
      "prompt": "Activity C — Q8. Write a professional email (120–180 words) to the HR manager using your assigned scenario. Include an appropriate subject line, professional greeting, self-introduction as a Diploma Computer Engineering student, clear internship request, role, duration, technical skill, academic project, special requirement/challenge, polite closing, and signature.",
      "config_json": {"fields":["to","subject","body","signature"],"suggestedWords":"120-180","scenarioHint":"Write your Subject, Email Body, and Signature independently based on your assigned scenario."},
      "answer_key_json": {"rubric":[{"id":"r1","label":"Subject line and email format","maxMarks":2},{"id":"r2","label":"Professional greeting and tone","maxMarks":2},{"id":"r3","label":"Clear introduction and purpose","maxMarks":2},{"id":"r4","label":"Relevant technical skills/project","maxMarks":2},{"id":"r5","label":"Correct use of scenario details","maxMarks":2},{"id":"r6","label":"Handling special requirement/challenge","maxMarks":2},{"id":"r7","label":"Grammar, spelling, sentence clarity","maxMarks":2},{"id":"r8","label":"Conciseness and logical structure","maxMarks":2},{"id":"r9","label":"Professional closing and contact details","maxMarks":2},{"id":"r10","label":"Originality and overall effectiveness","maxMarks":2}]}
    }
  ]'::jsonb;
begin
  -- 1. Resolve Subject strictly by code = 'PC101' (no fallback to other subjects)
  select id, name
  into v_subject_id, v_subject_name
  from public.subjects
  where upper(trim(code)) = 'PC101'
  limit 1;

  if v_subject_id is not null then
    if lower(trim(v_subject_name)) <> 'professional communication' then
      raise exception 'Conflict: Subject PC101 already exists with unexpected name "%". Expected "Professional Communication". Aborting recovery.', v_subject_name;
    end if;
  else
    insert into public.subjects (code, name, department, semester, is_active)
    values ('PC101', 'Professional Communication', 'Computer Engineering', 1, true)
    returning id into v_subject_id;
  end if;

  -- 2. Resolve or create Practical #1: Professional Email Writing under PC101
  select id, title
  into v_practical_id, v_existing_title
  from public.practicals
  where subject_id = v_subject_id and number = 1
  limit 1;

  if v_practical_id is not null and lower(trim(v_existing_title)) <> 'professional email writing' then
    raise exception 'Conflict: Subject PC101 already has Practical #1 titled "%". Aborting recovery without modifying existing records.', v_existing_title;
  end if;

  if v_practical_id is null then
    insert into public.practicals (subject_id, number, title, is_active)
    values (v_subject_id, 1, 'Professional Email Writing', true)
    returning id into v_practical_id;
  end if;

  -- 3. Resolve or create Practical Version v1 with strict field & activity verification
  select *
  into v_ver
  from public.practical_versions
  where practical_id = v_practical_id and version_number = 1
  limit 1;

  if found then
    v_version_id := v_ver.id;

    if v_ver.status not in ('draft', 'published') then
      raise exception 'Conflict: Practical version % has unexpected status "%". Expected "draft" or "published". Aborting recovery.', v_version_id, v_ver.status;
    end if;

    if v_ver.title <> 'Professional Email Writing'
       or v_ver.practical_type <> 'mixed'
       or v_ver.max_marks <> 20
       or nullif(v_ver.config_json ->> 'maxAttempts', '')::integer is distinct from 1
       or coalesce((v_ver.config_json ->> 'hasScenario')::boolean, false) is distinct from true then
      raise exception 'Conflict: Practical version % configuration/metadata does not match expected Demo Practical 1 definition. Aborting recovery.', v_version_id;
    end if;

    select count(*)
    into v_activity_count
    from public.practical_activities
    where practical_version_id = v_version_id;

    if v_activity_count = 8 then
      select count(*)
      into v_matched_count
      from public.practical_activities pa
      join jsonb_array_elements(v_expected_activities) as exp
        on pa.sort_order = (exp ->> 'sort_order')::integer
      where pa.practical_version_id = v_version_id
        and pa.activity_type = (exp ->> 'activity_type')
        and pa.grading_mode = (exp ->> 'grading_mode')
        and pa.max_marks = (exp ->> 'max_marks')::numeric(6, 2)
        and pa.prompt = (exp ->> 'prompt')
        and pa.config_json = (exp -> 'config_json')
        and pa.answer_key_json is not distinct from (exp -> 'answer_key_json');

      if v_matched_count <> 8 then
        raise exception 'Conflict: Existing 8 activities for version % do not match expected Professional Email Writing seed data (matched %/8). Aborting recovery.', v_version_id, v_matched_count;
      end if;

      if v_ver.status = 'draft' then
        update public.practical_versions
        set status = 'published',
            published_at = coalesce(published_at, now())
        where id = v_version_id;
      end if;
      return;
    elsif v_activity_count > 0 then
      raise exception 'Conflict: Practical version % has partial activity count (%). Expected 0 or 8. Aborting recovery.', v_version_id, v_activity_count;
    elsif v_ver.status <> 'draft' then
      raise exception 'Conflict: Practical version % has status "%" with 0 activities. Cannot insert activities into non-draft version.', v_version_id, v_ver.status;
    end if;
  else
    -- Insert as 'draft' first so pa_protect_published trigger allows inserting activities
    insert into public.practical_versions (
      practical_id, version_number, status, title, description, instructions,
      practical_type, max_marks, config_json
    )
    values (
      v_practical_id,
      1,
      'draft',
      'Professional Email Writing',
      'Activity: Writing a Professional Internship Request Email. Estimated Duration: 25–30 minutes.',
      E'Objective: Develop the ability to write clear, concise, polite, grammatically correct, and professionally formatted emails for workplace communication.\n\n1. Read your assigned individual internship scenario carefully.\n2. Complete Activity A (4 marks) and Activity B (4 marks).\n3. Compose an original internship request email (120–180 words) in Activity C (12 marks).\n4. Note: This practical allows only ONE final submission per student.',
      'mixed',
      20,
      '{"maxAttempts": 1, "estimatedDuration": "25-30 minutes", "hasScenario": true, "activityCategory": "Practical"}'::jsonb
    )
    returning id into v_version_id;
  end if;

  -- 4. Insert the exact 8 activities from migration 20261220102000 (total = 20 marks)
  insert into public.practical_activities (
    practical_version_id, sort_order, activity_type, grading_mode, prompt, config_json, answer_key_json, max_marks
  )
  select
    v_version_id,
    (exp ->> 'sort_order')::integer,
    exp ->> 'activity_type',
    exp ->> 'grading_mode',
    exp ->> 'prompt',
    exp -> 'config_json',
    exp -> 'answer_key_json',
    (exp ->> 'max_marks')::numeric(6, 2)
  from jsonb_array_elements(v_expected_activities) as exp
  order by (exp ->> 'sort_order')::integer;

  -- 5. Publish Practical Version v1
  update public.practical_versions
  set status = 'published',
      published_at = now()
  where id = v_version_id;
end;
$$;

commit;

-- ============================================================================
-- Read-Only Validation Queries (Execute after commit)
-- ============================================================================

-- 1. Confirm Subject PC101, Practical #1, Published Version 1, max_marks = 20, maxAttempts = 1
select
  s.code as subject_code,
  s.name as subject_name,
  p.number as practical_number,
  p.title as practical_title,
  p.is_active as practical_active,
  pv.version_number,
  pv.status as version_status,
  pv.max_marks as version_max_marks,
  (pv.config_json ->> 'maxAttempts')::integer as max_attempts,
  (pv.config_json ->> 'hasScenario')::boolean as has_scenario
from public.practicals p
join public.subjects s on s.id = p.subject_id
join public.practical_versions pv on pv.practical_id = p.id
where upper(trim(s.code)) = 'PC101'
  and p.number = 1;

-- 2. Confirm exactly 8 activities totaling 20 marks
select
  count(*) as activity_count,
  sum(pa.max_marks) as total_activity_marks
from public.practical_activities pa
join public.practical_versions pv on pv.id = pa.practical_version_id
join public.practicals p on p.id = pv.practical_id
join public.subjects s on s.id = p.subject_id
where upper(trim(s.code)) = 'PC101'
  and p.number = 1
  and pv.version_number = 1;

-- 3. Confirm activity ordering, types, grading modes, and marks
select
  pa.sort_order,
  pa.activity_type,
  pa.grading_mode,
  pa.max_marks,
  left(pa.prompt, 70) as prompt_preview
from public.practical_activities pa
join public.practical_versions pv on pv.id = pa.practical_version_id
join public.practicals p on p.id = pv.practical_id
join public.subjects s on s.id = p.subject_id
where upper(trim(s.code)) = 'PC101'
  and p.number = 1
  and pv.version_number = 1
order by pa.sort_order;

-- 4. Confirm Email rubric has 10 criteria totaling 20 marks
select
  jsonb_array_length(pa.answer_key_json -> 'rubric') as rubric_criteria_count,
  (
    select sum((elem ->> 'maxMarks')::integer)
    from jsonb_array_elements(pa.answer_key_json -> 'rubric') as elem
  ) as rubric_total_marks
from public.practical_activities pa
join public.practical_versions pv on pv.id = pa.practical_version_id
join public.practicals p on p.id = pv.practical_id
join public.subjects s on s.id = p.subject_id
where upper(trim(s.code)) = 'PC101'
  and p.number = 1
  and pv.version_number = 1
  and pa.sort_order = 8;

-- 5. Confirm scenario generator returns all 20 distinct complete scenario JSON objects
select
  count(distinct private.get_demo_email_scenario(
    gen_random_uuid(),
    '11111111-1111-1111-1111-111111111111'::uuid
  )) as distinct_full_scenarios_returned
from generate_series(1, 250);

-- 6. Confirm existing PCO / 7G502 practical1 remains unchanged and no duplicate practicals/versions exist
select
  s.code as subject_code,
  s.name as subject_name,
  p.number as practical_number,
  p.title as practical_title,
  count(pv.id) as version_count
from public.practicals p
join public.subjects s on s.id = p.subject_id
left join public.practical_versions pv on pv.practical_id = p.id
group by s.code, s.name, p.number, p.title
order by s.code, p.number;
