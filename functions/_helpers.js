import { INSTELLINGEN } from "./_instellingen.js";
import { standaardWinkel, toeslagVoor } from "./_winkel.js";
import { BON_BTW, bonExcl, schoneBonRegel } from "./_bonnen.js";
import { laadPrijsregels, pasPrijsregelsToe } from "./_prijs.js";
import { laadArtikelAanpassingen, pasArtikelenToe, groepenVanKlant } from "./_beheer.js";

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export const cent = (euro) => Math.round(Number(euro) * 100);
export const euroTekst = (c) => (c / 100).toLocaleString("nl-BE", { style: "currency", currency: "EUR" });
export const mollieBedrag = (c) => (c / 100).toFixed(2);

export function nieuweRef() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const toeval = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 5).toUpperCase();
  return `TS-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${toeval}`;
}

// Zoekt het product en de variant, en rekent alles opnieuw uit met de prijzen van de server.
// Cadeaubonnen (regel met bon_cent) zijn geen verzonden artikelen: geen verzending, geen punten, geen korting, altijd 21% BTW.
export function rekenMand(regels, producten, btwPercent = INSTELLINGEN.BTW_PERCENT, puntenKortingCent = 0, afhalen = false, winkel = null, codeKortingCent = 0) {
  const W = winkel || standaardWinkel();
  if (!Array.isArray(regels) || !regels.length) throw new Error("De winkelmand is leeg.");
  if (regels.length > INSTELLINGEN.MAX_REGELS) throw new Error("Te veel verschillende artikelen in de winkelmand.");
  const uit = [];
  let subtotaal = 0, bonEx = 0, bonIncl = 0, lijnenIncl = 0, inclOnbekend = false;
  for (const r of regels) {
    if (r && (r.bon_cent != null || r.bon)) {          // cadeaubon
      const b = schoneBonRegel(r, W), aantal = Math.floor(Number(r.aantal));
      if (!(aantal >= 1 && aantal <= 10)) throw new Error("Je kan maximaal 10 cadeaubonnen per regel bestellen.");
      const ex = bonExcl(b.cent);
      bonEx += ex * aantal; bonIncl += b.cent * aantal;
      uit.push({ bon: true, bon_gegevens: { van: b.van, naam: b.naam, email: b.email, boodschap: b.boodschap }, bon_cent: b.cent, sub: "", merk: "Torisport", titel: "Torisport cadeaubon", variant: euroTekst(b.cent), sku: "CADEAU-" + b.cent / 100, url: "cadeaubon", aantal, stuk_cent: ex, totaal_cent: ex * aantal, categorie: "Cadeaubon", korting: 0 });
      continue;
    }
    const p = producten.find((x) => x.url === r.url) || producten.find((x) => (x.varianten || []).some((vv) => vv.url === r.url));
    if (!p) throw new Error("Een artikel in je winkelmand bestaat niet meer. Ververs de pagina.");
    if (INSTELLINGEN.NIET_BESTELBAAR.includes(p.categorie)) throw new Error(`${p.titel} is enkel op offerte beschikbaar.`);
    const v = (p.varianten || []).find((x) => (x.sku && x.sku === r.sku) || x.naam === r.variant) || (p.varianten || [])[0];
    if (!v) throw new Error(`${p.titel} is niet beschikbaar.`);
    if (!v.op_voorraad) throw new Error(`${p.titel}${v.naam && v.naam !== "Default Title" ? " (" + v.naam + ")" : ""} is momenteel niet op voorraad.`);
    const aantal = Math.floor(Number(r.aantal));
    if (!(aantal >= 1 && aantal <= INSTELLINGEN.MAX_AANTAL)) throw new Error("Ongeldig aantal.");
    const max = maxAantal(v);
    if (aantal > max) throw new Error(`Van ${p.titel}${v.naam && v.naam !== "Default Title" ? " (" + v.naam + ")" : ""} kan je maximaal ${max} bestellen${v.voorraad != null ? " (zoveel zijn er op voorraad)" : ""}. Heb je meer nodig? Vraag een offerte.`);
    const stuk = cent(v.prijs);      // marge en korting zitten al in v.prijs (zie _prijs.js)
    const totaal = stuk * aantal;
    subtotaal += totaal;
    if (v.prijs_incl > 0) lijnenIncl += cent(v.prijs_incl) * aantal; else inclOnbekend = true;      // de prijs die de klant zag, incl. BTW
    uit.push({ sub: p.sub || "", merk: p.merk || "", titel: p.titel, variant: v.naam === "Default Title" ? "" : v.naam, sku: v.sku || "", url: p.url, aantal, stuk_cent: stuk, totaal_cent: totaal, categorie: p.categorie || "", korting: v.korting || 0 });
  }
  const digitaal = subtotaal === 0 && bonEx > 0;      // enkel cadeaubonnen: niets te verzenden
  const ck = Math.max(0, Math.min(Math.round(codeKortingCent) || 0, subtotaal));
  // Gratis verzending: de grens staat in het beheer, excl. of incl. BTW. Intern vergelijken we excl. BTW (met het gewone tarief).
  const V = W.verzending, g = V.gratis_vanaf_cent;
  const vanafExcl = g > 0 ? (V.gratis_basis === "incl" ? Math.round(g / (1 + INSTELLINGEN.BTW_PERCENT / 100)) : g) : 0;
  const gratis = vanafExcl > 0 && subtotaal - ck >= vanafExcl;
  const geenVerz = afhalen || digitaal;
  const toeslag = geenVerz ? 0 : uit.reduce((a, r) => a + (r.bon ? 0 : toeslagVoor(W, r) * r.aantal), 0);   // zware artikelen: altijd aangerekend
  const verzending = geenVerz ? 0 : (gratis ? 0 : V.basis_cent) + toeslag;
  const pk = Math.max(0, Math.min(Math.round(puntenKortingCent) || 0, subtotaal - ck));
  const gewoonEx = subtotaal - ck - pk + verzending;
  let btw = Math.round((gewoonEx * btwPercent) / 100) + Math.round((bonEx * BON_BTW) / 100);
  const exBtw = gewoonEx + bonEx;
  // Zonder korting aan het gewone tarief: het totaal incl. BTW is exact de prijzen die de klant zag (aantal x prijs incl.). De BTW is het verschil, zodat er nooit een cent afwijkt.
  if (!inclOnbekend && btwPercent === INSTELLINGEN.BTW_PERCENT && ck === 0 && pk === 0) {
    const verzI = Math.round(verzending * (1 + btwPercent / 100));
    btw = (lijnenIncl + verzI + Math.round((bonEx * BON_BTW) / 100) + bonEx) - exBtw;
  }
  const f = 1 + btwPercent / 100, verzIncl = Math.round(verzending * f), pkIncl = Math.round(pk * f), ckIncl = Math.round(ck * f);
  const totaalCent = exBtw + btw;
  const gewoonIncl = totaalCent - bonIncl;       // wat er van het totaal niet voor cadeaubonnen is
  return { afhalen: !!afhalen, digitaal, toeslag_cent: toeslag, verzending_std_cent: V.basis_cent, gratis_vanaf_excl_cent: vanafExcl, gewoon_cent: subtotaal, bonnen_incl_cent: bonIncl, gewoon_incl_cent: gewoonIncl,
    incl_cent: { subtotaal: (totaalCent - verzIncl + pkIncl + ckIncl), puntenkorting: pkIncl, codekorting: ckIncl, verzending: verzIncl },
    regels: uit, subtotaal_cent: subtotaal + bonEx, codekorting_cent: ck, puntenkorting_cent: pk, verzending_cent: verzending, btw_cent: btw, totaal_cent: totaalCent };
}

