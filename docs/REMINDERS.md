# Automatic exam reminders

`send-reminders` emails every approved student the day before their exam (India time) with a hall-ticket link.
Each exam is reminded only once (`reminder_log`). Admins can switch reminders off per exam ("Send reminder emails" in the exam form).

## One-time setup (Supabase SQL editor)

1. Dashboard → Database → Extensions: enable **pg_cron** and **pg_net**.
2. Store the service-role key in Vault (never paste it into a migration or commit it):

```sql
select vault.create_secret('<SERVICE_ROLE_KEY>', 'service_role_key');
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
```

3. Schedule a daily run at 09:00 IST (03:30 UTC):

```sql
select cron.schedule(
  'exam-reminders-daily',
  '30 3 * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body    := '{}'::jsonb
  );
  $$
);
```

Check runs: `select * from cron.job_run_details order by start_time desc limit 5;`
See what was sent: `select * from reminder_log order by sent_at desc;`
Stop: `select cron.unschedule('exam-reminders-daily');`

## Manual send for one exam

Admins can POST `{ "exam_id": "..." }` to `send-reminders` (with their login token). It still sends only once per exam.

Limit: up to 300 emails per exam per run (SMTP providers throttle bulk mail). For larger exams use a bulk email provider.
