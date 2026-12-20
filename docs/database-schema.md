# Database Schema & RLS Plan — Virtual Language Lab (V2)

> **Status:** Phase 2 — Design Document Only (NO Executable SQL Written or Executed)  
> **Target:** Clean separate staging/test PostgreSQL database (R5). Live Supabase (`lsxhooeuqvumyjahclpu`) remains untouched.

---

## 1. Entity Relationship Overview

The V2 schema separates **identity** (`profiles`), **academic structure** (`academic_years`, `batches`, `subjects`, `student_batch_memberships`, `teacher_subject_assignments`), **data-driven curriculum & immutable versioning** (`practicals`, `practical_versions`, `practical_activities`, `practical_assignments`), **student work & grading** (`student_attempts`, `attempt_responses`, `evaluations`, `activity_rubric_scores`, `resubmission_permissions`), and **operations** (`password_reset_requests`, `notifications`, `audit_logs`).

Key modeling principles:
- **No plaintext passwords anywhere.** Credentials live exclusively inside Supabase `auth.users`.
- **Soft deactivation only.** Academic entities use `is_active` / `status` flags; historical records are preserved indefinitely (A5).
- **Single source of truth for authorization.** Roles, active flags, batch memberships, and teacher assignments live in PostgreSQL and are enforced by RLS + helper functions in a non-exposed `private` schema.

---

## 2. ER Diagram (Mermaid)

```mermaid
erDiagram
    PROFILES ||--o{ STUDENT_BATCH_MEMBERSHIPS : "has history"
    BATCHES ||--o{ STUDENT_BATCH_MEMBERSHIPS : "contains"
    ACADEMIC_YEARS ||--o{ BATCHES : "groups"
    PROFILES ||--o{ TEACHER_SUBJECT_ASSIGNMENTS : "teaches"
    BATCHES ||--o{ TEACHER_SUBJECT_ASSIGNMENTS : "assigned to"
    SUBJECTS ||--o{ TEACHER_SUBJECT_ASSIGNMENTS : "covers"
    SUBJECTS ||--o{ PRACTICALS : "defines"
    PRACTICALS ||--o{ PRACTICAL_VERSIONS : "versions"
    PRACTICAL_VERSIONS ||--o{ PRACTICAL_ACTIVITIES : "contains"
    PRACTICAL_VERSIONS ||--o{ PRACTICAL_ASSIGNMENTS : "assigned as"
    BATCHES ||--o{ PRACTICAL_ASSIGNMENTS : "receives"
    SUBJECTS ||--o{ PRACTICAL_ASSIGNMENTS : "for subject"
    PRACTICAL_ASSIGNMENTS ||--o{ STUDENT_ATTEMPTS : "attempted in"
    PRACTICAL_VERSIONS ||--o{ STUDENT_ATTEMPTS : "pinned to"
    PROFILES ||--o{ STUDENT_ATTEMPTS : "student owns"
    STUDENT_ATTEMPTS ||--o{ ATTEMPT_RESPONSES : "records"
    PRACTICAL_ACTIVITIES ||--o{ ATTEMPT_RESPONSES : "answered by"
    STUDENT_ATTEMPTS ||--o| EVALUATIONS : "graded by"
    EVALUATIONS ||--o{ ACTIVITY_RUBRIC_SCORES : "breaks down"
    PRACTICAL_ASSIGNMENTS ||--o{ RESUBMISSION_PERMISSIONS : "allows"
    PROFILES ||--o{ RESUBMISSION_PERMISSIONS : "granted to"
    PROFILES ||--o{ PASSWORD_RESET_REQUESTS : "requests"
    PROFILES ||--o{ NOTIFICATIONS : "receives"
    PROFILES ||--o{ AUDIT_LOGS : "actor"
```

---

## 3. Proposed Tables, Columns, Keys & Constraints

