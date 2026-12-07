// Gedeelde logica voor partneraanvragen: vragenlijsten per type, voorstel (score) en goedkeuren.
import { laadGroepen, schoonGroepen, SLEUTEL_GROEPEN } from "./_beheer.js";
import { stuurMail } from "./_helpers.js";
import { mailHtml, para, knop } from "./_mail.js";

export const SLEUTEL_AANVRAGEN = "beheer:aanvragen";
export const SLEUTEL_PARTNERINST = "beheer:partnerinstellingen";
export const TYPES = { club: "Club of vereniging", trainer: "Trainer of tennisschool", bespanner: "Bespanner of tennisshop" };
export const STANDAARD_GROEP = { club: "Clubs", trainer: "Trainers", bespanner: "Bespanners" };

// soort: "tekst" | "getal" | "keuze"; opties enkel bij keuze
export const VRAGEN = {
  club: [
    { id: "leden", vraag: "Hoeveel leden telt de club?", soort: "getal" },
    { id: "terreinen", vraag: "Hoeveel terreinen heeft de club?", soort: "getal" },
    { id: "vereniging", vraag: "Is de club een erkende vereniging (vzw of feitelijke vereniging)?", soort: "keuze", opties: ["Ja", "Nee"] },
    { id: "functie", vraag: "Wat is je functie in de club?", soort: "tekst" },
    { id: "budget", vraag: "Wat koopt de club ongeveer per jaar aan materiaal?", soort: "keuze", opties: ["Minder dan €500", "€500 tot €2.000", "Meer dan €2.000"] }
  ],
  trainer: [
    { id: "uren", vraag: "Hoeveel lesuren geef je gemiddeld per week?", soort: "getal" },
    { id: "spelers", vraag: "Hoeveel spelers of leerlingen train je ongeveer?", soort: "getal" },
    { id: "werkt", vraag: "Train je bij een club, een tennisschool of als zelfstandige?", soort: "tekst" },
    { id: "btw", vraag: "Heb je een BTW-nummer of ondernemingsnummer? (vul het in, of laat leeg)", soort: "tekst" },
    { id: "budget", vraag: "Wat koop je ongeveer per jaar aan materiaal?", soort: "keuze", opties: ["Minder dan €500", "€500 tot €2.000", "Meer dan €2.000"] }
  ],
  bespanner: [
    { id: "bespanningen", vraag: "Hoeveel rackets bespan je gemiddeld per week?", soort: "getal" },
    { id: "machine", vraag: "Heb je een eigen bespanmachine?", soort: "keuze", opties: ["Ja", "Nee"] },
    { id: "btw", vraag: "Wat is je BTW-nummer of ondernemingsnummer?", soort: "tekst" },
    { id: "verkoop", vraag: "Verkoop je snaren of materiaal door aan klanten?", soort: "keuze", opties: ["Ja", "Nee"] },
    { id: "budget", vraag: "Wat koop je ongeveer per jaar aan snaren en materiaal?", soort: "keuze", opties: ["Minder dan €500", "€500 tot €2.000", "Meer dan €2.000"] }
  ]
};

const num = (x) => { const n = parseFloat(String(x == null ? "" : x).replace(",", ".")); return isFinite(n) ? n : 0; };
const ja = (x) => /^ja\b/i.test(String(x || "").trim());
const grootBudget = (x) => /meer dan/i.test(x || "") ? 2 : /500 tot/i.test(x || "") ? 1 : 0;

