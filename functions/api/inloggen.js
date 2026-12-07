import { hex, klantOphalen, klantBewaren } from "../_auth.js";
import { senderAbonnee } from "../_helpers.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), t = url.searchParams.get("t") || "";
  const terug = (q) => new Response(null, { status: 302, headers: { Location: "/?" + q } });
  if (!/^[a-f0-9]{64}$/.test(t)) return terug("aanmelden=ongeldig");
  const s = await env.ORDERS.get("login:" + t);
  if (!s) return terug("aanmelden=verlopen");
  await env.ORDERS.delete("login:" + t);             // één keer bruikbaar
  const { email, nieuwsbrief, terug: naar } = JSON.parse(s);
  let klant = await klantOphalen(env, email);
  const nieuw = !klant;
  if (nieuw) klant = { email, aangemaakt: new Date().toISOString(), bestellingen: [] };
  if (nieuwsbrief) klant.nieuwsbrief = true;
  await klantBewaren(env, klant);
  if ((nieuw || nieuwsbrief) && !naar) {
    await senderAbonnee(env, email, klant.naam || "", [env.SENDER_GROEP_KLANTEN, nieuwsbrief ? env.SENDER_GROEP_NIEUWSBRIEF : ""]);
  }
  const sess = hex(32);
  await env.ORDERS.put("sess:" + sess, JSON.stringify({ email }), { expirationTtl: 60 * 60 * 24 * 30 });
  return new Response(null, { status: 302, headers: {
    Location: naar || "/?aangemeld=1",
    "Set-Cookie": `ts_sessie=${sess}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  } });
}
