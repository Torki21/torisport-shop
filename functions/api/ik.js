import { json } from "../_helpers.js";
import { sessie, klantOphalen } from "../_auth.js";
import { groepenVanKlant } from "../_beheer.js";
import { laadTegoed, tegoedSaldo } from "../_tegoed.js";
import { laadPuntenInst, laadGrootboek, saldo, historiek } from "../_punten.js";

export async function onRequestGet({ request, env }) {
  const s = await sessie(env, request);
  if (!s) return json({ ingelogd: false });
  const k = (await klantOphalen(env, s.email)) || {};
  const pinst = await laadPuntenInst(env), gb = pinst.actief ? await laadGrootboek(env, s.email) : { entries: [] };
  const sal = saldo(gb);
  const tegoed = tegoedSaldo(await laadTegoed(env, s.email));
  return json({ ingelogd: true, email: s.email, tegoed_cent: tegoed, punten: pinst.actief ? { ...sal, centPerPunt: pinst.centPerPunt, minInwisselen: pinst.minInwisselen, maxPct: pinst.maxPct, wachtDagen: pinst.wachtDagen, geldigMaanden: pinst.geldigMaanden, historiek: historiek(gb) } : null, groepen: await groepenVanKlant(env, s.email), klant: {
    naam: k.naam || "", bedrijf: k.bedrijf || "", btwnr: k.btwnr || "", telefoon: k.telefoon || "",
    straat: k.straat || "", postcode: k.postcode || "", gemeente: k.gemeente || "", land: k.land || "België", fa: k.fa || null } });
}
