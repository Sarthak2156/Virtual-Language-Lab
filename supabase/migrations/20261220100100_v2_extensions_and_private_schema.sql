-- ============================================================================
-- Migration 001: Extensions, private schema, and timestamp trigger helper
-- Target: Clean V2 staging/test database (DO NOT run on live V1 production)
-- ============================================================================

begin;

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Internal server-only rate limit tracking (never exposed to clients)
create table if not exists private.auth_rate_limits (
  bucket_key text primary key,
  attempt_count integer not null default 1,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz
);

revoke all on table private.auth_rate_limits from public, anon, authenticated;
grant all on table private.auth_rate_limits to service_role;

commit;
