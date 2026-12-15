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
