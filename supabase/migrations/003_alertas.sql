-- 003: Alertas para Dirección cuando una nota trimestral es 6 o menos.
-- La alerta sale de los datos (no hay que "crearla"): toda nota trimestral <= 6 de un alumno activo.
-- Dirección la marca como vista; si después la nota cambia y sigue <= 6, vuelve a quedar pendiente.

create table public.alert_reviews (
  student_id     uuid not null references public.students(id),
  subject_id     text not null references public.subjects(id),
  term           smallint not null check (term between 1 and 3),
  reviewed_score numeric(4,2),                 -- la nota que estaba cuando se marcó como vista
  reviewed_by    uuid references auth.users(id) default auth.uid(),
  reviewed_at    timestamptz not null default now(),
  primary key (student_id, subject_id, term)
);

-- Quién y cuándo lo marca no se puede falsificar.
create or replace function public.stamp_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.reviewed_by := auth.uid();
  new.reviewed_at := now();
  return new;
end $$;
create trigger stamp before insert or update on public.alert_reviews
  for each row execute function public.stamp_review();

alter table public.alert_reviews enable row level security;
create policy reviews_dir on public.alert_reviews for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());
grant select, insert, update, delete on public.alert_reviews to authenticated;

create view public.low_grade_alerts with (security_invoker = true) as
select tg.student_id, s.full_name, s.course_id, tg.subject_id, tg.term, tg.score, tg.observation,
       tg.updated_at, p.email as updated_by_email,
       r.reviewed_at, rp.email as reviewed_by_email,
       (r.student_id is null or r.reviewed_score is distinct from tg.score) as pending
from public.term_grades tg
join public.students s on s.id = tg.student_id and s.active
left join public.profiles p on p.id = tg.updated_by
left join public.alert_reviews r
  on r.student_id = tg.student_id and r.subject_id = tg.subject_id and r.term = tg.term
left join public.profiles rp on rp.id = r.reviewed_by
where tg.score <= 6 and public.is_direccion();

-- Solo Dirección ve alertas (el resto recibe la vista vacía).
revoke all on public.low_grade_alerts from anon;
grant select on public.low_grade_alerts to authenticated;
