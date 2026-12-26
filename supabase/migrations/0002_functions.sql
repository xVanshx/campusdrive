-- CampusDrive — 0002 helper functions used by RLS policies and the app.
-- Every function lives in `public` with a pinned search_path and is owned by
-- the migration runner, so SECURITY DEFINER cannot be hijacked via search_path.

-- True when the JWT subject (public.app_uid()) is a member of the tenant.
create or replace function public.app_is_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id = public.app_uid()
  );
$$;

-- True when the JWT subject is an OWNER of the tenant.
create or replace function public.app_is_owner(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id = public.app_uid()
      and tm.role = 'owner'
  );
$$;

-- True when the JWT subject is allowed to see the given profile: either it is
-- their own profile, or both users belong to at least one common tenant.
create or replace function public.app_shares_tenant(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.tenant_members me
    join public.tenant_members them on them.tenant_id = me.tenant_id
    where me.user_id = public.app_uid()
      and them.user_id = p_user_id
  );
$$;

-- True when the JWT subject created the tenant (needed while bootstrapping the
-- first owner membership, before app_is_member() is true).
create or replace function public.app_is_tenant_creator(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and t.created_by = public.app_uid()
  );
$$;

revoke all on function public.app_is_member(uuid) from public, anon;
revoke all on function public.app_is_owner(uuid) from public, anon;
revoke all on function public.app_shares_tenant(uuid) from public, anon;
revoke all on function public.app_is_tenant_creator(uuid) from public, anon;

grant execute on function public.app_is_member(uuid) to authenticated, campusdrive_app;
grant execute on function public.app_is_owner(uuid) to authenticated, campusdrive_app;
grant execute on function public.app_shares_tenant(uuid) to authenticated, campusdrive_app;
grant execute on function public.app_is_tenant_creator(uuid) to authenticated, campusdrive_app;
