-- Farmingdale – English Assessment & Tracking System 2027
-- 018: programación de las invitaciones al portal de familias (SOLO en Supabase; requiere 016 aplicada:
-- usa pg_cron, pg_net y el código secreto del cron guardado en Vault).
--   · Cada 10 minutos, si hay invitaciones pendientes, llama a la función family-invites.

create or replace function familias.kick_invites() returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if exists (select 1 from familias.invites where status = 'pending') then
    perform net.http_post(
      url := 'https://pfqzhdmicujfelahnust.supabase.co/functions/v1/family-invites',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret')),
      body := '{"action":"process"}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;

grant select on all tables in schema familias to service_role;
grant execute on function familias.claim_invites(integer), familias.invite_result(uuid, boolean, uuid, text, boolean) to service_role;
revoke execute on function familias.kick_invites(), familias.claim_invites(integer),
  familias.invite_result(uuid, boolean, uuid, text, boolean) from anon, public, authenticated;

select cron.schedule('familias-invites', '5-59/10 * * * *', $$select familias.kick_invites()$$);
