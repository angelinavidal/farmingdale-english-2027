-- Farmingdale – English Assessment & Tracking System 2027
-- 015: envío de los informes mensuales por mail a los padres y tutores (esquema "familias").
--
-- Cómo funciona:
--   · Solo se envían informes APROBADOS por Dirección, a los tutores con "Recibe informes" y email.
--   · Enviar = poner en una cola (email_queue). La función send-report-emails manda la cola de a tandas,
--     respetando el límite diario del proveedor (Ajustes) y reintentando hasta 3 veces si falla.
--   · Manual: Dirección o Preceptoría encolan un informe, un curso o el mes completo (queue_reports / queue_month).
--     Un informe ya enviado a un email no se vuelve a mandar salvo que se pida "Reenviar".
--   · Automático por mes (opcional, apagado al inicio): el día elegido se encolan los aprobados del mes anterior
--     (auto_monthly, la llama el cron de 016).
--   · Al enviarse el primer mail de un informe, el informe queda marcado como entregado.
--   · Las direcciones de mail solo las ven Dirección y Preceptoría (las docentes no ven la cola).
-- 016_envio_cron.sql (solo en Supabase) programa el cron y da permisos a la función.

-- ============================================================
-- Ajustes del envío
-- ============================================================
alter table familias.settings
  add column mail_from_name text not null default 'Farmingdale College' check (length(trim(mail_from_name)) between 1 and 80),
  add column mail_reply_to  text check (mail_reply_to ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column auto_send      boolean not null default false,
  add column auto_send_day  smallint not null default 5 check (auto_send_day between 1 and 28),
  add column daily_limit    integer not null default 280 check (daily_limit between 1 and 5000),
  -- Interruptor general del envío por mail (informes y avisos). Arranca apagado: se prende cuando el proveedor
  -- de mail está configurado (etapa 2). Apagado, no se encolan avisos y la pantalla oculta los botones de mail.
  add column mail_enabled   boolean not null default false;

-- ============================================================
-- Cola de mails
-- ============================================================
create table familias.email_queue (
  id          uuid primary key default gen_random_uuid(),
  report_id   uuid not null references familias.monthly_reports(id) on delete cascade,
  guardian_id uuid references familias.guardians(id) on delete set null,
  to_name     text,
  email       text not null,
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
  attempts    smallint not null default 0,
  last_error  text check (length(last_error) <= 500),
  provider_id text,
  queued_by   uuid references auth.users(id),                 -- null = envío automático del mes
  queued_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index email_queue_report on familias.email_queue (report_id);
create index email_queue_pending on familias.email_queue (queued_at) where status in ('pending','sending');
create unique index email_queue_one_pending on familias.email_queue (report_id, lower(email)) where status in ('pending','sending');

alter table familias.email_queue enable row level security;
create policy mailq_select on familias.email_queue for select to authenticated using (familias.is_staff());
revoke all on familias.email_queue from anon, public;
grant select on familias.email_queue to authenticated;   -- se escribe solo con las funciones de abajo


-- ============================================================
-- Encolar
-- ============================================================
-- Destinatarios de un informe: tutores de las familias del alumno con "Recibe informes" y email (sin repetir email).
create or replace function familias.report_recipients(p_student uuid)
returns table (guardian_id uuid, to_name text, email text)
language sql stable security definer set search_path = familias, public as $$
  select distinct on (lower(g.email)) g.id, g.first_name || ' ' || g.last_name, lower(g.email)
  from familias.family_students fs
  join familias.guardians g on g.family_id = fs.family_id
  where fs.student_id = p_student and g.receives_reports and g.email is not null
  order by lower(g.email), g.created_at
$$;

-- Pone en la cola los informes dados. Solo Dirección o Preceptoría (o el cron, sin usuario).
-- p_resend = true vuelve a mandar aunque ya se haya enviado a ese email.
create or replace function familias.queue_reports(p_report_ids uuid[], p_resend boolean default false) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare
  rep familias.monthly_reports; rc record; v_name text;
  n_q int := 0; n_sent int := 0; n_pend int := 0; n_notapp int := 0; no_rcpt text[] := '{}';
  any_rcpt boolean;
begin
  if auth.uid() is not null and not familias.is_staff() then
    raise exception 'Solo Dirección o Preceptoría pueden enviar informes por mail.';
  end if;
  for rep in select * from familias.monthly_reports where id = any(coalesce(p_report_ids, '{}')) loop
    if rep.status <> 'Approved' then n_notapp := n_notapp + 1; continue; end if;
    any_rcpt := false;
    for rc in select * from familias.report_recipients(rep.student_id) loop
      any_rcpt := true;
      if exists (select 1 from familias.email_queue q where q.report_id = rep.id and lower(q.email) = rc.email and q.status in ('pending','sending')) then
        n_pend := n_pend + 1;
      elsif not p_resend and exists (select 1 from familias.email_queue q where q.report_id = rep.id and lower(q.email) = rc.email and q.status = 'sent') then
        n_sent := n_sent + 1;
      else
        insert into familias.email_queue (report_id, guardian_id, to_name, email, queued_by)
        values (rep.id, rc.guardian_id, rc.to_name, rc.email, auth.uid());
        n_q := n_q + 1;
      end if;
    end loop;
    if not any_rcpt then
      select full_name into v_name from public.students where id = rep.student_id;
      no_rcpt := no_rcpt || v_name;
    end if;
  end loop;
  return jsonb_build_object('queued', n_q, 'already_sent', n_sent, 'already_pending', n_pend,
                            'not_approved', n_notapp, 'no_recipients', to_jsonb(no_rcpt));
end $$;

-- Todos los informes aprobados de un mes (de un curso o de todos).
create or replace function familias.queue_month(p_month date, p_course text default null, p_resend boolean default false) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
begin
  return familias.queue_reports(array(
    select r.id from familias.monthly_reports r join public.students s on s.id = r.student_id
    where r.month = date_trunc('month', p_month)::date and r.status = 'Approved' and s.active
      and (p_course is null or s.course_id = p_course)), p_resend);
end $$;

-- Cancela mails que todavía no salieron.
create or replace function familias.cancel_emails(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  update familias.email_queue set status = 'cancelled', updated_at = now()
   where id = any(p_ids) and status in ('pending','failed');
  get diagnostics n = row_count;
  return n;
end $$;

-- Vuelve a poner en la cola los que fallaron.
create or replace function familias.retry_emails(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  update familias.email_queue q set status = 'pending', attempts = 0, last_error = null, updated_at = now()
   where q.id = any(p_ids) and q.status = 'failed'
     and not exists (select 1 from familias.email_queue o where o.report_id = q.report_id and lower(o.email) = lower(q.email)
                     and o.status in ('pending','sending'));
  get diagnostics n = row_count;
  return n;
end $$;

-- Envío automático del mes (la llama el cron todos los días; solo actúa el día elegido).
create or replace function familias.auto_monthly() returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select * into cfg from familias.settings where id = 1;
  if not cfg.auto_send or extract(day from hoy) <> cfg.auto_send_day then
    return jsonb_build_object('skipped', true);
  end if;
  return familias.queue_month((date_trunc('month', hoy) - interval '1 month')::date);
end $$;

-- ============================================================
-- Para la función send-report-emails (solo con la clave de servicio)
-- ============================================================
-- Toma hasta p_limit mails pendientes sin pasar el límite diario y los marca "sending".
-- Devuelve todo lo necesario para armar cada mail.
create or replace function familias.claim_emails(p_limit integer default 40) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; room int; res jsonb;
begin
  select * into cfg from familias.settings where id = 1;
  -- Los que quedaron "sending" más de 15 minutos (la función se cortó) vuelven a la cola.
  update familias.email_queue set status = 'pending', updated_at = now()
   where status = 'sending' and updated_at < now() - interval '15 minutes';
  room := greatest(0, cfg.daily_limit - (select count(*) from familias.email_queue
                                          where status = 'sent' and sent_at > now() - interval '24 hours')::int);
  -- Un informe que dejó de estar aprobado no se manda.
  update familias.email_queue q set status = 'cancelled', last_error = 'El informe dejó de estar aprobado', updated_at = now()
   from familias.monthly_reports r
   where r.id = q.report_id and q.status = 'pending' and r.status <> 'Approved';
  with picked as (
    select id from familias.email_queue where status = 'pending'
    order by queued_at limit least(greatest(p_limit, 0), room) for update skip locked
  ), upd as (
    update familias.email_queue q set status = 'sending', attempts = q.attempts + 1, updated_at = now()
    from picked where q.id = picked.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'to_name', u.to_name, 'attempts', u.attempts,
      'report', jsonb_build_object('id', r.id, 'month', r.month, 'comment', r.comment, 'snapshot', r.snapshot,
                                   'reviewed_at', r.reviewed_at))), '[]'::jsonb)
    into res
  from upd u join familias.monthly_reports r on r.id = u.report_id;
  return jsonb_build_object('emails', res, 'room', room,
    'settings', jsonb_build_object('from_name', cfg.mail_from_name, 'reply_to', cfg.mail_reply_to));
end $$;

-- Resultado de un envío. Si falla 3 veces queda "failed". El primer envío marca el informe como entregado.
create or replace function familias.email_result(p_id uuid, p_ok boolean, p_error text default null, p_provider_id text default null) returns void
language plpgsql security definer set search_path = familias, public as $$
declare q familias.email_queue;
begin
  select * into q from familias.email_queue where id = p_id;
  if q.id is null then return; end if;
  if p_ok then
    update familias.email_queue set status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = null, updated_at = now()
     where id = p_id;
    update familias.monthly_reports set delivered_at = now() where id = q.report_id and delivered_at is null and status = 'Approved';
  else
    update familias.email_queue set status = case when attempts >= 3 then 'failed' else 'pending' end,
           last_error = left(coalesce(p_error, 'Error desconocido'), 500), updated_at = now()
     where id = p_id;
  end if;
end $$;

-- Una prueba: el informe dado, para mandárselo a quien pide (sin cola). Solo Dirección o Preceptoría.
create or replace function familias.test_email_data(p_report uuid) returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare r familias.monthly_reports; cfg familias.settings;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  select * into r from familias.monthly_reports where id = p_report;
  if r.id is null or r.status <> 'Approved' then raise exception 'Solo se envían informes aprobados.'; end if;
  select * into cfg from familias.settings where id = 1;
  return jsonb_build_object('report', jsonb_build_object('id', r.id, 'month', r.month, 'comment', r.comment, 'snapshot', r.snapshot, 'reviewed_at', r.reviewed_at),
    'settings', jsonb_build_object('from_name', cfg.mail_from_name, 'reply_to', cfg.mail_reply_to));
end $$;

-- ============================================================
-- El envío automático (sin usuario) puede marcar el informe como entregado.
-- Igual que 014 más la primera condición: sin usuario = proceso del servidor (los usuarios anónimos no tienen
-- permiso sobre la tabla, así que solo llega acá la clave de servicio o el cron).
-- ============================================================
create or replace function familias.report_guard() returns trigger
language plpgsql security definer set search_path = familias, public as $$
declare
  dir boolean := public.is_direccion();
  teacher boolean := public.can_edit_course(public.student_course(new.student_id));
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and (new.student_id <> old.student_id or new.month <> old.month) then
    raise exception 'Un informe no puede cambiar de alumno ni de mes.';
  end if;

  if dir then
    if tg_op = 'INSERT' or new.status is distinct from old.status or new.review_comment is distinct from old.review_comment then
      if new.status in ('Approved', 'Changes requested') then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
    else
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    end if;
    if new.status = 'Approved' and (tg_op = 'INSERT' or old.status <> 'Approved') then
      new.snapshot := familias._report_data(new.student_id, new.month);
      new.delivered_by := null; new.delivered_at := null;
    elsif new.status <> 'Approved' then
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.snapshot := old.snapshot;
    end if;
  elsif teacher then
    if tg_op = 'INSERT' then
      if new.status not in ('Draft', 'Under review') then new.status := 'Draft'; end if;
      new.review_comment := null; new.reviewed_by := null; new.reviewed_at := null;
      new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
    else
      new.review_comment := old.review_comment; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      new.snapshot := old.snapshot; new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
      if new.status is distinct from old.status
         and not (new.status = 'Under review' and old.status in ('Draft', 'Changes requested'))
         and not (new.status = 'Draft' and old.status = 'Under review') then
        raise exception 'Solo Dirección aprueba u observa informes.';
      end if;
      if old.status = 'Approved' and new.comment is distinct from old.comment then
        new.status := 'Under review'; new.snapshot := null; new.delivered_by := null; new.delivered_at := null;
      end if;
    end if;
  elsif public.is_preceptoria() and tg_op = 'UPDATE' then
    if new.comment is distinct from old.comment or new.status is distinct from old.status
       or new.review_comment is distinct from old.review_comment or new.snapshot is distinct from old.snapshot then
      raise exception 'Preceptoría solo puede marcar informes como entregados.';
    end if;
    if old.status <> 'Approved' then raise exception 'Solo se entregan informes aprobados por Dirección.'; end if;
    new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
    if new.delivered_at is not null and old.delivered_at is null then
      new.delivered_by := auth.uid(); new.delivered_at := now();
    elsif new.delivered_at is null then
      new.delivered_by := null;
    else
      new.delivered_by := old.delivered_by; new.delivered_at := old.delivered_at;
    end if;
  else
    raise exception 'No tenés permiso para modificar este informe.';
  end if;
  return new;
end $$;

create trigger audit after insert or update or delete on familias.email_queue for each row execute function public.audit();

-- Permisos: los usuarios solo encolan, cancelan y reintentan. Tomar la cola y registrar resultados es del servidor.
revoke execute on all functions in schema familias from anon, public, authenticated;
grant execute on function familias.is_staff(), familias.can_view_student(uuid), familias.weight(text),
  familias.course_contacts(text), familias.import_guardians(jsonb, boolean), familias.report_data(uuid, date),
  familias.norm(text), familias.yes(text, boolean),
  familias.queue_reports(uuid[], boolean), familias.queue_month(date, text, boolean),
  familias.cancel_emails(uuid[]), familias.retry_emails(uuid[]), familias.test_email_data(uuid) to authenticated;
