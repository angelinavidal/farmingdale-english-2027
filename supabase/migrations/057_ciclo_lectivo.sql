-- 057 · Ciclo lectivo y fechas de los trimestres, en Ajustes.
--
-- Hasta ahora el año ("2027") estaba fijo en el código y el trimestre de Inicio era el último elegido
-- en el filtro de Evaluación. Con esto Dirección carga el ciclo y las fechas de cada trimestre, y la app
-- calcula en qué trimestre estamos (o si es receso). Se guardan en familias.settings (una sola fila),
-- que ya leen todos los usuarios habilitados y solo Dirección puede cambiar.

alter table familias.settings
  add column if not exists school_year smallint not null default 2027 check (school_year between 2020 and 2100),
  add column if not exists t1_start date,
  add column if not exists t1_end   date,
  add column if not exists t2_start date,
  add column if not exists t2_end   date,
  add column if not exists t3_start date,
  add column if not exists t3_end   date;

-- Cada trimestre tiene las dos fechas o ninguna, termina después de empezar y empieza después del anterior.
alter table familias.settings drop constraint if exists settings_terms_ok;
alter table familias.settings add constraint settings_terms_ok check (
      (t1_start is null) = (t1_end is null) and (t2_start is null) = (t2_end is null) and (t3_start is null) = (t3_end is null)
  and (t1_end is null or t1_end >= t1_start)
  and (t2_end is null or t2_end >= t2_start)
  and (t3_end is null or t3_end >= t3_start)
  and (t1_end is null or t2_start is null or t2_start > t1_end)
  and (t2_end is null or t3_start is null or t3_start > t2_end)
);
