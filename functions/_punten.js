// Spaarpunten: instellingen, berekening en klantensaldo.
// Beheerder stelt in hoeveel punten per bestede euro (excl. BTW) per categorie en klantgroep, en wat een punt waard is.
export const SLEUTEL_PUNTEN = "beheer:punten";
const DAG = 864e5;

export const STANDAARD_PUNTEN = {
  actief: false,
  centPerPunt: 1,         // waarde van 1 punt in eurocent (1 = 100 punten zijn 1 euro)
  wachtDagen: 14,         // punten zijn pas bruikbaar na deze periode (de bedenktijd bij retour)
  geldigMaanden: 12,      // punten vervallen na zoveel maanden (0 = nooit)
  minInwisselen: 500,     // minimum aantal punten om in te wisselen
  maxPct: 10,             // maximaal % van het subtotaal (excl. BTW) dat met punten betaald mag worden
  nietOpKorting: true,    // geen punten op artikelen die al korting hebben
  regels: [
    { categorie: "", groep: "", ppe: 1, actief: true },
    { categorie: "Snaren", groep: "Bespanners", ppe: 2, actief: true }
  ]
};

export function schoonPuntenInst(x) {
  const n = (v, min, max, std) => { v = Number(v); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : std; };
  x = x || {};
  return {
    actief: !!x.actief,
    centPerPunt: n(x.centPerPunt, 0.1, 100, 1),
    wachtDagen: Math.round(n(x.wachtDagen, 0, 90, 14)),
    geldigMaanden: Math.round(n(x.geldigMaanden, 0, 60, 12)),
    minInwisselen: Math.round(n(x.minInwisselen, 0, 100000, 500)),
    maxPct: n(x.maxPct, 0, 100, 10),
    nietOpKorting: x.nietOpKorting !== false,
    regels: (Array.isArray(x.regels) ? x.regels : []).slice(0, 60).map((r) => ({
      categorie: String((r && r.categorie) || "").slice(0, 60), groep: String((r && r.groep) || "").slice(0, 40),
      ppe: n(r && r.ppe, 0, 100, 0), actief: !(r && r.actief === false)
    }))
  };
}

export async function laadPuntenInst(env) {
  try { const r = await env.ORDERS.get(SLEUTEL_PUNTEN); if (r) return schoonPuntenInst(JSON.parse(r)); } catch (e) {}
  return schoonPuntenInst(STANDAARD_PUNTEN);
}

// Hoogste geldende aantal punten per euro voor deze categorie en klantgroepen
export function puntenPerEuro(inst, categorie, groepen) {
  let best = 0;
  for (const r of inst.regels || []) {
    if (r.actief === false) continue;
    if (r.categorie && r.categorie !== categorie) continue;
    if (r.groep && !(groepen || []).includes(r.groep)) continue;
    if (r.ppe > best) best = r.ppe;
  }
  return best;
}

// lijnen: [{categorie, totaal_cent, korting}], pkCent = puntenkorting die over de lijnen verdeeld wordt
export function spaarPunten(inst, lijnen, groepen, pkCent = 0) {
  if (!inst.actief) return 0;
  const som = lijnen.reduce((a, l) => a + l.totaal_cent, 0) || 1;
  const factor = Math.max(0, (som - pkCent) / som);
  let punten = 0;
  for (const l of lijnen) {
    if (inst.nietOpKorting && l.korting > 0) continue;
    punten += (l.totaal_cent * factor / 100) * puntenPerEuro(inst, l.categorie, groepen);
  }
  return Math.floor(punten);
}

// ---------- klantensaldo (grootboek per e-mailadres) ----------
const sleutel = (email) => "punten:" + String(email || "").trim().toLowerCase();
export async function laadGrootboek(env, email) {
  try { const r = await env.ORDERS.get(sleutel(email)); if (r) return JSON.parse(r); } catch (e) {}
  return { entries: [] };
}
export const bewaarGrootboek = (env, email, g) => env.ORDERS.put(sleutel(email), JSON.stringify(g));

// Berekent beschikbaar, in afwachting en vervallen punten. Inwisselingen verbruiken de oudste punten eerst.
export function saldo(g, now = Date.now()) {
  const e = (g && g.entries) || [];
  const tegoeden = e.filter((x) => x.punten > 0 && (x.type === "spaar" || x.type === "correctie")).map((x) => ({ ...x, rest: x.punten }))
    .sort((a, b) => (a.beschikbaar || a.t) - (b.beschikbaar || b.t));
  let uit = 0;
  for (const x of e) {
    if (x.type === "inwissel") { if (x.status === "gereserveerd" && now - x.t > 2 * DAG) continue; uit += x.punten; }
    else if (x.type === "correctie" && x.punten < 0) uit += -x.punten;
  }
  for (const t of tegoeden) { const v = Math.min(uit, t.rest); t.rest -= v; uit -= v; }
  let beschikbaar = 0, afwachting = 0, vervalt = 0, eersteVerval = 0;
  for (const t of tegoeden) {
    if (t.rest <= 0) continue;
    if (t.vervalt && t.vervalt <= now) continue;               // verlopen
    if ((t.beschikbaar || t.t) > now) afwachting += t.rest;
    else { beschikbaar += t.rest; if (t.vervalt && (!eersteVerval || t.vervalt < eersteVerval)) { eersteVerval = t.vervalt; vervalt = t.rest; } }
  }
  return { beschikbaar, afwachting, eersteVerval, vervaltBinnenkort: vervalt };
}

// Wat mag er ingewisseld worden voor dit subtotaal? Geeft aantal punten en de korting in cent.
export function inwisselMax(inst, sal, subtotaalCent) {
  if (!inst.actief || sal.beschikbaar < inst.minInwisselen || sal.beschikbaar <= 0) return { punten: 0, cent: 0 };
  const capCent = Math.floor(subtotaalCent * inst.maxPct / 100);
  const maxPunten = Math.min(sal.beschikbaar, Math.floor(capCent / inst.centPerPunt));
  if (maxPunten < Math.max(1, inst.minInwisselen)) return { punten: 0, cent: 0 };
  return { punten: maxPunten, cent: Math.floor(maxPunten * inst.centPerPunt) };
}

export function historiek(g, n = 15) {
  return ((g && g.entries) || []).slice().sort((a, b) => b.t - a.t).slice(0, n).map((x) => ({ type: x.type, punten: x.type === "inwissel" ? -x.punten : x.punten, t: x.t, ref: x.ref || "", reden: x.reden || "", beschikbaar: x.beschikbaar || 0 }));
}
