import { bestellingenBeheer, klantenBeheer, mailBeheer } from "../_bestellingen.js";
import { json, stuurMailDetail } from "../_helpers.js";
import { SLEUTEL_CODES, laadCodes, schoonCodes, laadGebruik } from "../_codes.js";
import { tegoedOverzicht } from "../_tegoed.js";
import { statistiekData, herbouwStap } from "../_statistiek.js";
import { laadBon, bewaarBon, maakBon, bonSaldo, bonGeldig, toonCode, normCode } from "../_bonnen.js";
import { SLEUTEL_WINKEL, laadWinkel, schoonWinkel } from "../_winkel.js";
import { laadPrijsregels } from "../_prijs.js";
import { behandelRetour, retourenVoorBeheer } from "../_retour.js";
import { SLEUTEL_PUNTEN, laadPuntenInst, schoonPuntenInst, laadGrootboek, bewaarGrootboek, saldo, historiek } from "../_punten.js";
import { SLEUTEL_PARTNERINST, laadAanvragen, bewaarAanvragen, beoordeel, laadPartnerInst, keurGoed } from "../_partner.js";
import { beheerderSessie, laadArtikelAanpassingen, laadGroepen, schoonPrijsregels, schoonArtikelen, schoonGroepen, SLEUTEL_PRIJS, SLEUTEL_ARTIKELEN, SLEUTEL_GROEPEN } from "../_beheer.js";

// Behandelt één partneraanvraag: goedkeuren (e-mail in groep zetten + mail), afwijzen of verwijderen.
async function behandelAanvraag(env, request, q) {
  const lijst = await laadAanvragen(env);
  const i = lijst.findIndex((x) => x.id === q.id);
  if (i < 0) return { fout: "Aanvraag niet gevonden." };
  const a = lijst[i];
  let groepen = await laadGroepen(env);
  if (q.actie === "verwijderen") lijst.splice(i, 1);
  else if (q.actie === "afwijzen") a.status = "afgewezen";
  else if (q.actie === "goedkeuren") groepen = await keurGoed(env, new URL(request.url).origin, a, q.groep, q.mail !== false);
  else return { fout: "Onbekende actie." };
  await bewaarAanvragen(env, lijst);
  return { ok: true, aanvragen: lijst.map(metVoorstel), groepen };
}
const metVoorstel = (a) => Object.assign({}, a, { voorstel: a.antwoorden ? beoordeel(a) : null, vl: undefined });

async function codesMetGebruik(env) {
  const lijst = await laadCodes(env);
  for (const c of lijst) { const g = await laadGebruik(env, c.code); c.gebruikt = g.totaal; }
  return lijst;
}
const bonUit = (b) => ({ code: toonCode(b.code), codeRuw: b.code, bedrag_cent: b.bedrag_cent, saldo_cent: bonSaldo(b), vervalt: b.vervalt, geldig: bonGeldig(b), bron: b.bron, ref: b.ref, koper_email: b.koper_email, naam: b.naam, van: b.van, email: b.email, notitie: b.notitie, aangemaakt: b.aangemaakt,
  historiek: b.historiek.slice().sort((x, y) => y.t - x.t).map((h) => ({ type: h.type, cent: h.cent, ref: h.ref || "", t: h.t, status: h.status || "", reden: h.reden || "" })) });

async function behandelBon(env, w, q) {
  if (q.actie === "lijst") {
    const uit = []; let cursor;
    for (let i = 0; i < 10; i++) {
      const r = await env.ORDERS.list({ prefix: "bon:", cursor });
      for (const k of r.keys) { const b = await laadBon(env, k.name.slice(4)); if (b) uit.push(b); }
      if (r.list_complete || !r.cursor) break; cursor = r.cursor;
    }
    uit.sort((a, b) => Date.parse(b.aangemaakt) - Date.parse(a.aangemaakt));
    return { ok: true, bonnen: uit.slice(0, 300).map(bonUit) };
  }
  if (q.actie === "aanmaken") {
    const cent = Math.round(Number(q.cent));
    if (!(cent >= 100 && cent <= 100000)) return { fout: "Geef een bedrag tussen 1 en 1000 euro." };
    const b = await maakBon(env, w, { cent, bron: "winkel", naam: q.naam, van: q.van, boodschap: q.boodschap, notitie: q.notitie });
    return { ok: true, bon: bonUit(b) };
  }
  const b = await laadBon(env, normCode(q.code));
  if (!b) return { fout: "Deze code kennen we niet." };
  if (q.actie === "zoek") return { ok: true, bon: bonUit(b) };
  const cent = Math.round(Number(q.cent));
  if (!(cent > 0 && cent <= 100000)) return { fout: "Geef een bedrag." };
  if (q.actie === "winkel") {            // klant betaalt (een deel) in de winkel met de bon
    if (!bonGeldig(b)) return { fout: "Deze bon is verlopen." };
    if (cent > bonSaldo(b)) return { fout: "Het saldo is maar " + (bonSaldo(b) / 100).toFixed(2).replace(".", ",") + " euro." };
    b.historiek.push({ type: "winkel", cent: -cent, t: Date.now(), reden: String(q.reden || "Gebruikt in de winkel").slice(0, 120) });
  } else if (q.actie === "correctie") {   // saldo verhogen (bv. fout hersteld)
    b.historiek.push({ type: "correctie", cent, t: Date.now(), reden: String(q.reden || "Correctie").slice(0, 120) });
  } else return { fout: "Onbekende actie." };
  await bewaarBon(env, b);
  return { ok: true, bon: bonUit(b) };
}

