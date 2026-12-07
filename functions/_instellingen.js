// Instellingen van de winkel. Pas deze waarden aan. Wijzigingen werken na de volgende upload naar GitHub.
export const INSTELLINGEN = {
  BTW_PERCENT: 21,                 // BTW-tarief dat bij het afrekenen op de prijzen (excl. BTW) komt
  VERZENDING_CENT: 995,            // verzendkosten in eurocent (excl. BTW), bv. 995 = 9,95
  GRATIS_VANAF_CENT: 15000,        // gratis verzending vanaf dit bedrag excl. BTW (0 = nooit gratis)
  MARGE: 1.0,   // niet meer gebruikt: marge en kortingen staan in prijsregels.json                      // 1.10 = 10% bovenop de prijs in products.json (alleen als de prijzen daar nog zonder marge staan)
  NIET_BESTELBAAR: [],             // categorieën die enkel op offerte zijn (nu: alles is bestelbaar als het op voorraad is)
  MAX_ONBEKEND: 10,                // maximaal aantal per artikel als de exacte voorraad niet gekend is (meer? offerte)
  LANDEN: { "België": "BE", "Nederland": "NL" },   // leveringslanden + landcode. Een land toevoegen? Zet het hier en in de keuzelijst in index.html (id o-land en fa-land)
  AUTO_MAIL_KLANT: true,           // true: de klant krijgt meteen na betaling een mail 'betaling ontvangen'. De bevestiging na ISCA stuur jij zelf (zie bevestig.html)
  MAX_REGELS: 40,
  MAX_AANTAL: 99
};
