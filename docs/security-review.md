# Security Review — Virtual Language Lab V2

## Implemented & Audited Controls
1. **No synthetic email exposure:** `student-login` resolves enrollment numbers to `{enrollment_number}@students.vll.internal` strictly server-side, authenticates via `signInWithPassword`, and returns only session tokens.
2. **Atomic rate limiting without exposing `private` schema:** `student-login` calls `public.check_and_bump_rate_limit()` and `public.clear_rate_limit()` (`SECURITY DEFINER`, `set search_path = ''`, granted strictly to `service_role`).
3. **No public self-registration:** Disabled in Auth design; all accounts created via `admin-create-user` by an active Admin with `must_change_password = false`.
4. **Server-verified mandatory password change:** `complete-password-change` updates Supabase Auth first and clears `must_change_password` only after Auth succeeds; `private.is_active_and_password_current()` gates all academic RLS policies.
5. **Atomic provisioning rollback:** `admin-create-user` deletes the newly created Auth user on profile/batch failure.
6. **Zero plaintext passwords & clean frontend scan:** No password columns in any table; zero `service_role`, `students.vll.internal`, `TODO`, or hardcoded practical references in `src/`.
7. **Answer-key isolation:** Direct `SELECT` on `public.practical_activities` is Admin-only; `public.student_practical_activities` view excludes `answer_key_json`; objective auto-grading runs inside `submit_student_attempt()`.
8. **Evaluation & rubric integrity:** `save_evaluation()` validates every rubric `activity_id` belongs to the attempt's `practical_version_id`, enforces `0..activity.max_marks`, and prevents reverting published evaluations back to draft.
9. **Soft deactivation & immutable audit logs:** Admin REST policies on historical academic tables omit `DELETE` (A5); triggers lock published/archived practical versions/activities and block `UPDATE`/`DELETE` on `audit_logs`.
10. **Fixed `search_path = ''`:** Verified across 100% of `SECURITY DEFINER` functions.

## Remaining Staging Verification Items
- Run real multi-role JWT tests against a clean staging Supabase project to verify RLS, views, triggers, and RPCs at runtime.
- Configure `ALLOWED_ORIGIN` secret on staging Edge Functions.
- Disable "Enable Sign Ups" in staging Supabase Dashboard (`Authentication → Providers → Email`).
