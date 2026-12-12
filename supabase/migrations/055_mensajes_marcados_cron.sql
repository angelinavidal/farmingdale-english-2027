-- 055 · Cada 2 minutos, si la IA está prendida y hay mensajes por analizar, despierta a la función
-- moderate-messages. SOLO en Supabase (usa pg_cron, pg_net y Vault, como 016 y 020).
-- Reutiliza el código secreto del cron de 016 (familias_cron_secret).

create or replace function familias.kick_moderation() returns void
language plpgsql security definer set search_path = familias, public as $$
begin
  if coalesce((select ai_moderation from familias.settings where id = 1), false)
     and exists (select 1 from familias.moderation_queue where status = 'pending') then
    perform net.http_post(
      url := 'https://pfqzhdmicujfelahnust.supabase.co/functions/v1/moderate-messages',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'familias_cron_secret')),
      body := '{"action":"process"}'::jsonb,
      timeout_milliseconds := 5000);
  end if;
end $$;
revoke execute on function familias.kick_moderation() from public, anon, authenticated;

select cron.schedule('familias-moderacion', '*/2 * * * *', $$select familias.kick_moderation()$$);
