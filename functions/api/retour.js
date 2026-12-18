import { json, stuurMail, euroTekst } from "../_helpers.js";
import { sessie, klantOphalen } from "../_auth.js";
import { tegoedSaldo, laadTegoed } from "../_tegoed.js";
import { RETOUR, afgeleid } from "../../bedrijf.js";
import { mailHtml, para, knop, blok, esc } from "../_mail.js";

export const SLEUTEL_RETOUREN = "beheer:retouren";
export const REDENEN = ["Past niet of verkeerd gekozen", "Niet zoals verwacht", "Beschadigd of defect", "Verkeerd artikel ontvangen", "Andere reden"];
export async function laadRetouren(env) { try { return JSON.parse((await env.ORDERS.get(SLEUTEL_RETOUREN)) || "[]"); } catch (e) { return []; } }
export const bewaarRetouren = (env, l) => env.ORDERS.put(SLEUTEL_RETOUREN, JSON.stringify(l.slice(0, 500)));

// Hoeveel van elke orderregel is al in een (niet afgewezen) retour opgenomen?
function reedsRetour(retouren, ref) {
  const m = {};
  for (const r of retouren) if (r.ref === ref && r.status !== "afgewezen") for (const i of r.items) m[i.idx] = (m[i.idx] || 0) + i.aantal;
  return m;
}

// Overzicht van de bestellingen van de aangemelde klant, met wat nog geretourneerd kan worden
export async function onRequestGet({ request, env }) {
  // Retourbon: werkt met de persoonlijke link uit de goedkeuringsmail (zonder aanmelden)
  const url = new URL(request.url);
  if (url.searchParams.get("bon")) {
    const r = (await laadRetouren(env)).find((x) => x.id === url.searchParams.get("bon"));
    const t = url.searchParams.get("t") || "";
    if (!r || !r.bon || t.length < 16 || t !== r.bon || !["goedgekeurd", "ontvangen", "terugbetaald", "tegoed", "omgeruild"].includes(r.status)) return json({ fout: "Retourbon niet gevonden." }, 404);
    const d = afgeleid();
    return json({ id: r.id, ref: r.ref, naam: r.naam, items: r.items.map((i) => ({ aantal: i.aantal, titel: i.titel, variant: i.variant, sku: i.sku })),
      adres: RETOUR.adres || d.volledigeNaam + ", " + d.adres, bedrijf: d.volledigeNaam, label: RETOUR.labelUrl || "", kosten: d.retourtekst,
      afhandeling: r.afhandeling, datum: r.t });
  }
  const s = await sessie(env, request);
  if (!s) return json({ aanmelden: true }, 401);
  const k = (await klantOphalen(env, s.email)) || {};
  const retouren = await laadRetouren(env);
  const bestellingen = [];
  for (const ref of (k.bestellingen || []).slice(0, 30)) {
    let o = null; try { o = JSON.parse((await env.ORDERS.get(ref)) || "null"); } catch (e) {}
    if (!o || !o.betaald) continue;
    const reeds = reedsRetour(retouren, ref);
    const dagen = Math.floor((Date.now() - Date.parse(o.aangemaakt)) / 864e5);
    const prof = o.klant && o.klant.klanttype === "professioneel";
    bestellingen.push({
      ref, datum: o.aangemaakt, totaal_cent: o.totaal_cent, klanttype: o.klant && o.klant.klanttype || "",
      mag: !prof && dagen <= RETOUR.dagen, reden_niet: prof ? "professioneel" : dagen > RETOUR.dagen ? "termijn" : "",
      regels: o.regels.map((r, idx) => ({ idx, titel: r.titel, variant: r.variant, sku: r.sku, aantal: r.aantal, stuk_cent: r.stuk_cent, over: Math.max(0, r.aantal - (reeds[idx] || 0)), bon: !!r.bon })).filter((r) => !r.bon),
      retouren: retouren.filter((r) => r.ref === ref).map((r) => ({ id: r.id, status: r.status, afhandeling: r.afhandeling, t: r.t, bedrag_cent: r.bedrag_cent || 0 }))
    });
  }
  return json({ bestellingen, tegoed_cent: tegoedSaldo(await laadTegoed(env, s.email)), redenen: REDENEN, label: RETOUR.labelUrl || "" });
}

