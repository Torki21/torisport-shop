import { bestelTekst, stuurMail, senderAbonnee, senderGroep, euroTekst } from "./_helpers.js";
import { INSTELLINGEN } from "./_instellingen.js";
import { laadWinkel } from "./_winkel.js";
import { hex } from "./_auth.js";
import { laadTegoed, bewaarTegoed } from "./_tegoed.js";
import { laadPuntenInst, laadGrootboek, bewaarGrootboek } from "./_punten.js";
import { juridischBlok, juridischTekst, mailHtml, para, blok, knop, bestelTabel, adresHtml, afhaalHtml, afhaalTekst, esc } from "./_mail.js";
import { laadBon, bewaarBon, maakBon, toonCode } from "./_bonnen.js";
import { telGebruik } from "./_codes.js";
import { stuurBonnen } from "./_bonmail.js";
import { voegToeAanRegister } from "./_statistiek.js";
import { kenBonusToe } from "./_marketing.js";

// Alles wat moet gebeuren zodra een bestelling betaald is (via Mollie, of volledig met cadeaubon/tegoed).
export async function verwerkBetaald(env, origin, o, methode, id) {
  const k = o.klant, afh = (await laadWinkel(env)).afhalen, ref = o.ref;
  o.status = "paid"; o.betaald = true; o.betaalmethode = methode; if (id) o.mollie_id = id;
  o.bevestig_token = hex(24);          // geheime code in de knop van de mail aan jou
  try { if (o.tegoed_cent > 0) { const t = await laadTegoed(env, k.email); for (const x of t.entries) if (x.type === "gebruik" && x.ref === ref) x.status = "definitief"; await bewaarTegoed(env, k.email, t); } } catch (e) {}
  try { if (o.bon && o.bon_cent > 0) { const bn = await laadBon(env, o.bon.code); if (bn) { for (const h of bn.historiek) if (h.type === "gebruik" && h.ref === ref) h.status = "definitief"; await bewaarBon(env, bn); } } } catch (e) {}
  try { if (o.code_korting) await telGebruik(env, o.code_korting.code, k.email); } catch (e) {}
  try {                                 // cadeaubonnen aanmaken (nooit twee keer)
    if (!o.bonnen) {
      const w = await laadWinkel(env); o.bonnen = [];
      for (const r of o.regels) if (r.bon) for (let i = 0; i < r.aantal; i++) {
        const g = r.bon_gegevens || {}, b = await maakBon(env, w, { cent: r.bon_cent, bron: "web", ref, koper_email: k.email, naam: g.naam, van: g.van, email: g.email, boodschap: g.boodschap });
        o.bonnen.push({ code: b.code, cent: b.bedrag_cent, naar: g.email || k.email, naam: g.naam || "", van: g.van || "", vervalt: b.vervalt, boodschap: g.boodschap || "" });
      }
    }
  } catch (e) {}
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
  try { await voegToeAanRegister(env, [o]); } catch (e) {}          // statistieken (blijven bewaard)
  try { await kenBonusToe(env, origin, o); } catch (e) {}            // omzetbonus (enkel als je die aanzette in het beheer)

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
  const iscaLijst = o.regels.filter((r) => !r.bon && r.sku).map((r) => `${r.sku}\t${r.aantal}\t${(r.merk ? r.merk + " " : "") + r.titel + (r.variant ? " (" + r.variant + ")" : "")}`);
  const link = `${origin}/bevestig.html?ref=${encodeURIComponent(ref)}&t=${o.bevestig_token}`;
  const htmlEigenaar = mailHtml(origin, {
    voorbeeld: `Nieuwe betaalde bestelling ${ref} van ${k.naam}`,
    titel: "Nieuwe betaalde bestelling",
    inhoud: refHtml(ref) + para("Geef deze bestelling in via ISCA. Controleer eerst of alle artikelen beschikbaar zijn. Noteer het webshopnummer " + ref + " als referentie/opmerking in ISCA, en vul daarna het ISCA-ordernummer in bij deze bestelling in het beheer, zodat je ze later snel terugvindt.") + knop("Open de bestelling in het beheer", origin + "/beheer.html#bestelling=" + encodeURIComponent(ref)) +
      blok("Artikelen", bestelTabel(o, euroTekst, true)) +
      (iscaLijst.length ? blok("Kopieer naar ISCA (referentie, aantal, omschrijving)", `<pre style="margin:0;padding:10px 12px;background:#f3f1ea;border-radius:8px;font:13px/1.6 Consolas,Menlo,monospace;color:#17201D;white-space:pre-wrap;word-break:break-word">${esc(iscaLijst.join("\n"))}</pre>` + para("Selecteer de regels en plak ze in ISCA: de kolommen staan gescheiden met een tab.")) : "") +
      blok("Klant", klantTabel) +
      (o.digitaal ? blok("Geen verzending", para("Deze bestelling bevat enkel cadeaubon(nen). Ze zijn automatisch per mail verstuurd.")) : o.afhalen ? blok("AFHALEN IN DE WINKEL", para("De klant haalt deze bestelling zelf af. Er is geen verzending. Zet de bestelling klaar en stuur daarna de melding 'klaar voor afhaling' (knop hieronder).")) : blok("Leveradres", adresHtml(k))) +
      (o.bonnen && o.bonnen.length ? blok("Cadeaubonnen aangemaakt", o.bonnen.map((b) => esc(toonCode(b.code)) + " – " + esc(euroTekst(b.cent)) + " – naar " + esc(b.naar)).join("<br>")) : "") +
      (o.bon_cent > 0 ? blok("Cadeaubon gebruikt", para("De klant betaalde " + euroTekst(o.bon_cent) + " met cadeaubon " + toonCode(o.bon.code) + ". Het saldo van de bon is automatisch aangepast.")) : "") +
      (o.code_korting ? blok("Kortingscode", para("Code " + o.code_korting.code + (o.code_korting.label ? " (" + o.code_korting.label + ")" : "") + ": " + euroTekst(o.code_korting.cent) + " korting excl. BTW. Verwerk deze korting in ISCA.")) : "") +
      (o.factuuradres ? blok("Factuuradres (anders dan leveradres)", `${o.factuuradres.naam ? esc(o.factuuradres.naam) + "<br>" : ""}${esc(o.factuuradres.straat)}<br>${esc(o.factuuradres.postcode)} ${esc(o.factuuradres.gemeente)}<br>${esc(o.factuuradres.land)}`) : "") +
      blok("BTW", btwTekst) +
      (o.tegoed_cent > 0 ? blok("Tegoed", para("De klant gebruikte " + euroTekst(o.tegoed_cent) + " tegoed (uit een retour). Betaald via Mollie: " + euroTekst(o.te_betalen_cent) + ". Verwerk het tegoed in ISCA.")) : "") +
      (o.punten_gebruikt > 0 ? blok("Spaarpunten", para("De klant wisselde " + o.punten_gebruikt + " punten in: " + euroTekst(o.puntenkorting_cent) + " korting excl. BTW. Verwerk deze korting in ISCA.")) : "") +
      blok("Betaling", `Methode: <strong>${esc(methode)}</strong><br>Mollie-referentie: ${esc(id)}`) +
      (k.opmerking ? blok("Opmerking van de klant", esc(k.opmerking).replace(/\n/g, "<br>")) : "") +
      blok("Daarna", para(o.afhalen ? "Heb je de bestelling in ISCA ingegeven? Kies dan of de klant een bevestiging krijgt. Ligt de bestelling klaar in de winkel? Gebruik dezelfde knop: daar vind je ook 'Klaar voor afhaling'." : "Heb je de bestelling in ISCA ingegeven? Kies dan of de klant een bevestiging krijgt.") + knop(o.afhalen ? "Bevestiging / klaar voor afhaling" : "Bevestiging voor de klant", link)),
    voet: "Dit is een automatische melding van de Torisport-webshop."
  });
  const tekstEigenaar = bestelTekst(o, true) +
    (o.factuuradres ? `\n\nFACTUURADRES\n${o.factuuradres.naam ? o.factuuradres.naam + "\n" : ""}${o.factuuradres.straat}\n${o.factuuradres.postcode} ${o.factuuradres.gemeente}\n${o.factuuradres.land}` : "") +
    `\n\nBTW: ${btw.verlegd ? "verlegd (0%), " + btw.btwnr : (btw.percent != null ? btw.percent : INSTELLINGEN.BTW_PERCENT) + "%"}\nBETALING: ${methode} / ${id}\n\nBevestiging voor de klant sturen na ISCA${o.afhalen ? " (en melding 'klaar voor afhaling')" : ""}: ${link}`;
  await stuurMail(env, env.MAIL_NAAR || "webshop@torisport.be", `Nieuwe betaalde bestelling ${ref}`, tekstEigenaar, htmlEigenaar);

  // --- mail aan de klant: enkel 'betaling ontvangen'; de bevestiging stuur jij zelf na ISCA ---
  if (INSTELLINGEN.AUTO_MAIL_KLANT) {
    const htmlKlant = mailHtml(origin, {
      voorbeeld: `We hebben je betaling ontvangen voor bestelling ${ref}.`,
      titel: "Betaling ontvangen",
      inhoud: para("Bedankt voor je bestelling! We hebben je betaling ontvangen en gaan je bestelling verwerken. Je krijgt een bevestiging zodra we ze verwerkt hebben." + (o.afhalen ? " Je haalt je bestelling zelf af in onze winkel. We mailen je zodra ze klaarligt." : "") + (o.bonnen && o.bonnen.length ? " Je cadeaubon(nen) ontvang je in een aparte mail." : "")) + refHtml(ref) +
        blok("Je bestelling", bestelTabel(o, euroTekst, false)) +
        (o.digitaal ? "" : blok(o.afhalen ? "Afhalen in de winkel" : "Leveradres", o.afhalen ? afhaalHtml(afh) : adresHtml(k))) + (o.spaar_punten > 0 ? blok("Spaarpunten", para("Met deze bestelling spaar je " + o.spaar_punten + " punten. Je kan ze gebruiken vanaf " + new Date(o.spaar_punten_beschikbaar_vanaf).toLocaleDateString("nl-BE") + ". Je saldo zie je in je account.")) : "") + juridischBlok(origin, o)
    });
    await stuurMail(env, k.email, `Betaling ontvangen voor bestelling ${ref}`,
      `Bedankt voor je bestelling bij Torisport. We hebben je betaling ontvangen en gaan je bestelling verwerken. Je krijgt een bevestiging zodra we ze verwerkt hebben.\n\n` + (o.afhalen ? afhaalTekst(afh) + "We mailen je zodra je bestelling klaarligt.\n\n" : "") + bestelTekst(o, false) + juridischTekst(origin, o), htmlKlant);
  }
  // Sender: klant bijwerken en in de groep "besteld" zetten, zodat jouw automatisatie in Sender start
  try { await stuurBonnen(env, origin, o); } catch (e) {}
  await senderAbonnee(env, k.email, k.naam, [env.SENDER_GROEP_KLANTEN]);
  await senderGroep(env, env.SENDER_GROEP_BESTELD, k.email);
}
