import { stuurMail, euroTekst } from "./_helpers.js";
import { laadTegoed, bewaarTegoed } from "./_tegoed.js";
import { laadGrootboek, bewaarGrootboek } from "./_punten.js";
import { laadRetouren, bewaarRetouren } from "./api/retour.js";
import { RETOUR, afgeleid } from "../bedrijf.js";
import { laadBon, bewaarBon, vervalDatum, toonCode } from "./_bonnen.js";
import { laadWinkel } from "./_winkel.js";
import { INSTELLINGEN } from "./_instellingen.js";
import { mailHtml, para, knop, blok, esc } from "./_mail.js";

// Verzendkosten bij een retour (excl. BTW):
// - volledige retour: de betaalde standaardverzending (en toeslagen) wordt terugbetaald
// - gedeeltelijke retour: de verzendkosten van de heenzending worden niet terugbetaald
// - gratis verzending (drempel) en de behouden artikelen zakken onder de drempel: de standaardverzendkosten worden afgetrokken
export function verzendRetour(o, retour, alleRetouren) {
  const actief = (x) => x.ref === o.ref && x.status !== "afgewezen";
  const totaalAantal = o.regels.filter((r) => !r.bon).reduce((a, r) => a + r.aantal, 0);
  const geretourneerd = alleRetouren.filter(actief).reduce((a, r) => a + r.items.reduce((b, i) => b + i.aantal, 0), 0);
  const itemsEx = (x) => x.items.reduce((a, i) => a + i.stuk_cent * i.aantal, 0);
  if (geretourneerd >= totaalAantal) return { terug: o.verzending_cent || 0, aftrek: 0, nota: (o.verzending_cent ? "Volledige retour: de betaalde verzendkosten worden terugbetaald (enkel de standaardlevering)." : "") };
  const drempel = o.gratis_vanaf_excl_cent || 0, std = o.verzending_std_cent != null ? o.verzending_std_cent : INSTELLINGEN.VERZENDING_CENT;
  const toeslag = o.toeslag_cent || 0, gratisKregen = drempel > 0 && !o.afhalen && ((o.verzending_cent || 0) - toeslag) === 0 && o.regels.some((r) => !r.bon);
  if (!gratisKregen) return { terug: 0, aftrek: 0, nota: "Gedeeltelijke retour: de verzendkosten van de heenzending worden niet terugbetaald." };
  const ck = o.codekorting_cent || 0, basis = (o.gewoon_cent != null ? o.gewoon_cent : o.subtotaal_cent) - ck;
  const eerder = alleRetouren.filter((x) => actief(x) && x.id !== retour.id).reduce((a, x) => a + itemsEx(x), 0);
  const voor = basis - eerder, na = voor - itemsEx(retour);
  if (voor < drempel || na >= drempel) return { terug: 0, aftrek: 0, nota: "Gedeeltelijke retour: de verzendkosten van de heenzending worden niet terugbetaald." };
  return { terug: 0, aftrek: std, nota: "Gratis verzending vervalt: de behouden artikelen vallen onder de drempel. De standaardverzendkosten worden in mindering gebracht." };
}

// Voorgesteld bedrag (incl. BTW) dat terugbetaald wordt voor deze retour
export function voorstelBedrag(o, retour, alleRetouren) {
  const itemsEx = retour.items.reduce((a, i) => a + i.stuk_cent * i.aantal, 0);
  const basis = o.gewoon_cent != null ? o.gewoon_cent : o.subtotaal_cent, aandeel = basis ? itemsEx / basis : 0;
  let ex = itemsEx - ((o.puntenkorting_cent || 0) + (o.codekorting_cent || 0)) * aandeel;
  const v = verzendRetour(o, retour, alleRetouren);
  ex += v.terug - v.aftrek;
  const pct = o.btw && !o.btw.verlegd ? (o.btw.percent != null ? o.btw.percent : 21) : 0;
  return Math.max(0, Math.min(o.totaal_cent, Math.round(ex * (1 + pct / 100))));
}

