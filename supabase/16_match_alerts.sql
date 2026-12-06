-- =============================================================
-- Daily match alert: every morning each firm gets one message with its new matches (a listing that fits a
-- client's requirement) and the follow-ups due today (features/clients/alerts.js). Email first; WhatsApp once a
-- Meta template is approved. On by default; the firm switches it off or picks another address in Firm profile.
-- Run once in Supabase: SQL Editor -> New query -> Run. Safe to run again. Needs 15_clients.sql.
-- Then run supabase/cron/match_alerts_cron.sql (the morning schedule).
-- =============================================================

alter table public.firms add column if not exists match_alerts_enabled boolean not null default true;
alter table public.firms add column if not exists match_alert_email text not null default '';  -- empty = the firm's email
alter table public.firms add column if not exists match_alert_sent_on date;                     -- last morning handled (IST)
