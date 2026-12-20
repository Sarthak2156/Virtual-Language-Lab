# Decisions & Open Questions — Virtual Language Lab (V2)

> **Status:** Phase 1 Approved — Phase 2 Database & RLS Plan Ready for Review

---

## 1. Confirmed & Approved Decisions

| ID / Date | Decision | Status | Rationale |
| :--- | :--- | :---: | :--- |
| 2026-12-20 | Clean V2 rebuild on `rebuild/v2-clean` inside the existing repo | **APPROVED** | Eliminates legacy V1 technical debt (10 patched migrations, monolithic views). |
| 2026-12-20 | Archive V1 to `legacy/v1-backup` and tag `v1-legacy-snapshot` | **APPROVED** | Preserves full history and untracked files safely without touching `main` or production. |
| 2026-12-20 | Preserve brand assets & practical JSON content (`college-logo.png`, `favicon.svg`, `tokens.css`, `practical-3.json`, `practical-8.json`) | **APPROVED** | Reuses approved identity and domain content while discarding legacy auth/state/DB code. |
| 2026-12-20 | Stack: React + Vite + JavaScript + React Router + Supabase (Auth, PostgreSQL, RLS, Edge Functions) + Netlify | **APPROVED** | Modern, maintainable, low-overhead stack compatible with existing hosting/backend. |
| **R1** | **Student login identifier & email:** Student login uses enrollment number; student email is **optional**. Teacher/Admin login uses email (required). | **APPROVED** | Supports students without college email while keeping staff login email-based. |
| **R2** | **Admin-only account creation:** Disable public self-registration completely. | **APPROVED** | Eliminates public signup-trigger attack surface and enforces institutional control. |
| **R3** | **CSV bulk import:** Deferred until manual account creation works reliably. | **APPROVED** | Keeps initial V2 launch focused, verifiable, and lower-risk. |
| **R4** | **Teacher–batch–subject allocation:** A teacher may teach multiple batches and multiple subjects. Each `(batch, subject)` allocation has **exactly one** assigned teacher (`UNIQUE (batch_id, subject_id)`). No duplicate allocation. Different subjects/batches may have different teachers. | **APPROVED** | Clear single-owner accountability per batch + subject without restricting teachers to one batch. |
| **R5** | **Staging-first database validation:** Build and validate V2 against a clean separate staging/test database. Do not migrate, reset, or modify the live database. Production cutover decided later. | **APPROVED** | Zero risk to existing live academic records during rebuild and testing. |
| **R6** | **Password policy & lifecycle:** Min 8 chars with strong validation. Admin sets/resets temporary passwords. Mandatory first-login password change for **newly provisioned Admin, Teacher, and Student** accounts. Passwords stored only in Supabase Auth; never plaintext or retrievable. | **APPROVED** | Consistent security across all three roles; server-verified enforcement prevents bypass. |
| **R7** | **Notifications:** In-app notifications only for V2 launch. | **APPROVED** | Simple, reliable delivery that works for students with or without email. |
| **R8** | **Practical types:** Support objective auto-graded practicals and written teacher-graded practicals. | **APPROVED** | Covers both preserved V1 practical styles (`practical-3.json` and `practical-8.json`). |
| **R9** | **Save/submit & deadlines:** Students save drafts and manually submit. Optional due dates. Late submissions are allowed but flagged (`is_late = true`). | **APPROVED** | Balances student flexibility with clear deadline tracking for teachers. |
| **R10** | **Resubmissions:** One controlled resubmission may be granted by the assigned Teacher or Admin. All previous attempts must be retained as history. | **APPROVED** | Fair recovery workflow without losing auditability or prior evaluations. |
| **R11** | **Grading & feedback:** Marks and feedback with draft saving and result publishing (`is_published`). Activity-level rubric is optional. | **APPROVED** | Prevents premature visibility of half-finished evaluations. |
| **A1** | **Admin recovery:** Uses a secure authorized-owner / Supabase recovery process (never client bypass or hardcoded credentials). | **APPROVED** | Protects highest-privilege role. |
| **A2** | **Student profile completion:** Admin creates essential student details; separate mandatory profile-completion screen is not required initially. | **APPROVED** | Reduces onboarding friction after first-login password change. |
| **A3** | **Practical ownership:** Admin creates and publishes practicals. Teachers evaluate assigned practicals and manage student submissions. | **APPROVED** | Clean separation between curriculum publishing and classroom evaluation. |
| **A4** | **Student batch membership:** Each student belongs to **exactly one active batch** at a time. Batch transfers preserve historical membership. | **APPROVED** | Accurate current roster and historical academic traceability. |
| **A5** | **Retention & deactivation:** Deactivated users and batches retain academic history indefinitely; use soft deactivation (`is_active = false`), never destructive deletion. | **APPROVED** | Preserves institutional academic records and audit trails. |
| **A6** | **Data-driven Practical Engine & versioning:** Generic, reusable Practical Engine with zero hardcoded practicals (no Practical 3/8-specific routes, components, or grading logic). Published practical content is immutable via `practical_versions`; edits create new versions so historical attempts/results are never corrupted. Activity types are isolated, extensible plugins. | **APPROVED** | Adding new practicals requires zero code/schema changes; adding new activity types does not require rewriting existing ones. |

---

## 2. Phase 2 Technical Decisions (Reconciled for V2 Implementation)

| # | Topic | Final Decision | Status |
| :--- | :--- | :--- | :---: |
| **S1** | **Synthetic Auth email for student login** | Lowercased `{enrollment_number}@students.vll.internal` inside Supabase Auth only; `student-login` Edge Function authenticates server-side and returns session tokens — **never exposes synthetic email to the frontend**. | **FINALIZED** |
| **S2** | **Handling `must_change_password` on RLS** | All academic RLS policies require `private.is_active_and_password_current()`; users with `must_change_password = true` can read only their own `profiles` row and call `complete-password-change`. | **FINALIZED** |
| **S3** | **Teacher reassignment & history visibility** | Current active teacher for `(batch_id, subject_id)` views history for that allocation; `evaluations.evaluated_by` permanently preserves the original evaluator ID. | **FINALIZED** |
| **S4** | **Single active draft attempt** | Partial unique index `UNIQUE (practical_assignment_id, student_id) WHERE status = 'in_progress'`. | **FINALIZED** |
| **S5** | **Audit log retention & access** | Append-only `audit_logs`, Admin-only read, zero client writes (`service_role` / triggers only). | **FINALIZED** |
| **S6** | **Password complexity rule** | Min 8 chars, uppercase, lowercase, digit, special character, and ≠ login identifier (enforced client + server). | **FINALIZED** |
| **S7** | **Staging database environment** | Separate clean staging Supabase project (Docker unavailable locally; see `docs/staging-setup.md`). | **FINALIZED** |
