import { schrijfPagina, organisatie, jsonLd } from "./_seo.js";

// Startpagina: zelfde pagina als altijd, met de juiste gegevens voor zoekmachines.
export async function onRequestGet({ request, env }) {
  const origin = new URL(request.url).origin;
  const site = { "@context": "https://schema.org", "@type": "WebSite", name: "Torisport", url: origin + "/", inLanguage: "nl-BE",
    potentialAction: { "@type": "SearchAction", target: origin + "/#assortiment?q={zoekterm}", "query-input": "required name=zoekterm" } };
  return schrijfPagina(env, request, {
    titel: "Torisport – Tennismateriaal en service voor clubs, trainers en bespanners",
    beschrijving: "Tennismateriaal voor clubs, trainers en spelers: rackets, snaren, ballen, terreinmateriaal, bespanmachines en ballenmachines. Bestel online, bespanservice in Kalken.",
    pad: "/", ld: [organisatie(origin), site]
  });
}
