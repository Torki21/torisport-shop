import { json } from "../_helpers.js";
import { sessie, klantOphalen } from "../_auth.js";

export async function onRequestGet({ request, env }) {
  const s = await sessie(env, request);
  if (!s) return json({ ingelogd: false });
  const k = (await klantOphalen(env, s.email)) || {};
  return json({ ingelogd: true, email: s.email, klant: {
    naam: k.naam || "", bedrijf: k.bedrijf || "", btwnr: k.btwnr || "", telefoon: k.telefoon || "",
    straat: k.straat || "", postcode: k.postcode || "", gemeente: k.gemeente || "", land: k.land || "België", fa: k.fa || null } });
}
