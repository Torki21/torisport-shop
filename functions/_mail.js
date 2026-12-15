// Mailsjabloon in de huisstijl van Torisport (tabellen en inline stijlen, zodat het in elke mailapp werkt).
import { afgeleid } from "../bedrijf.js";
const GROEN = "#0C352A", VOLT = "#E2F707", INKT = "#17201D", GRIJS = "#5b6660", LIJN = "#e3e0d6", ACHTER = "#f4f2ec";
const FONT = "Arial,Helvetica,sans-serif";

export function esc(t) {
  return String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Opmaak voor een lijn tekst met regeleinden
export function para(t) {
  return `<p style="margin:0 0 14px;font:15px/1.55 ${FONT};color:${INKT}">${esc(t).replace(/\n/g, "<br>")}</p>`;
}

export function knop(tekst, url) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px"><tr><td style="background:${VOLT};border-radius:999px">` +
    `<a href="${esc(url)}" style="display:inline-block;padding:14px 30px;font:bold 15px ${FONT};color:${GROEN};text-decoration:none;border-radius:999px">${esc(tekst)}</a>` +
    `</td></tr></table>`;
}

export function blok(titel, html) {
  return `<p style="margin:26px 0 8px;font:bold 12px ${FONT};letter-spacing:1.2px;text-transform:uppercase;color:${GRIJS}">${esc(titel)}</p>` +
    `<div style="font:14px/1.6 ${FONT};color:${INKT};border-top:2px solid ${GROEN};padding-top:10px">${html}</div>`;
}

// origin: het adres van de site (voor het logo); titel: grote kop; inhoud: html
export function mailHtml(origin, { voorbeeld = "", titel, inhoud, voet = "" }) {
  const logo = `${origin}/mail-logo.png`;
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><title>${esc(titel)}</title></head>` +
    `<body style="margin:0;padding:0;background:${ACHTER}">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(voorbeeld)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${ACHTER}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">` +
    `<tr><td style="background:${GROEN};padding:26px 30px 22px" align="left">` +
    `<img src="${esc(logo)}" width="230" alt="TORISPORT" style="display:block;border:0;width:230px;max-width:100%;height:auto;font:bold 24px ${FONT};color:${VOLT}">` +
    `</td></tr><tr><td style="background:${VOLT};height:5px;line-height:5px;font-size:0">&nbsp;</td></tr>` +
    `<tr><td style="padding:30px 30px 8px">` +
    `<h1 style="margin:0 0 16px;font:bold 24px/1.25 ${FONT};color:${GROEN}">${esc(titel)}</h1>` +
    inhoud +
    `</td></tr>` +
    `<tr><td style="padding:18px 30px 28px"><div style="border-top:1px solid ${LIJN};padding-top:16px;font:12px/1.6 ${FONT};color:${GRIJS}">` +
    (voet ? voet : bedrijfsVoet()) +
    `</div></td></tr></table></td></tr></table></body></html>`;
}

// Tabel met bestelregels + totalen. bedragen via euroTekst
export function bestelTabel(o, euroTekst, metSku = false) {
  const cel = `padding:9px 0;border-bottom:1px solid ${LIJN};font:14px/1.45 ${FONT};color:${INKT};vertical-align:top`;
  const rijen = o.regels.map((r) =>
    `<tr><td style="${cel};width:38px;font-weight:bold">${esc(r.aantal)}×</td>` +
    `<td style="${cel}">${esc(r.titel)}${r.variant && r.variant !== "Default Title" ? `<br><span style="color:${GRIJS}">${esc(r.variant)}</span>` : ""}` +
    (metSku ? `<br><span style="color:${GRIJS};font-size:12px">Ref/SKU: ${esc(r.sku || "-")}</span>` : "") + `</td>` +
    `<td style="${cel};text-align:right;white-space:nowrap">${esc(euroTekst(r.stuk_cent * r.aantal))}</td></tr>`).join("");
  const tot = (naam, bedrag, vet) =>
    `<tr><td colspan="2" style="padding:5px 0;font:${vet ? "bold 15px" : "14px"} ${FONT};color:${vet ? GROEN : INKT};text-align:right">${naam}</td>` +
    `<td style="padding:5px 0 5px 14px;font:${vet ? "bold 15px" : "14px"} ${FONT};color:${vet ? GROEN : INKT};text-align:right;white-space:nowrap">${esc(bedrag)}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rijen}` +
    `<tr><td colspan="3" style="height:8px;line-height:8px;font-size:0">&nbsp;</td></tr>` +
    tot("Subtotaal excl. BTW", euroTekst(o.subtotaal_cent)) + (o.codekorting_cent ? tot("Kortingscode " + (o.code_korting ? o.code_korting.code : ""), "-" + euroTekst(o.codekorting_cent)) : "") + (o.puntenkorting_cent ? tot("Puntenkorting (" + o.punten_gebruikt + " spaarpunten)", "-" + euroTekst(o.puntenkorting_cent)) : "") + tot("Verzending excl. BTW", euroTekst(o.verzending_cent)) +
    tot(o.btw && o.btw.verlegd ? "BTW verlegd (0%)" : "BTW" + (o.btw ? " " + o.btw.percent + "%" : ""), euroTekst(o.btw_cent)) +
    tot("Totaal incl. BTW", euroTekst(o.totaal_cent), true) + (o.bon_cent ? tot("Cadeaubon", "-" + euroTekst(o.bon_cent)) : "") + (o.tegoed_cent ? tot("Tegoed", "-" + euroTekst(o.tegoed_cent)) : "") + (o.tegoed_cent || o.bon_cent ? tot("Betaald", euroTekst(o.te_betalen_cent), true) : "") + `</table>` +
    (o.btw && o.btw.verlegd ? `<p style="margin:10px 0 0;font:12px/1.5 ${FONT};color:${GRIJS}">${esc(o.btw.nota)}</p>` : "");
}

