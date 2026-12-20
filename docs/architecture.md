# Architecture — Virtual Language Lab (V2)

> **Status:** Phase 2 Database & RLS Plan Complete — Pending Review Before Phase 3

## Technology Stack
- **Frontend:** React 19, Vite 6, JavaScript (JSX), React Router *(to be installed in Phase 4)*
- **Backend / Data:** Supabase Auth (public signup disabled), Supabase PostgreSQL, Row Level Security (RLS), Supabase Edge Functions
- **Testing:** Vitest, Testing Library, plus staging PostgreSQL/RLS security verification
- **Hosting:** Netlify (SPA fallback via `netlify.toml`, preview deployments before any production cutover)

## Target Directory Structure
```text
src/
├── app/                  # Router, providers, role & password-change route guards
├── components/           # Reusable UI primitives, layouts, forms, tables
├── content/practicals/   # Reusable practical JSON definitions (practical-3.json, practical-8.json)
├── features/
│   ├── auth/             # Login, forced first-login password change, reset request, session
│   ├── admin/            # Users, resets, academic years, batches, subjects, allocations, practical builder, audit logs
│   ├── teacher/          # Assigned batches/subjects, students, generic submission review, evaluation, resubmission
│   ├── student/          # Dashboard, batch/subjects, generic practical runner, submissions, results
│   ├── practical-engine/ # Generic Practical Engine + isolated activity-type renderer registry
│   └── notifications/    # In-app notifications
├── lib/                  # Supabase client and shared helpers
└── styles/               # tokens.css and global styles
supabase/
├── config.toml
├── functions/            # auth-resolve-identifier, complete-password-change, admin-create-user, admin-reset-password
└── migrations/           # Clean ordered staging migrations (001–010, written in Phase 3)
```

## Data-Driven Practical Engine Architecture
- **No hardcoded practicals:** Zero routes, components, or grading paths reference Practical 3, Practical 8, or any specific practical ID.
- **Immutable versioning:** Editing a published practical creates a new `practical_versions` draft; existing assignments and historical student attempts remain pinned to their published `practical_version_id`.
- **Isolated activity-type plugins:** Each `activity_type` is registered in `src/features/practical-engine/registry.js` with an isolated renderer component (student view), review renderer (teacher view), and Admin config form schema. Adding a new activity type adds one isolated plugin plus its corresponding server-side validator/grader entry — never rewriting existing types or dashboards.
- **Server-side grading & answer-key isolation:** Objective answers live solely in server-only `answer_key_json` (never sent to student clients). Grading runs strictly server-side on submit inside a transactional RPC/Edge Function.

## Key Architectural Boundaries
- **Public Auth:** Signup disabled; login uses enrollment number (via `auth-resolve-identifier`) for students and email for Teacher/Admin.
- **Privileged Server Operations:** All account creation, password resets, and server-verified password changes execute strictly inside Supabase Edge Functions using `service_role`.
- **Database Enforcement:** PostgreSQL RLS + `private` schema helpers enforce active status, `must_change_password = false` (S2), role isolation, single active student batch (A4), and single active teacher per `(batch, subject)` (R4).
- **Staging-First (R5):** V2 will be built and validated on a separate staging/test database; live Supabase remains untouched.
