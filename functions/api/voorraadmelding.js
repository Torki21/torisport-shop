import { json } from "../_helpers.js";

const knip = (t, n) => String(t == null ? "" : t).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);

// Een bezoeker laat zijn e-mailadres achter voor één variant die niet op voorraad is.
export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    const email = knip(b.email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ fout: "Controleer je e-mailadres." }, 400);
    const m = /\/products\/([^/?#]+)/.exec(String(b.url || ""));
    const vid = String(b.variantId || "").replace(/\D/g, "").slice(0, 20);
    if (!m || !vid) return json({ fout: "Dit artikel kan niet gevolgd worden." }, 400);

    const ip = request.headers.get("CF-Connecting-IP") || "onbekend";
    const rl = "vm:rl:" + ip;
    const n = parseInt((await env.ORDERS.get(rl)) || "0", 10);
    if (n >= 15) return json({ fout: "Te veel meldingen na elkaar. Probeer later opnieuw." }, 429);
    await env.ORDERS.put(rl, String(n + 1), { expirationTtl: 3600 });

    const sleutel = "vm:" + vid;
    let d = null; try { d = JSON.parse((await env.ORDERS.get(sleutel)) || "null"); } catch (e) {}
    if (!d) d = { handle: decodeURIComponent(m[1]), variantId: Number(vid), titel: knip(b.titel, 160), variant: knip(b.variant, 80), sku: knip(b.sku, 40), emails: [] };
    if (!d.emails.some((x) => x.e === email) && d.emails.length < 200) d.emails.push({ e: email, t: Date.now() });
    await env.ORDERS.put(sleutel, JSON.stringify(d));
    return json({ ok: true });
  } catch (e) {
    return json({ fout: "Opslaan is niet gelukt. Probeer opnieuw." }, 400);
  }
}
