-- =============================================================
-- Daily match alert: every 5 minutes from 9:00 to 9:25 am IST, ask the website to send the morning alerts. Each
-- ping handles the firms not done yet today, so many firms are spread over several pings. Run AFTER
-- 16_match_alerts.sql, in Supabase: SQL Editor -> New query.
-- 1. Replace YOUR_SITE with your website address (e.g. https://nexorautomate.netlify.app)
-- 2. Replace PASTE_CRON_SECRET_HERE with the same CRON_SECRET you set in Netlify.
-- Don't commit the file with the real secret in it (save it as match_alerts_cron.local.sql). Safe to run again.
-- =============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'match-alerts';

-- 03:30 to 03:55 UTC = 9:00 to 9:25 am IST (6 pings), every day.
select cron.schedule('match-alerts', '30-55/5 3 * * *', $job$
  select net.http_post(
    url := 'YOUR_SITE/api/clients/daily-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'PASTE_CRON_SECRET_HERE'),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
$job$);
