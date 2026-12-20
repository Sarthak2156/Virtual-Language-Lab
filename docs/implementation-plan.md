# Implementation Plan — Virtual Language Lab V2

> **Status:** Active Execution on branch `rebuild/v2-clean`  
> **Live V1 Safety:** Production Supabase (`lsxhooeuqvumyjahclpu`) and Netlify site remain completely untouched.

## Reconciled Decisions (S1–S7 + Master Prompt)
- **S1 — Student Auth Email:** Internal synthetic email `{enrollment_number}@students.vll.internal` stored strictly inside Supabase `auth.users`. Student login runs through the server-side `student-login` Edge Function which performs real `signInWithPassword` server-side and returns only the Supabase session tokens — **never exposing the synthetic email to the browser**.
- **S2 — Mandatory Password Change Enforcement:** `private.is_active_and_password_current()` gates **every academic RLS policy**. While `must_change_password = true`, Admin/Teacher/Student can only read their own `profiles` row and invoke `complete-password-change`.
- **S3 — Teacher Reassignment Visibility:** Active teacher assigned to `(batch_id, subject_id)` owns grading and sees history for that allocation; `evaluations.evaluated_by` permanently preserves the original evaluator ID.
- **S4 — Single Active Draft:** Partial unique index `UNIQUE (practical_assignment_id, student_id) WHERE status = 'in_progress'`.
- **S5 — Tamper-Resistant Audit Logs:** `audit_logs` is append-only (Admin-only SELECT, zero client writes; written exclusively by triggers/`service_role`).
- **S6 — Strong Password Policy:** Minimum 8 characters, uppercase, lowercase, digit, special character, and not equal to enrollment number or email (enforced client + server).
- **S7 — Staging Database:** Clean separate staging/test Supabase project (Docker is not installed on this workstation; see `docs/staging-setup.md`).

## Build Stages
1. **Stage A (Done):** Reconcile architecture, install `react-router-dom`, update `docs/implementation-plan.md` & `docs/decision.md`.
2. **Stage B (Next):** Write clean ordered V2 SQL migrations (`001`–`009`) + `docs/staging-setup.md` seed guidance.
3. **Stage C:** Implement Edge Functions (`student-login`, `complete-password-change`, `admin-create-user`, `admin-reset-password`) + shared Edge Function helpers (`_shared/`).
4. **Stage D:** Implement React 19 + React Router V2 frontend:
   - `src/lib/` (Supabase client, password/validation helpers, API service layer)
   - `src/styles/` (`tokens.css` preserved + clean `global.css`)
   - `src/components/` (layout shell, reusable UI primitives, dialogs, badges, tables, feedback)
   - `src/features/auth/` (Login, Mandatory First-Login Password Change, Forgot Password Request)
   - `src/features/practical-engine/` (Isolated pluggable activity registry supporting 6 activity types, generic student runner, generic teacher review renderer, generic admin activity editor)
   - `src/features/admin/` (Dashboard, Users, Resets, Academic Years, Batches, Subjects, Allocations, Practical Builder & Versioning, Assignments, Monitoring, Notifications, Audit Logs)
   - `src/features/teacher/` (Dashboard, My Batches & Subjects, Practical Assignments, Submission Lists, Generic Evaluation & Rubric Review, Resubmission)
   - `src/features/student/` (Dashboard, Profile, My Batch & Subjects, Assigned Practicals, Generic Attempt Runner, Published Results & History)
   - `src/features/notifications/` (In-app notifications panel/page)
5. **Stage E:** Comprehensive automated test suite (unit, engine, activity registry, Edge Function security, SQL static security checks, frontend workflow tests), `npm test`, `npm run build`, and handoff/security/cutover docs.
