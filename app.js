(() => {
  const { ROWS, DAYS, newWeek, sanitize, isBlank, cleanSettings, cleanPlan, parsePlan, mergeDb, encodeWeek, decodeWeek, addDays, monday, iso, fr, frShort, title, toRows, toCSV } = Core;
  const $ = (s) => document.querySelector(s);
  const KEY = "fiche-alimentaire-v1";
  const today = () => iso(new Date());

  /* ---------- Données ---------- */
  // Base locale = partie synchronisée (weeks, deleted, plan, settings + dates) + semaine affichée (current, propre à l'appareil).
  function load() {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* stockage illisible : on repart de zéro */ }
    const m = mergeDb(d, {});
    m.current = m.weeks[d.current] ? d.current : null;
    return m;
  }
  let db = load();
  let shared = null; // semaine ouverte via un lien (lecture seule), jamais enregistrée tant qu'on n'importe pas
  let tab = 0;
  let view = "fiche"; // "fiche" | "plan"
  let sync = null, syncTimer; // { code, id, key } quand l'appareil est relié (voir « Synchro »)

  const ids = () => Object.keys(db.weeks).sort((a, b) => db.weeks[b].start.localeCompare(db.weeks[a].start));
  const cur = () => shared || db.weeks[db.current];
  function persist(fromSync) {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast("⚠ Sauvegarde impossible (stockage plein ou bloqué). Faites un export JSON."); }
    if (!fromSync) syncSoon();
  }
  const now = () => Date.now();
  let timer;
  const saveSoon = () => { clearTimeout(timer); timer = setTimeout(persist, 250); };
  addEventListener("pagehide", () => { clearTimeout(timer); if (!shared) persist(); });

  function add(w) { w.t = now(); db.weeks[w.id] = w; db.current = w.id; persist(); }
  function ensureWeek() {
    if (!ids().length) add(newWeek(monday(today())));
    if (!db.current) db.current = ids()[0];
  }
  ensureWeek();
  // Autre onglet / appli installée a enregistré : on recharge pour ne pas écraser ses saisies au prochain persist().
  addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const keep = db.current;
    db = load();
    if (db.weeks[keep]) db.current = keep; // garder la semaine affichée dans cet onglet
    ensureWeek(); render();
  });

  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 3500);
  }

  /* ---------- Construction de la fiche ---------- */
  const el = (tag, attrs = {}, ...kids) => { const e = Object.assign(document.createElement(tag), attrs); e.append(...kids); return e; };
  const sheet = $("#sheet");
  sheet.append(
    el("thead", {}, el("tr", {}, el("th", { scope: "col", textContent: "" }), ...DAYS.map((d, i) => el("th", { scope: "col", className: "d" + i })))),
    el("tbody", {}, ...ROWS.map((r, ri) => el("tr", { className: "r" + ri }, el("th", { scope: "row", textContent: r }),
      ...DAYS.map((d, di) => {
        const ta = el("textarea", { className: "auto", rows: 2 });
        ta.dataset.r = ri; ta.dataset.c = di; ta.dataset.name = `${r} – ${d}`;
        return el("td", { className: "d" + di }, ta);
      })))));
  const tabs = $("#tabs");
  DAYS.forEach((d, i) => { const b = el("button", { type: "button", role: "tab" }); b.onclick = () => { tab = i; showTab(); }; tabs.append(b); });

  // Auto-hauteur en CSS pur (voir .grow dans style.css) : le wrapper recopie le texte, valable écran comme impression.
  document.querySelectorAll("textarea.auto").forEach((t) => { const g = el("div", { className: "grow" }); t.replaceWith(g); g.append(t); });
  const fit = (t) => (t.parentNode.dataset.v = t.value);
  const fitAll = () => document.querySelectorAll("textarea.auto").forEach(fit);
  function showTab() {
    sheet.dataset.day = tab;
    [...tabs.children].forEach((b, i) => b.setAttribute("aria-selected", i === tab));
    fitAll();
  }

  /* ---------- Affichage ---------- */
  function render() {
    const w = cur(), ro = !!shared;
    $("#objectif").value = w.objectif; $("#ration").value = w.ration;
    $("#pd").value = w.pd; $("#pf").value = w.pf;
    $("#start").value = w.start; $("#end").textContent = fr(addDays(w.start, 6));
    sheet.querySelectorAll("textarea").forEach((t) => (t.value = w.cells[t.dataset.r][t.dataset.c]));
    document.querySelectorAll("#paper textarea,#paper input").forEach((e) => (e.type === "date" ? (e.disabled = ro) : (e.readOnly = ro)));
    sheet.querySelectorAll("textarea").forEach((t) => t.setAttribute("aria-label", t.dataset.name));
    $("#bar").hidden = ro; $("#banner").hidden = !ro;
    document.title = ro ? "Fiche partagée" : "Fiche alimentaire";
    renderDays();
    renderBrand();
    showTab();
    const pl = view === "plan" && !ro;
    $("#paper").hidden = pl; $("#plan").hidden = !pl; $("#bPlan").textContent = pl ? "Fiche" : "Rappel";
    if (pl) renderPlan();
  }

  /* ---------- Rappel (répartition journalière) ---------- */
  // Couleurs de surligneur comme sur la feuille de la diététicienne.
  const FOOD = [[/viande|poisson|œuf|oeuf/i, "f-prot"], [/légume|legume/i, "f-leg"], [/féculent|feculent/i, "f-fec"], [/grasse/i, "f-mg"], [/lait/i, "f-lait"], [/sucr/i, "f-sucre"], [/fruit/i, "f-fruit"]];
  const food = (c) => (FOOD.find(([re]) => re.test(c)) || [null, ""])[1];
  function renderPlan() {
    const p = db.plan, meals = parsePlan(p.lignes), kids = [];
    if (p.date) kids.push(el("p", { className: "hint", textContent: "Plan du " + p.date }));
    for (const [lab, val] of [["Vous avez besoin par semaine", p.besoins], ["Commentaires", p.comm]])
      if (val) kids.push(el("div", { className: "plan-note" }, el("strong", { textContent: lab }), el("p", { textContent: val })));
    meals.forEach((m) => kids.push(el("section", { className: "meal" }, el("h2", { textContent: m.repas || "—" }),
      ...m.slots.map((s) => el("div", { className: "slot" },
        ...(s.heure ? [el("div", { className: "time", textContent: s.heure })] : []),
        el("dl", {}, ...s.items.flatMap(([c, v]) => [el("dt", { textContent: c }), el("dd", {}, el("mark", { className: food(c), textContent: v }))])))))));
    if (!kids.length) kids.push(el("p", { className: "hint", textContent: "Aucun rappel pour l'instant. Touchez « Modifier » pour recopier la répartition donnée par la diététicienne." }));
    $("#planView").replaceChildren(...kids);
  }
  const planEdit = (on) => { $("#planForm").hidden = !on; $("#planView").hidden = on; $("#bPlanEdit").hidden = on; };
  $("#bPlan").onclick = () => { view = view === "plan" ? "fiche" : "plan"; planEdit(false); render(); scrollTo(0, 0); };
  $("#bPlanEdit").onclick = () => {
    const p = db.plan;
    $("#plDate").value = p.date; $("#plBesoins").value = p.besoins; $("#plComm").value = p.comm; $("#plLignes").value = p.lignes;
    planEdit(true);
  };
  $("#plCancel").onclick = () => planEdit(false);
  $("#planForm").addEventListener("submit", (e) => {
    e.preventDefault();
    db.plan = cleanPlan({ date: $("#plDate").value, besoins: $("#plBesoins").value, comm: $("#plComm").value, lignes: $("#plLignes").value }); db.planT = now();
    persist(); planEdit(false); renderPlan(); toast("Rappel enregistré.");
  });
  // Onglet mobile initial : aujourd'hui si la semaine affichée est la semaine en cours, sinon lundi.
  function autoTab() {
    const diff = Math.round((new Date(today()) - new Date(cur().start)) / 864e5);
    tab = diff >= 0 && diff < 7 ? diff : 0;
  }
  function renderDays() {
    const w = cur();
    sheet.querySelectorAll("thead th.d0,thead th.d1,thead th.d2,thead th.d3,thead th.d4,thead th.d5,thead th.d6")
      .forEach((th) => { const i = +th.className.slice(1); th.textContent = DAYS[i] + " " + frShort(addDays(w.start, i)); });
    [...tabs.children].forEach((b, i) => { b.textContent = ""; b.append(DAYS[i].slice(0, 3), el("br"), frShort(addDays(w.start, i)).slice(0, 2)); b.setAttribute("aria-label", Core.dayLabel(w, i)); });
  }
  function renderBrand() {
    const { nom, logo } = db.settings, b = $("#brand");
    b.hidden = !nom && !logo;
    b.replaceChildren(...(logo ? [el("img", { src: logo, alt: "Logo" })] : []), el("span", { textContent: nom }));
  }

  /* ---------- Saisie ---------- */
  $("#paper").addEventListener("input", (e) => {
    if (shared) return;
    const t = e.target, w = cur();
    let k;
    if (t.dataset.r !== undefined) { w.cells[t.dataset.r][t.dataset.c] = t.value; k = t.dataset.r + "," + t.dataset.c; }
    else if (["objectif", "ration", "pd", "pf"].includes(t.id)) { w[t.id] = t.value; k = t.id; }
    else return;
    w.t = w.f[k] = now();
    if (t.classList.contains("auto")) fit(t);
    saveSoon();
  });
  $("#start").addEventListener("change", (e) => {
    if (!Core.parse(e.target.value)) { e.target.value = cur().start; return; }
    const m = monday(e.target.value);
    // Deux fiches au même lundi seraient fusionnées à la synchro (cases remplies des deux côtés : une version perdue).
    if (Object.values(db.weeks).some((w) => w !== cur() && w.start === m)) { e.target.value = cur().start; return toast("Une fiche existe déjà pour cette semaine : ouvrez-la depuis l'historique."); }
    if (m !== e.target.value) toast("Date ramenée au lundi de la semaine.");
    cur().start = m; cur().t = cur().f.start = now(); $("#start").value = m; $("#end").textContent = fr(addDays(m, 6));
    renderDays(); persist();
  });
  addEventListener("resize", fitAll);
  addEventListener("beforeprint", fitAll);

  /* ---------- Historique / nouvelle semaine ---------- */
  const dlg = (id) => $(id);
  function renderHist() {
    $("#histList").replaceChildren(...ids().map((id) => {
      const w = db.weeks[id];
      const open = el("button", { type: "button", textContent: `Semaine du ${fr(w.start)} au ${fr(addDays(w.start, 6))}` });
      open.onclick = () => { db.current = id; persist(); autoTab(); render(); dlg("#dHist").close(); };
      const del = el("button", { type: "button", textContent: "🗑", title: "Supprimer", ariaLabel: "Supprimer la semaine du " + fr(w.start) });
      del.onclick = () => {
        if (!confirm(`Supprimer définitivement la semaine du ${fr(w.start)} ?`)) return;
        delete db.weeks[id]; db.deleted[id] = now(); // trace pour propager la suppression aux autres appareils
        if (!ids().length) add(newWeek(monday(today())));
        if (!db.weeks[db.current]) db.current = ids()[0];
        persist(); render(); renderHist();
      };
      return el("li", { className: id === db.current ? "cur" : "" }, open, del);
    }));
  }
  $("#bHist").onclick = () => { renderHist(); dlg("#dHist").showModal(); };
  $("#bNew").onclick = () => dlg("#dNew").showModal();
  $("#fNew").addEventListener("submit", (e) => {
    if (e.submitter && e.submitter.value !== "ok") return;
    const last = ids()[0] ? db.weeks[ids()[0]].start : null; // la plus récente
    const start = last && last >= monday(today()) ? addDays(last, 7) : monday(today());
    add(newWeek(start, $("#dup").checked ? cur() : null));
    autoTab(); render();
  });

  /* ---------- Partage ---------- */
  $("#bShare").onclick = () => {
    const url = location.origin === "null" ? "" : location.href.split("#")[0];
    const link = url + "#s=" + encodeWeek(cur());
    $("#link").value = link; $("#linkWarn").hidden = link.length < 6000;
    $("#bNative").hidden = !navigator.share;
    dlg("#dShare").showModal(); $("#link").select();
  };
  $("#bCopy").onclick = async () => {
    try { await navigator.clipboard.writeText($("#link").value); toast("Lien copié."); }
    catch (e) { $("#link").select(); toast("Copie automatique impossible : le lien est sélectionné, copiez-le (Ctrl+C)."); }
  };
  $("#bNative").onclick = () => navigator.share({ title: title(cur()), url: $("#link").value }).catch(() => {});
  function route() {
    const m = /^#s=(.+)$/.exec(location.hash);
    shared = null;
    if (m) { shared = decodeWeek(m[1]); if (!shared) toast("Lien de partage invalide ou tronqué."); }
    autoTab(); render();
  }
  $("#bImport").onclick = () => {
    const w = sanitize({ ...shared, id: undefined });
    history.replaceState(null, "", location.pathname + location.search);
    shared = null; add(w); autoTab(); render(); toast("Semaine importée.");
  };
  $("#bLeave").onclick = () => { history.replaceState(null, "", location.pathname + location.search); route(); };
  addEventListener("hashchange", route);

  /* ---------- Exports ---------- */
  function download(name, data, type) {
    const a = el("a", { href: URL.createObjectURL(new Blob([data], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $("#bExp").onclick = () => dlg("#dExp").showModal();
  $("#xPdf").onclick = () => { dlg("#dExp").close(); setTimeout(() => { fitAll(); print(); }, 50); };
  /* ---------- Export image (dessin canvas, mise en page de la fiche papier) ---------- */
  // Dessine la fiche ; renvoie la hauteur totale (1er appel = mesure, 2e = dessin à la bonne hauteur).
  function drawSheet(ctx, w, logo, nom) {
    const W = ctx.canvas.width, M = 40, LW = 200, CW = (W - 2 * M - LW) / 7, LH = 26, P = 10;
    const F = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    const font = (s, b) => (ctx.font = `${b ? "bold " : ""}${s}px ${F}`);
    const wrap = (txt, max) => {
      const out = [];
      for (const para of String(txt).split("\n")) {
        let line = "";
        for (const word of para.split(" ")) {
          const t = line ? line + " " + word : word;
          if (ctx.measureText(t).width <= max) { line = t; continue; }
          if (line) out.push(line);
          line = word;
          while (ctx.measureText(line).width > max) { // mot plus large que la case : on le coupe
            let k = line.length; while (k > 1 && ctx.measureText(line.slice(0, k)).width > max) k--;
            out.push(line.slice(0, k)); line = line.slice(k);
          }
        }
        out.push(line);
      }
      return out;
    };
    const lines = (ls, x, y, lh = LH, center) => ls.forEach((l, i) => ctx.fillText(l, center ? x - ctx.measureText(l).width / 2 : x, y + i * lh));
    ctx.textBaseline = "top"; ctx.lineWidth = 1.5; ctx.strokeStyle = "#777";
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, ctx.canvas.height);
    let y = M, x0 = M;

    // En-tête : logo / nom (facultatif) puis Objectif et Ration
    if (logo || nom) {
      let by = y;
      if (logo) { const h = 80, lw = Math.min(200, (logo.width * h) / logo.height); ctx.drawImage(logo, M + (200 - lw) / 2, by, lw, h); by += h + 6; }
      if (nom) { font(18, true); ctx.fillStyle = "#000"; const l = wrap(nom, 200); lines(l, M + 100, by, 22, true); by += l.length * 22; }
      x0 = M + 230; var brandBottom = by;
    }
    for (const [lab, val] of [["OBJECTIF :", w.objectif], ["RATION :", w.ration]]) {
      font(16, true); ctx.fillStyle = "#000"; ctx.fillText(lab, x0, y + 3);
      font(20); const l = wrap(val || "", W - M - x0 - 120); lines(l, x0 + 110, y); y += Math.max(1, l.length) * LH + 8;
    }
    y = Math.max(y, brandBottom || 0) + 14;
    font(26, true); ctx.fillText(title(w), M, y); y += 46;

    // Tableau
    ctx.fillStyle = "#3a3a3a"; ctx.fillRect(M, y, W - 2 * M, 50);
    font(18, true); ctx.fillStyle = "#fff";
    DAYS.forEach((d, i) => lines([Core.dayLabel(w, i).toUpperCase()], M + LW + CW * i + CW / 2, y + 15, LH, true));
    ctx.strokeRect(M, y, W - 2 * M, 50); y += 50;
    const MIN = [110, 70, 110, 70, 110, 120];
    ROWS.forEach((r, ri) => {
      font(20); const cells = w.cells[ri].map((t) => wrap(t, CW - 2 * P));
      font(18, true); const lab = wrap(r.toUpperCase(), LW - 2 * P);
      const h = Math.max(MIN[ri], ...cells.map((c) => c.length * LH + 2 * P), lab.length * 24 + 2 * P);
      ctx.fillStyle = ri % 2 ? "#fff" : "#dedede"; ctx.fillRect(M, y, W - 2 * M, h);
      ctx.fillStyle = "#000"; lines(lab, M + LW / 2, y + (h - lab.length * 24) / 2, 24, true);
      font(20); cells.forEach((c, di) => lines(c, M + LW + CW * di + P, y + P));
      ctx.strokeRect(M, y, LW, h); DAYS.forEach((_, di) => ctx.strokeRect(M + LW + CW * di, y, CW, h));
      y += h;
    });

    // Poids
    y += 24; ctx.strokeStyle = "#000";
    [["POIDS DÉBUT DE SEMAINE", w.pd, M], ["POIDS FIN DE SEMAINE", w.pf, W - M - 420]].forEach(([lab, v, x]) => {
      ctx.strokeRect(x, y, 420, 74); font(15, true); ctx.fillText(lab, x + 12, y + 10);
      font(22); ctx.fillText(v ? v + " kg" : "", x + 12, y + 36);
    });
    return y + 74 + M;
  }
  async function exportImage(type) {
    const w = cur(), { logo: src, nom } = db.settings;
    let logo = null;
    if (src) { logo = new Image(); await new Promise((r) => { logo.onload = logo.onerror = r; logo.src = src; }); if (!logo.width) logo = null; }
    const c = el("canvas", { width: 1754, height: 10 }), ctx = c.getContext("2d");
    c.height = drawSheet(ctx, w, logo, nom); drawSheet(ctx, w, logo, nom);
    const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
    if (!blob) throw new Error("toBlob"); // canvas trop grand (limite iOS)
    const name = `fiche-${w.start}.${type === "image/png" ? "png" : "jpg"}`, file = new File([blob], name, { type });
    // Téléphone : feuille de partage native (WhatsApp, SMS, mail…) ; ordinateur : téléchargement.
    if (matchMedia("(pointer:coarse)").matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: title(w) }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    download(name, blob, type);
  }
  const imgFail = () => toast("Export image impossible sur cet appareil. Essayez le PDF.");
  $("#xJpg").onclick = () => exportImage("image/jpeg").catch(imgFail);
  $("#xPng").onclick = () => exportImage("image/png").catch(imgFail);
  window.__drawSheet = drawSheet; // pour les tests
  $("#xCsv").onclick = () => download(`fiche-${cur().start}.csv`, "﻿" + toCSV(cur()), "text/csv;charset=utf-8");
  $("#xXlsx").onclick = () => {
    if (!window.XLSX) return toast("Bibliothèque Excel indisponible.");
    const wb = XLSX.utils.book_new(), used = new Set();
    for (const id of [...ids()].reverse()) {
      const w = db.weeks[id];
      const ws = XLSX.utils.aoa_to_sheet(toRows(w));
      ws["!cols"] = [{ wch: 26 }, ...DAYS.map(() => ({ wch: 28 }))];
      ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }];
      let n = "Sem " + fr(w.start).replace(/\//g, "-"), k = 2; // noms de feuille uniques
      while (used.has(n)) n = `Sem ${fr(w.start).replace(/\//g, "-")} (${k++})`;
      used.add(n); XLSX.utils.book_append_sheet(wb, ws, n);
    }
    XLSX.writeFile(wb, "fiches-alimentaires.xlsx");
  };
  $("#xJson").onclick = () => download(`sauvegarde-fiches-${today()}.json`, JSON.stringify({ app: "fiche-alimentaire", v: 1, data: db }, null, 1), "application/json");
  $("#xRestore").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      const d = JSON.parse(await f.text()).data;
      const ws = Object.entries(d.weeks || {}).map(([id, w]) => sanitize({ ...w, id })).filter(Boolean);
      if (!ws.length && !d.plan) throw 0;
      if (!confirm(`Restaurer ${ws.length} semaine(s)${d.plan ? " et le rappel (remplace le rappel actuel)" : ""} ? Les semaines de même identifiant seront remplacées.`)) return;
      // Toutes les cases datées de maintenant : la sauvegarde remplace bien la fiche sur tous les appareils.
      ws.forEach((w) => { w.t = now(); Core.FIELDS.forEach((k) => (w.f[k] = w.t)); db.weeks[w.id] = w; });
      if (d.settings) { db.settings = cleanSettings(d.settings); db.settingsT = now(); }
      if (d.plan) { db.plan = cleanPlan(d.plan); db.planT = now(); }
      if (ws.length) db.current = ws[0].id;
      persist(); render(); dlg("#dExp").close(); toast("Sauvegarde restaurée.");
    } catch (err) { toast("Fichier de sauvegarde invalide."); }
  };

  /* ---------- Réglages (nom / logo) ---------- */
  $("#bSet").onclick = () => { $("#setNom").value = db.settings.nom; dlg("#dSet").showModal(); };
  $("#setNom").oninput = (e) => { db.settings.nom = e.target.value; db.settingsT = now(); renderBrand(); saveSoon(); };
  $("#setLogoDel").onclick = () => { db.settings.logo = ""; db.settingsT = now(); renderBrand(); persist(); };
  $("#setLogo").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(), u = URL.createObjectURL(f);
    img.onload = () => { // réduit à 300 px de large pour rester léger dans le stockage
      const s = Math.min(1, 300 / img.width), c = el("canvas", { width: Math.round(img.width * s), height: Math.round(img.height * s) });
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      db.settings.logo = c.toDataURL("image/png"); db.settingsT = now(); URL.revokeObjectURL(u); renderBrand(); persist();
    };
    img.onerror = () => toast("Image illisible.");
    img.src = u;
  };

  /* ---------- Synchro entre appareils (Supabase, contenu chiffré sur l'appareil) ---------- */
  // Clé publique « publishable » : elle ne donne accès qu'aux fonctions sync_get / sync_put (voir README).
  const SB = "https://hqleddbjcivkqnlwzzaq.supabase.co/rest/v1/rpc/", SB_KEY = "sb_publishable_7r269wv5PaH22x0giYYFew_ZKP5P_sZ";
  const SYNC_KEY = "fiche-alimentaire-sync";
  async function rpc(fn, args) {
    const body = JSON.stringify(args);
    // keepalive : la requête aboutit même si l'appli passe en arrière-plan (limité à 64 Ko par le navigateur)
    const r = await fetch(SB + fn, { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body, keepalive: body.length < 60000 });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  function syncSoon() { if (!sync) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncTimer = null; syncNow(); }, 800); }
  const setStatus = (s) => ($("#syncStatus").textContent = s);
  let syncing = null, again = false;
  async function syncNow() {
    if (!sync || shared) return;
    if (syncing) { again = true; return syncing; }
    const s = sync;
    setStatus("Synchronisation…");
    syncing = (async () => {
      for (let i = 0; i < 4; i++) { // un autre appareil peut écrire entre lecture et écriture : on relit et on recommence
        const r = await rpc("sync_get", { p_id: s.id });
        const remote = r ? await Core.unseal(s.key, r.data) : null;
        if (sync !== s) return; // déconnecté entre-temps
        // Lecture + fusion + application d'un seul bloc (pas d'await) : aucune frappe ne peut se perdre au milieu.
        const local = mergeDb(db, {}), merged = mergeDb(local, remote || {}), out = JSON.stringify(merged);
        if (out !== JSON.stringify(local)) {
          const keep = db.current, start = db.weeks[keep] && db.weeks[keep].start, latest = keep === ids()[0];
          db = merged; // fiche affichée réunie avec celle de l'autre appareil : on montre la fiche réunie (même lundi)
          // On était sur la semaine la plus récente : on suit une « Nouvelle » semaine créée sur l'autre appareil.
          db.current = latest ? ids()[0] : db.weeks[keep] ? keep : (Object.values(db.weeks).find((w) => w.start === start) || {}).id || null;
          ensureWeek(); if (db.current !== keep) autoTab(); persist(true); render();
        }
        if (remote && out === JSON.stringify(mergeDb(remote, {}))) break; // le serveur est déjà à jour
        if ((await rpc("sync_put", { p_id: s.id, p_data: await Core.seal(s.key, merged), p_ver: r ? r.ver : 0 })) !== null) break;
      }
      setStatus("Synchronisé à " + new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + ".");
    })().catch(() => setStatus("Hors-ligne ou serveur injoignable : les modifications restent sur l'appareil et partiront à la prochaine connexion."))
      .finally(() => { syncing = null; if (again) { again = false; syncNow(); } });
    return syncing;
  }
  // mode : "new" (créer un code), "join" (code d'un autre appareil, doit exister), "resume" (au démarrage).
  async function connect(code, mode) {
    if (!(window.crypto && crypto.subtle)) return toast("Synchro indisponible : ouvrez l'appli via son adresse https.");
    const c = Core.normCode(code);
    if (c.length !== 20) return toast("Code invalide : il doit contenir 20 caractères.");
    setStatus("Connexion…");
    const s = { code: Core.fmtCode(c), ...(await Core.deriveSync(c)) };
    if (mode === "join") {
      let found;
      try { found = await rpc("sync_get", { p_id: s.id }); } catch (e) { return setStatus("Serveur injoignable : vérifiez la connexion et réessayez."); }
      if (!found) { setStatus("Cet appareil n'est pas relié."); return toast("Code inconnu : vérifiez qu'il est bien recopié."); }
      // On jette les semaines vides créées automatiquement ici, sinon doublons avec celles de l'autre appareil.
      for (const id in db.weeks) if (isBlank(db.weeks[id])) delete db.weeks[id];
      if (!db.weeks[db.current]) { db.current = null; ensureWeek(); } // sinon plantage si la synchro qui suit échoue
    }
    sync = s;
    try { localStorage.setItem(SYNC_KEY, s.code); } catch (e) { /* il faudra retaper le code au prochain lancement */ }
    renderSync();
    if (mode === "join") $("#syncCode").value = "";
    await syncNow();
  }
  function renderSync() {
    $("#syncOff").hidden = !!sync; $("#syncOn").hidden = !sync;
    if (sync) $("#syncShow").textContent = sync.code; else setStatus("Cet appareil n'est pas relié.");
  }
  $("#syncNew").onclick = () => connect(Core.newSyncCode(), "new");
  $("#syncJoin").onclick = () => connect($("#syncCode").value, "join");
  $("#syncCopy").onclick = () => navigator.clipboard.writeText(sync.code).then(() => toast("Code copié."), () => toast("Copie impossible : recopiez le code à la main."));
  $("#syncOffBtn").onclick = () => {
    if (!confirm("Déconnecter cet appareil ? Ses données restent ici, mais ne seront plus synchronisées.")) return;
    sync = null; try { localStorage.removeItem(SYNC_KEY); } catch (e) {}
    renderSync();
  };
  // Envoi immédiat si on quitte l'appli avec une saisie en attente (le navigateur mobile gèle vite la page) ;
  // réception au retour sur l'appli, au clic dans la fenêtre, et toutes les 15 s tant qu'elle est affichée.
  addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") return syncNow();
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; persist(true); syncNow(); }
  });
  addEventListener("focus", () => syncNow());
  addEventListener("online", () => syncNow());
  setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, 15000);

  /* ---------- Démarrage ---------- */
  route();
  renderSync();
  try { const c = localStorage.getItem(SYNC_KEY); if (c) connect(c, "resume"); } catch (e) {}
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.__app = { db: () => db, cur }; // pour les tests automatisés
})();