### 3.1 `public.profiles`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, FK → `auth.users(id)` | Matches Supabase Auth user ID |
| `role` | `text` | NOT NULL, CHECK `IN ('admin','teacher','student')` | Immutable except by Admin/service_role |
| `enrollment_number` | `text` | NULLABLE, UNIQUE (partial `WHERE role = 'student'`) | Required for students (CHECK), uppercase trimmed |
| `email` | `text` | NULLABLE, UNIQUE (`lower(trim(email))` where NOT NULL) | Required for `admin`/`teacher` (CHECK); optional for `student` (R1) |
| `full_name` | `text` | NOT NULL | Display name |
| `department` | `text` | NULLABLE | Branch/department |
| `designation` | `text` | NULLABLE | Optional staff designation |
| `is_active` | `boolean` | NOT NULL DEFAULT `true` | Soft deactivation (A5) |
| `must_change_password` | `boolean` | NOT NULL DEFAULT `true` | Forced first-login change for all 3 roles (R6) |
| `password_changed_at` | `timestamptz` | NULLABLE | Set server-side only |
| `created_by` | `uuid` | NULLABLE, FK → `profiles(id)` | Admin who created account |
| `created_at` / `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` | Updated by trigger |

### 3.2 `public.academic_years`
- `id` (`uuid` PK), `label` (`text` UNIQUE NOT NULL, e.g. `2026-27`), `starts_on` (`date`), `ends_on` (`date`), `is_current` (`boolean` DEFAULT `false`, partial UNIQUE `WHERE is_current = true`), `is_active` (`boolean` DEFAULT `true`), `created_at`, `updated_at`.

### 3.3 `public.batches`
- `id` (`uuid` PK), `academic_year_id` (`uuid` NOT NULL FK → `academic_years(id)`), `name` (`text` NOT NULL, e.g. `S1`), `department` (`text` NOT NULL), `semester` (`integer` NOT NULL CHECK `1..8`), `is_active` (`boolean` NOT NULL DEFAULT `true`), `created_by` (`uuid` FK → `profiles(id)`), `created_at`, `updated_at`.
- **Unique:** `UNIQUE (academic_year_id, department, semester, name)`.

### 3.4 `public.subjects`
- `id` (`uuid` PK), `code` (`text` NOT NULL UNIQUE, normalized uppercase), `name` (`text` NOT NULL), `semester` (`integer` NOT NULL CHECK `1..8`), `department` (`text` NULLABLE), `is_active` (`boolean` NOT NULL DEFAULT `true`), `created_by` (`uuid` FK → `profiles(id)`), `created_at`, `updated_at`.

### 3.5 `public.student_batch_memberships` *(Transfer History Model)*
- `id` (`uuid` PK), `student_id` (`uuid` NOT NULL FK → `profiles(id)`), `batch_id` (`uuid` NOT NULL FK → `batches(id)`), `is_active` (`boolean` NOT NULL DEFAULT `true`), `joined_at` (`timestamptz` NOT NULL DEFAULT `now()`), `left_at` (`timestamptz` NULLABLE), `assigned_by` (`uuid` FK → `profiles(id)`), `transfer_reason` (`text` NULLABLE), `created_at`.
- **Critical constraint (A4):** Partial unique index `UNIQUE (student_id) WHERE is_active = true` — guarantees **exactly one active batch per student** while preserving unlimited inactive historical rows.
- **Check:** `(is_active = true AND left_at IS NULL) OR (is_active = false AND left_at IS NOT NULL)`.

### 3.6 `public.teacher_subject_assignments` *(Batch + Subject Allocation)*
- `id` (`uuid` PK), `teacher_id` (`uuid` NOT NULL FK → `profiles(id)`), `batch_id` (`uuid` NOT NULL FK → `batches(id)`), `subject_id` (`uuid` NOT NULL FK → `subjects(id)`), `is_active` (`boolean` NOT NULL DEFAULT `true`), `assigned_by` (`uuid` FK → `profiles(id)`), `assigned_at` (`timestamptz` NOT NULL DEFAULT `now()`), `ended_at` (`timestamptz` NULLABLE).
- **Critical constraint (R4):** Partial unique index `UNIQUE (batch_id, subject_id) WHERE is_active = true` — guarantees **exactly one active teacher per `(batch, subject)`**, while allowing a teacher to hold unlimited batches and subjects and preserving inactive reassignment history.