export async function onRequestGet({ request, env }) {
  const b = await beheerderSessie(env, request);
  if (!b.ingelogd) return json({ fout: "Meld je aan.", aanmelden: true }, 401);
  if (!b.mag) return json({ fout: "Dit e-mailadres heeft geen toegang tot het beheer.", email: b.email }, 403);
  const origin = new URL(request.url).origin;
  return json({ email: b.email, prijsregels: await laadPrijsregels(env, origin), artikelen: await laadArtikelAanpassingen(env), groepen: await laadGroepen(env), aanvragen: (await laadAanvragen(env)).map(metVoorstel), partnerinst: await laadPartnerInst(env), punten: await laadPuntenInst(env), retouren: await retourenVoorBeheer(env), winkel: await laadWinkel(env), codes: await codesMetGebruik(env) });
}

export async function onRequestPost({ request, env }) {
  try {
    const b = await beheerderSessie(env, request);
    if (!b.mag) return json({ fout: "Geen toegang." }, 403);
    const body = await request.json();
    if (body.mailtest) {
      const naar = String(body.mailtest.naar || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(naar)) return json({ fout: "Geef een geldig e-mailadres." }, 400);
      const r = await stuurMailDetail(env, naar, "Testmail van de Torisport-webshop", "Dit is een testmail. Als je dit leest, werkt het versturen van mails.", null);
      return json({ ok: r.ok, status: r.status || 0, fout: r.fout || "", van: env.SENDER_VAN || "" });
    }
    if (body.bestellingen) { const r = await bestellingenBeheer(env, request, body.bestellingen); return json(r, r.fout ? 400 : 200); }
    if (body.foto) {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/=]+)$/.exec(String(body.foto.data || ""));
      if (!m) return json({ fout: "Dit bestand is geen geldige afbeelding (jpg, png of webp)." }, 400);
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      if (bytes.length > 2_000_000) return json({ fout: "De afbeelding is te groot (max 2 MB na verkleinen)." }, 400);
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((x) => x.toString(16).padStart(2, "0")).join("");
      await env.ORDERS.put("foto:" + id, bytes, { metadata: { type: m[1] } });
      return json({ ok: true, url: "/api/foto/" + id });
    }
    if (body.mail) { const r = await mailBeheer(env, request, body.mail); return json(r, r.fout ? 400 : 200); }
    if (body.klanten) { const r = await klantenBeheer(env, body.klanten); return json(r, r.fout ? 400 : 200); }
    if (body.winkel) { const w = schoonWinkel(body.winkel); await env.ORDERS.put(SLEUTEL_WINKEL, JSON.stringify(w)); return json({ ok: true, winkel: w }); }
    if (body.codes) { const c = schoonCodes(body.codes); await env.ORDERS.put(SLEUTEL_CODES, JSON.stringify(c)); return json({ ok: true, codes: await codesMetGebruik(env) }); }
    if (body.statistiek) { const q = body.statistiek; return json(q.actie === "herbouw" ? await herbouwStap(env, q.cursor) : { ok: true, ...(await statistiekData(env)) }); }
    if (body.tegoeden) return json({ ok: true, ...(await tegoedOverzicht(env)) });
    if (body.bon) { const r = await behandelBon(env, await laadWinkel(env), body.bon); return json(r, r.fout ? 400 : 200); }
    if (body.partnerinst) await env.ORDERS.put(SLEUTEL_PARTNERINST, JSON.stringify({ automatisch: !!body.partnerinst.automatisch }));
    if (body.retour) { const r = await behandelRetour(env, request, body.retour); if (r.fout) return json(r, 400); return json({ ok: true, retouren: await retourenVoorBeheer(env) }); }
    if (body.punten) await env.ORDERS.put(SLEUTEL_PUNTEN, JSON.stringify(schoonPuntenInst(body.punten)));
    if (body.puntenklant) {          // saldo van één klant bekijken of aanpassen
      const q = body.puntenklant, email = String(q.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ fout: "Geef een geldig e-mailadres." }, 400);
      const gb = await laadGrootboek(env, email);
      if (q.actie === "aanpassen") {
        const n = Math.round(Number(q.punten));
        if (!n || Math.abs(n) > 100000) return json({ fout: "Geef een aantal punten (positief of negatief)." }, 400);
        const inst = await laadPuntenInst(env), nu = Date.now();
        gb.entries.push({ id: "c" + nu, type: "correctie", punten: n, t: nu, beschikbaar: nu, vervalt: n > 0 && inst.geldigMaanden ? nu + inst.geldigMaanden * 30.44 * 864e5 : 0, reden: String(q.reden || "").slice(0, 120) });
        await bewaarGrootboek(env, email, gb);
      }
      return json({ ok: true, email, saldo: saldo(gb), historiek: historiek(gb, 30) });
    }
    if (body.aanvraag) { const r = await behandelAanvraag(env, request, body.aanvraag); return json(r, r.fout ? 400 : 200); }
    if (body.prijsregels) await env.ORDERS.put(SLEUTEL_PRIJS, JSON.stringify(schoonPrijsregels(body.prijsregels)));
    if (body.artikelen) await env.ORDERS.put(SLEUTEL_ARTIKELEN, JSON.stringify(schoonArtikelen(body.artikelen)));
    if (body.groepen) await env.ORDERS.put(SLEUTEL_GROEPEN, JSON.stringify(schoonGroepen(body.groepen)));
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Bewaren is niet gelukt." }, 400);
  }
}
