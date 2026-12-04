import { bestelTekst, stuurMail, senderAbonnee, senderGroep } from "../_helpers.js";

// Mollie roept dit aan als de status van een betaling verandert. We vragen de status zelf op bij Mollie.
export async function onRequestPost({ request, env }) {
  try {
    const form = await request.formData();
    const id = String(form.get("id") || "");
    if (!/^tr_[A-Za-z0-9]+$/.test(id)) return new Response("ok");
    const r = await fetch("https://api.mollie.com/v2/payments/" + id, { headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY } });
    if (!r.ok) return new Response("fout", { status: 500 });   // Mollie probeert later opnieuw
    const betaling = await r.json();
    const ref = betaling.metadata && betaling.metadata.ref;
    if (!ref) return new Response("ok");
    const opgeslagen = await env.ORDERS.get(ref);
    if (!opgeslagen) return new Response("ok");
    const o = JSON.parse(opgeslagen);
    o.status = betaling.status;
    if (betaling.status === "paid" && !o.betaald) {
      o.betaald = true;
      await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 365 });
      await stuurMail(env, env.MAIL_NAAR || "info@torisport.be", `Nieuwe betaalde bestelling ${ref}`, bestelTekst(o, true));
      await stuurMail(env, o.klant.email, `Bevestiging van je bestelling ${ref}`,
        `Bedankt voor je bestelling bij Torisport. We hebben je betaling ontvangen.\n\n` + bestelTekst(o, false) + `\nWe bevestigen de levering zodra we de bestelling verwerkt hebben.\nVragen? Antwoord op deze mail.`);
      // Sender: klant bijwerken en in de groep "besteld" zetten, zodat jouw automatisatie in Sender start (bv. bedankmail, vraag om een beoordeling)
      await senderAbonnee(env, o.klant.email, o.klant.naam, [env.SENDER_GROEP_KLANTEN]);
      await senderGroep(env, env.SENDER_GROEP_BESTELD, o.klant.email);
    } else {
      await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 90 });
    }
    return new Response("ok");
  } catch (e) {
    return new Response("fout", { status: 500 });
  }
}
