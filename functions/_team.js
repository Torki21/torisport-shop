// Medewerkers in het beheer: wie mag waar aan, en een activiteitenlog (wie deed wat).
// Eigenaars staan in de Cloudflare-variabele BEHEER_EMAILS en mogen alles. Medewerkers staan in KV (beheer:team).
export const SLEUTEL_TEAM = "beheer:team", SLEUTEL_LOG = "beheer:log";
export const RECHTEN = [
  ["best", "Bestellingen"], ["klant", "Klanten"], ["art", "Artikelen"], ["ret", "Retouren"], ["aanv", "Partneraanvragen"],
  ["kort", "Kortingen en marge"], ["bon", "Cadeaubonnen en codes"], ["pnt", "Spaarpunten"], ["teg", "Tegoeden"], ["grp", "Klantgroepen"],
  ["stat", "Statistieken"], ["mkt", "Terugwin en bonus"], ["win", "Website-instellingen"]
];
const GELDIG = RECHTEN.map((r) => r[0]);
const MAILRE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function laadTeam(env) { try { return JSON.parse((await env.ORDERS.get(SLEUTEL_TEAM)) || "[]"); } catch (e) { return []; } }
export function schoonTeam(lijst) {
  const gezien = {}, uit = [];
  for (const m of Array.isArray(lijst) ? lijst : []) {
    const email = String(m && m.email || "").trim().toLowerCase().slice(0, 120);
    if (!MAILRE.test(email) || gezien[email]) continue; gezien[email] = 1;
    uit.push({ email, naam: String(m.naam || "").trim().slice(0, 60), actief: m.actief !== false, rechten: (Array.isArray(m.rechten) ? m.rechten : []).filter((r, i, a) => GELDIG.includes(r) && a.indexOf(r) === i) });
    if (uit.length >= 40) break;
  }
  return uit;
}
// Welk recht is nodig voor welk onderdeel van een verzoek? Een lijst betekent: één van deze rechten volstaat.
export const NODIG = {
  mailtest: ["win"], bestellingen: ["best"], foto: ["art", "kort", "win", "best", "ret"], groepklant: ["klant", "grp"], sendersync: ["grp"],
  mail: ["best", "klant", "ret"], klanten: ["klant", "best"], winkel: ["win"], codes: ["bon"], statistiek: ["stat"], tegoeden: ["teg"], bon: ["bon"],
  partnerinst: ["aanv"], terugwin: ["mkt"], bonus: ["mkt"], retour: ["ret"], punten: ["pnt"], puntenklant: ["pnt", "klant"], aanvraag: ["aanv"], prijsregels: ["kort"], artikelen: ["art"], groepen: ["grp"]
};
export const mag = (b, r) => !!(b && (b.eigenaar || (b.rechten || []).includes(r)));
export const magEen = (b, lijst) => lijst.some((r) => mag(b, r));
// Geeft de naam van het eerste onderdeel waar de gebruiker niet bij mag, of "".
export function geweigerd(b, body) {
  if (b.eigenaar) return "";
  if (body.team) return "team";
  for (const k of Object.keys(body)) if (NODIG[k] && !magEen(b, NODIG[k])) return k;
  return "";
}

