-- 052 · Comentarios de Dirección sobre la planificación ("post-it" en cualquier lugar de la hoja).
--
-- Un directivo deja un globito en un punto de la pantalla de planificación (un grado, una unidad,
-- una semana, un día). Lo ven quienes pueden ver esa planificación (los docentes del grado,
-- Dirección y Consulta); cualquiera de ellos puede responder. Lo resuelve Dirección o quien lo escribió.
--
-- page: qué pantalla de la planificación ("Planning|<unidad>|<semana>|<día>", etc.).
-- x: posición horizontal en % del ancho de la hoja; y: en píxeles desde arriba.

create table planificacion.comments (
  id          uuid primary key default gen_random_uuid(),
  department  text not null default 'en' check (department in ('en','es')),
  grade       smallint not null check (grade between 1 and 12),
  page        text not null check (length(page) <= 200),
  x           numeric(6,2) not null default 0 check (x between 0 and 100),
  y           numeric(8,1) not null default 0 check (y >= 0),
  parent_id   uuid references planificacion.comments(id) on delete cascade,
  body        text not null check (length(trim(body)) between 1 and 2000),
  author_name text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index comments_page on planificacion.comments (department, grade, page) where parent_id is null;
create index comments_parent on planificacion.comments (parent_id);

-- Autor, nombre y datos de la respuesta (los toma del comentario original). No se cambia de lugar de hoja.
create or replace function planificacion.comment_guard() returns trigger
language plpgsql security definer set search_path = planificacion, public as $$
declare p planificacion.comments;
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.author_name := (select full_name from public.profiles where id = auth.uid());
    new.resolved_at := null; new.resolved_by := null;
    if new.parent_id is not null then
      select * into p from planificacion.comments where id = new.parent_id;
      if p.id is null or p.parent_id is not null then raise exception 'Solo se responde a un comentario.'; end if;
      new.department := p.department; new.grade := p.grade; new.page := p.page; new.x := p.x; new.y := p.y;
    end if;
  else
    if new.department <> old.department or new.grade <> old.grade or new.page <> old.page
       or new.parent_id is distinct from old.parent_id or new.created_by is distinct from old.created_by
       or new.author_name is distinct from old.author_name then
      raise exception 'Un comentario no cambia de hoja ni de autor.';
    end if;
    if new.body <> old.body and old.created_by is distinct from auth.uid() then
      raise exception 'Solo quien lo escribió puede cambiar el texto.';
    end if;
    if new.resolved_at is distinct from old.resolved_at then
      new.resolved_by := case when new.resolved_at is null then null else auth.uid() end;
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger comment_guard before insert or update on planificacion.comments
  for each row execute function planificacion.comment_guard();

alter table planificacion.comments enable row level security;
revoke all on planificacion.comments from anon, authenticated;
grant select, insert, update, delete on planificacion.comments to authenticated;

create policy comments_select on planificacion.comments for select to authenticated
  using (planificacion.can_view_grade_d(grade, department));
-- Un comentario nuevo lo pone Dirección; responder puede cualquiera que vea esa planificación.
create policy comments_insert on planificacion.comments for insert to authenticated
  with check (planificacion.can_view_grade_d(grade, department)
              and (parent_id is not null or public.is_direccion()));
-- Mover, editar o resolver: Dirección o quien lo escribió.
create policy comments_update on planificacion.comments for update to authenticated
  using (planificacion.can_view_grade_d(grade, department) and (public.is_direccion() or created_by = (select auth.uid())))
  with check (planificacion.can_view_grade_d(grade, department));
create policy comments_delete on planificacion.comments for delete to authenticated
  using (public.is_direccion() or created_by = (select auth.uid()));

create trigger audit after insert or update or delete on planificacion.comments
  for each row execute function public.audit();
