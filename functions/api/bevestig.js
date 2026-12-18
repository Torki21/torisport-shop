import { laadWinkel } from "../_winkel.js";
import { json, euroTekst, stuurMail, bestelTekst } from "../_helpers.js";
import { juridischBlok, juridischTekst, mailHtml, para, blok, knop, bestelTabel, adresHtml, afhaalHtml, afhaalTekst, esc } from "../_mail.js";

function gelijk(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let v = 0;
  for (let i = 0; i < a.length; i++) v |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return v === 0;
}
async function laad(env, ref, t) {
  if (!/^TS-\d{8}-[A-Z0-9]{5}$/.test(String(ref || ""))) return null;
  const s = await env.ORDERS.get(ref);
  if (!s) return null;
  const o = JSON.parse(s);
  if (!o.bevestig_token || !gelijk(o.bevestig_token, t || "")) return null;
  return o;
}

// Mail "je bestelling ligt klaar om af te halen" (gebruikt door de bevestigingspagina en door het beheer).
export async function stuurKlaarMail(env, origin, o, notaRuw) {
  if (!o.afhalen) return { fout: "Dit is geen afhaalbestelling.", status: 400 };
  if (o.klaar_verstuurd_op) return { fout: "De melding 'klaar voor afhaling' is al verstuurd op " + o.klaar_verstuurd_op.slice(0, 10) + ".", status: 409 };
  const nota = String(notaRuw || "").trim().slice(0, 800), k = o.klant, afh = (await laadWinkel(env)).afhalen;
  const html = mailHtml(origin, {
    voorbeeld: `Je bestelling ${o.ref} ligt klaar om af te halen.`,
    titel: "Je bestelling ligt klaar",
    inhoud: para("Goed nieuws: je bestelling ligt klaar in onze winkel. Je kan ze afhalen.") +
      `<p style="margin:0 0 14px;font:15px/1.55 Arial,Helvetica,sans-serif;color:#17201D">Bestelnummer: <strong style="white-space:nowrap">${esc(o.ref)}</strong></p>` +
      (nota ? blok("Bericht van Torisport", esc(nota).replace(/\n/g, "<br>")) : "") +
      blok("Waar en wanneer", afhaalHtml(afh)) +
      blok("Je bestelling", bestelTabel(o, euroTekst, false)) + juridischBlok(origin, o)
  });
  const tekst = `Je bestelling ${o.ref} ligt klaar om af te halen.\n\n` + (nota ? nota + "\n\n" : "") + afhaalTekst(afh) + "\n" + bestelTekst(o, false) + juridischTekst(origin, o);
  const ok = await stuurMail(env, k.email, `Je bestelling ${o.ref} ligt klaar om af te halen`, tekst, html);
  if (!ok) return { fout: "De mail kon niet verstuurd worden. Probeer later opnieuw.", status: 502 };
  o.klaar_verstuurd_op = new Date().toISOString();
  return { ok: true };
}

// Overzicht van de bestelling voor de bevestigingspagina (enkel met de geheime code uit de mail)
export async function onRequestGet({ request, env }) {
  const u = new URL(request.url);
  const o = await laad(env, u.searchParams.get("ref"), u.searchParams.get("t"));
  if (!o) return json({ fout: "Deze link is niet geldig." }, 404);
  return json({
    ref: o.ref, betaald: !!o.betaald, klant: { naam: o.klant.naam, bedrijf: o.klant.bedrijf, email: o.klant.email },
    regels: o.regels.map((r) => ({ aantal: r.aantal, titel: r.titel, variant: r.variant, sku: r.sku })), totaal_cent: o.totaal_cent,
    verwerkt_op: o.verwerkt_op || null, bevestiging_verstuurd_op: o.bevestiging_verstuurd_op || null,
    afhalen: !!o.afhalen, klaar_verstuurd_op: o.klaar_verstuurd_op || null, afgehaald_op: o.afgehaald_op || null
  });
}

// Markeert de bestelling als verwerkt in ISCA en stuurt (als jij dat aanvinkt) de bevestiging naar de klant
export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    const o = await laad(env, b.ref, b.t);
    if (!o) return json({ fout: "Deze link is niet geldig." }, 404);
    if (!o.betaald) return json({ fout: "Deze bestelling is nog niet betaald." }, 400);
    if (b.actie === "klaar") {           // bestelling ligt klaar in de winkel: klant mailen
      const r = await stuurKlaarMail(env, new URL(request.url).origin, o, b.nota);
      if (r.fout) return json({ fout: r.fout }, r.status || 400);
      await env.ORDERS.put(o.ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 365 });
      return json({ ok: true, klaar: true });
    }
    if (b.actie === "afgehaald") {       // enkel noteren dat de klant ze heeft opgehaald
      if (!o.afhalen) return json({ fout: "Dit is geen afhaalbestelling." }, 400);
      o.afgehaald_op = o.afgehaald_op || new Date().toISOString();
      await env.ORDERS.put(o.ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 365 });
      return json({ ok: true, afgehaald: true });
    }
    const stuur = !!b.stuur;
    if (stuur && o.bevestiging_verstuurd_op) return json({ fout: "De bevestiging is al verstuurd op " + o.bevestiging_verstuurd_op.slice(0, 10) + "." }, 409);
    const nota = String(b.nota || "").trim().slice(0, 800);
    o.verwerkt_op = o.verwerkt_op || new Date().toISOString();
    if (stuur) {
      const origin = new URL(request.url).origin, k = o.klant, afh = (await laadWinkel(env)).afhalen;
      const html = mailHtml(origin, {
        voorbeeld: `Je bestelling ${o.ref} is bevestigd.`,
        titel: "Je bestelling is bevestigd",
        inhoud: para(o.afhalen ? "We hebben je bestelling verwerkt en maken ze klaar om af te halen. We mailen je zodra ze klaarligt." : "We hebben je bestelling verwerkt en bereiden de levering voor.") +
          `<p style="margin:0 0 14px;font:15px/1.55 Arial,Helvetica,sans-serif;color:#17201D">Referentie: <strong style="white-space:nowrap">${esc(o.ref)}</strong></p>` +
          (nota ? blok("Bericht van Torisport", esc(nota).replace(/\n/g, "<br>")) : "") +
          blok("Je bestelling", bestelTabel(o, euroTekst, false)) +
          blok(o.afhalen ? "Afhalen in de winkel" : "Leveradres", o.afhalen ? afhaalHtml(afh) : adresHtml(k)) + juridischBlok(origin, o)
      });
      const tekst = `Je bestelling ${o.ref} is bevestigd.\n\n` + (nota ? nota + "\n\n" : "") + bestelTekst(o, false) + juridischTekst(origin, o);
      const ok = await stuurMail(env, k.email, `Je bestelling ${o.ref} is bevestigd`, tekst, html);
      if (!ok) return json({ fout: "De mail kon niet verstuurd worden. Probeer later opnieuw." }, 502);
      o.bevestiging_verstuurd_op = new Date().toISOString();
    }
    await env.ORDERS.put(o.ref, JSON.stringify(o), { expirationTtl: 60 * 60 * 24 * 365 });
    return json({ ok: true, verstuurd: stuur });
  } catch (e) {
    return json({ fout: "Er ging iets mis." }, 400);
  }
}
