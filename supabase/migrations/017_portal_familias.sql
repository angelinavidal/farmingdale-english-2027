-- Farmingdale – English Assessment & Tracking System 2027
-- 017: portal de familias (paso 1 del reemplazo de Fidu, ver Familias/BORRADOR_v2_comunicacion.md).
--
--   · Rol nuevo "familia": un padre o tutor con cuenta. Ve SOLO a sus hijos (los alumnos de las familias
--     donde figura como tutor): datos básicos, asistencia, informes mensuales aprobados (sin la observación
--     interna de Dirección) y los días sin clase. No ve notas sueltas, planificación ni datos de otras familias.
--   · Cuenta vinculada al tutor: familias.guardians.user_id. Si el mismo email está en varios tutores
--     (padre con hijos en dos familias), todos quedan vinculados a la misma cuenta.
--   · Invitaciones en cola (familias.invites): Dirección o Preceptoría invitan a un tutor, un curso o todos.
--     La función family-invites las manda de a tandas sin pasar el límite por hora del mail del login.
--     Un email que ya es de un usuario del colegio (docente, Dirección…) no se usa para una cuenta de familia.
-- 018_portal_cron.sql (solo en Supabase) programa el cron y da permisos a la función.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('direccion','docente','consulta','impresion','preceptoria','familia'));

alter table familias.guardians add column user_id uuid references auth.users(id) on delete set null;
create index guardians_user on familias.guardians (user_id);

alter table familias.settings
  add column invite_hourly_limit integer not null default 25 check (invite_hourly_limit between 1 and 1000);

-- ============================================================
-- Quién es la familia y qué alumnos ve
-- ============================================================
create or replace function familias.my_students() returns setof uuid
language sql stable security definer set search_path = familias, public as $$
  select distinct fs.student_id
  from familias.guardians g
  join familias.family_students fs on fs.family_id = g.family_id
  where g.user_id = auth.uid() and coalesce(public.my_role() = 'familia', false)
$$;

create or replace function familias.my_courses() returns setof text
language sql stable security definer set search_path = familias, public as $$
  select distinct s.course_id from public.students s where s.id in (select familias.my_students())
$$;

create policy students_select_familia on public.students for select to authenticated
  using (id in (select familias.my_students()));
create policy courses_select_familia on public.courses for select to authenticated
  using (id in (select familias.my_courses()));
create policy att_select_familia on familias.attendance for select to authenticated
  using (student_id in (select familias.my_students()));

-- Inicio de la familia: sus datos y los de cada hijo (faltas del mes y del año, informes aprobados).
create or replace function familias.my_home() returns jsonb
language plpgsql stable security definer set search_path = familias, public as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  m0 date := date_trunc('month', hoy)::date; y0 date := date_trunc('year', hoy)::date;
  cfg familias.settings; res jsonb;
begin
  if not coalesce(public.my_role() = 'familia', false) then raise exception 'Solo para familias.'; end if;
  select * into cfg from familias.settings where id = 1;
  select jsonb_build_object(
    'guardians', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.first_name || ' ' || g.last_name, 'relation', g.relation,
        'family', f.name, 'email', g.email, 'phone', g.phone) order by f.name)
      from familias.guardians g join familias.families f on f.id = g.family_id where g.user_id = auth.uid()), '[]'::jsonb),
    'settings', jsonb_build_object('yearly_limit', cfg.yearly_limit, 'warn_pct', cfg.warn_pct,
                                   'late_weight', cfg.late_weight, 'early_weight', cfg.early_weight),
    'today', hoy,
    'children', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'full_name', s.full_name, 'first_name', s.first_name, 'course_id', s.course_id,
        'course', (select name from public.courses where id = s.course_id),
        'month_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= m0 and date <= hoy),
        'month_absent', (select count(*) from familias.attendance where student_id = s.id and date >= m0 and date <= hoy and status = 'absent'),
        'year_total', (select coalesce(sum(familias.weight(status)), 0) from familias.attendance where student_id = s.id and date >= y0 and date <= hoy),
        'reports', coalesce((select jsonb_agg(r.month order by r.month desc) from familias.monthly_reports r
                             where r.student_id = s.id and r.status = 'Approved'), '[]'::jsonb))
        order by s.last_name, s.first_name)
      from public.students s where s.active and s.id in (select familias.my_students())), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- Informes aprobados de un hijo (sin la observación interna de Dirección ni quién lo revisó).
