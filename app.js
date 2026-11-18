(() => {
  const { ROWS, DAYS, newWeek, sanitize, encodeWeek, decodeWeek, addDays, monday, iso, fr, frShort, title, toRows, toCSV } = Core;
  const $ = (s) => document.querySelector(s);
  const KEY = "fiche-alimentaire-v1";
  const today = () => iso(new Date());

  /* ---------- Données ---------- */
  function load() {
    const empty = { weeks: {}, current: null, settings: { nom: "", logo: "" } };
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (!d || !d.weeks) return empty;
      for (const id in d.weeks) { const w = sanitize({ ...d.weeks[id], id }); if (w) empty.weeks[id] = w; }
      empty.current = empty.weeks[d.current] ? d.current : null;
      empty.settings = { nom: String((d.settings || {}).nom || "").slice(0, 80), logo: typeof (d.settings || {}).logo === "string" ? d.settings.logo : "" };
    } catch (e) { /* stockage vide ou illisible : on repart de zéro */ }
    return empty;
  }
  let db = load();
  let shared = null; // semaine ouverte via un lien (lecture seule), jamais enregistrée tant qu'on n'importe pas
  let tab = 0;

  const ids = () => Object.keys(db.weeks).sort((a, b) => db.weeks[b].start.localeCompare(db.weeks[a].start));
  const cur = () => shared || db.weeks[db.current];
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { toast("⚠ Sauvegarde impossible (stockage plein ou bloqué). Faites un export JSON."); }
  }
  let timer;
  const saveSoon = () => { clearTimeout(timer); timer = setTimeout(persist, 250); };
  addEventListener("pagehide", () => { clearTimeout(timer); if (!shared) persist(); });

  function add(w) { db.weeks[w.id] = w; db.current = w.id; persist(); }
  if (!ids().length) add(newWeek(monday(today())));
  if (!db.current) db.current = ids()[0];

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
  }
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
    if (t.dataset.r !== undefined) w.cells[t.dataset.r][t.dataset.c] = t.value;
    else if (["objectif", "ration", "pd", "pf"].includes(t.id)) w[t.id] = t.value;
    else return;
    if (t.classList.contains("auto")) fit(t);
    saveSoon();
  });
  $("#start").addEventListener("change", (e) => {
    if (!Core.parse(e.target.value)) { e.target.value = cur().start; return; }
    const m = monday(e.target.value);
    if (m !== e.target.value) toast("Date ramenée au lundi de la semaine.");
    cur().start = m; $("#start").value = m; $("#end").textContent = fr(addDays(m, 6));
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
        delete db.weeks[id];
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
      const ws = Object.entries(d.weeks).map(([id, w]) => sanitize({ ...w, id })).filter(Boolean);
      if (!ws.length) throw 0;
      if (!confirm(`Fusionner ${ws.length} semaine(s) avec vos données ? Les semaines de même identifiant seront remplacées.`)) return;
      ws.forEach((w) => (db.weeks[w.id] = w));
      if (d.settings) db.settings = { nom: String(d.settings.nom || "").slice(0, 80), logo: typeof d.settings.logo === "string" ? d.settings.logo : "" };
      db.current = ws[0].id; persist(); render(); dlg("#dExp").close(); toast("Sauvegarde restaurée.");
    } catch (err) { toast("Fichier de sauvegarde invalide."); }
  };

  /* ---------- Réglages (nom / logo) ---------- */
  $("#bSet").onclick = () => { $("#setNom").value = db.settings.nom; dlg("#dSet").showModal(); };
  $("#setNom").oninput = (e) => { db.settings.nom = e.target.value; renderBrand(); saveSoon(); };
  $("#setLogoDel").onclick = () => { db.settings.logo = ""; renderBrand(); persist(); };
  $("#setLogo").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(), u = URL.createObjectURL(f);
    img.onload = () => { // réduit à 300 px de large pour rester léger dans le stockage
      const s = Math.min(1, 300 / img.width), c = el("canvas", { width: Math.round(img.width * s), height: Math.round(img.height * s) });
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      db.settings.logo = c.toDataURL("image/png"); URL.revokeObjectURL(u); renderBrand(); persist();
    };
    img.onerror = () => toast("Image illisible.");
    img.src = u;
  };

  /* ---------- Démarrage ---------- */
  route();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.__app = { db: () => db, cur }; // pour les tests automatisés
})();
