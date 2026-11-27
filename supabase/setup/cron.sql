-- Run ONCE in the Supabase SQL editor after deploying the Edge Functions.
-- Calls the scheduler function every 5 minutes (holds, reminders, Meet retries, feedback).
-- 1) Replace the two placeholders, 2) run the whole file.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Secrets live in Supabase Vault, not in this file's history.
select vault.create_secret('https://<PROJECT-REF>.supabase.co/functions/v1/scheduler', 'scheduler_url');
select vault.create_secret('<SAME VALUE AS THE CRON_SECRET FUNCTION SECRET>', 'scheduler_secret');

select cron.schedule(
  'family-doctor-scheduler',
  '*/5 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'scheduler_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'scheduler_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- To check runs:   select * from cron.job_run_details order by start_time desc limit 20;
-- To stop:         select cron.unschedule('family-doctor-scheduler');
