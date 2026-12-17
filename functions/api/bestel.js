import { INSTELLINGEN } from "../_instellingen.js";
import { BEDRIJF } from "../../bedrijf.js";
import { json, rekenMand, nieuweRef, mollieBedrag, haalProducten } from "../_helpers.js";
import { sessie, klantOphalen, klantBewaren } from "../_auth.js";
import { groepenVanKlant } from "../_beheer.js";
import { laadWinkel } from "../_winkel.js";
import { normCode, toonCode, laadBon, bewaarBon, bonSaldo, bonGeldig } from "../_bonnen.js";
import { zoekCode, codeKorting } from "../_codes.js";
import { verwerkBetaald } from "../_betaald.js";
import { bepaalBtw } from "../_btw.js";
import { verversLive } from "../_live.js";
import { laadTegoed, bewaarTegoed, tegoedSaldo } from "../_tegoed.js";
import { laadPuntenInst, laadGrootboek, bewaarGrootboek, saldo, inwisselMax, spaarPunten } from "../_punten.js";

// Rekent de hele mand uit: kortingscode, spaarpunten, cadeaubon (betaalmiddel) en tegoed, in die volgorde.
async function berekenAlles(env, body, prods, btwPercent, email, groepen, afhalen) {
  const regels = body.regels, inst = await laadPuntenInst(env), winkel = await laadWinkel(env);
  let bon = null, kRegel = null, codeInfo = null;
  const invoer = String(body.code || "").trim();
  if (invoer) {
    const nb = normCode(invoer), b = nb.startsWith("TORI") && nb.length === 12 ? await laadBon(env, nb) : null;
    if (b) {
      if (!bonGeldig(b)) codeInfo = { code: toonCode(b.code), fout: "Deze cadeaubon is verlopen." };
      else if (bonSaldo(b) <= 0) codeInfo = { code: toonCode(b.code), fout: "Het saldo van deze cadeaubon is opgebruikt." };
      else bon = b;
    } else {
      const z = await zoekCode(env, invoer, email, groepen);
      if (z && z.fout) codeInfo = { code: invoer.toUpperCase(), fout: z.fout }; else if (z) kRegel = z.regel;
    }
  }
  const m0 = rekenMand(regels, prods, btwPercent, 0, afhalen, winkel);
  let ck = 0;
  if (kRegel) { const r = codeKorting(kRegel, m0.regels); if (r.fout) { codeInfo = { code: kRegel.code, fout: r.fout }; kRegel = null; } else ck = r.cent; }
  const puntenOk = !kRegel || kRegel.combineer_punten;
  let sal = { beschikbaar: 0, afwachting: 0 }, max = { punten: 0, cent: 0 };
  if (email && inst.actief && puntenOk) { sal = saldo(await laadGrootboek(env, email)); max = inwisselMax(inst, sal, m0.gewoon_cent - ck); }
  const gebruikt = body.punten && puntenOk ? max : { punten: 0, cent: 0 };
  const mand = gebruikt.cent || ck ? rekenMand(regels, prods, btwPercent, gebruikt.cent, afhalen, winkel, ck) : m0;
  const spaar = email && inst.actief ? spaarPunten(inst, mand.regels.filter((r) => !r.bon), groepen, gebruikt.cent) : 0;
  // betaalmiddelen: cadeaubon (niet voor de aankoop van cadeaubonnen zelf) en tegoed. Wat overblijft via Mollie is 0 of minstens 1 euro.
  const totaal = mand.totaal_cent;
  let bonCent = bon ? Math.min(bonSaldo(bon), mand.gewoon_incl_cent) : 0;
  const tegSaldo = email ? tegoedSaldo(await laadTegoed(env, email)) : 0;
  let tegCent = Math.min(tegSaldo, totaal - bonCent);
  let rest = totaal - bonCent - tegCent;
  if (rest > 0 && rest < 100) { let tekort = 100 - rest; const a = Math.min(bonCent, tekort); bonCent -= a; tekort -= a; tegCent -= Math.min(tegCent, tekort); rest = totaal - bonCent - tegCent; }
  return { mand, inst, max, gebruikt, spaar, ck, kRegel, bon, bonCent, tegCent, tegSaldo, rest, codeInfo };
}

