-- 074 · Horarios del colegio (diseño en Horarios/schema.sql, adaptado a la base que ya existe).
--
-- Qué cambia respecto del borrador de Horarios/schema.sql:
--   * Cursos = public.courses (id texto 'J1A'…); nivel = courses.stage (jardin / primaria / secundaria).
--   * Ciclo lectivo = un año (int). La app usa el de Ajustes (familias.settings.school_year).
--   * Docentes = hor_docentes, vinculados opcionalmente a un usuario (profiles) para que cada uno
--     vea su horario y cargue su disponibilidad. Puede haber docentes sin usuario.
--   * Tablas en public con prefijo hor_ (no hace falta exponer otro esquema en la API).
--   * Los choques de docente se controlan por HORA (no por n° de módulo), porque Primaria y Secundaria
--     pueden tener campanas distintas. Los de curso, con índice único. Los de aula, por capacidad.
--
-- Permisos: Dirección arma todo. El resto del personal ve el horario publicado.
-- Cada docente con usuario ve y edita su propia disponibilidad (bloqueos y preferencias).

-- ---------- Catálogos ----------
create table public.hor_aulas (
  id        bigint generated always as identity primary key,
  nombre    text not null unique check (length(nombre) between 1 and 80),
  tipo      text not null default 'curso' check (tipo in ('curso','laboratorio','informatica','gimnasio','taller','arte','musica','externa','otra')),
  capacidad_simultanea int not null default 1 check (capacidad_simultanea between 1 and 10),
  activa    boolean not null default true
);

-- Aula propia de cada curso (para las materias que se dan "en el aula").
create table public.hor_curso_aula (
  course_id text primary key references public.courses(id) on delete cascade,
  aula_id   bigint not null references public.hor_aulas(id) on delete cascade
);

create table public.hor_materias (
  id      bigint generated always as identity primary key,
  nombre  text not null unique check (length(nombre) between 1 and 80),
  color   text check (color ~ '^#[0-9a-fA-F]{6}$')
);

create table public.hor_docentes (
  id                bigint generated always as identity primary key,
  user_id           uuid unique references public.profiles(id) on delete set null,
  nombre            text not null check (length(nombre) between 1 and 120),
  max_horas_dia     int check (max_horas_dia between 1 and 15),
  max_horas_semana  int check (max_horas_semana between 1 and 60),
  max_dias_semana   int check (max_dias_semana between 1 and 6),
  activo            boolean not null default true
);

-- ---------- Campana horaria ----------
-- stage null = campana por defecto; si hay una para el nivel, la reemplaza.
create table public.hor_campanas (
  id     bigint generated always as identity primary key,
  anio   int not null check (anio between 2020 and 2100),
  stage  text check (stage in ('jardin','primaria','secundaria')),
  dias   int[] not null default '{1,2,3,4,5}' check (dias <@ array[1,2,3,4,5,6] and cardinality(dias) between 1 and 6),
  unique nulls not distinct (anio, stage)
);

create table public.hor_bloques (
  id          bigint generated always as identity primary key,
  campana_id  bigint not null references public.hor_campanas(id) on delete cascade,
  orden       int  not null,
  tipo        text not null check (tipo in ('modulo','recreo','almuerzo')),
  modulo      int,
  inicio      time not null,
  fin         time not null,
  check (fin > inicio),
  check ((tipo = 'modulo') = (modulo is not null)),
  unique (campana_id, orden),
  unique (campana_id, modulo)
);

-- ---------- Disponibilidad del docente (solo excepciones) ----------
create table public.hor_disponibilidad (
  docente_id  bigint not null references public.hor_docentes(id) on delete cascade,
  anio        int not null,
  stage       text not null default 'primaria' check (stage in ('jardin','primaria','secundaria')),
  dia         int not null check (dia between 1 and 6),
  modulo      int not null check (modulo >= 1),
  tipo        text not null default 'bloqueo' check (tipo in ('bloqueo','preferencia')),
  peso        int not null default 10 check (peso between 1 and 100),
  cargado_por text not null default 'docente' check (cargado_por in ('docente','direccion')),
  primary key (docente_id, anio, stage, dia, modulo)
);

