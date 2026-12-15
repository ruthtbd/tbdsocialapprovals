-- Adds a per-post scheduled time + reminder-sent tracking so /api/send-post-reminders
-- can email Ruth at the moment a post is meant to go out.
-- Run this once in the Supabase SQL editor.

alter table posts add column if not exists scheduled_time text;     -- 'HH:MM' local Sydney time
alter table posts add column if not exists reminder_sent_at timestamp with time zone;

-- Helper index: the cron job queries by (scheduled_date, status) on every tick.
create index if not exists posts_reminder_lookup_idx
  on posts (scheduled_date, status)
  where deleted_at is null and reminder_sent_at is null;

-- RLS: nobody outside the service role writes reminder_sent_at (cron does).
-- scheduled_time is writable by admins and viewers who already edit posts.
