-- Calls GET /api/cron/sweep every 5 minutes from Supabase, so expired voice
-- notes and deleted photos leave Storage on time. Vercel Hobby runs cron only
-- once a day (vercel.json keeps that as a fallback); Vercel Pro could run it
-- every 5 minutes instead, and then this script isn't needed.
--
-- NOT a migration: it holds your domain and a secret. Run it once by hand in
-- the Supabase SQL editor after replacing the two <...> values.
-- Needs the pg_cron and pg_net extensions (Database > Extensions).

-- The same value as CRON_SECRET in the host. Stored encrypted in Vault, never in the job text.
select vault.create_secret('<CRON_SECRET>', 'lowkey_cron_secret');

select cron.schedule('lowkey-sweep-files', '*/5 * * * *', $job$
  select net.http_get(
    url := 'https://<your-domain>/api/cron/sweep',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lowkey_cron_secret')),
    timeout_milliseconds := 20000)
$job$);

-- Check it runs (status 200 and {"ok":true,...}):
--   select status_code, content from net._http_response order by created desc limit 5;
-- Stop it:
--   select cron.unschedule('lowkey-sweep-files');
