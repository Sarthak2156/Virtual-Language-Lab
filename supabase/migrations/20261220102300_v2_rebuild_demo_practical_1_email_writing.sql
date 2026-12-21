-- ============================================================================
-- Migration 023: Non-Destructive Rebuild of Demo Practical 1 — Professional
--                Email Writing (Versioned + Historical Data Preserved)
--   1. Fix minor typo in scenario #6 ("Mr. Rohan Patil") while preserving all
--      20 deterministic personalized internship scenarios.
--   2. Preserve PC101 Practical #1, any existing practical_versions (archiving
--      prior published version(s)), all 6+ student_attempts, attempt_responses,
--      evaluations, activity_rubric_scores, and practical_assignments.
--   3. Create & publish the next version (v_next_version) of PC101 Practical #1
--      with the 8 rebuilt activities (20 marks, maxAttempts: 1, hasScenario: true,
--      Q1-Q5 & Q7 MCQs, Q6 scenario understanding, Q8 non-pasteable email draft
--      with 6-criterion 12-mark rubric).
--   4. Point existing practical_assignments for PC101 Practical #1 to the newly
--      published version so new student attempts use the rebuilt version while
--      existing attempts remain pinned to their original practical_version_id.
-- ============================================================================

begin;

-- 1. Update private 20-scenario generator (fixes "Mr. Rohan Patil" spacing)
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
    {"company":"DataPulse Analytics","hrManager":"Ms. Priya Deshmukh","hrEmail":"priya.deshmukh@datapulse.demo.vll","role":"Database Management Intern","duration":"6 Weeks","skill":"PostgreSQL and SQL Queries","project":"Hostel Mess Billing Database","challenge":"Explain how you prevented duplicate records and ensured data accuracy in your database."},
    {"company":"FinEdge Systems","hrManager":"Mr. Amitabh Joshi","hrEmail":"amitabh.joshi@finedge.demo.vll","role":"Java Development Intern","duration":"12 Weeks","skill":"Java and Object-Oriented Programming","project":"Campus Fee Receipt Generator","challenge":"Mention a difficult bug you resolved during testing and what you learned from it."},
    {"company":"CyberShield Labs","hrManager":"Ms. Kavita Nair","hrEmail":"kavita.nair@cybershield.demo.vll","role":"Application Security Intern","duration":"6 Weeks","skill":"Authentication & Input Validation","project":"Secure Login & Password Strength Checker","challenge":"Explain why input validation and password security are important in web applications."},
    {"company":"GreenGrid Energy Tech","hrManager":"Mr. Rohan Patil","hrEmail":"rohan.patil@greengrid.demo.vll","role":"Python Programming Intern","duration":"8 Weeks","skill":"Python Scripting and File Handling","project":"Solar Power Usage CSV Analyzer","challenge":"Describe how your script saved manual effort or reduced calculation errors."},
    {"company":"MedLink Digital Health","hrManager":"Dr. Sneha Gokhale","hrEmail":"sneha.gokhale@medlink.demo.vll","role":"UI/UX & Web Intern","duration":"6 Weeks","skill":"Accessible HTML Forms and UI Design","project":"Clinic Appointment Booking Prototype","challenge":"Explain how you designed clear form labels and error messages for non-technical users."},
    {"company":"TransLogix Mobility","hrManager":"Mr. Vikramaditya Rao","hrEmail":"vikram.rao@translogix.demo.vll","role":"Backend API Intern","duration":"8 Weeks","skill":"REST APIs and JSON","project":"Bus Route & Timetable Lookup Service","challenge":"Describe how you tested API endpoints and handled invalid user requests."},
    {"company":"EduSpark Learning","hrManager":"Ms. Anjali Mehta","hrEmail":"anjali.mehta@eduspark.demo.vll","role":"EdTech Web Intern","duration":"6 Weeks","skill":"JavaScript DOM & LocalStorage","project":"Interactive Vocabulary Quiz App","challenge":"Explain how you kept learners engaged with immediate feedback."},
    {"company":"AgriSense IoT","hrManager":"Mr. Sandeep Chavan","hrEmail":"sandeep.chavan@agrisense.demo.vll","role":"Embedded & Web Dashboard Intern","duration":"10 Weeks","skill":"C Programming and Sensor Data Logging","project":"Smart Soil Moisture Monitor","challenge":"Describe how you presented technical sensor readings clearly to farmers or end users."},
    {"company":"PixelForge Studio","hrManager":"Ms. Meera Iyer","hrEmail":"meera.iyer@pixelforge.demo.vll","role":"Frontend Developer Intern","duration":"6 Weeks","skill":"CSS Grid, Flexbox, and JavaScript","project":"Polytechnic Department Event Portal","challenge":"Explain how you collaborated with classmates to meet a tight project deadline."},
    {"company":"RetailWave Commerce","hrManager":"Mr. Harish Tiwari","hrEmail":"harish.tiwari@retailwave.demo.vll","role":"Full-Stack Web Intern","duration":"8 Weeks","skill":"React, Node.js, and SQL","project":"Campus Canteen Order Queue App","challenge":"Describe how you handled peak-hour order updates without losing data."},
    {"company":"AeroMetric Systems","hrManager":"Ms. Pooja Kulkarni","hrEmail":"pooja.kulkarni@aerometric.demo.vll","role":"Software Testing Intern","duration":"6 Weeks","skill":"Test Case Design and Bug Reporting","project":"Automated Form Validation Test Suite","challenge":"Explain how you documented reproducible steps for a failing test case."},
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

