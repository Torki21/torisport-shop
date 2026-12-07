import { json, stuurMail } from "../_helpers.js";
import { mailHtml, para, knop, blok, esc } from "../_mail.js";
import { TYPES, VRAGEN, laadAanvragen, bewaarAanvragen } from "../_partner.js";

const knip = (t, n) => String(t == null ? "" : t).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    if (b.website) return json({ ok: true }); // honeypot: bots vullen dit in
    const a = { type: TYPES[b.type] ? b.type : "club", naam: knip(b.naam, 80), bedrijf: knip(b.bedrijf, 100), email: knip(b.email, 120).toLowerCase(), opmerking: knip(b.opmerking, 1000) };
    if (!a.naam || !a.bedrijf) return json({ fout: "Vul alle verplichte velden in." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)) return json({ fout: "Controleer je e-mailadres." }, 400);

    const ip = request.headers.get("CF-Connecting-IP") || "onbekend";
    const rl = "partner:rl:" + ip;
    const n = parseInt((await env.ORDERS.get(rl)) || "0", 10);
    if (n >= 5) return json({ fout: "Te veel aanvragen na elkaar. Probeer later opnieuw." }, 429);
    await env.ORDERS.put(rl, String(n + 1), { expirationTtl: 3600 });

    a.id = "P" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    a.vl = hex(16);                    // persoonlijke sleutel voor de vragenlijst
    a.datum = new Date().toISOString();
    a.status = "nieuw";
    const lijst = await laadAanvragen(env);
    lijst.unshift(a);
    await bewaarAanvragen(env, lijst.slice(0, 500));

    const origin = new URL(request.url).origin;
    const link = origin + "/vragenlijst.html?t=" + a.vl;
    const vragenHtml = `<ul style="margin:0 0 14px;padding-left:20px;font:15px/1.6 Arial,sans-serif;color:#17201D">` + VRAGEN[a.type].map((q) => `<li>${esc(q.vraag)}</li>`).join("") + `</ul>`;
    const vragenTekst = VRAGEN[a.type].map((q) => "- " + q.vraag).join("\n");
    await stuurMail(env, a.email, "Je partneraanvraag: nog enkele korte vragen",
      "Beste " + a.naam + ",\n\nBedankt voor je interesse. Om te bekijken welke voorwaarden het best passen, hebben we enkele korte vragen:\n" + vragenTekst + "\n\nBeantwoord ze online via " + link + " of antwoord gewoon op deze mail.",
      mailHtml(origin, { voorbeeld: "Nog enkele korte vragen", titel: "Bedankt voor je aanvraag",
        inhoud: para("Beste " + a.naam + ",") + para("Bedankt voor je interesse in een partnerschap met Torisport (" + TYPES[a.type].toLowerCase() + "). Om te bekijken welke voorwaarden het best bij " + a.bedrijf + " passen, hebben we enkele korte vragen:") + vragenHtml +
          para("Het duurt een minuut. Je kan ze online invullen, of gewoon antwoorden op deze mail.") + knop("Vragen beantwoorden", link) }));
    if (env.MAIL_NAAR) {
      const rijen = [["Type", TYPES[a.type]], ["Naam", a.naam], ["Club of bedrijf", a.bedrijf], ["E-mail", a.email], ["Opmerking", a.opmerking || "-"]];
      const tabel = `<table role="presentation" cellpadding="0" cellspacing="0" width="100%">` + rijen.map((r) => `<tr><td style="padding:5px 12px 5px 0;color:#5b6660;white-space:nowrap;vertical-align:top">${esc(r[0])}</td><td style="padding:5px 0">${esc(r[1])}</td></tr>`).join("") + `</table>`;
      await stuurMail(env, env.MAIL_NAAR, "Nieuwe partneraanvraag: " + a.bedrijf,
        "Nieuwe partneraanvraag\n\n" + rijen.map((r) => r[0] + ": " + r[1]).join("\n") + "\n\nDe aanvrager kreeg een vragenlijst. Je ziet het antwoord en een voorstel in het beheer: " + origin + "/beheer.html",
        mailHtml(origin, { voorbeeld: a.bedrijf + " wil partner worden", titel: "Nieuwe partneraanvraag", inhoud: blok(TYPES[a.type], tabel) + para("De aanvrager kreeg automatisch een vragenlijst. Zodra die ingevuld is, zie je een voorstel in het beheer.") + knop("Naar het beheer", origin + "/beheer.html#aanvragen") }));
    }
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Verzenden is niet gelukt. Probeer opnieuw." }, 400);
  }
}
