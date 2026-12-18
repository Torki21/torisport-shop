import { meldAan } from "../_auth.js";
import { senderAbonnee } from "../_helpers.js";
import { senderSyncKlant } from "../_sendergroepen.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), t = url.searchParams.get("t") || "";
  const terug = (q) => new Response(null, { status: 302, headers: { Location: "/?" + q } });
  if (!/^[a-f0-9]{64}$/.test(t)) return terug("aanmelden=ongeldig");
  const s = await env.ORDERS.get("login:" + t);
  if (!s) return terug("aanmelden=verlopen");
  await env.ORDERS.delete("login:" + t);             // één keer bruikbaar
  const gegevens = JSON.parse(s);
  await env.ORDERS.delete("code:" + gegevens.email);  // de bijhorende code vervalt ook
  const { naar, cookie } = await meldAan(env, gegevens, senderAbonnee);
  await senderSyncKlant(env, gegevens.email);
  return new Response(null, { status: 302, headers: { Location: naar || "/?aangemeld=1", "Set-Cookie": cookie } });
}
