import { bestelTekst, stuurMail, senderAbonnee, senderGroep, euroTekst } from "../_helpers.js";
import { INSTELLINGEN } from "../_instellingen.js";
import { laadWinkel } from "../_winkel.js";
import { hex } from "../_auth.js";
import { laadTegoed, bewaarTegoed } from "../_tegoed.js";
import { laadBon, bewaarBon } from "../_bonnen.js";
import { laadPuntenInst, laadGrootboek, bewaarGrootboek } from "../_punten.js";
import { verwerkBetaald } from "../_betaald.js";
import { juridischBlok, juridischTekst, mailHtml, para, blok, knop, bestelTabel, adresHtml, afhaalHtml, afhaalTekst, esc } from "../_mail.js";

const METHODES = { bancontact: "Bancontact", ideal: "iDEAL", creditcard: "Creditcard", banktransfer: "Overschrijving", paypal: "PayPal", belfius: "Belfius", kbc: "KBC/CBC", applepay: "Apple Pay", eps: "EPS" };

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
      const methode = METHODES[betaling.method] || betaling.method || "onbekend";
      await verwerkBetaald(env, new URL(request.url).origin, o, methode, id);
    } else {
      if ((o.punten_gebruikt > 0 || o.tegoed_cent > 0 || o.bon_cent > 0) && ["failed", "canceled", "expired"].includes(betaling.status) && !o.betaald) {   // gereserveerde punten terug vrijgeven
        try { const t = await laadTegoed(env, o.klant.email); t.entries = t.entries.filter((x) => !(x.type === "gebruik" && x.ref === ref)); await bewaarTegoed(env, o.klant.email, t); } catch (e) {}
        try { if (o.bon) { const bn = await laadBon(env, o.bon.code); if (bn) { bn.historiek = bn.historiek.filter((x) => !(x.type === "gebruik" && x.ref === ref)); await bewaarBon(env, bn); } } } catch (e) {}
        try { const gb = await laadGrootboek(env, o.klant.email); gb.entries = gb.entries.filter((x) => !(x.type === "inwissel" && x.ref === ref)); await bewaarGrootboek(env, o.klant.email, gb); } catch (e) {}
      }
      await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 90 });
    }
    return new Response("ok");
  } catch (e) {
    return new Response("fout", { status: 500 });
  }
}