// Elke verstuurde mail wordt per ontvanger bewaard (laatste 60), zodat je in het beheer ziet wat de klant ontving.
async function logMail(env, naar, onderwerp, tekst, ok) {
  try {
    if (!env.ORDERS) return;
    const sl = "maillog:" + String(naar).trim().toLowerCase(), oud = JSON.parse((await env.ORDERS.get(sl)) || "[]");
    const ref = (/TS-\d{8}-[A-Z0-9]{5}/.exec(onderwerp + " " + tekst) || [""])[0];
    oud.unshift({ t: new Date().toISOString(), onderwerp: String(onderwerp).slice(0, 160), tekst: String(tekst).slice(0, 2500), ok: !!ok, ref });
    await env.ORDERS.put(sl, JSON.stringify(oud.slice(0, 60)), { expirationTtl: 60 * 60 * 24 * 730 });
  } catch (e) {}
}
export async function stuurMail(env, naar, onderwerp, tekst, htmlOpmaak) { return (await stuurMailDetail(env, naar, onderwerp, tekst, htmlOpmaak)).ok; }
export async function stuurMailDetail(env, naar, onderwerp, tekst, htmlOpmaak) {
  if (!env.SENDER_TOKEN) return { ok: false, fout: "De variabele SENDER_TOKEN ontbreekt in Cloudflare (Settings > Variables and Secrets)." };
  if (!env.SENDER_VAN) return { ok: false, fout: "De variabele SENDER_VAN ontbreekt in Cloudflare (het afzenderadres, bv. webshop@torisport.be)." };
  if (!naar) return { ok: false, fout: "Geen ontvanger." };
  const html = htmlOpmaak || "<pre style=\"font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap\">" +
    tekst.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</pre>";
  const r = await fetch("https://api.sender.net/v2/message/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.SENDER_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ from: { email: env.SENDER_VAN, name: "Torisport" }, to: { email: naar }, subject: onderwerp, text: tekst, html })
  });
  const antw = await r.text().catch(() => "");
  if (!r.ok) console.error("Sender.net mail mislukt", r.status, antw.slice(0, 400));
  await logMail(env, naar, onderwerp, tekst, r.ok);
  return { ok: r.ok, status: r.status, fout: r.ok ? "" : "Sender.net weigerde de mail (" + r.status + "): " + antw.slice(0, 300) };
}

