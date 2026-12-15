import { INSTELLINGEN } from "../_instellingen.js";
import { BEDRIJF } from "../../bedrijf.js";
import { json, rekenMand, nieuweRef, mollieBedrag, haalProducten } from "../_helpers.js";
import { sessie, klantOphalen, klantBewaren } from "../_auth.js";
import { groepenVanKlant } from "../_beheer.js";
import { bepaalBtw } from "../_btw.js";
import { verversLive } from "../_live.js";
import { laadTegoed, bewaarTegoed, tegoedSaldo } from "../_tegoed.js";
import { laadPuntenInst, laadGrootboek, bewaarGrootboek, saldo, inwisselMax, spaarPunten } from "../_punten.js";

// Rekent de mand uit, met eventuele puntenkorting, en bepaalt hoeveel punten er gespaard worden.
async function berekenMetPunten(env, regels, prods, btwPercent, email, groepen, gebruik) {
  const inst = await laadPuntenInst(env);
  const m0 = rekenMand(regels, prods, btwPercent);
  let sal = { beschikbaar: 0, afwachting: 0 }, max = { punten: 0, cent: 0 };
  if (email && inst.actief) { sal = saldo(await laadGrootboek(env, email)); max = inwisselMax(inst, sal, m0.subtotaal_cent); }
  const gebruikt = gebruik ? max : { punten: 0, cent: 0 };
  const mand = gebruikt.cent ? rekenMand(regels, prods, btwPercent, gebruikt.cent) : m0;
  const spaar = email && inst.actief ? spaarPunten(inst, mand.regels, groepen, gebruikt.cent) : 0;
  return { mand, inst, max, gebruikt, spaar };
}

async function tegoedVoor(env, email, totaalCent) {
  if (!email) return { saldo: 0, gebruikt: 0 };
  const saldo0 = tegoedSaldo(await laadTegoed(env, email));
  return { saldo: saldo0, gebruikt: Math.max(0, Math.min(saldo0, totaalCent - 100)) };   // minstens 1 euro blijft via Mollie te betalen
}

