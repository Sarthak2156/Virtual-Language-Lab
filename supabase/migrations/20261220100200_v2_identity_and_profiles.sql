-- ============================================================================
-- Migration 002: Identity & profiles table with strict constraints and triggers
-- ============================================================================

begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('admin', 'teacher', 'student')),
  enrollment_number text,
  email text,
  full_name text not null check (length(trim(full_name)) > 0),
  department text,
  designation text,
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  password_changed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_student_requires_enrollment check (
    role <> 'student' or (enrollment_number is not null and length(trim(enrollment_number)) > 0)
  ),
  constraint profiles_staff_requires_email check (
    role = 'student' or (email is not null and length(trim(email)) > 0)
  ),
  constraint profiles_email_non_empty check (
    email is null or length(trim(email)) > 0
  ),
  constraint profiles_no_internal_student_email check (
    email is null or lower(trim(email)) not like '%@students.vll.internal'
  )
);

create unique index profiles_enrollment_ci_uidx
  on public.profiles (upper(trim(enrollment_number)))
  where enrollment_number is not null;

create unique index profiles_email_ci_uidx
  on public.profiles (lower(trim(email)))
  where email is not null;

create index profiles_role_active_idx
  on public.profiles (role, is_active);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Normalize enrollment_number & email on write
create or replace function private.normalize_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.enrollment_number is not null then
    new.enrollment_number := nullif(upper(trim(new.enrollment_number)), '');
  end if;
  if new.email is not null then
    new.email := nullif(lower(trim(new.email)), '');
  end if;
  new.full_name := trim(new.full_name);
  return new;
end;
$$;

create trigger profiles_normalize_fields
  before insert or update on public.profiles
  for each row execute function private.normalize_profile_fields();

-- Prevent non-admin client updates to protected profile columns
create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := false;
begin
  -- service_role / SQL migrations run with auth.uid() = NULL
  if v_uid is null then
    return new;
  end if;

  select exists (
    select 1 from public.profiles p
    where p.id = v_uid
      and p.role = 'admin'
      and p.is_active = true
      and p.must_change_password = false
  ) into v_is_admin;

  if not v_is_admin then
    if new.id is distinct from old.id
       or new.role is distinct from old.role
       or new.enrollment_number is distinct from old.enrollment_number
       or new.is_active is distinct from old.is_active
       or new.must_change_password is distinct from old.must_change_password
       or new.password_changed_at is distinct from old.password_changed_at
       or new.created_by is distinct from old.created_by
       or new.email is distinct from old.email
       or new.department is distinct from old.department
       or new.designation is distinct from old.designation then
      raise exception 'Protected profile fields can only be modified by an authorized administrator or server workflow.';
    end if;
  end if;

  return new;
end;
$$;

create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function private.protect_profile_columns();

commit;
