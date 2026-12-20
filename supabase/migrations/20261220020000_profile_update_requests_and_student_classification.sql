-- ============================================================================
-- Migration: 20261220020000_profile_update_requests_and_student_classification.sql
-- Purpose:
--   1. Safely link any existing unlinked pre-enrollment rows matching a
--      registered student's roll_number (no deletes, no overwrites).
--   2. Add Admin-only RPC returning email verification state from auth.users
--      for accurate student registration status classification.
--   3. Add controlled profile_update_requests workflow with DB-enforced
--      one-time approved edit permission (RPC apply_approved_profile_update).
--   4. Block direct student updates to protected profile fields (students edit
--      approved fields only through the one-time approved request RPC).
-- Safety:
--   Additive / idempotent. Preserves all existing tables, users, attempts,
--   submissions, evaluations, and RLS protections.
-- ============================================================================

begin;

-- 1. Safe backfill: link unlinked student_enrollments whose enrollment_number
--    matches an existing student profile's roll_number. Never overwrites existing links.
update public.student_enrollments se
set linked_profile_id = p.id,
    status = 'registered',
    email = coalesce(se.email, p.email),
    full_name = coalesce(nullif(se.full_name, ''), p.full_name)
from public.profiles p
where se.linked_profile_id is null
  and p.role = 'student'
  and p.roll_number is not null
  and upper(trim(se.enrollment_number)) = upper(trim(p.roll_number))
  and not exists (
    select 1 from public.student_enrollments existing
    where existing.linked_profile_id = p.id
  );

-- Backfill missing student_batches row for newly linked enrollments (never overwrites existing batch)
insert into public.student_batches (student_id, batch_id, assigned_by)
select se.linked_profile_id, se.batch_id, se.created_by
from public.student_enrollments se
where se.linked_profile_id is not null
  and se.batch_id is not null
  and not exists (
    select 1 from public.student_batches sb
    where sb.student_id = se.linked_profile_id
  )
on conflict (student_id) do nothing;

-- 2. Profile Update Requests table (student requests -> Admin approve/reject -> one-time edit)
create table if not exists public.profile_update_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  current_values jsonb not null default '{}'::jsonb,
  proposed_values jsonb not null default '{}'::jsonb,
  approved_fields text[] not null default array[]::text[],
  applied_values jsonb,
  reason text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'completed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text,
  permission_expires_at timestamptz,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists profile_update_requests_student_idx
  on public.profile_update_requests (student_id);
create index if not exists profile_update_requests_status_idx
  on public.profile_update_requests (status);

drop trigger if exists profile_update_requests_set_updated_at on public.profile_update_requests;
create trigger profile_update_requests_set_updated_at
  before update on public.profile_update_requests
  for each row execute function private.set_updated_at();

alter table public.profile_update_requests enable row level security;
revoke all on public.profile_update_requests from anon;
grant select, insert, update on public.profile_update_requests to authenticated;

drop policy if exists "profile_requests_select_own_or_admin" on public.profile_update_requests;
drop policy if exists "profile_requests_insert_student_own" on public.profile_update_requests;
drop policy if exists "profile_requests_update_admin" on public.profile_update_requests;

create policy "profile_requests_select_own_or_admin"
  on public.profile_update_requests for select
  to authenticated
  using (
    (select auth.uid()) = student_id
    or (select private.is_admin())
  );

create policy "profile_requests_insert_student_own"
  on public.profile_update_requests for insert
  to authenticated
  with check (
    (select auth.uid()) = student_id
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and completed_at is null
    and array_length(approved_fields, 1) is null
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.is_active = true
    )
  );

create policy "profile_requests_update_admin"
  on public.profile_update_requests for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 3. Prevent direct student profile updates outside the one-time approved RPC.
--    Admins and service_role (auth.uid() IS NULL) remain unaffected.
create or replace function private.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_via_rpc text := coalesce(current_setting('vll.approved_profile_update', true), '');
begin
  if (select auth.uid()) is not null and not (select private.is_admin()) then
    if new.id is distinct from old.id then
      raise exception 'Profile id cannot be modified.';
    end if;
    if new.role is distinct from old.role then
      raise exception 'Role changes are restricted to authorized administrators.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Account activation status can only be changed by an administrator.';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Email cannot be changed directly in profiles.';
    end if;

    if old.role = 'student' then
      if new.roll_number is distinct from old.roll_number
         or new.department is distinct from old.department
         or new.semester is distinct from old.semester
         or new.designation is distinct from old.designation then
        raise exception 'Protected student academic fields can only be changed by an administrator.';
      end if;
      if new.full_name is distinct from old.full_name and v_via_rpc <> 'true' then
        raise exception 'Direct profile edits are disabled. Submit a Profile Update Request for Admin approval.';
      end if;
    elsif old.role = 'teacher' then
      if new.roll_number is distinct from old.roll_number then
        raise exception 'Protected teacher profile fields cannot be modified.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 4. One-time server-enforced RPC to apply approved student profile update
create or replace function public.apply_approved_profile_update(
  p_request_id uuid,
  p_new_values jsonb
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req public.profile_update_requests%rowtype;
  v_profile public.profiles%rowtype;
  v_new_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_req
  from public.profile_update_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Profile update request not found.';
  end if;
  if v_req.student_id <> v_uid then
    raise exception 'You can only apply your own approved profile update request.';
  end if;
  if v_req.status <> 'approved' then
    raise exception 'This profile update request is not currently approved (status: %).', v_req.status;
  end if;
  if v_req.permission_expires_at is not null and v_req.permission_expires_at <= now() then
    raise exception 'This one-time edit permission has expired. Please submit a new request.';
  end if;

  -- Only safe allowlisted field(s) may be applied; protected fields are ignored/rejected.
  if not ('full_name' = any(v_req.approved_fields)) then
    raise exception 'No approved editable fields found for this request.';
  end if;

  v_new_name := nullif(trim(coalesce(p_new_values ->> 'full_name', '')), '');
  if v_new_name is null then
    raise exception 'Full name cannot be empty.';
  end if;

  perform set_config('vll.approved_profile_update', 'true', true);

  update public.profiles
  set full_name = v_new_name
  where id = v_uid
  returning * into v_profile;

  update public.profile_update_requests
  set status = 'completed',
      applied_values = jsonb_build_object('full_name', v_new_name),
      completed_at = now()
  where id = p_request_id;

  return v_profile;
end;
$$;

revoke execute on function public.apply_approved_profile_update(uuid, jsonb) from public, anon;
grant execute on function public.apply_approved_profile_update(uuid, jsonb) to authenticated;

-- 5. Admin-only RPC returning email verification state from auth.users
create or replace function public.admin_get_student_auth_status()
returns table (
  user_id uuid,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Forbidden: Admin access required.';
  end if;

  return query
  select u.id, u.email_confirmed_at, u.last_sign_in_at
  from auth.users u;
end;
$$;

revoke execute on function public.admin_get_student_auth_status() from public, anon;
grant execute on function public.admin_get_student_auth_status() to authenticated;

commit;

notify pgrst, 'reload schema';
