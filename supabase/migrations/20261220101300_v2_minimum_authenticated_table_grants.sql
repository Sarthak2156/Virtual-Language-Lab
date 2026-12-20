-- ============================================================================
-- Migration 013: Minimum required PostgreSQL table grants for authenticated
--   Fixes staging "permission denied for table batches / academic_years /
--   notifications" (and prevents the same error on related FK/embedded tables)
--   while keeping RLS enabled and enforcing least-privilege per table.
-- ============================================================================

begin;

-- Schema & sequence usage
grant usage on schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated;

-- Ensure service_role retains full access on public schema objects
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;

-- Keep anon completely locked out of direct table access
revoke all on all tables in schema public from anon;

-- Reset authenticated table privileges first, then grant minimum required per table
revoke all on all tables in schema public from authenticated;

-- Identity & academic structure (RLS restricts writes to Admin; soft deactivation only)
grant select, update on table public.profiles to authenticated;
grant select, insert, update on table public.academic_years to authenticated;
grant select, insert, update on table public.batches to authenticated;
grant select, insert, update on table public.subjects to authenticated;
grant select, insert, update on table public.student_batch_memberships to authenticated;
grant select, insert, update on table public.teacher_subject_assignments to authenticated;

-- Practicals & authoring (Admin-only writes via RLS; answer_key_json hidden from students)
grant select, insert, update on table public.practicals to authenticated;
grant select, insert, update, delete on table public.practical_versions to authenticated;
grant select, insert, update, delete on table public.practical_activities to authenticated;
grant select, insert, update, delete on table public.practical_assignments to authenticated;
grant select on public.student_practical_activities to authenticated;

-- Attempts, evaluations & resubmissions (RPC-driven writes except student draft responses)
grant select on table public.student_attempts to authenticated;
grant select, insert, update on table public.attempt_responses to authenticated;
grant select on table public.evaluations to authenticated;
grant select on table public.activity_rubric_scores to authenticated;
grant select on table public.resubmission_permissions to authenticated;

-- Operations
grant select, insert, update, delete on table public.password_reset_requests to authenticated;
grant select, insert, update, delete on table public.notifications to authenticated;
grant select on table public.audit_logs to authenticated;

-- Defense-in-depth: non-admin recipients may only toggle is_read on their own notifications
create or replace function private.protect_notification_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id
       or new.recipient_id is distinct from old.recipient_id
       or new.type is distinct from old.type
       or new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.link_path is distinct from old.link_path
       or new.created_at is distinct from old.created_at then
      raise exception 'Only notification read status may be updated.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists notifications_protect_columns on public.notifications;
create trigger notifications_protect_columns
  before update on public.notifications
  for each row execute function private.protect_notification_columns();

commit;

notify pgrst, 'reload schema';
