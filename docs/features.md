# Features — Virtual Language Lab (V2)

> **Status:** Phase 1 Approved — Phase 2 Database & RLS Plan Complete (No Code / No SQL Yet)

## Completed (Phase 0 & Phase 1)
- Legacy V1 safely backed up to branch `legacy/v1-backup` and tag `v1-legacy-snapshot`.
- Clean working branch `rebuild/v2-clean` initialized with V2 folder skeleton and 11 documentation files.
- Preserved `.env.local`, `.gitignore`, college logo, favicon, `src/styles/tokens.css`, and practical JSON content (`practical-3.json`, `practical-8.json`).
- Phase 1 requirements and decisions (**R1–R11**, **A1–A5**) finalized and approved.

## Planned (V2 Approved Scope)
- **Authentication & Accounts:** Admin-only creation of Admin/Teacher/Student accounts with temporary password, enrollment-number login for students (optional email), email login for Teacher/Admin, server-verified mandatory first-login password change for all three roles, Admin temporary-password reset, in-app reset request queue, soft deactivation.
- **Academic Structure:** Academic years, batches, subjects, single-active-batch student membership with transfer history, and `(batch, subject)` single-teacher allocation (teachers may hold multiple batches & subjects).
- **Practicals & Assessment (Data-Driven Engine):** Generic Admin practical builder with validation & immutable versioning (`practical_versions`), zero hardcoded practicals, pluggable activity-type registry (objective auto-graded and written teacher-graded), draft save + manual submit + optional due dates (late flagged), teacher draft/publish evaluation with marks/feedback/optional rubric, one-time controlled resubmission retaining all attempt history.
- **Role Dashboards & Platform:** Dedicated Admin, Teacher, and Student dashboards (strictly RLS-scoped), in-app notifications, and tamper-resistant audit logs.

## Deferred
- CSV bulk account import (R3 — deferred until manual creation works reliably).
- Email notifications (R7 — in-app only at launch).
- Production database cutover strategy (R5 — validate on clean staging DB first).
