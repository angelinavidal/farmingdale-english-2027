-- 007: fija el search_path de la única función que no lo tenía (aviso del revisor de seguridad de Supabase).
alter function public.lock_assessment_course() set search_path = public;
