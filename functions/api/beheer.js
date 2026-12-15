import { json } from "../_helpers.js";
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

export async function onRequestGet({ request, env }) {
  const b = await beheerderSessie(env, request);
  if (!b.ingelogd) return json({ fout: "Meld je aan.", aanmelden: true }, 401);
  if (!b.mag) return json({ fout: "Dit e-mailadres heeft geen toegang tot het beheer.", email: b.email }, 403);
  const origin = new URL(request.url).origin;
  return json({ email: b.email, prijsregels: await laadPrijsregels(env, origin), artikelen: await laadArtikelAanpassingen(env), groepen: await laadGroepen(env), aanvragen: (await laadAanvragen(env)).map(metVoorstel), partnerinst: await laadPartnerInst(env), punten: await laadPuntenInst(env), retouren: await retourenVoorBeheer(env) });
}

export async function onRequestPost({ request, env }) {
  try {
    const b = await beheerderSessie(env, request);
    if (!b.mag) return json({ fout: "Geen toegang." }, 403);
    const body = await request.json();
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
