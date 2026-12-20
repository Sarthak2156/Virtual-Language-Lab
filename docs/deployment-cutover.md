# Deployment & Cutover Plan — Virtual Language Lab V2

> **Do NOT execute production cutover until staging verification passes and the project owner explicitly approves.**

## Phase 1 — Staging Preview Verification
1. Complete `docs/staging-setup.md` on a dedicated V2 staging Supabase project.
2. Deploy `rebuild/v2-clean` as a Netlify **Deploy Preview** (not production `main`) configured with staging `VITE_SUPABASE_*` variables.
3. Verify end-to-end with real staging accounts:
   - First Admin login → forced password change → create academic year, batch, subject, teacher, student.
   - Student login by enrollment number (verify synthetic email is never in browser Network responses) → forced password change.
   - Teacher login by email → forced password change → verify strictly scoped batches/subjects.
   - Admin creates, validates, publishes, and assigns a practical → Student saves draft, submits (on-time and late) → Teacher evaluates draft/publish → grants one-time resubmission → Student submits Attempt #2 → history preserved.
   - Confirm students cannot query `answer_key_json` or unpublished evaluations.
   - Confirm editing a published practical clones Draft v2 without altering v1 attempts.

## Phase 2 — Cutover Decision (Owner Approval Required)
Choose one strategy after taking a full backup of V1 (`pg_dump` / Supabase backup):
- **Option A:** Fresh V2 production database (clean start for a new semester/academic year).
- **Option B:** Scripted ETL migration from V1 backup into a fresh V2 database, verified row-by-row before switching DNS/Netlify env vars.

## Phase 3 — Rollback Safety
- Keep `legacy/v1-backup` branch and `v1-legacy-snapshot` tag intact.
- Keep the V1 Supabase project untouched until V2 production is verified stable.