-- ---------- Plan de estudios ----------
create table public.hor_asignaciones (
  id               bigint generated always as identity primary key,
  anio             int not null,
  course_id        text not null references public.courses(id) on delete cascade,
  materia_id       bigint not null references public.hor_materias(id),
  docente_id       bigint references public.hor_docentes(id) on delete set null,
  horas_semana     int not null check (horas_semana between 1 and 20),
  modulos_dobles   int not null default 0 check (modulos_dobles >= 0),
  tipo_aula        text not null default 'curso' check (tipo_aula in ('curso','laboratorio','informatica','gimnasio','taller','arte','musica','externa','otra')),
  max_bloques_dia  int not null default 1 check (max_bloques_dia >= 1),
  check (modulos_dobles * 2 <= horas_semana),
  unique (anio, course_id, materia_id)
);

create table public.hor_codocentes (
  asignacion_id bigint not null references public.hor_asignaciones(id) on delete cascade,
  docente_id    bigint not null references public.hor_docentes(id) on delete cascade,
  primary key (asignacion_id, docente_id)
);

-- ---------- Versiones y clases ----------
create table public.hor_versiones (
  id            bigint generated always as identity primary key,
  anio          int not null,
  estado        text not null default 'borrador' check (estado in ('borrador','publicado','archivado')),
  creado_at     timestamptz not null default now(),
  publicado_at  timestamptz,
  publicado_por uuid references auth.users(id),
  nota          text check (length(nota) <= 500)
);
create unique index hor_una_publicada on public.hor_versiones (anio) where estado = 'publicado';
create unique index hor_un_borrador   on public.hor_versiones (anio) where estado = 'borrador';

-- Una fila = un módulo ocupado. Un módulo doble son 2 filas con el mismo bloque_id.
create table public.hor_clases (
  id             bigint generated always as identity primary key,
  version_id     bigint not null references public.hor_versiones(id) on delete cascade,
  asignacion_id  bigint not null references public.hor_asignaciones(id) on delete cascade,
  course_id      text not null references public.courses(id) on delete cascade,
  docente_id     bigint references public.hor_docentes(id) on delete set null,
  aula_id        bigint references public.hor_aulas(id) on delete set null,
  dia            int not null check (dia between 1 and 6),
  modulo         int not null check (modulo >= 1),
  bloque_id      uuid not null default gen_random_uuid(),
  fijada         boolean not null default false,
  origen         text not null default 'manual' check (origen in ('manual','auto')),
  unique (version_id, course_id, dia, modulo)
);
create index hor_clases_doc on public.hor_clases (version_id, docente_id, dia);
create index hor_clases_aula on public.hor_clases (version_id, aula_id, dia);

-- Horario (inicio, fin) de un módulo para un curso: campana de su nivel o la general.
create or replace function public.hor_horas(p_anio int, p_course text, p_modulo int, out inicio time, out fin time)
language sql stable security definer set search_path = public as $$
  select b.inicio, b.fin
  from public.hor_campanas c join public.hor_bloques b on b.campana_id = c.id and b.modulo = p_modulo
  where c.anio = p_anio and (c.stage = (select stage from public.courses where id = p_course) or c.stage is null)
  order by c.stage nulls last limit 1
$$;

-- Controles al ubicar una clase: docentes (titular y pareja pedagógica) sin superposición horaria
-- y aula dentro de su capacidad. La base lo impide aunque la pantalla falle.
create or replace function public.hor_check_clase() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_anio int; h record; cap int; usados int; choque text;
begin
  select anio into v_anio from public.hor_versiones where id = new.version_id;
  select * into h from public.hor_horas(v_anio, new.course_id, new.modulo);
  if h.inicio is null then raise exception 'El módulo % no existe en la campana del curso %.', new.modulo, new.course_id; end if;

  -- Docentes de esta clase: titular + codocentes de la asignación
  select c.course_id || ' (día ' || c.dia || ', módulo ' || c.modulo || ')' into choque
  from public.hor_clases c
  cross join lateral public.hor_horas(v_anio, c.course_id, c.modulo) x
  where c.version_id = new.version_id and c.dia = new.dia and c.id <> coalesce(new.id, -1)
    and x.inicio < h.fin and h.inicio < x.fin
    and exists (
      select 1 from (select c.docente_id d union select cd.docente_id from public.hor_codocentes cd where cd.asignacion_id = c.asignacion_id) a
      join (select new.docente_id d union select cd.docente_id from public.hor_codocentes cd where cd.asignacion_id = new.asignacion_id) b on a.d = b.d
      where a.d is not null)
  limit 1;
  if choque is not null then raise exception 'El docente ya tiene clase en ese horario: %.', choque; end if;

  if new.aula_id is not null then
    select capacidad_simultanea into cap from public.hor_aulas where id = new.aula_id;
    select count(*) into usados from public.hor_clases c
      cross join lateral public.hor_horas(v_anio, c.course_id, c.modulo) x
     where c.version_id = new.version_id and c.aula_id = new.aula_id and c.dia = new.dia
       and c.id <> coalesce(new.id, -1) and x.inicio < h.fin and h.inicio < x.fin;
    if usados >= cap then raise exception 'El aula está ocupada en ese horario.'; end if;
  end if;
  return new;
