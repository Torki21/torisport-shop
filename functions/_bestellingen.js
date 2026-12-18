// Beheer: bestellingen en klanten bekijken en opvolgen (alles zit in KV: sleutels "TS-…" en "klant:…").
import { klantOphalen, klantBewaren } from "./_auth.js";
import { stuurMail } from "./_helpers.js";
import { mailHtml, para, knop } from "./_mail.js";
import { controleerBtw } from "./_btw.js";

const REF = /^TS-\d{8}-[A-Z0-9]{5}$/;
export function bestelStatus(o) {
  if (!o.betaald) return o.geannuleerd_op ? "Geannuleerd" : "Wacht op betaling";
  if (o.geannuleerd_op) return "Geannuleerd";
  if (o.afgehaald_op) return "Afgehaald";
  if (o.verzonden_op) return "Verzonden";
  if (o.klaar_verstuurd_op) return "Klaar voor afhaling";
  if (o.verwerkt_op) return "Verwerkt";
  return "Nieuw";
}
const samenvatting = (o) => ({
  ref: o.ref, t: o.aangemaakt, status: bestelStatus(o), betaald: !!o.betaald, afhalen: !!o.afhalen, totaal_cent: o.totaal_cent || 0,
  naam: (o.klant && (o.klant.bedrijf || o.klant.naam)) || "", email: (o.klant && o.klant.email) || "", aantal: (o.regels || []).reduce((a, r) => a + (r.aantal || 0), 0)
});
async function laad(env, ref) { try { return JSON.parse((await env.ORDERS.get(ref)) || "null"); } catch (e) { return null; } }
async function alleRefs(env) {
  const uit = []; let cursor;
  for (let i = 0; i < 20; i++) { const r = await env.ORDERS.list({ prefix: "TS-", cursor }); r.keys.forEach((k) => REF.test(k.name) && uit.push(k.name)); if (r.list_complete || !r.cursor) break; cursor = r.cursor; }
  return uit.sort().reverse();
}

