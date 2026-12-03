-- Pipeline viewers — emails allowed to view a shared pipeline. Login-based
-- (magic link) replaces the token-only share link. Admins always have access.
--
-- Run once in Supabase SQL editor. Safe to re-run.

create table if not exists pipeline_viewers (
  id          uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references pipelines(id) on delete cascade,
  email       text not null,
  created_at  timestamptz not null default now()
);

create unique index if not exists pipeline_viewers_unique_idx
  on pipeline_viewers(pipeline_id, lower(email));
create index if not exists pipeline_viewers_email_idx on pipeline_viewers(lower(email));

alter table pipeline_viewers enable row level security;

-- Helper: does the signed-in user's email appear in viewers for this pipeline?
create or replace function public.is_pipeline_viewer(p_id uuid) returns boolean
  language sql stable security definer set search_path = public as $$
    select exists (
      select 1 from pipeline_viewers
      where pipeline_id = p_id
        and lower(email) = lower(auth.jwt() ->> 'email')
    );
  $$;

-- Wipe prior policies so this script is idempotent
do $$
declare p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('pipeline_viewers','pipelines','pipeline_items','pipeline_references')
  loop
    execute format('drop policy if exists %I on %I', p.policyname, p.tablename);
  end loop;
end $$;

-- pipeline_viewers: admins full access; viewer can see their own row
create policy pipeline_viewers_admin_all on pipeline_viewers
  for all to authenticated using (is_admin()) with check (is_admin());

create policy pipeline_viewers_self_select on pipeline_viewers
  for select to authenticated
  using (not is_admin() and lower(email) = lower(auth.jwt() ->> 'email'));

-- pipelines: admins full; viewers can SELECT their own pipelines
create policy pipelines_admin_all on pipelines
  for all to authenticated using (is_admin()) with check (is_admin());

create policy pipelines_viewer_select on pipelines
  for select to authenticated
  using (not is_admin() and is_pipeline_viewer(id));

-- pipeline_items: admins full; viewers SELECT if on the pipeline's viewer list
create policy pipeline_items_admin_all on pipeline_items
  for all to authenticated using (is_admin()) with check (is_admin());

create policy pipeline_items_viewer_select on pipeline_items
  for select to authenticated
  using (not is_admin() and is_pipeline_viewer(pipeline_id));

-- pipeline_references: admins full; viewers SELECT if on the pipeline's viewer list
create policy pipeline_references_admin_all on pipeline_references
  for all to authenticated using (is_admin()) with check (is_admin());

create policy pipeline_references_viewer_select on pipeline_references
  for select to authenticated
  using (not is_admin() and is_pipeline_viewer(pipeline_id));
