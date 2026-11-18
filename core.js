// Logique pure (dates, semaine, lien de partage, lignes d'export). Utilisée par app.js et par tests/test.js.
(function (g) {
  const ROWS = ["Petit déjeuner", "Collation 10h", "Déjeuner", "Collation 16h", "Dîner", "Commentaires – Activité physique"];
  const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const MAX = 5000; // longueur max d'un champ (protège contre un lien/fichier malformé)

  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getMonth() === +m[2] - 1 ? d : null;
  };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const monday = (s) => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  const fr = (s) => { const d = parse(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const frShort = (s) => fr(s).slice(0, 5);
  const newId = () => (g.crypto && g.crypto.randomUUID ? g.crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  const blankCells = () => ROWS.map(() => DAYS.map(() => ""));
  const newWeek = (start, base) => ({
    id: newId(), start, objectif: base ? base.objectif : "", ration: base ? base.ration : "",
    cells: blankCells(), pd: "", pf: "",
  });

  // Valide / normalise une semaine venant de l'extérieur (lien, JSON). Renvoie null si inutilisable.
  const str = (v) => (typeof v === "string" ? v.slice(0, MAX) : "");
  function sanitize(w) {
    if (!w || typeof w !== "object" || !parse(w.start)) return null;
    const c = Array.isArray(w.cells) ? w.cells : [];
    return {
      id: typeof w.id === "string" && w.id ? w.id.slice(0, 64) : newId(),
      start: monday(w.start), objectif: str(w.objectif), ration: str(w.ration), pd: str(w.pd).slice(0, 20), pf: str(w.pf).slice(0, 20),
      cells: ROWS.map((_, r) => DAYS.map((_, d) => str(Array.isArray(c[r]) ? c[r][d] : ""))),
    };
  }

  // Rappel (répartition journalière de la diététicienne) : texte libre, une ligne « Repas ; Heure ; Catégorie ; Quantité ».
  const cleanPlan = (p) => {
    p = p || {};
    return { date: str(p.date).slice(0, 40), besoins: str(p.besoins), comm: str(p.comm), lignes: typeof p.lignes === "string" ? p.lignes.slice(0, 20000) : "" };
  };
  // Repas/Heure vides = identiques à la ligne du dessus. Renvoie [{ repas, slots: [{ heure, items: [[cat, val]] }] }].
  function parsePlan(text) {
    const meals = []; let m = null, s = null;
    for (const line of String(text || "").split("\n")) {
      if (!line.trim()) continue;
      const p = line.split(";"), [repas, heure, cat] = [0, 1, 2].map((i) => (p[i] || "").trim()), val = p.slice(3).join(";").trim();
      if (repas || !m) { m = { repas, slots: [] }; meals.push(m); s = null; }
      if (heure || !s) { s = { heure, items: [] }; m.slots.push(s); }
      if (cat || val) s.items.push([cat, val]);
    }
    return meals;
  }

  const encodeWeek = (w) =>
    g.LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, s: w.start, o: w.objectif, r: w.ration, c: w.cells, pd: w.pd, pf: w.pf }));
  function decodeWeek(s) {
    try {
      const j = JSON.parse(g.LZString.decompressFromEncodedURIComponent(s));
      return sanitize({ start: j.s, objectif: j.o, ration: j.r, cells: j.c, pd: j.pd, pf: j.pf });
    } catch (e) { return null; }
  }

  const title = (w) => `FICHE CONSOMMATION DE LA SEMAINE DU ${fr(w.start)} AU ${fr(addDays(w.start, 6))}`;
  const dayLabel = (w, i) => `${DAYS[i]} ${frShort(addDays(w.start, i))}`;
  // Même structure que le tableau papier ; sert à l'Excel et au CSV.
  const toRows = (w) => [
    [title(w)], ["Objectif", w.objectif], ["Ration", w.ration], [],
    ["", ...DAYS.map((_, i) => dayLabel(w, i))],
    ...ROWS.map((r, i) => [r, ...w.cells[i]]),
    [], ["Poids début de semaine (kg)", w.pd], ["Poids fin de semaine (kg)", w.pf],
  ];
  // ; = séparateur attendu par Excel en français. Préfixe ' contre l'injection de formule (=, +, -, @).
  const toCSV = (w) =>
    toRows(w).map((r) => r.map((v) => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(";")).join("\r\n");

  const api = { ROWS, DAYS, iso, parse, addDays, monday, fr, frShort, newId, newWeek, sanitize, cleanPlan, parsePlan, encodeWeek, decodeWeek, title, dayLabel, toRows, toCSV };
  if (typeof module !== "undefined") module.exports = api; else g.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
