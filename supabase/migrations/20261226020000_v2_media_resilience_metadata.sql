-- ============================================================================
-- Migration 033: Phase 1 Media Resilience Metadata
--   Adds storage lifecycle state and backup retry backoff columns to
--   public.media_assets without altering ownership, scope, verification,
--   Drive references, RLS, or submit_student_attempt().
--
--   Rollback:
--     drop index if exists public.media_assets_backup_retry_idx;
--     alter table public.media_assets
--       drop column if exists backup_next_retry_at,
--       drop column if exists last_accessed_at,
--       drop column if exists storage_evicted_at,
--       drop column if exists storage_state;
-- ============================================================================

begin;

alter table public.media_assets
  add column if not exists storage_state text not null default 'cached'
    check (storage_state in ('staging', 'cached', 'hydrating', 'evicted')),
  add column if not exists storage_evicted_at timestamptz,
  add column if not exists last_accessed_at timestamptz,
  add column if not exists backup_next_retry_at timestamptz;

-- Mark unverified/in-flight uploads as staging without touching verified/rejected rows
update public.media_assets
set storage_state = 'staging'
where upload_status = 'initiated'
  and storage_state = 'cached';

create index if not exists media_assets_backup_retry_idx
  on public.media_assets (upload_status, backup_status, backup_next_retry_at)
  where upload_status = 'verified' and backup_status in ('pending', 'failed');

commit;

notify pgrst, 'reload schema';