export async function onRequestPost({ request, env }) {
  try {
    const s = await sessie(env, request);
    if (!s) return json({ fout: "Meld je aan.", aanmelden: true }, 401);
    const b = await request.json();
    const o = JSON.parse((await env.ORDERS.get(String(b.ref || ""))) || "null");
    const k = (await klantOphalen(env, s.email)) || {};
    if (!o || !o.betaald || !(k.bestellingen || []).includes(o.ref) || String(o.klant.email).toLowerCase() !== s.email.toLowerCase()) return json({ fout: "Bestelling niet gevonden." }, 404);
    if (o.klant.klanttype === "professioneel") return json({ fout: "Voor professionele aankopen geldt geen herroepingsrecht. Neem contact met ons op." }, 400);
    if (Date.now() - Date.parse(o.aangemaakt) > RETOUR.dagen * 864e5) return json({ fout: "De termijn voor een online retour is verstreken. Neem contact met ons op." }, 400);
    const lijst = await laadRetouren(env), reeds = reedsRetour(lijst, o.ref);
    const items = [];
    for (const it of Array.isArray(b.items) ? b.items : []) {
      const r = o.regels[it.idx]; if (!r || r.bon) continue;      // cadeaubonnen kunnen niet retour
      const n = Math.floor(Number(it.aantal)), over = r.aantal - (reeds[it.idx] || 0);
      if (!(n >= 1) || n > over) return json({ fout: "Ongeldig aantal voor " + r.titel + "." }, 400);
      items.push({ idx: it.idx, titel: r.titel, variant: r.variant, sku: r.sku, aantal: n, stuk_cent: r.stuk_cent });
    }
    if (!items.length) return json({ fout: "Kies minstens één artikel." }, 400);
    if (!["terugbetaling", "tegoed"].includes(b.afhandeling)) return json({ fout: "Kies terugbetaling of tegoed." }, 400);
    const retour = { id: "R" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5).toUpperCase(), ref: o.ref, email: s.email, naam: o.klant.naam, items,
      reden: REDENEN.includes(b.reden) ? b.reden : REDENEN[4], opmerking: String(b.opmerking || "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 500),
      afhandeling: b.afhandeling, status: "aangevraagd", t: Date.now(), bon: crypto.randomUUID().replace(/-/g, "") };
    lijst.unshift(retour); await bewaarRetouren(env, lijst);

    const origin = new URL(request.url).origin, d = afgeleid();
    const tabel = `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">` + items.map((i) => `<tr><td style="padding:4px 10px 4px 0;white-space:nowrap">${i.aantal}×</td><td style="padding:4px 0">${esc(i.titel)}${i.variant ? " (" + esc(i.variant) + ")" : ""}<br><span style="color:#5b6660;font-size:12px">Ref ${esc(i.sku || "-")}</span></td></tr>`).join("") + `</table>`;
    const keuze = retour.afhandeling === "tegoed" ? "Tegoed voor een volgende bestelling" : "Terugbetaling op de oorspronkelijke betaalmethode";
    await stuurMail(env, env.MAIL_NAAR || d.email, "Nieuwe retouraanvraag " + retour.id + " (bestelling " + o.ref + ")",
      "Retouraanvraag " + retour.id + " voor bestelling " + o.ref + " van " + o.klant.naam + "\n" + items.map((i) => i.aantal + "x " + i.titel).join("\n") + "\nReden: " + retour.reden + "\nKeuze: " + keuze + "\n\nBeheer: " + origin + "/beheer.html#retouren",
      mailHtml(origin, { voorbeeld: "Retour voor " + o.ref, titel: "Nieuwe retouraanvraag", inhoud: para("Bestelling " + o.ref + " van " + o.klant.naam + " (" + s.email + ")") + blok("Artikelen", tabel) + blok("Details", esc("Reden: " + retour.reden + "\nKeuze: " + keuze + (retour.opmerking ? "\nOpmerking: " + retour.opmerking : "")).replace(/\n/g, "<br>")) + knop("Retour behandelen", origin + "/beheer.html#retouren") }));
    await stuurMail(env, s.email, "We hebben je retouraanvraag ontvangen (" + retour.id + ")",
      "Beste " + o.klant.naam + ", we hebben je retouraanvraag " + retour.id + " ontvangen. Je krijgt snel bericht met de volgende stappen.",
      mailHtml(origin, { voorbeeld: "Retouraanvraag ontvangen", titel: "Retouraanvraag ontvangen",
        inhoud: para("Beste " + o.klant.naam + ",") + para("We hebben je retouraanvraag " + retour.id + " voor bestelling " + o.ref + " ontvangen. Je hoeft nog niets terug te sturen. We bekijken je aanvraag en mailen je de volgende stappen.") + blok("Je retour", tabel + `<p style="margin:10px 0 0">Gekozen afhandeling: ${esc(keuze)}</p>`) + para(d.retourtekst) }));
    return json({ ok: true, id: retour.id });
  } catch (e) {
    return json({ fout: "De aanvraag kon niet verstuurd worden. Probeer opnieuw." }, 400);
  }
}