### 3.7 `public.practicals`, `public.practical_versions` & `public.practical_activities` *(Data-Driven & Immutable)*
- **`practicals` (stable identity):** `id` (`uuid` PK), `subject_id` (`uuid` NOT NULL FK → `subjects(id)`), `number` (`integer` NOT NULL CHECK `> 0`), `title` (`text` NOT NULL), `is_active` (`boolean` NOT NULL DEFAULT `true`), `created_by` (`uuid` FK → `profiles(id)`), `created_at`, `updated_at`.
  - **Unique:** `UNIQUE (subject_id, number)`.
- **`practical_versions` (immutable once published):** `id` (`uuid` PK), `practical_id` (`uuid` NOT NULL FK → `practicals(id)`), `version_number` (`integer` NOT NULL CHECK `> 0`), `status` (`text` NOT NULL CHECK `IN ('draft','published','archived')`), `title` (`text` NOT NULL), `description` (`text`), `instructions` (`text`), `practical_type` (`text` NOT NULL CHECK `IN ('objective','written','mixed')`), `max_marks` (`numeric(6,2)` NOT NULL CHECK `> 0`), `config_json` (`jsonb` NOT NULL DEFAULT `'{}'`), `published_at` (`timestamptz` NULLABLE), `published_by` (`uuid` NULLABLE FK → `profiles(id)`), `created_by` (`uuid` FK → `profiles(id)`), `created_at`, `updated_at`.
  - **Unique:** `UNIQUE (practical_id, version_number)`.
  - **Immutability trigger:** Once `status IN ('published','archived')`, content columns cannot be modified (only `status` may move from `published` → `archived`). Any edit clones into a new `draft` version (`version_number + 1`).
- **`practical_activities` (scoped to a version):** `id` (`uuid` PK), `practical_version_id` (`uuid` NOT NULL FK → `practical_versions(id)`), `sort_order` (`integer` NOT NULL CHECK `> 0`), `activity_type` (`text` NOT NULL — extensible identifier validated by the activity registry, e.g. `mcq`, `fill_blank`, `word_builder`, `sentence_completion`, `written_response`, `email_draft`), `grading_mode` (`text` NOT NULL CHECK `IN ('auto','manual')`), `prompt` (`text` NOT NULL), `config_json` (`jsonb` NOT NULL DEFAULT `'{}'`), `answer_key_json` (`jsonb` NULLABLE — **never exposed directly to students**), `max_marks` (`numeric(6,2)` NOT NULL CHECK `>= 0`), `created_at`, `updated_at`.
  - **Unique:** `UNIQUE (practical_version_id, sort_order)`.
  - **Immutability trigger:** Cannot INSERT/UPDATE/DELETE activities belonging to a `published` or `archived` `practical_version`.
  - **Publish-time validation (RPC):** Before transitioning `draft` → `published`, verify ≥1 activity exists, every `activity_type` is supported, objective (`grading_mode = 'auto'`) activities contain a valid `answer_key_json`, and `SUM(activity.max_marks) = practical_version.max_marks`.

### 3.8 `public.practical_assignments`
- `id` (`uuid` PK), `practical_id` (`uuid` NOT NULL FK → `practicals(id)`), `practical_version_id` (`uuid` NOT NULL FK → `practical_versions(id)`), `batch_id` (`uuid` NOT NULL FK → `batches(id)`), `subject_id` (`uuid` NOT NULL FK → `subjects(id)`), `due_at` (`timestamptz` NULLABLE — R9), `is_open` (`boolean` NOT NULL DEFAULT `true`), `assigned_by` (`uuid` FK → `profiles(id)`), `created_at`, `updated_at`.
- **Unique:** `UNIQUE (practical_id, batch_id)`.
- **Integrity trigger:** Verify `practical_version_id` belongs to `practical_id`, is `status = 'published'`, and `practicals.subject_id = practical_assignments.subject_id`.