export function afhaalHtml(w) {
  const d = { ...afgeleid(), afhaalUren: w ? w.uren : afgeleid().afhaalUren, afhaalInfo: w ? w.info : afgeleid().afhaalInfo };
  return `<strong>Torisport – afhalen in de winkel</strong><br>${esc(d.straat)}<br>${esc(d.postcode)} ${esc(d.gemeente)}` +
    (d.afhaalUren ? `<br>Openingsuren: ${esc(d.afhaalUren)}` : `<br>We mailen je zodra je bestelling klaarligt.`) +
    (d.afhaalInfo ? `<br>${esc(d.afhaalInfo)}` : "");
}
export function afhaalTekst(w) {
  const d = { ...afgeleid(), afhaalUren: w ? w.uren : afgeleid().afhaalUren, afhaalInfo: w ? w.info : afgeleid().afhaalInfo };
  return `AFHALEN IN DE WINKEL\nTorisport, ${d.adres}\n` + (d.afhaalUren ? `Openingsuren: ${d.afhaalUren}\n` : "") + (d.afhaalInfo ? d.afhaalInfo + "\n" : "");
}
export function adresHtml(k) {
  return `${k.bedrijf ? `<strong>${esc(k.bedrijf)}</strong><br>` : ""}${esc(k.naam)}<br>${esc(k.straat)}<br>${esc(k.postcode)} ${esc(k.gemeente)}<br>${esc(k.land)}`;
}

function bedrijfsVoet() {
  const d = afgeleid();
  return `${esc(d.volledigeNaam)} · ${esc(d.adres)}<br>${esc(d.kbo)}<br>Vragen? Antwoord gewoon op deze mail of mail naar ${esc(d.email)}.`;
}

// Informatie over voorwaarden en herroeping voor in bevestigingsmails (duurzame drager). o = bestelling, origin = adres van de site
export function juridischBlok(origin, o) {
  const prof = o && o.klant && o.klant.klanttype === "professioneel";
  const links = `<a href="${esc(origin)}/voorwaarden.html" style="color:${GROEN}">Algemene voorwaarden</a> · <a href="${esc(origin)}/herroeping.html" style="color:${GROEN}">Retour en herroeping</a> · <a href="${esc(origin)}/privacy.html" style="color:${GROEN}">Privacyverklaring</a>`;
  const tekst = prof
    ? "Je bestelde als professionele klant. Voor professionele aankopen geldt het wettelijke herroepingsrecht niet. Zichtbare gebreken meld je binnen 8 dagen na levering."
    : "Als consument heb je het recht om binnen 14 kalenderdagen na ontvangst van de goederen je bestelling zonder opgave van reden te herroepen. Uitzonderingen zijn onder meer op maat bespannen rackets en ontzegelde hygiënische artikelen. Hoe je herroept en het Europese modelformulier vind je op de pagina Retour en herroeping. " + afgeleid().retourtekst;
  return blok("Voorwaarden en herroeping", `<p style="margin:0 0 8px">${esc(tekst)}</p><p style="margin:0">${links}</p>`);
}
export function juridischTekst(origin, o) {
  const prof = o && o.klant && o.klant.klanttype === "professioneel";
  return "\n\nVoorwaarden: " + origin + "/voorwaarden.html\nRetour en herroeping: " + origin + "/herroeping.html\nPrivacy: " + origin + "/privacy.html\n" +
    (prof ? "Voor professionele aankopen geldt geen herroepingsrecht." : "Als consument kan je binnen 14 dagen na ontvangst herroepen, zie de pagina Retour en herroeping.");
}