export async function bestellingenBeheer(env, request, q) {
  if (q.actie === "lijst") {
    let refs = [];
    const zoek = String(q.q || "").trim();
    if (zoek.includes("@")) { const k = await klantOphalen(env, zoek.toLowerCase()); refs = ((k && k.bestellingen) || []).filter((r) => REF.test(r)); }
    else { refs = await alleRefs(env); if (zoek) refs = refs.filter((r) => r.toLowerCase().includes(zoek.toLowerCase())); }
    const van = Math.max(0, parseInt(q.van, 10) || 0), pagina = refs.slice(van, van + 30);
    const orders = (await Promise.all(pagina.map((r) => laad(env, r)))).filter(Boolean).map(samenvatting);
    return { ok: true, bestellingen: orders, totaal: refs.length, volgende: van + 30 < refs.length ? van + 30 : 0 };
  }
  if (q.actie === "recent") {
    const refs = (await alleRefs(env)).slice(0, 25);
    const orders = (await Promise.all(refs.map((r) => laad(env, r)))).filter(Boolean).map(samenvatting);
    return { ok: true, bestellingen: orders.slice(0, 8), nieuw: orders.filter((o) => o.status === "Nieuw").length };
  }
  const ref = String(q.ref || "");
  if (!REF.test(ref)) return { fout: "Onbekende bestelling." };
  const o = await laad(env, ref);
  if (!o) return { fout: "Deze bestelling is niet gevonden." };
  if (q.actie === "detail") {
    const { bevestig_token, ...rest } = o;
    return { ok: true, bestelling: { ...rest, status_tekst: bestelStatus(o) } };
  }
  const nu = new Date().toISOString();
  if (q.actie === "verwerkt") o.verwerkt_op = o.verwerkt_op || nu;
  else if (q.actie === "verzonden") {
    o.verwerkt_op = o.verwerkt_op || nu; o.verzonden_op = nu;
    const track = String(q.track || "").trim().slice(0, 300); o.track = track;
    if (q.mail && o.klant && o.klant.email) {
      const tekst = `Goed nieuws: je bestelling ${o.ref} is onderweg.\n\n` + (track ? `Volg je pakket: ${track}\n\n` : "") + "Vragen? Antwoord gerust op deze mail.\n\nTorisport";
      const origin = new URL(request.url).origin, naam = (o.klant.naam || "").split(/\s+/)[0] || "";
      const html = mailHtml(origin, { voorbeeld: `Je bestelling ${o.ref} is onderweg`, titel: "Je bestelling is onderweg",
        inhoud: para((naam ? "Dag " + naam + "," : "Dag,")) + para(`Goed nieuws: je bestelling ${o.ref} is onderweg.`) + (/^https?:\/\//i.test(track) ? knop("Volg je pakket", track) : (track ? para("Trackinginfo: " + track) : "")) + para("Vragen? Antwoord gerust op deze mail.\n\nTorisport") });
      const ok = await stuurMail(env, o.klant.email, `Je bestelling ${o.ref} is verzonden`, tekst, html);
      if (!ok) return { fout: "De mail kon niet verstuurd worden. De bestelling is niet aangepast." };
      o.verzonden_mail_op = nu;
    }
  }
  else if (q.actie === "afgehaald") { o.verwerkt_op = o.verwerkt_op || nu; o.afgehaald_op = nu; }
  else if (q.actie === "annuleer") o.geannuleerd_op = nu;
  else if (q.actie === "herstel") { delete o.geannuleerd_op; delete o.verzonden_op; delete o.afgehaald_op; }
  else if (q.actie === "notitie") o.notitie_beheer = String(q.notitie || "").slice(0, 1000);
  else return { fout: "Onbekende actie." };
  await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 730 });
  return { ok: true, bestelling: samenvatting(o) };
}

// Mailen met een klant vanuit het beheer (via Sender.net) en het logboek van verstuurde mails.
export async function mailBeheer(env, request, q) {
  const email = String(q.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { fout: "Geen geldig e-mailadres." };
  if (q.actie === "log") { let l = []; try { l = JSON.parse((await env.ORDERS.get("maillog:" + email)) || "[]"); } catch (e) {} return { ok: true, mails: l }; }
  if (q.actie === "notities" || q.actie === "notitie_toevoegen" || q.actie === "notitie_wis") {
    const sl = "klantnotities:" + email; let l = [];
    try { l = JSON.parse((await env.ORDERS.get(sl)) || "[]"); } catch (e) {}
    if (q.actie === "notitie_toevoegen") {
      const tekst = String(q.tekst || "").trim().slice(0, 1500);
      if (!tekst) return { fout: "Typ eerst een notitie." };
      l.unshift({ id: Date.now().toString(36), t: new Date().toISOString(), tekst }); l = l.slice(0, 100);
      await env.ORDERS.put(sl, JSON.stringify(l));
    } else if (q.actie === "notitie_wis") {
      l = l.filter((x) => x.id !== String(q.id)); await env.ORDERS.put(sl, JSON.stringify(l));
    }
    return { ok: true, notities: l };
  }
  if (q.actie === "stuur") {
    const onderwerp = String(q.onderwerp || "").trim().slice(0, 160), tekst = String(q.tekst || "").trim().slice(0, 6000);
    if (!onderwerp || !tekst) return { fout: "Vul een onderwerp en een bericht in." };
    const origin = new URL(request.url).origin;
    const html = mailHtml(origin, { voorbeeld: onderwerp, titel: onderwerp, inhoud: para(tekst) + para("Antwoorden kan gewoon op deze mail.\n\nTorisport") });
    const ok = await stuurMail(env, email, onderwerp, tekst + "\n\nAntwoorden kan gewoon op deze mail.\nTorisport", html);
    return ok ? { ok: true } : { fout: "De mail kon niet verstuurd worden. Controleer de Sender-instellingen." };
  }
  return { fout: "Onbekende actie." };
}

const klantVelden = (x) => {
  const t = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
  const vn = t(x.voornaam, 60), an = t(x.achternaam, 80);
  const o = { naam: vn || an ? (vn + " " + an).trim() : t(x.naam, 120), bedrijf: t(x.bedrijf, 120), btwnr: t(x.btwnr, 30), telefoon: t(x.telefoon, 30), straat: t(x.straat, 120), postcode: t(x.postcode, 12), gemeente: t(x.gemeente, 120), land: t(x.land, 40) || "België" };
  if (vn || an) { o.voornaam = vn; o.achternaam = an; }
  if (typeof x.nieuwsbrief === "boolean") o.nieuwsbrief = x.nieuwsbrief;
  return o;
};
// Controleert het BTW-nummer in VIES en past de gegevens aan. Ongeldig nummer: niet bewaren, tenzij het beheer "toch bewaren" kiest.
async function btwBehandel(env, f, q) {
  if (!f.btwnr) { f.btw_status = ""; return { ok: true }; }
  const c = await controleerBtw(env, f.land, f.btwnr);
  if (c.status === "ongeldig" && !q.negeer_btw) return { fout: c.nota, btw_ongeldig: true, btw: c };
  if (c.btwnr) f.btwnr = c.btwnr;
  if (c.status === "geldig" && !f.bedrijf && c.naam && c.naam !== "---") f.bedrijf = c.naam;
  f.btw_status = c.status; f.btw_gecontroleerd = Date.now();
  return { ok: true, btw: c };
}
export async function klantenBeheer(env, q) {
  if (q.actie === "btwcheck") return { ok: true, btw: await controleerBtw(env, String(q.land || "België"), q.btwnr) };
  if (q.actie === "nieuw") {           // klant zelf toevoegen (bv. een klant uit de winkel of een club)
    const email = String(q.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { fout: "Geef een geldig e-mailadres." };
    if (await klantOphalen(env, email)) return { fout: "Deze klant bestaat al. Zoek hem op in de lijst.", bestaat: true };
    const f = klantVelden(q.gegevens || {}), b = await btwBehandel(env, f, q); if (b.fout) return b;
    const k = { email, aangemaakt: new Date().toISOString(), bestellingen: [], door_beheer: true, ...f };
    await klantBewaren(env, k);
    return { ok: true, klant: k, btw: b.btw };
  }
  if (q.actie === "bewaar") {          // gegevens van een klant aanpassen (het e-mailadres blijft hetzelfde: daarmee herkennen we de klant)
    const email = String(q.email || "").trim().toLowerCase(), k = await klantOphalen(env, email);
    if (!k) return { fout: "Klant niet gevonden." };
    const f = klantVelden(q.gegevens || {}), b = await btwBehandel(env, f, q); if (b.fout) return b;
    Object.assign(k, f);
    if (!f.voornaam && !f.achternaam) { delete k.voornaam; delete k.achternaam; }
    await klantBewaren(env, k);
    return { ok: true, klant: k, btw: b.btw };
  }
  if (q.actie === "detail") {
    const email = String(q.email || "").trim().toLowerCase(), k = await klantOphalen(env, email);
    if (!k) return { fout: "Klant niet gevonden." };
    const refs = (k.bestellingen || []).filter((r) => REF.test(r)).slice(0, 30);
    const orders = (await Promise.all(refs.map((r) => laad(env, r)))).filter(Boolean).map(samenvatting);
    return { ok: true, klant: k, bestellingen: orders };
  }
  const zoek = String(q.q || "").trim().toLowerCase();
  if (zoek.includes("@")) { const k = await klantOphalen(env, zoek); return { ok: true, klanten: k ? [kort(k)] : [], volgende: "" }; }
  const r = await env.ORDERS.list({ prefix: "klant:", cursor: q.cursor || undefined, limit: 40 });
  const lijst = [];
  for (const k of r.keys) { try { const x = JSON.parse((await env.ORDERS.get(k.name)) || "null"); if (x) lijst.push(kort(x)); } catch (e) {} }
  return { ok: true, klanten: zoek ? lijst.filter((x) => (x.email + " " + x.naam + " " + x.bedrijf).toLowerCase().includes(zoek)) : lijst, volgende: r.list_complete ? "" : r.cursor };
}
const kort = (k) => ({ email: k.email, naam: k.naam || "", bedrijf: k.bedrijf || "", gemeente: k.gemeente || "", aantal: (k.bestellingen || []).length, aangemaakt: k.aangemaakt || "", nieuwsbrief: !!k.nieuwsbrief });