### 3.9 `public.student_attempts` & `public.attempt_responses`
- **`student_attempts`:** `id` (`uuid` PK), `practical_assignment_id` (`uuid` NOT NULL FK → `practical_assignments(id)`), `practical_version_id` (`uuid` NOT NULL FK → `practical_versions(id)`), `student_id` (`uuid` NOT NULL FK → `profiles(id)`), `batch_id_snapshot` (`uuid` NOT NULL FK → `batches(id)`), `attempt_number` (`integer` NOT NULL CHECK `> 0`), `status` (`text` NOT NULL CHECK `IN ('in_progress','submitted','evaluated')`), `is_late` (`boolean` NOT NULL DEFAULT `false`), `auto_score` (`numeric(6,2)` NULLABLE), `started_at` (`timestamptz` NOT NULL DEFAULT `now()`), `submitted_at` (`timestamptz` NULLABLE), `resubmission_permission_id` (`uuid` NULLABLE FK → `resubmission_permissions(id)`), `updated_at`.
  - **Version pinning:** `practical_version_id` is copied from `practical_assignments` at attempt creation and is immutable, guaranteeing historical attempts always render and grade against their exact original snapshot.
  - **Unique:** `UNIQUE (practical_assignment_id, student_id, attempt_number)`.
  - **Partial Unique (S4):** `UNIQUE (practical_assignment_id, student_id) WHERE status = 'in_progress'`.
- **`attempt_responses`:** `id` (`uuid` PK), `attempt_id` (`uuid` NOT NULL FK → `student_attempts(id)`), `activity_id` (`uuid` NOT NULL FK → `practical_activities(id)`), `response_json` (`jsonb` NOT NULL DEFAULT `'{}'`), `is_correct` (`boolean` NULLABLE — server-computed for objective), `auto_marks` (`numeric(6,2)` NULLABLE), `updated_at`.
  - **Unique:** `UNIQUE (attempt_id, activity_id)`.

### 3.10 `public.evaluations` & `public.activity_rubric_scores`
- **`evaluations`:** `id` (`uuid` PK), `attempt_id` (`uuid` NOT NULL UNIQUE FK → `student_attempts(id)`), `evaluated_by` (`uuid` NOT NULL FK → `profiles(id)`), `total_marks` (`numeric(6,2)` NOT NULL CHECK `>= 0`), `max_marks` (`numeric(6,2)` NOT NULL CHECK `> 0`), `feedback` (`text`), `is_published` (`boolean` NOT NULL DEFAULT `false`), `published_at` (`timestamptz` NULLABLE), `created_at`, `updated_at`.
  - **Check:** `total_marks <= max_marks`.
- **`activity_rubric_scores`** *(optional per R11)*: `id` (`uuid` PK), `evaluation_id` (`uuid` NOT NULL FK → `evaluations(id)`), `activity_id` (`uuid` NOT NULL FK → `practical_activities(id)`), `marks_awarded` (`numeric(6,2)` NOT NULL CHECK `>= 0`), `remarks` (`text`), `UNIQUE (evaluation_id, activity_id)`.

### 3.11 `public.resubmission_permissions`
- `id` (`uuid` PK), `practical_assignment_id` (`uuid` NOT NULL FK → `practical_assignments(id)`), `student_id` (`uuid` NOT NULL FK → `profiles(id)`), `granted_by` (`uuid` NOT NULL FK → `profiles(id)`), `reason` (`text`), `granted_at` (`timestamptz` NOT NULL DEFAULT `now()`), `consumed_at` (`timestamptz` NULLABLE), `consumed_by_attempt_id` (`uuid` NULLABLE UNIQUE FK → `student_attempts(id)`), `is_revoked` (`boolean` NOT NULL DEFAULT `false`).
- **Partial Unique:** At most one unused, unrevoked permission per `(practical_assignment_id, student_id)` (`WHERE consumed_at IS NULL AND is_revoked = false`).

