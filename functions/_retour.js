import { stuurMail, euroTekst } from "./_helpers.js";
import { laadTegoed, bewaarTegoed } from "./_tegoed.js";
import { laadGrootboek, bewaarGrootboek } from "./_punten.js";
import { laadRetouren, bewaarRetouren } from "./api/retour.js";
import { RETOUR, afgeleid } from "../bedrijf.js";
import { mailHtml, para, knop, blok, esc } from "./_mail.js";

// Voorgesteld bedrag (incl. BTW) dat terugbetaald wordt voor deze retour
export function voorstelBedrag(o, retour, alleRetouren) {
  const itemsEx = retour.items.reduce((a, i) => a + i.stuk_cent * i.aantal, 0);
  const aandeel = o.subtotaal_cent ? itemsEx / o.subtotaal_cent : 0;
  let ex = itemsEx - (o.puntenkorting_cent || 0) * aandeel;
  const totaalAantal = o.regels.reduce((a, r) => a + r.aantal, 0);
  const geretourneerd = alleRetouren.filter((r) => r.ref === o.ref && r.status !== "afgewezen").reduce((a, r) => a + r.items.reduce((b, i) => b + i.aantal, 0), 0);
  if (geretourneerd >= totaalAantal) ex += o.verzending_cent || 0;           // bij een volledige retour ook de standaardverzending terugbetalen
  const pct = o.btw && !o.btw.verlegd ? (o.btw.percent != null ? o.btw.percent : 21) : 0;
  return Math.min(o.totaal_cent, Math.round(ex * (1 + pct / 100)));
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
  if (q.actie === "verwijderen") { lijst.splice(i, 1); await bewaarRetouren(env, lijst); return { ok: true, retouren: lijst }; }
  if (q.actie === "afwijzen" && r.status === "aangevraagd" || q.actie === "afwijzen" && r.status === "goedgekeurd") {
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
  } else if (q.actie === "afhandelen" && (r.status === "goedgekeurd" || r.status === "aangevraagd")) {
    let bedrag = Math.round(Number(q.bedrag_cent));
    if (!(bedrag > 0)) bedrag = voorstelBedrag(o, r, lijst);
    const reedsTerug = lijst.filter((x) => x.ref === r.ref && x.id !== r.id && ["terugbetaald", "tegoed"].includes(x.status)).reduce((a, x) => a + (x.bedrag_cent || 0), 0);
    if (bedrag + reedsTerug > o.totaal_cent) return { fout: "Het bedrag is hoger dan wat nog terugbetaald kan worden (" + euroTekst(o.totaal_cent - reedsTerug) + ")." };
    if (r.afhandeling === "terugbetaling") {
      if (!o.mollie_id || !env.MOLLIE_API_KEY) return { fout: "Terugbetalen via Mollie is niet mogelijk voor deze bestelling." };
      const res = await fetch("https://api.mollie.com/v2/payments/" + o.mollie_id + "/refunds", { method: "POST", headers: { Authorization: "Bearer " + env.MOLLIE_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: { currency: "EUR", value: (bedrag / 100).toFixed(2) }, description: "Retour " + r.id + " bestelling " + r.ref, metadata: { retour: r.id } }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return { fout: "Mollie kon niet terugbetalen: " + (j.detail || j.title || res.status) };
      r.mollie_refund = j.id; r.status = "terugbetaald";
    } else {
      const t = await laadTegoed(env, r.email);
      t.entries.push({ type: "tegoed", cent: bedrag, ref: r.ref, retour: r.id, t: Date.now() });
      await bewaarTegoed(env, r.email, t); r.status = "tegoed";
    }
    r.bedrag_cent = bedrag; r.afgehandeld = Date.now();
    // spaarpunten van de geretourneerde artikelen intrekken en ingewisselde punten teruggeven
    try {
      const itemsEx = r.items.reduce((a, x) => a + x.stuk_cent * x.aantal, 0), aandeel = o.subtotaal_cent ? itemsEx / o.subtotaal_cent : 0, nu = Date.now();
      const intrekken = Math.round((o.spaar_punten || 0) * aandeel), terug = Math.round((o.punten_gebruikt || 0) * aandeel);
      if (intrekken || terug) {
        const gb = await laadGrootboek(env, r.email);
        if (intrekken) gb.entries.push({ id: r.id + "-x", type: "correctie", punten: -intrekken, t: nu, beschikbaar: nu, reden: "retour " + r.id });
        if (terug) gb.entries.push({ id: r.id + "-t", type: "correctie", punten: terug, t: nu, beschikbaar: nu, vervalt: 0, reden: "retour " + r.id });
        await bewaarGrootboek(env, r.email, gb);
      }
    } catch (e) {}
    await mailKlant(env, origin, r, "Je retour " + r.id + " is afgehandeld", r.status === "tegoed" ? "Je tegoed staat klaar" : "Je terugbetaling is gestart",
      para("Beste " + r.naam + ",") + (r.status === "tegoed"
        ? para("We hebben je retour " + r.id + " ontvangen. Een tegoed van " + euroTekst(bedrag) + " (incl. BTW) staat in je account en wordt bij je volgende bestelling automatisch afgetrokken.") + knop("Naar de webshop", origin)
        : para("We hebben je retour " + r.id + " ontvangen. We betalen " + euroTekst(bedrag) + " terug op de betaalmethode van je bestelling. Dat duurt meestal enkele werkdagen.")) + (nota ? para(nota) : ""));
    // herinnering aan jou voor de boekhouding
    await stuurMail(env, env.MAIL_NAAR || d.email, "Retour " + r.id + " afgehandeld: maak een creditnota in ISCA",
      "Retour " + r.id + " (bestelling " + r.ref + ") is afgehandeld als " + r.status + " voor " + euroTekst(bedrag) + ". Maak een creditnota in ISCA.", null);
  } else return { fout: "Deze actie kan nu niet." };
  await bewaarRetouren(env, lijst);
  return { ok: true, retouren: lijst };
}

// lijst voor het beheer, met voorgesteld bedrag
export async function retourenVoorBeheer(env) {
  const lijst = await laadRetouren(env), uit = [];
  for (const r of lijst) {
    let o = null; try { o = JSON.parse((await env.ORDERS.get(r.ref)) || "null"); } catch (e) {}
    uit.push({ ...r, voorstel_cent: o ? voorstelBedrag(o, r, lijst) : 0, besteldatum: o ? o.aangemaakt : "" });
  }
  return uit;
}
