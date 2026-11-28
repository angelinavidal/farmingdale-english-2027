-- 006: Cierre de permisos. Supabase da por defecto acceso a tablas y funciones nuevas
-- a los roles "anon" (sin login) y "authenticated". Acá se deja solo lo necesario.

-- Sin login: nada de nada.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon, public;
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- Con login: solo las funciones que usan las políticas de seguridad.
revoke execute on all functions in schema public from authenticated;
grant execute on function
  public.my_role(), public.is_direccion(),
  public.can_view_course(text), public.can_edit_course(text),
  public.student_course(uuid), public.assessment_course(uuid), public.item_assessment(uuid)
to authenticated;
alter default privileges in schema public revoke execute on functions from authenticated;