// Verdeling van een terugbetaling: eerst terug via Mollie (tot wat Mollie echt ontving), de rest op de gebruikte cadeaubon, daarna als tegoed.
export function ruimte(o, lijst, huidigId) {
  const eerder = lijst.filter((x) => x.ref === o.ref && x.id !== huidigId && ["terugbetaald", "tegoed"].includes(x.status));
  const som = (k) => eerder.reduce((a, x) => a + ((x.verdeling && x.verdeling[k]) || (k === "mollie" && x.status === "terugbetaald" ? x.bedrag_cent || 0 : 0)), 0);
  return { mollie: o.mollie_id ? Math.max(0, (o.te_betalen_cent != null ? o.te_betalen_cent : o.totaal_cent) - som("mollie")) : 0,
    bon: Math.max(0, (o.bon && o.bon_cent ? o.bon_cent : 0) - som("bon")), tegoed: Math.max(0, (o.tegoed_cent || 0) - som("tegoed")), bon_code: o.bon ? o.bon.code : "" };
}
export function verdeel(bedrag, ru) {
  const m = Math.min(bedrag, ru.mollie), b = Math.min(bedrag - m, ru.bon), t = bedrag - m - b;
  return { mollie: m, bon: b, tegoed: t };
}

export const STATEN = {
  ok: "In orde (nieuw en volledig)", geopend: "Geopend of gebruikt", beschadigd: "Beschadigd",
  onvolledig: "Onvolledig (onderdelen of verpakking ontbreken)", niet_terug: "Niet verkoopbaar",
};

// Artikelen zoals ze effectief ontvangen zijn (aantal = ontvangen, prijs = prijs na aftrek voor de staat van het artikel)
function ontvangenItems(r, metAftrek) {
  if (!r.ontvangst) return r.items;
  return r.items.map((it, n) => {
    const x = r.ontvangst.items[n] || { ontvangen: it.aantal, aftrek_pct: 0 };
    return { ...it, aantal: x.ontvangen, stuk_cent: metAftrek ? Math.round(it.stuk_cent * (1 - (x.aftrek_pct || 0) / 100)) : it.stuk_cent };
  });
}

export function voorstelOntvangst(o, r, alle) {
  if (!r.ontvangst) return voorstelBedrag(o, r, alle);
  const adj = { ...r, items: ontvangenItems(r, true) };
  return voorstelBedrag(o, adj, alle.map((x) => (x.id === r.id ? adj : x)));
}

function ontvangstTabel(r) {
  if (!r.ontvangst) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">` + r.items.map((it, n) => {
    const x = r.ontvangst.items[n] || {};
    const staat = x.ontvangen < it.aantal ? `${x.ontvangen} van ${it.aantal} ontvangen` : (STATEN[x.staat] || "In orde");
    return `<tr><td style="padding:4px 10px 4px 0;white-space:nowrap">${it.aantal}×</td><td style="padding:4px 0">${esc(it.titel)}${it.variant ? " (" + esc(it.variant) + ")" : ""}<br><span style="color:#5b6660;font-size:12px">${esc(staat)}${x.aftrek_pct ? " · waardevermindering " + x.aftrek_pct + "%" : ""}${x.opm ? " · " + esc(x.opm) : ""}</span></td></tr>`;
  }).join("") + `</table>`;
}

async function mailKlant(env, origin, retour, onderwerp, titel, inhoud) {
  await stuurMail(env, retour.email, onderwerp, titel + "\n\n" + inhoud.replace(/<[^>]+>/g, ""), mailHtml(origin, { voorbeeld: titel, titel, inhoud }));
}