const kort = (x, n = 80) => String(x == null ? "" : x).slice(0, n);
// Maakt van een verzoek een leesbare regel voor het log. Enkel wijzigingen worden bewaard (niet het bekijken).
export function beschrijf(body) {
  const u = [];
  if (body.mailtest) u.push(["Testmail", "naar " + kort(body.mailtest.naar, 60)]);
  if (body.bestellingen && !["lijst", "recent", "detail"].includes(body.bestellingen.actie)) {
    const q = body.bestellingen, N = { isca: "ingegeven in ISCA", centrale: "doorgestuurd naar centrale", verzonden: "verzonden", klaar: "klaar voor afhaling", afgehaald: "afgehaald" };
    if (q.actie === "stap") u.push(["Bestelling " + kort(q.ref, 24), (N[q.stap] || kort(q.stap)) + (q.aan ? (q.toch ? " (zonder ISCA-ordernummer!)" : "") : " (teruggezet)") + (q.aan && q.mail ? " + mail klant" : "") + (q.stap === "verzonden" && q.aan && q.track ? ", " + kort(q.vervoerder, 10) + " " + kort(q.track, 30) : "")]);
    else if (q.actie === "track") u.push(["Bestelling " + kort(q.ref, 24), "tracking toegevoegd: " + kort(q.vervoerder, 10) + " " + kort(q.track, 30) + (q.mail ? " + mail klant" : "")]);
    else if (q.actie === "feedback_status") u.push(["Bestelling " + kort(q.ref, 24), "reactie op tevredenheidsmail: " + (q.antwoord ? "geantwoord " : "") + (q.review ? "review geschreven" : "")]);
    else if (q.actie === "isca_nummers") u.push(["Bestelling " + kort(q.ref, 24), "ISCA-ordernummer " + (kort(q.order, 40) || "(leeg)") + ", factuurnummer " + (kort(q.factuur, 40) || "(leeg)")]);
    else if (q.actie === "feedback") u.push(["Bestelling " + kort(q.ref, 24), "tevredenheidsmail gestuurd"]);
    else u.push(["Bestelling", kort(q.actie) + " " + kort(q.ref, 24)]);
  }
  if (body.groepklant) u.push(["Klantgroep", (body.groepklant.aan ? "toegevoegd: " : "verwijderd: ") + kort(body.groepklant.email, 60) + " > " + kort(body.groepklant.groep, 40)]);
  if (body.sendersync && !body.sendersync.cursor) u.push(["Sender.net", "synchronisatie gestart"]);
  if (body.mail && ["stuur", "notitie_toevoegen", "notitie_wis"].includes(body.mail.actie)) u.push(["Klantmail/notitie", kort(body.mail.actie) + " " + kort(body.mail.email, 60)]);
  if (body.klanten && ["nieuw", "bewaar"].includes(body.klanten.actie)) u.push(["Klant", (body.klanten.actie === "nieuw" ? "nieuw: " : "aangepast: ") + kort(body.klanten.email, 60)]);
  if (body.terugwin && body.terugwin.actie === "stuur") u.push(["Terugwin-mail", (Array.isArray(body.terugwin.emails) ? body.terugwin.emails.length : 0) + " klanten gemaild"]);
  if (body.bonus && body.bonus.actie === "bewaar") u.push(["Omzetbonus", "instellingen gewijzigd" + (body.bonus.bonus && body.bonus.bonus.actief ? " (actief)" : " (uit)")]);
  if (body.winkel) u.push(["Website-instellingen", "gewijzigd"]);
  if (body.codes) u.push(["Kortingscodes", "gewijzigd (" + (Array.isArray(body.codes) ? body.codes.length : 0) + " codes)"]);
  if (body.statistiek && body.statistiek.actie === "instellen") u.push(["Statistieken", "toegangscode gewijzigd"]);
  if (body.statistiek && body.statistiek.actie === "herbouw" && !body.statistiek.cursor) u.push(["Statistieken", "bestellingen opnieuw ingelezen"]);
  if (body.bon && ["winkel", "correctie"].includes(body.bon.actie)) u.push(["Cadeaubon", kort(body.bon.actie) + " " + kort(body.bon.code, 24) + " " + (Number(body.bon.cent) / 100 || 0).toFixed(2) + " euro"]);
  if (body.partnerinst) u.push(["Partneraanvragen", "instelling gewijzigd"]);
  if (body.retour) u.push(["Retour", kort(body.retour.actie) + " " + kort(body.retour.id, 30)]);
  if (body.punten) u.push(["Spaarpunten", "instellingen gewijzigd"]);
  if (body.puntenklant && body.puntenklant.actie === "aanpassen") u.push(["Spaarpunten klant", kort(body.puntenklant.email, 60) + ": " + kort(body.puntenklant.punten) + " punten"]);
  if (body.aanvraag) u.push(["Partneraanvraag", kort(body.aanvraag.actie) + " " + kort(body.aanvraag.id, 30)]);
  if (body.prijsregels) u.push(["Kortingen en marge", "gewijzigd (" + ((body.prijsregels.kortingen || []).length) + " kortingen)"]);
  if (body.artikelen) u.push(["Artikelen", "aanpassingen bewaard"]);
  if (body.groepen) u.push(["Klantgroepen", "gewijzigd (" + (Array.isArray(body.groepen) ? body.groepen.length : 0) + " groepen)"]);
  if (body.team && body.team.actie === "bewaar") u.push(["Team", "medewerkers en rechten gewijzigd"]);
  return u;
}
export async function schrijfLog(env, b, regels) {
  if (!regels.length) return;
  try {
    const log = JSON.parse((await env.ORDERS.get(SLEUTEL_LOG)) || "[]"), t = Date.now();
    for (const r of regels) log.unshift({ t, email: b.email, naam: b.naam || "", wat: r[0], detail: r[1] });
    await env.ORDERS.put(SLEUTEL_LOG, JSON.stringify(log.slice(0, 3000)));
  } catch (e) {}
}
// Aanmelding loggen (hoogstens één keer per uur per persoon).
export async function logAanmelding(env, b) {
  try {
    const log = JSON.parse((await env.ORDERS.get(SLEUTEL_LOG)) || "[]"), nu = Date.now();
    if (log.some((x) => x.email === b.email && x.wat === "Aangemeld" && nu - x.t < 3600000)) return;
    log.unshift({ t: nu, email: b.email, naam: b.naam || "", wat: "Aangemeld", detail: "" });
    await env.ORDERS.put(SLEUTEL_LOG, JSON.stringify(log.slice(0, 3000)));
  } catch (e) {}
}
export async function teamBeheer(env, b, q) {
  if (!b.eigenaar) return { fout: "Enkel de eigenaar kan dit." };
  if (q.actie === "bewaar") { const t = schoonTeam(q.team); await env.ORDERS.put(SLEUTEL_TEAM, JSON.stringify(t)); return { ok: true, team: t }; }
  const team = await laadTeam(env);
  if (q.actie === "log") {
    let log = []; try { log = JSON.parse((await env.ORDERS.get(SLEUTEL_LOG)) || "[]"); } catch (e) {}
    const zoek = String(q.zoek || "").toLowerCase(), em = String(q.email || "").toLowerCase();
    log = log.filter((x) => (!em || x.email === em) && (!zoek || (x.wat + " " + x.detail + " " + x.email).toLowerCase().includes(zoek)));
    const lim = Math.min(Number(q.limiet) || 100, 1000);
    return { ok: true, log: log.slice(0, lim), totaal: log.length, team };
  }
  return { ok: true, team, rechten: RECHTEN };
}
