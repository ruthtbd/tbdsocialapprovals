-- Pipeline references / "vibes" — inspiration links the team pulls style ideas from.
-- One row per reference; tied to a pipeline. Admin-managed, shared in the
-- public read-only view alongside the calendar.
--
-- Run once in Supabase SQL editor. Safe to re-run.

create table if not exists pipeline_references (
  id          uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references pipelines(id) on delete cascade,
  label       text not null,
  url         text not null,
  category    text,                      -- e.g. 'style', 'resource', 'press'
  notes       text,
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists pipeline_references_pipeline_idx on pipeline_references(pipeline_id);

alter table pipeline_references enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename = 'pipeline_references'
  loop
    execute format('drop policy if exists %I on %I', p.policyname, p.tablename);
  end loop;
end $$;

create policy pipeline_references_admin_all on pipeline_references
  for all to authenticated using (is_admin()) with check (is_admin());

-- Seed the Empire pipeline with the 18 style refs from the Links & Ideas sheet.
-- Idempotent: skips if any refs already exist for this pipeline.
do $$
declare emp_id uuid;
begin
  select id into emp_id from pipelines where slug = 'empire';
  if emp_id is null then return; end if;
  if exists (select 1 from pipeline_references where pipeline_id = emp_id) then return; end if;

  insert into pipeline_references (pipeline_id, label, url, category, position) values
    (emp_id, 'Simple carousel (flick-through intro)',          'https://www.instagram.com/p/DapOWDrDe6R/',                                         'style',  1),
    (emp_id, 'Oasis-style static clips',                        'https://www.instagram.com/p/DRMs73JjCdr/?img_index=3&igsh=enoyeDEzYW5uOWlx',       'style',  2),
    (emp_id, 'Stutter videos',                                  'https://www.instagram.com/p/DbjMh58EUR_/',                                         'style',  3),
    (emp_id, 'Double layered outline',                          'https://www.instagram.com/p/DbkOnEvOMAV/',                                         'style',  4),
    (emp_id, '360 camera cut-downs',                            'https://www.instagram.com/p/Dbjei5UEYXn/',                                         'style',  5),
    (emp_id, 'Acrylic paint overlay',                           'https://www.instagram.com/p/DbJ-uSWDHkd/',                                         'style',  6),
    (emp_id, 'Film recorder look',                              'https://www.instagram.com/p/Dag_ZGpCJpM/',                                         'style',  7),
    (emp_id, 'Link carousel — different lighting',              'https://www.instagram.com/p/DYVmTVsCPXN/',                                         'style',  8),
    (emp_id, 'Enlarge single aspects (guitar etc)',             'https://www.instagram.com/p/DYVLomNlUXc/',                                         'style',  9),
    (emp_id, 'Blurry circle photos',                            'https://www.instagram.com/p/DXZgSp2DMxF/',                                         'style', 10),
    (emp_id, 'Confetti hero shot',                              'https://www.instagram.com/p/DXFbzPEgkFb/',                                         'style', 11),
    (emp_id, 'Scrapbook-style carousel (merch-friendly)',       'https://www.instagram.com/p/Da9sFm3kb3A/',                                         'style', 12),
    (emp_id, 'Venue BTS polaroid carousel',                     'https://www.instagram.com/p/DbJKXexiEA8/',                                         'style', 13),
    (emp_id, 'Quick burst (tour posters over top)',             'https://www.instagram.com/p/DXUez0xsWkJ/',                                         'style', 14),
    (emp_id, 'Fast fisheye zooms',                              'https://www.instagram.com/p/DUpui6hjaWr/',                                         'style', 15),
    (emp_id, 'Zoom-into-lights transition',                     'https://www.instagram.com/p/DXe37TKCbQx/',                                         'style', 16),
    (emp_id, 'B&W edgy recap',                                  'https://www.instagram.com/p/DWCDBm8GXrn/',                                         'style', 17),
    (emp_id, 'Simple slow-motion',                              'https://www.instagram.com/p/CSCqU0WpeNe/',                                         'style', 18);
end $$;
