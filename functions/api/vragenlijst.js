import { json, stuurMail } from "../_helpers.js";
import { mailHtml, para, knop, blok, esc } from "../_mail.js";
import { TYPES, VRAGEN, laadAanvragen, bewaarAanvragen, beoordeel, laadPartnerInst, keurGoed } from "../_partner.js";

const knip = (t, n) => String(t == null ? "" : t).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
const geldig = (t) => /^[a-f0-9]{32}$/.test(t || "");

// De aanvrager ziet enkel de vragen en zijn voornaam, nooit het voorstel of de beoordeling.
export async function onRequestGet({ request, env }) {
  const t = new URL(request.url).searchParams.get("t");
  if (!geldig(t)) return json({ fout: "Deze link is niet geldig." }, 404);
  const a = (await laadAanvragen(env)).find((x) => x.vl === t);
  if (!a) return json({ fout: "Deze link is niet geldig." }, 404);
  return json({ naam: a.naam, bedrijf: a.bedrijf, type: a.type, typeNaam: TYPES[a.type], vragen: VRAGEN[a.type], beantwoord: !!a.antwoorden });
}

export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    if (!geldig(b.t)) return json({ fout: "Deze link is niet geldig." }, 404);
    const lijst = await laadAanvragen(env);
    const a = lijst.find((x) => x.vl === b.t);
    if (!a) return json({ fout: "Deze link is niet geldig." }, 404);
    if (a.antwoorden) return json({ fout: "Deze vragenlijst werd al ingevuld. Bedankt!" }, 400);
    const ant = {};
    for (const q of VRAGEN[a.type]) {
      let v = knip(b.antwoorden && b.antwoorden[q.id], 200);
      if (q.soort === "keuze" && !q.opties.includes(v)) v = "";
      ant[q.id] = v;
    }
    if (VRAGEN[a.type].filter((q) => q.id !== "btw" && !ant[q.id]).length) return json({ fout: "Beantwoord alle vragen (enkel het BTW-nummer mag leeg blijven bij trainers)." }, 400);
    a.antwoorden = ant; a.beantwoord = new Date().toISOString(); a.status = "beantwoord";
    const v = beoordeel(a); a.voorstel = v;
    const origin = new URL(request.url).origin;
    let auto = false;
    const inst = await laadPartnerInst(env);
    if (inst.automatisch && v && v.oordeel === "goedkeuren") { await keurGoed(env, origin, a, null, true); a.automatisch = true; auto = true; }
    await bewaarAanvragen(env, lijst);
    if (env.MAIL_NAAR) {
      const rij = (k, x) => `<tr><td style="padding:4px 12px 4px 0;color:#5b6660;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(x || "-")}</td></tr>`;
      const tabel = `<table role="presentation" cellpadding="0" cellspacing="0">` + VRAGEN[a.type].map((q) => rij(q.vraag, ant[q.id])).join("") + `</table>`;
      const vtxt = v ? "Voorstel: " + v.oordeel + " (score " + v.score + ")" : "";
      await stuurMail(env, env.MAIL_NAAR, "Vragenlijst ingevuld: " + a.bedrijf + (v ? " (" + v.oordeel + ")" : ""),
        a.bedrijf + " heeft de vragenlijst ingevuld.\n" + vtxt + (auto ? "\nAutomatisch goedgekeurd." : "") + "\n\n" + VRAGEN[a.type].map((q) => q.vraag + " " + ant[q.id]).join("\n") + "\n\nBeheer: " + origin + "/beheer.html#aanvragen",
        mailHtml(origin, { voorbeeld: vtxt, titel: "Vragenlijst ingevuld", inhoud: para(a.bedrijf + " (" + TYPES[a.type] + ")") + para(vtxt + (auto ? ". Automatisch goedgekeurd." : "")) + blok("Antwoorden", tabel) + knop("Naar het beheer", origin + "/beheer.html#aanvragen") }));
    }
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Verzenden is niet gelukt. Probeer opnieuw." }, 400);
  }
}
