/* Farmingdale – Publicaciones (migración 085): muro de noticias dentro de Mensajes.
 * Pestañas: Noticias · Mis publicaciones · Guardados · Programadas. El personal publica para todo el colegio,
 * un nivel o cursos; las familias ven lo de los cursos de sus hijos, dan "me gusta", comentan y guardan.
 * Quién ve y edita qué lo decide la base. Usa las utilidades de app.js (sb, S, $, $$, esc, check, run, toast). */
"use strict";
(function () {
  const P = { tab: "feed", list: [], open: {}, more: false };
  const fa = () => sb.schema("familias");
  const BUCKET = "familias-adjuntos";
  const role = () => S.profile?.role;
  const canPost = () => ["direccion", "preceptoria", "docente"].includes(role());
  const isStaff = () => ["direccion", "preceptoria"].includes(role());
  const OK = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
  const ROLE_ES = { direccion: "Dirección", preceptoria: "Preceptoría", docente: "Docente", familia: "Familia" };
  const deptNames = (t) => (S.dept === "es" ? String(t ?? "").replace(/\bJunior (?=\d[AB])/g, "Primaria ").replace(/\bSenior (?=\d[AB])/g, "Secundaria ") : t);
  const initials = (n) => String(n ?? "?").split(/[\s,]+/).filter((x) => /\p{L}/u.test(x)).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const ago = (t) => {
    const s = (Date.now() - new Date(t)) / 1000;
    if (s < 0) return "programada para el " + new Date(t).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
    if (s < 60) return "recién";
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    if (s < 7 * 86400) { const d = Math.floor(s / 86400); return d === 1 ? "ayer" : `hace ${d} días`; }
    return new Date(t).toLocaleDateString("es-AR", { day: "numeric", month: "long", ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  };
  // Texto con formato simple: **negrita**, _cursiva_, listas con "• " o "- ", [texto](https://…) y enlaces sueltos.
  const rich = (t) => {
    let h = esc(t ?? "");
    const links = [];
    h = h.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, txt, url) => { links.push(`<a href="${url}" target="_blank" rel="noopener">${txt}</a>`); return `\u0000${links.length - 1}\u0000`; });
    h = h.replace(/(https?:\/\/[^\s<]+)/g, (url) => { links.push(`<a href="${url}" target="_blank" rel="noopener">${url}</a>`); return `\u0000${links.length - 1}\u0000`; });
    h = h.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/__([^_\n]+)__/g, "<i>$1</i>").replace(/\+\+([^+\n]+)\+\+/g, "<u>$1</u>").replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gmu, "$1<i>$2</i>");
    h = h.replace(/(?:^(?:•|-) .*(?:\n|$))+/gm, (blk) => `<ul class="pub-ul">${blk.trim().split("\n").map((l) => `<li>${l.replace(/^(?:•|-) /, "")}</li>`).join("")}</ul>`);
    h = h.replace(/\u0000(\d+)\u0000/g, (_, i) => links[i]);
    return h.replace(/\n/g, "<br>");
  };
  const EMOJIS = "😀 😊 😂 🥰 😍 😎 🤗 🤔 😮 😢 👍 👏 🙌 🙏 💪 👋 ❤️ 💚 💙 ⭐ ✨ 🎉 🎊 🎈 🎂 🎁 🏆 🥇 📚 ✏️ 📝 📅 ⏰ 📢 📌 ✅ ❗ ⚠️ ☀️ 🌧️ 🍎 ⚽ 🏀 🎨 🎭 🎵 🚌 🏫".split(" ");
  const urls = {};   // path → URL firmada (vale 1 h)
  async function signAll(posts) {
    const paths = [...new Set(posts.flatMap((p) => p.attachments ?? []).filter((a) => a.path && (a.type ?? "").startsWith("image/") && !urls[a.path]).map((a) => a.path))];
    if (!paths.length) return;
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    (data ?? []).forEach((d) => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
  }
  const ICO = {
    heart: (on) => `<svg viewBox="0 0 24 24" class="${on ? "on heart" : ""}"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`,
    chat: `<svg viewBox="0 0 24 24"><path d="M4 5h16v11H8l-4 4z"/></svg>`,
    save: (on) => `<svg viewBox="0 0 24 24" class="${on ? "on" : ""}"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`,
    img: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/></svg>`,
    clip: `<svg viewBox="0 0 24 24"><path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/></svg>`,
    list: `<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/></svg>`,
    text: `<svg viewBox="0 0 24 24"><path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6"/></svg>`,
    smile: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2"/><path d="M9.3 9.8h.01M14.7 9.8h.01" stroke-width="2.4"/></svg>`,
    link: `<svg viewBox="0 0 24 24"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>`,
  };

  // Del editor (HTML) a texto con marcas: **negrita**, __cursiva__, "• " para listas y [texto](url).
  function toMarks(root) {
    const walk = (n) => {
      if (n.nodeType === 3) return n.nodeValue.replace(/\u00a0/g, " ");
      if (n.nodeType !== 1) return "";
      const tag = n.tagName, inner = () => [...n.childNodes].map(walk).join("");
      const fw = getComputedStyle(n).fontWeight, fs = getComputedStyle(n).fontStyle;
      if (tag === "BR") return "\n";
      if (tag === "A") { const t = inner().trim(), h = n.getAttribute("href") ?? ""; return /^https?:\/\//.test(h) ? (t && t !== h ? `[${t.replace(/[[\]]/g, "")}](${h})` : h) : t; }
      if (tag === "UL" || tag === "OL") return "\n" + [...n.children].map((li) => "• " + [...li.childNodes].map(walk).join("").trim()).join("\n") + "\n";
      if (tag === "B" || tag === "STRONG" || (tag === "SPAN" && Number(fw) >= 600)) { const t = inner(); return t.trim() ? t.replace(/^(\s*)(.*?)(\s*)$/s, "$1**$2**$3") : t; }
      if (tag === "U" || (tag === "SPAN" && getComputedStyle(n).textDecorationLine.includes("underline"))) { const t = inner(); return t.trim() ? t.replace(/^(\s*)(.*?)(\s*)$/s, "$1++$2++$3") : t; }
      if (tag === "I" || tag === "EM" || (tag === "SPAN" && fs === "italic")) { const t = inner(); return t.trim() ? t.replace(/^(\s*)(.*?)(\s*)$/s, "$1__$2__$3") : t; }
      if (tag === "DIV" || tag === "P") return "\n" + inner();
      return inner();
    };
    return walk(root).replace(/\*\*\*\*/g, "").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "");
  }

  // ---------- caja para publicar (y editar) ----------
  function composer(post) {
    const e = post ?? {};
    const files = (e.attachments ?? []).map((a) => ({ old: a }));
    const m = document.createElement("div");
    m.className = "msg-modal";
    m.innerHTML = `<div class="msg-modal-box pub-compose">
      <h3>${post ? "Editar publicación" : "Nueva publicación"}</h3>
      <input id="pc-title" maxlength="200" placeholder="Título" value="${esc(e.title ?? "")}">
      <div id="pc-body" class="pub-editor" contenteditable="true" role="textbox" aria-multiline="true" data-ph="Escribí tu publicación…">${rich(e.body ?? "")}</div>
      <div class="pub-thumbs" id="pc-files"></div>
      <div class="pub-edit-bar">
        <label class="pub-eb" title="Adjuntar fotos o PDF">${ICO.clip}<input type="file" id="pc-pick" accept="image/jpeg,image/png,application/pdf" multiple hidden></label>
        <span class="pub-eb-wrap"><button type="button" class="pub-eb" data-pop="fmt" title="Opciones de formato">${ICO.text}</button>
          <div class="pub-pop pub-fmt" data-box="fmt" hidden><button type="button" data-fmt="b" title="Negrita"><b>B</b></button><button type="button" data-fmt="i" title="Cursiva"><i class="ser">I</i></button><button type="button" data-fmt="u" title="Subrayado"><u>U</u></button><button type="button" data-fmt="ul" title="Lista">${ICO.list}</button></div></span>
        <span class="pub-eb-wrap"><button type="button" class="pub-eb" data-pop="emo" title="Emojis">${ICO.smile}</button>
          <div class="pub-pop pub-emojis" data-box="emo" hidden>${EMOJIS.map((x) => `<button type="button" data-emo="${x}">${x}</button>`).join("")}</div></span>
        <span class="pub-eb-wrap"><button type="button" class="pub-eb" data-pop="lnk" title="Agregar un enlace">${ICO.link}</button>
          <div class="pub-pop pub-linkpop" data-box="lnk" hidden><input id="pc-ltxt" placeholder="Texto (opcional)"><input id="pc-lurl" placeholder="https://…"><button type="button" class="primary" id="pc-ladd">Agregar</button></div></span>
      </div>
      <fieldset class="pub-aud"><legend>Audiencia</legend>${window.MSG.aud.checks("pc-aud")}</fieldset>
      <details class="pub-adv"${post ? " open" : ""}><summary>Configuración avanzada</summary>
        <label class="check"><input type="checkbox" id="pc-comments" ${e.allow_comments === false ? "" : "checked"}> Permitir comentarios</label>
        ${isStaff() ? `<label class="check"><input type="checkbox" id="pc-pin" ${e.pinned ? "checked" : ""}> Fijar arriba en Noticias</label>` : ""}
        ${!post || e.scheduled ? `<label>Programar publicación (vacío = ahora) <input type="datetime-local" id="pc-when" value="${e.scheduled ? new Date(new Date(e.publish_at) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : ""}"></label>` : ""}
      </details>
      <div class="pub-foot-btns"><button data-close>Cancelar</button><button class="primary" id="pc-go">${post ? "Guardar" : "Publicar"}</button></div></div>`;
    document.body.appendChild(m);
    window.MSG.aud.bind(m, "pc-aud");
    // Al editar: marcar el público que tenía.
    if (post?.audience?.length) {
      const some = m.querySelector('input[name="pc-aud-all"][value="some"]');
      if (some) { some.checked = true; some.onchange?.(); }
      $$("#pc-aud .msg-courses input", m).forEach((x) => { x.checked = post.audience.includes(x.value); x.disabled = false; });
      const box = $("#pc-aud .msg-courses", m); if (box) box.hidden = false;
    }
    const paint = () => {
      $("#pc-files", m).innerHTML = files.map((f, i) => {
        const a = f.old ?? { name: f.file.name, type: f.file.type };
        const src = f.url ?? urls[a.path];
        return `<div class="pub-thumb">${(a.type ?? "").startsWith("image/") && src ? `<img src="${src}" alt="">` : `<span class="att-ico pdf">PDF</span><small>${esc(a.name)}</small>`}<button type="button" data-rm="${i}" title="Quitar">×</button></div>`;
      }).join("");
      $$("[data-rm]", m).forEach((b) => (b.onclick = () => { files.splice(Number(b.dataset.rm), 1); paint(); }));
    };
    paint();
    $("#pc-pick", m).onchange = (ev) => {
      for (const f of ev.target.files) {
        if (!OK[f.type]) { toast(`${f.name}: solo JPG, PNG o PDF.`, true); continue; }
        if (f.size > 10 * 1024 * 1024) { toast(`${f.name}: el máximo es 10 MB.`, true); continue; }
        if (files.length >= 10) { toast("Máximo 10 archivos por publicación.", true); break; }
        files.push({ file: f, url: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
      }
      ev.target.value = ""; paint();
    };
    // Editor: el formato (negrita, cursiva, lista, enlaces) se ve al instante. Al guardar se pasa a texto con marcas simples.
    const ed = $("#pc-body", m);
    let saved = null;
    const keep = () => { const sel = getSelection(); if (sel.rangeCount && ed.contains(sel.anchorNode)) saved = sel.getRangeAt(0).cloneRange(); };
    const back = () => { ed.focus(); if (saved) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved); } };
    document.addEventListener("selectionchange", keep);
    ed.addEventListener("paste", (ev) => { ev.preventDefault(); document.execCommand("insertText", false, ev.clipboardData.getData("text/plain")); });
    const pops = $$(".pub-pop", m);
    const closePops = () => pops.forEach((p) => (p.hidden = true));
    // Que tocar la barra no le saque la selección al texto.
    $$(".pub-edit-bar button", m).forEach((b) => b.addEventListener("mousedown", (ev) => ev.preventDefault()));
    $$("[data-pop]", m).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); const box = $(`[data-box="${b.dataset.pop}"]`, m), was = box.hidden; closePops(); box.hidden = !was; if (!box.hidden) box.querySelector("input")?.focus(); }));
    pops.forEach((p) => p.addEventListener("click", (ev) => ev.stopPropagation()));
    m.addEventListener("click", closePops);
    $$("[data-fmt]", m).forEach((b) => (b.onclick = () => {
      back();
      document.execCommand({ b: "bold", i: "italic", u: "underline", ul: "insertUnorderedList" }[b.dataset.fmt]);
      paintFmt();
    }));
    // Los botones de formato se ven prendidos según dónde está el cursor.
    const paintFmt = () => $$("[data-fmt]", m).forEach((b) => b.classList.toggle("on", document.queryCommandState({ b: "bold", i: "italic", u: "underline", ul: "insertUnorderedList" }[b.dataset.fmt])));
    document.addEventListener("selectionchange", paintFmt);
    $$("[data-emo]", m).forEach((b) => (b.onclick = () => { closePops(); back(); document.execCommand("insertText", false, b.dataset.emo); }));
    $("#pc-ladd", m).onclick = () => {
      let url = $("#pc-lurl", m).value.trim(); const txt = $("#pc-ltxt", m).value.trim();
      if (!url) return toast("Pegá la dirección del enlace.", true);
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      closePops(); back();
      const picked = getSelection().toString();
      document.execCommand("insertHTML", false, `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(txt || picked || url)}</a>&nbsp;`);
      $("#pc-lurl", m).value = ""; $("#pc-ltxt", m).value = "";
    };
    $("#pc-lurl", m).onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); $("#pc-ladd", m).click(); } };
    m.addEventListener("click", (ev) => { if (ev.target === m) m.remove(); });
    $("[data-close]", m).onclick = () => m.remove();
    $("#pc-go", m).onclick = () => run(async () => {
      const title = $("#pc-title", m).value.trim(), body = toMarks(ed).trim();
      if (!title && !body && !files.length) return toast("Escribí algo o agregá una imagen.", true);
      const aud = window.MSG.aud.read(m, "pc-aud");
      const w = $("#pc-when", m)?.value;
      if (w && new Date(w) <= new Date()) return toast("La fecha programada ya pasó.", true);
      const btn = $("#pc-go", m); btn.disabled = true;
      try {
        const atts = [];
        for (const f of files) {
          if (f.old) { atts.push(f.old); continue; }
          const safe = f.file.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").replace(/\.[^.]*$/, "").slice(-60);
          const path = `u/${S.user.id}/${crypto.randomUUID()}-${safe}.${OK[f.file.type]}`;
          const { error } = await sb.storage.from(BUCKET).upload(path, f.file, { contentType: f.file.type });
          if (error) throw new Error(`${f.file.name}: ${error.message}`);
          atts.push({ path, name: f.file.name, type: f.file.type, size: f.file.size });
        }
        check(await fa().rpc("save_post", { p_id: post?.id ?? null, p_title: title, p_body: body, p_audience: aud, p_attachments: atts,
          p_allow_comments: $("#pc-comments", m).checked, p_pinned: $("#pc-pin", m)?.checked ?? false, p_publish_at: w ? new Date(w).toISOString() : null }));
      } finally { btn.disabled = false; }
      m.remove();
      toast(post ? "Publicación actualizada" : w ? "Publicación programada" : "Publicado");
      if (!post && w) P.tab = "scheduled";
      render(P.root);
    });
    ed.focus();
    new MutationObserver(() => { if (!m.isConnected) { document.removeEventListener("selectionchange", keep); document.removeEventListener("selectionchange", paintFmt); } }).observe(document.body, { childList: true });
  }

  // ---------- una publicación ----------
  function postHTML(p) {
    const imgs = (p.attachments ?? []).filter((a) => (a.type ?? "").startsWith("image/"));
    const docs = (p.attachments ?? []).filter((a) => !(a.type ?? "").startsWith("image/"));
    const long = (p.body ?? "").length > 600;
    return `<article class="pub-card" data-post="${p.id}">
      <header class="pub-head">
        <span class="msg-av pub-av">${esc(initials(p.author_name))}</span>
        <div class="pub-who"><b>${esc(p.author_name)}</b>${p.author_role && ROLE_ES[p.author_role] ? ` <span class="muted">· ${ROLE_ES[p.author_role]}</span>` : ""}
          <small>Publicado para <b>${esc(deptNames(p.audience_label))}</b></small></div>
        <div class="pub-badges">${p.pinned ? `<span class="msg-tag info">📌 Fijada</span>` : ""}${p.scheduled ? `<span class="msg-tag info">Programada</span>` : ""}
          ${p.can_edit ? `<details class="pub-menu"><summary title="Opciones">⋯</summary><div><button data-edit="${p.id}">Editar</button><button data-delpost="${p.id}" class="danger">Borrar</button></div></details>` : ""}</div>
      </header>
      ${p.title ? `<h3 class="pub-title">${esc(p.title)}</h3>` : ""}
      ${p.body ? `<div class="pub-body ${long ? "clamp" : ""}">${rich(p.body)}</div>${long ? `<button class="link pub-moretxt">Ver más</button>` : ""}` : ""}
      ${imgs.length ? `<div class="pub-imgs n${Math.min(imgs.length, 4)}">${imgs.slice(0, 4).map((a, i) => `<button class="pub-img" data-view="${esc(a.path)}">${urls[a.path] ? `<img src="${urls[a.path]}" alt="${esc(a.name)}" loading="lazy">` : ""}${i === 3 && imgs.length > 4 ? `<span class="pub-plus">+${imgs.length - 4}</span>` : ""}</button>`).join("")}</div>` : ""}
      ${docs.length ? `<div class="pub-docs">${docs.map((a) => `<button class="msg-att" data-file="${esc(a.path)}"><span class="att-ico pdf">PDF</span><span class="att-txt"><b>${esc(a.name)}</b></span></button>`).join("")}</div>` : ""}
      <footer class="pub-foot">
        <span class="muted" title="${esc(new Date(p.publish_at).toLocaleString("es-AR"))}">${ago(p.publish_at)}${p.edited_at ? " · editada" : ""}</span>
        <span class="pub-acts">
          ${p.scheduled ? "" : `<button class="pub-act" data-like="${p.id}" title="Me gusta">${ICO.heart(p.liked)}<span>${p.likes || ""}</span></button>`}
          ${p.allow_comments && !p.scheduled ? `<button class="pub-act" data-cmt="${p.id}" title="Comentarios">${ICO.chat}<span>${p.comments || ""}</span></button>` : ""}
          ${p.scheduled ? "" : `<button class="pub-act" data-save="${p.id}" title="${p.saved ? "Quitar de guardados" : "Guardar"}">${ICO.save(p.saved)}</button>`}
        </span>
      </footer>
      <div class="pub-cmts" id="cm-${p.id}" ${P.open[p.id] ? "" : "hidden"}></div>
    </article>`;
  }

  async function loadComments(card, p) {
    const box = $(".pub-cmts", card);
    const list = check(await fa().rpc("post_comments_of", { p_id: p.id })) ?? [];
    box.innerHTML = `${list.map((c) => `<div class="pub-cmt"><span class="msg-av pub-av sm">${esc(initials(c.author_name))}</span>
        <div><b>${esc(c.author_name)}</b>${c.from_family ? "" : ` <span class="muted">· Colegio</span>`}<p>${rich(c.body)}</p>
        <small class="muted">${ago(c.created_at)}${c.can_delete ? ` · <button class="link" data-delcmt="${c.id}">Borrar</button>` : ""}</small></div></div>`).join("") || `<p class="muted pub-none">Todavía no hay comentarios.</p>`}
      ${role() === "consulta" ? "" : `<form class="pub-cmt-new"><input maxlength="2000" placeholder="Escribí un comentario…" required><button class="primary">Enviar</button></form>`}`;
    box.hidden = false;
    $("form", box)?.addEventListener("submit", (ev) => { ev.preventDefault(); run(async () => {
      const i = $("input", box), t = i.value.trim(); if (!t) return;
      check(await fa().rpc("add_post_comment", { p_id: p.id, p_body: t }));
      p.comments = (p.comments ?? 0) + 1; $(`[data-cmt="${p.id}"] span`, card).textContent = p.comments;
      await loadComments(card, p); $("input", box)?.focus();
    }); });
    $$("[data-delcmt]", box).forEach((b) => (b.onclick = () => run(async () => {
      if (!confirm("¿Borrar este comentario?")) return;
      check(await fa().rpc("delete_post_comment", { p_comment: b.dataset.delcmt }));
      p.comments = Math.max(0, (p.comments ?? 1) - 1); $(`[data-cmt="${p.id}"] span`, card).textContent = p.comments || "";
      await loadComments(card, p);
    })));
  }

  function viewer(p, path) {
    const imgs = p.attachments.filter((a) => (a.type ?? "").startsWith("image/"));
    let i = Math.max(0, imgs.findIndex((a) => a.path === path));
    const m = document.createElement("div");
    m.className = "pub-viewer";
    const paint = () => (m.innerHTML = `<button class="pub-vx" title="Cerrar">×</button>${imgs.length > 1 ? `<button class="pub-vp">‹</button><button class="pub-vn">›</button>` : ""}<img src="${urls[imgs[i].path] ?? ""}" alt=""><span class="pub-vc">${i + 1} / ${imgs.length}</span>`);
    paint();
    const go = (d) => { i = (i + d + imgs.length) % imgs.length; paint(); };
    m.onclick = (e) => { if (e.target.closest(".pub-vp")) go(-1); else if (e.target.closest(".pub-vn")) go(1); else if (e.target.tagName !== "IMG") close(); };
    const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    const close = () => { m.remove(); document.removeEventListener("keydown", key); };
    document.addEventListener("keydown", key);
    document.body.appendChild(m);
  }

  function bind(root) {
    const byId = (id) => P.list.find((p) => p.id === id);
    $$("[data-ptab2]", root).forEach((b) => (b.onclick = () => { P.tab = b.dataset.ptab2; P.open = {}; render(root); }));
    $("#pub-new", root)?.addEventListener("click", () => composer());
    $("#pub-quick", root)?.addEventListener("click", () => composer());
    $("#pub-more", root)?.addEventListener("click", () => run(() => load(root, true)));
    $$(".pub-card[data-post]", root).forEach((card) => {
      const p = byId(card.dataset.post);
      $(".pub-moretxt", card)?.addEventListener("click", (e) => { $(".pub-body", card).classList.remove("clamp"); e.target.remove(); });
      $("[data-like]", card)?.addEventListener("click", () => run(async () => {
        p.liked = check(await fa().rpc("toggle_post_like", { p_id: p.id })); p.likes += p.liked ? 1 : -1;
        const b = $("[data-like]", card); b.innerHTML = `${ICO.heart(p.liked)}<span>${p.likes || ""}</span>`;
      }));
      $("[data-save]", card)?.addEventListener("click", () => run(async () => {
        p.saved = check(await fa().rpc("toggle_post_save", { p_id: p.id }));
        toast(p.saved ? "Guardada en Guardados" : "Quitada de Guardados");
        if (P.tab === "saved" && !p.saved) return render(root);
        const b = $("[data-save]", card); b.innerHTML = ICO.save(p.saved); b.title = p.saved ? "Quitar de guardados" : "Guardar";
      }));
      $("[data-cmt]", card)?.addEventListener("click", () => {
        const box = $(".pub-cmts", card);
        if (P.open[p.id]) { P.open[p.id] = false; box.hidden = true; return; }
        P.open[p.id] = true; run(() => loadComments(card, p));
      });
      if (P.open[p.id]) run(() => loadComments(card, p));
      $$("[data-view]", card).forEach((b) => (b.onclick = () => viewer(p, b.dataset.view)));
      $$("[data-file]", card).forEach((b) => (b.onclick = () => run(async () => {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(b.dataset.file, 300);
        if (error) throw new Error("No se pudo abrir el archivo.");
        window.open(data.signedUrl, "_blank");
      })));
      $("[data-edit]", card)?.addEventListener("click", () => composer(p));
      $("[data-delpost]", card)?.addEventListener("click", () => run(async () => {
        if (!confirm("¿Borrar esta publicación? Se borran también sus comentarios.")) return;
        check(await fa().rpc("delete_post", { p_id: p.id })); toast("Publicación borrada"); render(root);
      }));
    });
  }

  async function load(root, more = false) {
    const before = more ? P.list[P.list.length - 1]?.publish_at : null;
    const rows = check(await fa().rpc("post_feed", { p_tab: P.tab, p_before: before, p_limit: 20 })) ?? [];
    P.list = more ? [...P.list, ...rows] : rows;
    P.more = rows.length === 20;
    await signAll(P.list);
    paint(root);
  }

  function paint(root) {
    const tabs = [["feed", "Noticias"], ...(canPost() ? [["mine", "Mis publicaciones"]] : []), ["saved", "Guardados"], ...(canPost() ? [["scheduled", "Programadas"]] : [])];
    const empty = { feed: "Todavía no hay publicaciones.", mine: "No publicaste nada todavía.", saved: "No guardaste publicaciones. Tocá el marcador de una publicación para guardarla acá.", scheduled: "No hay publicaciones programadas." }[P.tab];
    root.innerHTML = `<div class="pub-wrap">
      <nav class="pub-tabs">${tabs.map(([k, l]) => `<button data-ptab2="${k}" class="${P.tab === k ? "on" : ""}">${l}</button>`).join("")}</nav>
      ${canPost() && P.tab === "feed" ? `<button class="pub-quick" id="pub-quick"><span class="msg-av pub-av">${esc(initials(S.profile?.full_name))}</span><span>Escribí una publicación para las familias…</span>${ICO.img}</button>` : ""}
      ${P.list.map(postHTML).join("") || `<div class="pub-card pub-none">${esc(empty)}</div>`}
      ${P.more ? `<button class="pub-loadmore" id="pub-more">Ver publicaciones anteriores</button>` : ""}
    </div>`;
    bind(root);
  }

  async function render(root) { P.root = root; await load(root); }

  window.PUB = { render: (el) => render(el) };
})();
