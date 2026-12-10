-- 041: Jardín es solo del Departamento de Castellano. Las materias de Inglés son de Primaria y Secundaria:
-- no se pueden cargar evaluaciones de Inglés en Jardín (lo controla assessment_subject_guard, de 038).
update public.subjects set stages = '{primaria,secundaria}' where department = 'en';
