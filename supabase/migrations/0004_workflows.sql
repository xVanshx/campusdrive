-- CampusDrive — 0004 security-definer workflow functions
-- These are the only operations that legitimately need to bypass RLS. Each one
-- validates its own inputs / public.app_uid() and is executable ONLY by the server
-- role (campusdrive_app). EXECUTE is revoked from PUBLIC, anon and authenticated.

-- ---------------------------------------------------------------------------
-- Fixed-window rate limiter (atomic, safe across serverless instances)
-- ---------------------------------------------------------------------------
create or replace function public.app_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if p_limit is null or p_limit <= 0 or p_window_seconds is null or p_window_seconds <= 0 then
    return false;
  end if;

  insert into public.rate_limits as rl (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update
    set count = case
          when rl.window_start <= now() - make_interval(secs => p_window_seconds) then 1
          else rl.count + 1
        end,
        window_start = case
          when rl.window_start <= now() - make_interval(secs => p_window_seconds) then now()
          else rl.window_start
        end
  returning rl.count into v_count;

  return v_count <= p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- Redeem an invite code
-- ---------------------------------------------------------------------------
create or replace function public.app_redeem_invite(p_code_hash text)
returns table (status text, tenant_id uuid, tenant_name text, role text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.app_uid();
  v_inv public.invitations%rowtype;
  v_tenant_name text;
  v_role text;
begin
  if v_uid is null then
    return query select 'unauthenticated'::text, null::uuid, null::text, null::text;
    return;
  end if;

  -- Row lock serialises concurrent redemptions of the same code.
  select i.* into v_inv from public.invitations i where i.code_hash = p_code_hash for update;
  if not found then
    return query select 'invalid'::text, null::uuid, null::text, null::text;
    return;
  end if;

  select t.name into v_tenant_name from public.tenants t where t.id = v_inv.tenant_id;

  select tm.role into v_role
    from public.tenant_members tm
   where tm.tenant_id = v_inv.tenant_id and tm.user_id = v_uid;
  if found then
    return query select 'already_member'::text, v_inv.tenant_id, v_tenant_name, v_role;
    return;
  end if;

  if v_inv.revoked_at is not null then
    return query select 'revoked'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if v_inv.expires_at <= now() then
    return query select 'expired'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if v_inv.used_count >= v_inv.max_uses then
    return query select 'exhausted'::text, null::uuid, null::text, null::text;
    return;
  end if;

  update public.invitations i set used_count = i.used_count + 1 where i.id = v_inv.id;

  insert into public.tenant_members (tenant_id, user_id, role)
  values (v_inv.tenant_id, v_uid, 'member');

  insert into public.activity_logs (tenant_id, user_id, action, metadata)
  values (
    v_inv.tenant_id,
    v_uid,
    'member_joined',
    jsonb_build_object('inviteId', v_inv.id, 'via', 'invite_code')
  );

  return query select 'joined'::text, v_inv.tenant_id, v_tenant_name, 'member'::text;
end;
$$;

-- ---------------------------------------------------------------------------
-- Resolve a public share link by token hash.
-- Returns file information ONLY for a valid, unexpired, unrevoked link.
-- ---------------------------------------------------------------------------
create or replace function public.app_resolve_share_link(p_token_hash text)
returns table (
  status text,
  share_link_id uuid,
  tenant_id uuid,
  file_id uuid,
  file_name text,
  mime_type text,
  size_bytes bigint,
  bucket text,
  object_path text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_link public.share_links%rowtype;
  v_file public.files%rowtype;
  v_version public.file_versions%rowtype;
  v_obj public.storage_objects%rowtype;
begin
  select sl.* into v_link from public.share_links sl where sl.token_hash = p_token_hash;

  if not found then
    return query select 'not_found'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  if v_link.revoked_at is not null then
    return query select 'revoked'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  if v_link.expires_at <= now() then
    return query select 'expired'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  select f.* into v_file
    from public.files f
   where f.id = v_link.file_id and f.tenant_id = v_link.tenant_id;
  if not found then
    return query select 'file_missing'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  select fv.* into v_version
    from public.file_versions fv
   where fv.file_id = v_file.id
     and fv.tenant_id = v_file.tenant_id
     and fv.version_number = v_file.current_version_number;
  if not found then
    return query select 'file_missing'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  select so.* into v_obj
    from public.storage_objects so
   where so.id = v_version.storage_object_id and so.tenant_id = v_file.tenant_id;
  if not found then
    return query select 'file_missing'::text, null::uuid, null::uuid, null::uuid, null::text, null::text, null::bigint, null::text, null::text, null::timestamptz;
    return;
  end if;

  return query select
    'ok'::text,
    v_link.id,
    v_link.tenant_id,
    v_file.id,
    v_file.name,
    v_version.mime_type,
    v_version.size_bytes,
    v_obj.bucket,
    v_obj.object_path,
    v_link.expires_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Record a successful public share-link download (anonymous actor).
-- ---------------------------------------------------------------------------
create or replace function public.app_record_share_download(p_share_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant_id uuid;
  v_file_id uuid;
  v_file_name text;
begin
  update public.share_links sl
     set access_count = sl.access_count + 1,
         last_accessed_at = now()
   where sl.id = p_share_link_id
     and sl.revoked_at is null
     and sl.expires_at > now()
  returning sl.tenant_id, sl.file_id into v_tenant_id, v_file_id;

  if not found then
    return false;
  end if;

  select f.name into v_file_name
    from public.files f
   where f.id = v_file_id and f.tenant_id = v_tenant_id;

  insert into public.activity_logs (tenant_id, user_id, action, file_id, metadata)
  values (
    v_tenant_id,
    null,
    'download',
    v_file_id,
    jsonb_build_object(
      'via', 'share_link',
      'shareLinkId', p_share_link_id,
      'fileName', v_file_name
    )
  );

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: only the server role may call these functions.
-- ---------------------------------------------------------------------------
revoke all on function public.app_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.app_redeem_invite(text) from public, anon, authenticated;
revoke all on function public.app_resolve_share_link(text) from public, anon, authenticated;
revoke all on function public.app_record_share_download(uuid) from public, anon, authenticated;

grant execute on function public.app_rate_limit(text, integer, integer) to campusdrive_app;
grant execute on function public.app_redeem_invite(text) to campusdrive_app;
grant execute on function public.app_resolve_share_link(text) to campusdrive_app;
grant execute on function public.app_record_share_download(uuid) to campusdrive_app;

revoke all on table public.rate_limits from anon, authenticated, campusdrive_app;
