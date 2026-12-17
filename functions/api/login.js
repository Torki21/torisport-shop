import { json, stuurMail } from "../_helpers.js";
import { mailHtml, para, knop, esc } from "../_mail.js";
import { hex, schoonEmail, geldigEmail } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const email = schoonEmail(body.email);
    if (!geldigEmail(email)) return json({ fout: "Controleer je e-mailadres." }, 400);
    if (!env.ORDERS) return json({ fout: "De winkel is nog niet volledig ingesteld." }, 500);
    // maximaal 5 aanvragen per uur per adres
    const uur = new Date().toISOString().slice(0, 13), rl = "rl:" + email + ":" + uur;
    const n = parseInt((await env.ORDERS.get(rl)) || "0", 10);
    if (n >= 5) return json({ fout: "Te veel aanvragen. Probeer het over een uur opnieuw." }, 429);
    await env.ORDERS.put(rl, String(n + 1), { expirationTtl: 3700 });
    const token = hex(32);
    await env.ORDERS.put("login:" + token, JSON.stringify({ email, nieuwsbrief: !!body.nieuwsbrief, terug: body.terug === "/beheer.html" ? "/beheer.html" : "" }), { expirationTtl: 900 });
    const cijfers = Array.from(crypto.getRandomValues(new Uint8Array(6))).map((x) => x % 10).join("");
    await env.ORDERS.put("code:" + email, JSON.stringify({ code: cijfers, token, pogingen: 0 }), { expirationTtl: 900 });
    const link = `${new URL(request.url).origin}/api/inloggen?t=${token}`;
    const origin = new URL(request.url).origin;
    const html = mailHtml(origin, {
      voorbeeld: "Je aanmeldcode: " + cijfers + ". Of klik op de knop. 15 minuten geldig.",
      titel: "Aanmelden bij Torisport",
      inhoud: para("Klik op de knop om in te loggen bij Torisport. Heb je nog geen account, dan maken we er automatisch een voor je aan.") +
        knop("Aanmelden", link) +
        para("Liever een code? Typ deze in op de website:") +
        `<p style="margin:0 0 6px;font:bold 30px/1.2 Arial,Helvetica,sans-serif;letter-spacing:6px;color:#0C352A">${cijfers}</p>` +
        para("Link en code zijn 15 minuten geldig en werken één keer.") +
        `<p style="margin:18px 0 0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#5b6660">Werkt de knop niet? Kopieer dan dit adres in je browser:<br><span style="word-break:break-all">${esc(link)}</span></p>` +
        `<p style="margin:14px 0 0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#5b6660">Heb je dit niet aangevraagd? Dan kun je deze mail negeren.</p>`
    });
    const ok = await stuurMail(env, email, "Aanmelden bij Torisport",
      `Je aanmeldcode: ${cijfers}\n\nOf klik op de link om in te loggen bij Torisport:\n\n${link}\n\nLink en code zijn 15 minuten geldig en werken één keer.\nHeb je dit niet aangevraagd? Dan kan je deze mail negeren.`, html);
    if (!ok) return json({ fout: "De mail kon niet verstuurd worden. Probeer later opnieuw." }, 502);
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Er ging iets mis." }, 400);
  }
}
