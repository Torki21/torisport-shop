import { json, senderAbonnee } from "../_helpers.js";
import { schoonEmail, meldAan } from "../_auth.js";
import { senderSyncKlant } from "../_sendergroepen.js";

// Aanmelden met de code van 6 cijfers uit de mail (alternatief voor de link).
export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    const email = schoonEmail(b.email), code = String(b.code || "").replace(/\D/g, "");
    if (!email || code.length !== 6) return json({ fout: "Typ de code van 6 cijfers uit de mail." }, 400);
    const s = await env.ORDERS.get("code:" + email);
    if (!s) return json({ fout: "Deze code is verlopen. Vraag een nieuwe aan." }, 400);
    const c = JSON.parse(s);
    if (c.pogingen >= 5) { await env.ORDERS.delete("code:" + email); return json({ fout: "Te veel pogingen. Vraag een nieuwe code aan." }, 429); }
    if (c.code !== code) {
      c.pogingen = (c.pogingen || 0) + 1;
      await env.ORDERS.put("code:" + email, JSON.stringify(c), { expirationTtl: 900 });
      return json({ fout: "Die code klopt niet." }, 400);
    }
    const l = await env.ORDERS.get("login:" + c.token);
    await env.ORDERS.delete("code:" + email);
    if (!l) return json({ fout: "Deze code is verlopen. Vraag een nieuwe aan." }, 400);
    await env.ORDERS.delete("login:" + c.token);
    const { naar, cookie } = await meldAan(env, JSON.parse(l), senderAbonnee);
    await senderSyncKlant(env, email);
    return new Response(JSON.stringify({ ok: true, naar: naar || "/?aangemeld=1" }), { headers: { "Content-Type": "application/json", "Set-Cookie": cookie } });
  } catch (e) {
    return json({ fout: "Er ging iets mis." }, 400);
  }
}
