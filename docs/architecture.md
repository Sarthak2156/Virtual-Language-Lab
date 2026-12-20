# System Architecture & Database Design

**Project:** Syllabus-Based Virtual Language Lab  
**Institution:** Autonomous Diploma Engineering College *(7G502 & 7G602 referenced strictly as syllabus course codes)*  
**Current Phase:** Phase 4 – Practical 8 (`7G602`), Copy-Paste Deterrent & Teacher Dashboard Complete  
**Source of Truth:** [prd.md](./prd.md)

---

## 1. Technology Stack

| Layer | Choice | Purpose |
| :--- | :--- | :--- |
| **UI Library** | React 19 + React DOM | Component-based, reusable frontend UI |
| **Language** | JavaScript (ES2022+ / JSX) | Clean, readable syntax without TypeScript build overhead |
| **Build Tool** | Vite 6 | Fast dev server and lightweight static bundle |
| **Styling** | CSS Modules + CSS Custom Properties (`tokens.css`) | Mobile-first scoped CSS with accessible tokens |
| **Backend & Auth** | Supabase (`@supabase/supabase-js`) | Supabase Authentication, PostgreSQL 17, and Row Level Security (RLS) |
| **Syllabus Data & Fallback** | Local JSON (`src/content/`) + `localStorage` (`vll_progress_v1`) | Syllabus definitions decoupled from UI; local draft/offline fallback |
| **Testing** | Vitest + React Testing Library + `jsdom` | Unit tests for engine/auth services and full component flow tests |

---

## 2. Folder Structure (Current + Planned Phase 3 Extensions)

```text
Virtual-Language-Lab/
├── docs/                          # Governance, PRD, architecture, rules, tests, ADRs
├── public/                        # Static assets (favicon.svg; original college logo goes here)
├── supabase/
│   ├── config.jsonc               # Supabase CLI project configuration
│   └── migrations/                # Versioned SQL schema, triggers, RLS, and seed data
│       ├── 20261218181553_create_virtual_language_lab_schema.sql
│       └── 20261218181627_seed_initial_practicals.sql
├── src/
│   ├── lib/
│   │   └── supabaseClient.js      # Singleton Supabase browser client
│   ├── services/
│   │   ├── authService.js         # Student signup, role-checked login, profile CRUD
│   │   ├── practicalService.js    # Student dashboard data, Practical 3 & 8 attempts/submissions
│   │   └── teacherService.js      # Teacher roster, rubric config, per-email grading & publish
│   ├── state/
│   │   ├── AuthContext.jsx        # Session hydration, auth state listener, login/register/logout
│   │   ├── LabContext.jsx         # Practical 3 & 8 context + Supabase cloud sync + localStorage fallback
│   │   └── labReducer.js          # Pure Practical 3 state machine
│   ├── utils/
│   │   └── noPaste.js             # Reusable paste/cut/copy/context-menu deterrent for writing fields
│   ├── content/
│   │   ├── registry.js            # Practical catalogue (practical-3, practical-8)
│   │   └── practicals/
│   │       ├── practical-3.json   # Communication Skills (7G502) Practical 3 content
│   │       └── practical-8.json   # Professional Communication (7G602) Practical 8 scenarios & rubric
│   ├── engine/
│   │   ├── emailValidation.js     # Practical 8 basic field checks & rubric total math
│   │   ├── progress.js            # Practical 3 stage & question progress
│   │   ├── scoring.js             # Practical 3 scoring & performance tiers
│   │   ├── storage.js             # Safe localStorage fallbacks (vll_progress_v1, vll_p8_drafts_v1)
│   │   └── validation.js          # Practical 3 answer normalization & validation
│   ├── components/                # Reusable layout, common UI, and activity renderers
│   └── views/                     # AuthView, StudentDashboardView, EmailPracticalView, TeacherDashboardView, TeacherReviewView, ProfileView, Practical 3 views
├── tests/
│   ├── unit/                      # engine.test.js, authService.test.js, practicalService.test.js, emailAndNoPaste.test.js
│   └── components/                # AppFlow.test.jsx, AuthFlow.test.jsx, StudentDashboardFlow.test.jsx, Practical8AndTeacherFlow.test.jsx
├── .env.example                   # Non-secret template (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)
└── .gitignore                     # Ignores .env.local, .env, node_modules, dist
```

---

## 3. Database Schema & Relationships (PostgreSQL / Supabase)

