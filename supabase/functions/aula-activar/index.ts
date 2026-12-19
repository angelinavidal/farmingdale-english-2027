// Edge Function: activación de usuarios del aula virtual (092). Sin listas de contraseñas.
//   { action: "check", code }                                   → (sin sesión) qué abre ese código: curso (alumnos sin usuario) o alumno
//   { action: "activate", code, student_id?, dni?, password }   → (sin sesión) crea el usuario o pone la contraseña nueva
//        código de curso: el alumno elige su nombre y confirma con su DNI (3 intentos por alumno).
//        código personal: un solo uso; si ya tenía usuario, le pone la contraseña nueva.
//   { action: "family", student_id, password }                  → (familia con sesión) crea el usuario de su hijo o le pone contraseña nueva
// El usuario es nombre.apellido (con número si se repite); la contraseña la elige quien activa.
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const DOMAIN = "usuarios.farmingdale.invalid";
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const cleanCode = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));

  const { data: onRow } = await admin.from("app_sections").select("enabled").eq("key", "aula").maybeSingle();
  if (onRow && onRow.enabled === false) return json({ error: "El aula virtual no está disponible por el momento." }, 400);

  const student = async (id: string) => {
    const { data } = await admin.from("students").select("id, first_name, last_name, course_id, user_id, active, courses(name, stage, level)").eq("id", id).maybeSingle();
    if (!data || !data.active) return null;
    const c = data.courses as { stage: string; level: number } | null;
    if (!(c?.stage === "secundaria" || (c?.stage === "primaria" && Number(c.level) === 6))) return null;
    return data;
  };
  const audit = (userId: string | null, action: string, data: unknown) =>
    admin.from("audit_log").insert({ user_id: userId, table_name: "students", action, new_data: data });

  // Crea el usuario (o cambia la contraseña si ya tiene). Devuelve el nombre de usuario.
  const finish = async (st: { id: string; first_name: string; last_name: string; user_id: string | null }, password: string, via: string) => {
    if (password.length < 8) throw new Error("La contraseña tiene que tener al menos 8 caracteres.");
    if (st.user_id) {
      const { error } = await admin.auth.admin.updateUserById(st.user_id, { password });
      if (error) throw new Error(error.message);
      await admin.from("profiles").update({ must_change_password: false }).eq("id", st.user_id);
      const { data: p } = await admin.from("profiles").select("email").eq("id", st.user_id).maybeSingle();
      return { user: String(p?.email ?? "").replace("@" + DOMAIN, ""), reset: true };
    }
    const base = `${norm(st.first_name.split(" ")[0]).slice(0, 20)}.${norm(st.last_name.split(" ")[0]).slice(0, 20)}`;
    for (let n = 1; n < 20; n++) {
      const user = n === 1 ? base : base + n;
      const email = `${user}@${DOMAIN}`;
      const { data: cu, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${st.first_name} ${st.last_name}` } });
      if (error) { if (/already|registered|exists/i.test(error.message)) continue; throw new Error(error.message); }
      const uid = cu.user.id;
      await admin.from("profiles").upsert({ id: uid, email, full_name: `${st.first_name} ${st.last_name}`, role: "alumno", active: true, must_change_password: false });
      const { data: up } = await admin.from("students").update({ user_id: uid, aula_activated_via: via }).eq("id", st.id).is("user_id", null).select("id");
      if (!up?.length) { await admin.auth.admin.deleteUser(uid); throw new Error("Ese alumno ya tiene usuario."); }
      return { user, reset: false };
    }
    throw new Error("No se pudo crear el usuario.");
  };

  try {
    // ---- Familia (con sesión) ----
    if (body.action === "family") {
      const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
      const { data: who } = await admin.auth.getUser(token);
      if (!who?.user) return json({ error: "Sesión inválida" }, 401);
      const { data: me } = await admin.from("profiles").select("role, active").eq("id", who.user.id).maybeSingle();
      if (me?.role !== "familia" || !me.active) return json({ error: "Solo la familia" }, 403);
      const { data: gs } = await admin.schema("familias").from("guardians").select("id, family_id").eq("user_id", who.user.id);
      const fams = (gs ?? []).map((g: { family_id: string }) => g.family_id).filter(Boolean);
      const { data: fs } = fams.length ? await admin.schema("familias").from("family_students").select("student_id").in("family_id", fams).eq("student_id", body.student_id) : { data: [] };
      if (!fs?.length) return json({ error: "Ese alumno no es de tu familia" }, 403);
      const st = await student(String(body.student_id));
      if (!st) return json({ error: "Ese alumno no usa el aula con usuario propio" }, 400);
      const r = await finish(st, String(body.password ?? ""), "familia");
      await audit(who.user.id, r.reset ? "AULA_FAMILY_RESET" : "AULA_FAMILY_ACTIVATE", { student_id: st.id });
      return json({ ok: true, ...r });
    }

    // ---- Con código (sin sesión) ----
    const code = cleanCode(body.code);
    if (code.length !== 6) return json({ error: "El código tiene 6 letras y números." }, 400);
    const { data: c } = await admin.from("aula_codes").select("*").eq("code", code).maybeSingle();
    if (!c || new Date(c.expires_at) < new Date() || c.used_at || c.tries >= 60) return json({ error: "Ese código no existe o ya venció. Pedile uno nuevo al docente." }, 400);

    if (body.action === "check") {
      const { data: course } = await admin.from("courses").select("name").eq("id", c.course_id).maybeSingle();
      if (c.kind === "alumno") {
        const st = await student(c.student_id);
        if (!st) return json({ error: "Ese código ya no sirve." }, 400);
        return json({ ok: true, kind: "alumno", course: course?.name, student: { id: st.id, name: `${st.first_name} ${st.last_name}` }, has_user: !!st.user_id });
      }
      const { data: list } = await admin.from("students").select("id, first_name, last_name").eq("course_id", c.course_id).eq("active", true).is("user_id", null).order("last_name").order("first_name");
      return json({ ok: true, kind: "curso", course: course?.name, students: (list ?? []).map((s: { id: string; first_name: string; last_name: string }) => ({ id: s.id, name: `${s.last_name}, ${s.first_name}` })) });
    }

    if (body.action === "activate") {
      if (c.kind === "alumno") {
        const st = await student(c.student_id);
        if (!st) return json({ error: "Ese código ya no sirve." }, 400);
        const r = await finish(st, String(body.password ?? ""), "codigo");
        await admin.from("aula_codes").update({ used_at: new Date().toISOString() }).eq("code", code);
        await audit(null, r.reset ? "AULA_CODE_RESET" : "AULA_CODE_ACTIVATE", { student_id: st.id, code });
        return json({ ok: true, ...r });
      }
      const st = await student(String(body.student_id ?? ""));
      if (!st || st.course_id !== c.course_id) return json({ error: "Elegí tu nombre de la lista." }, 400);
      if (st.user_id) return json({ error: "Ese alumno ya activó su usuario. Si no fuiste vos, avisale al docente." }, 400);
      const fails = (c.fails ?? {}) as Record<string, number>;
      if ((fails[st.id] ?? 0) >= 3) return json({ error: "Demasiados intentos con este nombre. Pedile al docente un código personal." }, 400);
      const { data: rec } = await admin.schema("familias").from("student_records").select("dni").eq("student_id", st.id).maybeSingle();
      const ok = digits(rec?.dni) && digits(rec?.dni) === digits(body.dni);
      if (!ok) {
        fails[st.id] = (fails[st.id] ?? 0) + 1;
        await admin.from("aula_codes").update({ fails, tries: c.tries + 1 }).eq("code", code);
        return json({ error: digits(rec?.dni) ? `El DNI no coincide (te quedan ${3 - fails[st.id]} intentos).` : "Tu DNI no está cargado en el colegio. Pedile al docente un código personal." }, 400);
      }
      const r = await finish(st, String(body.password ?? ""), "clase");
      await audit(null, "AULA_CLASS_ACTIVATE", { student_id: st.id, code });
      return json({ ok: true, ...r });
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
