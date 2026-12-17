import { publiekeProducten, handleVan, schrijfPagina, productLd, kort, esc } from "../_seo.js";
import { BEDRIJF } from "../../bedrijf.js";

// /artikel/<naam>: elk artikel een eigen adres met titel, beschrijving en gegevens voor Google. De webshop zelf (index.html) toont daarna het artikel.
export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url), origin = url.origin;
  const h = decodeURIComponent([].concat(params.h || []).join("/"));
  let lijst = [];
  try { lijst = await publiekeProducten(env, origin); } catch (e) {}
  const p = lijst.find((x) => handleVan(x) === h);
  if (!p) {
    return schrijfPagina(env, request, { titel: "Artikel niet gevonden – Torisport", beschrijving: "Dit artikel is niet (meer) beschikbaar. Bekijk ons assortiment.", noindex: true, base: true, status: 404, pad: "/" });
  }
  const pad = "/artikel/" + handleVan(p), volledig = origin + pad;
  const beste = Math.min(...(p.varianten || []).map((v) => v.prijs_incl).filter((x) => x > 0), Infinity);
  const prijsTekst = isFinite(beste) ? ` Vanaf € ${beste.toFixed(2).replace(".", ",")} incl. BTW.` : "";
  const beschrijving = kort(`${p.titel}${p.merk && !p.titel.toLowerCase().includes(p.merk.toLowerCase()) ? " van " + p.merk : ""}: ` + (p.beschrijving || p.sub || p.categorie) + prijsTekst + " Bestel online bij Torisport.");
  const brood = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Webshop", item: origin + "/" },
    { "@type": "ListItem", position: 2, name: p.titel, item: volledig }] };
  const specs = (p.specs || []).slice(0, 12).map((s) => `<li>${esc(s[0])}: ${esc(s[1])}</li>`).join("");
  const noscript = `<h1>${esc(p.titel)}</h1>${p.merk ? `<p>Merk: ${esc(p.merk)}</p>` : ""}<p>${esc(kort(p.beschrijving || "", 600))}</p>${specs ? `<ul>${specs}</ul>` : ""}${isFinite(beste) ? `<p>Vanaf € ${beste.toFixed(2).replace(".", ",")} incl. BTW</p>` : ""}<p>Schakel JavaScript in om te bestellen, of mail ${esc(BEDRIJF.email)}.</p>`;
  return schrijfPagina(env, request, {
    titel: `${p.titel} kopen | Torisport`, beschrijving, pad, base: true, ogType: "product",
    afbeelding: (p.fotos && p.fotos[0]) || p.foto || "", ld: [productLd(p, origin, volledig), brood], noscript
  });
}
