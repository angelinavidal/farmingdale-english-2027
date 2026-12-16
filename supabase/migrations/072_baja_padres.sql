-- Baja de alumnos y cuentas de padres.
-- Cuando un alumno se da de baja (students.active pasa a false), las cuentas de familia (rol familia) vinculadas a sus
-- grupos familiares que ya no tienen ningún otro hijo activo en el colegio se desactivan y no pueden entrar.
-- Si el alumno se reactiva, esas mismas cuentas se reactivan (solo las que se desactivaron por esta baja).

create table if not exists familias.auto_deactivated (
  user_id    uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  at         timestamptz not null default now(),
  primary key (user_id, student_id)
);
alter table familias.auto_deactivated enable row level security;   -- sin políticas: solo la usan las funciones

-- Cuentas de familia que quedarían sin hijos activos si se da de baja a este alumno.
create or replace function familias._parents_left(p_student uuid)
returns table (user_id uuid, full_name text)
language sql stable security definer set search_path = familias, public as $$
  select distinct p.id, coalesce(nullif(p.full_name, ''), p.email)
  from familias.family_students fs
  join familias.guardians g on g.family_id = fs.family_id and g.user_id is not null
  join public.profiles p on p.id = g.user_id and p.role = 'familia' and p.active
  where fs.student_id = p_student
    and not exists (
      select 1 from familias.guardians g2
      join familias.family_students fs2 on fs2.family_id = g2.family_id
      join public.students s2 on s2.id = fs2.student_id and s2.active
      where g2.user_id = p.id and fs2.student_id <> p_student)
$$;

-- Para avisar antes de confirmar la baja (solo personal del colegio).
create or replace function familias.parents_left_without_kids(p_student uuid)
returns table (user_id uuid, full_name text)
language sql stable security definer set search_path = familias, public as $$
  select * from familias._parents_left(p_student) where familias.is_staff()
$$;

create or replace function familias.on_student_active() returns trigger
language plpgsql security definer set search_path = familias, public, auth as $$
declare u uuid;
begin
  if old.active and not new.active then
    for u in select user_id from familias._parents_left(new.id) loop
      update public.profiles set active = false where id = u;
      update auth.users set banned_until = now() + interval '100 years' where id = u;
      delete from auth.sessions where user_id = u;          -- lo saca de la app en todos sus dispositivos
      insert into familias.auto_deactivated (user_id, student_id) values (u, new.id) on conflict do nothing;
    end loop;
  elsif not old.active and new.active then
    for u in delete from familias.auto_deactivated where student_id = new.id returning user_id loop
      update public.profiles set active = true where id = u;
      update auth.users set banned_until = null where id = u;
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists student_active_parents on public.students;
create trigger student_active_parents after update of active on public.students
  for each row when (old.active is distinct from new.active) execute function familias.on_student_active();

revoke execute on function familias.parents_left_without_kids(uuid) from anon, public;
grant execute on function familias.parents_left_without_kids(uuid) to authenticated;
revoke execute on function familias._parents_left(uuid) from anon, public, authenticated;
revoke execute on function familias.on_student_active() from anon, public, authenticated;
