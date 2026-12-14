// Edge Function: envía por mail los informes mensuales aprobados (migraciones 015 y 016).
// Se publica con verify_jwt = false: la autenticación la hace la propia función.
//
// Quién la llama:
//   · El cron (cada 10 minutos, si hay pendientes) con el encabezado x-cron-secret.
//   Manda los informes en cola (015) y los avisos de mensajes y eventos (019).
//   Y los mails a responsables que todavía no usan la app (050): el mensaje completo + cómo empezar.
//   · Dirección o Preceptoría desde la app (con su sesión):
//       { action: "status" }              → ¿está configurado el proveedor de mail?
//       { action: "process" }             → manda ahora una tanda de la cola
//       { action: "test", report_id }     → manda ese informe al email de quien lo pide (prueba, sin cola)
//
// Configuración (Supabase → Edge Functions → Secrets):
//   MAIL_PROVIDER    "smtp" (casilla del hosting), "brevo" o "resend"
//   MAIL_API_KEY     clave de la API del proveedor (brevo y resend)
//   MAIL_SMTP_HOST, MAIL_SMTP_PASSWORD   para smtp (puerto 465; MAIL_SMTP_USER si no es el remitente)
//   MAIL_MAX_PER_RUN (opcional) máximo por tanda; con smtp es 4 (el hosting limita los envíos por hora)
//   MAIL_FROM_EMAIL  remitente verificado en el proveedor (ej. informes@colegio.edu.ar)
//   APP_URL          (opcional) dirección de la app, para el escudo del mail
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const PROVIDER = (Deno.env.get("MAIL_PROVIDER") ?? "").toLowerCase();
const API_KEY = Deno.env.get("MAIL_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("MAIL_FROM_EMAIL") ?? "";
const APP_URL = (Deno.env.get("APP_URL") ?? "https://app.nexogestor.com.ar").replace(/\/$/, "");
const SMTP_HOST = Deno.env.get("MAIL_SMTP_HOST") ?? "";
const SMTP_PORT = Number(Deno.env.get("MAIL_SMTP_PORT") ?? 465);
const SMTP_USER = Deno.env.get("MAIL_SMTP_USER") || FROM_EMAIL;
const SMTP_PASSWORD = Deno.env.get("MAIL_SMTP_PASSWORD") ?? "";
const MAX_PER_RUN = Number(Deno.env.get("MAIL_MAX_PER_RUN") ?? (PROVIDER === "smtp" ? 4 : 1000));
const configured = !!FROM_EMAIL && (PROVIDER === "smtp" ? !!SMTP_HOST && !!SMTP_PASSWORD
  : ["brevo", "resend"].includes(PROVIDER) && !!API_KEY);

// ---------- armado del mail ----------
type Any = Record<string, any>;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const num = (n: unknown) => n === null || n === undefined || n === "" ? "" : Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const grade = (n: unknown) => n !== null && n !== undefined && Number(n) <= 6
  ? `<span style="color:#c8102e;font-weight:700">${num(n)}</span>` : num(n);
const fmtDate = (d: string) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const monthEs = (m: string) => {
  const t = new Date(m.slice(0, 10) + "T12:00:00Z").toLocaleDateString("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
  return t[0].toUpperCase() + t.slice(1);
};
const TH = "text-align:left;padding:6px 8px;border-bottom:1px solid #e4e2dc;color:#6b7686;font-size:12px;font-weight:600";
const TD = "padding:6px 8px;border-bottom:1px solid #eee;font-size:14px";
const H4 = "margin:22px 0 6px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:#7a1f2b";

function buildEmail(report: Any, toName: string, cfg: Any) {
  const d: Any = report.snapshot ?? {};
  const st = d.student ?? {}, a = d.attendance ?? {};
  const ev: Any[] = d.evaluations ?? [];
  const tg: Any[] = (d.term_grades ?? []).filter((t: Any) => t.score !== null && t.score !== undefined);
  const month = monthEs(report.month);
  const term = ["", "1st", "2nd", "3rd"][d.term] ?? "";
  const evRows = ev.map((e) => `<tr><td style="${TD}">${esc(e.subject)}</td><td style="${TD}">${esc(e.name)}</td><td style="${TD}">${fmtDate(e.date)}</td>
      <td style="${TD};text-align:center">${e.recovery_score != null ? `<s style="color:#999">${num(e.score)}</s> ${grade(e.recovery_score)} <small>(recuperatorio)</small>` : grade(e.score)}</td></tr>`).join("");
  const tgRows = tg.map((t) => `<tr><td style="${TD}">${esc(t.subject)}</td><td style="${TD};text-align:center">${grade(t.score)}</td></tr>`).join("")
    + (d.official_avg != null ? `<tr><td style="${TD};font-weight:700">Nota oficial de Inglés <span style="color:#6b7686;font-weight:400">(parcial)</span></td><td style="${TD};text-align:center;font-weight:700">${grade(d.official_avg)}</td></tr>` : "");
  const box = (big: string, small: string) => `<td style="background:#f6f4ef;border-radius:8px;padding:8px 10px;width:20%;vertical-align:top"><div style="font-size:18px;font-weight:700">${big}</div><div style="font-size:11px;color:#6b7686">${small}</div></td>`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f4f6f2;font-family:Arial,Helvetica,sans-serif;color:#1c2430">
  <div style="max-width:680px;margin:0 auto;padding:20px 12px">
   <div style="background:#fff;border:1px solid #dfe5dd;border-radius:10px;padding:22px 24px">
    <table role="presentation" width="100%" style="border-bottom:2px solid #7a1f2b;padding-bottom:10px"><tr>
     <td style="width:56px;vertical-align:middle"><img src="${APP_URL}/img/escudo.png" alt="" width="46" style="display:block"></td>
     <td style="vertical-align:middle"><div style="font-family:Georgia,serif;font-size:21px;font-weight:700;color:#7a1f2b">Monthly Report · ${esc(month)}</div>
       <div style="font-size:13px;color:#6b7686">Farmingdale College · English Department</div></td>
     <td style="text-align:right;vertical-align:middle;font-size:13px"><b style="font-size:15px">${esc(st.full_name)}</b><br>${esc(st.course)}</td></tr></table>
    <p style="font-size:14px;line-height:1.5;margin:16px 0 0">Hola${toName ? " " + esc(toName.split(" ")[0]) : ""}: te enviamos el informe de ${esc(month.toLowerCase())} de <b>${esc(st.full_name)}</b>.</p>
    <h4 style="${H4}">Evaluaciones del mes</h4>
    ${ev.length ? `<table role="presentation" width="100%" style="border-collapse:collapse"><tr><th style="${TH}">Materia</th><th style="${TH}">Evaluación</th><th style="${TH}">Fecha</th><th style="${TH};text-align:center">Nota</th></tr>${evRows}</table>`
      : `<p style="font-size:14px;color:#6b7686">No hubo evaluaciones en el mes.</p>`}
    <h4 style="${H4}">Promedio parcial · ${term} Term</h4>
    ${tg.length ? `<table role="presentation" width="100%" style="border-collapse:collapse">${tgRows}</table>` : `<p style="font-size:14px;color:#6b7686">Todavía no hay notas del trimestre.</p>`}
    <h4 style="${H4}">Asistencia</h4>
    <table role="presentation" width="100%" style="border-collapse:separate;border-spacing:6px 0"><tr>
      ${box(String(a.school_days ?? 0), "días de clase")}
      ${box(String(a.absent ?? 0), `ausencias${a.absent_justified ? ` (${a.absent_justified} justificada${a.absent_justified > 1 ? "s" : ""})` : ""}`)}
      ${box(String(a.late ?? 0), "llegadas tarde")}
      ${box(String(a.early_leave ?? 0), "retiros anticipados")}
      ${box(`${num(a.year_total)} / ${num(a.yearly_limit)}`, "faltas en el año")}
    </tr></table>
    <h4 style="${H4}">Comentario de la docente</h4>
    <p style="font-size:14px;line-height:1.6;margin:0">${report.comment ? esc(report.comment).replace(/\n/g, "<br>") : '<span style="color:#6b7686">Sin comentario.</span>'}</p>
   </div>
   <p style="font-size:12px;color:#6b7686;text-align:center;margin:14px 8px">${esc(cfg.from_name || "Farmingdale College")} · Informe aprobado por Dirección.${cfg.reply_to ? " Para consultas, respondé este mail." : ""}</p>
  </div></body></html>`;
  const subject = `Informe de ${month.toLowerCase()} · ${st.full_name ?? ""}`;
  return { subject, html };
}

async function sendMail(to: string, toName: string, subject: string, html: string, cfg: Any): Promise<string> {
  const fromName = cfg.from_name || "Farmingdale College";
  if (PROVIDER === "smtp") {
    const transport = nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, connectionTimeout: 15000, socketTimeout: 30000 });
    const info = await transport.sendMail({ from: { name: fromName, address: FROM_EMAIL },
      to: toName ? { name: toName, address: to } : to, ...(cfg.reply_to ? { replyTo: cfg.reply_to } : {}), subject, html });
    return String(info.messageId ?? "");
  }
  let r: Response;
  if (PROVIDER === "brevo") {
    r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "api-key": API_KEY, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: fromName, email: FROM_EMAIL }, to: [{ email: to, name: toName || undefined }],
        ...(cfg.reply_to ? { replyTo: { email: cfg.reply_to } } : {}), subject, htmlContent: html }),
    });
  } else {
    r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${fromName} <${FROM_EMAIL}>`, to: [to], ...(cfg.reply_to ? { reply_to: cfg.reply_to } : {}), subject, html }),
    });
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${PROVIDER} ${r.status}: ${body?.message ?? body?.name ?? JSON.stringify(body).slice(0, 200)}`);
  return String(body?.messageId ?? body?.id ?? "");
}

// Marco común de los mails: el mismo de las plantillas de Auth (supabase/templates).
function layout(school: string, inner: string, note: string) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="margin:0;padding:0;background:#F6F6F3;font-family:Arial,Helvetica,sans-serif;color:#0B1F1D">
  <div style="max-width:600px;margin:0 auto;padding:20px 12px">
   <div style="background:#ffffff;border:1px solid #E3E6E3;border-radius:14px;overflow:hidden">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:3px solid #F59E0B"><tr>
     <td style="padding:16px 22px"><img src="${APP_URL}/img/nexo-isotipo.png" alt="" width="34" style="vertical-align:middle">
      <span style="font-size:22px;font-weight:700;color:#0F766E;vertical-align:middle;letter-spacing:-.02em">&nbsp;nexo</span>
      <span style="font-size:14px;color:#4B5A57;vertical-align:middle">&nbsp;&nbsp;|&nbsp;&nbsp;${esc(school)}</span></td>
     <td style="padding:12px 22px;text-align:right"><img src="${APP_URL}/img/escudo.png" alt="" width="38" style="vertical-align:middle"></td></tr></table>
    <div style="padding:24px 22px 18px">${inner}</div>
    <div style="padding:14px 22px 18px;border-top:1px solid #E3E6E3;background:#FAFAF7;font-size:12px;color:#4B5A57;line-height:1.5">${note}<br>
     <a href="${APP_URL}/" style="color:#0F766E;text-decoration:none">app.nexogestor.com.ar</a> · Nexo, gestión escolar</div>
   </div></div></body></html>`;
}
const H1 = "margin:0 0 14px;font-size:20px;line-height:1.3;color:#0B3B37";
const BTN = "display:inline-block;background:#0F766E;color:#ffffff;text-decoration:none;font-weight:700;border-radius:9px;padding:12px 22px;font-size:14px";

