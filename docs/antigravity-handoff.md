# Antigravity Handoff — Virtual Language Lab V2

## Current State
- **Branch:** `rebuild/v2-clean`
- **V1 Backup:** Branch `legacy/v1-backup` + tag `v1-legacy-snapshot` at commit `191df17` (`main` untouched at `0542999`).
- **Audit & Gap Closure:** Completed. Fixed `student-login` `private` schema exposure (`PGRST106` bug) via `service_role`-only rate-limit RPCs, hardened `save_evaluation()` rubric/published-state validation, removed `DELETE` from Admin REST policies on academic history tables (A5), scoped `activity_rubric_scores` fetch in `api.js`, and added error/confirmation handling across Admin & Notifications UI.
- **Verification:** `npm test` (5 files / 21 tests passed), production build verified via `vite build`.
- **Production Safety:** Live V1 Supabase (`lsxhooeuqvumyjahclpu`), Netlify production, and `.env.local` untouched.

## Known External Blockers
- Docker is not installed locally; live PostgreSQL/RLS integration testing requires a separate staging Supabase project.

## Ready for Staging Deployment?
**YES** — follow `docs/staging-setup.md` on a **separate staging Supabase project** (applying migrations `20261220100100` through `20261220101000`).
