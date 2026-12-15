import { INSTELLINGEN } from "./_instellingen.js";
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
export function rekenMand(regels, producten, btwPercent = INSTELLINGEN.BTW_PERCENT, puntenKortingCent = 0) {
  if (!Array.isArray(regels) || !regels.length) throw new Error("De winkelmand is leeg.");
  if (regels.length > INSTELLINGEN.MAX_REGELS) throw new Error("Te veel verschillende artikelen in de winkelmand.");
  const uit = [];
  let subtotaal = 0;
  for (const r of regels) {
    const p = producten.find((x) => x.url === r.url);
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
    uit.push({ titel: p.titel, variant: v.naam === "Default Title" ? "" : v.naam, sku: v.sku || "", url: p.url, aantal, stuk_cent: stuk, totaal_cent: totaal, categorie: p.categorie || "", korting: v.korting || 0 });
  }
  const gratis = INSTELLINGEN.GRATIS_VANAF_CENT > 0 && subtotaal >= INSTELLINGEN.GRATIS_VANAF_CENT;
  const verzending = gratis ? 0 : INSTELLINGEN.VERZENDING_CENT;
  const pk = Math.max(0, Math.min(Math.round(puntenKortingCent) || 0, subtotaal));
  const exBtw = subtotaal - pk + verzending;
  const btw = Math.round((exBtw * btwPercent) / 100);
  return { regels: uit, subtotaal_cent: subtotaal, puntenkorting_cent: pk, verzending_cent: verzending, btw_cent: btw, totaal_cent: exBtw + btw };
}

export async function stuurMail(env, naar, onderwerp, tekst, htmlOpmaak) {
  if (!env.SENDER_TOKEN || !env.SENDER_VAN || !naar) return false;
  const html = htmlOpmaak || "<pre style=\"font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap\">" +
    tekst.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</pre>";
  const r = await fetch("https://api.sender.net/v2/message/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.SENDER_TOKEN, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ from: { email: env.SENDER_VAN, name: "Torisport" }, to: { email: naar }, subject: onderwerp, text: tekst, html })
  });
  return r.ok;
}

export function bestelTekst(o, metKlant = true) {
  const l = o.regels.map((r) => `${r.aantal} x ${r.titel}${r.variant ? " (" + r.variant + ")" : ""}\n   Ref/SKU: ${r.sku || "-"}   ${euroTekst(r.stuk_cent)} p/st excl. BTW\n   ${r.url}`).join("\n");
  const k = o.klant;
  return `Bestelling ${o.ref}\n\n${l}\n\nSubtotaal excl. BTW: ${euroTekst(o.subtotaal_cent)}\n${o.puntenkorting_cent ? `Puntenkorting (${o.punten_gebruikt} spaarpunten): -${euroTekst(o.puntenkorting_cent)}\n` : ""}Verzending excl. BTW: ${euroTekst(o.verzending_cent)}\n${o.btw && o.btw.verlegd ? "BTW verlegd (0%)" : "BTW" + (o.btw ? " " + o.btw.percent + "%" : "")}: ${euroTekst(o.btw_cent)}\nTotaal incl. BTW: ${euroTekst(o.totaal_cent)}\n${o.tegoed_cent ? `Tegoed: -${euroTekst(o.tegoed_cent)}\nBetaald: ${euroTekst(o.te_betalen_cent)}\n` : ""}\n` +
    (metKlant ? `KLANT\n${k.bedrijf ? k.bedrijf + "\n" : ""}${k.naam}\n${k.btwnr ? "BTW-nummer: " + k.btwnr + "\n" : ""}${k.email}${k.telefoon ? " / " + k.telefoon : ""}\n\nLEVERADRES\n${k.straat}\n${k.postcode} ${k.gemeente}\n${k.land}\n${k.opmerking ? "\nOpmerking: " + k.opmerking : ""}` : "");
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
