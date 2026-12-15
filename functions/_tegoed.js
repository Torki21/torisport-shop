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

// Overzicht voor het beheer: per klant wat toegekend, opgenomen en nog openstaand is, plus totalen en cijfers per maand.
export async function tegoedOverzicht(env) {
  const nu = Date.now(), klanten = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await env.ORDERS.list({ prefix: "tegoed:", cursor });
    for (const k of r.keys) {
      let g = null; try { g = JSON.parse((await env.ORDERS.get(k.name)) || "null"); } catch (e) {}
      if (!g || !Array.isArray(g.entries) || !g.entries.length) continue;
      let toegekend = 0, opgenomen = 0, gereserveerd = 0;
      const regels = g.entries.map((x) => {
        const verlopen = x.type === "gebruik" && x.status === "gereserveerd" && nu - x.t > 2 * DAG;
        if (x.type === "tegoed") toegekend += x.cent;
        else if (x.type === "gebruik") { if (x.status === "definitief") opgenomen += x.cent; else if (!verlopen) gereserveerd += x.cent; }
        return { type: x.type, cent: x.cent, ref: x.ref || "", retour: x.retour || "", t: x.t, status: x.type === "gebruik" ? (verlopen ? "vervallen" : x.status || "") : "" };
      }).sort((a, b) => b.t - a.t);
      klanten.push({ email: k.name.slice(7), toegekend_cent: toegekend, opgenomen_cent: opgenomen, gereserveerd_cent: gereserveerd, saldo_cent: tegoedSaldo(g, nu), laatste: regels[0].t, regels });
    }
    if (r.list_complete || !r.cursor) break; cursor = r.cursor;
  }
  klanten.sort((a, b) => b.saldo_cent - a.saldo_cent || b.laatste - a.laatste);
  const som = (k) => klanten.reduce((a, x) => a + x[k], 0);
  const maanden = {};
  for (const k of klanten) for (const x of k.regels) {
    if (x.type === "gebruik" && x.status !== "definitief") continue;
    const d = new Date(x.t), m = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
    const e = maanden[m] || (maanden[m] = { maand: m, toegekend_cent: 0, opgenomen_cent: 0 });
    if (x.type === "tegoed") e.toegekend_cent += x.cent; else e.opgenomen_cent += x.cent;
  }
  return { klanten, totaal: { toegekend_cent: som("toegekend_cent"), opgenomen_cent: som("opgenomen_cent"), gereserveerd_cent: som("gereserveerd_cent"), openstaand_cent: som("saldo_cent"),
    klanten: klanten.length, met_saldo: klanten.filter((k) => k.saldo_cent > 0).length }, maanden: Object.values(maanden).sort((a, b) => a.maand.localeCompare(b.maand)).slice(-12) };
}
