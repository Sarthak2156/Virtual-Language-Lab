-- ============================================================================
-- Migration 020: Demo Practical 1 — Professional Email Writing
--   1. Private deterministic 20-scenario generator (never exposed wholesale).
--   2. public.get_practical_scenario(uuid, uuid) — authorized student/teacher/admin
--      lookup returning only the student's assigned scenario.
--   3. Update start_student_attempt() & grant_resubmission_permission() to
--      enforce maxAttempts = 1 when configured on practical_versions.config_json.
--   4. Update submit_student_attempt() to grade Q6 ('scenario_details') against
--      the student's assigned scenario.
--   5. Idempotently seed Subject "Professional Communication", Practical #1
--      "Professional Email Writing", Published v1 (20 marks), and 8 activities.
-- ============================================================================

begin;

-- 1. Private 20 varied realistic internship scenarios
create or replace function private.get_demo_email_scenario(
  p_student_id uuid,
  p_assignment_id uuid
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_scenarios jsonb := '[
    {"company":"ByteCraft Technologies","hrManager":"Ms. Neha Sharma","hrEmail":"neha.sharma@bytecraft.demo.vll","role":"Web Development Intern","duration":"6 Weeks","skill":"HTML, CSS, JavaScript","project":"Student Attendance Management System","challenge":"Explain how you contributed to a team project and what module you personally developed."},
    {"company":"CloudNova Solutions","hrManager":"Mr. Rajesh Kulkarni","hrEmail":"rajesh.kulkarni@cloudnova.demo.vll","role":"Frontend Engineering Intern","duration":"8 Weeks","skill":"React and Responsive CSS","project":"College Library Book Tracker","challenge":"Describe how you made the user interface mobile-friendly for smartphone users."},
    {"company":"DataPulse Analytics","hrManager":"Ms. Priya Deshmukh","hrEmail":"priya.deshmukh@datapulse.demo.vll","role":"Database & SQL Intern","duration":"6 Weeks","skill":"PostgreSQL and SQL Queries","project":"Hostel Mess Billing Database","challenge":"Explain how you prevented duplicate records and ensured data accuracy in your database."},
    {"company":"FinEdge Systems","hrManager":"Mr. Amitabh Joshi","hrEmail":"amitabh.joshi@finedge.demo.vll","role":"Junior Software Intern","duration":"12 Weeks","skill":"Java and Object-Oriented Programming","project":"Campus Fee Receipt Generator","challenge":"Mention a difficult bug you resolved during testing and what you learned from it."},
    {"company":"CyberShield Labs","hrManager":"Ms. Kavita Nair","hrEmail":"kavita.nair@cybershield.demo.vll","role":"Application Security Intern","duration":"6 Weeks","skill":"Authentication & Input Validation","project":"Secure Login & Password Strength Checker","challenge":"Explain why input validation and password security are important in web applications."},
    {"company":"GreenGrid Energy Tech","hrManager":"Mr. RohanPatil","hrEmail":"rohan.patil@greengrid.demo.vll","role":"Python Automation Intern","duration":"8 Weeks","skill":"Python Scripting and File Handling","project":"Solar Power Usage CSV Analyzer","challenge":"Describe how your script saved manual effort or reduced calculation errors."},
    {"company":"MedLink Digital Health","hrManager":"Dr. Sneha Gokhale","hrEmail":"sneha.gokhale@medlink.demo.vll","role":"UI/UX & Web Intern","duration":"6 Weeks","skill":"Accessible HTML Forms and UI Design","project":"Clinic Appointment Booking Prototype","challenge":"Explain how you designed clear form labels and error messages for non-technical users."},
    {"company":"TransLogix Mobility","hrManager":"Mr. Vikramaditya Rao","hrEmail":"vikram.rao@translogix.demo.vll","role":"Backend API Intern","duration":"8 Weeks","skill":"REST APIs and JSON","project":"Bus Route & Timetable Lookup Service","challenge":"Describe how you tested API endpoints and handled invalid user requests."},
    {"company":"EduSpark Learning","hrManager":"Ms. Anjali Mehta","hrEmail":"anjali.mehta@eduspark.demo.vll","role":"EdTech Web Intern","duration":"6 Weeks","skill":"JavaScript DOM & LocalStorage","project":"Interactive Vocabulary Quiz App","challenge":"Explain how you kept learners engaged with immediate feedback."},
    {"company":"AgriSense IoT","hrManager":"Mr. Sandeep Chavan","hrEmail":"sandeep.chavan@agrisense.demo.vll","role":"Embedded & Web Dashboard Intern","duration":"10 Weeks","skill":"C Programming and Sensor Data Logging","project":"Smart Soil Moisture Monitor","challenge":"Describe how you presented technical sensor readings clearly to farmers or end users."},
    {"company":"PixelForge Studio","hrManager":"Ms. Meera Iyer","hrEmail":"meera.iyer@pixelforge.demo.vll","role":"Frontend Developer Intern","duration":"6 Weeks","skill":"CSS Grid, Flexbox, and JavaScript","project":"Polytechnic Department Event Portal","challenge":"Explain how you collaborated with classmates to meet a tight project deadline."},
    {"company":"RetailWave Commerce","hrManager":"Mr. Harish Tiwari","hrEmail":"harish.tiwari@retailwave.demo.vll","role":"Full-Stack Web Intern","duration":"8 Weeks","skill":"React, Node.js, and SQL","project":"Campus Canteen Order Queue App","challenge":"Describe how you handled peak-hour order updates without losing data."},
    {"company":"AeroMetric Systems","hrManager":"Ms. Pooja Kulkarni","hrEmail":"pooja.kulkarni@aerometric.demo.vll","role":"QA & Software Testing Intern","duration":"6 Weeks","skill":"Test Case Design and Bug Reporting","project":"Automated Form Validation Test Suite","challenge":"Explain how you documented reproducible steps for a failing test case."},
    {"company":"SmartCity Civic Tech","hrManager":"Mr. Nilesh Pawar","hrEmail":"nilesh.pawar@smartcity.demo.vll","role":"Web Application Intern","duration":"8 Weeks","skill":"JavaScript and Data Visualization","project":"Municipal Water Supply Complaint Tracker","challenge":"Describe how you organized status tracking so citizens could follow progress easily."},
    {"company":"Veloce Cloud Hosting","hrManager":"Ms. Ritu Verma","hrEmail":"ritu.verma@velocecloud.demo.vll","role":"Linux & DevOps Intern","duration":"6 Weeks","skill":"Linux CLI and Git Version Control","project":"Automated Static Site Build Script","challenge":"Explain how Git branching helped your team avoid overwriting each other''s code."},
    {"company":"Lumina Robotics","hrManager":"Mr. Siddharth Menon","hrEmail":"siddharth.menon@luminarobotics.demo.vll","role":"Software Tools Intern","duration":"10 Weeks","skill":"Python and Serial Communication","project":"Robot Path Simulator UI","challenge":"Describe how you verified edge cases before demonstrating the project."},
    {"company":"PaySwift Technologies","hrManager":"Ms. Divya Bansal","hrEmail":"divya.bansal@payswift.demo.vll","role":"Backend & Database Intern","duration":"8 Weeks","skill":"PostgreSQL Transactions and Constraints","project":"Student Wallet & Canteen Ledger","challenge":"Explain how you ensured balances could never go negative during concurrent requests."},
    {"company":"DocuVault Enterprise","hrManager":"Mr. Karan Malhotra","hrEmail":"karan.malhotra@docuvault.demo.vll","role":"Document Workflow Intern","duration":"6 Weeks","skill":"JavaScript File Handling and Validation","project":"Digital Bonafide Certificate Request Portal","challenge":"Describe how you validated uploaded details before final submission."},
    {"company":"NexGen Telecom","hrManager":"Ms. Shweta Jadhav","hrEmail":"shweta.jadhav@nexgen.demo.vll","role":"Network & Monitoring Intern","duration":"8 Weeks","skill":"Computer Networks and Python","project":"LAN Latency & Uptime Monitor","challenge":"Explain how you summarized technical downtime logs for non-technical managers."},
    {"company":"BrightPath Careers","hrManager":"Mr. Omkar Bhosale","hrEmail":"omkar.bhosale@brightpath.demo.vll","role":"Portal Development Intern","duration":"6 Weeks","skill":"React Router and Form Validation","project":"Diploma Placement Cell Notice Board","challenge":"Describe how you made sure only verified student notices were published."}
  ]'::jsonb;
  v_idx integer;
