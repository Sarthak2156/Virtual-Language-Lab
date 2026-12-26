-- ============================================================================
-- Migration 036 (Drive-Primary Phase 2D):
--   Extends admin_get_media_backup_summary() with Drive-primary, legacy
--   Storage, missing Drive file, and safe cleanup candidate counts while
--   preserving all existing return keys and admin-only authorization.
-- ============================================================================

begin;

create or replace function public.admin_get_media_backup_summary()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer := 0;
  v_backed_up integer := 0;
  v_pending integer := 0;
  v_failed integer := 0;
  v_drive_primary integer := 0;
  v_drive_backed integer := 0;
  v_legacy_storage integer := 0;
  v_evicted integer := 0;
  v_missing_drive integer := 0;
  v_cleanup_candidates integer := 0;
  v_recent_failures jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can view media backup health.';
  end if;

  select
    count(*),
    count(*) filter (where backup_status = 'backed_up'),
    count(*) filter (where backup_status = 'pending'),
    count(*) filter (where backup_status = 'failed'),
    count(*) filter (where storage_state = 'drive_primary'),
    count(*) filter (where backup_status = 'backed_up' and coalesce(drive_file_id, '') <> ''),
    count(*) filter (where storage_path is not null and storage_state in ('cached', 'hydrating')),
    count(*) filter (where storage_state = 'evicted'),
    count(*) filter (where coalesce(drive_file_id, '') = '' or backup_status <> 'backed_up'),
    count(*) filter (
      where storage_path is not null
        and storage_state in ('cached', 'hydrating')
        and backup_status = 'backed_up'
        and coalesce(drive_file_id, '') <> ''
    )
  into
    v_total,
    v_backed_up,
    v_pending,
    v_failed,
    v_drive_primary,
    v_drive_backed,
    v_legacy_storage,
    v_evicted,
    v_missing_drive,
    v_cleanup_candidates
  from public.media_assets
  where upload_status = 'verified';

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_recent_failures
  from (
    select
      id,
      scope,
      media_kind,
      backup_attempts,
      last_backup_error,
      last_backup_at,
      created_at
    from public.media_assets
    where upload_status = 'verified'
      and backup_status = 'failed'
    order by updated_at desc
    limit 10
  ) as t;

  return jsonb_build_object(
    'totalVerified', v_total,
    'backedUp', v_backed_up,
    'pending', v_pending,
    'failed', v_failed,
    'drivePrimaryCount', v_drive_primary,
    'driveBackedCount', v_drive_backed,
    'legacyStorageCount', v_legacy_storage,
    'evictedCount', v_evicted,
    'missingDriveCount', v_missing_drive,
    'cleanupCandidateCount', v_cleanup_candidates,
    'recentFailures', v_recent_failures
  );
end;
$$;

revoke all on function public.admin_get_media_backup_summary() from public, anon;
grant execute on function public.admin_get_media_backup_summary() to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
