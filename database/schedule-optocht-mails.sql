-- OPTIONAL, activate only after the Edge Function and sender are configured and tested.
-- Add these two secrets in Supabase Vault through the dashboard (do NOT commit values):
--   parade_project_url: project URL
--   parade_cron_secret: the same strong random secret as the function's PARADE_CRON_SECRET.
-- Enable pg_cron and pg_net in the dashboard first. This hourly check only invokes the
-- function when a recipient has been specified AND its 72-hour window is due.
select cron.schedule(
  'bouwlijst-parade-reminder',
  '0 * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'parade_project_url') || '/functions/v1/parade-reminder',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'parade_cron_secret')),
      body := '{}'::jsonb,
      timeout_milliseconds := 5000
    )
    where exists (
      select 1 from public.parade_reminder_config
      where id = 1 and email is not null and next_due_at <= now()
        and (lease_until is null or lease_until < now())
    );
  $$
);

-- To stop the schedule: select cron.unschedule('bouwlijst-parade-reminder');
