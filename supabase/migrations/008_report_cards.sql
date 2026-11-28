-- 008: Report Cards.
-- Cada materia tiene descriptores (texto del Report Card). Por alumno, descriptor y trimestre
-- la docente marca: C = Consistently, U = Usually, S = Sometimes, N = Not yet.
-- La nota numérica de la materia sale de term_grades (automática).

create table public.report_descriptors (
  id          text primary key,                 -- ej. 'ow1'
  subject_id  text not null references public.subjects(id),
  position    smallint not null,
  text        text not null,                    -- admite **negrita** como en el PDF
  active      boolean not null default true,
  unique (subject_id, position)
);

create table public.report_marks (
  student_id    uuid not null references public.students(id),
  descriptor_id text not null references public.report_descriptors(id),
  term          smallint not null check (term between 1 and 3),
  mark          text not null check (mark in ('C','U','S','N')),
  created_by    uuid references auth.users(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_by    uuid references auth.users(id) default auth.uid(),
  updated_at    timestamptz not null default now(),
  primary key (student_id, descriptor_id, term)
);

create trigger stamp before insert or update on public.report_marks
  for each row execute function public.stamp_row();
create trigger audit after insert or update or delete on public.report_marks
  for each row execute function public.audit();

alter table public.report_descriptors enable row level security;
alter table public.report_marks       enable row level security;

create policy rdesc_select on public.report_descriptors for select to authenticated
  using (public.my_role() is not null);
create policy rdesc_write on public.report_descriptors for all to authenticated
  using (public.is_direccion()) with check (public.is_direccion());

create policy rmarks_select on public.report_marks for select to authenticated
  using (public.can_view_course(public.student_course(student_id)));
create policy rmarks_insert on public.report_marks for insert to authenticated
  with check (public.can_edit_course(public.student_course(student_id)));
create policy rmarks_update on public.report_marks for update to authenticated
  using (public.can_edit_course(public.student_course(student_id)))
  with check (public.can_edit_course(public.student_course(student_id)));
create policy rmarks_delete on public.report_marks for delete to authenticated
  using (public.can_edit_course(public.student_course(student_id)));

revoke all on public.report_descriptors, public.report_marks from anon;
grant select, insert, update, delete on public.report_descriptors, public.report_marks to authenticated;

-- Descriptores del Report Card (PDF "REPORT CARDS", página 1 y 2).
insert into public.report_descriptors (id, subject_id, position, text) values
  ('ow1', 'oral_work',      1, 'Speaks clearly and organizes ideas effectively, demonstrating communication skills that are **in accordance with grade-level expectations.**'),
  ('ow2', 'oral_work',      2, 'Uses a good range of words correctly, including appropriate grammar and pronunciation.'),
  ('ue1', 'use_of_english', 1, 'Shows good control of structures taught.'),
  ('ue2', 'use_of_english', 2, 'Uses vocabulary learnt in class appropriately'),
  ('ue3', 'use_of_english', 3, 'Applies language learnt to communicate effectively.'),
  ('rd1', 'reading',        1, 'Reads **grade-level** texts smoothly, accurately and with appropriate speed and intonation.'),
  ('li1', 'literature',     1, 'Understands the main ideas and key details of a text.'),
  ('li2', 'literature',     2, 'Interprets, analyzes and forms opinions about what is being read.'),
  ('li3', 'literature',     3, 'Contributes ideas, answers questions, and joins discussions or activities'),
  ('wr1', 'writing',        1, 'Produces coherent pieces of writing with an appropriate development, organization and style.'),
  ('wr2', 'writing',        2, 'Applies grade-level language and grammar conventions.'),
  ('wh1', 'working_habits', 1, 'Participates actively in class.'),
  ('wh2', 'working_habits', 2, 'Shows a positive attitude towards learning English.'),
  ('wh3', 'working_habits', 3, 'Completes work on time and as required.'),
  ('wh4', 'working_habits', 4, 'Shows respect towards adults, peers and school rules.');

-- Registro de cambios: clave legible para las valoraciones del Report Card.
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
    else jsonb_build_object('id', r->'id') end;
  insert into public.audit_log (user_id, user_email, table_name, action, row_key, old_data, new_data)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          tg_table_name, tg_op, k,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit() from anon, authenticated, public;