create or replace function familias.my_reports(p_student uuid)
returns table (id uuid, month date, comment text, snapshot jsonb, reviewed_at timestamptz)
language sql stable security definer set search_path = familias, public as $$
  select r.id, r.month, r.comment, r.snapshot, r.reviewed_at
  from familias.monthly_reports r
  where r.student_id = p_student and r.status = 'Approved'
    and p_student in (select familias.my_students())
  order by r.month desc
$$;

-- ============================================================
-- Invitaciones
-- ============================================================
create table familias.invites (
  id          uuid primary key default gen_random_uuid(),
  guardian_id uuid not null references familias.guardians(id) on delete cascade,
  email       text not null,
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
  attempts    smallint not null default 0,
  last_error  text check (length(last_error) <= 500),
  queued_by   uuid references auth.users(id),
  queued_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index invites_guardian on familias.invites (guardian_id);
create unique index invites_one_pending on familias.invites (lower(email)) where status in ('pending','sending');
alter table familias.invites enable row level security;
create policy invites_select on familias.invites for select to authenticated using (familias.is_staff());
revoke all on familias.invites from anon, public;
grant select on familias.invites to authenticated;
create trigger audit after insert or update or delete on familias.invites for each row execute function public.audit();

-- Invita a los tutores dados (con email). p_resend = true vuelve a mandar el acceso aunque ya tengan cuenta.
create or replace function familias.queue_invites(p_guardian_ids uuid[], p_resend boolean default false) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare g familias.guardians; n_q int := 0; n_noemail int := 0; n_has int := 0; n_pend int := 0;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría invitan familias.'; end if;
  for g in select * from familias.guardians where id = any(coalesce(p_guardian_ids, '{}')) loop
    if g.email is null then n_noemail := n_noemail + 1;
    elsif g.user_id is not null and not p_resend then n_has := n_has + 1;
    elsif exists (select 1 from familias.invites i where lower(i.email) = lower(g.email) and i.status in ('pending','sending')) then n_pend := n_pend + 1;
    else
      insert into familias.invites (guardian_id, email, queued_by) values (g.id, lower(g.email), auth.uid());
      n_q := n_q + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', n_q, 'no_email', n_noemail, 'already_active', n_has, 'already_pending', n_pend);
end $$;

create or replace function familias.cancel_invites(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  update familias.invites set status = 'cancelled', updated_at = now() where id = any(p_ids) and status in ('pending','failed');
  get diagnostics n = row_count; return n;
end $$;

create or replace function familias.retry_invites(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = familias, public as $$
declare n int;
begin
  if not familias.is_staff() then raise exception 'Solo Dirección o Preceptoría.'; end if;
  update familias.invites i set status = 'pending', attempts = 0, last_error = null, updated_at = now()
   where i.id = any(p_ids) and i.status = 'failed'
     and not exists (select 1 from familias.invites o where lower(o.email) = lower(i.email) and o.status in ('pending','sending'));
  get diagnostics n = row_count; return n;
end $$;

-- Estado de acceso de los tutores (para las pantallas del colegio). p_guardian_ids null = todos.
create or replace function familias.guardian_access(p_guardian_ids uuid[] default null)
returns table (guardian_id uuid, user_id uuid, last_sign_in_at timestamptz, invite_status text, invite_at timestamptz, invite_error text)
language sql stable security definer set search_path = familias, public as $$
  select g.id, g.user_id, u.last_sign_in_at, i.status, coalesce(i.sent_at, i.queued_at), i.last_error
  from familias.guardians g
  left join auth.users u on u.id = g.user_id
  left join lateral (select * from familias.invites x where x.guardian_id = g.id order by x.queued_at desc limit 1) i on true
  where familias.is_staff() and (p_guardian_ids is null or g.id = any(p_guardian_ids))
$$;

-- ---------- Para la función family-invites (solo con la clave de servicio) ----------
create or replace function familias.claim_invites(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path = familias, public as $$
declare cfg familias.settings; room int; res jsonb;
begin
  select * into cfg from familias.settings where id = 1;
  update familias.invites set status = 'pending', updated_at = now()
   where status = 'sending' and updated_at < now() - interval '15 minutes';
  room := greatest(0, cfg.invite_hourly_limit - (select count(*) from familias.invites
                                                  where status = 'sent' and sent_at > now() - interval '1 hour')::int);
  with picked as (
    select id from familias.invites where status = 'pending' order by queued_at
    limit least(greatest(p_limit, 0), room) for update skip locked
  ), upd as (
    update familias.invites i set status = 'sending', attempts = i.attempts + 1, updated_at = now()
    from picked where i.id = picked.id returning i.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'attempts', u.attempts,
      'name', g.first_name || ' ' || g.last_name,
      'profile_role', (select p.role from public.profiles p where lower(p.email) = lower(u.email) limit 1),
      'user_id', (select p.id from public.profiles p where lower(p.email) = lower(u.email) limit 1))), '[]'::jsonb)
    into res
  from upd u join familias.guardians g on g.id = u.guardian_id;
  return jsonb_build_object('invites', res, 'room', room);
end $$;

-- Resultado: si salió bien, vincula todos los tutores con ese email a la cuenta y la habilita como familia
-- (sin tocar cuentas del colegio). p_final = true marca el error como definitivo (no se reintenta).
create or replace function familias.invite_result(p_id uuid, p_ok boolean, p_user_id uuid default null,
                                                  p_error text default null, p_final boolean default false) returns void
language plpgsql security definer set search_path = familias, public as $$
declare i familias.invites; r text;
begin
  select * into i from familias.invites where id = p_id;
  if i.id is null then return; end if;
  if p_ok then
    select role into r from public.profiles where id = p_user_id;
    if r is not null and r <> 'familia' then
      update familias.invites set status = 'failed', last_error = 'Ese email ya es de un usuario del colegio: usá otro email para la familia.', updated_at = now() where id = p_id;
      return;
    end if;
    insert into public.profiles (id, email, full_name, role, active)
      select p_user_id, i.email, (select first_name || ' ' || last_name from familias.guardians where id = i.guardian_id), 'familia', true
    on conflict (id) do update set role = 'familia', active = true,
      full_name = coalesce(public.profiles.full_name, excluded.full_name);
    update familias.guardians set user_id = p_user_id where lower(email) = lower(i.email) and (user_id is null or user_id = p_user_id);
    update familias.invites set status = 'sent', sent_at = now(), last_error = null, updated_at = now() where id = p_id;
  else
    update familias.invites set status = case when p_final or attempts >= 3 then 'failed' else 'pending' end,
           last_error = left(coalesce(p_error, 'Error desconocido'), 500), updated_at = now() where id = p_id;
  end if;
end $$;

-- ============================================================
-- Permisos de funciones
-- ============================================================
revoke execute on all functions in schema familias from anon, public, authenticated;
grant execute on function familias.is_staff(), familias.can_view_student(uuid), familias.weight(text),
  familias.course_contacts(text), familias.import_guardians(jsonb, boolean), familias.report_data(uuid, date),
  familias.norm(text), familias.yes(text, boolean),
  familias.queue_reports(uuid[], boolean), familias.queue_month(date, text, boolean),
  familias.cancel_emails(uuid[]), familias.retry_emails(uuid[]), familias.test_email_data(uuid),
  familias.my_students(), familias.my_courses(), familias.my_home(), familias.my_reports(uuid),
  familias.queue_invites(uuid[], boolean), familias.cancel_invites(uuid[]), familias.retry_invites(uuid[]),
  familias.guardian_access(uuid[]) to authenticated;