export async function behandelRetour(env, request, q) {
  const lijst = await laadRetouren(env), i = lijst.findIndex((x) => x.id === q.id);
  if (i < 0) return { fout: "Retour niet gevonden." };
  const r = lijst[i], origin = new URL(request.url).origin, d = afgeleid();
  const o = JSON.parse((await env.ORDERS.get(r.ref)) || "null");
  if (!o) return { fout: "De bestelling is niet meer beschikbaar." };
  const nota = String(q.nota || "").slice(0, 600);
  if (q.actie === "verwijderen") { for (const f of r.fotos || []) { try { await env.ORDERS.delete("retourfoto:" + r.id + ":" + f.id); } catch (e) {} } lijst.splice(i, 1); await bewaarRetouren(env, lijst); return { ok: true, retouren: lijst }; }
  if (q.actie === "afwijzen" && ["aangevraagd", "goedgekeurd", "ontvangen"].includes(r.status)) {
    r.status = "afgewezen";
    await mailKlant(env, origin, r, "Je retouraanvraag " + r.id, "Je retouraanvraag is niet aanvaard", para("Beste " + r.naam + ",") + para("We kunnen je retouraanvraag " + r.id + " voor bestelling " + r.ref + " helaas niet aanvaarden." + (nota ? "\n\n" + nota : "")) + para("Antwoord gerust op deze mail als je vragen hebt."));
  } else if (q.actie === "goedkeuren" && r.status === "aangevraagd") {
    r.status = "goedgekeurd";
    if (!r.bon) r.bon = crypto.randomUUID().replace(/-/g, "");
    const bonUrl = origin + "/retourbon.html?id=" + encodeURIComponent(r.id) + "&t=" + r.bon;
    const adres = RETOUR.adres || d.volledigeNaam + ", " + d.adres;
    await mailKlant(env, origin, r, "Je retour " + r.id + " is goedgekeurd", "Je retour is goedgekeurd",
      para("Beste " + r.naam + ",") + para("Je retour " + r.id + " voor bestelling " + r.ref + " is goedgekeurd. Stuur de artikelen terug naar:\n" + adres + "\n\nVermeld het retournummer " + r.id + " in of op het pakket, en gebruik de originele verpakking. " + d.retourtekst) +
      para("Druk je retourbon af en steek hem in of plak hem op het pakket. Zo kunnen we je retour meteen herkennen:") + knop("Retourbon afdrukken", bonUrl) +
      (RETOUR.labelUrl ? para("Je kan hier een retourlabel aanmaken:") + knop("Retourlabel aanmaken", RETOUR.labelUrl) : "") + (nota ? para(nota) : "") +
      para("Zodra we je pakket ontvangen en gecontroleerd hebben, volgt de " + (r.afhandeling === "tegoed" ? "toekenning van je tegoed" : "terugbetaling") + "."));
  } else if (q.actie === "ontvangst" && ["aangevraagd", "goedgekeurd", "ontvangen"].includes(r.status)) {
    const tekst = (v, n) => String(v || "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
    const items = r.items.map((it, n) => {
      const x = (Array.isArray(q.items) ? q.items[n] : null) || {};
      const ontvangen = Math.max(0, Math.min(it.aantal, Math.floor(Number(x.ontvangen))));
      return { ontvangen: Number.isFinite(ontvangen) ? ontvangen : it.aantal, staat: STATEN[x.staat] ? x.staat : "ok",
        aftrek_pct: Math.max(0, Math.min(100, Math.round(Number(x.aftrek_pct) || 0))), opm: tekst(x.opm, 300) };
    });
    r.ontvangst = { t: (r.ontvangst && r.ontvangst.t) || Date.now(), bijgewerkt: Date.now(), items, conform: q.conform !== false,
      reden_niet_conform: tekst(q.reden_niet_conform, 500), opmerking: tekst(q.opmerking, 800), klant_gemaild: r.ontvangst && r.ontvangst.klant_gemaild };
    if (["terugbetaling", "tegoed"].includes(q.afhandeling)) r.afhandeling = q.afhandeling;
    r.status = "ontvangen";
    r.ontvangst.voorstel_cent = voorstelOntvangst(o, r, lijst);
  } else if (q.actie === "mailontvangst" && r.status === "ontvangen" && r.ontvangst) {
    const bedrag = Math.round(Number(q.bedrag_cent)) > 0 ? Math.round(Number(q.bedrag_cent)) : voorstelOntvangst(o, r, lijst);
    const afwijking = !r.ontvangst.conform || r.ontvangst.items.some((x, n) => x.ontvangen < r.items[n].aantal || x.staat !== "ok" || x.aftrek_pct);
    await mailKlant(env, origin, r, "We hebben je retour " + r.id + " ontvangen", afwijking ? "Je retour is ontvangen en gecontroleerd" : "Je retour is ontvangen",
      para("Beste " + r.naam + ",") + para("We hebben je pakket voor retour " + r.id + " (bestelling " + r.ref + ") ontvangen en gecontroleerd.") +
      blok("Resultaat van de controle", ontvangstTabel(r)) +
      (r.ontvangst.conform ? "" : para("Je retour voldoet niet volledig aan onze retourvoorwaarden" + (r.ontvangst.reden_niet_conform ? ": " + r.ontvangst.reden_niet_conform : ".") + " Bij een artikel dat beschadigd, gebruikt of onvolledig terugkomt, kunnen we een waardevermindering aanrekenen.")) +
      (r.ontvangst.opmerking ? para(r.ontvangst.opmerking) : "") + (nota ? para(nota) : "") +
      para("Bedrag dat we " + (r.afhandeling === "tegoed" ? "als tegoed toekennen" : "terugbetalen") + ": " + euroTekst(bedrag) + " (incl. BTW).") +
      para("Ben je het hier niet mee eens? Antwoord dan op deze mail, dan bekijken we het samen."));
    r.ontvangst.klant_gemaild = Date.now();
  } else if (q.actie === "afhandelen" && ["goedgekeurd", "aangevraagd", "ontvangen"].includes(r.status)) {
    if (["terugbetaling", "tegoed"].includes(q.afhandeling)) r.afhandeling = q.afhandeling;
    let bedrag = Math.round(Number(q.bedrag_cent));
    if (!(bedrag > 0)) bedrag = voorstelOntvangst(o, r, lijst);
    const reedsTerug = lijst.filter((x) => x.ref === r.ref && x.id !== r.id && ["terugbetaald", "tegoed"].includes(x.status)).reduce((a, x) => a + (x.bedrag_cent || 0), 0);
    if (bedrag + reedsTerug > o.totaal_cent) return { fout: "Het bedrag is hoger dan wat nog terugbetaald kan worden (" + euroTekst(o.totaal_cent - reedsTerug) + ")." };
    const ru = ruimte(o, lijst, r.id);
    if (r.afhandeling === "terugbetaling") {
      const v = verdeel(bedrag, ru);
      if (v.mollie > 0 && (!o.mollie_id || !env.MOLLIE_API_KEY)) return { fout: "Terugbetalen via Mollie is niet mogelijk voor deze bestelling." };
      let bn = null;
      if (v.bon > 0) { bn = o.bon ? await laadBon(env, o.bon.code) : null; if (!bn) return { fout: "De gebruikte cadeaubon is niet meer terug te vinden." }; }
      if (v.mollie > 0) {
        const res = await fetch("https://api.mollie.com/v2/payments/" + o.mollie_id + "/refunds", { method: "POST", headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ amount: { currency: "EUR", value: (v.mollie / 100).toFixed(2) }, description: "Retour " + r.id + " bestelling " + r.ref, metadata: { retour: r.id } }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return { fout: "Mollie kon niet terugbetalen: " + (j.detail || j.title || res.status) };
        r.mollie_refund = j.id;
      }
      if (v.bon > 0) {
        const w = await laadWinkel(env), nu = Date.now();
        bn.historiek.push({ type: "correctie", cent: v.bon, ref: r.ref, retour: r.id, t: nu, reden: "retour " + r.id });
        bn.vervalt = vervalDatum(w.bonnen.geldigMaanden);
        await bewaarBon(env, bn);
        r.bon_terug = { code: bn.code, cent: v.bon, vervalt: bn.vervalt };
      }
      if (v.tegoed > 0) {
        const t = await laadTegoed(env, r.email);
        t.entries.push({ type: "tegoed", cent: v.tegoed, ref: r.ref, retour: r.id, t: Date.now() });
        await bewaarTegoed(env, r.email, t);
      }
      r.verdeling = v; r.status = "terugbetaald";
    } else {
      const t = await laadTegoed(env, r.email);
      t.entries.push({ type: "tegoed", cent: bedrag, ref: r.ref, retour: r.id, t: Date.now() });
      await bewaarTegoed(env, r.email, t); r.status = "tegoed"; r.verdeling = { mollie: 0, bon: 0, tegoed: bedrag };
    }
    r.bedrag_cent = bedrag; r.afgehandeld = Date.now();
    // spaarpunten van de geretourneerde artikelen intrekken en ingewisselde punten teruggeven
    try {
      const itemsEx = ontvangenItems(r, false).reduce((a, x) => a + x.stuk_cent * x.aantal, 0), aandeel = (o.gewoon_cent != null ? o.gewoon_cent : o.subtotaal_cent) ? itemsEx / (o.gewoon_cent != null ? o.gewoon_cent : o.subtotaal_cent) : 0, nu = Date.now();
      const intrekken = Math.round((o.spaar_punten || 0) * aandeel), terug = Math.round((o.punten_gebruikt || 0) * aandeel);
      if (intrekken || terug) {
        const gb = await laadGrootboek(env, r.email);
        if (intrekken) gb.entries.push({ id: r.id + "-x", type: "correctie", punten: -intrekken, t: nu, beschikbaar: nu, reden: "retour " + r.id });
        if (terug) gb.entries.push({ id: r.id + "-t", type: "correctie", punten: terug, t: nu, beschikbaar: nu, vervalt: 0, reden: "retour " + r.id });
        await bewaarGrootboek(env, r.email, gb);
      }
    } catch (e) {}
    await mailKlant(env, origin, r, "Je retour " + r.id + " is afgehandeld", r.status === "tegoed" ? "Je tegoed staat klaar" : "Je terugbetaling is verwerkt",
      para("Beste " + r.naam + ",") + (r.status === "tegoed"
        ? para("We hebben je retour " + r.id + " ontvangen. Een tegoed van " + euroTekst(bedrag) + " (incl. BTW) staat in je account en wordt bij je volgende bestelling automatisch afgetrokken.") + knop("Naar de webshop", origin)
        : para("We hebben je retour " + r.id + " ontvangen. " + (r.verdeling && r.verdeling.mollie > 0 ? "We betalen " + euroTekst(r.verdeling.mollie) + " terug op de betaalmethode van je bestelling. Dat duurt meestal enkele werkdagen." : "")) +
        (r.bon_terug ? para("Het deel dat je met cadeaubon " + toonCode(r.bon_terug.code) + " betaalde (" + euroTekst(r.bon_terug.cent) + ") is terug op diezelfde cadeaubon gezet. Een cadeaubon kan niet in geld terugbetaald worden. De bon is opnieuw geldig tot " + new Date(r.bon_terug.vervalt).toLocaleDateString("nl-BE", { day: "numeric", month: "long", year: "numeric" }) + ".") + knop("Cadeaubon bekijken", origin + "/bon.html?c=" + encodeURIComponent(r.bon_terug.code)) : "") +
        (r.verdeling && r.verdeling.tegoed > 0 ? para(euroTekst(r.verdeling.tegoed) + " staat als tegoed in je account.") : "")) + (r.ontvangst && (r.ontvangst.items.some((x) => x.aftrek_pct || x.staat !== "ok") || !r.ontvangst.conform) ? blok("Resultaat van de controle", ontvangstTabel(r)) : "") + (nota ? para(nota) : ""));
    // herinnering aan jou voor de boekhouding
    await stuurMail(env, env.MAIL_NAAR || d.email, "Retour " + r.id + " afgehandeld: maak een creditnota in ISCA",
      "Retour " + r.id + " (bestelling " + r.ref + ") is afgehandeld als " + r.status + " voor " + euroTekst(bedrag) + ". Maak een creditnota in ISCA.", null);
  } else if (q.actie === "omruilen" && ["goedgekeurd", "aangevraagd", "ontvangen"].includes(r.status)) {
    // Omruiling: de klant krijgt een ander artikel in de plaats, er wordt niets terugbetaald. Een prijsverschil naar de klant toe wordt tegoed; bijbetalen regel je zelf met de klant.
    const nieuw = String(q.nieuw || "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 200);
    if (!nieuw) return { fout: "Vul in welk artikel de klant in de plaats krijgt." };
    const verschil = Math.round(Number(q.verschil_cent) || 0);
    if (Math.abs(verschil) > 500000) return { fout: "Dat prijsverschil is niet geldig." };
    if (verschil < 0) { const t = await laadTegoed(env, r.email); t.entries.push({ type: "tegoed", cent: -verschil, ref: r.ref, retour: r.id, t: Date.now() }); await bewaarTegoed(env, r.email, t); }
    r.status = "omgeruild"; r.afhandeling = "omruiling"; r.bedrag_cent = 0; r.afgehandeld = Date.now();
    r.omruil = { nieuw, verschil_cent: verschil, t: Date.now(), notitie: String(q.notitie || "").slice(0, 500) };
    await mailKlant(env, origin, r, "Je omruiling " + r.id, "We ruilen je artikel om",
      para("Beste " + r.naam + ",") + para("We hebben je retour " + r.id + " (bestelling " + r.ref + ") ontvangen. We ruilen het om voor: " + nieuw + ".") +
      (verschil < 0 ? para("Het artikel dat je kreeg is goedkoper: het verschil van " + euroTekst(-verschil) + " (incl. BTW) staat als tegoed in je account en wordt bij je volgende bestelling automatisch afgetrokken.")
        : verschil > 0 ? para("Het nieuwe artikel is " + euroTekst(verschil) + " (incl. BTW) duurder. We nemen contact met je op voor de bijbetaling, of antwoord gerust op deze mail.") : "") +
      (r.omruil.notitie ? para(r.omruil.notitie) : "") + para("We sturen je nieuwe artikel zo snel mogelijk op. Je krijgt een mail met de zendingsinfo."));
    await stuurMail(env, env.MAIL_NAAR || d.email, "Omruiling " + r.id + ": nieuw artikel versturen en documenten in ISCA",
      "Omruiling " + r.id + " (bestelling " + r.ref + ") voor " + r.email + ".\nNieuw artikel: " + nieuw + "\nPrijsverschil: " + (verschil ? euroTekst(Math.abs(verschil)) + (verschil < 0 ? " tegoed aan klant" : " bij te betalen door klant") : "geen") + "\nVergeet niet: verzenden, en een creditnota + nieuwe factuur (of omruilnota) in ISCA.", null);
  } else return { fout: "Deze actie kan nu niet." };
  await bewaarRetouren(env, lijst);
  return { ok: true, retouren: lijst };
}

// lijst voor het beheer, met voorgesteld bedrag
export async function retourenVoorBeheer(env) {
  const lijst = await laadRetouren(env), uit = [];
  for (const r of lijst) {
    let o = null; try { o = JSON.parse((await env.ORDERS.get(r.ref)) || "null"); } catch (e) {}
    const k = (o && o.klant) || {};
    uit.push({ ...r, voorstel_cent: o ? voorstelOntvangst(o, r, lijst) : 0, verzendnota: o ? verzendRetour(o, r, lijst).nota : "", besteldatum: o ? o.aangemaakt : "",
      ruimte: o ? ruimte(o, lijst, r.id) : null, klant: { naam: k.naam || r.naam, bedrijf: k.bedrijf || "", email: r.email, telefoon: k.telefoon || "", klanttype: k.klanttype || "", btwnr: k.btwnr || "",
        adres: [k.straat, [k.postcode, k.gemeente].filter(Boolean).join(" "), k.land].filter(Boolean).join(", "), betaald_cent: o ? o.totaal_cent : 0 },
      staten: STATEN });
  }
  return uit;
}
