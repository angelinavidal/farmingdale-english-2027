// Edge Function: invitaciones al portal de familias (migraciones 017 y 018).
// Se publica con verify_jwt = false: la autenticación la hace la propia función.
//
// Quién la llama:
//   · El cron (cada 10 minutos, si hay invitaciones pendientes) con el encabezado x-cron-secret.
//   · Dirección o Preceptoría desde la app: { action: "process" } → manda ahora una tanda.
//
// Por cada invitación:
//   · Email sin cuenta → invitación de Supabase Auth (el padre elige su contraseña con el enlace).
//   · Email que ya tiene cuenta de familia → mail para elegir contraseña de nuevo (reenviar acceso).
//   · Email de un usuario del colegio → no se manda nada y queda con error (invite_result lo controla).
// Los mails salen por el SMTP configurado en Supabase Auth: el límite por hora se fija en Ajustes.
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const APP_URL = (Deno.env.get("APP_URL") ?? "https://angelinavidal.github.io/farmingdale-english-2027").replace(/\/?$/, "/");
const STAFF = ["direccion", "docente", "consulta", "impresion", "preceptoria"];

async function processInvites(admin: ReturnType<typeof createClient>) {
  const fam = admin.schema("familias");
  const started = Date.now();
  let sent = 0, failed = 0, stopped = "";
  outer: while (Date.now() - started < 100_000) {
    const { data, error } = await fam.rpc("claim_invites", { p_limit: 10 });
    if (error) throw new Error(error.message);
    const list: Record<string, any>[] = data.invites ?? [];
    if (!list.length) break;
    for (const inv of list) {
      try {
        if (inv.user_id && STAFF.includes(inv.profile_role)) {
          // invite_result la rechaza sin mandar nada.
          await fam.rpc("invite_result", { p_id: inv.id, p_ok: true, p_user_id: inv.user_id });
          failed++;
          continue;
        }
        let userId = inv.user_id as string | null;
        if (userId) {
          const { error: e } = await admin.auth.resetPasswordForEmail(inv.email, { redirectTo: APP_URL });
          if (e) throw e;
        } else {
          const { data: d, error: e } = await admin.auth.admin.inviteUserByEmail(inv.email, { redirectTo: APP_URL, data: { full_name: inv.name } });
          if (e) throw e;
          userId = d.user.id;
        }
        await fam.rpc("invite_result", { p_id: inv.id, p_ok: true, p_user_id: userId });
        sent++;
      } catch (err) {
        const msg = String((err as Error)?.message ?? err);
        await fam.rpc("invite_result", { p_id: inv.id, p_ok: false, p_error: msg });
        failed++;
        // Límite del mail de Supabase Auth: se corta la tanda y sigue en la próxima vuelta del cron.
        if (/rate limit|too many|security purposes/i.test(msg)) { stopped = "Se alcanzó el límite de mails por hora: el resto sale en las próximas tandas."; break outer; }
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const { count } = await fam.from("invites").select("id", { count: "exact", head: true }).eq("status", "pending");
  return { sent, failed, pending: count ?? 0, note: stopped || null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  try {
    const cronSecret = req.headers.get("x-cron-secret");
    if (cronSecret) {
      const { data: ok } = await admin.schema("familias").rpc("cron_secret_ok", { p: cronSecret });
      if (!ok) return json({ error: "No autorizado" }, 401);
      return json({ ok: true, ...(await processInvites(admin)) });
    }
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Sesión inválida" }, 401);
    const { data: me } = await admin.from("profiles").select("role, active").eq("id", who.user.id).single();
    if (!me?.active || !["direccion", "preceptoria"].includes(me.role)) return json({ error: "Solo Dirección o Preceptoría" }, 403);
    if (body.action === "process") return json({ ok: true, ...(await processInvites(admin)) });
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
