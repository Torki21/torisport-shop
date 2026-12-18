import { INSTELLINGEN } from "./_instellingen.js";

// Maakt van wat de klant intikt een BTW-nummer: hoofdletters, zonder spaties en punten, met landcode.
export function normaliseerBtw(ruw, landCode) {
  const s = String(ruw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return null;
  let cc = landCode, nr = s;
  if (/^[A-Z]{2}/.test(s)) { cc = s.slice(0, 2); nr = s.slice(2); }
  if (!/^[A-Z0-9]{2,14}$/.test(nr)) return { cc, nr, ongeldig: true };
  return { cc, nr };
}

// Controle in VIES (het BTW-register van de EU). Geeft status geldig, ongeldig of onbeschikbaar.
async function vies(env, cc, nr) {
  const sleutel = `vies:${cc}${nr}`;
  try { const c = env.ORDERS && (await env.ORDERS.get(sleutel)); if (c) return JSON.parse(c); } catch (e) {}
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${cc}/vat/${encodeURIComponent(nr)}`, { signal: ac.signal, headers: { Accept: "application/json" } });
    if (!r.ok) return { status: "onbeschikbaar" };
    const j = await r.json();
    const geldig = j.isValid === true || j.valid === true;
    if (!geldig && j.userError && j.userError !== "VALID" && j.userError !== "INVALID") return { status: "onbeschikbaar" };
    const uit = { status: geldig ? "geldig" : "ongeldig", naam: j.name || "", adres: j.address || "" };
    try { if (env.ORDERS) await env.ORDERS.put(sleutel, JSON.stringify(uit), { expirationTtl: geldig ? 86400 : 3600 }); } catch (e) {}
    return uit;
  } catch (e) {
    return { status: "onbeschikbaar" };
  } finally { clearTimeout(t); }
}

// Controle van een BTW-nummer voor het beheer (Belgische en Nederlandse klanten, of een ander EU-land via de landcode in het nummer).
export async function controleerBtw(env, land, ruw) {
  if (!String(ruw || "").trim()) return { status: "leeg" };
  const code = INSTELLINGEN.LANDEN[land] || "BE";
  const n = normaliseerBtw(ruw, code);
  if (!n || n.ongeldig) return { status: "ongeldig", nota: "Dit BTW-nummer heeft geen geldig formaat." };
  if (n.cc === "BE" && /^\d{9}$/.test(n.nr)) n.nr = "0" + n.nr;           // oude Belgische nummers van 9 cijfers
  const v = await vies(env, n.cc, n.nr), uit = { status: v.status, btwnr: n.cc + n.nr, cc: n.cc, naam: v.naam || "", adres: v.adres || "", landKlopt: n.cc === code };
  uit.nota = v.status === "geldig" ? `Geldig in VIES${v.naam && v.naam !== "---" ? ": " + v.naam : ""}.` + (uit.landKlopt ? "" : ` Let op: dit nummer is van ${n.cc}, niet van ${land}.`)
    : v.status === "ongeldig" ? `Het BTW-nummer ${uit.btwnr} bestaat niet in VIES (het BTW-register van de EU).`
    : "VIES is nu niet bereikbaar: het nummer kon niet gecontroleerd worden. Probeer het later opnieuw.";
  return uit;
}

// Bepaalt het BTW-tarief voor een levering:
//  - levering in België: altijd het gewone tarief
//  - levering in een ander EU-land aan een bedrijf met een geldig BTW-nummer van dat land: BTW verlegd (0%)
//  - anders: het gewone tarief
export async function bepaalBtw(env, land, btwnrRuw) {
  const code = INSTELLINGEN.LANDEN[land];
  if (!code) throw new Error("Levering naar dit land is niet mogelijk.");
  const basis = INSTELLINGEN.BTW_PERCENT;
  const uit = { percent: basis, verlegd: false, nota: "", btwnr: String(btwnrRuw || "").trim().slice(0, 30), vies: null };
  if (code === "BE") return uit;
  const n = normaliseerBtw(btwnrRuw, code);
  if (!n) { uit.nota = `Lever je aan een bedrijf in ${land} met een geldig BTW-nummer? Vul dat BTW-nummer in, dan wordt de BTW verlegd.`; return uit; }
  uit.btwnr = n.cc + n.nr;
  if (n.ongeldig || n.cc !== code) { uit.nota = `Dit BTW-nummer hoort niet bij ${land}. Er wordt ${basis}% BTW aangerekend.`; return uit; }
  const v = await vies(env, n.cc, n.nr);
  uit.vies = v;
  if (v.status === "geldig") { uit.percent = 0; uit.verlegd = true; uit.nota = `BTW verlegd: levering aan een bedrijf in ${land} met BTW-nummer ${uit.btwnr} (gecontroleerd in VIES).`; }
  else if (v.status === "ongeldig") uit.nota = `Dit BTW-nummer is niet geldig in VIES. Er wordt ${basis}% BTW aangerekend.`;
  else uit.nota = `Je BTW-nummer kon nu niet gecontroleerd worden. Er wordt ${basis}% BTW aangerekend. Probeer het later opnieuw.`;
  return uit;
}
