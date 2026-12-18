// Klantgroepen van de webshop spiegelen naar groepen in Sender.net (voor mailings en campagnes per groep).
// In Sender heet de groep hetzelfde als in het beheer (bv. "Trainers"). Bestaat ze al, dan gebruiken we die; anders maken we ze aan.
import { laadGroepen, groepenVan } from "./_beheer.js";
import { klantOphalen, klantBewaren } from "./_auth.js";

const KV = "sender:groepen";
let MEM = null, MEM_T = 0;

async function api(env, methode, pad, body) {
  if (!env.SENDER_TOKEN) return { ok: false, status: 0, fout: "SENDER_TOKEN ontbreekt in Cloudflare." };
  try {
    const r = await fetch("https://api.sender.net/v2" + pad, {
      method: methode, headers: { Authorization: "Bearer " + env.SENDER_TOKEN, "Content-Type": "application/json", Accept: "application/json" }, body: body ? JSON.stringify(body) : undefined
    });
    let j = null; try { j = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, fout: r.ok ? "" : "Sender " + r.status + (j && j.message ? ": " + String(j.message).slice(0, 160) : "") };
  } catch (e) { return { ok: false, status: 0, fout: "Sender is niet bereikbaar." }; }
}
async function kaart(env) {
  if (MEM && Date.now() - MEM_T < 60000) return MEM;
  try { MEM = JSON.parse((await env.ORDERS.get(KV)) || "{}"); } catch (e) { MEM = {}; }
  MEM_T = Date.now(); return MEM;
}
async function bewaarKaart(env, m) { MEM = m; MEM_T = Date.now(); await env.ORDERS.put(KV, JSON.stringify(m)); }
async function wisKaart(env, sl) { const m = await kaart(env); delete m[sl]; await bewaarKaart(env, m); }

// Zoekt de Sender-groep met deze naam, of maakt ze aan.
export async function groepId(env, naam) {
  const sl = String(naam || "").trim().toLowerCase(); if (!sl) return { fout: "Groep zonder naam." };
  const m = await kaart(env); if (m[sl]) return { id: m[sl] };
  for (let p = 1; p <= 10; p++) {
    const r = await api(env, "GET", "/groups?page=" + p); if (!r.ok) return { fout: r.fout };
    const g = ((r.json && r.json.data) || []).find((x) => String(x.title || "").trim().toLowerCase() === sl);
    if (g) { m[sl] = g.id; await bewaarKaart(env, m); return { id: g.id }; }
    if (p >= ((r.json && r.json.meta && r.json.meta.last_page) || 1)) break;
  }
  const c = await api(env, "POST", "/groups", { title: String(naam).trim() });
  const id = c.json && c.json.data && c.json.data.id;
  if (!c.ok || !id) return { fout: c.fout || "De groep kon niet aangemaakt worden in Sender." };
  m[sl] = id; await bewaarKaart(env, m); return { id };
}

const delen = (naam) => { const d = String(naam || "").trim().split(/\s+/).filter(Boolean); return { firstname: d[0] || undefined, lastname: d.length > 1 ? d.slice(1).join(" ") : undefined }; };

// Zet één e-mailadres in een Sender-groep (maakt de abonnee aan als hij nog niet bestaat).
export async function senderVoegToe(env, email, naam, groepNaam) {
  for (let poging = 0; poging < 2; poging++) {
    const g = await groepId(env, groepNaam); if (!g.id) return { ok: false, fout: g.fout };
    const r = await api(env, "POST", "/subscribers/groups/" + encodeURIComponent(g.id), { subscribers: [email], trigger_automation: false });
    if (r.status === 404 && poging === 0) { await wisKaart(env, String(groepNaam).trim().toLowerCase()); continue; }   // groep werd in Sender verwijderd: opnieuw zoeken of aanmaken
    if (!r.ok) return { ok: false, fout: r.fout };
    const d = (r.json && (r.json.data || r.json)) || {}, niet = (d.non_existing_subscribers || []).map((x) => String(x).toLowerCase());
    if (niet.includes(email.toLowerCase())) {
      const c = await api(env, "POST", "/subscribers", { email, groups: [g.id], trigger_automation: false, ...delen(naam) });
      if (!c.ok) return { ok: false, fout: c.fout };
    }
    return { ok: true };
  }
  return { ok: false, fout: "Sender-groep niet gevonden." };
}
export async function senderVerwijder(env, email, groepNaam) {
  const g = await groepId(env, groepNaam); if (!g.id) return { ok: false, fout: g.fout };
  const r = await api(env, "DELETE", "/subscribers/groups/" + encodeURIComponent(g.id), { subscribers: [email] });
  return r.ok ? { ok: true } : { ok: false, fout: r.fout };
}

