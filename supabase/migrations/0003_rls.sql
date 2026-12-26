-- CampusDrive — 0003 row level security
-- Defense in depth: every table is protected by RLS. The backend also checks
-- authorization independently, and scripts/tests assert these policies hold
-- even when the API layer is bypassed.

alter table public.profiles enable row level security;
alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;
alter table public.invitations enable row level security;
alter table public.storage_objects enable row level security;
alter table public.files enable row level security;
alter table public.file_versions enable row level security;
alter table public.share_links enable row level security;
alter table public.activity_logs enable row level security;
alter table public.storage_usage_history enable row level security;
alter table public.rate_limits enable row level security; -- no policies: function-only access

-- ---------------------------------------------------------------------------
-- Table privileges for the server role (used inside SET LOCAL ROLE transactions)
-- ---------------------------------------------------------------------------
grant usage on schema public to campusdrive_app;
grant select, insert, update, delete on
  public.profiles,
  public.tenants,
  public.tenant_members,
  public.invitations,
  public.storage_objects,
  public.files,
  public.file_versions,
  public.share_links,
  public.activity_logs,
  public.storage_usage_history
to campusdrive_app;
grant usage, select on all sequences in schema public to campusdrive_app;

-- On a hosted Supabase project the `authenticated` role already receives these
-- grants. Repeating them locally keeps direct-PostgREST tests equivalent.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant usage on schema public to authenticated';
    execute 'grant select, insert, update, delete on all tables in schema public to authenticated';
    execute 'grant usage, select on all sequences in schema public to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant usage on schema public to anon';
    execute 'grant select on all tables in schema public to anon';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create policy profiles_select on public.profiles
  for select to authenticated, campusdrive_app
  using (id = public.app_uid() or public.app_shares_tenant(id));

create policy profiles_update on public.profiles
  for update to authenticated, campusdrive_app
  using (id = public.app_uid())
  with check (id = public.app_uid());

-- ---------------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------------
create policy tenants_select on public.tenants
  for select to authenticated, campusdrive_app
  using (public.app_is_member(id));

create policy tenants_insert on public.tenants
  for insert to authenticated, campusdrive_app
  with check (created_by = public.app_uid() and quota_bytes = 15728640);

create policy tenants_update on public.tenants
  for update to authenticated, campusdrive_app
  using (public.app_is_owner(id))
  with check (public.app_is_owner(id));

-- ---------------------------------------------------------------------------
-- tenant_members
-- ---------------------------------------------------------------------------
create policy tenant_members_select on public.tenant_members
  for select to authenticated, campusdrive_app
  using (user_id = public.app_uid() or public.app_is_member(tenant_id));

-- A user may only add themselves as OWNER of a workspace they just created.
-- Joining someone else's workspace goes through app_redeem_invite() (0004).
create policy tenant_members_insert on public.tenant_members
  for insert to authenticated, campusdrive_app
  with check (
    user_id = public.app_uid()
    and role = 'owner'
    and public.app_is_tenant_creator(tenant_id)
  );

-- Owners remove members; members may remove (leave) themselves. Owner rows can
-- never be deleted through the API roles.
create policy tenant_members_delete on public.tenant_members
  for delete to authenticated, campusdrive_app
  using (
    role = 'member'
    and (user_id = public.app_uid() or public.app_is_owner(tenant_id))
  );

-- ---------------------------------------------------------------------------
-- invitations (owners only; ordinary members never see or create them)
-- ---------------------------------------------------------------------------
create policy invitations_select on public.invitations
  for select to authenticated, campusdrive_app
  using (public.app_is_owner(tenant_id));

create policy invitations_insert on public.invitations
  for insert to authenticated, campusdrive_app
  with check (public.app_is_owner(tenant_id) and created_by = public.app_uid());

create policy invitations_update on public.invitations
  for update to authenticated, campusdrive_app
  using (public.app_is_owner(tenant_id))
  with check (public.app_is_owner(tenant_id));

-- ---------------------------------------------------------------------------
-- storage_objects (unique content per tenant, reference counted)
-- ---------------------------------------------------------------------------
create policy storage_objects_select on public.storage_objects
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy storage_objects_insert on public.storage_objects
  for insert to authenticated, campusdrive_app
  with check (public.app_is_member(tenant_id));

create policy storage_objects_update on public.storage_objects
  for update to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id))
  with check (public.app_is_member(tenant_id));

create policy storage_objects_delete on public.storage_objects
  for delete to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

-- ---------------------------------------------------------------------------
-- files (members read/write; only owners delete)
-- ---------------------------------------------------------------------------
create policy files_select on public.files
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy files_insert on public.files
  for insert to authenticated, campusdrive_app
  with check (public.app_is_member(tenant_id) and uploaded_by = public.app_uid());

create policy files_update on public.files
  for update to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id))
  with check (public.app_is_member(tenant_id));

create policy files_delete on public.files
  for delete to authenticated, campusdrive_app
  using (public.app_is_owner(tenant_id));

-- ---------------------------------------------------------------------------
-- file_versions (members read/write; history is pruned by the app on upload)
-- ---------------------------------------------------------------------------
create policy file_versions_select on public.file_versions
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy file_versions_insert on public.file_versions
  for insert to authenticated, campusdrive_app
  with check (public.app_is_member(tenant_id) and uploaded_by = public.app_uid());

create policy file_versions_delete on public.file_versions
  for delete to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

-- ---------------------------------------------------------------------------
-- share_links (members create; creator or owner revokes; never deleted by API)
-- ---------------------------------------------------------------------------
create policy share_links_select on public.share_links
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy share_links_insert on public.share_links
  for insert to authenticated, campusdrive_app
  with check (
    public.app_is_member(tenant_id)
    and created_by = public.app_uid()
    and expires_at <= created_at + interval '10 minutes' -- APP_CONFIG.shareLinkTtlSeconds
  );

create policy share_links_update on public.share_links
  for update to authenticated, campusdrive_app
  using (
    public.app_is_member(tenant_id)
    and (created_by = public.app_uid() or public.app_is_owner(tenant_id))
  )
  with check (
    public.app_is_member(tenant_id)
    and (created_by = public.app_uid() or public.app_is_owner(tenant_id))
    and expires_at <= created_at + interval '10 minutes'
  );

-- ---------------------------------------------------------------------------
-- activity_logs (append-only: no UPDATE or DELETE policy exists)
-- ---------------------------------------------------------------------------
create policy activity_logs_select on public.activity_logs
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy activity_logs_insert on public.activity_logs
  for insert to authenticated, campusdrive_app
  with check (public.app_is_member(tenant_id) and user_id = public.app_uid());

-- ---------------------------------------------------------------------------
-- storage_usage_history (append-only snapshots)
-- ---------------------------------------------------------------------------
create policy usage_history_select on public.storage_usage_history
  for select to authenticated, campusdrive_app
  using (public.app_is_member(tenant_id));

create policy usage_history_insert on public.storage_usage_history
  for insert to authenticated, campusdrive_app
  with check (public.app_is_member(tenant_id));
