-- ============================================================================
-- Migration 038: Phase 3B.1 Media Pipeline Schema, Private Storage Bucket,
--                RLS Policies & Version/Publish Lifecycle Integration
-- ============================================================================

begin;

-- 1. Private Supabase Storage bucket (all access mediated via Edge Functions)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vll-media',
  'vll-media',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'audio/x-wav',
    'audio/webm',
    'audio/ogg',
    'video/mp4',
    'video/webm'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800;

-- 2. Media asset metadata table (internal storage_path & drive_file_id never exposed to students)
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('question_inline', 'question_attachment', 'student_response')),
  media_kind text not null check (media_kind in ('image', 'audio', 'video')),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  practical_version_id uuid references public.practical_versions(id) on delete set null,
  activity_id uuid references public.practical_activities(id) on delete set null,
  attempt_id uuid references public.student_attempts(id) on delete restrict,
  upload_status text not null default 'initiated' check (upload_status in ('initiated', 'verified', 'rejected')),
  storage_path text not null unique,
  drive_file_id text,
  drive_folder_id text,
  backup_status text not null default 'pending' check (backup_status in ('pending', 'backing_up', 'backed_up', 'failed')),
  backup_attempts integer not null default 0,
  last_backup_error text,
  last_backup_at timestamptz,
  verified_mime text,
  byte_size bigint check (byte_size is null or byte_size > 0),
  sha256 text,
  original_filename text not null check (length(trim(original_filename)) > 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists media_assets_version_idx on public.media_assets (practical_version_id);
create index if not exists media_assets_attempt_idx on public.media_assets (attempt_id);
create index if not exists media_assets_backup_idx on public.media_assets (upload_status, backup_status);

create trigger media_assets_set_updated_at
  before update on public.media_assets
  for each row execute function private.set_updated_at();

-- 3. Version-to-media join table so cloned drafts reuse immutable published assets safely
create table if not exists public.practical_version_media (
  practical_version_id uuid not null references public.practical_versions(id) on delete cascade,
  media_asset_id uuid not null references public.media_assets(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (practical_version_id, media_asset_id)
);

create index if not exists pvm_media_idx on public.practical_version_media (media_asset_id);

-- 4. RLS & Least-Privilege Grants
alter table public.media_assets enable row level security;
alter table public.practical_version_media enable row level security;

revoke all on table public.media_assets from public, anon, authenticated;
revoke all on table public.practical_version_media from public, anon, authenticated;

grant select (
  id,
  scope,
  media_kind,
  owner_id,
  practical_version_id,
  activity_id,
  attempt_id,
  upload_status,
  backup_status,
  verified_mime,
  byte_size,
  original_filename,
  created_at
) on table public.media_assets to authenticated;
grant select on table public.practical_version_media to authenticated;
grant all on table public.media_assets to service_role;
grant all on table public.practical_version_media to service_role;

create policy ma_select_admin on public.media_assets
  for select to authenticated
  using ((select private.is_admin()));

create policy ma_select_teacher on public.media_assets
  for select to authenticated
  using (
    (select private.is_teacher())
    and (
      (
        scope in ('question_inline', 'question_attachment')
        and exists (
          select 1
          from public.practical_version_media pvm
          join public.practical_assignments pa on pa.practical_version_id = pvm.practical_version_id
          where pvm.media_asset_id = media_assets.id
            and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
        )
      )
      or (
        scope = 'student_response'
        and attempt_id is not null
        and private.teacher_owns_attempt(attempt_id)
      )
    )
  );

create policy ma_select_student on public.media_assets
  for select to authenticated
  using (
    (select private.is_student())
    and upload_status = 'verified'
    and (
      (
        scope = 'student_response'
        and owner_id = (select auth.uid())
      )
      or (
        scope in ('question_inline', 'question_attachment')
        and exists (
          select 1
          from public.practical_version_media pvm
          join public.practical_versions pv on pv.id = pvm.practical_version_id
          where pvm.media_asset_id = media_assets.id
            and pv.status in ('published', 'archived')
            and (
              exists (
                select 1 from public.practical_assignments pa
                where pa.practical_version_id = pv.id
                  and private.student_in_active_batch(pa.batch_id)
              )
              or exists (
                select 1 from public.student_attempts sa
                where sa.practical_version_id = pv.id
                  and sa.student_id = (select auth.uid())
              )
            )
        )
      )
    )
  );

create policy pvm_select_admin on public.practical_version_media
  for select to authenticated
  using ((select private.is_admin()));

create policy pvm_select_teacher on public.practical_version_media
  for select to authenticated
  using (
    (select private.is_teacher())
    and exists (
      select 1 from public.practical_assignments pa
      where pa.practical_version_id = practical_version_media.practical_version_id
        and private.teacher_owns_batch_subject(pa.batch_id, pa.subject_id)
    )
  );

create policy pvm_select_student on public.practical_version_media
  for select to authenticated
  using (
    (select private.is_student())
    and exists (
      select 1 from public.practical_versions pv
      where pv.id = practical_version_media.practical_version_id
        and pv.status in ('published', 'archived')
        and (
          exists (
            select 1 from public.practical_assignments pa
            where pa.practical_version_id = pv.id
              and private.student_in_active_batch(pa.batch_id)
          )
          or exists (
            select 1 from public.student_attempts sa
            where sa.practical_version_id = pv.id
              and sa.student_id = (select auth.uid())
          )
        )
    )
  );

-- 5. Update clone_practical_version() to also clone practical_version_media references
create or replace function public.clone_practical_version(p_source_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_src public.practical_versions%rowtype;
  v_existing_draft public.practical_versions%rowtype;
  v_next_num integer;
  v_new public.practical_versions%rowtype;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can clone practical versions.';
  end if;

  select * into v_src
  from public.practical_versions
  where id = p_source_version_id;

  if not found then
    raise exception 'Source practical version not found.';
  end if;

  perform 1
  from public.practicals
  where id = v_src.practical_id
  for update;

  select * into v_existing_draft
  from public.practical_versions
  where practical_id = v_src.practical_id
    and status = 'draft'
  order by version_number desc
  limit 1;

  if found then
    raise exception 'A draft version (v%) already exists for this practical. Edit or delete the existing draft before cloning another.',
      v_existing_draft.version_number;
  end if;

  select coalesce(max(version_number), 0) + 1 into v_next_num
  from public.practical_versions
  where practical_id = v_src.practical_id;

  insert into public.practical_versions (
    practical_id, version_number, status, title, description, instructions,
    practical_type, max_marks, config_json, created_by
  )
  values (
    v_src.practical_id, v_next_num, 'draft', v_src.title, v_src.description,
    v_src.instructions, v_src.practical_type, v_src.max_marks, v_src.config_json, v_uid
  )
  returning * into v_new;

  insert into public.practical_activities (
    practical_version_id, sort_order, activity_type, grading_mode, is_required,
    prompt, config_json, answer_key_json, max_marks
  )
  select
    v_new.id, sort_order, activity_type, grading_mode, is_required,
    prompt, config_json, answer_key_json, max_marks
  from public.practical_activities
  where practical_version_id = v_src.id
  order by sort_order;

  insert into public.practical_version_media (practical_version_id, media_asset_id)
  select v_new.id, media_asset_id
  from public.practical_version_media
  where practical_version_id = v_src.id
  on conflict do nothing;

  perform private.write_audit_log(
    v_uid, 'practical_version.cloned', 'practical_version', v_new.id,
    jsonb_build_object('source_version_id', v_src.id, 'version_number', v_next_num)
  );

  return v_new;
end;
$$;

revoke all on function public.clone_practical_version(uuid) from public, anon;
grant execute on function public.clone_practical_version(uuid) to authenticated, service_role;

-- 6. Harden publish_practical_version() to require verified & backed-up question media
create or replace function public.publish_practical_version(p_version_id uuid)
returns public.practical_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver public.practical_versions%rowtype;
  v_count integer := 0;
  v_sum numeric(10, 2) := 0;
  v_act record;
  v_prompt_text text;
  v_opts jsonb;
  v_correct_id text;
  v_correct_ids jsonb;
  v_accepted jsonb;
  v_rubric jsonb;
  v_rubric_sum numeric(10, 2);
  v_crit jsonb;
  v_crit_marks_text text;
  v_media_id_text text;
  v_media_id uuid;
  v_media_row public.media_assets%rowtype;
  v_att_item jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can publish practical versions.';
  end if;

  select * into v_ver from public.practical_versions where id = p_version_id for update;
  if not found then
    raise exception 'Practical version not found.';
  end if;
  if v_ver.status <> 'draft' then
    raise exception 'Only draft versions can be published (current status: %).', v_ver.status;
  end if;

  for v_act in
    select *
    from public.practical_activities
    where practical_version_id = p_version_id
    order by sort_order
  loop
    v_count := v_count + 1;
    v_sum := v_sum + coalesce(v_act.max_marks, 0);

    v_prompt_text := trim(
      regexp_replace(
        replace(replace(coalesce(v_act.prompt, ''), '&nbsp;', ' '), '&#160;', ' '),
        '<[^>]+>',
        ' ',
        'g'
      )
    );
    if v_prompt_text = '' then
      raise exception 'Question #% prompt cannot be empty.', v_act.sort_order;
    end if;

    -- Verify any inline vll-media://<uuid> references in prompt or config_json.instructions
    for v_media_id_text in
      select distinct m[1]
      from regexp_matches(
        coalesce(v_act.prompt, '') || ' ' || coalesce(v_act.config_json ->> 'instructions', ''),
        'vll-media://([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})',
        'gi'
      ) as m
    loop
      v_media_id := v_media_id_text::uuid;
      select * into v_media_row from public.media_assets where id = v_media_id;
      if not found or v_media_row.upload_status <> 'verified' then
        raise exception 'Question #% references unverified media asset (%).', v_act.sort_order, v_media_id;
      end if;
      if v_media_row.scope not in ('question_inline', 'question_attachment') then
        raise exception 'Question #% cannot reference student response media (%).', v_act.sort_order, v_media_id;
      end if;
      if v_media_row.backup_status <> 'backed_up' or coalesce(v_media_row.drive_file_id, '') = '' then
        raise exception 'Question #% media asset (%) must be backed up to Google Drive before publishing.', v_act.sort_order, v_media_id;
      end if;
      insert into public.practical_version_media (practical_version_id, media_asset_id)
      values (p_version_id, v_media_id)
      on conflict do nothing;
    end loop;

    -- Verify any config_json.mediaAttachments entries
    if (v_act.config_json -> 'mediaAttachments') is not null then
      if jsonb_typeof(v_act.config_json -> 'mediaAttachments') <> 'array' then
        raise exception 'Question #% mediaAttachments must be an array.', v_act.sort_order;
      end if;
      for v_att_item in select * from jsonb_array_elements(v_act.config_json -> 'mediaAttachments')
      loop
        v_media_id_text := trim(coalesce(v_att_item ->> 'mediaId', ''));
        if v_media_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception 'Question #% contains an invalid media attachment ID.', v_act.sort_order;
        end if;
        v_media_id := v_media_id_text::uuid;
        select * into v_media_row from public.media_assets where id = v_media_id;
        if not found or v_media_row.upload_status <> 'verified' then
          raise exception 'Question #% references unverified media attachment (%).', v_act.sort_order, v_media_id;
        end if;
        if v_media_row.scope not in ('question_inline', 'question_attachment') then
          raise exception 'Question #% cannot reference student response media (%).', v_act.sort_order, v_media_id;
        end if;
        if v_media_row.backup_status <> 'backed_up' or coalesce(v_media_row.drive_file_id, '') = '' then
          raise exception 'Question #% media attachment (%) must be backed up to Google Drive before publishing.', v_act.sort_order, v_media_id;
        end if;
        insert into public.practical_version_media (practical_version_id, media_asset_id)
        values (p_version_id, v_media_id)
        on conflict do nothing;
      end loop;
    end if;

    if v_ver.practical_type = 'objective' and v_act.grading_mode <> 'auto' then
      raise exception 'Objective practicals cannot contain manual-graded question #%.', v_act.sort_order;
    end if;
    if v_ver.practical_type = 'written' and v_act.grading_mode <> 'manual' then
      raise exception 'Written practicals cannot contain auto-graded question #%.', v_act.sort_order;
    end if;

    if v_act.grading_mode = 'auto' then
      if v_act.activity_type not in ('single_choice', 'multiple_choice', 'command_text') then
        raise exception 'Question #% (%) does not support automatic grading.', v_act.sort_order, v_act.activity_type;
      end if;
      if v_act.answer_key_json is null or jsonb_typeof(v_act.answer_key_json) <> 'object' then
        raise exception 'Question #% requires a valid answer key before publishing.', v_act.sort_order;
      end if;
    end if;

    if v_act.activity_type in ('single_choice', 'multiple_choice') then
      v_opts := v_act.config_json -> 'options';
      if v_opts is null or jsonb_typeof(v_opts) <> 'array' or jsonb_array_length(v_opts) < 2 then
        raise exception 'Question #% requires at least 2 answer options.', v_act.sort_order;
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_opts) as o
        where trim(coalesce(o ->> 'id', '')) = ''
           or trim(coalesce(o ->> 'text', '')) = ''
      ) then
        raise exception 'Question #% options must each have a valid ID and non-empty text.', v_act.sort_order;
      end if;
      if (
        select count(distinct lower(trim(o ->> 'id')))
        from jsonb_array_elements(v_opts) as o
      ) <> jsonb_array_length(v_opts) then
        raise exception 'Question #% contains duplicate option IDs.', v_act.sort_order;
      end if;

      if v_act.grading_mode = 'auto' then
        if v_act.activity_type = 'single_choice' then
          v_correct_id := lower(trim(coalesce(
            v_act.answer_key_json ->> 'correctOptionId',
            v_act.answer_key_json ->> 'correct_option_id',
            ''
          )));
          if v_correct_id = '' or not exists (
            select 1 from jsonb_array_elements(v_opts) as o
            where lower(trim(coalesce(o ->> 'id', ''))) = v_correct_id
          ) then
            raise exception 'Question #% single-choice answer key must reference a valid option.', v_act.sort_order;
          end if;
        else
          v_correct_ids := v_act.answer_key_json -> 'correctOptionIds';
          if v_correct_ids is null or jsonb_typeof(v_correct_ids) <> 'array' or jsonb_array_length(v_correct_ids) = 0 then
            raise exception 'Question #% multiple-select answer key must include at least one option.', v_act.sort_order;
          end if;
          if exists (
            select 1
            from jsonb_array_elements_text(v_correct_ids) as cid
            where not exists (
              select 1 from jsonb_array_elements(v_opts) as o
              where lower(trim(coalesce(o ->> 'id', ''))) = lower(trim(cid))
            )
          ) then
            raise exception 'Question #% multiple-select answer key references an unknown option.', v_act.sort_order;
          end if;
        end if;
      end if;
    elsif v_act.activity_type = 'command_text' and v_act.grading_mode = 'auto' then
      v_accepted := v_act.answer_key_json -> 'acceptedAnswers';
      if v_accepted is null or jsonb_typeof(v_accepted) <> 'array' or jsonb_array_length(v_accepted) = 0 then
        raise exception 'Question #% requires at least one accepted answer.', v_act.sort_order;
      end if;
    end if;

    if v_act.grading_mode = 'manual' and (v_act.config_json -> 'rubric') is not null then
      v_rubric := v_act.config_json -> 'rubric';
      if jsonb_typeof(v_rubric) <> 'array' then
        raise exception 'Question #% rubric must be an array.', v_act.sort_order;
      end if;
      v_rubric_sum := 0;
      for v_crit in select * from jsonb_array_elements(v_rubric)
      loop
        v_crit_marks_text := trim(coalesce(v_crit ->> 'maxMarks', '0'));
        if v_crit_marks_text !~ '^\d+(\.\d+)?$' then
          raise exception 'Question #% rubric criterion has invalid maxMarks.', v_act.sort_order;
        end if;
        v_rubric_sum := v_rubric_sum + v_crit_marks_text::numeric(10, 2);
      end loop;
      if v_rubric_sum > v_act.max_marks then
        raise exception 'Question #% rubric criteria total (%) exceeds question max marks (%).', v_act.sort_order, v_rubric_sum, v_act.max_marks;
      end if;
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'Cannot publish a practical version with no questions.';
  end if;
  if abs(v_sum - v_ver.max_marks) > 0.01 then
    raise exception 'Question marks sum (%) must equal version max_marks (%).', v_sum, v_ver.max_marks;
  end if;

  update public.practical_versions
  set status = 'published',
      published_at = now(),
      published_by = v_uid
  where id = p_version_id
  returning * into v_ver;

  perform private.write_audit_log(
    v_uid, 'practical_version.published', 'practical_version', v_ver.id,
    jsonb_build_object('practical_id', v_ver.practical_id, 'version_number', v_ver.version_number)
  );

  return v_ver;
end;
$$;

revoke all on function public.publish_practical_version(uuid) from public, anon;
grant execute on function public.publish_practical_version(uuid) to authenticated, service_role;

-- 7. Admin-only Backup Health Summary RPC (returns aggregate counts + safe error categories only)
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
  v_recent_failures jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can view media backup health.';
  end if;

  select
    count(*),
    count(*) filter (where backup_status = 'backed_up'),
    count(*) filter (where backup_status = 'pending'),
    count(*) filter (where backup_status = 'failed')
  into v_total, v_backed_up, v_pending, v_failed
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
    'recentFailures', v_recent_failures
  );
