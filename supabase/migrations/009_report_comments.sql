-- 009: Comments del Report Card. Un comentario libre por alumno y trimestre.
-- Lo escribe la docente del curso (o Dirección). Lo ve quien puede ver el curso.

create table public.report_comments (
  student_id  uuid not null references public.students(id),
  term        smallint not null check (term between 1 and 3),
  comment     text check (length(comment) <= 2000),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (student_id, term)
);

create trigger stamp before insert or update on public.report_comments
  for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on public.report_comments
  for each row execute function public.audit();

alter table public.report_comments enable row level security;

create policy rcom_select on public.report_comments for select to authenticated
  using (public.can_view_course(public.student_course(student_id)));
create policy rcom_insert on public.report_comments for insert to authenticated
  with check (public.can_edit_course(public.student_course(student_id)));
create policy rcom_update on public.report_comments for update to authenticated
  using (public.can_edit_course(public.student_course(student_id)))
  with check (public.can_edit_course(public.student_course(student_id)));
create policy rcom_delete on public.report_comments for delete to authenticated
  using (public.can_edit_course(public.student_course(student_id)));

revoke all on public.report_comments from anon;
grant select, insert, update, delete on public.report_comments to authenticated;

-- Registro de cambios: clave legible también para los comentarios.
create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k jsonb;
  r jsonb := to_jsonb(coalesce(new, old));
begin
  k := case tg_table_name
    when 'assessments'       then jsonb_build_object('id', r->'id')
    when 'assessment_scores' then jsonb_build_object('assessment_id', r->'assessment_id', 'student_id', r->'student_id')
    when 'term_grades'       then jsonb_build_object('student_id', r->'student_id', 'subject_id', r->'subject_id', 'term', r->'term')
    when 'course_access'     then jsonb_build_object('user_id', r->'user_id', 'course_id', r->'course_id')
    when 'item_scores'       then jsonb_build_object('item_id', r->'item_id', 'student_id', r->'student_id')
    when 'report_marks'      then jsonb_build_object('student_id', r->'student_id', 'descriptor_id', r->'descriptor_id', 'term', r->'term')
    when 'report_comments'   then jsonb_build_object('student_id', r->'student_id', 'term', r->'term')
    else jsonb_build_object('id', r->'id') end;
  insert into public.audit_log (user_id, user_email, table_name, action, row_key, old_data, new_data)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          tg_table_name, tg_op, k,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit() from anon, authenticated, public;
