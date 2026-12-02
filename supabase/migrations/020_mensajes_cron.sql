-- Farmingdale – English Assessment & Tracking System 2027
-- 020: programación de los avisos de mensajes y eventos (SOLO en Supabase; requiere 016 aplicada).
--   · Cada 10 minutos: los mensajes programados que llegaron a su hora se publican y se avisa a quienes corresponde;
--     si hay mails o avisos pendientes, se despierta a send-report-emails.
--   · Todos los días a las 9 (hora de Argentina): recordatorio de los eventos del día siguiente.

-- La función de mails ahora también manda los avisos.
create or replace function familias.kick_worker() returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if exists (select 1 from familias.email_queue where status = 'pending')
     or exists (select 1 from familias.notifications where status = 'pending') then
    perform net.http_post(
      url := 'https://pfqzhdmicujfelahnust.supabase.co/functions/v1/send-report-emails',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret')),
      body := '{"action":"process"}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;

grant select on all tables in schema familias to service_role;
grant execute on function familias.claim_notifications(integer), familias.notification_result(uuid, boolean, text) to service_role;
revoke execute on function familias.kick_worker(), familias.enqueue_due(), familias.enqueue_event_reminders(),
  familias.claim_notifications(integer), familias.notification_result(uuid, boolean, text) from anon, public, authenticated;

-- Mismos nombres que en 016: cron.schedule con un nombre existente reemplaza el trabajo.
select cron.schedule('familias-mail-worker', '*/10 * * * *', $$select familias.enqueue_due(); select familias.kick_worker()$$);
select cron.schedule('familias-mail-monthly', '0 12 * * *',
  $$select familias.auto_monthly(); select familias.enqueue_event_reminders(); select familias.kick_worker()$$);