const nodig = ["naam", "email", "straat", "postcode", "gemeente"];

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    if (body.alleenBerekenen) {   // enkel het totaal tonen, nog geen betaling
      const origin0 = new URL(request.url).origin;
      const s0 = await sessie(env, request);
      const prods0 = await verversLive(env, body.regels, await haalProducten(env, origin0, s0 ? s0.email : ""));
      const b0 = await bepaalBtw(env, String(body.land || "België"), body.btwnr);
      const g0 = s0 ? await groepenVanKlant(env, s0.email) : [];
      const pb = await berekenMetPunten(env, body.regels, prods0, b0.percent, s0 ? s0.email : "", g0, !!body.punten);
      const m = pb.mand;
      const tg0 = await tegoedVoor(env, s0 ? s0.email : "", m.totaal_cent);
      return json({ subtotaal_cent: m.subtotaal_cent, puntenkorting_cent: m.puntenkorting_cent, punten_gebruikt: pb.gebruikt.punten, punten_max: pb.max.punten, punten_max_cent: pb.max.cent, spaar_punten: pb.spaar, verzending_cent: m.verzending_cent, btw_cent: m.btw_cent, totaal_cent: m.totaal_cent, tegoed_cent: tg0.gebruikt, tegoed_saldo_cent: tg0.saldo, te_betalen_cent: m.totaal_cent - tg0.gebruikt,
        btw_percent: b0.percent, btw_verlegd: b0.verlegd, btw_nota: b0.nota });
    }
    if (!env.MOLLIE_API_KEY || !env.ORDERS) return json({ fout: "De winkel is nog niet volledig ingesteld." }, 500);
    const s = await sessie(env, request);
    if (!s) return json({ fout: "Meld je eerst aan om te bestellen.", aanmelden: true }, 401);
    const klant = { ...(body.klant || {}), email: s.email };   // het e-mailadres komt van de aanmelding
    for (const v of nodig) if (!String(klant[v] || "").trim()) return json({ fout: "Vul alle verplichte velden in." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(klant.email)) return json({ fout: "Controleer je e-mailadres." }, 400);
    if (!["particulier", "professioneel"].includes(klant.klanttype)) return json({ fout: "Geef aan of je als particulier of professioneel bestelt." }, 400);
    if (!body.akkoord) return json({ fout: "Je moet akkoord gaan met de algemene voorwaarden." }, 400);

    const origin = new URL(request.url).origin;
    const prods = await verversLive(env, body.regels, await haalProducten(env, origin, s.email));
    const klantgroepen = await groepenVanKlant(env, s.email);
    const land = String(klant.land || "België").trim().slice(0, 40);
    const btw = await bepaalBtw(env, land, klant.btwnr);
    const pb = await berekenMetPunten(env, body.regels, prods, btw.percent, s.email, klantgroepen, !!body.punten);
    const mand = pb.mand;
    const tg = await tegoedVoor(env, s.email, mand.totaal_cent);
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
      ref, aangemaakt: new Date().toISOString(), betaald: false, ...mand, punten_gebruikt: pb.gebruikt.punten, spaar_punten: pb.spaar, tegoed_cent: tg.gebruikt, te_betalen_cent: mand.totaal_cent - tg.gebruikt, factuuradres, klantgroepen,
      btw: { percent: btw.percent, verlegd: btw.verlegd, nota: btw.nota, btwnr: btw.btwnr, vies: btw.vies },
      voorwaarden: { akkoord_op: new Date().toISOString(), versie: BEDRIJF.versie, klanttype: klant.klanttype },
      klant: {
        klanttype: klant.klanttype, naam: schoon(klant.naam), bedrijf: schoon(klant.bedrijf), btwnr: schoon(klant.btwnr, 30), email: schoon(klant.email),
        telefoon: schoon(klant.telefoon, 30), straat: schoon(klant.straat), postcode: schoon(klant.postcode, 12),
        gemeente: schoon(klant.gemeente), land, opmerking: schoon(klant.opmerking, 600)
      }
    };

    const r = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: { currency: "EUR", value: mollieBedrag(mand.totaal_cent - tg.gebruikt) },
        description: `Torisport bestelling ${ref}`,
        redirectUrl: `${origin}/bedankt.html?ref=${ref}`,
        webhookUrl: `${origin}/api/mollie-webhook`,
        locale: "nl_BE",
        metadata: { ref }
      })
    });
    const betaling = await r.json();
    if (!r.ok || !betaling._links || !betaling._links.checkout) return json({ fout: "De betaling kon niet gestart worden. Probeer later opnieuw." }, 502);

    bestelling.mollie_id = betaling.id;
    if (tg.gebruikt > 0) {
      const t = await laadTegoed(env, s.email);
      t.entries.push({ type: "gebruik", status: "gereserveerd", cent: tg.gebruikt, ref, t: Date.now() });
      await bewaarTegoed(env, s.email, t);
    }
    if (pb.gebruikt.punten > 0) {     // punten vastzetten tot de betaling gelukt of mislukt is
      const gb = await laadGrootboek(env, s.email);
      gb.entries.push({ id: ref + "-i", type: "inwissel", status: "gereserveerd", punten: pb.gebruikt.punten, ref, t: Date.now() });
      await bewaarGrootboek(env, s.email, gb);
    }
    await env.ORDERS.put(ref, JSON.stringify(bestelling), { expirationTtl: 60 * 60 * 24 * 90 });
    // gegevens onthouden voor de volgende bestelling
    const k = (await klantOphalen(env, s.email)) || { email: s.email, aangemaakt: new Date().toISOString(), bestellingen: [] };
    Object.assign(k, { naam: bestelling.klant.naam, bedrijf: bestelling.klant.bedrijf, btwnr: bestelling.klant.btwnr, telefoon: bestelling.klant.telefoon,
      straat: bestelling.klant.straat, postcode: bestelling.klant.postcode, gemeente: bestelling.klant.gemeente, land: bestelling.klant.land, fa: factuuradres });
    k.bestellingen = [ref, ...(k.bestellingen || [])].slice(0, 100);
    await klantBewaren(env, k);
    return json({ checkoutUrl: betaling._links.checkout.href, ref });
  } catch (e) {
    return json({ fout: e.message || "Er ging iets mis." }, 400);
  }
}
