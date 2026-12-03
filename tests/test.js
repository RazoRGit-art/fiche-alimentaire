// Lancer : node tests/test.js
global.LZString = require("../vendor/lz-string.min.js");
const XLSX = require("../vendor/xlsx.full.min.js");
const assert = require("assert");
const C = require("../core.js");

// Semaine « entièrement remplie » : 42 cases multilignes, accents, guillemets, emoji, texte long, formules.
const w = C.newWeek("2026-11-16");
w.objectif = "Perte de poids — 2 kg"; w.ration = "1800 kcal « modérée »"; w.pd = "72,4"; w.pf = "71.8";
for (let r = 0; r < 6; r++) for (let d = 0; d < 7; d++)
  w.cells[r][d] = `L${r}C${d} : œuf, crème, "pain" 50g;\nligne 2 😀 éàç ${"mot ".repeat(r * 20)}`;
w.cells[0][0] = "=HYPERLINK(\"http://x\")";

// 1. Aller-retour lien de partage
const enc = C.encodeWeek(w), url = "https://x.github.io/fiche/#s=" + enc;
assert(/^[A-Za-z0-9+\-$]+$/.test(enc), "encodage URL-safe");
const back = C.decodeWeek(url.split("#s=")[1]);
assert.deepStrictEqual({ ...back, id: 0 }, { ...w, id: 0 }, "semaine identique après aller-retour");
console.log("lien :", enc.length, "caractères pour", JSON.stringify(w.cells).length, "octets de données");

// 2. Lien corrompu / hostile -> null, jamais d'exception
for (const bad of ["", "abc", "N4Ig", enc.slice(0, 40), "%%%"]) assert.strictEqual(C.decodeWeek(bad), null);
assert.strictEqual(C.decodeWeek(LZString.compressToEncodedURIComponent('{"s":"pas une date"}')), null);
const odd = C.decodeWeek(LZString.compressToEncodedURIComponent('{"s":"2026-11-18","c":[[1,{}],"x"],"o":5}'));
assert(odd.start === "2026-11-16" && odd.cells.length === 6 && odd.cells.every(r => r.length === 7 && r.every(c => c === "")), "normalisation");

// 3. Dates
assert.strictEqual(C.monday("2026-11-22"), "2026-11-16"); // dimanche -> lundi
assert.strictEqual(C.addDays("2026-12-28", 6), "2027-01-03");
assert.strictEqual(C.fr(C.addDays("2026-02-23", 6)), "01/03/2026");

