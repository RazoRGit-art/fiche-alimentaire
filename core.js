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
    cells: blankCells(), pd: "", pf: "", t: 0, f: {},
  });
  // Champs d'une semaine, chacun daté (w.f[k] = ms de dernière saisie) pour fusionner case par case. Case = "ligne,jour".
  const FIELDS = ["start", "objectif", "ration", "pd", "pf", ...ROWS.flatMap((_, r) => DAYS.map((_, d) => r + "," + d))];
  const getF = (w, k) => { const [r, d] = k.split(","); return d === undefined ? w[k] : w.cells[r][d]; };
  const setF = (w, k, v) => { const [r, d] = k.split(","); if (d === undefined) w[k] = v; else w.cells[r][d] = v; };
  const stamps = (f) => { const o = {}; if (f && typeof f === "object") for (const k of FIELDS) if (num(f[k])) o[k] = num(f[k]); return o; };

  // Valide / normalise une semaine venant de l'extérieur (lien, JSON). Renvoie null si inutilisable.
  const str = (v) => (typeof v === "string" ? v.slice(0, MAX) : "");
  function sanitize(w) {
    if (!w || typeof w !== "object" || !parse(w.start)) return null;
    const c = Array.isArray(w.cells) ? w.cells : [];
    return {
      id: typeof w.id === "string" && w.id ? w.id.slice(0, 64) : newId(),
      start: monday(w.start), objectif: str(w.objectif), ration: str(w.ration), pd: str(w.pd).slice(0, 20), pf: str(w.pf).slice(0, 20),
      cells: ROWS.map((_, r) => DAYS.map((_, d) => str(Array.isArray(c[r]) ? c[r][d] : ""))),
      t: num(w.t), // date de dernière modification (ms), sert à la fusion entre appareils
      f: stamps(w.f),
    };
  }
  const num = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : 0);
  const isBlank = (w) => !w.objectif && !w.ration && !w.pd && !w.pf && w.cells.every((r) => r.every((c) => !c));
  // Logo : uniquement une image intégrée (data:), jamais une URL externe (fuite réseau + canvas « tainted »).
  const cleanSettings = (s) => {
    s = s || {};
    return { nom: str(s.nom).slice(0, 80), logo: typeof s.logo === "string" && s.logo.startsWith("data:image/") ? s.logo : "" };
  };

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

  /* ---------- Synchro entre appareils ---------- */
  // Fusion de deux bases : par semaine la plus récemment modifiée gagne, une suppression plus récente l'emporte ;
  // rappel et réglages : le plus récent gagne. Sortie canonique (ordre trié) pour comparer par JSON.stringify.
  function mergeDb(a, b) {
    const deleted = {}, weeks = {};
    for (const src of [a.deleted, b.deleted]) for (const [id, t] of Object.entries(src || {})) deleted[id] = Math.max(deleted[id] || 0, num(t));
    for (const src of [a.weeks, b.weeks]) for (const [id, raw] of Object.entries(src || {})) {
      const w = sanitize({ ...raw, id }), o = weeks[id];
      if (!w) continue;
      if (!o) { weeks[id] = w; continue; }
      // Même semaine modifiée des deux côtés : case par case, la saisie la plus récente gagne ;
      // à égalité (anciennes données sans dates par case), la version la plus récente de la semaine.
      // Fiche sans aucune date par case (ancienne version de l'appli) : toutes ses cases comptent à sa date t.
      const [hi, lo] = w.t > o.t || (w.t === o.t && JSON.stringify(w) > JSON.stringify(o)) ? [w, o] : [o, w];
      const ft = (x, k) => x.f[k] || (Object.keys(x.f).length ? 0 : x.t), f = {};
      if (!Object.keys(hi.f).length && !Object.keys(lo.f).length) { weeks[id] = hi; continue; } // deux anciennes fiches : la plus récente
      for (const k of FIELDS) {
        const a = ft(hi, k), b = ft(lo, k);
        if (b > a) setF(hi, k, getF(lo, k));
        f[k] = Math.max(a, b);
      }
      hi.f = stamps(f); // ordre canonique
      weeks[id] = hi;
    }
    for (const id in weeks) if (deleted[id] >= weeks[id].t) delete weeks[id];
    // Deux fiches pour le même lundi (créées chacune sur un appareil avant la liaison) : on les réunit en une seule.
    // Déterministe (tri t puis id, t = max + 1) pour que chaque appareil obtienne exactement le même résultat.
    const byStart = {};
    for (const w of Object.values(weeks)) (byStart[w.start] = byStart[w.start] || []).push(w);
    for (const ws of Object.values(byStart)) {
      if (ws.length < 2) continue;
      ws.sort((x, y) => y.t - x.t || (x.id < y.id ? -1 : 1));
      const [keep, ...rest] = ws;
      keep.t = ws[0].t + 1;
      for (const o of rest) {
        for (const k of ["objectif", "ration", "pd", "pf"]) if (!keep[k]) keep[k] = o[k];
        keep.cells.forEach((r, ri) => r.forEach((c, di) => { if (!c) r[di] = o.cells[ri][di]; }));
        deleted[o.id] = keep.t; delete weeks[o.id];
      }
    }
    const out = { weeks: {}, deleted: {} };
    for (const id of Object.keys(deleted).sort()) out.deleted[id] = deleted[id];
    for (const id of Object.keys(weeks).sort()) out.weeks[id] = weeks[id];
    const newer = num(b.planT) > num(a.planT) ? b : a, newerS = num(b.settingsT) > num(a.settingsT) ? b : a;
    out.plan = cleanPlan(newer.plan); out.planT = num(newer.planT);
    out.settings = cleanSettings(newerS.settings); out.settingsT = num(newerS.settingsT);
    return out;
  }

  // Code de 20 caractères (100 bits), sans caractères ambigus (0/O, 1/I/L).
  const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const normCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fmtCode = (c) => c.match(/.{1,5}/g).join("-");
  const newSyncCode = () => fmtCode([...g.crypto.getRandomValues(new Uint8Array(20))].map((b) => ALPHA[b % ALPHA.length]).join(""));
  // Du code on dérive (PBKDF2) la clé de chiffrement AES-GCM et l'identifiant du document : le serveur ne voit jamais le code.
  async function deriveSync(code) {
    const enc = new TextEncoder(), s = g.crypto.subtle;
    const base = await s.importKey("raw", enc.encode(normCode(code)), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await s.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("fiche-alimentaire-sync-v1"), iterations: 210000 }, base, 512));
    return {
      key: await s.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]),
      id: [...bits.slice(32)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    };
  }
  const toB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return g.btoa(s); };
  const fromB64 = (s) => Uint8Array.from(g.atob(s), (c) => c.charCodeAt(0));
  async function seal(key, obj) {
    const iv = g.crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await g.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, g.LZString.compressToUint8Array(JSON.stringify(obj))));
    const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
    return toB64(all);
  }
  async function unseal(key, b64) {
    const all = fromB64(b64);
    const pt = await g.crypto.subtle.decrypt({ name: "AES-GCM", iv: all.subarray(0, 12) }, key, all.subarray(12));
    return JSON.parse(g.LZString.decompressFromUint8Array(new Uint8Array(pt)));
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

  const api = { ROWS, DAYS, FIELDS, iso, parse, addDays, monday, fr, frShort, newId, newWeek, sanitize, isBlank, cleanSettings, cleanPlan, parsePlan, mergeDb, normCode, fmtCode, newSyncCode, deriveSync, seal, unseal, encodeWeek, decodeWeek, title, dayLabel, toRows, toCSV };
  if (typeof module !== "undefined") module.exports = api; else g.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
