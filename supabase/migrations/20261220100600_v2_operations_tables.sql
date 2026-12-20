-- ============================================================================
-- Migration 006: Operations tables (reset requests, notifications, audit logs)
-- ============================================================================

begin;

create table public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  identifier_submitted text not null check (length(trim(identifier_submitted)) > 0),
  status text not null default 'pending' check (status in ('pending', 'resolved', 'rejected')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolution_note text not null default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index prr_status_created_idx on public.password_reset_requests (status, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (length(trim(type)) > 0),
  title text not null check (length(trim(title)) > 0),
  message text not null check (length(trim(message)) > 0),
  link_path text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index notifications_recipient_idx on public.notifications (recipient_id, is_read, created_at desc);

-- Append-only audit log (server/trigger written only; never stores passwords/tokens)
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (length(trim(action)) > 0),
  target_type text not null check (length(trim(target_type)) > 0),
  target_id uuid,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id);
create index audit_logs_target_idx on public.audit_logs (target_type, target_id);

-- Prevent ANY update or delete on audit_logs (immutable append-only)
create or replace function private.prevent_audit_log_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only and cannot be modified or deleted.';
end;
$$;

create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_log_mutation();

-- Helper for server-side / trigger-side audit entries
create or replace function private.write_audit_log(
  p_actor_id uuid,
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata_json)
  values (p_actor_id, p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

revoke all on function private.write_audit_log(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.write_audit_log(uuid, text, text, uuid, jsonb) to service_role;

commit;
