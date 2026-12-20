-- ============================================================================
-- Migration: 20261220040000_revoke_client_password_setup_rpc.sql
-- Purpose:   Close the client-side RPC bypass on public.complete_student_password_setup()
--            by revoking EXECUTE from public, anon, and authenticated users.
--            Mandatory password changes are now verified and finalized strictly
--            server-side inside the student-onboarding Edge Function after
--            auth.admin.updateUserById() succeeds.
-- Safety:    Additive / non-destructive. Preserves all tables, users, and data.
-- ============================================================================

begin;

-- 1. Revoke direct client execution so students cannot call
--    supabase.rpc('complete_student_password_setup') to clear flags without
--    actually changing their password.
revoke execute on function public.complete_student_password_setup()
  from public, anon, authenticated;

grant execute on function public.complete_student_password_setup()
  to service_role;

commit;

notify pgrst, 'reload schema';
