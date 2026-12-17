import { publiekeProducten, handleVan, esc } from "./_seo.js";

const PAGINA = ["ballenkeuze.html", "materialen.html", "gripmaat.html", "racketmaat.html", "snarenhulp.html", "keuzehulp.html", "partner.html", "voorwaarden.html", "privacy.html", "herroeping.html", "cookies.html"];

export async function onRequestGet({ request, env }) {
  const origin = new URL(request.url).origin;
  let lijst = []; try { lijst = await publiekeProducten(env, origin); } catch (e) {}
  const u = [origin + "/", ...PAGINA.map((p) => origin + "/" + p), ...lijst.map((p) => origin + "/artikel/" + encodeURIComponent(handleVan(p)))];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` + [...new Set(u)].map((x) => `<url><loc>${esc(x)}</loc></url>`).join("\n") + "\n</urlset>\n";
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