// Aviso corto de mensaje o evento nuevo (019): no lleva el contenido, solo el asunto y el enlace a la app.
function buildNotice(n: Any, cfg: Any) {
  const what = n.kind === "message" ? "Tenés un mensaje nuevo del colegio" : n.kind === "event" ? "Hay un evento nuevo en el calendario" : "Recordatorio del calendario";
  const subject = n.kind === "message" ? `Nuevo mensaje: ${n.subject}` : n.subject;
  const school = cfg.from_name || "Farmingdale College";
  const html = layout(school, `
   <h1 style="${H1}">${what}</h1>
   <p style="font-size:15px;line-height:1.55;margin:0 0 14px">Hola${n.name ? " " + esc(String(n.name).split(" ")[0]) : ""}:</p>
   <div style="border:1px solid #E3E6E3;border-left:4px solid #0F766E;border-radius:10px;padding:14px 16px;margin:0 0 20px;background:#FCFCFB">
    <div style="font-weight:700;font-size:16px">${esc(n.subject)}</div>
    ${n.detail ? `<div style="font-size:14px;color:#4B5A57;margin-top:6px">${esc(n.detail)}</div>` : ""}
   </div>
   <p style="margin:0"><a href="${APP_URL}/" style="${BTN}">Abrir la app</a></p>`,
   "No respondas este mail: escribí desde la app.");
  return { subject, html };
}

