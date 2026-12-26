-- CampusDrive — 0005 private storage bucket
-- Creates (or tightens) the private Supabase Storage bucket used for all files.
-- Safe on plain PostgreSQL: the block is skipped when the `storage` schema does
-- not exist. Only the server (service-role key) reads and writes objects; no
-- storage.objects policies are added, so anon/authenticated cannot list or read
-- anything in this bucket.
--
-- If the SQL role cannot write to storage.buckets (older/newer Supabase
-- variants), the migration still succeeds with a NOTICE: create a PRIVATE
-- bucket named "campusdrive" manually in Storage → Buckets (see docs/DEPLOYMENT.md).

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    begin
      insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values (
        'campusdrive',
        'campusdrive',
        false,
        15728640,
        array[
          'application/pdf',
          'image/png',
          'image/jpeg',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ]
      )
      on conflict (id) do update
        set public = false,
            file_size_limit = excluded.file_size_limit,
            allowed_mime_types = excluded.allowed_mime_types;
    exception when undefined_column then
      -- Older storage schemas may not have the limit columns; a private bucket
      -- with a minimal definition is still correct (the app enforces limits).
      begin
        insert into storage.buckets (id, name, public)
        values ('campusdrive', 'campusdrive', false)
        on conflict (id) do update set public = false;
      exception when others then
        raise notice 'CampusDrive: could not configure the storage bucket automatically (%). Create a PRIVATE bucket named "campusdrive" in Storage → Buckets.', sqlerrm;
      end;
    when others then
      raise notice 'CampusDrive: could not configure the storage bucket automatically (%). Create a PRIVATE bucket named "campusdrive" in Storage → Buckets.', sqlerrm;
    end;
  end if;
end
$$;
