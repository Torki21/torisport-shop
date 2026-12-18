// Beheer: instellingen die de eigenaar op de website zelf bewaart (in KV): kortingen/marge en aanpassingen per artikel.
import { sessie } from "./_auth.js";
import { laadTeam, RECHTEN } from "./_team.js";

export const SLEUTEL_PRIJS = "beheer:prijsregels";
export const SLEUTEL_ARTIKELEN = "beheer:artikelen";
export const SLEUTEL_GROEPEN = "beheer:groepen";

export function beheerders(env) {
  return String(env.BEHEER_EMAILS || env.MAIL_NAAR || "webshop@torisport.be").split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
}
export async function beheerderSessie(env, request) {
  const s = await sessie(env, request);
  if (!s) return { ingelogd: false, mag: false };
  const email = String(s.email).toLowerCase();
  if (beheerders(env).includes(email)) return { ingelogd: true, email, mag: true, eigenaar: true, rechten: RECHTEN.map((r) => r[0]), naam: "" };
  const m = (await laadTeam(env)).find((x) => x.email === email && x.actief !== false);
  if (m) return { ingelogd: true, email, mag: true, eigenaar: false, rechten: m.rechten || [], naam: m.naam || "" };
  return { ingelogd: true, email, mag: false };
}

async function kvJson(env, sleutel) {
  try { const s = env.ORDERS && await env.ORDERS.get(sleutel); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export const laadKvPrijsregels = (env) => kvJson(env, SLEUTEL_PRIJS);
export async function laadGroepen(env) { return (await kvJson(env, SLEUTEL_GROEPEN)) || []; }
// Klantgroepen (bv. Clubs, Trainers): een klant hoort erbij via zijn e-mailadres of het domein van zijn adres.
export function groepenVan(groepen, email) {
  const e = String(email || "").trim().toLowerCase(); if (!e) return [];
  const dom = e.split("@")[1] || "";
  return (groepen || []).filter((g) => (g.emails || []).map((x) => String(x).toLowerCase()).includes(e) ||
    (g.domeinen || []).some((d) => { d = String(d).toLowerCase().replace(/^@/, ""); return d && (dom === d || dom.endsWith("." + d)); })).map((g) => g.naam);
}
export async function groepenVanKlant(env, email) { return groepenVan(await laadGroepen(env), email); }
export function schoonGroepen(g) {
  const lijst = (x) => (Array.isArray(x) ? x : String(x || "").split(/[\s,;]+/)).map((y) => String(y).trim().toLowerCase().slice(0, 120)).filter(Boolean);
  return (Array.isArray(g) ? g : []).slice(0, 30).map((x) => ({ naam: String((x && x.naam) || "").trim().slice(0, 40), emails: lijst(x && x.emails).slice(0, 2000), domeinen: lijst(x && x.domeinen).map((d) => d.replace(/^@/, "")).slice(0, 200) })).filter((x) => x.naam);
}
export async function laadArtikelAanpassingen(env) { return (await kvJson(env, SLEUTEL_ARTIKELEN)) || {}; }

// Past de aanpassingen per artikel toe (sleutel = url van het artikel). Verborgen artikelen verdwijnen.
export function pasArtikelenToe(producten, aanp) {
  if (!aanp || !Object.keys(aanp).length) return producten;
  const uit = [];
  for (const p of producten) {
    const a = aanp[p.url];
    if (!a) { uit.push(p); continue; }
    if (a.verbergen) continue;
    const q = { ...p };
    for (const veld of ["titel", "beschrijving", "punten", "specs", "categorie", "sub"]) if (a[veld] !== undefined && a[veld] !== null) q[veld] = a[veld];
    if (a.sub === "") q.sub = null;
    if (Array.isArray(a.fotos)) { q.fotos = a.fotos.slice(); q.foto = q.fotos[0] || ""; }
    uit.push(q);
  }
  return uit;
}

const tekst = (x, n) => String(x == null ? "" : x).trim().slice(0, n);
// Lijst van teksten (meerdere categorieën, subcategorieën of merken). Een enkele tekst wordt een lijst van één.
const lijstTekst = (x, n, max) => (Array.isArray(x) ? x : x ? [x] : []).map((y) => tekst(y, n)).filter(Boolean).slice(0, max);
export function schoonPrijsregels(r) {
  const uit = { marge: Math.min(5, Math.max(0.5, Number(r && r.marge) || 1)), omschrijving: ["nooit", "altijd", "auto"].includes(r && r.omschrijving) ? r.omschrijving : "auto", kortingen: [] };
  for (const k of ((r && r.kortingen) || []).slice(0, 50)) {
    const percent = Math.min(90, Math.max(0, Number(k.percent) || 0));
    const datum = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? String(d) : "");
    uit.kortingen.push({
      label: tekst(k.label, 60) || "Actie", percent, actief: k.actief !== false,
      categorie: lijstTekst(k.categorie, 60, 40), sub: lijstTekst(k.sub, 80, 80), merk: lijstTekst(k.merk, 60, 40), groep: tekst(k.groep, 40),
      refs: (Array.isArray(k.refs) ? k.refs : String(k.refs || "").split(/[,;\n]+/)).map((x) => tekst(x, 60)).filter(Boolean).slice(0, 200),
      van: datum(k.van), tot: datum(k.tot)
    });
  }
  return uit;
}
export function schoonArtikelen(a) {
  const uit = {};
  for (const [url, v] of Object.entries(a || {}).slice(0, 3000)) {
    if (!/^https?:\/\//.test(url) || !v || typeof v !== "object") continue;
    const o = {};
    if (v.titel != null) o.titel = tekst(v.titel, 200);
    if (v.beschrijving != null) o.beschrijving = tekst(v.beschrijving, 3000);
    if (Array.isArray(v.punten)) o.punten = v.punten.map((x) => tekst(x, 200)).filter(Boolean).slice(0, 30);
    if (Array.isArray(v.specs)) o.specs = v.specs.map((x) => [tekst(x && x[0], 60), tekst(x && x[1], 200)]).filter((x) => x[0] && x[1]).slice(0, 40);
    if (v.merk != null) o.merk = tekst(v.merk, 60);
    if (v.categorie != null) o.categorie = tekst(v.categorie, 60);
    if (v.sub != null) o.sub = tekst(v.sub, 80);
    if (Array.isArray(v.fotos)) o.fotos = v.fotos.map((x) => String(x || "").trim()).filter((x) => /^https:\/\/[^\s"<>]{5,500}$/.test(x) || /^\/api\/foto\/[a-f0-9]{16}$/.test(x)).slice(0, 12);
    if (v.verbergen) o.verbergen = true;
    if (Object.keys(o).length) uit[url] = o;
  }
  return uit;
}
