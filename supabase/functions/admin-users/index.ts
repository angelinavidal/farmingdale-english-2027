// Edge Function: administración de usuarios (solo Dirección).
// Acciones:
//   { action: "invite", email, full_name, role, redirect_to }  → envía invitación por mail
//   { action: "set_active", user_id, active }                  → habilita / desactiva (y bloquea el login)
//   { action: "reset_password", email, redirect_to }           → manda mail para nueva contraseña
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

  try {
    if (body.action === "invite") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = String(body.role ?? "");
      if (!email.includes("@")) return json({ error: "Email inválido" }, 400);
      if (!["direccion", "docente", "consulta", "impresion"].includes(role)) return json({ error: "Rol inválido" }, 400);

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

    if (body.action === "set_active") {
      if (body.user_id === who.user.id) return json({ error: "No podés desactivarte a vos mismo" }, 400);
      const active = !!body.active;
      await admin.auth.admin.updateUserById(body.user_id, { ban_duration: active ? "none" : "876000h" });
      const { error } = await admin.from("profiles").update({ active }).eq("id", body.user_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (body.action === "reset_password") {
      const { error } = await admin.auth.resetPasswordForEmail(String(body.email), { redirectTo: body.redirect_to });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