end;
$$;

revoke all on function public.admin_get_media_backup_summary() from public, anon;
grant execute on function public.admin_get_media_backup_summary() to authenticated, service_role;

-- 8. Update draft deletion RPCs to safely unlink version-media & clean up unreferenced draft media
create or replace function public.delete_unassigned_draft_practical(
  p_practical_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prac public.practicals%rowtype;
  v_assign_count integer := 0;
  v_non_draft_count integer := 0;
  v_attempt_count integer := 0;
  v_eval_count integer := 0;
  v_draft_version_ids uuid[];
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can delete unassigned draft practicals.';
  end if;

  select * into v_prac
  from public.practicals
  where id = p_practical_id
  for update;

  if not found then
    raise exception 'Practical not found.';
  end if;

  select count(*) into v_assign_count
  from public.practical_assignments
  where practical_id = p_practical_id;

  if v_assign_count > 0 then
    raise exception 'Deletion blocked: this practical has % batch assignment(s). Manage or archive it in Practical & Assignment Management.', v_assign_count;
  end if;

  select count(*) into v_non_draft_count
  from public.practical_versions
  where practical_id = p_practical_id
    and status <> 'draft';

  if v_non_draft_count > 0 then
    raise exception 'Deletion blocked: published or archived versions cannot be permanently deleted. Archive the practical instead.';
  end if;

  select count(*) into v_attempt_count
  from public.student_attempts sa
  join public.practical_versions pv on pv.id = sa.practical_version_id
  where pv.practical_id = p_practical_id;

  select count(*) into v_eval_count
  from public.evaluations e
  join public.student_attempts sa on sa.id = e.attempt_id
  join public.practical_versions pv on pv.id = sa.practical_version_id
  where pv.practical_id = p_practical_id;

  if v_attempt_count > 0 or v_eval_count > 0 then
    raise exception 'Deletion blocked: student attempt or evaluation history exists.';
  end if;

  select coalesce(array_agg(id), array[]::uuid[])
  into v_draft_version_ids
  from public.practical_versions
  where practical_id = p_practical_id;

  delete from public.practical_version_media
  where practical_version_id = any(v_draft_version_ids);

  delete from public.practical_activities
  where practical_version_id = any(v_draft_version_ids);

  delete from public.practical_versions
  where practical_id = p_practical_id;

  delete from public.media_assets ma
  where ma.practical_version_id is null
    and ma.scope in ('question_inline', 'question_attachment')
    and ma.attempt_id is null
    and not exists (
      select 1 from public.practical_version_media pvm
      where pvm.media_asset_id = ma.id
    );

  delete from public.practicals
  where id = p_practical_id;

  perform private.write_audit_log(
    v_uid,
    'practical.deleted_unassigned_draft',
    'practical',
    p_practical_id,
    jsonb_build_object(
      'subject_id', v_prac.subject_id,
      'number', v_prac.number,
      'title', v_prac.title
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'practical_id', p_practical_id
  );
end;
$$;

revoke all on function public.delete_unassigned_draft_practical(uuid) from public, anon;
grant execute on function public.delete_unassigned_draft_practical(uuid) to authenticated, service_role;

create or replace function public.delete_draft_practical_version(
  p_version_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ver public.practical_versions%rowtype;
  v_other_versions integer := 0;
  v_assign_count integer := 0;
  v_attempt_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Only an active administrator can delete draft versions.';
  end if;

  select * into v_ver
  from public.practical_versions
  where id = p_version_id
  for update;

  if not found then
    raise exception 'Practical version not found.';
  end if;

  if v_ver.status <> 'draft' then
    raise exception 'Only draft versions can be deleted (current status: %).', v_ver.status;
  end if;

  perform 1
  from public.practicals
  where id = v_ver.practical_id
  for update;

  select count(*) into v_other_versions
  from public.practical_versions
  where practical_id = v_ver.practical_id
    and id <> p_version_id;

  if v_other_versions = 0 then
    raise exception 'Cannot delete the only version of a practical. Use Delete Unassigned Draft Practical instead.';
  end if;

  select count(*) into v_assign_count
  from public.practical_assignments
  where practical_version_id = p_version_id;

  select count(*) into v_attempt_count
  from public.student_attempts
  where practical_version_id = p_version_id;

  if v_assign_count > 0 or v_attempt_count > 0 then
    raise exception 'Deletion blocked: this version is referenced by assignments or student attempts.';
  end if;

  delete from public.practical_version_media
  where practical_version_id = p_version_id;

  delete from public.practical_activities
  where practical_version_id = p_version_id;

  delete from public.practical_versions
  where id = p_version_id;

  delete from public.media_assets ma
  where ma.practical_version_id is null
    and ma.scope in ('question_inline', 'question_attachment')
    and ma.attempt_id is null
    and not exists (
      select 1 from public.practical_version_media pvm
      where pvm.media_asset_id = ma.id
    );

  perform private.write_audit_log(
    v_uid,
    'practical_version.deleted_draft',
    'practical_version',
    p_version_id,
    jsonb_build_object(
      'practical_id', v_ver.practical_id,
      'version_number', v_ver.version_number,
      'title', v_ver.title
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'version_id', p_version_id,
    'practical_id', v_ver.practical_id
  );
end;
$$;

revoke all on function public.delete_draft_practical_version(uuid) from public, anon;
grant execute on function public.delete_draft_practical_version(uuid) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';