Ten normalized tables in `public` support strict role separation, multi-teacher batch allocation (`teacher_batches` & `student_batches`), Practical 3 (`7G502`), Practical 8 (`7G602`), controlled resubmission, and future practicals without altering `public.profiles`:

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 via trigger"
    PROFILES ||--o| STUDENT_BATCHES : "student_id"
    BATCHES ||--o{ STUDENT_BATCHES : "batch_id"
    PROFILES ||--o{ TEACHER_BATCHES : "teacher_id"
    BATCHES ||--o{ TEACHER_BATCHES : "batch_id"
    PROFILES ||--o| COORDINATORS : "user_id"
    PROFILES ||--o{ PRACTICAL_ATTEMPTS : "student_id"
    PRACTICALS ||--o{ PRACTICAL_ACTIVITIES : "practical_id"
    PRACTICALS ||--o{ PRACTICAL_ATTEMPTS : "practical_id"
    PRACTICAL_ATTEMPTS ||--o{ PRACTICAL_SUBMISSIONS : "attempt_id"
    PRACTICAL_ACTIVITIES ||--o{ PRACTICAL_SUBMISSIONS : "activity_id"
    PRACTICAL_SUBMISSIONS ||--o| TEACHER_EVALUATIONS : "submission_id"
    PROFILES ||--o{ TEACHER_EVALUATIONS : "teacher_id"
```

### Table Summary
1. **`public.profiles`** (`id` FK -> `auth.users`, `email`, `full_name`, `role` `student | teacher`, `roll_number` unique, `department`, `semester`, timestamps) — *unchanged from Phase 2*
2. **`public.batches`** (`id`, `name` unique, `department`, `semester`, `academic_year`, `is_active`, timestamps)
3. **`public.teacher_batches`** (`id`, `teacher_id` FK -> `profiles`, `batch_id` FK -> `batches`, `subject_code`, unique `(teacher_id, batch_id)`)
4. **`public.student_batches`** (`id`, `student_id` unique FK -> `profiles`, `batch_id` FK -> `batches`, `assigned_by` FK -> `profiles`, timestamps)
5. **`public.coordinators`** (`user_id` PK FK -> `profiles`, `created_at`)
6. **`public.practicals`** (`id`, `practical_number`, `subject_code`, `subject_name`, `title`, `description`, `evaluation_type` `automatic | teacher_rubric | hybrid`, `max_marks`, `rubric_config` jsonb, `is_active`)
7. **`public.practical_activities`** (`id`, `practical_id` FK, `activity_type`, `sort_order`, `title`, `prompt`, `config` jsonb, `max_marks`)
8. **`public.practical_attempts`** (`id`, `student_id` FK, `practical_id` FK, `attempt_number`, `status` `in_progress | submitted | evaluated`, `current_stage`, `current_question_index`, `auto_score`, `auto_max_score`, `teacher_marks`, `max_marks`, `percentage`, `teacher_feedback`, `evaluated_by` FK, `submitted_at`, `evaluated_at`)
9. **`public.practical_submissions`** (`id`, `attempt_id` FK, `student_id` FK, `practical_id` FK, `activity_id` FK, `submission_type` `objective_answer | email_draft`, `response_data` jsonb, `is_correct`, `auto_score`, `is_submitted`, `submitted_at`)
10. **`public.teacher_evaluations`** (`id`, `submission_id` unique FK, `attempt_id` FK, `student_id` FK, `teacher_id` FK, `rubric_scores` jsonb, `marks_awarded`, `max_marks`, `feedback`, `is_published`, `evaluated_at`)
11. **`public.resubmission_permissions`** (`id`, `student_id` FK, `practical_id` FK, `is_enabled` boolean, `granted_by` FK, `reason`, `granted_at`, `consumed_at`, unique `(student_id, practical_id)`)

All foreign keys and RLS filter columns have explicit B-tree indexes.

---

## 4. Authentication Flow & Teacher Provisioning

### 4.1 Environment Variables
Create `.env.local` (ignored by Git via `.gitignore`):
```ini
VITE_SUPABASE_URL=https://lsxhooeuqvumyjahclpu.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<project-publishable-key>
```
Never place `service_role` or `sb_secret_...` keys in `.env.local` or frontend source code.

### 4.2 Auth Flow
1. On startup, `AuthContext` validates the active session via `supabase.auth.getUser()` and fetches the user's `public.profiles` row.
2. **Student Registration:** `registerStudent()` calls `supabase.auth.signUp()` with profile metadata (`full_name`, `roll_number`, `department`, `semester`) and **no `role` field**. Trigger `private.handle_new_user()` always inserts `role = 'student'`.
3. **Separate Portals & Admin Routing:** `AuthView` presents separate **Student Login**, **Student Registration**, and **Teacher Login** tabs. `signInWithRole()` checks `profile.role` and `profile.is_active` after login, routing `'admin'` users entering through **Teacher Login** to `AdminDashboardView`, `'teacher'` users to `TeacherDashboardView`, and immediately calling `signOut()` on cross-role login attempts.
4. **Session Persistence & Logout:** Managed by Supabase Auth (`persistSession: true`) and `onAuthStateChange`.

### 4.3 Admin & Teacher Account Provisioning Procedure
Teacher and Admin accounts **cannot** be created through public registration:
1. **Designated Admin Setup (One-time in Supabase Dashboard):**
   - Create the Admin user in **Supabase Dashboard -> Authentication -> Users -> Add User** (e.g., `admin@2156gmail.com`, auto-confirm enabled).
   - Run in **Supabase Dashboard -> SQL Editor**:
     ```sql
     update public.profiles
     set role = 'admin',
         full_name = 'Lab Administrator',
         is_active = true
     where email = 'admin@2156gmail.com';
     ```
2. **Teacher Provisioning via Admin Dashboard:**
   - Once signed in as Admin through **Teacher Login**, open **Teacher Management -> Create Teacher Account**, which invokes the `admin-provision-teacher` Supabase Edge Function (`supabase/functions/admin-provision-teacher/index.ts`).
   - The Edge Function verifies the caller's JWT and `profiles.role === 'admin'`, creates/invites the faculty Auth user via `SUPABASE_SERVICE_ROLE_KEY`, and assigns `role = 'teacher'` (never exposing service-role credentials to the browser).

---

## 5. Row Level Security (RLS), Pre-Enrollment & Trigger Protections

- **Anonymous (`anon`) access revoked:** All custom tables (`profiles`, `practicals`, `practical_activities`, `practical_attempts`, `practical_submissions`, `teacher_evaluations`, `batches`, `teacher_batches`, `student_batches`, `student_enrollments`, `resubmission_permissions`) revoke `anon` privileges and require `TO authenticated`.
- **Helper functions in `private` schema (`SECURITY DEFINER`, `set search_path = ''`):**
  - `private.is_admin()`: Checks `(select auth.uid())` against `public.profiles` where `role = 'admin' and is_active = true`.
  - `private.is_teacher()`: Checks `(select auth.uid())` against `public.profiles` where `role in ('teacher', 'admin') and is_active = true`.
  - `private.teacher_owns_student(p_student_id)`: Verifies the teacher is allocated to the student's batch via `teacher_batches` and `student_batches`.
- **Pre-Enrollment Linking & Anti-Claim (`private.handle_new_user()`):** On student signup, matches `student_enrollments` by `enrollment_number` (preventing claiming an already-linked enrollment), forces `role = 'student'`, and automatically inserts `student_batches` from `student_enrollments.batch_id`.
- **Role & Marks Tampering Blocked:** `private.protect_profile_role()` rejects client attempts to alter `role`, `id`, `roll_number`, or `is_active`; `private.protect_attempt_evaluation()` and `private.protect_locked_attempt()` protect marks, feedback, and submitted attempts.
- **Policies:**
  - `profiles`: Students select/update own row only; teachers select allocated students; admins manage all profiles.
  - `batches`, `teacher_batches`, `student_batches`, `student_enrollments`: Admins have full CRUD; teachers read allocated batches/students; students read only their own batch and allocated teacher.
  - `practical_attempts`, `practical_submissions`, `teacher_evaluations`, `resubmission_permissions`: Students access only their own records (`teacher_evaluations` only when `is_published = true`); teachers access and evaluate only allocated students; admins have oversight.

---

## 6. Database Migration Instructions

All schema changes are tracked in `supabase/migrations/`:
- When applying via Supabase CLI locally linked to `lsxhooeuqvumyjahclpu`:
  ```powershell
  npx supabase link --project-ref lsxhooeuqvumyjahclpu
  npx supabase db push --dry-run
  npx supabase db push --yes
  ```
- When working with Supabase MCP, apply reviewed DDL via `apply_migration` and save the matching timestamped `.sql` file under `supabase/migrations/`.
