-- ============================================================================
-- Migration 035 (V6+ / Drive-Primary Phase 2A):
--   Prepares public.media_assets for Google Drive primary media storage while
--   preserving all existing media_assets IDs, storage paths, Drive IDs,
--   RLS policies, column-level grants, and dependent RPCs.
--
--   Changes:
--     1. Allow NULL in media_assets.storage_path for Drive-primary assets that
--        never enter Supabase Storage (existing unique index allows multiple NULLs).
--     2. Extend media_assets.storage_state check constraint to allow
--        'drive_primary' alongside 'staging', 'cached', 'hydrating', 'evicted'.
--     3. Add indexes on storage_state and non-null drive_file_id.
--
--   Rollback notes:
--     - Ensure no rows have storage_path IS NULL or storage_state = 'drive_primary'
--       before restoring NOT NULL / previous CHECK constraint.
-- ============================================================================

begin;

alter table public.media_assets
  alter column storage_path drop not null;

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'media_assets'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%storage_state%'
  loop
    execute format('alter table public.media_assets drop constraint %I', v_con.conname);
  end loop;
end;
$$;

alter table public.media_assets
  add constraint media_assets_storage_state_check
  check (storage_state in ('staging', 'cached', 'hydrating', 'evicted', 'drive_primary'));

create index if not exists media_assets_storage_state_idx
  on public.media_assets (storage_state);

create index if not exists media_assets_drive_file_idx
  on public.media_assets (drive_file_id)
  where drive_file_id is not null;

commit;

notify pgrst, 'reload schema';
