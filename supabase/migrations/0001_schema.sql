-- CampusDrive — 0001 schema
-- Normalized, tenant-owned schema for the multi-tenant cloud file vault.
-- Run order: 0001_schema.sql -> 0002_functions.sql -> 0003_rls.sql -> 0004_workflows.sql -> 0005_storage.sql

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Application role
-- ---------------------------------------------------------------------------
-- Every user-scoped query made by the Next.js server runs inside a transaction
-- that switches to this role and sets the JWT claims. The role cannot bypass
-- RLS, so PostgreSQL itself enforces tenant isolation even if application code
-- has a bug. SECURITY DEFINER functions (0004) are owned by the migration
-- runner and are the only escape hatch, each with its own authorization logic.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'campusdrive_app') then
    create role campusdrive_app nologin noinherit;
  end if;
end
$$;

-- Make the role that runs migrations able to SET LOCAL ROLE campusdrive_app.
do $$
begin
  execute format('grant campusdrive_app to %I', current_user);
end
$$;

-- Portable JWT-subject lookup. Supabase's auth.uid() lives in the auth schema,
-- which custom roles cannot read directly; this SECURITY DEFINER wrapper (owned
-- by the migration runner) is what every policy and trigger calls instead.
create or replace function public.app_uid()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid();
$$;

revoke all on function public.app_uid() from public, anon;
grant execute on function public.app_uid() to authenticated, campusdrive_app;

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- tenants & memberships
-- ---------------------------------------------------------------------------
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null,
  quota_bytes bigint not null default 15728640,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenants_name_check check (char_length(btrim(name)) between 2 and 60),
  constraint tenants_type_check check (type in ('club', 'department', 'society', 'other')),
  constraint tenants_quota_check check (quota_bytes > 0)
);

create table public.tenant_members (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  joined_at timestamptz not null default now(),
  primary key (tenant_id, user_id),
  constraint tenant_members_role_check check (role in ('owner', 'member'))
);

create index tenant_members_user_idx on public.tenant_members (user_id);

-- ---------------------------------------------------------------------------
-- invitations (invite codes are stored only as SHA-256 hashes)
-- ---------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  code_hash text not null unique,
  role text not null default 'member',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses integer not null default 1,
  used_count integer not null default 0,
  revoked_at timestamptz,
  constraint invitations_hash_check check (code_hash ~ '^[0-9a-f]{64}$'),
  constraint invitations_role_check check (role = 'member'),
  constraint invitations_max_uses_check check (max_uses between 1 and 100),
  constraint invitations_used_count_check check (used_count >= 0),
  constraint invitations_usage_limit_check check (used_count <= max_uses),
  constraint invitations_expiry_check check (expires_at > created_at)
);

create index invitations_tenant_idx on public.invitations (tenant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- storage_objects (one row per unique physical object inside a tenant)
-- ---------------------------------------------------------------------------
-- (tenant_id, sha256) is unique: identical content within one tenant is stored
-- once and reference-counted through file_versions. Objects are never shared
-- across tenants, so cross-tenant content equality cannot leak information.
create table public.storage_objects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  sha256 text not null,
  size_bytes bigint not null,
  mime_type text not null,
  bucket text not null default 'campusdrive',
  object_path text not null unique,
  ref_count integer not null default 0,
  created_at timestamptz not null default now(),
  constraint storage_objects_sha_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint storage_objects_size_check check (size_bytes > 0),
  constraint storage_objects_ref_count_check check (ref_count >= 0),
  constraint storage_objects_tenant_sha_unique unique (tenant_id, sha256)
);

create index storage_objects_tenant_idx on public.storage_objects (tenant_id);

-- ---------------------------------------------------------------------------
-- files & file_versions
-- ---------------------------------------------------------------------------
-- current_version_number always points at the newest version. Uploading a file
-- with the same (case-insensitive) name creates a new version; restoring an old
-- version clones its content into a new version, so history is never rewritten.
create table public.files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  name_normalized text not null,
  mime_type text not null,
  size_bytes bigint not null,
  sha256 text not null,
  current_version_number integer not null default 1,
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint files_name_check check (char_length(name) between 1 and 255),
  constraint files_size_check check (size_bytes > 0),
  constraint files_sha_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint files_version_check check (current_version_number >= 1),
  constraint files_tenant_name_unique unique (tenant_id, name_normalized),
  constraint files_tenant_id_unique unique (id, tenant_id)
);

create index files_tenant_updated_idx on public.files (tenant_id, updated_at desc);