end $$;
create trigger hor_check before insert or update on public.hor_clases
  for each row execute function public.hor_check_clase();

-- Las clases de una versión publicada o archivada no se tocan a mano (se edita siempre el borrador).
create or replace function public.hor_guard_clase() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.hor_versiones where id = coalesce(new.version_id, old.version_id) and estado <> 'borrador')
     and current_setting('hor.publicando', true) is distinct from 'si'
     and pg_trigger_depth() = 1 then   -- >1: viene de un borrado en cascada (curso, materia del plan, docente, aula)
    raise exception 'Solo se puede modificar el borrador. Creá un borrador para hacer cambios.';
  end if;
  return coalesce(new, old);
end $$;
create trigger hor_guard before insert or update or delete on public.hor_clases
  for each row execute function public.hor_guard_clase();

-- ---------- Publicar y crear borrador ----------
create or replace function public.hor_publicar(p_anio int, p_nota text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare borrador bigint; nueva bigint;
begin
  if not public.is_direccion() then raise exception 'Solo Dirección publica horarios.'; end if;
  select id into borrador from public.hor_versiones where anio = p_anio and estado = 'borrador';
  if borrador is null then raise exception 'No hay borrador para publicar.'; end if;
  perform set_config('hor.publicando', 'si', true);
  update public.hor_versiones set estado = 'archivado' where anio = p_anio and estado = 'publicado';
  insert into public.hor_versiones (anio, estado, publicado_at, publicado_por, nota)
  values (p_anio, 'publicado', now(), auth.uid(), p_nota) returning id into nueva;
  alter table public.hor_clases disable trigger hor_check;   -- ya se validaron en el borrador
  insert into public.hor_clases (version_id, asignacion_id, course_id, docente_id, aula_id, dia, modulo, bloque_id, fijada, origen)
  select nueva, asignacion_id, course_id, docente_id, aula_id, dia, modulo, bloque_id, fijada, origen
  from public.hor_clases where version_id = borrador;
  alter table public.hor_clases enable trigger hor_check;
  return nueva;   -- el borrador sigue para seguir editando
end $$;

-- Borrador del año: si no hay, lo crea (copiando el publicado si existe).
create or replace function public.hor_borrador(p_anio int) returns bigint
language plpgsql security definer set search_path = public as $$
declare b bigint; pub bigint;
begin
  if not public.is_direccion() then raise exception 'Solo Dirección arma horarios.'; end if;
  select id into b from public.hor_versiones where anio = p_anio and estado = 'borrador';
  if b is not null then return b; end if;
  insert into public.hor_versiones (anio) values (p_anio) returning id into b;
  select id into pub from public.hor_versiones where anio = p_anio and estado = 'publicado';
  if pub is not null then
    alter table public.hor_clases disable trigger hor_check;
    insert into public.hor_clases (version_id, asignacion_id, course_id, docente_id, aula_id, dia, modulo, bloque_id, fijada, origen)
    select b, asignacion_id, course_id, docente_id, aula_id, dia, modulo, bloque_id, fijada, origen
    from public.hor_clases where version_id = pub;
    alter table public.hor_clases enable trigger hor_check;
  end if;
  return b;
end $$;

-- Volver el borrador al publicado (descarta los cambios sin publicar).
create or replace function public.hor_descartar_borrador(p_anio int) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_direccion() then raise exception 'Solo Dirección arma horarios.'; end if;
  delete from public.hor_versiones where anio = p_anio and estado = 'borrador';
  return public.hor_borrador(p_anio);
end $$;

-- Cursos del año para la grilla (los docentes no ven todos los cursos en public.courses).
create or replace function public.hor_cursos(p_anio int) returns table (id text, name text, stage text, level smallint, division text)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.stage, c.level, c.division from public.courses c
  where c.year = p_anio and public.my_role() in ('direccion','docente','consulta','preceptoria','impresion')
$$;

-- Personal que se puede vincular a un docente (solo Dirección).
create or replace function public.hor_personal() returns table (id uuid, full_name text, email text, role text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.role from public.profiles p
  where public.is_direccion() and p.active and p.role in ('docente','direccion','preceptoria','consulta')
  order by p.full_name
$$;

-- ---------- Permisos ----------
create or replace function public.hor_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('direccion','docente','consulta','preceptoria','impresion'), false)
$$;
create or replace function public.hor_mi_docente() returns bigint
language sql stable security definer set search_path = public as $$
  select id from public.hor_docentes where user_id = auth.uid() and activo
$$;

do $$
declare t text;
begin
  foreach t in array array['hor_aulas','hor_curso_aula','hor_materias','hor_docentes','hor_campanas','hor_bloques',
                           'hor_disponibilidad','hor_asignaciones','hor_codocentes','hor_versiones','hor_clases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_direccion()) with check (public.is_direccion())', t || '_dir', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit()', t);
  end loop;
end $$;

-- Lectura para todo el personal: catálogos, campana y plan.
create policy hor_aulas_read        on public.hor_aulas        for select to authenticated using (public.hor_staff());
create policy hor_curso_aula_read   on public.hor_curso_aula   for select to authenticated using (public.hor_staff());
create policy hor_materias_read     on public.hor_materias     for select to authenticated using (public.hor_staff());
create policy hor_docentes_read     on public.hor_docentes     for select to authenticated using (public.hor_staff());
create policy hor_campanas_read     on public.hor_campanas     for select to authenticated using (public.hor_staff());
create policy hor_bloques_read      on public.hor_bloques      for select to authenticated using (public.hor_staff());
create policy hor_asignaciones_read on public.hor_asignaciones for select to authenticated using (public.hor_staff());
create policy hor_codocentes_read   on public.hor_codocentes   for select to authenticated using (public.hor_staff());
-- Versiones y clases: el personal ve solo lo publicado.
create policy hor_versiones_read on public.hor_versiones for select to authenticated using (public.hor_staff() and estado = 'publicado');
create policy hor_clases_read    on public.hor_clases    for select to authenticated
  using (public.hor_staff() and exists (select 1 from public.hor_versiones v where v.id = version_id and v.estado = 'publicado'));
-- Disponibilidad: cada docente la suya (ver y cargar); Dirección todo (política _dir).
create policy hor_disp_self on public.hor_disponibilidad for all to authenticated
  using (docente_id = public.hor_mi_docente())
  with check (docente_id = public.hor_mi_docente() and cargado_por = 'docente');

revoke execute on function public.hor_check_clase(), public.hor_guard_clase() from anon, authenticated, public;
revoke execute on function public.hor_publicar(int, text), public.hor_borrador(int), public.hor_descartar_borrador(int),
  public.hor_cursos(int), public.hor_personal(), public.hor_staff(), public.hor_mi_docente(), public.hor_horas(int, text, int) from anon, public;
grant execute on function public.hor_publicar(int, text), public.hor_borrador(int), public.hor_descartar_borrador(int),
  public.hor_cursos(int), public.hor_personal(), public.hor_staff(), public.hor_mi_docente(), public.hor_horas(int, text, int) to authenticated;

-- Sección para el Super Administrador y los roles personalizados.
insert into public.app_sections (key, enabled) values ('horarios', true) on conflict (key) do nothing;

-- Datos iniciales: tipos de aula de muestra y una campana general vacía del ciclo actual.
insert into public.hor_aulas (nombre, tipo, capacidad_simultanea) values
  ('Laboratorio', 'laboratorio', 1), ('Sala de informática', 'informatica', 1), ('Gimnasio / Patio', 'gimnasio', 2), ('Sala de música', 'musica', 1), ('Sala de arte', 'arte', 1)
on conflict (nombre) do nothing;
