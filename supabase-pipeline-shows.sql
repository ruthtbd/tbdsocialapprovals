-- Add Empire 2027 show-date markers to the pipeline without disturbing existing items.
-- Idempotent: skips rows with the same title+date already present.

do $$
declare emp_id uuid;
begin
  select id into emp_id from pipelines where slug = 'empire';
  if emp_id is null then raise notice 'Empire pipeline not found — run supabase-pipeline.sql first'; return; end if;

  insert into pipeline_items (pipeline_id, title, status, post_date, platform, owner, notes)
  select emp_id, s.title, 'brief', s.d::date, '{}'::text[], 'Pete', 'Show date marker.'
  from (values
    ('🎤 SHOW · Spark Arena — Auckland, NZ',             '2027-02-19'),
    ('🎤 SHOW · Riverstage — Brisbane, AUS',             '2027-02-21'),
    ('🎤 SHOW · Afterpay — Sydney, AUS',                 '2027-02-25'),
    ('🎤 SHOW · Sidney Meyer Music Bowl — Melbourne, AUS','2027-02-27'),
    ('🎤 SHOW · AEC Arena — Adelaide, AUS',              '2027-03-02'),
    ('🎤 SHOW · RAC Arena — Perth, AUS',                 '2027-03-06'),
    ('🎤 SHOW · Tecate Pal Norte — Monterrey, MX',       '2027-03-28'),
    ('🎤 SHOW · Coachella (W1) — Indio, CA',             '2027-04-11'),
    ('🎤 SHOW · Coachella (W2) — Indio, CA',             '2027-04-18'),
    ('🎤 SHOW · Sand In My Boots — Gulf Shores, AL',     '2027-05-23')
  ) as s(title, d)
  where not exists (
    select 1 from pipeline_items pi
    where pi.pipeline_id = emp_id and pi.title = s.title and pi.post_date = s.d::date
  );
end $$;