create table public.file_versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  version_number integer not null,
  storage_object_id uuid not null references public.storage_objects (id) on delete restrict,
  size_bytes bigint not null,
  mime_type text not null,
  sha256 text not null,
  uploaded_by uuid not null references auth.users (id),
  restored_from_version integer,
  created_at timestamptz not null default now(),
  constraint file_versions_number_check check (version_number >= 1),
  constraint file_versions_size_check check (size_bytes > 0),
  constraint file_versions_sha_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint file_versions_file_number_unique unique (file_id, version_number),
  -- A version can only point at a storage object owned by the same tenant.
  constraint file_versions_file_tenant_fk foreign key (file_id, tenant_id)
    references public.files (id, tenant_id) on delete cascade
);

create index file_versions_file_idx on public.file_versions (file_id, version_number desc);
create index file_versions_tenant_idx on public.file_versions (tenant_id);
create index file_versions_storage_object_idx on public.file_versions (storage_object_id);

-- ---------------------------------------------------------------------------
-- share_links (only the SHA-256 hash of the public token is stored)
-- ---------------------------------------------------------------------------
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  file_id uuid not null,
  token_hash text not null unique,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_accessed_at timestamptz,
  access_count integer not null default 0,
  constraint share_links_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint share_links_expiry_check check (expires_at > created_at),
  constraint share_links_access_count_check check (access_count >= 0),
  -- A share link can only ever point at a file in the same tenant.
  constraint share_links_file_tenant_fk foreign key (file_id, tenant_id)
    references public.files (id, tenant_id) on delete cascade
);

create index share_links_tenant_idx on public.share_links (tenant_id, created_at desc);
create index share_links_file_idx on public.share_links (file_id);

-- ---------------------------------------------------------------------------
-- activity_logs (append-only audit trail)
-- ---------------------------------------------------------------------------
create table public.activity_logs (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  action text not null,
  file_id uuid references public.files (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint activity_logs_action_check check (action in (
    'upload', 'download', 'share', 'restore', 'delete',
    'share_revoked', 'invite_created', 'invite_revoked',
    'member_joined', 'member_removed', 'workspace_created', 'workspace_updated'
  ))
);

create index activity_logs_tenant_id_idx on public.activity_logs (tenant_id, id desc);
create index activity_logs_tenant_created_idx on public.activity_logs (tenant_id, created_at desc);
create index activity_logs_tenant_action_idx on public.activity_logs (tenant_id, action, created_at desc);

-- ---------------------------------------------------------------------------
-- storage_usage_history (real snapshots written after every storage change)
-- ---------------------------------------------------------------------------
create table public.storage_usage_history (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  used_bytes bigint not null,
  object_count integer not null,
  file_count integer not null,
  version_count integer not null,
  reason text not null,
  recorded_at timestamptz not null default now(),
  constraint usage_history_non_negative check (
    used_bytes >= 0 and object_count >= 0 and file_count >= 0 and version_count >= 0
  )
);

create index usage_history_tenant_recorded_idx on public.storage_usage_history (tenant_id, recorded_at desc, id desc);

-- ---------------------------------------------------------------------------
-- rate_limits (database-backed fixed-window counters for serverless)
-- ---------------------------------------------------------------------------
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 1
);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Keep updated_at accurate.
create or replace function public.app_touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.app_touch_updated_at();

create trigger tenants_touch_updated_at
  before update on public.tenants
  for each row execute function public.app_touch_updated_at();

create trigger files_touch_updated_at
  before update on public.files
  for each row execute function public.app_touch_updated_at();

-- The storage quota is a product invariant, not user-editable data. Force the
-- configured value (15 MB) on insert and make owner/identity columns immutable
-- even for callers that talk to PostgREST directly with a user JWT.
create or replace function public.app_protect_tenant_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.quota_bytes := 15728640; -- APP_CONFIG.tenantQuotaBytes
    if public.app_uid() is not null then
      new.created_by := public.app_uid();
    end if;
    return new;
  end if;

  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.quota_bytes := old.quota_bytes;
  return new;
end;
$$;

create trigger tenants_protect_columns
  before insert or update on public.tenants
  for each row execute function public.app_protect_tenant_columns();

-- Maintain storage_objects.ref_count from file_versions rows.
create or replace function public.app_file_version_refcount()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.storage_objects
       set ref_count = ref_count + 1
     where id = new.storage_object_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.storage_objects
       set ref_count = ref_count - 1
     where id = old.storage_object_id;
    return old;
  end if;
  return null;
end;
$$;

create trigger file_versions_refcount
  after insert or delete on public.file_versions
  for each row execute function public.app_file_version_refcount();

-- Create a profile row for every new Supabase Auth user.
create or replace function public.app_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.app_handle_new_user();

-- Backfill profiles for users that already exist (e.g. re-running on an
-- existing Supabase project).
insert into public.profiles (id, email, full_name)
select u.id, coalesce(u.email, ''), coalesce(u.raw_user_meta_data ->> 'full_name', '')
from auth.users u
on conflict (id) do nothing;

revoke all on function public.app_handle_new_user() from public;