const nodig = ["naam", "email", "straat", "postcode", "gemeente"];
const nodigAfhalen = ["naam", "email"];

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const alleenBonnen = Array.isArray(body.regels) && body.regels.length > 0 && body.regels.every((r) => r && (r.bon_cent != null || r.bon));
    if (body.alleenBerekenen) {   // enkel het totaal tonen, nog geen betaling
      const origin0 = new URL(request.url).origin;
      const s0 = await sessie(env, request), email0 = s0 ? s0.email : "";
      const prods0 = await verversLive(env, body.regels, await haalProducten(env, origin0, email0));
      const win0 = await laadWinkel(env), afh0 = !!body.afhalen && win0.afhalen.actief;
      const b0 = await bepaalBtw(env, afh0 || alleenBonnen ? "België" : String(body.land || "België"), body.btwnr);
      const g0 = s0 ? await groepenVanKlant(env, s0.email) : [];
      const pb = await berekenAlles(env, body, prods0, b0.percent, email0, g0, afh0);
      const m = pb.mand;
      const code = pb.codeInfo || (pb.bon ? { code: toonCode(pb.bon.code), soort: "bon", saldo_cent: bonSaldo(pb.bon) } : pb.kRegel ? { code: pb.kRegel.code, soort: "korting", label: pb.kRegel.label || "" } : null);
      return json({ subtotaal_cent: m.subtotaal_cent, puntenkorting_cent: m.puntenkorting_cent, codekorting_cent: m.codekorting_cent, code, bon_cent: pb.bonCent, digitaal: m.digitaal,
        punten_gebruikt: pb.gebruikt.punten, punten_max: pb.max.punten, punten_max_cent: pb.max.cent, spaar_punten: pb.spaar, verzending_cent: m.verzending_cent, verzending_std_cent: m.verzending_std_cent, btw_cent: m.btw_cent, totaal_cent: m.totaal_cent,
        tegoed_cent: pb.tegCent, tegoed_saldo_cent: pb.tegSaldo, te_betalen_cent: pb.rest, punten_geblokkeerd: !!(pb.kRegel && !pb.kRegel.combineer_punten),
        btw_percent: b0.percent, btw_verlegd: b0.verlegd, btw_nota: b0.nota, afhalen: afh0, incl_cent: m.incl_cent, toeslag_cent: m.toeslag_cent, gratis_vanaf_excl_cent: m.gratis_vanaf_excl_cent, gewoon_cent: m.gewoon_cent });
    }
    if (!env.ORDERS) return json({ fout: "De winkel is nog niet volledig ingesteld." }, 500);
    const s = await sessie(env, request);
    if (!s) return json({ fout: "Meld je eerst aan om te bestellen.", aanmelden: true }, 401);
    const klant = { ...(body.klant || {}), email: s.email };   // het e-mailadres komt van de aanmelding
    const afhalen = !!body.afhalen && (await laadWinkel(env)).afhalen.actief;
    const lichtAdres = afhalen || alleenBonnen;      // afhalen of enkel cadeaubonnen: geen leveradres nodig
    if (lichtAdres) { klant.straat = klant.straat || ""; klant.postcode = klant.postcode || ""; klant.gemeente = klant.gemeente || ""; klant.land = "België"; klant.fa = ""; }
    for (const v of (lichtAdres ? nodigAfhalen : nodig)) if (!String(klant[v] || "").trim()) return json({ fout: "Vul alle verplichte velden in." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(klant.email)) return json({ fout: "Controleer je e-mailadres." }, 400);
    if (!["particulier", "professioneel"].includes(klant.klanttype)) return json({ fout: "Geef aan of je als particulier of professioneel bestelt." }, 400);
    if (!body.akkoord) return json({ fout: "Je moet akkoord gaan met de algemene voorwaarden." }, 400);

    const origin = new URL(request.url).origin;
    const prods = await verversLive(env, body.regels, await haalProducten(env, origin, s.email));
    const klantgroepen = await groepenVanKlant(env, s.email);
    const land = lichtAdres ? "België" : String(klant.land || "België").trim().slice(0, 40);
    const btw = await bepaalBtw(env, land, klant.btwnr);
    const pb = await berekenAlles(env, body, prods, btw.percent, s.email, klantgroepen, afhalen);
    if (pb.codeInfo && pb.codeInfo.fout) return json({ fout: pb.codeInfo.fout }, 400);
    const mand = pb.mand;
    const tg = { gebruikt: pb.tegCent };
    if (pb.rest > 0 && !env.MOLLIE_API_KEY) return json({ fout: "De winkel is nog niet volledig ingesteld." }, 500);
    const ref = nieuweRef();
    // eigen factuuradres (optioneel)
    let factuuradres = null;
    if (klant.fa) {
      for (const v of ["fa_straat", "fa_postcode", "fa_gemeente"]) if (!String(klant[v] || "").trim()) return json({ fout: "Vul het volledige factuuradres in of vink 'ander factuuradres' uit." }, 400);
      const fl = String(klant.fa_land || land).trim().slice(0, 40);
      factuuradres = { naam: String(klant.fa_naam || "").trim().slice(0, 200), straat: String(klant.fa_straat).trim().slice(0, 200),
        postcode: String(klant.fa_postcode).trim().slice(0, 12), gemeente: String(klant.fa_gemeente).trim().slice(0, 200), land: fl };
    }

    const schoon = (s, n = 200) => String(s || "").trim().slice(0, n);
    const bestelling = {
      ref, aangemaakt: new Date().toISOString(), betaald: false, ...mand, afhalen, code_korting: pb.kRegel ? { code: pb.kRegel.code, label: pb.kRegel.label || "", cent: pb.ck } : null, bon: pb.bon ? { code: pb.bon.code, cent: pb.bonCent } : null, bon_cent: pb.bonCent, punten_gebruikt: pb.gebruikt.punten, spaar_punten: pb.spaar, tegoed_cent: tg.gebruikt, te_betalen_cent: pb.rest, factuuradres, klantgroepen,
      btw: { percent: btw.percent, verlegd: btw.verlegd, nota: btw.nota, btwnr: btw.btwnr, vies: btw.vies },
      voorwaarden: { akkoord_op: new Date().toISOString(), versie: BEDRIJF.versie, klanttype: klant.klanttype },
      klant: {
        klanttype: klant.klanttype, naam: schoon(klant.naam), bedrijf: schoon(klant.bedrijf), btwnr: schoon(klant.btwnr, 30), email: schoon(klant.email),
        telefoon: schoon(klant.telefoon, 30), straat: schoon(klant.straat), postcode: schoon(klant.postcode, 12),
        gemeente: schoon(klant.gemeente), land, opmerking: schoon(klant.opmerking, 600)
      }
    };

    let betaling = null;
    if (pb.rest > 0) {
    const r = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: { currency: "EUR", value: mollieBedrag(pb.rest) },
        description: `Torisport bestelling ${ref}`,
        redirectUrl: `${origin}/bedankt.html?ref=${ref}`,
        webhookUrl: `${origin}/api/mollie-webhook`,
        locale: "nl_BE",
        metadata: { ref }
      })
    });
    betaling = await r.json();
    if (!r.ok || !betaling._links || !betaling._links.checkout) return json({ fout: "De betaling kon niet gestart worden. Probeer later opnieuw." }, 502);

    bestelling.mollie_id = betaling.id;
    }
    if (tg.gebruikt > 0) {
      const t = await laadTegoed(env, s.email);
      t.entries.push({ type: "gebruik", status: "gereserveerd", cent: tg.gebruikt, ref, t: Date.now() });
      await bewaarTegoed(env, s.email, t);
    }
    if (pb.bonCent > 0) {            // cadeaubon vastzetten tot de betaling gelukt of mislukt is
      const bn = await laadBon(env, pb.bon.code);
      bn.historiek.push({ type: "gebruik", status: "gereserveerd", cent: -pb.bonCent, ref, t: Date.now() });
      await bewaarBon(env, bn);
    }
    if (pb.gebruikt.punten > 0) {     // punten vastzetten tot de betaling gelukt of mislukt is
      const gb = await laadGrootboek(env, s.email);
      gb.entries.push({ id: ref + "-i", type: "inwissel", status: "gereserveerd", punten: pb.gebruikt.punten, ref, t: Date.now() });
      await bewaarGrootboek(env, s.email, gb);
    }
    await env.ORDERS.put(ref, JSON.stringify(bestelling), { expirationTtl: 60 * 60 * 24 * 730 });
    // gegevens onthouden voor de volgende bestelling
    const k = (await klantOphalen(env, s.email)) || { email: s.email, aangemaakt: new Date().toISOString(), bestellingen: [] };
    Object.assign(k, { naam: bestelling.klant.naam, bedrijf: bestelling.klant.bedrijf, btwnr: bestelling.klant.btwnr, telefoon: bestelling.klant.telefoon,
      straat: bestelling.klant.straat, postcode: bestelling.klant.postcode, gemeente: bestelling.klant.gemeente, land: bestelling.klant.land, fa: factuuradres });
    k.bestellingen = [ref, ...(k.bestellingen || [])].slice(0, 100);
    await klantBewaren(env, k);
    if (!betaling) {                  // volledig betaald met cadeaubon en/of tegoed: geen Mollie nodig
      const o = JSON.parse(await env.ORDERS.get(ref));
      await verwerkBetaald(env, origin, o, pb.bonCent && tg.gebruikt ? "Cadeaubon en tegoed" : pb.bonCent ? "Cadeaubon" : "Tegoed", "");
      return json({ checkoutUrl: `${origin}/bedankt.html?ref=${ref}`, ref });
    }
    return json({ checkoutUrl: betaling._links.checkout.href, ref });
  } catch (e) {
    return json({ fout: e.message || "Er ging iets mis." }, 400);
  }
}