// Mail a quien todavía no usa la app (050): el mensaje completo y la guía para empezar.
const ROLE_ES: Any = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente" };
const fmtWhen = (ts: string) => new Date(ts).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", "") + " h";
function buildNoapp(n: Any, link: string | null, cfg: Any) {
  const school = cfg.from_name || "Farmingdale College";
  const ann = n.kind === "announcement";
  const first = esc(String(n.first_name ?? "").split(" ")[0]);
  const about = ann ? `te mandó un comunicado para las familias de <b>${esc(n.audience)}</b>`
    : `te escribió sobre <b>${esc(n.student ?? "")}</b>${n.course ? ` (${esc(n.course)})` : ""}`;
  const atts: string[] = n.attachments ?? [];
  const P = "margin:0 0 14px;font-size:15px;line-height:1.55";
  const STEP = (num: number, title: string, body: string) => `<tr><td style="vertical-align:top;width:40px;padding:0 0 18px"><div style="width:28px;height:28px;border-radius:14px;background:#0F766E;color:#fff;font-weight:700;font-size:14px;line-height:28px;text-align:center">${num}</div></td>
    <td style="vertical-align:top;padding:0 0 18px;font-size:14.5px;line-height:1.55"><b style="display:block;font-size:15px">${title}</b>${body}</td></tr>`;
  const btn = (href: string, label: string, solid = true) => `<a href="${href}" style="display:inline-block;margin:8px 0 4px;${solid ? "background:#0F766E;color:#ffffff" : "background:#ffffff;color:#0F766E;border:1px solid #0F766E"};text-decoration:none;font-weight:700;border-radius:9px;padding:10px 18px;font-size:14px">${label}</a>`;
  const html = layout(school, `
     <h1 style="${H1}">${ann ? "Comunicado del colegio" : "Mensaje del colegio"}</h1>
     <p style="${P}">Hola${first ? " " + first : ""}:</p>
     <p style="${P}">El colegio ${about}. Como todavía no usás la app del colegio, te lo mandamos también por mail:</p>
     <div style="border:1px solid #E6E6E1;border-left:4px solid #0F766E;border-radius:10px;padding:14px 16px;margin:0 0 18px;background:#FCFCFB">
      <div style="font-size:12.5px;color:#6E6E68;margin-bottom:6px">${esc(n.author ?? "")}${n.author_role && ROLE_ES[n.author_role] ? " · " + ROLE_ES[n.author_role] : ""} · ${esc(fmtWhen(n.sent_at))}</div>
      <div style="font-weight:700;font-size:16px;margin-bottom:6px">${esc(n.subject)}</div>
      <div style="font-size:15px;line-height:1.55">${esc(n.body ?? "").replace(/\n/g, "<br>")}</div>
      ${atts.length ? `<div style="margin-top:10px;border-top:1px dashed #E6E6E1;padding-top:8px;font-size:13px;color:#55554F">📎 ${atts.length === 1 ? "1 archivo adjunto" : atts.length + " archivos adjuntos"} (${esc(atts.join(", "))}): lo ves y lo descargás desde la app.</div>` : ""}
     </div>
     <div style="background:#ECFDF5;border-radius:10px;padding:12px 15px;margin:0 0 20px;font-size:14px;color:#0B3B37"><b>Para responder tenés que usar la app del colegio.</b> Este mail no recibe respuestas: lo que escribas acá no le llega a nadie.</div>
     <p style="font-size:16px;font-weight:700;margin:0 0 12px">Cómo empezar a usar la app (2 minutos)</p>
     <table role="presentation" width="100%">
      ${STEP(1, "Creá tu contraseña", link
        ? `Tocá el botón y elegí una contraseña. Tu usuario es este mail: <b>${esc(n.email)}</b><br>${btn(link, "Crear mi contraseña")}<br><span style="font-size:12.5px;color:#6E6E68">El enlace es personal y vence en 24 horas. Si venció, entrá a la app y tocá “Olvidé mi contraseña”.</span>`
        : `Entrá a la app y tocá “Olvidé mi contraseña” con este mail: <b>${esc(n.email)}</b>. Te llega un enlace para elegirla.`)}
      ${STEP(2, "Instalá la app en el celular", `Abrí este enlace en el celular (o escaneá el código) y seguí lo que dice la pantalla:
        <table role="presentation" style="margin:8px 0 4px"><tr><td style="padding-right:14px"><img src="${APP_URL}/img/qr-instalar.png" alt="" width="92" style="display:block;border:1px solid #EAEAE7;border-radius:8px;padding:4px"></td>
        <td>${btn(`${APP_URL}/instalar.html`, "Instalar la app del colegio", false)}</td></tr></table>
        <b>Android:</b> tocá <i>Instalar</i>. <b>iPhone:</b> abrilo en Safari, tocá <i>Compartir</i> y <i>Agregar a inicio</i>.<br>
        <span style="font-size:12.5px;color:#6E6E68">No hace falta buscarla en Play Store ni App Store.</span>`)}
      ${STEP(3, "Entrá y respondé", `Abrí el ícono <b>Farmingdale</b> de tu pantalla de inicio, entrá con tu mail y tu contraseña, y vas a ver este mensaje en <b>Mensajes</b>.`)}
     </table>
     <p style="font-size:13px;color:#6E6E68;margin:0 0 16px">Desde la app también vas a recibir comunicados, informes y la agenda de eventos. Cuando la empieces a usar, los mensajes te llegan directo ahí y dejamos de mandarte estos mails.</p>
`, `${cfg.school_contact ? `¿Dudas o problemas para entrar? ${esc(cfg.school_contact)}<br>` : ""}Te llega este mail porque figurás como responsable${n.children ? " de " + esc(n.children) : ""} en ${esc(school)} y todavía no entraste a la app.`);
  const subject = ann ? `Comunicado del colegio: ${n.subject}` : `Mensaje del colegio${n.student ? " sobre " + String(n.student).split(",").slice(-1)[0].trim().split(" ")[0] : ""}: ${n.subject}`;
  return { subject, html };
}

