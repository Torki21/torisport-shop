// Instellingen van de winkel. Pas deze waarden aan. Wijzigingen werken na de volgende upload naar GitHub.
export const INSTELLINGEN = {
  BTW_PERCENT: 21,                 // BTW-tarief dat bij het afrekenen op de prijzen (excl. BTW) komt
  VERZENDING_CENT: 995,            // verzendkosten in eurocent (excl. BTW), bv. 995 = 9,95
  GRATIS_VANAF_CENT: 15000,        // gratis verzending vanaf dit bedrag excl. BTW (0 = nooit gratis)
  MARGE: 1.0,                      // 1.10 = 10% bovenop de prijs in products.json (alleen als de prijzen daar nog zonder marge staan)
  NIET_BESTELBAAR: [],             // categorieën die enkel op offerte zijn (nu: alles is bestelbaar als het op voorraad is)
  MAX_ONBEKEND: 10,                // maximaal aantal per artikel als de exacte voorraad niet gekend is (meer? offerte)
  MAX_REGELS: 40,
  MAX_AANTAL: 99
};
