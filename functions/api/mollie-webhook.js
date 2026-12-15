import { bestelTekst, stuurMail, senderAbonnee, senderGroep, euroTekst } from "../_helpers.js";
import { INSTELLINGEN } from "../_instellingen.js";
import { hex } from "../_auth.js";
import { laadTegoed, bewaarTegoed } from "../_tegoed.js";
import { laadPuntenInst, laadGrootboek, bewaarGrootboek } from "../_punten.js";
import { juridischBlok, juridischTekst, mailHtml, para, blok, knop, bestelTabel, adresHtml, esc } from "../_mail.js";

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
      const origin = new URL(request.url).origin, k = o.klant;
      const methode = METHODES[betaling.method] || betaling.method || "onbekend";
      o.betaald = true; o.betaalmethode = methode; o.mollie_id = id;
      o.bevestig_token = hex(24);          // geheime code in de knop van de mail aan jou
      try { if (o.tegoed_cent > 0) { const t = await laadTegoed(env, k.email); for (const x of t.entries) if (x.type === "gebruik" && x.ref === ref) x.status = "definitief"; await bewaarTegoed(env, k.email, t); } } catch (e) {}
      // spaarpunten: toekennen (pas bruikbaar na de wachttijd) en gereserveerde punten definitief maken
      try {
        const gb = await laadGrootboek(env, k.email), inst = await laadPuntenInst(env), nu = Date.now();
        for (const x of gb.entries) if (x.type === "inwissel" && x.ref === ref) x.status = "definitief";
        if (o.spaar_punten > 0 && !gb.entries.some((x) => x.type === "spaar" && x.ref === ref)) {
          const beschikbaar = nu + inst.wachtDagen * 864e5;
          gb.entries.push({ id: ref + "-s", type: "spaar", punten: o.spaar_punten, ref, t: nu, beschikbaar, vervalt: inst.geldigMaanden ? beschikbaar + inst.geldigMaanden * 30.44 * 864e5 : 0 });
        }
        await bewaarGrootboek(env, k.email, gb);
        o.spaar_punten_beschikbaar_vanaf = nu + inst.wachtDagen * 864e5;
      } catch (e) {}
      await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 365 });

      // --- mail aan jou (de eigenaar) ---
      const rij = (n, v) => `<tr><td style="padding:2px 14px 2px 0;color:#5b6660;white-space:nowrap;vertical-align:top">${n}</td><td style="padding:2px 0">${v}</td></tr>`;
      const klantTabel = `<table role="presentation" cellpadding="0" cellspacing="0" style="font:14px/1.5 Arial,Helvetica,sans-serif;color:#17201D">` +
        rij("Bedrijf / club", k.bedrijf ? esc(k.bedrijf) : "-") + rij("Naam", esc(k.naam)) + rij("BTW-nummer", (o.btw && o.btw.btwnr) || k.btwnr ? esc((o.btw && o.btw.btwnr) || k.btwnr) : "-") +
        rij("Klanttype", esc(k.klanttype === "particulier" ? "Particulier (consument): 14 dagen herroepingsrecht" : "Professioneel: geen herroepingsrecht")) + rij("E-mail", esc(k.email)) + (o.klantgroepen && o.klantgroepen.length ? rij("Klantgroep", esc(o.klantgroepen.join(", "))) : "") + rij("Telefoon", k.telefoon ? esc(k.telefoon) : "-") + `</table>`;
      const refHtml = (r2) => `<p style="margin:0 0 14px;font:15px/1.55 Arial,Helvetica,sans-serif;color:#17201D">Referentie: <strong style="white-space:nowrap">${esc(r2)}</strong></p>`;
      const btw = o.btw || {};
      const btwTekst = btw.verlegd
        ? `<strong>BTW verlegd (0%)</strong> – levering binnen de EU.<br>BTW-nummer ${esc(btw.btwnr)} geldig in VIES${btw.vies && btw.vies.naam ? ": " + esc(btw.vies.naam) : ""}${btw.vies && btw.vies.adres ? "<br>" + esc(btw.vies.adres).replace(/\n/g, "<br>") : ""}<br><span style="color:#5b6660">Bewaar het bewijs van verzending naar het buitenland.</span>`
        : `${btw.percent != null ? btw.percent : INSTELLINGEN.BTW_PERCENT}% BTW aangerekend${btw.nota ? "<br><span style=\"color:#5b6660\">" + esc(btw.nota) + "</span>" : ""}`;
      const link = `${origin}/bevestig.html?ref=${encodeURIComponent(ref)}&t=${o.bevestig_token}`;
      const htmlEigenaar = mailHtml(origin, {
        voorbeeld: `Nieuwe betaalde bestelling ${ref} van ${k.naam}`,
        titel: "Nieuwe betaalde bestelling",
        inhoud: refHtml(ref) + para("Geef deze bestelling in via ISCA. Controleer eerst of alle artikelen beschikbaar zijn.") +
          blok("Artikelen", bestelTabel(o, euroTekst, true)) +
          blok("Klant", klantTabel) +
          blok("Leveradres", adresHtml(k)) +
          (o.factuuradres ? blok("Factuuradres (anders dan leveradres)", `${o.factuuradres.naam ? esc(o.factuuradres.naam) + "<br>" : ""}${esc(o.factuuradres.straat)}<br>${esc(o.factuuradres.postcode)} ${esc(o.factuuradres.gemeente)}<br>${esc(o.factuuradres.land)}`) : "") +
          blok("BTW", btwTekst) +
          (o.tegoed_cent > 0 ? blok("Tegoed", para("De klant gebruikte " + euroTekst(o.tegoed_cent) + " tegoed (uit een retour). Betaald via Mollie: " + euroTekst(o.te_betalen_cent) + ". Verwerk het tegoed in ISCA.")) : "") +
          (o.punten_gebruikt > 0 ? blok("Spaarpunten", para("De klant wisselde " + o.punten_gebruikt + " punten in: " + euroTekst(o.puntenkorting_cent) + " korting excl. BTW. Verwerk deze korting in ISCA.")) : "") +
          blok("Betaling", `Methode: <strong>${esc(methode)}</strong><br>Mollie-referentie: ${esc(id)}`) +
          (k.opmerking ? blok("Opmerking van de klant", esc(k.opmerking).replace(/\n/g, "<br>")) : "") +
          blok("Daarna", para("Heb je de bestelling in ISCA ingegeven? Kies dan of de klant een bevestiging krijgt.") + knop("Bevestiging voor de klant", link)),
        voet: "Dit is een automatische melding van de Torisport-webshop."
      });
      const tekstEigenaar = bestelTekst(o, true) +
        (o.factuuradres ? `\n\nFACTUURADRES\n${o.factuuradres.naam ? o.factuuradres.naam + "\n" : ""}${o.factuuradres.straat}\n${o.factuuradres.postcode} ${o.factuuradres.gemeente}\n${o.factuuradres.land}` : "") +
        `\n\nBTW: ${btw.verlegd ? "verlegd (0%), " + btw.btwnr : (btw.percent != null ? btw.percent : INSTELLINGEN.BTW_PERCENT) + "%"}\nBETALING: ${methode} / ${id}\n\nBevestiging voor de klant sturen na ISCA: ${link}`;
      await stuurMail(env, env.MAIL_NAAR || "webshop@torisport.be", `Nieuwe betaalde bestelling ${ref}`, tekstEigenaar, htmlEigenaar);

      // --- mail aan de klant: enkel 'betaling ontvangen'; de bevestiging stuur jij zelf na ISCA ---
      if (INSTELLINGEN.AUTO_MAIL_KLANT) {
        const htmlKlant = mailHtml(origin, {
          voorbeeld: `We hebben je betaling ontvangen voor bestelling ${ref}.`,
          titel: "Betaling ontvangen",
          inhoud: para("Bedankt voor je bestelling! We hebben je betaling ontvangen en gaan je bestelling verwerken. Je krijgt een bevestiging zodra we ze verwerkt hebben.") + refHtml(ref) +
            blok("Je bestelling", bestelTabel(o, euroTekst, false)) +
            blok("Leveradres", adresHtml(k)) + (o.spaar_punten > 0 ? blok("Spaarpunten", para("Met deze bestelling spaar je " + o.spaar_punten + " punten. Je kan ze gebruiken vanaf " + new Date(o.spaar_punten_beschikbaar_vanaf).toLocaleDateString("nl-BE") + ". Je saldo zie je in je account.")) : "") + juridischBlok(origin, o)
        });
        await stuurMail(env, k.email, `Betaling ontvangen voor bestelling ${ref}`,
          `Bedankt voor je bestelling bij Torisport. We hebben je betaling ontvangen en gaan je bestelling verwerken. Je krijgt een bevestiging zodra we ze verwerkt hebben.\n\n` + bestelTekst(o, false) + juridischTekst(origin, o), htmlKlant);
      }
      // Sender: klant bijwerken en in de groep "besteld" zetten, zodat jouw automatisatie in Sender start
      await senderAbonnee(env, k.email, k.naam, [env.SENDER_GROEP_KLANTEN]);
      await senderGroep(env, env.SENDER_GROEP_BESTELD, k.email);
    } else {
      if ((o.punten_gebruikt > 0 || o.tegoed_cent > 0) && ["failed", "canceled", "expired"].includes(betaling.status) && !o.betaald) {   // gereserveerde punten terug vrijgeven
        try { const t = await laadTegoed(env, o.klant.email); t.entries = t.entries.filter((x) => !(x.type === "gebruik" && x.ref === ref)); await bewaarTegoed(env, o.klant.email, t); } catch (e) {}
        try { const gb = await laadGrootboek(env, o.klant.email); gb.entries = gb.entries.filter((x) => !(x.type === "inwissel" && x.ref === ref)); await bewaarGrootboek(env, o.klant.email, gb); } catch (e) {}
      }
      await env.ORDERS.put(ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 90 });
    }
    return new Response("ok");
  } catch (e) {
    return new Response("fout", { status: 500 });
  }
}
