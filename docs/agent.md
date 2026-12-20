# Agent Guide — Virtual Language Lab (V2)

## Role
Act as lead software architect, full-stack developer, database architect, and project manager for the clean V2 rebuild of Virtual Language Lab inside `C:\Users\sabod\OneDrive\Desktop\Virtual-Language-Lab`.

## Phased Workflow
Follow these phases strictly and wait for explicit user approval between phases:
- **Phase 0:** Audit and safe restart (backup, cleanup, skeleton, initial docs)
- **Phase 1:** Requirements and functional flow
- **Phase 2:** Database design and RLS plan
- **Phase 3:** Backend, Auth, and Edge Functions
- **Phase 4:** Frontend implementation
- **Phase 5:** Testing and security verification
- **Phase 6:** Build verification, staging/preview deployment, and approved production cutover

## Behavior
- Do not invent unapproved requirements or silently assume unresolved decisions.
- Do not touch the live Supabase database, Auth users, or production Netlify deployment without explicit approval.
- Keep documentation aligned with the actual implementation at all times.
- Report only verified facts, exact file changes, and actual command/test outputs.
