import { json } from "../_helpers.js";

export async function onRequestGet({ request, env }) {
  const ref = new URL(request.url).searchParams.get("ref") || "";
  if (!/^TS-\d{8}-[A-Z0-9]{5}$/.test(ref)) return json({ status: "onbekend" });
  const s = await env.ORDERS.get(ref);
  if (!s) return json({ status: "onbekend" });
  const o = JSON.parse(s);
  return json({ status: o.betaald ? "betaald" : (o.status || "open"), afhalen: !!o.afhalen });
}