### 3.12 `public.password_reset_requests`, `public.notifications`, `public.audit_logs`
- **`password_reset_requests`:** `id` (`uuid` PK), `user_id` (`uuid` NULLABLE FK → `profiles(id)`), `identifier_submitted` (`text` NOT NULL), `status` (`text` NOT NULL CHECK `IN ('pending','resolved','rejected')`), `resolved_by` (`uuid` NULLABLE FK → `profiles(id)`), `resolution_note` (`text`), `created_at`, `resolved_at`.
- **`notifications`:** `id` (`uuid` PK), `recipient_id` (`uuid` NOT NULL FK → `profiles(id)`), `type` (`text` NOT NULL), `title` (`text` NOT NULL), `message` (`text` NOT NULL), `link_path` (`text` NULLABLE), `is_read` (`boolean` NOT NULL DEFAULT `false`), `created_at`.
- **`audit_logs`** *(append-only, tamper-resistant)*: `id` (`uuid` PK), `actor_id` (`uuid` NULLABLE FK → `profiles(id)`), `action` (`text` NOT NULL), `target_type` (`text` NOT NULL), `target_id` (`uuid` NULLABLE), `metadata_json` (`jsonb` NOT NULL DEFAULT `'{}'` — **never passwords or tokens**), `created_at`.

---

## 4. Index Plan
- `profiles`: partial unique on `upper(trim(enrollment_number)) WHERE role = 'student'`; partial unique on `lower(trim(email)) WHERE email IS NOT NULL`; index on `(role, is_active)`.
- `student_batch_memberships`: partial unique `(student_id) WHERE is_active = true`; index `(batch_id, is_active)`.
- `teacher_subject_assignments`: partial unique `(batch_id, subject_id) WHERE is_active = true`; index `(teacher_id, is_active)`.
- `practical_assignments`: index `(batch_id, subject_id, is_open)`.
- `student_attempts`: partial unique `(practical_assignment_id, student_id) WHERE status = 'in_progress'`; index `(student_id, status)`; index `(practical_assignment_id, status)`.
- `attempt_responses`: index `(attempt_id)`.
- `evaluations`: index `(evaluated_by, is_published)`.
- `notifications`: index `(recipient_id, is_read, created_at DESC)`.
- `audit_logs`: index `(created_at DESC)`, `(actor_id)`, `(target_type, target_id)`.

---

## 5. Key Domain Models
- **Student Batch Transfer (A4):** Executed inside a single DB transaction (RPC/Edge Function): sets old active membership `is_active = false, left_at = now()`, inserts new membership `is_active = true, joined_at = now()`. Existing `student_attempts.batch_id_snapshot` keeps the batch the student belonged to when attempting.
- **Teacher Assignment (R4):** Each active `(batch_id, subject_id)` maps to one teacher. Reassigning ends the previous row (`is_active = false, ended_at = now()`) and inserts the new active row inside one transaction.
- **Attempt & Resubmission History (R9–R10):** Attempts are numbered atomically server-side (`max + 1` under row lock). Submitting sets `status = 'submitted'`, `submitted_at = now()`, computes `is_late = (due_at IS NOT NULL AND now() > due_at)`, and auto-grades objective activities using `answer_key_json` server-side. Starting Attempt #2+ requires an unconsumed `resubmission_permissions` row, consumed atomically in the same transaction.

---

