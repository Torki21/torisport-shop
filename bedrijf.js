// Bedrijfsgegevens en voorwaarden-instellingen. Dit is de enige plaats waar je ze aanpast:
// de footer, de juridische pagina's en de e-mails nemen ze hieruit over.
// Gegevens met "CONTROLEER" komen uit de Kruispuntbank van Ondernemingen en moeten nog door jou bevestigd worden.
export const BEDRIJF = {
  naam: "Torisport",                      // CONTROLEER: handelsnaam
  rechtsvorm: "BV",                       // zoals ingeschreven in de KBO (bv. BV, eenmanszaak)
  straat: "Heirweg 21",                   // CONTROLEER
  postcode: "9270",
  gemeente: "Kalken (Laarne)",
  land: "België",
  email: "webshop@torisport.be",
  telefoon: "",                           // VERPLICHT IN TE VULLEN: bv. "+32 9 123 45 67" (een e-mailadres alleen volstaat niet, tenzij je een contactformulier aanbiedt; dat is er)
  ondernemingsnummer: "0657.785.605",     // CONTROLEER: KBO-nummer
  btwnummer: "BE 0657.785.605",           // CONTROLEER
  rechtbank: "de rechtbanken van het arrondissement Oost-Vlaanderen",
  // Voorwaarden
  versie: "15 december 2026",
  levertermijn: "In principe leveren we binnen 5 tot 10 werkdagen na ontvangst van je betaling. Is een artikel niet op voorraad, dan vermelden we de verwachte levertermijn. We leveren in elk geval binnen 30 dagen, tenzij we iets anders met je afspreken.",
  betaalmethoden: "Bancontact, iDEAL, kredietkaart en andere methoden die de betaalprovider Mollie aanbiedt tijdens het afrekenen",
  retourkosten: "klant",                  // "klant" = de consument betaalt de kosten van het terugsturen; "torisport" = Torisport betaalt ze
  leverlanden: "België en Nederland",
  leverKort: "5 tot 10 werkdagen",       // korte levertermijn die in de winkelmand getoond wordt voor artikelen op voorraad
  // Afhalen in de winkel
  afhalen: true,                          // false = de keuze 'afhalen' verdwijnt
  afhaalUren: "",                         // bv. "ma-vr 9u-12u en 13u-17u, za 9u-12u". Leeg = 'na afspraak', we mailen je wanneer je bestelling klaarligt
  afhaalInfo: "Breng je bestelnummer en een identiteitskaart mee."
};

// Afgeleide teksten die de pagina's en mails gebruiken
export function afgeleid(b = BEDRIJF) {
  return {
    ...b,
    adres: b.straat + ", " + b.postcode + " " + b.gemeente,
    volledigeNaam: b.naam + (b.rechtsvorm ? " " + b.rechtsvorm : ""),
    telefoonRegel: b.telefoon ? "Tel. " + b.telefoon : "Contactformulier op de webshop",
    // HTML-versie met klikbare link; basis = "" op de homepage, "index.html" op de andere pagina's
    telefoonHtml: (basis = "") => b.telefoon ? 'Tel. <a href="tel:' + b.telefoon.replace(/[^+\d]/g, "") + '">' + b.telefoon + "</a>" : '<a href="' + basis + '#contact">Contactformulier op de webshop</a>',
    retourtekst: b.retourkosten === "torisport"
      ? "De kosten van het terugsturen zijn voor rekening van Torisport."
      : "De rechtstreekse kosten van het terugsturen zijn voor rekening van de consument.",
    kbo: "BTW " + b.btwnummer + " · Ondernemingsnummer " + b.ondernemingsnummer
  };
}

// Retouren
export const RETOUR = {
  dagen: 30,            // aantal dagen na de bestelling waarbinnen een consument online een retour kan aanvragen (14 dagen bedenktijd na ontvangst + transport)
  labelUrl: "",         // optioneel: link naar je retourportaal of retourlabel-dienst (bv. Sendcloud). Klanten krijgen die link in de mail nadat je de retour goedkeurt.
  adres: ""             // retouradres als dat anders is dan het bedrijfsadres (leeg = bedrijfsadres)
};
