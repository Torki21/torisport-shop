// Marketing: afmeldlink, slapende klanten (terugwin-mail), omzetbonus en het "jouw voordeel"-overzicht van de klant.
import { klantOphalen, klantBewaren } from "./_auth.js";
import { stuurMail } from "./_helpers.js";
import { mailHtml, para, knop, esc } from "./_mail.js";
import { laadRegister } from "./_statistiek.js";
import { laadTegoed, bewaarTegoed } from "./_tegoed.js";

const DAG = 864e5, SLEUTEL_BONUS = "beheer:bonus";

// ---------- afmelden voor commerciële mails ----------
const hexVan = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
export async function afmeldToken(env, email) {
  const sleutel = await crypto.subtle.importKey("raw", new TextEncoder().encode("afmelden|" + (env.AFMELD_SECRET || env.SENDER_TOKEN || env.MOLLIE_API_KEY || "torisport")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hexVan(await crypto.subtle.sign("HMAC", sleutel, new TextEncoder().encode(String(email).toLowerCase()))).slice(0, 40);
}
export async function afmeldLink(env, origin, email) { return origin + "/api/afmelden?e=" + encodeURIComponent(email) + "&t=" + (await afmeldToken(env, email)); }

// ---------- slapende klanten ----------
export async function slapendeKlanten(env, maanden) {
  maanden = Math.max(3, Math.min(Number(maanden) || 9, 30));
  const nu = Date.now(), grens = nu - maanden * 30.44 * DAG, per = new Map();
  for (const o of await laadRegister(env)) {
    if (!o.mail) continue;
    const x = per.get(o.mail) || { mail: o.mail, naam: "", n: 0, tot: 0, laatste: 0 };
    x.n++; x.tot += o.tot - (o.btw || 0); if (o.t > x.laatste) { x.laatste = o.t; x.naam = o.naam || x.naam; } per.set(o.mail, x);
  }
  const kandidaten = [...per.values()].filter((x) => x.laatste < grens && x.laatste > nu - 48 * 30.44 * DAG).sort((a, b) => b.tot - a.tot).slice(0, 300);
  const lijst = []; let zonderToestemming = 0, recentGemaild = 0;
  for (const x of kandidaten) {
    const k = await klantOphalen(env, x.mail);
    if (!k || !k.nieuwsbrief) { zonderToestemming++; continue; }
    if (k.winback_mail_op && nu - Date.parse(k.winback_mail_op) < 365 * DAG) { recentGemaild++; continue; }
    lijst.push({ email: x.mail, naam: k.naam || x.naam, bedrijf: k.bedrijf || "", aantal: x.n, omzet_cent: x.tot, laatste: x.laatste });
  }
  return { ok: true, klanten: lijst, zonderToestemming, recentGemaild, maanden };
}
export async function stuurTerugwin(env, origin, q) {
  const emails = (Array.isArray(q.emails) ? q.emails : []).map((e) => String(e).toLowerCase()).slice(0, 40);
  const tekst = String(q.bericht || "").trim().slice(0, 1500), code = String(q.code || "").trim().slice(0, 40);
  if (!emails.length) return { fout: "Kies minstens één klant." };
  if (tekst.length < 20) return { fout: "Schrijf een bericht (minstens een paar zinnen)." };
  let verstuurd = 0; const overgeslagen = [];
  for (const e of emails) {
    const k = await klantOphalen(env, e);
    if (!k || !k.nieuwsbrief) { overgeslagen.push(e + " (geen toestemming)"); continue; }
    if (k.winback_mail_op && Date.now() - Date.parse(k.winback_mail_op) < 365 * DAG) { overgeslagen.push(e + " (kreeg er recent al een)"); continue; }
    const voornaam = (k.naam || "").split(/\s+/)[0] || "", body = tekst.replace(/\{naam\}/g, voornaam || "daar").replace(/\{code\}/g, code);
    const link = await afmeldLink(env, origin, e);
    const html = mailHtml(origin, {
      voorbeeld: "Een berichtje van Torisport", titel: voornaam ? "Dag " + voornaam : "Dag",
      inhoud: para(body) + (code ? para("Je kortingscode: " + code) : "") + knop("Naar de webshop", origin + "/"),
      voet: `Torisport BV · Heirweg 21, 9270 Kalken · BE 0657.785.605<br>Je krijgt dit bericht omdat je ons toestemming gaf voor mails over acties en nieuws. <a href="${esc(link)}" style="color:#134E3E">Afmelden</a>`
    });
    const ok = await stuurMail(env, e, "Een berichtje van Torisport", body + (code ? "\n\nKortingscode: " + code : "") + "\n\n" + origin + "/\n\nAfmelden: " + link, html);
    if (!ok) { overgeslagen.push(e + " (mail mislukt)"); continue; }
    k.winback_mail_op = new Date().toISOString(); await klantBewaren(env, k); verstuurd++;
  }
  return { ok: true, verstuurd, overgeslagen };
}

// ---------- omzetbonus ----------
export const STANDAARD_BONUS = { actief: false, voordeel: false, tiers: [] };
export function schoonBonus(x) {
  const tiers = (Array.isArray(x && x.tiers) ? x.tiers : []).map((t) => ({ vanaf_cent: Math.round(Number(t.vanaf_cent)) || 0, bonus_cent: Math.round(Number(t.bonus_cent)) || 0 }))
    .filter((t) => t.vanaf_cent >= 1000 && t.bonus_cent >= 100 && t.bonus_cent <= 50000).sort((a, b) => a.vanaf_cent - b.vanaf_cent).slice(0, 6);
  return { actief: !!(x && x.actief) && tiers.length > 0, voordeel: !!(x && x.voordeel), tiers };
}
export async function laadBonus(env) { try { return schoonBonus(JSON.parse((await env.ORDERS.get(SLEUTEL_BONUS)) || "null")); } catch (e) { return STANDAARD_BONUS; } }
export const bewaarBonus = (env, b) => env.ORDERS.put(SLEUTEL_BONUS, JSON.stringify(schoonBonus(b)));
// Omzet (artikelen excl. BTW, zonder cadeaubonnen) van deze klant in een kalenderjaar.
export async function jaarOmzet(env, email, jaar, register) {
  const lijst = register || (await laadRegister(env)), e = String(email).toLowerCase();
  let som = 0;
  for (const o of lijst) if (o.mail === e && new Date(o.t).getFullYear() === jaar) for (const r of o.r || []) if (!r.b) som += r.p || 0;
  return som;
}
export async function bonusStatus(env, email) {
  const b = await laadBonus(env);
  if (!b.actief) return { actief: false };
  const jaar = new Date().getFullYear(), omzet = await jaarOmzet(env, email, jaar), k = (await klantOphalen(env, email)) || {}, gekregen = k.bonus_toegekend || {};
  const tiers = b.tiers.map((t) => ({ ...t, behaald: omzet >= t.vanaf_cent, uitgekeerd: !!gekregen[jaar + ":" + t.vanaf_cent] }));
  const volgende = tiers.find((t) => !t.behaald) || null;
  return { actief: true, jaar, omzet_cent: omzet, tiers, volgende: volgende ? { vanaf_cent: volgende.vanaf_cent, bonus_cent: volgende.bonus_cent, nog_cent: volgende.vanaf_cent - omzet } : null };
}
// Na een betaalde bestelling: bonus uitkeren (als tegoed) voor elke drempel die nu bereikt is en nog niet uitgekeerd werd.
export async function kenBonusToe(env, origin, o) {
  const b = await laadBonus(env); if (!b.actief) return;
  const email = o.klant && o.klant.email; if (!email) return;
  const jaar = new Date().getFullYear(), omzet = await jaarOmzet(env, email, jaar), k = await klantOphalen(env, email); if (!k) return;
  k.bonus_toegekend = k.bonus_toegekend || {}; let totaal = 0;
  for (const t of b.tiers) { const sl = jaar + ":" + t.vanaf_cent; if (omzet >= t.vanaf_cent && !k.bonus_toegekend[sl]) { k.bonus_toegekend[sl] = Date.now(); totaal += t.bonus_cent; } }
  if (!totaal) return;
  const tg = await laadTegoed(env, email);
  tg.entries.push({ type: "tegoed", cent: totaal, t: Date.now(), reden: "Omzetbonus " + jaar });
  await bewaarTegoed(env, email, tg); await klantBewaren(env, k);
  const voornaam = (k.naam || "").split(/\s+/)[0] || "", bedrag = "€ " + (totaal / 100).toFixed(2).replace(".", ",");
  const html = mailHtml(origin, { voorbeeld: "Je kreeg een bonus van " + bedrag, titel: "Bedankt voor je trouw", inhoud: para((voornaam ? "Dag " + voornaam + "," : "Dag,")) + para(`Je bereikte een omzetdrempel in ${jaar}. Als bedanking staat er ${bedrag} tegoed op je account. Het wordt automatisch afgetrokken bij je volgende bestelling.`) + knop("Mijn account", origin + "/account.html") });
  await stuurMail(env, email, "Je kreeg een bonus van " + bedrag, `Je bereikte een omzetdrempel in ${jaar}. Er staat ${bedrag} tegoed op je account, automatisch af te trekken bij je volgende bestelling.`, html);
}

// ---------- "jouw voordeel" voor de klant ----------
export function besparing(bestellingen) {
  let kortingCode = 0, punten = 0, verzending = 0, actie = 0, n = 0;
  for (const b of bestellingen) {
    n++; const f = b.btw_verlegd ? 1 : 1 + (b.btw_percent == null ? 21 : b.btw_percent) / 100;
    kortingCode += Math.round(b.korting_incl_cent || 0); punten += Math.round(b.puntenkorting_incl_cent || 0);
    if (!b.afhalen && !b.digitaal && b.verzending_basis_cent > 0 && b.verzending_cent === (b.toeslag_cent || 0)) verzending += Math.round(b.verzending_basis_cent * f);
    for (const r of b.regels || []) if (!r.bon && r.korting > 0 && r.korting < 100) actie += Math.round(((r.stuk_cent / (1 - r.korting / 100)) - r.stuk_cent) * r.aantal * f);
  }
  return { bestellingen: n, actie_cent: actie, code_cent: kortingCode, punten_cent: punten, verzending_cent: verzending, totaal_cent: actie + kortingCode + punten + verzending };
}
