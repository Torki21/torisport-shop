// Cadeaubonnen van Torisport: een code met saldo, bruikbaar op de website en (via het beheer) in de winkel.
// KV: "bon:<CODE>" = { code, bedrag_cent, aangemaakt, vervalt, bron, ref, koper_email, naam, email, boodschap, notitie, historiek[] }
// historiek: { type: "aankoop" | "gebruik" | "winkel" | "correctie", cent (+/-), status?, ref?, t }
export const BON_BTW = 21;     // een bon wordt behandeld als verkoop aan 21% BTW (enkelvoudige bon). Controleer dit met je boekhouder.
const TTL_NA_VERVAL = 60 * 60 * 24 * 365 * 3;
const DAG = 864e5;
const ALF = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const toonCode = (c) => { c = normCode(c); return c.startsWith("TORI") && c.length === 12 ? `TORI-${c.slice(4, 8)}-${c.slice(8)}` : c; };
export function nieuweBonCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  const s = Array.from(b).map((x) => ALF[x % ALF.length]).join("");
  return `TORI${s}`;
}
const sleutel = (c) => "bon:" + normCode(c);
export async function laadBon(env, code) { try { const r = await env.ORDERS.get(sleutel(code)); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
export const bewaarBon = (env, b) => env.ORDERS.put(sleutel(b.code), JSON.stringify(b), { expirationTtl: Math.max(60, Math.round((Date.parse(b.vervalt) - Date.now()) / 1000) + TTL_NA_VERVAL) });

// Beschikbaar saldo (cent). Een gereserveerd gebruik (bestelling nog niet betaald) telt 2 dagen mee.
export function bonSaldo(b, nu = Date.now()) {
  let s = 0;
  for (const h of (b && b.historiek) || []) {
    if (h.type === "gebruik" && h.status === "gereserveerd" && nu - h.t > 2 * DAG) continue;
    s += h.cent;
  }
  return Math.max(0, s);
}
export const bonGeldig = (b, nu = Date.now()) => !!b && Date.parse(b.vervalt) > nu;

export function vervalDatum(maanden, vanaf = new Date()) { const d = new Date(vanaf); d.setMonth(d.getMonth() + maanden); return d.toISOString(); }

export async function maakBon(env, w, o) {
  // o: { cent, bron, ref, koper_email, naam, email, boodschap, notitie }
  let code = "";
  for (let i = 0; i < 6; i++) { code = nieuweBonCode(); if (!(await laadBon(env, code))) break; }
  const nu = Date.now();
  const b = { code, bedrag_cent: o.cent, aangemaakt: new Date(nu).toISOString(), vervalt: vervalDatum(w.bonnen.geldigMaanden), bron: o.bron || "web", ref: o.ref || "",
    koper_email: o.koper_email || "", naam: String(o.naam || "").slice(0, 80), van: String(o.van || "").slice(0, 80), email: String(o.email || "").slice(0, 120), boodschap: String(o.boodschap || "").slice(0, 400), notitie: String(o.notitie || "").slice(0, 200),
    historiek: [{ type: "aankoop", cent: o.cent, ref: o.ref || "", t: nu }] };
  await bewaarBon(env, b);
  return b;
}

// Bedrag excl. BTW van een bon zodat excl. + 21% BTW exact het bedrag incl. geeft.
export function bonExcl(centIncl) {
  const g = Math.round(centIncl / (1 + BON_BTW / 100));
  for (const x of [g, g - 1, g + 1, g - 2, g + 2]) if (x + Math.round((x * BON_BTW) / 100) === centIncl) return x;
  return g;
}

// Controleert en schoont een bonregel uit de winkelmand
export function schoneBonRegel(r, w) {
  const cent = Math.round(Number(r.bon_cent != null ? r.bon_cent : (r.bon && r.bon.cent)));
  if (!w.bonnen.actief || !w.bonnen.bedragen.includes(cent)) throw new Error("Dit bedrag is niet beschikbaar voor een cadeaubon.");
  const b = r.bon || {};
  const t = (x, n) => String(x == null ? "" : x).trim().slice(0, n);
  const email = t(b.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Controleer het e-mailadres van de ontvanger van de cadeaubon.");
  return { cent, van: t(b.van, 80), naam: t(b.naam, 80), email, boodschap: t(b.boodschap, 400) };
}