## 6. Authentication & Provisioning Lifecycle
- **Public signup disabled** in Supabase Auth settings (R2).
- **Student login (R1):** Edge Function resolves `enrollment_number` → internal synthetic Auth email (S1) → client performs `signInWithPassword`. `profiles.email` stays `NULL` unless a real optional email is provided.
- **Teacher/Admin login (R1):** Standard `signInWithPassword` with required email.
- **Account provisioning (R6):** Admin-only Edge Function verifies caller's JWT + `role = 'admin'` + `is_active = true` + `must_change_password = false` → creates Auth user with temporary password (`email_confirm: true`) → inserts `profiles` row (`must_change_password = true`) + initial batch membership (for students) → writes `audit_logs` entry. If any step fails, deletes the newly created Auth user immediately (zero orphan accounts).
- **Mandatory first-login password change (R6, S2):** Server-side Edge Function verifies Bearer JWT, active account, and password policy → calls `auth.admin.updateUserById` → clears `must_change_password = false` and sets `password_changed_at = now()` **only after Auth update succeeds** → writes `audit_logs`.

---

## 7. RLS Policy Matrix (By Role & Table)

*(Users with `is_active = false` or `must_change_password = true` are blocked on all academic tables per S2 — they may only read their own `profiles` row.)*

| Table | Admin (active, pwd current) | Teacher (active, pwd current) | Student (active, pwd current) |
| :--- | :--- | :--- | :--- |
| `profiles` | SELECT all; UPDATE via safe trigger/RPC | SELECT own + students in assigned batches; limited self UPDATE | SELECT own; no self-edit of protected fields |
| `academic_years`, `batches`, `subjects` | Full CRUD (soft deactivate) | SELECT assigned only | SELECT own active batch & its subjects |
| `student_batch_memberships` | Full manage (transactional transfer) | SELECT memberships for assigned batches | SELECT own history |
| `teacher_subject_assignments` | Full manage (transactional reassign) | SELECT own assignments | SELECT active teachers for own batch |
| `practicals` & `practical_versions` | Full CRUD (immutable once published) | SELECT published/archived assigned to own `(batch, subject)` | SELECT published/archived linked to own batch or historical attempts |
| `practical_activities` | Full CRUD (incl. `answer_key_json`) | SELECT via view/column exclusion *(answer key hidden or read-only as needed)* | SELECT via safe view **excluding `answer_key_json`** |
| `practical_assignments` | Full CRUD | SELECT own `(batch, subject)` | SELECT own active batch |
| `student_attempts` | SELECT all | SELECT for assigned `(batch, subject)` | SELECT own; INSERT/SUBMIT via validated RPC |
| `attempt_responses` | SELECT all | SELECT for assigned `(batch, subject)` | SELECT/UPSERT own while `status = 'in_progress'` |
| `evaluations` & `activity_rubric_scores` | SELECT all; optional override | SELECT/INSERT/UPDATE for assigned `(batch, subject)` | SELECT own **only where `is_published = true`** |
| `resubmission_permissions` | Full manage | SELECT/INSERT for assigned `(batch, subject)` | SELECT own |
| `password_reset_requests` | SELECT/UPDATE all | No (or own if submitted) | INSERT via safe RPC; no public SELECT |
| `notifications` | SELECT/INSERT all | SELECT/UPDATE(`is_read`) own | SELECT/UPDATE(`is_read`) own |
| `audit_logs` | SELECT all (**no client writes**) | No | No |

---

## 8. Edge Functions & Privileged Operations

| Edge Function | Caller | Responsibility |
| :--- | :--- | :--- |
| `auth-resolve-identifier` | Unauthenticated (`verify_jwt = false`) | Resolves student enrollment number → synthetic internal Auth email (rate-limited, safe generic errors on mismatch) |
| `complete-password-change` | Authenticated (any role) | Validates password policy, updates Supabase Auth password via `service_role`, clears `must_change_password` **only after Auth succeeds**, logs audit event |
| `admin-create-user` | Active Admin (`pwd current`) | Creates Admin/Teacher/Student Auth user + profile (+ initial batch for student) atomically with Auth cleanup on failure |
| `admin-reset-password` | Active Admin (`pwd current`) | Sets new temporary password in Auth, sets `must_change_password = true`, resolves reset request if linked, logs audit event (never retrieves old password) |
| `admin-transfer-batch` *(or transactional SQL RPC)* | Active Admin (`pwd current`) | Atomically closes old active membership and inserts new active membership |