export function bestelTekst(o, metKlant = true) {
  const l = o.regels.map((r) => `${r.aantal} x ${r.titel}${r.variant ? " (" + r.variant + ")" : ""}\n   Ref/SKU: ${r.sku || "-"}   ${euroTekst(r.stuk_cent)} p/st excl. BTW\n   ${r.url}`).join("\n");
  const k = o.klant;
  return `Bestelling ${o.ref}\n\n${l}\n\nSubtotaal excl. BTW: ${euroTekst(o.subtotaal_cent)}\n${o.codekorting_cent ? `Kortingscode ${o.code_korting ? o.code_korting.code : ""}: -${euroTekst(o.codekorting_cent)}\n` : ""}${o.puntenkorting_cent ? `Puntenkorting (${o.punten_gebruikt} spaarpunten): -${euroTekst(o.puntenkorting_cent)}\n` : ""}Verzending excl. BTW: ${euroTekst(o.verzending_cent)}\n${o.btw && o.btw.verlegd ? "BTW verlegd (0%)" : "BTW" + (o.btw ? " " + o.btw.percent + "%" : "")}: ${euroTekst(o.btw_cent)}\nTotaal incl. BTW: ${euroTekst(o.totaal_cent)}\n${o.tegoed_cent ? `Tegoed: -${euroTekst(o.tegoed_cent)}\nBetaald: ${euroTekst(o.te_betalen_cent)}\n` : ""}\n` +
    (o.afhalen ? "AFHALEN IN DE WINKEL\n" : "") + (metKlant ? `KLANT\n${k.bedrijf ? k.bedrijf + "\n" : ""}${k.naam}\n${k.btwnr ? "BTW-nummer: " + k.btwnr + "\n" : ""}${k.email}${k.telefoon ? " / " + k.telefoon : ""}\n\nLEVERADRES\n${k.straat}\n${k.postcode} ${k.gemeente}\n${k.land}\n${k.opmerking ? "\nOpmerking: " + k.opmerking : ""}` : "");
}

// Productgegevens: standaard het bestand dat mee online staat; of van PRODUCTS_URL (bv. raw.githubusercontent.com) als die ingesteld is.
export async function haalProducten(env, origin, email = "") {
  const r = env.PRODUCTS_URL ? await fetch(env.PRODUCTS_URL, { cf: { cacheTtl: 120 } }) : await env.ASSETS.fetch(new URL("/products.json", origin));
  if (!r.ok) throw new Error("De productgegevens zijn tijdelijk niet beschikbaar.");
  const lijst = pasArtikelenToe(await r.json(), await laadArtikelAanpassingen(env));
  return pasPrijsregelsToe(lijst, await laadPrijsregels(env, origin), email ? await groepenVanKlant(env, email) : []);
}

// Maximaal bestelbaar aantal van een variant: de gekende voorraad, anders de standaardgrens.
export function maxAantal(v) {
  if (v && Number.isInteger(v.voorraad) && v.voorraad >= 0) return Math.min(v.voorraad, INSTELLINGEN.MAX_AANTAL);
  return INSTELLINGEN.MAX_ONBEKEND;
}

// ---------- Sender (e-mailautomatisatie) ----------
async function senderPost(env, pad, body) {
  if (!env.SENDER_TOKEN) return false;
  try {
    const r = await fetch("https://api.sender.net/v2" + pad, {
      method: "POST",
      headers: { Authorization: "Bearer " + env.SENDER_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    });
    return r.ok;
  } catch (e) { return false; }
}
// Maakt de klant aan in Sender en plaatst hem in de opgegeven groepen (id's). Mislukt dit, dan loopt de bestelling gewoon door.
export function senderAbonnee(env, email, naam, groepen) {
  const ids = (groepen || []).filter(Boolean);
  const delen = String(naam || "").trim().split(/\s+/);
  const body = { email, groups: ids };
  if (delen[0]) body.firstname = delen[0];
  if (delen.length > 1) body.lastname = delen.slice(1).join(" ");
  return senderPost(env, "/subscribers", body);
}
// Zet een bestaande abonnee in een groep. Dit start de automatisatie die in Sender aan die groep hangt.
export function senderGroep(env, groepId, email) {
  if (!groepId) return false;
  return senderPost(env, "/subscribers/groups/" + encodeURIComponent(groepId), { subscribers: [email] });
}
