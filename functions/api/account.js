import { json } from "../_helpers.js";
import { sessie, klantOphalen, klantBewaren } from "../_auth.js";
import { laadRetouren } from "./retour.js";
import { toonCode, bonSaldo, bonGeldig } from "../_bonnen.js";
import { laadTegoed } from "../_tegoed.js";
import { besparing, bonusStatus, laadBonus } from "../_marketing.js";

const t = (x, n = 120) => String(x == null ? "" : x).trim().slice(0, n);

// Alles van de aangemelde klant op één plaats: bestellingen, retouren, cadeaubonnen, tegoed, gegevens.
export async function onRequestGet({ request, env }) {
  const s = await sessie(env, request);
  if (!s) return json({ ingelogd: false }, 401);
  const k = (await klantOphalen(env, s.email)) || {};
  const retouren = await laadRetouren(env);
  const bestellingen = [], voorBesparing = [];
  for (const ref of (k.bestellingen || []).slice(0, 60)) {
    let o = null; try { o = JSON.parse((await env.ORDERS.get(ref)) || "null"); } catch (e) {}
    if (!o || !o.betaald) continue;
    voorBesparing.push({ afhalen: !!o.afhalen, digitaal: !!o.digitaal, verzending_basis_cent: o.verzending_std_cent || 0, verzending_cent: o.verzending_cent || 0, toeslag_cent: o.toeslag_cent || 0,
      btw_verlegd: !!(o.btw && o.btw.verlegd), btw_percent: o.btw && o.btw.percent != null ? o.btw.percent : null, korting_incl_cent: (o.incl_cent && o.incl_cent.codekorting) || 0, puntenkorting_incl_cent: (o.incl_cent && o.incl_cent.puntenkorting) || 0,
      regels: (o.regels || []).map((r) => ({ bon: !!r.bon, korting: r.korting || 0, stuk_cent: r.stuk_cent || 0, aantal: r.aantal || 0 })) });
    bestellingen.push({
      ref, datum: o.aangemaakt, totaal_cent: o.totaal_cent || 0, afhalen: !!o.afhalen, verzending_cent: o.verzending_cent || 0,
      methode: o.betaalmethode || "", tegoed_cent: o.tegoed_cent || 0, bon_cent: o.bon_cent || 0, punten_gebruikt: o.punten_gebruikt || 0, korting_cent: (o.code_korting && o.code_korting.cent) || 0,
      regels: (o.regels || []).map((r) => ({ titel: r.titel, variant: r.variant || "", aantal: r.aantal, stuk_cent: r.stuk_cent || 0, bon: !!r.bon })),
      retouren: retouren.filter((r) => r.ref === ref).map((r) => ({ id: r.id, ref, status: r.status, afhandeling: r.afhandeling, t: r.t, bedrag_cent: r.bedrag_cent || 0, items: (r.items || []).map((i) => ({ aantal: i.aantal, titel: i.titel, variant: i.variant || "" })) }))
    });
  }
  // cadeaubonnen die deze klant kocht of kreeg
  const bonnen = [];
  try {
    let cursor;
    do {
      const l = await env.ORDERS.list({ prefix: "bon:", cursor });
      for (const sl of l.keys) {
        let b = null; try { b = JSON.parse((await env.ORDERS.get(sl.name)) || "null"); } catch (e) {}
        if (!b) continue;
        const gekocht = (b.koper_email || "").toLowerCase() === s.email, gekregen = (b.email || "").toLowerCase() === s.email;
        if (!gekocht && !gekregen) continue;
        bonnen.push({ code: toonCode(b.code), codeRuw: b.code, rol: gekocht ? "gekocht" : "gekregen", bedrag_cent: b.bedrag_cent, saldo_cent: bonSaldo(b), vervalt: b.vervalt, geldig: bonGeldig(b), naam: b.naam || "", aangemaakt: b.aangemaakt });
      }
      cursor = l.list_complete ? null : l.cursor;
    } while (cursor);
  } catch (e) {}
  bonnen.sort((a, b) => String(b.aangemaakt).localeCompare(String(a.aangemaakt)));
  const tg = await laadTegoed(env, s.email);
  const tegoedHist = (tg.entries || []).slice(-15).reverse().map((x) => ({ type: x.type, cent: x.cent, ref: x.ref || "", status: x.status || "", t: x.t, reden: x.reden || "" }));
  return json({ ingelogd: true, email: s.email, aangemaakt: k.aangemaakt || "", nieuwsbrief: !!k.nieuwsbrief, besparing: (await laadBonus(env)).voordeel ? besparing(voorBesparing) : null, bonus: await bonusStatus(env, s.email).catch(() => ({ actief: false })), bestellingen, bonnen, tegoed_historiek: tegoedHist,
    klant: { naam: k.naam || "", bedrijf: k.bedrijf || "", btwnr: k.btwnr || "", telefoon: k.telefoon || "", straat: k.straat || "", postcode: k.postcode || "", gemeente: k.gemeente || "", land: k.land || "België", fa: k.fa || null } });
}

// Gegevens aanpassen (de volgende bestelling gebruikt ze meteen)
export async function onRequestPost({ request, env }) {
  try {
    const s = await sessie(env, request);
    if (!s) return json({ fout: "Meld je opnieuw aan." }, 401);
    const b = await request.json();
    const k = (await klantOphalen(env, s.email)) || { email: s.email, aangemaakt: new Date().toISOString(), bestellingen: [] };
    const land = t(b.land, 40) || "België";
    Object.assign(k, { naam: t(b.naam), bedrijf: t(b.bedrijf), btwnr: t(b.btwnr, 30), telefoon: t(b.telefoon, 30), straat: t(b.straat), postcode: t(b.postcode, 12), gemeente: t(b.gemeente), land });
    if (typeof b.nieuwsbrief === "boolean") k.nieuwsbrief = b.nieuwsbrief;
    await klantBewaren(env, k);
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Opslaan lukte niet." }, 400);
  }
}
