-- ============================================================================
-- Migration 011: Ensure service_role has full privileges on public schema
--   Fixes cases where migrations executed under custom roles leave
--   service_role without table/sequence/function grants on public.profiles,
--   which caused Edge Function lookups to fail and report 403.
--   Does NOT weaken RLS or grant any privileges to anon/authenticated.
-- ============================================================================

begin;

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on routines to service_role;

commit;

notify pgrst, 'reload schema';
