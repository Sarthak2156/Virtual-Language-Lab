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

Six normalized tables in `public` support Practical 3 (`7G502`), Practical 8 (`7G602`), and future practicals without redesign:

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 via trigger"
    PROFILES ||--o{ PRACTICAL_ATTEMPTS : "student_id"
    PRACTICALS ||--o{ PRACTICAL_ACTIVITIES : "practical_id"
    PRACTICALS ||--o{ PRACTICAL_ATTEMPTS : "practical_id"
    PRACTICAL_ATTEMPTS ||--o{ PRACTICAL_SUBMISSIONS : "attempt_id"
    PRACTICAL_ACTIVITIES ||--o{ PRACTICAL_SUBMISSIONS : "activity_id"
    PRACTICAL_SUBMISSIONS ||--o| TEACHER_EVALUATIONS : "submission_id"
    PROFILES ||--o{ TEACHER_EVALUATIONS : "teacher_id"
```

### Table Summary
1. **`public.profiles`** (`id` FK -> `auth.users`, `email`, `full_name`, `role` `student | teacher`, `roll_number` unique, `department`, `semester`, timestamps)
2. **`public.practicals`** (`id`, `practical_number`, `subject_code`, `subject_name`, `title`, `description`, `evaluation_type` `automatic | teacher_rubric | hybrid`, `max_marks`, `rubric_config` jsonb, `is_active`)
3. **`public.practical_activities`** (`id`, `practical_id` FK, `activity_type`, `sort_order`, `title`, `prompt`, `config` jsonb, `max_marks`)
4. **`public.practical_attempts`** (`id`, `student_id` FK, `practical_id` FK, `attempt_number`, `status` `in_progress | submitted | evaluated`, `current_stage`, `current_question_index`, `auto_score`, `auto_max_score`, `teacher_marks`, `max_marks`, `percentage`, `teacher_feedback`, `evaluated_by` FK, `submitted_at`, `evaluated_at`)
5. **`public.practical_submissions`** (`id`, `attempt_id` FK, `student_id` FK, `practical_id` FK, `activity_id` FK, `submission_type` `objective_answer | email_draft`, `response_data` jsonb, `is_correct`, `auto_score`, `is_submitted`, `submitted_at`)
6. **`public.teacher_evaluations`** (`id`, `submission_id` unique FK, `attempt_id` FK, `student_id` FK, `teacher_id` FK, `rubric_scores` jsonb, `marks_awarded`, `max_marks`, `feedback`, `is_published`, `evaluated_at`)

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
3. **Separate Portals:** `AuthView` presents separate **Student Login**, **Student Registration**, and **Teacher Login** tabs. `signInWithRole()` checks `profile.role` after login and immediately calls `signOut()` if a student tries Teacher Login or a teacher tries Student Login.
4. **Session Persistence & Logout:** Managed by Supabase Auth (`persistSession: true`) and `onAuthStateChange`.

### 4.3 Teacher Account Provisioning Procedure (Admin-Only)
Teacher accounts **cannot** be created through public registration:
1. Create the faculty user in **Supabase Dashboard -> Authentication -> Users -> Add User** (using email + password).
2. Open **Supabase Dashboard -> SQL Editor** and run:
   ```sql
   update public.profiles
   set role = 'teacher',
       full_name = 'Prof. <Faculty Name>'
   where email = '<faculty-email@college.edu>';
   ```
3. The faculty member can now sign in exclusively via the **Teacher Login** tab.

---

## 5. Row Level Security (RLS) & Trigger Protections

- **Anonymous (`anon`) access revoked:** All six tables revoke `anon` privileges and require `TO authenticated`.
- **Helper function `private.is_teacher()`:** Lives in a non-exposed `private` schema (`SECURITY DEFINER`, `set search_path = ''`), checks `(select auth.uid())` against `public.profiles` where `role = 'teacher'`.
- **Role escalation blocked:** `private.protect_profile_role()` (`BEFORE UPDATE ON public.profiles`) rejects any client attempt to alter `role` or `id`.
- **Marks tampering blocked:** `private.protect_attempt_evaluation()` (`BEFORE UPDATE ON public.practical_attempts`) rejects student attempts to change `teacher_marks`, `teacher_feedback`, `evaluated_by`, `evaluated_at`, or set `status = 'evaluated'`.
- **Policies:**
  - `profiles`: Students select/update own row only; teachers select all rows.
  - `practical_attempts` & `practical_submissions`: Students access only their own rows; teachers read all rows and evaluate attempts.
  - `teacher_evaluations`: Students can only `SELECT` their own rows where `is_published = true`; only teachers can `INSERT`, `UPDATE`, or `DELETE`.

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