// Voorstel voor de beheerder. Enkel in het beheer zichtbaar, nooit voor de aanvrager.
export function beoordeel(a) {
  const t = a.antwoorden;
  if (!t) return null;
  let s = 0; const r = [];
  const punt = (n, tekst) => { s += n; r.push((n > 0 ? "+" : "") + n + "  " + tekst); };
  if (a.type === "club") {
    const l = num(t.leden); if (l >= 100) punt(3, l + " leden"); else if (l >= 40) punt(2, l + " leden"); else if (l > 0) punt(1, l + " leden"); else punt(0, "aantal leden onbekend");
    const tr = num(t.terreinen); if (tr >= 3) punt(2, tr + " terreinen"); else if (tr >= 1) punt(1, tr + " terreinen");
    if (ja(t.vereniging)) punt(2, "erkende vereniging"); else punt(0, "geen erkende vereniging");
    if (/bestuur|voorzitter|secretaris|penning|sportief|jeugd|tc|lid/i.test(t.functie || "")) punt(1, "functie: " + t.functie);
  } else if (a.type === "trainer") {
    const u = num(t.uren); if (u >= 15) punt(3, u + " lesuren per week"); else if (u >= 6) punt(2, u + " lesuren per week"); else if (u > 0) punt(1, u + " lesuren per week"); else punt(0, "lesuren onbekend");
    const sp = num(t.spelers); if (sp >= 40) punt(2, sp + " spelers"); else if (sp >= 10) punt(1, sp + " spelers");
    if ((t.btw || "").replace(/\W/g, "").length >= 8) punt(1, "BTW- of ondernemingsnummer opgegeven"); else punt(0, "geen BTW-nummer");
    if (/club|school|academie|zelfstandig|eigen/i.test(t.werkt || "")) punt(1, "werkt: " + t.werkt);
  } else {
    const b = num(t.bespanningen); if (b >= 15) punt(3, b + " bespanningen per week"); else if (b >= 5) punt(2, b + " bespanningen per week"); else if (b > 0) punt(1, b + " bespanningen per week"); else punt(0, "aantal bespanningen onbekend");
    if (ja(t.machine)) punt(2, "eigen bespanmachine"); else punt(0, "geen eigen machine");
    if ((t.btw || "").replace(/\W/g, "").length >= 8) punt(2, "BTW- of ondernemingsnummer opgegeven"); else punt(0, "geen BTW-nummer");
    if (ja(t.verkoop)) punt(1, "verkoopt door aan klanten");
  }
  const g = grootBudget(t.budget); if (g) punt(g, "jaarbudget " + t.budget);
  const oordeel = s >= 5 ? "goedkeuren" : s >= 3 ? "bekijken" : "twijfel";
  return { score: s, oordeel, redenen: r };
}

export async function laadAanvragen(env) { try { return JSON.parse((await env.ORDERS.get(SLEUTEL_AANVRAGEN)) || "[]"); } catch (e) { return []; } }
export async function bewaarAanvragen(env, lijst) { await env.ORDERS.put(SLEUTEL_AANVRAGEN, JSON.stringify(lijst)); }
export async function laadPartnerInst(env) { try { return JSON.parse((await env.ORDERS.get(SLEUTEL_PARTNERINST)) || "{}"); } catch (e) { return {}; } }

// Zet het e-mailadres in een klantgroep, markeert de aanvraag en mailt de aanvrager. Geeft de bijgewerkte groepen terug.
export async function keurGoed(env, origin, a, groepNaam, metMail = true) {
  const naam = String(groepNaam || STANDAARD_GROEP[a.type] || "Partners").trim().slice(0, 40);
  let groepen = await laadGroepen(env);
  let g = groepen.find((x) => x.naam.toLowerCase() === naam.toLowerCase());
  if (!g) { g = { naam, emails: [], domeinen: [] }; groepen.push(g); }
  if (!g.emails.includes(a.email)) g.emails.push(a.email);
  groepen = schoonGroepen(groepen);
  await env.ORDERS.put(SLEUTEL_GROEPEN, JSON.stringify(groepen));
  a.status = "goedgekeurd"; a.groep = naam;
  if (metMail) await stuurMail(env, a.email, "Je bent partner van Torisport",
    "Beste " + a.naam + ", je partneraanvraag is goedgekeurd. Meld je aan op " + origin + " met dit e-mailadres, dan worden je partnerprijzen automatisch toegepast.",
    mailHtml(origin, { voorbeeld: "Je partnerprijzen zijn actief", titel: "Welkom als partner",
      inhoud: para("Beste " + a.naam + ",") + para("Je partneraanvraag voor " + a.bedrijf + " is goedgekeurd. Je account is gekoppeld aan onze partnergroep. Meld je aan in de webshop met dit e-mailadres (" + a.email + "), dan zie je je partnerprijzen.") + knop("Naar de webshop", origin) }));
  return groepen;
}
