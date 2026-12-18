import { klantOphalen, klantBewaren } from "../_auth.js";
import { afmeldToken } from "../_marketing.js";
import { esc } from "../_mail.js";

const pagina = (titel, tekst, knop) => new Response(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(titel)}</title></head><body style="font:16px/1.6 Arial,sans-serif;background:#FAF9F5;color:#17201D;margin:0;padding:40px 16px"><div style="max-width:480px;margin:auto;background:#fff;border-radius:16px;padding:28px"><h1 style="margin:0 0 12px;color:#0C352A;font-size:24px">${esc(titel)}</h1><p>${esc(tekst)}</p>${knop || ""}<p style="margin-top:20px"><a href="/" style="color:#134E3E">Naar de webshop</a></p></div></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
const geldig = async (env, e, t) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && t && t === (await afmeldToken(env, e));

// Een mailscanner opent links vaak vanzelf: daarom pas afmelden na een klik op de knop (POST).
export async function onRequestGet({ request, env }) {
  const u = new URL(request.url), e = String(u.searchParams.get("e") || "").toLowerCase(), t = u.searchParams.get("t") || "";
  if (!(await geldig(env, e, t))) return pagina("Link niet geldig", "Deze afmeldlink werkt niet. Je kan je ook afmelden in je account bij Mijn gegevens.");
  return pagina("Afmelden voor mails", "Wil je geen mails meer ontvangen over acties en nieuws van Torisport? Mails over je bestellingen blijf je gewoon krijgen.", `<form method="post"><input type="hidden" name="e" value="${esc(e)}"><input type="hidden" name="t" value="${esc(t)}"><button style="background:#E2F707;border:0;border-radius:999px;padding:12px 24px;font:bold 16px Arial;cursor:pointer">Ja, afmelden</button></form>`);
}
export async function onRequestPost({ request, env }) {
  const f = await request.formData().catch(() => null), e = String((f && f.get("e")) || "").toLowerCase(), t = String((f && f.get("t")) || "");
  if (!(await geldig(env, e, t))) return pagina("Link niet geldig", "Deze afmeldlink werkt niet.");
  const k = await klantOphalen(env, e);
  if (k) { k.nieuwsbrief = false; k.afgemeld_op = new Date().toISOString(); await klantBewaren(env, k); }
  return pagina("Je bent afgemeld", "Je ontvangt geen mails meer over acties en nieuws. Je kan dit later weer aanzetten in je account.");
}
