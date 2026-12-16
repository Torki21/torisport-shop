import { berekenPrijs } from "./_prijs.js";
// Controleert vlak voor het afrekenen rechtstreeks bij tennispro of de artikelen in de winkelmand nog leverbaar zijn
// (en of de prijs nog klopt). Lukt dat niet, dan gebruiken we de gegevens uit products.json (max. 2 uur oud).
const SHOP = "https://www.tennispro.nl";

export async function haalLive(env, handle) {
  const sleutel = "live:" + handle;
  try { const c = env.ORDERS && await env.ORDERS.get(sleutel); if (c) return JSON.parse(c); } catch (e) {}
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4500);
  try {
    const r = await fetch(`${SHOP}/products/${encodeURIComponent(handle)}.js`, { signal: ctl.signal, headers: { Accept: "application/json", "User-Agent": "Torisport-webshop/1.0" } });
    if (!r.ok) return null;
    const j = await r.json();
    const uit = { varianten: (j.variants || []).map((v) => ({ id: v.id, available: !!v.available, price: v.price, compare: v.compare_at_price })) };
    try { if (env.ORDERS) await env.ORDERS.put(sleutel, JSON.stringify(uit), { expirationTtl: 60 }); } catch (e) {}   // 60 s is het minimum van KV
    return uit;
  } catch (e) { return null; } finally { clearTimeout(t); }
}

export async function verversLive(env, regels, producten) {
  try {
    if (!Array.isArray(regels)) return producten;
    const handles = new Map();
    for (const r of regels.slice(0, 40)) {
      const m = /\/products\/([^/?#]+)/.exec(String(r.url || ""));
      if (m) handles.set(r.url, m[1]);
    }
    const uniek = [...new Set(handles.values())];
    const live = new Map((await Promise.all(uniek.map(async (h) => [h, await haalLive(env, h)]))).filter((x) => x[1]));
    if (!live.size) return producten;
    return producten.map((p) => {
      return { ...p, varianten: (p.varianten || []).map((v) => {
        const h = handles.get(v.url || p.url); const l = h && live.get(h);      // bij gebundelde kleuren heeft elke variant zijn eigen link
        if (!l) return v;
        const lv = l.varianten.find((x) => x.id === v.id);
        if (!lv) return v;
        const nieuw = { ...v, op_voorraad: lv.available };
        if (!lv.available) nieuw.voorraad = 0;
        const advies = Math.max(lv.price || 0, lv.compare || 0) / 100;      // adviesprijs incl. BTW, nu bij tennispro
        if (advies > 0 && v.bron_incl > 0 && Math.abs(advies - v.bron_incl) > 0.005) Object.assign(nieuw, berekenPrijs(advies, v.marge, v.korting || 0), { bron_incl: advies });
        return nieuw;
      }) };
    });
  } catch (e) { return producten; }
}
