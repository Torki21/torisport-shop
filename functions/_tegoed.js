// Tegoed in euro (cent) per klant, bv. na een retour. Wordt bij een volgende bestelling automatisch toegepast.
const DAG = 864e5;
const sleutel = (e) => "tegoed:" + String(e || "").trim().toLowerCase();
export async function laadTegoed(env, email) { try { const r = await env.ORDERS.get(sleutel(email)); if (r) return JSON.parse(r); } catch (e) {} return { entries: [] }; }
export const bewaarTegoed = (env, email, g) => env.ORDERS.put(sleutel(email), JSON.stringify(g));
// type: "tegoed" (+cent), "gebruik" (cent, status gereserveerd/definitief)
export function tegoedSaldo(g, now = Date.now()) {
  let s = 0;
  for (const x of (g && g.entries) || []) {
    if (x.type === "tegoed") s += x.cent;
    else if (x.type === "gebruik") { if (x.status === "gereserveerd" && now - x.t > 2 * DAG) continue; s -= x.cent; }
  }
  return Math.max(0, s);
}
