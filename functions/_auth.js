// Aanmelden zonder wachtwoord: de klant krijgt een link per mail (15 minuten geldig, één keer bruikbaar).
export const hex = (n = 32) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((b) => b.toString(16).padStart(2, "0")).join("");
export const schoonEmail = (e) => String(e || "").trim().toLowerCase().slice(0, 120);
export const geldigEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function cookieWaarde(request, naam) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + naam + "=([^;]+)"));
  return m ? m[1] : "";
}
export async function sessie(env, request) {
  const t = cookieWaarde(request, "ts_sessie");
  if (!/^[a-f0-9]{64}$/.test(t)) return null;
  const s = await env.ORDERS.get("sess:" + t);
  return s ? JSON.parse(s) : null;
}
export async function klantOphalen(env, email) {
  const s = await env.ORDERS.get("klant:" + email);
  return s ? JSON.parse(s) : null;
}
export const klantBewaren = (env, k) => env.ORDERS.put("klant:" + k.email, JSON.stringify(k));
