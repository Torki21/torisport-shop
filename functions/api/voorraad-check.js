import { json, stuurMail } from "../_helpers.js";
import { haalLive } from "../_live.js";
import { mailHtml, para, knop, esc } from "../_mail.js";

const MAX_DAGEN = 90;

// Wordt om de paar uur door een GitHub-workflow aangeroepen (zie .github/workflows/voorraadmelding.yml).
// Controleert bij tennispro of gevolgde varianten terug beschikbaar zijn en mailt dan de ingeschreven adressen.
export async function onRequestPost({ request, env }) {
  const sleutel = request.headers.get("x-cron-key") || "";
  if (!env.CRON_KEY || sleutel.length !== env.CRON_KEY.length || sleutel !== env.CRON_KEY) return json({ fout: "Geen toegang." }, 403);
  const origin = new URL(request.url).origin;
  let cursor, keys = [];
  do { const r = await env.ORDERS.list({ prefix: "vm:", cursor }); keys = keys.concat(r.keys.filter((k) => !k.name.startsWith("vm:rl:"))); cursor = r.list_complete ? null : r.cursor; } while (cursor && keys.length < 400);
  let gemaild = 0, opgeruimd = 0, gecontroleerd = 0;
  for (const k of keys.slice(0, 200)) {
    let d = null; try { d = JSON.parse((await env.ORDERS.get(k.name)) || "null"); } catch (e) {}
    if (!d) continue;
    d.emails = (d.emails || []).filter((x) => Date.now() - x.t < MAX_DAGEN * 864e5);
    if (!d.emails.length) { await env.ORDERS.delete(k.name); opgeruimd++; continue; }
    const live = await haalLive(env, d.handle); gecontroleerd++;
    const v = live && live.varianten.find((x) => x.id === d.variantId);
    if (!v || !v.available) { await env.ORDERS.put(k.name, JSON.stringify(d)); continue; }
    const naam = d.titel + (d.variant && d.variant !== "Default Title" ? " (" + d.variant + ")" : "");
    for (const x of d.emails) {
      const ok = await stuurMail(env, x.e, "Terug op voorraad: " + d.titel,
        naam + " is terug op voorraad bij Torisport. Bestel snel, de voorraad kan beperkt zijn: " + origin + "\n\nJe krijgt deze mail eenmalig omdat je een melding aanvroeg.",
        mailHtml(origin, { voorbeeld: naam + " is terug", titel: "Terug op voorraad",
          inhoud: para(naam + (d.sku ? "\nRef. " + d.sku : "")) + para("Dit artikel is terug op voorraad. De voorraad kan beperkt zijn.") + knop("Naar de webshop", origin),
          voet: "Je krijgt deze mail eenmalig omdat je een melding aanvroeg voor dit artikel.<br>Torisport, Kalken" }));
      if (ok) gemaild++;
    }
    await env.ORDERS.delete(k.name);
  }
  return json({ ok: true, gecontroleerd, gemaild, opgeruimd });
}