---

## 9. Threat Analysis, Data Integrity & Transaction Rules
- **Answer-key leakage:** Students must NEVER receive `practical_activities.answer_key_json`; expose activities to students through a column-restricted view or RPC. Objective auto-grading runs strictly server-side on submit.
- **Privilege escalation / flag tampering:** `BEFORE UPDATE` triggers block non-Admin changes to `role`, `is_active`, `enrollment_number`, `must_change_password`, `password_changed_at`, and evaluation identity/marks fields.
- **Cross-batch / cross-student access:** Every Teacher RLS policy joins through `teacher_subject_assignments` (`is_active = true`) matching `(batch_id, subject_id)`. Every Student policy checks `student_id = auth.uid()`.
- **Mandatory password-change bypass:** Blocked at both React Router guard AND PostgreSQL RLS helper (`private.is_active_and_password_current()`) AND Edge Function checks.
- **Partial provisioning:** `admin-create-user` deletes the newly created Auth user immediately if profile or batch insertion fails.
- **Audit immutability:** `audit_logs` rejects all client `INSERT`/`UPDATE`/`DELETE` via RLS; writes come strictly from `service_role` or `SECURITY DEFINER` triggers.

---

## 10. Clean Staging Migration Ordering Plan (Future — Not Written Yet)
1. `001_extensions_and_private_schema.sql` — extensions, `private` schema, `set_updated_at()` trigger helper
2. `002_identity_and_profiles.sql` — `profiles`, role/email/enrollment constraints, protection triggers
3. `003_academic_structure.sql` — `academic_years`, `batches`, `subjects`, `student_batch_memberships`, `teacher_subject_assignments`
4. `004_practicals_and_assignments.sql` — `practicals`, `practical_versions`, `practical_activities`, `practical_assignments`, immutability triggers, safe student activity view (no answer key)
5. `005_attempts_evaluations_resubmissions.sql` — `student_attempts`, `attempt_responses`, `evaluations`, `activity_rubric_scores`, `resubmission_permissions`
6. `006_operations_tables.sql` — `password_reset_requests`, `notifications`, `audit_logs`
7. `007_private_auth_helpers.sql` — `is_admin()`, `is_teacher()`, `is_student()`, `is_active_and_password_current()`, `teacher_owns_assignment()`
8. `008_rls_policies.sql` — enable RLS on every table + all role-scoped policies
9. `009_transactional_rpcs.sql` — `submit_student_attempt()`, `start_student_attempt()`, `transfer_student_batch()`, `assign_teacher_subject()`, `submit_password_reset_request()`
10. `010_staging_seed.sql` — synthetic test accounts/batches/subjects for Phase 5 verification (never committed with real passwords)

---

## 11. Testing Plan for Constraints, RLS & Security
- **Constraint tests:** Duplicate enrollment/email, missing email on staff, two active batches for one student, two active teachers for same `(batch, subject)`, duplicate `in_progress` attempts, `total_marks > max_marks`.
- **RLS isolation tests:** Student A cannot read Student B's attempts/responses/evaluations/notifications; Teacher A cannot access Teacher B's `(batch, subject)`; unpublished evaluations invisible to students; `answer_key_json` unreachable by students.
- **Auth & password tests:** `must_change_password = true` blocks academic table reads/writes; cannot clear flag without real Auth update; deactivated user blocked even with existing JWT; failed provisioning leaves zero orphan Auth users.
- **Workflow tests:** Batch transfer preserves old membership & `batch_id_snapshot`; late submit sets `is_late = true`; resubmission permission consumed exactly once; draft save vs. published evaluation visibility.
