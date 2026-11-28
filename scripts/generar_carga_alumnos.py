"""Genera datos/carga_alumnos_2027.sql a partir de los 12 CSV de datos/csv/.

Uso:  python3 scripts/generar_carga_alumnos.py
Los CSV no se modifican. El SQL resultante es idempotente (se puede correr dos veces).
"""
import csv
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
CSV_DIR = BASE / "datos" / "csv"
OUT = BASE / "datos" / "carga_alumnos_2027.sql"
CURSOS = [f"J{n}{d}" for n in range(1, 7) for d in "AB"]


def q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def main() -> None:
    filas, por_curso = [], {}
    for curso in CURSOS:
        path = CSV_DIR / f"Junior_{curso[1]}{curso[2]}_2027.csv"
        with path.open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                nombre = row["Name"].strip()
                if row["Course"].strip() != curso:
                    sys.exit(f"{path.name}: curso {row['Course']!r} no coincide con {curso}")
                if "," not in nombre:
                    sys.exit(f"{path.name}: falta la coma en {nombre!r} (formato Apellido, Nombre)")
                apellido, nom = (p.strip() for p in nombre.split(",", 1))
                filas.append(f"({q(curso)}, {q(apellido)}, {q(nom)})")
                por_curso[curso] = por_curso.get(curso, 0) + 1

    total = len(filas)
    sql = (
        f"-- Matrícula 2027: {total} alumnos en {len(por_curso)} cursos. Generado desde los CSV.\n"
        "insert into public.students (course_id, last_name, first_name) values\n  "
        + ",\n  ".join(filas)
        + "\non conflict (course_id, last_name, first_name) do nothing;\n"
    )
    OUT.write_text(sql, encoding="utf-8")
    for c in CURSOS:
        print(f"  {c}: {por_curso.get(c, 0)}")
    print(f"Total: {total} alumnos → {OUT.relative_to(BASE)}")


if __name__ == "__main__":
    main()
