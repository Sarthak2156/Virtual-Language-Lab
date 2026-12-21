-- ============================================================================
-- Migration 029: Atomic Transactional Draft Activity Reordering RPC
--   Replaces client-side sequential REST updates with a single atomic,
--   admin-authorized, draft-only, version-scoped RPC.
-- ============================================================================

begin;

create or replace function public.reorder_draft_activities(
  p_version_id uuid,
  p_ordered_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ver public.practical_versions%rowtype;
  v_total_requested integer := coalesce(array_length(p_ordered_ids, 1), 0);
  v_distinct_count integer := 0;
  v_existing_count integer := 0;
  v_matched_count integer := 0;
  v_max_sort bigint := 0;
  v_offset integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can reorder practical questions.';
  end if;

  if p_version_id is null or v_total_requested = 0 then
    raise exception 'Version ID and ordered question IDs are required.';
  end if;

  select * into v_ver
  from public.practical_versions
  where id = p_version_id
  for update;

  if not found then
    raise exception 'Practical version not found.';
  end if;

  if v_ver.status <> 'draft' then
    raise exception 'Only draft practical versions can be reordered (current status: %).', v_ver.status;
  end if;

  select count(distinct x)
  into v_distinct_count
  from unnest(p_ordered_ids) as x
  where x is not null;

  if v_distinct_count <> v_total_requested then
    raise exception 'Duplicate or null question IDs are not allowed.';
  end if;

  select count(*), coalesce(max(sort_order), 0)::bigint
  into v_existing_count, v_max_sort
  from public.practical_activities
  where practical_version_id = p_version_id;

  select count(*)
  into v_matched_count
  from public.practical_activities
  where practical_version_id = p_version_id
    and id = any(p_ordered_ids);

  if v_matched_count <> v_total_requested then
    raise exception 'One or more question IDs do not belong to this practical version.';
  end if;

  if v_existing_count <> v_total_requested then
    raise exception 'Incomplete question list: all % question(s) in this draft version must be included.', v_existing_count;
  end if;

  if v_max_sort > (2147483647::bigint - v_total_requested::bigint) then
    raise exception 'Sort order overflow: cannot compute temporary offset.';
  end if;
  v_offset := v_max_sort::integer;

  -- Two-phase update inside a single transaction avoids pa_unique_order collisions
  update public.practical_activities pa
  set sort_order = v_offset + u.ord::integer
  from unnest(p_ordered_ids) with ordinality as u(id, ord)
  where pa.id = u.id
    and pa.practical_version_id = p_version_id;

  update public.practical_activities pa
  set sort_order = u.ord::integer
  from unnest(p_ordered_ids) with ordinality as u(id, ord)
  where pa.id = u.id
    and pa.practical_version_id = p_version_id;

  return v_total_requested;
end;
$$;

revoke all on function public.reorder_draft_activities(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_draft_activities(uuid, uuid[]) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