// Verschil tussen oude en nieuwe groepen (na "Groepen bewaren"): maximaal enkele adressen meteen, de rest via de knop Synchroniseren.
export async function senderVerschil(env, oud, nieuw, max = 6) {
  if (!env.SENDER_TOKEN) return null;
  const set = (g) => new Set((g.emails || []).map((x) => String(x).toLowerCase()));
  const werk = [];
  for (const g of nieuw) {
    const o = set((oud || []).find((x) => x.naam === g.naam) || {}), n = set(g);
    n.forEach((e) => { if (!o.has(e)) werk.push({ e, g: g.naam, aan: true }); });
    o.forEach((e) => { if (!n.has(e) && (oud || []).some((x) => x.naam === g.naam)) werk.push({ e, g: g.naam, aan: false }); });
  }
  let gedaan = 0, fouten = 0;
  for (const w of werk.slice(0, max)) { const r = w.aan ? await senderVoegToe(env, w.e, "", w.g) : await senderVerwijder(env, w.e, w.g); if (r.ok) gedaan++; else fouten++; }
  return { bijgewerkt: gedaan, fouten, rest: Math.max(0, werk.length - max) };
}

async function syncAdres(env, email, naam, namen) {
  let ok = 0; const fouten = [];
  for (const n of namen) { const r = await senderVoegToe(env, email, naam, n); if (r.ok) ok++; else fouten.push(email + ": " + r.fout); }
  return { ok, fouten };
}

// Alles in één keer synchroniseren, in kleine stappen (Cloudflare laat maar een beperkt aantal oproepen per keer toe).
export async function senderSyncStap(env, cursor) {
  if (!env.SENDER_TOKEN) return { fout: "De variabele SENDER_TOKEN ontbreekt in Cloudflare." };
  const groepen = (await laadGroepen(env)).filter((g) => g.naam);
  if (!groepen.length) return { fout: "Er zijn nog geen klantgroepen." };
  const c = String(cursor || "e:0"), fase = c.slice(0, 1), pos = c.slice(2);
  let verwerkt = 0, goed = 0; const fouten = [];
  if (fase === "e") {
    const per = {}; groepen.forEach((g) => (g.emails || []).forEach((e) => { (per[e] = per[e] || []).push(g.naam); }));
    const lijst = Object.keys(per).sort(), van = parseInt(pos, 10) || 0, stuk = lijst.slice(van, van + 8);
    for (const e of stuk) { const r = await syncAdres(env, e, "", per[e]); goed += r.ok; fouten.push(...r.fouten); verwerkt++; }
    return { ok: true, verwerkt, goed, fouten: fouten.slice(0, 3), cursor: van + 8 < lijst.length ? "e:" + (van + 8) : "k:", klaar: false };
  }
  const r = await env.ORDERS.list({ prefix: "klant:", cursor: pos || undefined, limit: 8 });
  for (const k of r.keys) {
    let x = null; try { x = JSON.parse((await env.ORDERS.get(k.name)) || "null"); } catch (e) {}
    if (!x || !x.email) continue;
    const namen = groepenVan(groepen, x.email); if (!namen.length) continue;
    const s = await syncAdres(env, x.email, x.naam || x.bedrijf || "", namen); goed += s.ok; fouten.push(...s.fouten); verwerkt++;
    x.sender_sync = namen.join("|"); await klantBewaren(env, x);
  }
  const klaar = !!r.list_complete || !r.cursor;
  return { ok: true, verwerkt, goed, fouten: fouten.slice(0, 3), cursor: klaar ? "" : "k:" + r.cursor, klaar };
}

// Bij het aanmelden: staat deze klant in groepen, dan zorgen we dat hij ook in Sender in die groepen zit (eenmalig, tot zijn groepen wijzigen).
export async function senderSyncKlant(env, email) {
  try {
    if (!env.SENDER_TOKEN || !email) return;
    const namen = groepenVan(await laadGroepen(env), email); if (!namen.length) return;
    const k = await klantOphalen(env, email), sleutel = namen.join("|"); if (!k || k.sender_sync === sleutel) return;
    const r = await syncAdres(env, email, k.naam || k.bedrijf || "", namen);
    if (!r.fouten.length) { k.sender_sync = sleutel; await klantBewaren(env, k); }
  } catch (e) {}
}
