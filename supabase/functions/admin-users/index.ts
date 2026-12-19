// Edge Function: administración de usuarios (solo Dirección).
// Acciones:
//   { action: "create", email, password, full_name, role }     → crea el usuario con contraseña provisoria, SIN mail
//                                                                 (al entrar la tiene que cambiar). Familia: se vincula a sus tutores.
//                                                                 Padres sin email: guardian_id = el responsable del legajo que es (068).
//                                                                 Alumno de 6.º grado o Secundaria (089/090): role "alumno" + student_id (se vincula al alumno).
//   { action: "invite", email, full_name, role, redirect_to }  → envía invitación por mail
//   { action: "set_active", user_id, active }                  → habilita / desactiva (y bloquea el login)
//   { action: "reset_password", email, redirect_to }           → manda mail para nueva contraseña
//   { action: "set_password", user_id, password }              → pone una contraseña provisoria (sin mail; al entrar la cambia)
// Usuarios sin email: llegan como usuario@usuarios.farmingdale.invalid (dirección interna, nunca recibe correos).
// Directivo de nivel (con niveles en act_heads): solo Docente/Consulta de sus niveles.
//   { action: "view_as", user_id }                             → código de un solo uso para abrir la sesión de ese
//                                                                 usuario en otra pestaña; queda en el registro. Dirección abre
//                                                                 los perfiles que no son de Dirección; el Super Administrador, todos.
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // 1. Quién llama: debe ser Dirección activa.
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "Sesión inválida" }, 401);
  const { data: me } = await admin.from("profiles").select("role, active").eq("id", who.user.id).single();
  if (!me || me.role !== "direccion" || !me.active) return json({ error: "Solo Dirección" }, 403);

  const body = await req.json().catch(() => ({}));

  // Directivo de nivel (043/044): gestiona solo Docentes y Consulta de sus niveles (o sin cursos todavía).
  const { data: heads } = await admin.from("act_heads").select("level").eq("user_id", who.user.id);
  const { data: callerSuper } = await admin.rpc("is_super_user", { p_user: who.user.id });
  const levels = new Set((heads ?? []).map((h: { level: string }) => h.level));
  const scoped = !callerSuper && levels.size > 0 && levels.size < 5;   // los 5 niveles = dirección general
  // Usuarios de alumnos (6.º grado y Secundaria): directivos de Secundaria o de Primaria.
  const secLevel = ["secundaria_en", "secundaria_es", "primaria_en", "primaria_es"].some((l) => levels.has(l));
  const canManage = async (targetId: string | undefined) => {
    if (!scoped || !targetId || targetId === who.user.id) return true;
    const { data: t } = await admin.from("profiles").select("role").eq("id", targetId).maybeSingle();
    if (t?.role === "alumno") return secLevel;
    if (!t || (t.role && !["docente", "consulta"].includes(t.role))) return false;
    const { data: acc } = await admin.from("course_access").select("department, courses(stage)").eq("user_id", targetId);
    if (!acc?.length) return true;
    return acc.some((x: { department: string; courses: { stage: string } | null }) =>
      levels.has(x.courses?.stage === "jardin" ? "jardin" : `${x.courses?.stage}_${x.department}`));
  };
  if (scoped) {
    if (["create", "invite"].includes(body.action) && !["docente", "consulta"].includes(String(body.role ?? ""))
        && !(body.action === "create" && body.role === "alumno" && secLevel))
      return json({ error: "Un directivo de nivel solo crea usuarios Docente o Consulta" }, 403);
    if (["set_active", "set_password", "view_as"].includes(body.action) && !(await canManage(body.user_id)))
      return json({ error: "Ese usuario no es de tu nivel" }, 403);
    if (body.action === "reset_password") {
      const { data: t } = await admin.from("profiles").select("id").eq("email", String(body.email ?? "").trim().toLowerCase()).maybeSingle();
      if (!(await canManage(t?.id))) return json({ error: "Ese usuario no es de tu nivel" }, 403);
    }
    if (body.action === "invite") {
      const { data: t } = await admin.from("profiles").select("id").eq("email", String(body.email ?? "").trim().toLowerCase()).maybeSingle();
      if (t && !(await canManage(t.id))) return json({ error: "Ese usuario no es de tu nivel" }, 403);
    }
  }

  // El usuario del Super Administrador (025) solo lo puede tocar él.
  if (["invite", "set_active", "set_password", "view_as"].includes(body.action)) {
    let targetId = body.user_id;
    if (body.action === "invite") {
      const { data: t } = await admin.from("profiles").select("id").eq("email", String(body.email ?? "").trim().toLowerCase()).maybeSingle();
      targetId = t?.id;
    }
    if (targetId && targetId !== who.user.id) {
      const { data: isSuper } = await admin.rpc("is_super_user", { p_user: targetId });
      if (isSuper) return json({ error: "Solo el Super Administrador puede modificar su usuario" }, 403);
    }
  }

  try {
    if (body.action === "invite") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = String(body.role ?? "");
      if (!email.includes("@") || email.endsWith("@usuarios.farmingdale.invalid")) return json({ error: "Para invitar por mail hace falta un email real" }, 400);
      if (!["direccion", "docente", "consulta", "impresion", "preceptoria"].includes(role)) return json({ error: "Rol inválido" }, 400);

      let userId: string | undefined;
      const { data: inv, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: body.redirect_to,
      });
      if (error) {
        // Si ya existe, lo buscamos y solo actualizamos el perfil.
        const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
        if (!existing) return json({ error: error.message }, 400);
        userId = existing.id;
      } else {
        userId = inv.user.id;
      }
      const { error: pErr } = await admin.from("profiles").upsert({
        id: userId, email, full_name: body.full_name || null, role, active: true,
      });
      if (pErr) return json({ error: pErr.message }, 400);
      await admin.from("audit_log").insert({
        user_id: who.user.id, user_email: who.user.email, table_name: "profiles",
        action: "INVITE", row_key: { id: userId }, new_data: { email, role },
      });
      return json({ ok: true, user_id: userId });
    }

    if (body.action === "create") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = String(body.role ?? "");
      const password = String(body.password ?? "");
      if (!email.includes("@")) return json({ error: "Email inválido" }, 400);
      if (password.length < 8) return json({ error: "La contraseña provisoria tiene que tener al menos 8 caracteres" }, 400);
      if (!["direccion", "docente", "consulta", "impresion", "preceptoria", "familia", "alumno"].includes(role)) return json({ error: "Rol inválido" }, 400);
      const studentId = role === "alumno" ? String(body.student_id ?? "") : null;
      if (role === "alumno") {
        const { data: st } = await admin.from("students").select("id, user_id, courses(stage, level)").eq("id", studentId).maybeSingle();
        if (!st) return json({ error: "No se encontró ese alumno" }, 400);
        const sc = st.courses as { stage: string; level: number } | null;
        if (!(sc?.stage === "secundaria" || (sc?.stage === "primaria" && Number(sc.level) === 6))) return json({ error: "Solo los alumnos de 6.º grado y de Secundaria tienen usuario" }, 400);
        if (st.user_id) return json({ error: "Ese alumno ya tiene una cuenta" }, 400);
      }
      const guardianId = body.guardian_id ? String(body.guardian_id) : null;
      if (role === "familia" && guardianId) {
        const { data: g } = await admin.schema("familias").from("guardians").select("id, user_id").eq("id", guardianId).maybeSingle();
        if (!g) return json({ error: "No se encontró ese responsable" }, 400);
        if (g.user_id) return json({ error: "Ese responsable ya tiene una cuenta" }, 400);
      } else if (role === "familia") {
        const { data: g } = await admin.schema("familias").from("guardians").select("id").ilike("email", email).limit(1);
        if (!g?.length) return json({ error: "No hay ningún tutor cargado con ese email (cargalo primero en Families & Attendance)" }, 400);
      }
      const { data: cu, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: body.full_name || null } });
      if (error) return json({ error: /already|registered|exists/i.test(error.message) ? "Ya existe un usuario con ese email" : error.message }, 400);
      const userId = cu.user.id;
      const { error: pErr } = await admin.from("profiles").upsert({
        id: userId, email, full_name: body.full_name || null, role, active: true, must_change_password: true,
      });
      if (pErr) return json({ error: pErr.message }, 400);
      let linked = 0;
      if (role === "alumno") {
        const { data: up } = await admin.from("students").update({ user_id: userId }).eq("id", studentId).is("user_id", null).select("id");
        linked = up?.length ?? 0;
      } else if (role === "familia" && guardianId) {
        const { data: up } = await admin.schema("familias").from("guardians").update({ user_id: userId }).eq("id", guardianId).is("user_id", null).select("id");
        linked = up?.length ?? 0;
      } else if (role === "familia") {
        const { data: n } = await admin.schema("familias").rpc("link_family_user", { p_user: userId, p_email: email });
        linked = Number(n ?? 0);
      }
      await admin.from("audit_log").insert({
        user_id: who.user.id, user_email: who.user.email, table_name: "profiles",
        action: "CREATE", row_key: { id: userId }, new_data: { email, role },
      });
      return json({ ok: true, user_id: userId, linked });
    }

    if (body.action === "set_active") {
      if (body.user_id === who.user.id) return json({ error: "No podés desactivarte a vos mismo" }, 400);
      const active = !!body.active;
      await admin.auth.admin.updateUserById(body.user_id, { ban_duration: active ? "none" : "876000h" });
      const { error } = await admin.from("profiles").update({ active }).eq("id", body.user_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (body.action === "set_password") {
      const password = String(body.password ?? "");
      if (password.length < 8) return json({ error: "La contraseña provisoria tiene que tener al menos 8 caracteres" }, 400);
      if (body.user_id === who.user.id) return json({ error: "Tu propia contraseña la cambiás desde tu sesión" }, 400);
      const { data: target } = await admin.from("profiles").select("id, email, role").eq("id", body.user_id).maybeSingle();
      if (!target) return json({ error: "Usuario no encontrado" }, 404);
      const { error } = await admin.auth.admin.updateUserById(target.id, { password });
      if (error) return json({ error: error.message }, 400);
      await admin.from("profiles").update({ must_change_password: true }).eq("id", target.id);
      await admin.from("audit_log").insert({
        user_id: who.user.id, user_email: who.user.email, table_name: "profiles",
        action: "SET_PASSWORD", row_key: { id: target.id }, new_data: { email: target.email },
      });
      return json({ ok: true });
    }

    if (body.action === "reset_password") {
      const { error } = await admin.auth.resetPasswordForEmail(String(body.email), { redirectTo: body.redirect_to });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (body.action === "view_as") {
      const { data: target } = await admin.from("profiles").select("id, email, role, active").eq("id", body.user_id).maybeSingle();
      if (!target) return json({ error: "Usuario no encontrado" }, 404);
      if (target.id === who.user.id) return json({ error: "Ya estás en tu propia sesión" }, 400);
      if (!target.role) return json({ error: "El usuario todavía no tiene rol" }, 400);
      if (target.role === "direccion") {
        const { data: callerSuper } = await admin.rpc("is_super_user", { p_user: who.user.id });
        if (!callerSuper) return json({ error: "No se puede abrir la sesión de un perfil de Dirección" }, 400);
      }
      if (!target.active) return json({ error: "El usuario está desactivado" }, 400);
      // generateLink no envía ningún mail: solo devuelve el código, que la pestaña nueva canjea por la sesión.
      const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: target.email });
      if (error || !link?.properties?.hashed_token) return json({ error: error?.message ?? "No se pudo generar el acceso" }, 400);
      await admin.from("audit_log").insert({
        user_id: who.user.id, user_email: who.user.email, table_name: "profiles",
        action: "VIEW_AS", row_key: { id: target.id }, new_data: { email: target.email, role: target.role },
      });
      return json({ ok: true, token_hash: link.properties.hashed_token, email: target.email });
    }

    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
