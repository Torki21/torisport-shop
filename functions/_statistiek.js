// Verkoopstatistieken: een compact "register" van alle betaalde bestellingen, bewaard zonder vervaldatum.
// (De bestellingen zelf verdwijnen na een jaar uit de opslag, dit register blijft.)
import { laadRetouren } from "./api/retour.js";

export const SLEUTEL_STAT = "stat:orders";
const schoon = (x, n) => String(x == null ? "" : x).trim().slice(0, n);

export function compactBestelling(o) {
  const k = o.klant || {};
  return {
    ref: o.ref, t: Date.parse(o.aangemaakt) || 0, tot: o.totaal_cent || 0, btw: o.btw_cent || 0, verz: o.verzending_cent || 0, toe: o.toeslag_cent || 0,
    ck: o.codekorting_cent || 0, pk: o.puntenkorting_cent || 0, code: o.code_korting ? schoon(o.code_korting.code, 30) : "",
    bon: o.bon_cent || 0, teg: o.tegoed_cent || 0, mol: o.te_betalen_cent != null ? o.te_betalen_cent : (o.totaal_cent || 0),
    afh: o.afhalen ? 1 : 0, m: schoon(o.betaalmethode, 30), kt: schoon(k.klanttype, 20), land: schoon(k.land, 40), mail: schoon(k.email, 120).toLowerCase(),
    naam: schoon(k.bedrijf || k.naam, 80), verl: o.btw && o.btw.verlegd ? 1 : 0, gr: (o.klantgroepen || []).slice(0, 5).map((x) => schoon(x, 40)),
    r: (o.regels || []).map((x) => ({ t: schoon(x.titel, 120), v: schoon(x.variant, 60), s: schoon(x.sku, 40), m: schoon(x.merk, 40), c: schoon(x.categorie, 40), u: schoon(x.sub, 50), a: x.aantal || 0, p: x.totaal_cent || 0, b: x.bon ? 1 : 0 }))
  };
}

export async function laadRegister(env) { try { return JSON.parse((await env.ORDERS.get(SLEUTEL_STAT)) || "[]"); } catch (e) { return []; } }
export async function voegToeAanRegister(env, bestellingen) {
  const lijst = await laadRegister(env), per = new Map(lijst.map((x) => [x.ref, x]));
  for (const o of bestellingen) if (o && o.betaald) per.set(o.ref, compactBestelling(o));
  await env.ORDERS.put(SLEUTEL_STAT, JSON.stringify([...per.values()].sort((a, b) => a.t - b.t).slice(-30000)));
  return per.size;
}

export async function statistiekData(env) {
  const retouren = (await laadRetouren(env)).map((r) => ({ id: r.id, ref: r.ref, status: r.status, afhandeling: r.afhandeling || "", t: r.t || 0, afgehandeld: r.afgehandeld || 0, bedrag_cent: r.bedrag_cent || 0,
    reden: schoon(r.reden, 80), items: (r.items || []).map((i) => ({ t: schoon(i.titel, 120), s: schoon(i.sku, 40), a: i.aantal || 0, p: (i.stuk_cent || 0) * (i.aantal || 0) })) }));
  return { orders: await laadRegister(env), retouren };
}

// Bestaande bestellingen in het register zetten, stap voor stap (max. 40 per aanroep omwille van de limieten van Cloudflare).
export async function herbouwStap(env, cursor) {
  const r = await env.ORDERS.list({ prefix: "TS-", cursor: cursor || undefined, limit: 40 }), gevonden = [];
  for (const k of r.keys) { try { const o = JSON.parse((await env.ORDERS.get(k.name)) || "null"); if (o && o.betaald && o.regels) gevonden.push(o); } catch (e) {} }
  const totaal = gevonden.length ? await voegToeAanRegister(env, gevonden) : (await laadRegister(env)).length;
  return { ok: true, verwerkt: gevonden.length, totaal, cursor: r.list_complete ? "" : (r.cursor || ""), klaar: !!r.list_complete || !r.cursor };
}

// ---- Toegangscode voor de statistieken (apart van de gewone beheer-login) ----
// Bewaard als PBKDF2-hash in KV; na 5 foute pogingen is de toegang 15 minuten geblokkeerd.
const SLEUTEL_CODE = "beheer:statcode", SLEUTEL_POGING = "beheer:statpogingen";
const hexVan = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
async function hashCode(code, zout) {
  const sl = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(code)), "PBKDF2", false, ["deriveBits"]);
  return hexVan(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(zout), iterations: 100000 }, sl, 256));
}
const gelijk = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
export async function statCodeIngesteld(env) { return !!(await env.ORDERS.get(SLEUTEL_CODE)); }
// Geeft { ok:true } als er geen code is ingesteld of de code klopt; anders { ok:false, fout, vergrendeld:true }.
export async function statToegang(env, code) {
  const opgeslagen = await env.ORDERS.get(SLEUTEL_CODE);
  if (!opgeslagen) return { ok: true, ingesteld: false };
  let p = { n: 0, tot: 0 }; try { p = JSON.parse((await env.ORDERS.get(SLEUTEL_POGING)) || "") || p; } catch (e) {}
  if (p.tot && p.tot > Date.now()) return { ok: false, ingesteld: true, vergrendeld: true, fout: "Te veel foute pogingen. Probeer het over " + Math.ceil((p.tot - Date.now()) / 60000) + " minuten opnieuw." };
  const c = JSON.parse(opgeslagen);
  if (code && gelijk(await hashCode(code, c.zout), c.hash)) { if (p.n) await env.ORDERS.delete(SLEUTEL_POGING); return { ok: true, ingesteld: true }; }
  const n = (p.tot && p.tot <= Date.now() ? 0 : p.n || 0) + 1;
  await env.ORDERS.put(SLEUTEL_POGING, JSON.stringify(n >= 5 ? { n: 0, tot: Date.now() + 15 * 60000 } : { n, tot: 0 }), { expirationTtl: 3600 });
  return { ok: false, ingesteld: true, vergrendeld: true, fout: code ? "Die code klopt niet." : "" };
}
// Code instellen, wijzigen (huidige code nodig) of verwijderen (nieuwe code leeg).
export async function statCodeInstellen(env, huidig, nieuw) {
  const t = await statToegang(env, huidig); if (!t.ok) return t;
  nieuw = String(nieuw || "").trim();
  if (!nieuw) { await env.ORDERS.delete(SLEUTEL_CODE); return { ok: true, ingesteld: false }; }
  if (nieuw.length < 4 || nieuw.length > 64) return { ok: false, fout: "Kies een code van minstens 4 tekens." };
  const zout = hexVan(crypto.getRandomValues(new Uint8Array(16)));
  await env.ORDERS.put(SLEUTEL_CODE, JSON.stringify({ zout, hash: await hashCode(nieuw, zout) }));
  return { ok: true, ingesteld: true };
}
