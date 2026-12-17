import { isStaging } from "./_seo.js";

export async function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  const tekst = isStaging(request.url)
    ? "User-agent: *\nDisallow: /\n"        // testadres (pages.dev) niet laten indexeren
    : `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /beheer.html\nDisallow: /account.html\nDisallow: /bon.html\nDisallow: /retourbon.html\nDisallow: /bedankt.html\nDisallow: /bevestig.html\nDisallow: /vragenlijst.html\n\nSitemap: ${origin}/sitemap.xml\n`;
  return new Response(tekst, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
