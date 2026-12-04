import { json } from "../_helpers.js";
import { cookieWaarde } from "../_auth.js";

export async function onRequestPost({ request, env }) {
  const t = cookieWaarde(request, "ts_sessie");
  if (/^[a-f0-9]{64}$/.test(t)) await env.ORDERS.delete("sess:" + t);
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json",
    "Set-Cookie": "ts_sessie=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" } });
}