-- 2. Non-destructively version & publish rebuilt PC101 Practical #1
do $$
declare
  v_subject_id uuid;
  v_subject_name text;
  v_practical_id uuid;
  v_next_version integer;
  v_version_id uuid;
begin
  -- Resolve PC101 strictly (never touch PCO / 7G502)
  select id, name
  into v_subject_id, v_subject_name
  from public.subjects
  where upper(trim(code)) = 'PC101';

  if v_subject_id is not null then
    if lower(trim(v_subject_name)) <> 'professional communication' then
      raise exception 'Conflict: Subject PC101 has unexpected name "%". Aborting rebuild.', v_subject_name;
    end if;
  else
    insert into public.subjects (code, name, department, semester, is_active)
    values ('PC101', 'Professional Communication', 'Computer Engineering', 1, true)
    returning id into v_subject_id;
  end if;

  -- Reuse existing PC101 Practical #1 if present, or create it
  select id into v_practical_id
  from public.practicals
  where subject_id = v_subject_id and number = 1;

  if v_practical_id is null then
    insert into public.practicals (subject_id, number, title, is_active)
    values (v_subject_id, 1, 'Professional Email Writing', true)
    returning id into v_practical_id;
  else
    update public.practicals
    set title = 'Professional Email Writing',
        is_active = true
    where id = v_practical_id;
  end if;

  -- Archive any currently published version(s) without modifying their activities or historical attempts
  update public.practical_versions
  set status = 'archived'
  where practical_id = v_practical_id
    and status = 'published';

  select coalesce(max(version_number), 0) + 1
  into v_next_version
  from public.practical_versions
  where practical_id = v_practical_id;

  -- Insert rebuilt version as draft first so pa_protect_published allows inserting activities
  insert into public.practical_versions (
    practical_id, version_number, status, title, description, instructions,
    practical_type, max_marks, config_json
  )
  values (
    v_practical_id,
    v_next_version,
    'draft',
    'Professional Email Writing',
    'Activity-based personalized internship application email practical (20 marks).',
    E'Objective: Write a clear, polite, well-structured formal internship application email.\n\n1. Review your personalized internship scenario carefully.\n2. Complete Q1–Q7 (8 auto-graded marks).\n3. Write a complete formal internship email in Q8 (12 teacher-graded marks) without pasting copied text.\n4. Note: This practical allows only ONE final submission per student.',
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
      'Q1. What is the primary purpose of a professional email when applying for an internship?',
      '{"options":[{"id":"a","text":"A. To communicate casually with friends."},{"id":"b","text":"B. To formally introduce yourself and communicate your application clearly."},{"id":"c","text":"C. To share unrelated personal information."},{"id":"d","text":"D. To avoid providing relevant details."}]}'::jsonb,
      '{"correctOptionId":"b"}'::jsonb,
      1
    ),
    (
      v_version_id, 2, 'single_choice', 'auto',
      'Q2. Which subject line is most appropriate for an internship application email?',
      '{"options":[{"id":"a","text":"A. Hello Sir!!!"},{"id":"b","text":"B. Please read this message urgently."},{"id":"c","text":"C. Application for Software Development Internship — [Your Name]"},{"id":"d","text":"D. Internship stuff."}]}'::jsonb,
      '{"correctOptionId":"c"}'::jsonb,
      1
    ),
    (
      v_version_id, 3, 'single_choice', 'auto',
      'Q3. Which opening is most suitable when writing to a known HR manager in a formal internship application?',
      '{"options":[{"id":"a","text":"A. Hey buddy!"},{"id":"b","text":"B. Dear Ms. Sharma,"},{"id":"c","text":"C. Yo HR!"},{"id":"d","text":"D. What''s up?"}]}'::jsonb,
      '{"correctOptionId":"b"}'::jsonb,
      1
    ),
    (
      v_version_id, 4, 'single_choice', 'auto',
      'Q4. Which sentence demonstrates professional and respectful language?',
      '{"options":[{"id":"a","text":"A. Give me an internship immediately."},{"id":"b","text":"B. I am interested in applying for the internship and would appreciate your consideration."},{"id":"c","text":"C. You must select me."},{"id":"d","text":"D. I need a job, so reply quickly."}]}'::jsonb,
      '{"correctOptionId":"b"}'::jsonb,
      1
    ),
    (
      v_version_id, 5, 'single_choice', 'auto',
      'Q5. What is the best practice when attaching a resume to an internship application email?',
      '{"options":[{"id":"a","text":"A. Mention the attached resume in the email and use a clear professional filename."},{"id":"b","text":"B. Attach an unrelated file without mentioning it."},{"id":"c","text":"C. Use a filename containing random symbols."},{"id":"d","text":"D. Send an empty email with an attachment only."}]}'::jsonb,
      '{"correctOptionId":"a"}'::jsonb,
      1
    ),
    (
      v_version_id, 6, 'short_answer', 'auto',
      E'Q6. Write a brief sentence or two explaining:\n- The company you are applying to.\n- The internship role.\n- The internship duration.\n- One relevant project or skill.\n- The HR manager''s name.',
      '{"placeholder":"Summarize your assigned company, role, duration, project/skill, and HR manager..."}'::jsonb,
      '{"mode":"scenario_details","minMatches":2}'::jsonb,
      2
    ),
    (
      v_version_id, 7, 'single_choice', 'auto',
      'Q7. Which closing is most appropriate for a formal internship application email?',
      '{"options":[{"id":"a","text":"A. Bye bro!"},{"id":"b","text":"B. See ya!"},{"id":"c","text":"C. Thank you for your time and consideration."},{"id":"d","text":"D. Reply ASAP."}]}'::jsonb,
      '{"correctOptionId":"c"}'::jsonb,
      1
    ),
    (
      v_version_id, 8, 'email_draft', 'manual',
      E'Q8. Using the personalized scenario provided to you, write a complete formal internship application email to the specified HR manager.\n\nYour email must:\n- Address the correct HR manager.\n- Use a professional subject line.\n- Introduce yourself appropriately.\n- Clearly mention the internship role and company.\n- Explain your relevant technical skills.\n- Mention a relevant academic project or experience.\n- State your availability or internship duration appropriately.\n- Politely request consideration for the internship.\n- Mention your resume attachment.\n- Use a professional closing and signature.',
      '{"fields":["to","subject","body","signature"],"suggestedWords":"120-180","noPrefill":true,"scenarioHint":"Complete To, Subject, Email Body, and Signature independently based on your personalized scenario."}'::jsonb,
      '{"rubric":[{"id":"c1","label":"Correct recipient, salutation, and subject","maxMarks":2},{"id":"c2","label":"Clear purpose and internship role","maxMarks":2},{"id":"c3","label":"Relevant skills and project details","maxMarks":2},{"id":"c4","label":"Correct company and scenario details","maxMarks":2},{"id":"c5","label":"Professional tone, grammar, and organization","maxMarks":2},{"id":"c6","label":"Proper closing, signature, and resume attachment mention","maxMarks":2}]}'::jsonb,
      12
    );

  -- Publish the rebuilt version
  update public.practical_versions
  set status = 'published',
      published_at = now()
  where id = v_version_id;

  -- Point existing batch assignments to the new published version so new attempts
  -- use the rebuilt activities while existing student_attempts stay pinned to v1.
  update public.practical_assignments
  set practical_version_id = v_version_id
  where practical_id = v_practical_id;
end;
$$;

commit;

notify pgrst, 'reload schema';
