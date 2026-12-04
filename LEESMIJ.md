# Torisport webshop: online zetten (±45 minuten)

Alles draait gratis op **GitHub** (bestanden) en **Cloudflare Pages** (website + betaalfunctie). Betaling via je bestaande **Mollie**-account.

## 1. GitHub
1. Maak een nieuwe repository `torisport-shop` (mag privé) en upload ALLE bestanden uit deze map, inclusief de mappen `functions` en `.github`.
2. Settings → Actions → General → Workflow permissions → **Read and write**.
3. Actions → "Update producten" → **Run workflow**. Controleer in het log dat er producten per categorie gevonden zijn.
   (`fetch_products.py` staat op tennispro.nl; pas SHOP aan voor .fr als je dat wil.)

## 2. Cloudflare Pages
1. Maak een gratis account op cloudflare.com → Workers & Pages → Create → Pages → **Connect to Git** → kies `torisport-shop`.
2. Build command: leeg laten. Build output directory: `/` (of leeg). Opslaan en deployen.
3. **KV-opslag** voor bestellingen: Workers & Pages → KV → Create namespace `torisport-orders`.
   Daarna bij je Pages-project: Settings → Functions → **KV namespace bindings** → Variable name `ORDERS` → kies `torisport-orders`.
4. Settings → Environment variables (Production), kies bij sleutels "Encrypt":
   - `MOLLIE_API_KEY` = je Mollie-sleutel. **Begin met de test-sleutel (`test_...`).**
   - `SENDER_TOKEN` = API-token van Sender, `SENDER_VAN` = geverifieerd afzenderadres (bv. info@torisport.be)
   - `MAIL_NAAR` = het adres waar nieuwe bestellingen binnenkomen
   - Sender-groepen (zie punt "Sender" hieronder): `SENDER_GROEP_KLANTEN`, `SENDER_GROEP_NIEUWSBRIEF`, `SENDER_GROEP_BESTELD` (de id's van de groepen)
   - (optioneel) `PRODUCTS_URL` = `https://raw.githubusercontent.com/<jouw-gebruiker>/torisport-shop/main/products.json`
     Gebruik dit als Cloudflare te veel nieuwe builds meldt (gratis: 500 per maand). Zet dan ook in index.html bij `JSON_URL` hetzelfde adres.
5. Deploy opnieuw (Deployments → Retry) zodat de instellingen actief worden.

## Sender (e-mails en automatisatie)
- Alle mails (aanmeldlink, bestelling voor jou, bevestiging voor de klant) vertrekken via de **Sender**-API. Zonder `SENDER_TOKEN` en `SENDER_VAN` kan niemand aanmelden en dus ook niet bestellen.
- In Sender maak je drie groepen (Subscribers → Groups) en zet je hun id's in Cloudflare:
  1. **Klanten** (`SENDER_GROEP_KLANTEN`): iedereen die zich aanmeldt.
  2. **Nieuwsbrief** (`SENDER_GROEP_NIEUWSBRIEF`): alleen wie het vakje "Hou me op de hoogte" aanvinkt. Gebruik enkel deze groep voor reclame.
  3. **Besteld** (`SENDER_GROEP_BESTELD`): iedereen komt hier in zodra een betaling gelukt is. Hang in Sender (Automations) een automatisatie aan deze groep, bv. een bedankmail of een vraag om een beoordeling na enkele dagen.
- Een nieuwe klant komt bij het eerste aanmelden in Sender. Mislukt dat, dan loopt de bestelling gewoon door.

## Aanmelden
Klanten meld je aan met hun e-mailadres: ze krijgen een link (15 minuten geldig, één keer bruikbaar). Een wachtwoord bestaat niet. Aanmelden blijft 30 dagen geldig op hetzelfde toestel. Zonder aanmelding kan wel gebladerd en een winkelmand gevuld worden, maar niet betaald. Bij de eerste bestelling worden naam en adres bewaard voor de volgende keer.
Heb je liever dat enkel goedgekeurde bedrijven kunnen bestellen? Dat kan ik toevoegen (een goedkeuring per klant).

## Voorraad en hoeveelheden
- Alle artikelen met een prijs zijn bestelbaar als ze op voorraad zijn, ook machines.
- Het maximum per bestelling is het aantal op voorraad. De voorraad lezen we uit de productpagina van tennispro ("Nog maar 2 op voorraad"). Staat er geen aantal op de pagina, dan geldt een standaardmaximum van 10 (`MAX_ONBEKEND` in `functions/_instellingen.js`, en dezelfde waarde in `index.html` bij CFG). Wil een klant meer, dan vraagt hij een offerte.
- Controleer na de eerste run in het log van "Update producten" bij enkele artikelen met weinig voorraad of het aantal correct gelezen wordt. Zo niet: stuur me de tekst uit de paginabron en ik pas het aan.
- De voorraad wordt elk uur vernieuwd. Twee klanten kunnen dus kort na elkaar hetzelfde laatste stuk bestellen. Controleer daarom in ISCA of het artikel effectief beschikbaar is voor je de bestelling doorgeeft.

## 3. Instellingen van de winkel
Open `functions/_instellingen.js`: BTW-percentage, verzendkosten, gratis verzending vanaf, marge, en welke categorieën enkel op offerte zijn (nu geen: alles met voorraad is bestelbaar). **Deze waarden zijn voorlopig. Pas ze aan naar wat het centraal magazijn rekent.**

## 4. Testen met Mollie-testsleutel
Bestel iets, betaal in de Mollie-testomgeving, controleer: je krijgt de mail "Nieuwe betaalde bestelling" met artikelen, Ref/SKU en leveradres, de klant krijgt een bevestiging, en `bedankt.html` toont "Bedankt".
Pas daarna zet je bij `MOLLIE_API_KEY` de **live**-sleutel (`live_...`).

## 5. Domein
Cloudflare Pages → Custom domains → `www.torisport.be`. Volg de DNS-stappen. Houd je mail (info@torisport.be) ongewijzigd.

## 6. Nog te doen door jou
- **Algemene voorwaarden en privacyverklaring**: vervang `voorwaarden.html`. Laat ze nakijken (retour, levering, herroeping, bedrijfsgegevens).
- Controleer BTW-behandeling voor bedrijven en buitenlandse klanten met je boekhouder.
- Bestelling doorgeven in ISCA: gebruik de mail (Ref/SKU en leveradres staan erin).

## Zo werkt het
Klant meldt zich aan → kiest artikelen → winkelmand → de server rekent zelf prijs, verzending en BTW uit (de browser kan geen prijzen wijzigen) → betaling bij Mollie → Mollie meldt "betaald" → jij en de klant krijgen een mail. Bestellingen worden 12 maanden in Cloudflare KV bewaard.
