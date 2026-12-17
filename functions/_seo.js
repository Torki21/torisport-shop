// Zoekmachine-optimalisatie: kop-gegevens (titel, beschrijving, canonical, Open Graph, structured data) in de pagina inbouwen.
import { haalProducten } from "./_helpers.js";
import { BEDRIJF } from "../bedrijf.js";

export const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
// moet exact overeenkomen met artHandle() in index.html
export const handleVan = (p) => { const m = String(p.url || "").match(/\/products\/([^\/?#]+)/); return m ? m[1] : slug(p.titel || ""); };
export const isStaging = (url) => /\.pages\.dev$/i.test(new URL(url).hostname);
export const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

let cache = { t: 0, lijst: null };
export async function publiekeProducten(env, origin) {
  if (cache.lijst && Date.now() - cache.t < 5 * 60 * 1000) return cache.lijst;
  const l = (await haalProducten(env, origin)).filter((p) => !(/cadeau|geschenk|gift ?card/i.test(p.titel || "") && /tennispro/i.test(p.url || "")));
  cache = { t: Date.now(), lijst: l };
  return l;
}

export function organisatie(origin) {
  const b = BEDRIJF;
  return {
    "@context": "https://schema.org", "@type": "SportingGoodsStore", name: b.naam, legalName: b.naam + " " + b.rechtsvorm, url: origin + "/", email: b.email,
    ...(b.telefoon ? { telephone: b.telefoon } : {}), vatID: b.btwnummer.replace(/\s/g, ""), image: origin + "/mail-logo.png", logo: origin + "/mail-logo.png",
    address: { "@type": "PostalAddress", streetAddress: b.straat, postalCode: b.postcode, addressLocality: "Kalken", addressCountry: "BE" },
    areaServed: ["BE", "NL"], currenciesAccepted: "EUR", priceRange: "€€"
  };
}

const tekst = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
export function kort(s, n = 155) { s = tekst(s); if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, c.lastIndexOf(" ") > 80 ? c.lastIndexOf(" ") : n - 1) + "…"; }

export function productLd(p, origin, url) {
  const vs = (p.varianten || []).filter((v) => v.prijs_incl > 0);
  const prijzen = vs.map((v) => v.prijs_incl);
  const op = (vs.length ? vs : p.varianten || []).some((v) => v.op_voorraad);
  const beschikbaar = op ? "https://schema.org/InStock" : "https://schema.org/BackOrder";
  const fotos = (p.fotos && p.fotos.length ? p.fotos : p.foto ? [p.foto] : []).slice(0, 6);
  const sku = ((p.varianten || [])[0] || {}).sku;
  const o = { "@context": "https://schema.org", "@type": "Product", name: p.titel, description: kort(p.beschrijving || p.titel, 500), url,
    ...(fotos.length ? { image: fotos } : {}), ...(sku ? { sku: String(sku) } : {}), ...(p.merk ? { brand: { "@type": "Brand", name: p.merk } } : {}), category: [p.categorie, p.sub].filter(Boolean).join(" > ") };
  if (prijzen.length) {
    const laag = Math.min(...prijzen), hoog = Math.max(...prijzen);
    o.offers = vs.length > 1 && laag !== hoog
      ? { "@type": "AggregateOffer", priceCurrency: "EUR", lowPrice: laag.toFixed(2), highPrice: hoog.toFixed(2), offerCount: vs.length, availability: beschikbaar, url }
      : { "@type": "Offer", priceCurrency: "EUR", price: laag.toFixed(2), availability: beschikbaar, itemCondition: "https://schema.org/NewCondition", url,
          seller: { "@type": "Organization", name: BEDRIJF.naam }, shippingDetails: { "@type": "OfferShippingDetails", shippingDestination: [{ "@type": "DefinedRegion", addressCountry: "BE" }, { "@type": "DefinedRegion", addressCountry: "NL" }] } };
  }
  return o;
}

// Haalt de gewone pagina op en zet er de juiste kop-gegevens in.
export async function schrijfPagina(env, request, o) {
  const url = new URL(request.url), origin = url.origin;
  const basis = await env.ASSETS.fetch(new URL(o.bron || "/index.html", origin));
  const staging = isStaging(request.url);
  const canonical = origin + (o.pad || url.pathname);
  const robots = o.noindex || staging ? "noindex, nofollow" : "index, follow, max-image-preview:large";
  const kop = (o.base ? '<base href="/">' : "") +
    `<link rel="canonical" href="${esc(canonical)}"><meta name="robots" content="${robots}">` +
    `<meta property="og:site_name" content="Torisport"><meta property="og:locale" content="nl_BE"><meta property="og:type" content="${o.ogType || "website"}">` +
    `<meta property="og:title" content="${esc(o.titel)}"><meta property="og:description" content="${esc(o.beschrijving)}"><meta property="og:url" content="${esc(canonical)}">` +
    (o.afbeelding ? `<meta property="og:image" content="${esc(o.afbeelding)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(o.afbeelding)}">` : `<meta property="og:image" content="${origin}/mail-logo.png">`) +
    (o.ld || []).map(jsonLd).join("");
  let r = new HTMLRewriter()
    .on("title", { element(e) { e.setInnerContent(o.titel); } })
    .on('meta[name="description"]', { element(e) { e.remove(); } })
    .on("head", { element(e) { e.append(`<meta name="description" content="${esc(o.beschrijving)}">` + kop, { html: true }); } });
  if (o.noscript) r = r.on("body", { element(e) { e.prepend(`<noscript>${o.noscript}</noscript>`, { html: true }); } });
  const res = r.transform(new Response(basis.body, { status: o.status || 200, headers: basis.headers }));
  const h = new Headers(res.headers); h.set("Content-Type", "text/html; charset=utf-8"); h.delete("Content-Length"); h.delete("Content-Encoding"); h.delete("ETag");
  h.set("Cache-Control", o.status === 404 ? "no-store" : "public, max-age=300");
  return new Response(res.body, { status: o.status || 200, headers: h });
}
