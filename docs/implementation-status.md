# Implementation Status — Virtual Language Lab V2

> **Branch:** `rebuild/v2-clean` (V1 safely archived on `legacy/v1-backup` and `v1-legacy-snapshot`)  
> **Live V1 Production:** Untouched (Supabase `lsxhooeuqvumyjahclpu` and Netlify live site unmodified)

## Completed & Audited
- **Architecture & Decisions:** Reconciled R1–R11, A1–A6, and S1–S7 in `docs/decision.md` and `docs/implementation-plan.md`.
- **Database Foundation (10 clean ordered SQL migrations in `supabase/migrations/`):**
  - `20261220100100` through `20261220100900` (core schema, constraints, immutability, RLS, transactional RPCs).
  - `20261220101000_v2_audit_hardening.sql` (audit fixes: `service_role`-only rate-limit RPCs, rubric activity/marks validation & published-evaluation lock, soft-deactivation RLS policies without `DELETE`).
- **Edge Functions (`supabase/functions/`):** `_shared/http.ts`, `student-login` (updated to use `check_and_bump_rate_limit` / `clear_rate_limit` RPCs), `complete-password-change`, `admin-create-user`, `admin-reset-password`.
- **Frontend (`src/`):** React Router + modular role dashboards + isolated data-driven Practical Engine (zero hardcoded practicals, zero TODOs/leaks). Updated `api.js` rubric query filtering and added error/confirmation handling in `AdminAcademicsPage`, `AdminPracticalsPage`, and `NotificationsPage`.
- **Automated Tests (`tests/`):** 5 test files / 21 tests passing (unit, engine, Edge Function security, SQL static security, React integration).

## Not Executed Locally (Requires Staging Supabase)
- Runtime PostgreSQL execution of migrations `001`–`010`.
- Live Supabase RLS integration tests with real JWTs across Admin/Teacher/Student roles.
- Live Edge Function deployment and end-to-end browser testing against a staging Supabase project.
- Docker is not installed on this workstation.

## Deferred Scope
- CSV bulk account import (R3).
- Email notifications (R7 — in-app only).
- Production V1 → V2 cutover (R5).
