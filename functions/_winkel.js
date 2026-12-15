// Winkelinstellingen die de eigenaar in het beheer wijzigt (tabblad "Website-instellingen"):
// verzendkosten, gratis verzending, toeslagen voor zware artikelen, afhalen, levertermijn en standaard prijsweergave.
// Wat hier niet bewaard is, valt terug op de standaardwaarden uit _instellingen.js en bedrijf.js.
import { INSTELLINGEN } from "./_instellingen.js";
import { BEDRIJF } from "../bedrijf.js";

export const SLEUTEL_WINKEL = "beheer:winkel";

export function standaardWinkel() {
  return {
    verzending: { basis_cent: INSTELLINGEN.VERZENDING_CENT, gratis_vanaf_cent: INSTELLINGEN.GRATIS_VANAF_CENT, gratis_basis: "excl", toeslagen: [] },
    afhalen: { actief: BEDRIJF.afhalen !== false, uren: BEDRIJF.afhaalUren || "", info: BEDRIJF.afhaalInfo || "" },
    leverKort: BEDRIJF.leverKort || "5 tot 10 werkdagen",
    standaardBtw: "excl",
    bonnen: { actief: true, bedragen: [2500, 5000, 7500, 10000, 12500, 15000, 17500, 20000], geldigMaanden: 24 },
    keuzehulp: { snaren: true, grips: true, ballen: true, machines: true, bespan: true },
    rackets: { test: false, tweedehands: false }
  };
}

const tekst = (x, n) => String(x == null ? "" : x).trim().slice(0, n);
const bedrag = (x, max, std) => { const v = Math.round(Number(x)); return Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : std; };

export function schoonWinkel(x) {
  const s = standaardWinkel(); x = x || {};
  const v = x.verzending || {}, a = x.afhalen || {}, kh = x.keuzehulp || {};
  return {
    verzending: {
      basis_cent: bedrag(v.basis_cent, 100000, s.verzending.basis_cent),
      gratis_vanaf_cent: bedrag(v.gratis_vanaf_cent, 10000000, s.verzending.gratis_vanaf_cent),
      gratis_basis: v.gratis_basis === "incl" ? "incl" : "excl",
      toeslagen: (Array.isArray(v.toeslagen) ? v.toeslagen : []).slice(0, 100).map((t) => ({
        naam: tekst(t && t.naam, 60), type: ["categorie", "sub", "artikel"].includes(t && t.type) ? t.type : "categorie",
        waarde: tekst(t && t.waarde, 120), per_stuk_cent: bedrag(t && t.per_stuk_cent, 100000, 0)
      })).filter((t) => t.waarde && t.per_stuk_cent > 0)
    },
    afhalen: { actief: a.actief !== false, uren: tekst(a.uren, 200), info: tekst(a.info, 300) },
    leverKort: tekst(x.leverKort, 60) || s.leverKort,
    standaardBtw: x.standaardBtw === "incl" ? "incl" : "excl",
    rackets: { test: !!(x.rackets && x.rackets.test), tweedehands: !!(x.rackets && x.rackets.tweedehands) },
    keuzehulp: { snaren: kh.snaren !== false, grips: kh.grips !== false, ballen: kh.ballen !== false, machines: kh.machines !== false, bespan: kh.bespan !== false },
    bonnen: {
      actief: !(x.bonnen && x.bonnen.actief === false),
      bedragen: [...new Set((Array.isArray(x.bonnen && x.bonnen.bedragen) ? x.bonnen.bedragen : s.bonnen.bedragen).map((c) => bedrag(c, 1000000, 0)).filter((c) => c >= 100))].sort((a, b) => a - b).slice(0, 20),
      geldigMaanden: Math.min(120, Math.max(1, Math.round(Number(x.bonnen && x.bonnen.geldigMaanden)) || s.bonnen.geldigMaanden))
    }
  };
}

export async function laadWinkel(env) {
  const s = standaardWinkel();
  try {
    const raw = env.ORDERS && await env.ORDERS.get(SLEUTEL_WINKEL);
    if (!raw) return s;
    return schoonWinkel({ ...s, ...JSON.parse(raw) });
  } catch (e) { return s; }
}

// Wat de site (zonder aanmelden) mag weten
export function publiekWinkel(w) {
  return { afhalen: w.afhalen, leverKort: w.leverKort, standaardBtw: w.standaardBtw, bonnen: w.bonnen, keuzehulp: w.keuzehulp, rackets: w.rackets,
    verzending: { basis_cent: w.verzending.basis_cent, gratis_vanaf_cent: w.verzending.gratis_vanaf_cent, gratis_basis: w.verzending.gratis_basis } };
}

// Toeslag per stuk (excl. BTW) voor een bestelregel. Het meest specifieke wint: artikel, dan subcategorie, dan categorie.
export function toeslagVoor(w, r) {
  const lijst = (w && w.verzending && w.verzending.toeslagen) || [];
  const gelijk = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  let best = null, rang = 0;
  for (const t of lijst) {
    let rt = 0;
    if (t.type === "artikel") { const z = t.waarde.toLowerCase(); if (gelijk(r.sku, t.waarde) || (r.titel || "").toLowerCase().includes(z)) rt = 3; }
    else if (t.type === "sub") { if (gelijk(r.sub, t.waarde)) rt = 2; }
    else if (gelijk(r.categorie, t.waarde)) rt = 1;
    if (rt > rang) { rang = rt; best = t; }
  }
  return best ? best.per_stuk_cent : 0;
}
