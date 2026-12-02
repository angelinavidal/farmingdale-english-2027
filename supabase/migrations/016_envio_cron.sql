-- Farmingdale – English Assessment & Tracking System 2027
-- 016: programación del envío de informes por mail (SOLO en Supabase: usa pg_cron, pg_net y Vault,
-- que no están en las pruebas locales).
--   · Cada 10 minutos, si hay mails pendientes, llama a la función send-report-emails para mandar una tanda.
--   · Todos los días a las 9 (hora de Argentina) corre auto_monthly(): si el envío automático está activado
--     y es el día elegido en Ajustes, encola los informes aprobados del mes anterior.
--   · La función reconoce al cron por un código secreto guardado en Vault (lo genera esta migración;
--     nadie lo tiene que copiar).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Código secreto del cron (se genera una sola vez).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'familias_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'familias_cron_secret',
                                'Lo usa el cron para llamar a send-report-emails');
  end if;
end $$;

create or replace function familias.cron_secret_ok(p text) returns boolean
language sql stable security definer set search_path = familias, public as $$
  select coalesce(p is not null and p = (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret'), false)
$$;

-- Si hay mails pendientes, despierta a la función.
create or replace function familias.kick_worker() returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if exists (select 1 from familias.email_queue where status = 'pending') then
    perform net.http_post(
      url := 'https://pfqzhdmicujfelahnust.supabase.co/functions/v1/send-report-emails',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret')),
      body := '{"action":"process"}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;

-- La función (con la clave de servicio) toma la cola y registra resultados.
grant usage on schema familias to service_role;
grant select on all tables in schema familias to service_role;
grant execute on function familias.claim_emails(integer), familias.email_result(uuid, boolean, text, text),
  familias.cron_secret_ok(text) to service_role;
revoke execute on function familias.cron_secret_ok(text), familias.kick_worker(), familias.auto_monthly(),
  familias.claim_emails(integer), familias.email_result(uuid, boolean, text, text) from anon, public, authenticated;

select cron.schedule('familias-mail-worker', '*/10 * * * *', $$select familias.kick_worker()$$);
select cron.schedule('familias-mail-monthly', '0 12 * * *', $$select familias.auto_monthly(); select familias.kick_worker()$$);