begin
  v_idx := abs(hashtext(coalesce(p_student_id::text, '') || ':' || coalesce(p_assignment_id::text, ''))) % 20;
  return v_scenarios -> v_idx;
end;
$$;

-- 2. Authorized RPC to retrieve the student's deterministic scenario
create or replace function public.get_practical_scenario(
  p_assignment_id uuid,
  p_student_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assign public.practical_assignments%rowtype;
  v_has_scenario boolean;
  v_target_student uuid;
begin
  select * into v_assign from public.practical_assignments where id = p_assignment_id;
  if not found then
    raise exception 'Practical assignment not found.';
  end if;

  select coalesce((config_json ->> 'hasScenario')::boolean, false)
  into v_has_scenario
  from public.practical_versions
  where id = v_assign.practical_version_id;

  if not v_has_scenario then
    return null;
  end if;

  if private.is_student() then
    if not private.student_in_active_batch(v_assign.batch_id) then
      raise exception 'You are not authorized to access this practical scenario.';
    end if;
    v_target_student := v_uid;
  elsif private.is_admin() or (private.is_teacher() and private.teacher_owns_assignment(p_assignment_id)) then
    if p_student_id is null then
      raise exception 'Student ID is required.';
    end if;
    v_target_student := p_student_id;
  else
    raise exception 'You are not authorized to access this practical scenario.';
  end if;

  return private.get_demo_email_scenario(v_target_student, p_assignment_id);
end;
$$;

revoke all on function public.get_practical_scenario(uuid, uuid) from public, anon;
grant execute on function public.get_practical_scenario(uuid, uuid) to authenticated, service_role;

-- 3. Enforce per-practical maxAttempts = 1 in start_student_attempt() & grant_resubmission_permission()
create or replace function public.start_student_attempt(p_assignment_id uuid)
returns public.student_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_assign public.practical_assignments%rowtype;
  v_prac_active boolean;
  v_max_attempts integer;
  v_existing public.student_attempts%rowtype;
  v_attempt_count integer;
  v_perm_id uuid;
  v_new public.student_attempts%rowtype;
begin
  if not private.is_student() then
    raise exception 'Only active students with an updated password can start practical attempts.';
  end if;

  select * into v_assign from public.practical_assignments where id = p_assignment_id;
  if not found or not v_assign.is_open then
    raise exception 'This practical assignment is not open.';
  end if;

  select is_active into v_prac_active from public.practicals where id = v_assign.practical_id;
  if v_prac_active is distinct from true then
    raise exception 'This practical has been archived and is no longer accepting attempts.';
  end if;

  if not private.student_in_active_batch(v_assign.batch_id) then
    raise exception 'You are not enrolled in the batch assigned to this practical.';
  end if;

  select * into v_existing
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid
    and status = 'in_progress'
  for update;

  if found then
    return v_existing;
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_assignment_id = p_assignment_id
    and student_id = v_uid;

  if v_attempt_count > 0 then
    select nullif(config_json ->> 'maxAttempts', '')::integer
    into v_max_attempts
    from public.practical_versions
    where id = v_assign.practical_version_id;

    if v_max_attempts = 1 then
      raise exception 'This practical allows only one final submission per student.';
    end if;

    select id into v_perm_id
    from public.resubmission_permissions
    where practical_assignment_id = p_assignment_id
      and student_id = v_uid
      and consumed_at is null
      and is_revoked = false
    for update;

    if v_perm_id is null then
      raise exception 'You have already submitted this practical. Request resubmission permission from your teacher.';
    end if;
  end if;

  insert into public.student_attempts (
    practical_assignment_id, practical_version_id, student_id,
    batch_id_snapshot, attempt_number, status, resubmission_permission_id
  )
  values (
    p_assignment_id, v_assign.practical_version_id, v_uid,
    v_assign.batch_id, v_attempt_count + 1, 'in_progress', v_perm_id
  )
  returning * into v_new;

  if v_perm_id is not null then
    update public.resubmission_permissions
    set consumed_at = now(),
        consumed_by_attempt_id = v_new.id
    where id = v_perm_id;
  end if;

  return v_new;
end;
$$;

create or replace function public.grant_resubmission_permission(
  p_assignment_id uuid,
  p_student_id uuid,
  p_reason text default ''
)
returns public.resubmission_permissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_max_attempts integer;
  v_perm public.resubmission_permissions%rowtype;
begin
  if not (private.is_admin() or (private.is_teacher() and private.teacher_owns_assignment(p_assignment_id))) then
    raise exception 'You are not authorized to grant resubmission for this assignment.';
  end if;

  select nullif(pv.config_json ->> 'maxAttempts', '')::integer
  into v_max_attempts
  from public.practical_assignments pa
  join public.practical_versions pv on pv.id = pa.practical_version_id
  where pa.id = p_assignment_id;

  if v_max_attempts = 1 then
    raise exception 'This practical allows only one final submission. Resubmission cannot be granted.';
  end if;

  if not exists (
    select 1 from public.student_attempts
    where practical_assignment_id = p_assignment_id
      and student_id = p_student_id
      and status in ('submitted', 'evaluated')
  ) then
    raise exception 'Student has no submitted attempt to resubmit.';
  end if;

  insert into public.resubmission_permissions (
    practical_assignment_id, student_id, granted_by, reason
  )
  values (p_assignment_id, p_student_id, v_uid, coalesce(p_reason, ''))
  returning * into v_perm;

  perform private.write_audit_log(
    v_uid, 'resubmission.granted', 'resubmission_permission', v_perm.id,
    jsonb_build_object('assignment_id', p_assignment_id, 'student_id', p_student_id)
  );

  insert into public.notifications (recipient_id, type, title, message, link_path)
  values (
    p_student_id, 'resubmission_granted', 'Resubmission Granted',
    'Your teacher has granted one resubmission opportunity for a practical.',
    '/student/practicals/' || p_assignment_id::text
  );

  return v_perm;
end;
$$;

-- 4. Update submit_student_attempt() to grade Q6 ('scenario_details') against assigned scenario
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
  v_act record;
  v_resp record;
  v_is_correct boolean;
  v_marks numeric(6, 2);
  v_auto_total numeric(6, 2) := 0;
  v_has_auto boolean := false;
  v_is_late boolean := false;
  v_teacher_id uuid;
  v_submitted_at timestamptz := now();
  v_expected_arr jsonb;
  v_actual_arr jsonb;
  v_expected_str text;
  v_actual_str text;
  v_case_sensitive boolean;
  v_scenario jsonb;
  v_matches integer;
  v_skill_tok text;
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

      if found and v_act.answer_key_json is not null then
        if v_act.activity_type = 'single_choice' then
          v_expected_str := lower(trim(coalesce(v_act.answer_key_json ->> 'correctOptionId', '')));
          v_actual_str := lower(trim(coalesce(v_resp.response_json ->> 'selectedOptionId', '')));
          v_is_correct := (v_expected_str <> '' and v_actual_str = v_expected_str);
        elsif v_act.activity_type = 'multiple_choice' then
          select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
          into v_expected_arr
          from jsonb_array_elements_text(coalesce(v_act.answer_key_json -> 'correctOptionIds', '[]'::jsonb)) as x;

          select coalesce(jsonb_agg(lower(trim(x)) order by lower(trim(x))), '[]'::jsonb)
          into v_actual_arr
          from jsonb_array_elements_text(coalesce(v_resp.response_json -> 'selectedOptionIds', '[]'::jsonb)) as x;

          v_is_correct := (jsonb_array_length(v_expected_arr) > 0 and v_actual_arr = v_expected_arr);
        elsif v_act.activity_type = 'command_text' then
          v_case_sensitive := coalesce((v_act.answer_key_json ->> 'caseSensitive')::boolean, false);
          v_actual_str := trim(coalesce(v_resp.response_json ->> 'text', ''));
          if not v_case_sensitive then
            v_actual_str := lower(v_actual_str);
          end if;
          v_is_correct := exists (
            select 1
            from jsonb_array_elements_text(coalesce(v_act.answer_key_json -> 'acceptedAnswers', '[]'::jsonb)) as a
            where (case when v_case_sensitive then trim(a) else lower(trim(a)) end) = v_actual_str
          );
        elsif v_act.activity_type = 'short_answer'
              and coalesce(v_act.answer_key_json ->> 'mode', '') = 'scenario_details' then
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

        if v_is_correct and v_marks = 0 then
          v_marks := v_act.max_marks;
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
  set status = 'submitted',
      submitted_at = v_submitted_at,
      is_late = v_is_late,
      auto_score = case when v_has_auto then v_auto_total else null end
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

-- 5. Idempotently seed Demo Practical 1: Professional Email Writing
do $$
declare
  v_subject_id uuid;
  v_practical_id uuid;
  v_version_id uuid;
begin
  select id into v_subject_id
  from public.subjects
  where lower(trim(name)) = 'professional communication'
  limit 1;

  if v_subject_id is null then
    select id into v_subject_id
    from public.subjects
    where upper(trim(code)) = 'PC101'
    limit 1;
  end if;

  if v_subject_id is null then
    insert into public.subjects (code, name, department, semester, is_active)
    values ('PC101', 'Professional Communication', 'Computer Engineering', 1, true)
    returning id into v_subject_id;
  end if;

  select id into v_practical_id
  from public.practicals
  where subject_id = v_subject_id and number = 1
  limit 1;

  if v_practical_id is null then
    insert into public.practicals (subject_id, number, title, is_active)
    values (v_subject_id, 1, 'Professional Email Writing', true)
    returning id into v_practical_id;
  end if;

  select id into v_version_id
  from public.practical_versions
  where practical_id = v_practical_id and version_number = 1
  limit 1;

  if v_version_id is null then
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

    insert into public.practical_activities (
      practical_version_id, sort_order, activity_type, grading_mode, prompt, config_json, answer_key_json, max_marks
    )
    values
      (
        v_version_id, 1, 'single_choice', 'auto',
        'Activity A — Q1. Which subject line is most appropriate for an internship application?',
        '{"options":[{"id":"a","text":"A. Hey! I need an internship"},{"id":"b","text":"B. Internship"},{"id":"c","text":"C. Application for Software Development Internship – Diploma Computer Engineering Student"},{"id":"d","text":"D. Please give me a job urgently"}]}'::jsonb,
        '{"correctOptionId":"c"}'::jsonb,
        1
      ),
      (
        v_version_id, 2, 'single_choice', 'auto',
        'Activity A — Q2. You do not personally know the HR manager. Which greeting is appropriate?',
        '{"options":[{"id":"a","text":"A. Hey bro"},{"id":"b","text":"B. Respected HR"},{"id":"c","text":"C. Dear Mr./Ms. [HR Manager''s Name]"},{"id":"d","text":"D. What''s up?"}]}'::jsonb,
        '{"correctOptionId":"c"}'::jsonb,
        1
      ),
      (
        v_version_id, 3, 'single_choice', 'auto',
        'Activity A — Q3. Which sentence is most professional?',
        '{"options":[{"id":"a","text":"A. I want internship, please give me."},{"id":"b","text":"B. I am interested in applying for the internship opportunity at your organization."},{"id":"c","text":"C. Give me a chance because I need experience."},{"id":"d","text":"D. I am the best student so hire me."}]}'::jsonb,
        '{"correctOptionId":"b"}'::jsonb,
        1
      ),
      (
        v_version_id, 4, 'single_choice', 'auto',
        'Activity A — Q4. You have no previous industry experience. What should you highlight?',
        '{"options":[{"id":"a","text":"A. Claim that you have 2 years of professional experience."},{"id":"b","text":"B. Academic projects, relevant technical skills, and willingness to learn."},{"id":"c","text":"C. Only your marks."},{"id":"d","text":"D. Your personal problems."}]}'::jsonb,
        '{"correctOptionId":"b"}'::jsonb,
        1
      ),
      (
        v_version_id, 5, 'single_choice', 'auto',
        'Activity B — Q5. Identify the most appropriate purpose of the email.',
        '{"options":[{"id":"a","text":"Request consideration for the assigned internship"},{"id":"b","text":"Ask about an unrelated job vacancy"},{"id":"c","text":"Demand immediate selection"},{"id":"d","text":"Send an informal personal message"}]}'::jsonb,
        '{"correctOptionId":"a"}'::jsonb,
        1
      ),
      (
        v_version_id, 6, 'short_answer', 'auto',
        'Activity B — Q6. Identify two relevant details from your assigned scenario that should be included in your email (such as internship role, duration, skill, project, or company).',
        '{"placeholder":"Write two specific details from your assigned scenario..."}'::jsonb,
        '{"mode":"scenario_details","minMatches":2}'::jsonb,
        2
      ),
      (
        v_version_id, 7, 'single_choice', 'auto',
        'Activity B — Q7. Select the most appropriate closing sentence.',
        '{"options":[{"id":"a","text":"A. Reply fast."},{"id":"b","text":"B. I expect you to select me."},{"id":"c","text":"C. I would appreciate the opportunity to discuss my application further."},{"id":"d","text":"D. I am waiting. Don''t ignore me."}]}'::jsonb,
        '{"correctOptionId":"c"}'::jsonb,
        1
      ),
      (
        v_version_id, 8, 'email_draft', 'manual',
        'Activity C — Q8. Write a professional email (120–180 words) to the HR manager using your assigned scenario. Include an appropriate subject line, professional greeting, self-introduction as a Diploma Computer Engineering student, clear internship request, role, duration, technical skill, academic project, special requirement/challenge, polite closing, and signature.',
        '{"fields":["to","subject","body","signature"],"suggestedWords":"120-180","scenarioHint":"Write your Subject, Email Body, and Signature independently based on your assigned scenario."}'::jsonb,
        '{"rubric":[{"id":"r1","label":"Subject line and email format","maxMarks":2},{"id":"r2","label":"Professional greeting and tone","maxMarks":2},{"id":"r3","label":"Clear introduction and purpose","maxMarks":2},{"id":"r4","label":"Relevant technical skills/project","maxMarks":2},{"id":"r5","label":"Correct use of scenario details","maxMarks":2},{"id":"r6","label":"Handling special requirement/challenge","maxMarks":2},{"id":"r7","label":"Grammar, spelling, sentence clarity","maxMarks":2},{"id":"r8","label":"Conciseness and logical structure","maxMarks":2},{"id":"r9","label":"Professional closing and contact details","maxMarks":2},{"id":"r10","label":"Originality and overall effectiveness","maxMarks":2}]}'::jsonb,
        12
      );

    update public.practical_versions
    set status = 'published',
        published_at = now()
    where id = v_version_id;
  end if;
end;
$$;

commit;

notify pgrst, 'reload schema';