// Enlace personal para crear la contraseña: invitación (crea el usuario) o, si ya existe, recuperación.
async function passwordLink(admin: ReturnType<typeof createClient>, n: Any): Promise<{ link: string | null; userId: string | null }> {
  if (n.profile_role && n.profile_role !== "familia") return { link: null, userId: null };   // mail de alguien del colegio: sin enlace
  const redirectTo = APP_URL + "/";
  const inv = await admin.auth.admin.generateLink({ type: "invite", email: n.email, options: { redirectTo, data: { full_name: `${n.first_name ?? ""} ${n.last_name ?? ""}`.trim() } } });
  if (!inv.error) return { link: inv.data.properties?.action_link ?? null, userId: inv.data.user?.id ?? null };
  const rec = await admin.auth.admin.generateLink({ type: "recovery", email: n.email, options: { redirectTo } });
  if (rec.error) throw rec.error;
  return { link: rec.data.properties?.action_link ?? null, userId: rec.data.user?.id ?? null };
}

// Manda tandas de la cola hasta vaciarla, llegar al límite diario o agotar el tiempo.
async function processQueue(admin: ReturnType<typeof createClient>) {
  const fam = admin.schema("familias");
  const started = Date.now();
  let sent = 0, failed = 0, room = 0;
  const left = () => Math.max(0, MAX_PER_RUN - sent - failed);
  while (left() > 0 && Date.now() - started < 100_000) {
    const { data, error } = await fam.rpc("claim_emails", { p_limit: Math.min(20, left()) });
    if (error) throw new Error(error.message);
    room = data.room;
    const emails: Any[] = data.emails ?? [];
    if (!emails.length) break;
    for (const e of emails) {
      try {
        const { subject, html } = buildEmail(e.report, e.to_name, data.settings);
        const id = await sendMail(e.email, e.to_name, subject, html, data.settings);
        await fam.rpc("email_result", { p_id: e.id, p_ok: true, p_provider_id: id });
        sent++;
      } catch (err) {
        await fam.rpc("email_result", { p_id: e.id, p_ok: false, p_error: String((err as Error)?.message ?? err) });
        failed++;
      }
      await new Promise((r) => setTimeout(r, 250));   // no saturar al proveedor
    }
  }
  // Después, los avisos de mensajes y eventos (comparten el límite diario).
  while (left() > 0 && Date.now() - started < 120_000) {
    const { data, error } = await fam.rpc("claim_notifications", { p_limit: Math.min(20, left()) });
    if (error) throw new Error(error.message);
    room = data.room;
    const list: Any[] = data.notifications ?? [];
    if (!list.length) break;
    for (const n of list) {
      try {
        const { subject, html } = buildNotice(n, data.settings);
        await sendMail(n.email, n.name ?? "", subject, html, data.settings);
        await fam.rpc("notification_result", { p_id: n.id, p_ok: true });
        sent++;
      } catch (err) {
        await fam.rpc("notification_result", { p_id: n.id, p_ok: false, p_error: String((err as Error)?.message ?? err) });
        failed++;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  // Por último, los mails a quienes todavía no usan la app (050).
  while (left() > 0 && Date.now() - started < 135_000) {
    const { data, error } = await fam.rpc("claim_noapp_mails", { p_limit: Math.min(20, left()) });
    if (error) throw new Error(error.message);
    room = data.room;
    const list: Any[] = data.mails ?? [];
    if (!list.length) break;
    for (const n of list) {
      try {
        const { link, userId } = await passwordLink(admin, n);
        const { subject, html } = buildNoapp(n, link, data.settings);
        await sendMail(n.email, `${n.first_name ?? ""} ${n.last_name ?? ""}`.trim(), subject, html, data.settings);
        await fam.rpc("noapp_mail_result", { p_id: n.id, p_ok: true, p_user_id: userId });
        sent++;
      } catch (err) {
        await fam.rpc("noapp_mail_result", { p_id: n.id, p_ok: false, p_error: String((err as Error)?.message ?? err) });
        failed++;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const { count } = await fam.from("email_queue").select("id", { count: "exact", head: true }).eq("status", "pending");
  const { count: nCount } = await fam.from("notifications").select("id", { count: "exact", head: true }).eq("status", "pending");
  const { count: aCount } = await fam.from("noapp_mails").select("id", { count: "exact", head: true }).eq("status", "pending");
  return { sent, failed, pending: (count ?? 0) + (nCount ?? 0) + (aCount ?? 0), daily_room_left: Math.max(0, room - sent) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));

  try {
    // 1. El cron.
    const cronSecret = req.headers.get("x-cron-secret");
    if (cronSecret) {
      const { data: ok } = await admin.schema("familias").rpc("cron_secret_ok", { p: cronSecret });
      if (!ok) return json({ error: "No autorizado" }, 401);
      if (!configured) return json({ error: "Falta configurar el proveedor de mail" }, 503);
      return json({ ok: true, ...(await processQueue(admin)) });
    }

    // 2. Un usuario: Dirección o Preceptoría activa.
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Sesión inválida" }, 401);
    const { data: me } = await admin.from("profiles").select("role, active").eq("id", who.user.id).single();
    if (!me?.active || !["direccion", "preceptoria"].includes(me.role)) return json({ error: "Solo Dirección o Preceptoría" }, 403);

    if (body.action === "status") return json({ configured, provider: PROVIDER || null, from_email: FROM_EMAIL || null });
    if (!configured) return json({ error: "Falta configurar el proveedor de mail (MAIL_PROVIDER, MAIL_FROM_EMAIL y la clave en Supabase → Edge Functions → Secrets)." }, 503);

    if (body.action === "process") return json({ ok: true, ...(await processQueue(admin)) });

    if (body.action === "test") {
      // Con la sesión del usuario: la base controla que pueda ver ese informe.
      const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${token}` } } });
      const { data, error } = await user.schema("familias").rpc("test_email_data", { p_report: body.report_id });
      if (error) return json({ error: error.message }, 400);
      const { subject, html } = buildEmail(data.report, "", data.settings);
      await sendMail(who.user.email!, "", "[PRUEBA] " + subject, html, data.settings);
      return json({ ok: true, sent_to: who.user.email });
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
