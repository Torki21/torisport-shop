// Past de prijsregels (prijsregels.json: marge en kortingen) toe op de producten.
// products.json bevat de adviesprijs incl. BTW (prijs_incl) en excl. BTW (prijs). Hier komt de verkoopprijs uit.
export const BTW_FACTOR = 1.21;
const r2 = (x) => Math.round(x * 100) / 100;

import { laadKvPrijsregels } from "./_beheer.js";

export async function laadPrijsregels(env, origin) {
  const kv = await laadKvPrijsregels(env);          // bewaard via de beheerpagina
  if (kv) return kv;
  try { const r = await env.ASSETS.fetch(new URL("/prijsregels.json", origin)); if (r.ok) return await r.json(); } catch (e) {}
  return { marge: 1, kortingen: [] };
}

export function vandaag() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels" }).format(new Date());   // jjjj-mm-dd
}

// Een korting mag voor meerdere categorieën, subcategorieën of merken gelden (lijst). Een enkele tekst (oudere instelling) blijft werken.
const inLijst = (val, x) => { const l = (Array.isArray(val) ? val : [val]).filter(Boolean); return !l.length || l.includes(x); };
export function kortingVoor(regels, p, v, groepen = [], dag = vandaag()) {
  let best = 0;
  for (const k of regels.kortingen || []) {
    if (k.actief === false || !(Number(k.percent) > 0)) continue;
    if (k.groep && !groepen.includes(k.groep)) continue;      // enkel voor leden van die klantgroep
    if (!inLijst(k.categorie, p.categorie)) continue;
    if (!inLijst(k.sub, p.sub)) continue;
    { const mk = (Array.isArray(k.merk) ? k.merk : [k.merk]).filter(Boolean).map((x) => String(x).toLowerCase()); if (mk.length && !mk.includes(String(p.merk || "").toLowerCase())) continue; }
    if (Array.isArray(k.refs) && k.refs.length && !k.refs.map((x) => String(x).toLowerCase()).includes(String(v.sku || "").toLowerCase())) continue;
    if (k.van && dag < k.van) continue;
    if (k.tot && dag > k.tot) continue;
    best = Math.max(best, Math.min(Number(k.percent), 90));
  }
  return best;
}

export function berekenPrijs(bronIncl, marge, korting) {
  const basis = r2(bronIncl * (marge || 1));
  const incl = r2(basis * (1 - korting / 100));
  return { prijs_basis_incl: basis, prijs_incl: incl, prijs: r2(incl / BTW_FACTOR) };
}

export function pasPrijsregelsToe(producten, regels, groepen = []) {
  return producten.map((p) => ({
    ...p,
    varianten: (p.varianten || []).map((v) => {
      const bron = v.prijs_incl != null ? v.prijs_incl : r2(v.prijs * BTW_FACTOR);
      const k = kortingVoor(regels, p, v, groepen);
      return { ...v, bron_incl: bron, marge: regels.marge || 1, korting: k, ...berekenPrijs(bron, regels.marge, k) };
    })
  }));
}
