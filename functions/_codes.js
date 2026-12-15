// Kortingscodes die de eigenaar in het beheer maakt: percentage of vast bedrag, voor alles of een deel van het assortiment,
// optioneel voor een klantgroep, in een periode en met een maximum aantal keer te gebruiken.
export const SLEUTEL_CODES = "beheer:codes";
const tekst = (x, n) => String(x == null ? "" : x).trim().slice(0, n);
const datum = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : "");
export const normKCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);

export async function laadCodes(env) { try { const r = env.ORDERS && await env.ORDERS.get(SLEUTEL_CODES); return r ? JSON.parse(r) : []; } catch (e) { return []; } }
export function schoonCodes(lijst) {
  const gezien = new Set(), uit = [];
  for (const c of (Array.isArray(lijst) ? lijst : []).slice(0, 200)) {
    const code = normKCode(c && c.code); if (!code || gezien.has(code)) continue; gezien.add(code);
    uit.push({
      code, label: tekst(c.label, 60), soort: c.soort === "bedrag" ? "bedrag" : "percent",
      percent: Math.min(90, Math.max(0, Number(c.percent) || 0)), bedrag_cent: Math.min(1000000, Math.max(0, Math.round(Number(c.bedrag_cent)) || 0)),
      categorie: tekst(c.categorie, 60), sub: tekst(c.sub, 80), merk: tekst(c.merk, 60), groep: tekst(c.groep, 40),
      refs: (Array.isArray(c.refs) ? c.refs : String(c.refs || "").split(/[,;\n]+/)).map((x) => tekst(x, 60)).filter(Boolean).slice(0, 200),
      van: datum(c.van), tot: datum(c.tot), min_cent: Math.min(10000000, Math.max(0, Math.round(Number(c.min_cent)) || 0)),
      max_totaal: Math.max(0, Math.round(Number(c.max_totaal)) || 0), max_klant: Math.max(0, Math.round(Number(c.max_klant)) || 0),
      niet_op_korting: c.niet_op_korting !== false, combineer_punten: !!c.combineer_punten, actief: c.actief !== false
    });
  }
  return uit;
}

const gebrKey = (code) => "codegebruik:" + code;
export async function laadGebruik(env, code) { try { const r = await env.ORDERS.get(gebrKey(code)); return r ? JSON.parse(r) : { totaal: 0, klanten: {} }; } catch (e) { return { totaal: 0, klanten: {} }; } }
export async function telGebruik(env, code, email) {
  const g = await laadGebruik(env, code); g.totaal++; const e = String(email || "").toLowerCase(); g.klanten[e] = (g.klanten[e] || 0) + 1;
  await env.ORDERS.put(gebrKey(code), JSON.stringify(g));
}

// Zoekt de code op en controleert de voorwaarden die niet van de mand afhangen.
export async function zoekCode(env, code, email, groepen) {
  const c = normKCode(code); if (!c) return null;
  const r = (await laadCodes(env)).find((x) => x.code === c);
  if (!r || !r.actief) return { fout: "Deze code kennen we niet of is niet meer geldig." };
  const vandaag = new Date().toISOString().slice(0, 10);
  if (r.van && vandaag < r.van) return { fout: "Deze code is nog niet geldig. Hij start op " + r.van.split("-").reverse().join("/") + "." };
  if (r.tot && vandaag > r.tot) return { fout: "Deze code is verlopen." };
  if (r.groep && !(groepen || []).includes(r.groep)) return { fout: email ? "Deze code is niet geldig voor jouw account." : "Meld je aan om deze code te gebruiken." };
  if (r.max_totaal || (r.max_klant && email)) {
    const g = await laadGebruik(env, r.code);
    if (r.max_totaal && g.totaal >= r.max_totaal) return { fout: "Deze code is niet meer beschikbaar." };
    if (r.max_klant && email && (g.klanten[String(email).toLowerCase()] || 0) >= r.max_klant) return { fout: "Je hebt deze code al gebruikt." };
  }
  return { regel: r };
}

// Berekent de korting (excl. BTW, cent) op de regels van de mand.
export function codeKorting(r, regels) {
  const gelijk = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const geldig = regels.filter((x) => !x.bon && (!r.categorie || gelijk(x.categorie, r.categorie)) && (!r.sub || gelijk(x.sub, r.sub)) && (!r.merk || gelijk(x.merk, r.merk)) &&
    (!r.refs.length || r.refs.some((z) => gelijk(x.sku, z))));
  const komt = geldig.filter((x) => !(r.niet_op_korting && x.korting > 0));
  const basis = komt.reduce((a, x) => a + x.totaal_cent, 0);
  const alles = regels.filter((x) => !x.bon).reduce((a, x) => a + x.totaal_cent, 0);
  if (!geldig.length) return { fout: "Deze code geldt niet voor de artikelen in je winkelmand." };
  if (!basis) return { fout: "Deze code geldt niet op artikelen die al korting hebben." };
  if (r.min_cent && alles < r.min_cent) return { fout: "Deze code geldt vanaf een bestelling van " + (r.min_cent / 100).toLocaleString("nl-BE", { style: "currency", currency: "EUR" }) + " excl. BTW." };
  const cent = r.soort === "bedrag" ? Math.min(r.bedrag_cent, basis) : Math.round((basis * r.percent) / 100);
  return { cent };
}
