import { json, stuurMail } from "../_helpers.js";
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
    await env.ORDERS.put("login:" + token, JSON.stringify({ email, nieuwsbrief: !!body.nieuwsbrief }), { expirationTtl: 900 });
    const link = `${new URL(request.url).origin}/api/inloggen?t=${token}`;
    const ok = await stuurMail(env, email, "Aanmelden bij Torisport",
      `Klik op de link om je aan te melden bij Torisport:\n\n${link}\n\nDe link is 15 minuten geldig en werkt één keer.\nHeb je dit niet aangevraagd? Dan kan je deze mail negeren.`);
    if (!ok) return json({ fout: "De mail kon niet verstuurd worden. Probeer later opnieuw." }, 502);
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Er ging iets mis." }, 400);
  }
}