// 4. Excel : écriture puis relecture, une feuille par semaine
const w2 = C.newWeek("2026-11-23", w);
const wb = XLSX.utils.book_new();
[w, w2].forEach((x, i) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(C.toRows(x)), "Sem " + i));
const rb = XLSX.read(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
assert.strictEqual(rb.SheetNames.length, 2);
const rows = XLSX.utils.sheet_to_json(rb.Sheets["Sem 0"], { header: 1, blankrows: true, defval: "" });
const exp = C.toRows(w).map(r => r.map(String));
assert.deepStrictEqual(rows.map(r => r.map(String)).slice(0, exp.length).map((r, i) => r.slice(0, exp[i].length)), exp, "xlsx = tableau");
assert.strictEqual(rb.Sheets["Sem 0"].B6.t, "s", "'=…' reste du texte, pas une formule");
assert.strictEqual(rows[4][1], "Lundi 16/11");

// 5. CSV
const csv = C.toCSV(w);
assert(csv.split("\r\n")[0].includes("16/11/2026 AU 22/11/2026"));
assert(csv.includes("'=HYPERLINK"), "CSV neutralise les formules");
assert(csv.includes('""pain""'), "guillemets échappés");
// 6. Rappel : regroupement repas / heure, lignes vides ignorées, « ; » dans la quantité conservé
const plan = C.parsePlan("Petit déj ; 05h15 ; Fruit ; Banane\n ; 07h00 ; Boissons ; eau\n\n ; ; Laitier ; skyr; 100g\nDîner ; 20h ; Légume ; 200g\n ; fin ; Boisson ; eau");
assert.deepStrictEqual(plan, [
  { repas: "Petit déj", slots: [{ heure: "05h15", items: [["Fruit", "Banane"]] }, { heure: "07h00", items: [["Boissons", "eau"], ["Laitier", "skyr; 100g"]] }] },
  { repas: "Dîner", slots: [{ heure: "20h", items: [["Légume", "200g"]] }, { heure: "fin", items: [["Boisson", "eau"]] }] },
]);
assert.deepStrictEqual(C.parsePlan(""), []);
assert.deepStrictEqual(C.cleanPlan({ lignes: 5, date: "x" }), { date: "x", besoins: "", comm: "", lignes: "" });
// 7. Fusion entre appareils
const MONDAYS = { a: "2026-11-02", b: "2026-11-09", c: "2026-11-16", d: "2026-11-23" };
const wk = (id, t, o) => ({ ...C.newWeek(MONDAYS[id] || "2026-11-30"), id, t, objectif: o });
const A = { weeks: { a: wk("a", 10, "A-vieux"), b: wk("b", 5, "B"), d: wk("d", 5, "D") }, deleted: {}, plan: { lignes: "x" }, planT: 1 };
const B = { weeks: { a: wk("a", 20, "A-neuf"), c: wk("c", 1, "C"), d: wk("d", 9, "D") }, deleted: { b: 6, d: 8 }, plan: { lignes: "y" }, planT: 2 };
const M = C.mergeDb(A, B);
assert.deepStrictEqual(Object.keys(M.weeks), ["a", "c", "d"], "b supprimée après modif, d modifiée après suppression");
assert.strictEqual(M.weeks.a.objectif, "A-neuf");
assert.strictEqual(M.plan.lignes, "y");
assert.strictEqual(JSON.stringify(C.mergeDb(A, B)), JSON.stringify(C.mergeDb(B, A)), "fusion symétrique et canonique");
assert.strictEqual(JSON.stringify(C.mergeDb(M, {})), JSON.stringify(M), "idempotente");
assert(C.isBlank(C.newWeek("2026-11-16")) && !C.isBlank(M.weeks.a));
// Même lundi sur deux appareils (ids différents) -> une seule fiche, cases réunies, et ça tient dans les deux sens
const pc = wk("pc", 50, "Obj PC"), tel = wk("tel", 60, "");
pc.cells[0][0] = "PC lundi"; tel.cells[0][1] = "Tel mardi"; tel.cells[0][0] = "";
const P = { weeks: { pc } }, T = { weeks: { tel } }, PT = C.mergeDb(P, T);
assert.deepStrictEqual(Object.keys(PT.weeks), ["tel"]);
assert.deepStrictEqual([PT.weeks.tel.objectif, PT.weeks.tel.cells[0][0], PT.weeks.tel.cells[0][1]], ["Obj PC", "PC lundi", "Tel mardi"]);
assert.strictEqual(JSON.stringify(PT), JSON.stringify(C.mergeDb(T, P)), "symétrique");
assert.strictEqual(JSON.stringify(C.mergeDb(T, PT)), JSON.stringify(PT), "l'ancienne copie du tél ne gagne pas sur la fusion");
assert.strictEqual(JSON.stringify(C.mergeDb(P, PT)), JSON.stringify(PT), "ni celle du PC");
// Même semaine modifiée sur deux appareils : fusion case par case, la saisie la plus récente gagne
const base = wk("s", 10, "obj");
const pcS = JSON.parse(JSON.stringify(base)), telS = JSON.parse(JSON.stringify(base));
pcS.cells[0][0] = "PC lundi"; pcS.f["0,0"] = 100; pcS.cells[1][1] = "PC v1"; pcS.f["1,1"] = 100; pcS.t = 100;
telS.cells[2][3] = "Tel mercredi"; telS.f["2,3"] = 90; telS.cells[1][1] = "Tel v2"; telS.f["1,1"] = 95; telS.t = 95;
const S = C.mergeDb({ weeks: { s: pcS } }, { weeks: { s: telS } }).weeks.s;
assert.deepStrictEqual([S.cells[0][0], S.cells[2][3], S.cells[1][1], S.objectif, S.t], ["PC lundi", "Tel mercredi", "PC v1", "obj", 100]);
const SM = C.mergeDb({ weeks: { s: pcS } }, { weeks: { s: telS } });
assert.strictEqual(JSON.stringify(SM), JSON.stringify(C.mergeDb({ weeks: { s: telS } }, { weeks: { s: pcS } })), "symétrique");
assert.strictEqual(JSON.stringify(C.mergeDb(SM, { weeks: { s: telS } })), JSON.stringify(SM), "stable");
// Anciennes données sans dates par case : comportement d'avant (la semaine la plus récente gagne)
assert.strictEqual(C.mergeDb({ weeks: { a: wk("a", 1, "vieux") } }, { weeks: { a: wk("a", 2, "neuf") } }).weeks.a.objectif, "neuf");
// Appareil resté sur l'ancienne version (fiche sans dates par case, modifiée après) : sa saisie n'est pas écrasée
const oldDev = JSON.parse(JSON.stringify(pcS)); oldDev.f = {}; oldDev.t = 200; oldDev.cells[0][0] = "ancien appareil";
assert.strictEqual(C.mergeDb({ weeks: { s: pcS } }, { weeks: { s: oldDev } }).weeks.s.cells[0][0], "ancien appareil");

// 8. Chiffrement : aller-retour, mauvaise clé refusée, code normalisé
(async () => {
  const code = C.newSyncCode();
  assert(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code), code);
  const k1 = await C.deriveSync(code), k2 = await C.deriveSync(code.toLowerCase().replace(/-/g, " "));
  assert.strictEqual(k1.id, k2.id); assert(/^[0-9a-f]{64}$/.test(k1.id));
  const box = await C.seal(k1.key, M);
  assert.deepStrictEqual(await C.unseal(k2.key, box), M);
  await assert.rejects(C.unseal((await C.deriveSync(C.newSyncCode())).key, box));
  console.log("OK : tous les tests passent");
})().catch((e) => { console.error(e); process.exit(1); });
