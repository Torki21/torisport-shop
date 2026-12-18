// Beheer: bestellingen en klanten bekijken en opvolgen (alles zit in KV: sleutels "TS-…" en "klant:…").
import { klantOphalen, klantBewaren } from "./_auth.js";
import { stuurMail } from "./_helpers.js";
import { mailHtml, para, knop } from "./_mail.js";
import { controleerBtw } from "./_btw.js";
import { beheerderSessie } from "./_beheer.js";
import { stuurKlaarMail } from "./api/bevestig.js";

// Vervoerders en de link waarmee de klant zijn pakket volgt.
export const VERVOERDERS = { UPS: "UPS", DPD: "DPD", GLS: "GLS", Bpost: "Bpost", Andere: "Andere" };
export function trackLink(vervoerder, nummer) {
  const n = String(nummer || "").trim();
  if (!n) return "";
  if (/^https?:\/\//i.test(n)) return n;
  const c = encodeURIComponent(n.replace(/\s+/g, ""));
  if (vervoerder === "UPS") return "https://www.ups.com/track?loc=nl_BE&tracknum=" + c;
  if (vervoerder === "DPD") return "https://tracking.dpd.de/status/nl_BE/parcel/" + c;
  if (vervoerder === "GLS") return "https://gls-group.com/BE/nl/pakketten-volgen?match=" + c;
  if (vervoerder === "Bpost") return "https://track.bpost.cloud/btr/web/#/search?itemCode=" + c + "&lang=nl";
  return "";
}
async function stuurVerzondMail(env, request, o, vervoerder, nummer, link, later) {
  const zin = later ? `Je kan je bestelling ${o.ref} nu volgen.` : `Goed nieuws: je bestelling ${o.ref} is onderweg.`;
  const tekst = zin + "\n\n" + (vervoerder && vervoerder !== "Andere" ? `Vervoerder: ${vervoerder}\n` : "") + (nummer && !/^https?:/i.test(nummer) ? `Trackingnummer: ${nummer}\n` : "") + (link ? `Volg je pakket: ${link}\n` : "") + "\nVragen? Antwoord gerust op deze mail.\n\nTorisport";
  const origin = new URL(request.url).origin, naam = (o.klant.naam || "").split(/\s+/)[0] || "";
  const html = mailHtml(origin, { voorbeeld: `Je bestelling ${o.ref} is onderweg`, titel: later ? "Volg je pakket" : "Je bestelling is onderweg",
    inhoud: para(naam ? "Dag " + naam + "," : "Dag,") + para(zin) +
      ((vervoerder && vervoerder !== "Andere") || (nummer && !/^https?:/i.test(nummer)) ? para((vervoerder && vervoerder !== "Andere" ? "Vervoerder: " + vervoerder : "") + (vervoerder && vervoerder !== "Andere" && nummer && !/^https?:/i.test(nummer) ? "\n" : "") + (nummer && !/^https?:/i.test(nummer) ? "Trackingnummer: " + nummer : "")) : "") +
      (link ? knop("Volg je pakket", link) : "") + para("Vragen? Antwoord gerust op deze mail.\n\nTorisport") });
  return stuurMail(env, o.klant.email, later ? `Volg je bestelling ${o.ref}` : `Je bestelling ${o.ref} is verzonden`, tekst, html);
}
async function stuurFeedbackMail(env, request, o) {
  const origin = new URL(request.url).origin, naam = (o.klant.naam || "").split(/\s+/)[0] || "";
  const tekst = `${naam ? "Dag " + naam + "," : "Dag,"}\n\nJe bestelling ${o.ref} is intussen bij je. Hoe was alles? Antwoord gerust op deze mail: wat goed liep, en vooral wat we beter kunnen doen.\n\nBedankt!\nTorisport`;
  const html = mailHtml(origin, { voorbeeld: "Hoe was je bestelling bij Torisport?", titel: "Hoe was je bestelling?",
    inhoud: para(naam ? "Dag " + naam + "," : "Dag,") + para(`Je bestelling ${o.ref} is intussen bij je. Hoe was alles? Antwoord gerust op deze mail: wat goed liep, en vooral wat we beter kunnen doen.`) + para("Bedankt!\nTorisport") });
  return stuurMail(env, o.klant.email, "Hoe was je bestelling bij Torisport?", tekst, html);
}
const DAG = 864e5;
// Is een tevredenheidsmail verstandig? Niet als de klant er recent een kreeg, en bij vaste klanten (3+ bestellingen) niet opnieuw.
function feedbackInfo(k) {
  const laatste = k && k.feedback_mail_op ? Date.parse(k.feedback_mail_op) : 0, aantal = k && k.bestellingen ? k.bestellingen.length : 1;
  const recent = laatste && Date.now() - laatste < 180 * DAG, vast = aantal >= 3 && !!laatste;
  return { laatste: laatste ? k.feedback_mail_op : null, aantal, afraden: !!(recent || vast), reden: recent ? "Deze klant kreeg al een tevredenheidsmail op " + k.feedback_mail_op.slice(0, 10) + "." : vast ? "Dit is een vaste klant (" + aantal + " bestellingen) die al een tevredenheidsmail kreeg." : "" };
}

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
  naam: (o.klant && (o.klant.bedrijf || o.klant.naam)) || "", email: (o.klant && o.klant.email) || "", aantal: (o.regels || []).reduce((a, r) => a + (r.aantal || 0), 0),
  stap: { isca: !!o.verwerkt_op, centrale: !!o.centrale_op, klaar: !!o.klaar_verstuurd_op, verzonden: !!(o.verzonden_op || o.afgehaald_op), feedback: !!o.feedback_mail_op },
  eind: o.verzonden_op || o.afgehaald_op || "", isca_order: o.isca_order || "", isca_factuur: o.isca_factuur || ""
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
    else {
      refs = await alleRefs(env);
      if (zoek) {                 // zoeken op webshopnummer, ISCA-ordernummer, factuurnummer of klantnaam (in de laatste 400 bestellingen)
        const z = zoek.toLowerCase(), op = refs.filter((r) => r.toLowerCase().includes(z)), gevonden = new Set(op);
        const meer = (await Promise.all(refs.slice(0, 400).filter((r) => !gevonden.has(r)).map((r) => laad(env, r)))).filter((o) => o && [o.isca_order, o.isca_factuur, o.klant && o.klant.naam, o.klant && o.klant.bedrijf].some((v) => v && String(v).toLowerCase().includes(z)));
        refs = [...op, ...meer.map((o) => o.ref)].sort().reverse();
      }
    }
    if (q.filter) {            // opvolging: kijkt naar de laatste 250 bestellingen
      const lijst = (await Promise.all(refs.slice(0, 250).map((r) => laad(env, r)))).filter((o) => o && o.betaald && !o.geannuleerd_op && !(o.digitaal));
      const nu = Date.now();
      const f = {
        isca: (o) => !o.verwerkt_op, geenisca: (o) => !o.isca_order && (o.verwerkt_op || o.centrale_op || o.verzonden_op || o.afgehaald_op), geenfactuur: (o) => !o.isca_factuur && (o.verzonden_op || o.afgehaald_op), centrale: (o) => o.verwerkt_op && !o.centrale_op && !o.afhalen,
        verzenden: (o) => !o.afhalen && o.verwerkt_op && !o.verzonden_op, afhalen: (o) => o.afhalen && !o.afgehaald_op,
        feedback: (o) => (o.verzonden_op || o.afgehaald_op) && !o.feedback_mail_op && nu - Date.parse(o.verzonden_op || o.afgehaald_op) > 5 * DAG
      }[q.filter];
      let res = f ? lijst.filter(f) : lijst;
      if (q.filter === "feedback") { const ks = {}; res = (await Promise.all(res.map(async (o) => { const e = o.klant.email; if (!(e in ks)) ks[e] = await klantOphalen(env, e); return feedbackInfo(ks[e]).afraden ? null : o; }))).filter(Boolean); }
      return { ok: true, bestellingen: res.slice(0, 100).map(samenvatting), totaal: res.length, volgende: 0 };
    }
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
    const kl = o.klant && o.klant.email ? await klantOphalen(env, o.klant.email) : null;
    return { ok: true, bestelling: { ...rest, status_tekst: bestelStatus(o) }, feedback: feedbackInfo(kl) };
  }
  const nu = new Date().toISOString();
  const wie = await beheerderSessie(env, request), door = (wie && (wie.naam || wie.email)) || "";
  if (q.actie === "isca_nummers") {
    const sch = (v) => String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, 40);
    const ord = sch(q.order), fac = sch(q.factuur);
    if ((ord && !/^[\w\-\/. ]+$/.test(ord)) || (fac && !/^[\w\-\/. ]+$/.test(fac))) return { fout: "Gebruik enkel letters, cijfers en - / . in de ISCA-nummers." };
    if (ord && ord !== o.isca_order && !q.toch) {          // hetzelfde ISCA-nummer bij een andere bestelling?
      const refs = await alleRefs(env), dubbel = (await Promise.all(refs.slice(0, 400).filter((r) => r !== ref).map((r) => laad(env, r)))).find((x) => x && x.isca_order === ord);
      if (dubbel) return { waarschuwing: "ISCA-ordernummer " + ord + " staat al bij bestelling " + dubbel.ref + ". Toch opslaan?" };
    }
    o.isca_order = ord; o.isca_factuur = fac; o.isca_nummers_door = door; o.isca_nummers_op = nu;
    if (ord) { o.verwerkt_op = o.verwerkt_op || nu; o.isca_door = o.isca_door || door; }
  }
  else if (q.actie === "stap") {
    const aan = !!q.aan, st = String(q.stap || "");
    if (!o.betaald || o.geannuleerd_op) return { fout: "Deze bestelling is niet betaald of geannuleerd." };
    if (aan && ["centrale", "verzonden", "klaar", "afgehaald"].includes(st) && !o.isca_order && !q.toch) return { waarschuwing: "Er is nog geen ISCA-ordernummer genoteerd bij deze bestelling. Noteer het eerst, of ga toch verder." };
    if (st === "isca") { if (aan) { o.verwerkt_op = o.verwerkt_op || nu; o.isca_door = door; } else { if (o.verzonden_op || o.afgehaald_op) return { fout: "Zet eerst 'verzonden' terug." }; delete o.verwerkt_op; delete o.isca_door; delete o.centrale_op; delete o.centrale_door; } }
    else if (st === "centrale") { if (aan) { o.verwerkt_op = o.verwerkt_op || nu; o.isca_door = o.isca_door || door; o.centrale_op = o.centrale_op || nu; o.centrale_door = door; } else { if (o.verzonden_op) return { fout: "Zet eerst 'verzonden' terug." }; delete o.centrale_op; delete o.centrale_door; } }
    else if (st === "verzonden") {
      if (o.afhalen) return { fout: "Dit is een afhaalbestelling." };
      if (aan) {
        const vervoerder = VERVOERDERS[q.vervoerder] ? q.vervoerder : "", nummer = String(q.track || "").trim().replace(/\s+/g, " ").slice(0, 300);
        if (nummer && !/^https?:\/\//i.test(nummer) && !/^[A-Za-z0-9 \-]{6,40}$/.test(nummer)) return { fout: "Dit trackingnummer ziet er niet goed uit (6 tot 40 letters of cijfers)." };
        const link = trackLink(vervoerder, nummer);
        if (q.mail && o.klant && o.klant.email && !o.verzonden_mail_op) {
          if (!(await stuurVerzondMail(env, request, o, vervoerder, nummer, link))) return { fout: "De mail kon niet verstuurd worden. De bestelling is niet aangepast." };
          o.verzonden_mail_op = nu;
        }
        o.verwerkt_op = o.verwerkt_op || nu; o.centrale_op = o.centrale_op || nu; o.verzonden_op = o.verzonden_op || nu; o.verzonden_door = door;
        o.vervoerder = vervoerder; o.track = nummer; o.track_url = link;
      } else { delete o.verzonden_op; delete o.verzonden_door; }
    }
    else if (st === "klaar") {
      if (!o.afhalen) return { fout: "Dit is geen afhaalbestelling." };
      if (aan) {
        o.verwerkt_op = o.verwerkt_op || nu; o.isca_door = o.isca_door || door;
        if (q.mail) { const r = await stuurKlaarMail(env, new URL(request.url).origin, o, q.nota); if (r.fout) return { fout: r.fout }; }
        else o.klaar_verstuurd_op = o.klaar_verstuurd_op || nu, o.klaar_zonder_mail = true;
        o.klaar_door = door;
      } else { delete o.klaar_verstuurd_op; delete o.klaar_zonder_mail; delete o.klaar_door; }
    }
    else if (st === "afgehaald") { if (!o.afhalen) return { fout: "Dit is geen afhaalbestelling." }; if (aan) { o.verwerkt_op = o.verwerkt_op || nu; o.afgehaald_op = o.afgehaald_op || nu; o.afgehaald_door = door; } else { delete o.afgehaald_op; delete o.afgehaald_door; } }
    else return { fout: "Onbekende stap." };
  }
  else if (q.actie === "track") {            // trackinginfo toevoegen of aanpassen nadat de bestelling al verzonden is
    if (!o.verzonden_op || o.afhalen) return { fout: "Markeer de bestelling eerst als verzonden." };
    const vervoerder = VERVOERDERS[q.vervoerder] ? q.vervoerder : (o.vervoerder || ""), nummer = String(q.track || "").trim().replace(/\s+/g, " ").slice(0, 300);
    if (!nummer) return { fout: "Geef een trackingnummer of link in." };
    if (!/^https?:\/\//i.test(nummer) && !/^[A-Za-z0-9 \-]{6,40}$/.test(nummer)) return { fout: "Dit trackingnummer ziet er niet goed uit (6 tot 40 letters of cijfers)." };
    const link = trackLink(vervoerder, nummer);
    if (q.mail && o.klant && o.klant.email) {
      if (!(await stuurVerzondMail(env, request, o, vervoerder, nummer, link, true))) return { fout: "De mail kon niet verstuurd worden. De tracking is niet bewaard." };
      o.track_mail_op = nu;
    }
    o.vervoerder = vervoerder; o.track = nummer; o.track_url = link;
  }
  else if (q.actie === "feedback_status") {          // hoe reageerde de klant op de tevredenheidsmail? (handmatig bijgehouden)
    if (!o.feedback_mail_op) return { fout: "Er is nog geen tevredenheidsmail verstuurd." };
    const zet = (veld, aan) => { if (aan) o[veld] = o[veld] || nu; else delete o[veld]; };
    zet("feedback_antwoord_op", !!q.antwoord); zet("feedback_review_op", !!q.review);
    o.feedback_notitie = String(q.notitie || "").trim().slice(0, 500); o.feedback_status_door = door;
  }
  else if (q.actie === "feedback") {
    if (!(o.verzonden_op || o.afgehaald_op)) return { fout: "Verstuur of overhandig de bestelling eerst." };
    if (o.feedback_mail_op) return { fout: "De tevredenheidsmail is al verstuurd op " + o.feedback_mail_op.slice(0, 10) + "." };
    const kl = await klantOphalen(env, o.klant.email), fi = feedbackInfo(kl);
    if (fi.afraden && !q.toch) return { waarschuwing: fi.reden + " Toch versturen?" };
    if (!(await stuurFeedbackMail(env, request, o))) return { fout: "De mail kon niet verstuurd worden." };
    o.feedback_mail_op = nu; o.feedback_door = door;
    if (kl) { kl.feedback_mail_op = nu; await klantBewaren(env, kl); }
  }
  else if (q.actie === "verwerkt") o.verwerkt_op = o.verwerkt_op || nu;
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
