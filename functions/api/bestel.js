import { INSTELLINGEN } from "../_instellingen.js";
import { json, rekenMand, nieuweRef, mollieBedrag, haalProducten } from "../_helpers.js";
import { sessie, klantOphalen, klantBewaren } from "../_auth.js";

const nodig = ["naam", "email", "straat", "postcode", "gemeente"];

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    if (body.alleenBerekenen) {   // enkel het totaal tonen, nog geen betaling
      const origin0 = new URL(request.url).origin;
      const prods0 = await haalProducten(env, origin0);
      const m = rekenMand(body.regels, prods0);
      return json({ subtotaal_cent: m.subtotaal_cent, verzending_cent: m.verzending_cent, btw_cent: m.btw_cent, totaal_cent: m.totaal_cent });
    }
    if (!env.MOLLIE_API_KEY || !env.ORDERS) return json({ fout: "De winkel is nog niet volledig ingesteld." }, 500);
    const s = await sessie(env, request);
    if (!s) return json({ fout: "Meld je eerst aan om te bestellen.", aanmelden: true }, 401);
    const klant = { ...(body.klant || {}), email: s.email };   // het e-mailadres komt van de aanmelding
    for (const v of nodig) if (!String(klant[v] || "").trim()) return json({ fout: "Vul alle verplichte velden in." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(klant.email)) return json({ fout: "Controleer je e-mailadres." }, 400);
    if (!body.akkoord) return json({ fout: "Je moet akkoord gaan met de algemene voorwaarden." }, 400);

    const origin = new URL(request.url).origin;
    const prods = await haalProducten(env, origin);
    const mand = rekenMand(body.regels, prods);
    const ref = nieuweRef();

    const schoon = (s, n = 200) => String(s || "").trim().slice(0, n);
    const bestelling = {
      ref, aangemaakt: new Date().toISOString(), betaald: false, ...mand,
      klant: {
        naam: schoon(klant.naam), bedrijf: schoon(klant.bedrijf), btwnr: schoon(klant.btwnr, 30), email: schoon(klant.email),
        telefoon: schoon(klant.telefoon, 30), straat: schoon(klant.straat), postcode: schoon(klant.postcode, 12),
        gemeente: schoon(klant.gemeente), land: schoon(klant.land || "België", 40), opmerking: schoon(klant.opmerking, 600)
      }
    };

    const r = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: { currency: "EUR", value: mollieBedrag(mand.totaal_cent) },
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
    await env.ORDERS.put(ref, JSON.stringify(bestelling), { expirationTtl: 60 * 60 * 24 * 90 });
    // gegevens onthouden voor de volgende bestelling
    const k = (await klantOphalen(env, s.email)) || { email: s.email, aangemaakt: new Date().toISOString(), bestellingen: [] };
    Object.assign(k, { naam: bestelling.klant.naam, bedrijf: bestelling.klant.bedrijf, btwnr: bestelling.klant.btwnr, telefoon: bestelling.klant.telefoon,
      straat: bestelling.klant.straat, postcode: bestelling.klant.postcode, gemeente: bestelling.klant.gemeente, land: bestelling.klant.land });
    k.bestellingen = [ref, ...(k.bestellingen || [])].slice(0, 100);
    await klantBewaren(env, k);
    return json({ checkoutUrl: betaling._links.checkout.href, ref });
  } catch (e) {
    return json({ fout: e.message || "Er ging iets mis." }, 400);
  }
}
