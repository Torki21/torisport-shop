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

## Nieuw: factuuradres, BTW verlegd en bevestiging na ISCA

- **Factuuradres**: de klant vinkt "Factuuradres is anders dan het leveradres" aan en vult het in. Het staat in jouw mail en wordt onthouden voor de volgende bestelling.
- **BTW verlegd**: bij levering naar Nederland met een geldig BTW-nummer (gecontroleerd via VIES) rekent de shop 0% BTW aan en toont dat meteen in het totaal. Is VIES onbereikbaar of het nummer ongeldig, dan geldt 21%. Laat dit nakijken door je boekhouder en bewaar het bewijs van verzending. Landen staan in `functions/_instellingen.js` (`LANDEN`).
- **Bevestiging na ISCA**: in de mail "Nieuwe betaalde bestelling" staat een knop "Bevestiging voor de klant". Op die pagina vink je aan of de klant een bevestigingsmail krijgt (met eventueel een eigen bericht) en markeer je de bestelling als ingegeven in ISCA. De link bevat een geheime code: deel ze niet.
- De klant krijgt na betaling enkel "Betaling ontvangen". Wil je die ook uitzetten: `AUTO_MAIL_KLANT: false` in `_instellingen.js`.
- Te uploaden naar GitHub: map `functions/` (volledig), `index.html`, `bevestig.html`, `LEESMIJ.md`.
- Prijsweergave: klanten kiezen zelf "Excl. BTW" of "Incl. 21% BTW" (onthouden in de browser). Winkelmand en betaling blijven altijd het volledige overzicht tonen.

## Nieuwe indeling (december)
- Terreinmateriaal: "Borstels & sleepnetten" (met veegnetten, trekkers), Medailles & prijzen (nu bij Trainersmateriaal).
- Trainersmateriaal: Ballenmanden & trolleys, Ballenrappers & ballenvangers, Kegels/pionnen/hoepels, Ladders & coördinatie, Minitennis, Radars, Opwarming.
- Ballen: Gravel, Drukloos, Stage 1-2-3, Dozen, Kokers & bipacks, Overig.
- **Snaren** en **Accessoires** (basisgrips, overgrips, trillingsdempers, tubings, tape) zijn nu aparte categorieën.
- Ballenmachines: Ballenmachines en Onderdelen & accessoires.
- Na het uploaden: start de workflow "Update producten" handmatig. De run duurt nu 30 tot 60 minuten en haalt tot 1600 extra artikelen uit de sitemap op (machines en ballenmanden eerst). De workflow draait voortaan om de 2 uur.
- Klik op een foto, titel of "Meer info" op een artikelkaart: detailvenster met foto's, beschrijving, varianten, voorraad en bestelknop.
- Artikeldetail toont Kenmerken, Technische gegevens (gewicht, afmetingen, inhoud, ... uit de beschrijving en titel op tennispro) en een varianten-overzicht. Reclamezinnen van tennispro worden weggelaten.

## Artikelen raadplegen en aanpassen
- `producten-overzicht.csv` (in de repo, elke run vernieuwd): alle artikelen in de shop met ref, titel, categorie, prijs, voorraad, kenmerken, specificaties en beschrijving. Open in Excel om te raadplegen.
- `aanpassingen.csv`: jouw correcties. Eén rij per artikel, herkend aan de referentie (kolom `ref`, meerdere refs met komma). Een lege cel betekent "laat zoals het is". Kolommen: titel, beschrijving, kenmerken (gescheiden met |), specificaties (Label=waarde gescheiden met |), categorie, sub, foto (URL), verbergen (ja). Bij de volgende run worden ze toegepast; ze blijven gelden bij elke nieuwe run.
- Prijzen en voorraad blijven altijd die van tennispro.

## Live controle bij het afrekenen
Voor het totaal getoond wordt en voor de betaling start, vraagt de shop rechtstreeks bij tennispro na of elk artikel in de winkelmand nog leverbaar is (en of de prijs nog klopt). Is een artikel net uitverkocht, dan krijgt de klant een melding en wordt er niets aangerekend. Lukt de controle niet (tennispro traag of geblokkeerd), dan gelden de gegevens uit products.json. Bestanden: `functions/_live.js`, `functions/api/bestel.js`.
- aanpassingen.csv heeft ook kolommen `kenmerken+`, `kenmerken-`, `specificaties+`, `specificaties-` om er één toe te voegen of weg te halen zonder de rest te herschrijven.

## Prijzen en kortingen (prijsregels.json)
- De prijzen op tennispro zijn INCLUSIEF BTW. De shop gebruikt als basis de adviesprijs (de doorgestreepte prijs, als die hoger is dan de tennispro-prijs; anders de tennispro-prijs) en rekent die zelf om naar excl. BTW.
- `prijsregels.json` (in de hoofdmap van de repo): `marge` en `kortingen`. Per korting: `label`, `percent`, `actief` (true/false), optioneel `van` en `tot` (jjjj-mm-dd) en filters `categorie`, `sub`, `merk`, `refs`. Alles wat je invult moet kloppen; bij meerdere kortingen geldt de hoogste.
- Een actieve korting toont de oude prijs doorgestreept, het percentage en het label, en geldt ook in de winkelmand en bij de betaling.
- Een wijziging in dit bestand staat live zodra Cloudflare klaar is met bouwen (1 à 2 minuten), zonder dat de productrun hoeft te draaien.
- `producten-overzicht.csv` bevat adviesprijs_incl, tennispro_prijs_incl en prijs_excl_btw, zodat je alles kan nakijken.

## Beheer op de website (beheer.html)
- Ga naar `www.torisport.be/beheer.html` (nu: `torisport-shop.pages.dev/beheer.html`) en meld je aan met je e-mailadres. Enkel beheerders komen binnen: standaard het adres in `MAIL_NAAR`, of extra adressen in de Cloudflare-variabele `BEHEER_EMAILS` (gescheiden met komma). Na een wijziging van een variabele: Retry deployment.
- Tab **Kortingen en marge**: kortingen aan/uit zetten, percentage, categorie, subcategorie, merk, referenties en periode. Klik op **Bewaren**: staat meteen live (ook in winkelmand en betaling).
- Tab **Artikelen**: zoeken, klik een artikel en pas titel, omschrijving, kenmerken, technische gegevens en categorie aan, of verberg het. Enkel wat je wijzigt wordt bewaard; de rest blijft meebewegen met tennispro. "Terug naar origineel" wist je aanpassingen.
- Alles wordt bewaard in Cloudflare (KV), niet in GitHub: geen nieuwe site-bouw nodig en onafhankelijk van de productrun. `prijsregels.json` en `aanpassingen.csv` blijven bestaan als basis; wat je op de website bewaart gaat voor.

## Omschrijving of technische gegevens
- In het beheer (tab Kortingen en marge) kies je of de omschrijving getoond wordt: enkel als er geen technische gegevens zijn (standaard), nooit, of altijd. Een omschrijving die je zelf schrijft, wordt altijd getoond.
- Technische gegevens ("- Gewicht: 19 kg", opsommingen, tabellen en kopjes in hoofdletters zoals GARANTIE) worden uit de tennispro-tekst gehaald. Ze zijn ook doorzoekbaar via de zoekbalk van de shop.

## Klantgroepen (clubs, trainers, partners)
- In het beheer, tab **Klantgroepen**: maak een groep (bv. Clubs) en geef e-mailadressen en/of domeinen (bv. tcdorp.be). Iedereen met dat adres of domein hoort erbij.
- In de tab **Kortingen** kies je per korting bij "Geldt voor" iedereen of één groep. Bij meerdere kortingen geldt voor een klant de hoogste.
- De klant moet aangemeld zijn om zijn prijzen te zien. Na het aanmelden verschijnt een melding "Je bent aangemeld als Clubs…" en gelden de prijzen overal: in de lijst, het detail, de winkelmand en bij de betaling (berekend op de server).
- In de mail aan jou staat de klantgroep bij de klantgegevens. De ledenlijsten zijn niet openbaar zichtbaar.

## Partnerpagina (club, trainer, bespanner)
- `partner.html` is de pagina waar clubs, trainers en bespanners een aanvraag indienen. Ze is bereikbaar via de knoppen op de homepage, de footer en het mobiele menu (`partner.html#club`, `#trainer`, `#bespanner`).
- De aanvraag komt in je beheer onder de tab **Partneraanvragen** en je krijgt een mail op MAIL_NAAR. De aanvrager krijgt een bevestiging.
- **Goedkeuren in groep** zet het e-mailadres in de gekozen klantgroep (Clubs, Trainers of Bespanners, wordt aangemaakt indien nodig) en mailt de aanvrager. Maak daarna bij Kortingen een korting die enkel voor die groep geldt.
- Er worden geen kortingspercentages op de pagina getoond; die bepaal jij zelf in het beheer.

### Vragenlijst en voorstel
- Het formulier op `partner.html` is kort (type, naam, club of bedrijf, e-mail, opmerking).
- De aanvrager krijgt direct een mail met vragen op maat van zijn type en een persoonlijke link naar `vragenlijst.html` (antwoorden per mail kan ook, die zie je dan in je mailbox).
- Online antwoorden komen gestructureerd in het beheer (Partneraanvragen) met een **voorstel** (goedkeuren, bekijken of twijfel) en de reden per punt. Dat voorstel is enkel voor jou zichtbaar, de aanvrager ziet het nooit.
- De regels staan in `functions/_partner.js` (functie `beoordeel`): score 5 of meer = goedkeuren, 3 tot 4 = bekijken, lager = twijfel. Pas de drempels aan als je andere criteria wil.
- Optie "automatisch goedkeuren" (standaard uit) staat bovenaan de tab. Aan = bij voorstel "goedkeuren" komt de aanvrager meteen in de groep en krijgt hij de welkomstmail.

## Voorraadmelding ("Verwittig mij")
- Bij een variant die niet op voorraad is verschijnt een blokje met invulveld en de knop "Verwittig mij" (op de kaart en in het artikeldetail). De klant laat zijn e-mailadres achter.
- De workflow `.github/workflows/voorraadmelding.yml` roept om de 2 uur `/api/voorraad-check` aan. Die controleert live bij tennispro en mailt de ingeschreven adressen eenmalig zodra de variant beschikbaar is. Meldingen verlopen na 90 dagen.
- Instellen (eenmalig): kies zelf een lang geheim woord. Zet het als **GitHub Secret** `CRON_KEY` en als **Cloudflare variabele (type Secret)** `CRON_KEY`. Zet ook een GitHub Secret `SHOP_URL` met het adres van de shop, bv. `https://torisport-shop.pages.dev` (later `https://www.torisport.be`), zonder slash op het einde.

## Wettelijke zaken (voorwaarden, privacy, herroeping)
- **Bedrijfsgegevens:** pas ze aan in `bedrijf.js` (één plaats). Footer, juridische pagina's en e-mails nemen ze over. De KBO-gegevens zijn een voorstel: controleer ze. Vul zeker je **telefoonnummer** in.
- Pagina's: `voorwaarden.html`, `herroeping.html` (met Europees modelformulier), `privacy.html`, `cookies.html`. Wijzig je iets aan `bedrijf.js`, dan werken de pagina's meteen mee.
- Afrekenen: de knop heet "Bestellen en betalen", er is een overzicht van de artikelen en het totaal vóór de betaling, de klant kiest particulier of professioneel, en moet akkoord gaan met voorwaarden en privacyverklaring (niet vooraf aangevinkt). Het akkoord, de versie en het klanttype worden bij de bestelling bewaard.
- Bevestigingsmails bevatten de bedrijfsgegevens, links naar de voorwaarden en een tekst over het herroepingsrecht (voor consument of professioneel).
- Laat de teksten nakijken door een jurist of je beroepsfederatie voor je live gaat.

**Let op bij het nieuwe e-mailadres (webshop@torisport.be):** zet ook de Cloudflare-variabele `MAIL_NAAR` op dit adres als je de bestelmails daar wil ontvangen, en gebruik het (of een ander geverifieerd adres) als `SENDER_VAN` in Sender. Het beheer is toegankelijk voor `BEHEER_EMAILS`, of anders voor `MAIL_NAAR`: stel dus `BEHEER_EMAILS` in als je met een ander adres wil aanmelden.

## Spaarpunten
- Beheer, tab **Spaarpunten**: aan/uit, waarde per punt (eurocent), maximaal in te wisselen % per bestelling, minimum, wachttijd (bruikbaar na X dagen, bv. de retourperiode), vervaltermijn en geen punten op artikelen met korting.
- Regels: punten per bestede euro (excl. BTW) per categorie en eventueel per klantgroep (bv. Bespanners krijgen op Snaren meer). Bij meerdere regels telt de hoogste. Bij elke regel staat de kost als % van de omzet.
- De klant ziet het saldo en de historiek in "Mijn account", ziet bij het afrekenen hoeveel hij spaart en kan punten inwisselen. De puntenkorting staat in de bestelmail aan jou, zodat je ze in ISCA kan verwerken.
- Punten worden toegekend na betaling en zijn pas bruikbaar na de wachttijd. Mislukt de betaling, dan komen ingewisselde punten terug vrij.
- Saldo van een klant bekijken of corrigeren (bv. na een retour): beheer, Spaarpunten, onderaan.

## Retouren en tegoed
- Een aangemelde klant opent **Mijn account, Mijn bestellingen en retour**, kiest een bestelling, vinkt de artikelen (en aantallen) aan, geeft een reden en kiest **terugbetaling** of **tegoed**. Professionele klanten en bestellingen ouder dan 30 dagen (instelbaar in `bedrijf.js`, `RETOUR.dagen`) kunnen dit niet online.
- Jij krijgt een mail en vindt de aanvraag in het beheer, tab **Retouren**. Stappen: **Goedkeuren** (de klant krijgt het retouradres, en je retourlabel-link als je die invult in `bedrijf.js`, `RETOUR.labelUrl`), en na ontvangst van het pakket **Terugbetalen** of **Tegoed toekennen**. Het bedrag wordt voorgesteld (artikelen incl. BTW, verzending enkel bij een volledige retour, puntenkorting verrekend) en je kan het aanpassen.
- Terugbetaling gebeurt automatisch via Mollie (zelfde betaalmethode). Tegoed staat in het account van de klant en wordt bij een volgende bestelling automatisch afgetrokken (minstens 1 euro blijft via Mollie te betalen). Je krijgt telkens een herinnering om een creditnota in ISCA te maken.
- Spaarpunten van de geretourneerde artikelen worden automatisch ingetrokken en ingewisselde punten teruggegeven.

## Categorieën volledig (collecties van tennispro volgen)
Het script leest nu ook de collecties van tennispro zelf uit (bv. "Mandjes voor tennisballen", "Ballenmachines", "Bespanmachines")
en deelt alle artikelen daarin in, ook artikelen die niet in de gewone productlijst staan. Onderaan `niet-ingedeeld.txt`
staat onder "=== COLLECTIES ===" per collectie hoeveel artikelen gevonden zijn en waar ze terechtkomen. Collecties die we niet
gebruiken staan er als "niet gebruikt" bij: ontbreekt er een categorie op de site, kijk daar eerst.
Bespanmachines heeft de subcategorieën "Manuele bespanmachines", "Elektronische bespanmachines" en "Accessoires & onderdelen". Een machine is elektronisch als de naam elektronisch/elektrisch bevat, anders manueel (aan te passen in aanpassingen.csv, kolommen categorie en sub).
Een collectie toevoegen: zet in `fetch_products.py` bij `COLLECTIE_REGELS` een regel met een woord uit de collectienaam.

## Retourbon
Bij het goedkeuren van een retour krijgt de klant een mail met een knop "Retourbon afdrukken" (persoonlijke link, zonder aanmelden).
De bon toont het retournummer groot, het retouradres, de artikelen en de afhandeling. Zo herken je het pakket meteen.
In het beheer (tab Retouren) zoek je op retournummer, bestelnummer, naam of e-mail. De verzendkosten van het terugsturen zijn voor de klant
(instelling `retourkosten` in `bedrijf.js`).

## Filteren op dikte en kleur (snaren)
Bij Snaren verschijnen de keuzelijsten "Alle diktes" en "Alle kleuren" naast het merk. Het script haalt ze uit de opties van het artikel
(Dikte/Gauge/Diameter en Kleur/Color); ontbreken die, dan uit de titel (bv. "1.25 mm", "zwart"). Ze verschijnen pas na een run van "Update producten".
Verder: tennisballen komen niet meer in Trainersmateriaal terecht ("Championship" bevatte het woord "pion").

## Barcode, scannen en ontvangstcontrole
- De retourbon heeft een barcode (Code 128) van het retournummer.
- Beheer → Retouren: klik in het veld "Scan de retourbon" (of open `beheer.html#scan`) en scan de bon met een gewone USB-barcodescanner
  (die werkt als toetsenbord en drukt zelf op Enter). Je kan ook het retournummer of bestelnummer typen.
- Het scherm toont de klant, de bestelling en de artikelen. Per artikel vul je in: ontvangen aantal, staat (in orde, geopend of gebruikt,
  beschadigd, onvolledig, niet verkoopbaar), waardevermindering % en een opmerking. Verder: conform de voorwaarden ja/nee, een opmerking voor de klant en foto's.
- Het bedrag past zich aan. Daarna: "Controle opslaan", "Opslaan en klant mailen" (de klant krijgt het resultaat van de controle),
  "Terugbetalen via Mollie" of "Tegoed toekennen". Je kan de afhandeling hier ook nog wijzigen (terugbetaling of tegoed).
- Foto's zijn enkel zichtbaar voor jou (beheer) en worden maximaal 8 per retour bewaard.

## Accessoires volledig, kleur en verpakking
- De subcollecties van tennispro (Overgrips, Grips, Trillingsdempers, Beschermstrips, Tubings, Gripvergroters, ...) worden nu gevolgd.
  Basisgrips krijgen hun eigen subcategorie. Losse labels van tennispro tellen bij accessoires niet meer mee (anders kwam alles bij 'tubings').
- Nieuwe keuzelijsten naast het merk: **Kleur** en **Verpakking** (bv. 3 of 12 stuks), net als op tennispro. Ze verschijnen enkel als er keuze is.
- Onderaan `niet-ingedeeld.txt` staat een lijst "INDELING ACCESSOIRES" (subcategorie | titel | labels) om de indeling na te kijken.

## Alle groepen: collecties en filters
De collecties van tennispro worden gevolgd voor Terreinmateriaal (netten, lijnen, borstels, scoreborden, stoelen, medailles), Trainersmateriaal
(manden, ophalers, kegels, ladders, minitennis, radars), Ballen, Snaren, Accessoires, Ballenmachines en Bespanmachines. Een algemene collectie
(bv. "Tennisballen" of "Tennissnaren") vult enkel aan wat ontbreekt; een specifieke collectie (bv. "Overgrips") bepaalt de subcategorie.
De filters Merk, Kleur, Verpakking en Dikte verschijnen in elke categorie waar de artikelen die gegevens hebben.

## Ballen: verpakking en kleur
Bij Ballen is er nu ook een keuzelijst **Verpakking** (bv. "Koker van 4 ballen", "Doos: 18 kokers van 4") en voor stagebalen een **Kleur** (rood, oranje, groen) als die in de naam of opties staat.
De subcategorieën (Gravel, Drukloos, Stage 1-2-3, Dozen, Kokers & bipacks) blijven als knoppen boven de lijst.

## Merk Torisport / Tennispro
Eigen-label artikelen van tennispro in Terreinmateriaal en Trainersmateriaal tonen als merk **Torisport**. Snaren, Ballen en Accessoires (grips, overgrips, dempers…) blijven **Tennispro**, net als artikelen waarbij de naam op de foto staat (handdoeken, kledij, tassen…; woordenlijst `MERK_BLIJFT_WOORDEN` in fetch_products.py).
Per artikel aanpassen: in het beheer (Artikelen → veld "Merk") of in `aanpassingen.csv` met kolom `merk`.

## Afhalen in de winkel + winkelmand
- Klant kiest bij het afrekenen "Afhalen in de winkel": geen verzendkost, geen leveradres nodig, BTW 21%.
- Jij krijgt de gewone bestelmail (met kader "AFHALEN IN DE WINKEL"). De knop daarin opent de bevestigingspagina met een extra blok: **Klaar voor afhaling: klant mailen** (met eigen bericht) en **Markeer als afgehaald**.
- Openingsuren/afhaalinfo: `afhaalUren` en `afhaalInfo` in `bedrijf.js`, en dezelfde waarden in `CFG` bovenaan `index.html` (AFHAAL_UREN...). Afhalen uitzetten: `afhalen: false` in `bedrijf.js` én `AFHALEN: false` in `index.html`.
- Korte levertermijn in de winkelmand: `leverKort` (bedrijf.js) en `LEVER_KORT` (index.html).
- Winkelmand: vlieg-animatie, teller, bevestigingskaartje, regeltotalen, voorraadmelding, "nog € X tot gratis verzending".

## Website-instellingen (beheer)
Beheer → tabblad **Website-instellingen**: verzendkost, gratis vanaf (excl. of incl. BTW), toeslag per stuk voor zware artikelen (per categorie, subcategorie of artikel), afhalen (aan/uit, uren, info), levertermijn in de winkelmand en standaard prijsweergave (excl./incl. BTW). Wijzigingen werken meteen, zonder upload. Winkelmand en totalen volgen de excl./incl.-keuze van de klant. De waarden in `_instellingen.js` en `bedrijf.js` zijn enkel de startwaarden zolang je in het beheer nog niets bewaarde.

## Cadeaubonnen en kortingscodes

**Cadeaubon (eigen Torisport-bon)**
- Klanten kopen via "Cadeaubon" in het menu een bon van vaste bedragen (standaard 25 tot 200 euro, stap 25). Na betaling krijgt de ontvanger (of de koper) een mail met code en afdrukbare bon (`bon.html`, met barcode).
- Bedragen en geldigheid (standaard 24 maanden) stel je in bij Beheer > Website-instellingen > Cadeaubon.
- Fysieke bon voor in de winkel: Beheer > Cadeaubonnen en codes > bedrag kiezen > "Bon aanmaken" > afdrukken. Daar zoek je ook een bon op, boek je saldo af (winkelaankoop) of tel je bij.
- In de winkelmand vult de klant de code in bij "Cadeaubon of kortingscode". Saldo wordt verrekend, rest via Mollie. Dekt de bon alles, dan is er geen Mollie-betaling nodig.
- Een bon is niet inruilbaar voor geld en niet retourneerbaar. Tennispro's eigen cadeaukaart wordt automatisch verborgen.
- Laat de BTW-behandeling (hier: 21% bij verkoop) nakijken door je boekhouder.

**Kortingscodes**
- Beheer > Cadeaubonnen en codes > Kortingscodes: percentage of vast bedrag, beperkt tot categorie, subcategorie, merk, klantgroep of artikelen, met periode, minimumbedrag, maximaal gebruik (totaal en per klant).
- Standaard: 1 code per bestelling, niet op artikelen die al afgeprijsd zijn, niet te combineren met spaarpunten (per code aan te passen). Een cadeaubon is altijd combineerbaar.
- Automatische kortingen voor groepen/periodes blijven in het tabblad "Kortingen".

**Retour bij een bestelling die (deels) met cadeaubon betaald is**
- Bij "Terugbetalen" verdeelt het systeem het bedrag automatisch: eerst via Mollie (maximaal wat Mollie echt ontving), de rest komt terug op dezelfde cadeaubon. Die bon wordt opnieuw 24 maanden geldig (instelbaar bij Website-instellingen).
- Je ziet de verdeling vooraf op het retourscherm ("Verdeling: ...") en de klant krijgt een mail met uitleg.
- Maak in ISCA de creditnota en let op de cadeaubon-boeking.

**Layout cadeaubon**
- Donkergroene kaart met logo, bedrag, code, barcode en geldig-tot-datum; daaronder "Voor", "Van" en boodschap. Digitaal: klant vult Voor/Van/Boodschap in bij het kopen. In de winkel: vul ze in bij Beheer > Cadeaubonnen en codes, of laat ze leeg.
- Op de afdrukpagina (`bon.html`) staat het vakje "Schrijfruimte toevoegen": lege velden worden schrijflijnen om met pen in te vullen. Voor winkelbonnen staat dit standaard aan. Digitale klanten kunnen het ook aanvinken voor het afdrukken.

## Foute vertalingen verbeteren
Tennispro vertaalt machinaal, dus soms staat er een verkeerd woord (bv. "Snarenspanner" voor een lijnspanner). Voeg een regel toe in `vertalingen.csv` (kolommen `fout;juist`, een per lijn). Bij de volgende productupdate wordt het woord overal vervangen (titel, beschrijving, kenmerken). Voor één artikel kun je ook in Beheer > Artikelen de titel aanpassen.

## Snarenhulp (snarenhulp.html)
- Spelers beantwoorden 6 vragen en krijgen 3 snaren met uitleg ("meer gericht op comfort en kracht"). Bespanners vergelijken snaren met voor- en nadelen (tabblad "Ik ben bespanner", ook via `snarenhulp.html#bespanner`).
- De cijfers (controle, kracht, comfort, spin, duurzaamheid) komen uit het soort snaar en de dikte. Pas ze per snaar aan in `snarenprofielen.csv` (kolommen `ref;controle;kracht;comfort;spin;duurzaamheid;voordelen;nadelen`, cijfers 1 tot 5, voor- en nadelen gescheiden met `|`). Lege cellen = standaardwaarde. Wordt toegepast bij de volgende productupdate.
- Bespanners met partneraccount krijgen hun partnerprijzen in de webshop zelf (klantgroep met korting in Beheer > Kortingen).
- De profielbalken en voor- en nadelen staan ook op de detailpagina van elke snaar, met een knop naar de Snarenhulp; op Snaren staat een banner en elke tegel heeft de link "Hulp bij je keuze". De gedeelde logica staat in `snaren-profiel.js`.

## Keuzehulp (keuzehulp.html)
Pagina met tabs: Grips en overgrips (met technische eigenschappen per artikel: soort, aanvoelen, materiaal, dikte, lengte, per verpakking, kleuren + alle specificaties), Tennisballen (stage 1/2/3, drukloos, gravel) Ballenmachines (lijst `MACH`) en Bespanmachines (lijst `BESP`, CB-3, CB-10, CB-10 Pro, CB-14 Pro, CB-20, CB-26), beide in het script van keuzehulp.html. Menu-item "Keuzehulp" staat naast Snarenhulp. De eigenschappen worden afgeleid uit titel en specificaties van het artikel; ontbreekt iets, dan wordt de regel weggelaten.

### Keuzehulp aan- en uitzetten
Beheer > Website-instellingen > "Keuzehulp": vinkjes voor Snarenhulp, grips en overgrips, tennisballen, ballenmachines en bespanmachines. Uitgezet = weg uit het menu, de tegels en de artikelpagina's, en het tabblad verdwijnt op keuzehulp.html. Het menu-item "Keuzehulp" verdwijnt automatisch als alle vier de tabs uit staan. Opslaan met "Opslaan" onderaan de instellingen.

## Retourkosten en terugbetaling (verzendkosten)
Herroeping.html en voorwaarden.html bevatten de tekst over retourkosten (voor rekening van de klant), volledige retour (standaardverzending wordt terugbetaald), gedeeltelijke retour (verzending niet) en gratis verzending onder de drempel. Het voorgestelde bedrag in Beheer > Retouren volgt dezelfde regels (`verzendRetour` in functions/_retour.js) en toont er een regel "Verzendkosten: …" bij. Je kan het bedrag altijd nog zelf aanpassen. Nieuwe bestellingen bewaren de standaardverzendkost (`verzending_std_cent`); oudere bestellingen gebruiken de huidige standaardprijs.

## Tegoeden (Beheer > Tegoeden)
Overzicht van alle tegoeden uit retouren: openstaand, totaal toegekend, opgenomen en in behandeling (bestelling nog niet betaald), grafiek per maand (laatste 12), lijst per klant met alle bewegingen (klik op een klant), zoeken, filter "enkel met openstaand tegoed" en CSV-export. Het openstaande bedrag houdt al rekening met tegoed dat in een nog niet betaalde bestelling zit.

## Statistieken (Beheer > Statistieken)
Nieuw bestand: `beheer-statistiek.js` (mee uploaden). Overzicht met samenvatting in gewone taal, kerncijfers met vergelijking met de vorige periode, omzetgrafiek, verdeling per categorie, merk, klanttype, land, betaalmethode, kortingscode, weekdag en uur, retouren (redenen en meest geretourneerde artikelen), artikelentabel, klantentabel (klik voor de bestellingen) en CSV-export. Elke betaalde bestelling komt automatisch in een register dat NIET vervalt (de bestellingen zelf verdwijnen na 1 jaar). Eerste keer: klik op "Bestaande bestellingen toevoegen" om de bestellingen die al in de shop staan in te lezen. Cadeaubonverkoop staat apart en telt niet mee in de artikelcijfers. Aankoopprijzen/marge zitten niet in het register.
In Statistieken staat ook het blok "Transport en verzendkosten": aantal zendingen, betaald versus gratis, aangerekende verzendkosten en toeslagen, zendingen per land, en (na invullen van je gemiddelde kost per zending) het resultaat van de verzending. De ingevulde kost wordt in je browser onthouden. Toeslagen worden pas getoond voor bestellingen die na deze update betaald werden.

## Rackets
- Nieuwe categorie **Rackets** (onderverdeeld per merk), met filters Speler (volwassenen/junior), Niveau, Type (power/spin/veelzijdigheid/controle), Gewicht en Kopgrootte. In de lijst staat per racket gewicht, kopgrootte, snarenpatroon en balans; in het artikel een overzicht met alle technische kenmerken (gewicht, kopgrootte, balans, lengte, snarenpatroon, stijfheid RA, swingweight, profiel, materiaal, originele grip, bespannen of niet) en een uitleg "Wat betekenen deze cijfers?".
- De gegevens komen uit de beschrijving van tennispro. Ontbreekt iets bij een model, dan wordt het niet getoond. Aanvullen kan in aanpassingen.csv (kolom `specificaties`, bv. `Swingweight=315|Niveau=Gevorderd`). Na de run staat onderaan niet-ingedeeld.txt het kopje "=== RACKETS ===" met hoeveel rackets en welke gegevens ontbreken.
- **Testrackets en tweedehandsrackets** staan wel in products.json maar zijn verborgen. Aanzetten: Beheer > Website-instellingen > Rackets.
- Collecties: `tennisrackets` en `rackets` worden altijd opgehaald, en alle collecties met "racket" in de naam (bv. Adult rackets, Junior rackets, merk-rackets).
- Na het uploaden de workflow "Update producten" starten om de rackets binnen te halen.


## Juniorrackets
Bij juniorrackets toont de winkel ook de juniormaat (19, 21, 23, 25 of 26 inch), de lengte van het racket in cm, de leeftijd en de lengte van het kind. Staat dit in de Tennispro-tekst, dan wordt dat overgenomen; anders wordt een richtlijn per maat getoond en dat staat er dan bij ('richtlijn').


## Indeling op titel
Na de collecties controleert de update elk artikel op de titel: een titel met 'snaar', 'snaren', 'overgrip' enz. wint van een verkeerd label of collectie. Wat verplaatst werd, staat in niet-ingedeeld.txt onder '=== COLLECTIES ==='.


## Ballenmanden en ballenrappers
- Ballenmanden & trolleys: om ballen te bewaren en te vervoeren (mand, trolley, kar).
- Ballenrappers & ballenvangers: om ballen van de grond op te rapen (rapper, ophaler, buis, ballenvanger).
De titel bepaalt de plek; ballen in een pack, zakje of emmer horen bij Ballen.

- Ballen heeft ook een subcategorie Jumboballen (grote promotieballen).

- Onderdelen van het racketframe (bruggen, grommets, tubings, joncs, bumpers) horen bij Accessoires > Tubings, grommets & bumpers en niet bij Snaren. In niet-ingedeeld.txt staat een lijst "Snaren zonder dikte" om de rest te controleren.

- Boeken, schriften, kalenders en tijdschriften komen niet op de site.

## Categorieën blijven staan
Tijdens het scrollen blijven de categorieën en subcategorieën (één regel, zijwaarts te schuiven) onder de kop staan. Een knop "Filters en sorteren" brengt je terug naar de filters.

## Leesbaarheid
De site staat vast op het lichte Torisport-thema (een telefoon in donkere modus maakt de kleuren dus niet meer donker). Uitgeschakelde knoppen ("Niet op voorraad"), randen en kleine grijze tekst hebben meer contrast.

## Tijdbudget van de update
De update stopt elke stap op tijd (extra artikelen 35 min, collecties 75 min, voorraadaantallen 105 min), zodat GitHub de run nooit afbreekt (max. 150 min) en products.json altijd wordt opgeslagen. Wat niet meer lukte, volgt in de volgende run. Een run staat nu om de 3 uur gepland.

## Aanpassingen na de eerste echte run
- Afgeknipte teksten: lange waarden worden nu op een zinseinde of woordgrens afgekort.
- Rackets: eigen omschrijving uit de technische gegevens (geen kopie van Tennispro); lange leverancierteksten worden niet meer overgenomen; "Taille" heet nu "Grip"; juniorrackets staan in de subcategorie Juniorrackets (merk filterbaar); artikelen zonder racketgegevens (gewicht, kopgrootte, snarenpatroon) blijven geen racket.
- Snaren: schaar, tester, snaargids e.d. staan bij Accessoires > Bespanaccessoires; "Spoel ... (200 Meter)" is een snaar op rol (Snaren op rol).
- Ballen: filters Stage (rood, oranje, groen) en Soort (schuim, drukloos, met druk, gravel); jumbo- en mini-tennisballen en dozen komen niet meer onder Overig.
- Basisgrips (Syntec, Cushion-Aire, leder, ...) apart van overgrips.
- Het artikel "Bespanhandleiding" heet nu "Snaargids (bespanpriem)" met uitleg.

## GitHub-minuten sparen
De gratis limiet is 2.000 minuten per maand. De automatische run staat daarom uit; start "Update producten" handmatig. Een run duurt ongeveer 75 minuten.

## Snelle update van prijs en voorraad
Workflow "Update prijs en voorraad (snel)": haalt alleen prijs en beschikbaarheid op (ongeveer 3 minuten) en past products.json aan. Handmatig te starten; automatisch (elke 3 uur) vanaf 1 januari na het weghalen van de #-tekens. De volledige update blijft nodig voor nieuwe artikelen, indeling en voorraadaantallen (1 keer per week).

## Bespanmachines (tennisbespanmachines-collectie)
Badminton/squash-labels sluiten bespanmachines en bespanonderdelen niet meer uit (enkel de titel telt). De collectie wordt gesplitst: machines (Manuele / Elektronische), machineonderdelen en opties (voet, trommel, voeding, klem) onder Bespanmachines > Accessoires & onderdelen, losse gereedschappen (schaar, tang, stringmeter, priem, beitel, boor, snaargids) onder Accessoires > Bespanaccessoires.

## Filter op reeks (Blade, Pro Staff, Pure Drive, ...)
Bij Rackets staat een extra filter "Alle reeksen". Kies je eerst een merk (bv. Wilson), dan toont de filter enkel de reeksen van dat merk (Blade, Pro Staff, Clash, ...). De reeks wordt herkend uit de titel; staat een reeks er niet bij, voeg ze toe aan RACKET_SERIES in fetch_products.py.

## Volgorde van de collecties
Bespan- en ballenmachines worden altijd eerst verwerkt, de rackets-collecties als laatste. Bij een tijdbudget worden zo nooit de machines of accessoires afgesneden. De budgetten in update.yml zijn ruim (tot ongeveer 2,5 uur): dat is enkel gratis als de repository publiek is. Bij een private repository: zet ze terug op 1200 / 2700 / 4200 en timeout 100.

## Kleding altijd weg
Artikelen met jas, vest, polo, shirt, short, broek, rok, trui, pet en dergelijke in de titel horen nooit in de webshop, ook niet als er 'ballenraper' of 'tennis' in de titel staat (bv. Lacoste jas Ballenraper Roland Garros).

## Kleurfilter
De kleur wordt gehaald uit de variantopties, anders uit de titel, anders uit de bestandsnaam van de foto (Tennispro zet daar bv. 'rose' of 'noir' in), anders uit de kleurcodes in de labels (BK = zwart, WH = wit, enz.). Zo krijgen de meeste overgrips, basisgrips, ballen en accessoires een kleur en verschijnt de filter 'Alle kleuren' bij Accessoires. Artikelen waar geen kleur uit te halen valt, blijven zonder kleur.

## Technische gegevens bij grips en overgrips
Bij Basisgrips en Overgrips toont de shop: soort, dikte (in mm als die gekend is, anders dun/standaard/dik), oppervlak (geperforeerd / semi-geperforeerd / glad), gevoel (tacky / droog / zacht), materiaal, absorptie, gewicht en voor wie het geschikt is, met een korte uitleg ('Wat betekent dit voor jou?'). Dat wordt uit de titel en beschrijving van tennispro gehaald: er wordt niets verzonnen, wat er niet in staat blijft leeg. Je kan het per artikel aanvullen via aanpassingen.csv (kolom specificaties+). In de lijst zijn er filters op oppervlak, dikte, gevoel en kleur.

## Bespanmachines: onderdelen en gereedschap
Machineonderdelen en opties (klem, trommel, voeding, voet, delrin) staan onder Bespanmachines > Accessoires & onderdelen. Losse gereedschappen (schaar, kniptang, tang, stringmeter, startklem, beitel, priem, snaargids) staan onder Accessoires > Bespanaccessoires.

## Gripprofielen (gripprofielen.csv)
Gegevens van grips die ik op de site van het merk heb nagekeken (dikte, oppervlak, gevoel, materiaal, lengte, breedte, gewicht) staan in gripprofielen.csv. Kolom 'zoek' = woorden die in de titel moeten staan (meerdere woorden met +, bv. 'pro feel+tecnifibre'). Die gegevens gaan voor op wat uit de tekst van tennispro gehaald wordt, en de bron staat in het productvenster. Je kan zelf rijen toevoegen.

## Bespanaccessoires samengevoegd
Losse bespangereedschappen (schaar, kniptang, stringmeter, startklem, priem, snaargids) staan nu samen met de machineonderdelen onder Bespanmachines > Accessoires & onderdelen. De aparte groep Accessoires > Bespanaccessoires bestaat niet meer.

## Accessoires verder onderverdeeld
Overgrips, Basisgrips, Gripvergroters, Trillingsdempers, Tubings grommets & bumpers, Beschermtape, Loodband & balancer, Markeerstiften, Sjablonen, Verzorging & onderhoud (bv. String Glide, kleefspray), Merchandise (bv. Roland Garros mok) en Overig. De groepen worden op titel bepaald (zie titel_plek in fetch_products.py).

## Kleuren gebundeld (nieuw)
Tennispro zet elke kleur als apart product online. `fetch_products.py` bundelt die nu tot 1 artikel (zelfde titel, merk, categorie en subcategorie) met een kleurkeuze. Elke variant onthoudt zijn eigen tennispro-link (`url`) en foto, zodat de live voorraadcontrole en de winkelmand blijven werken. Kleur onbekend: de variant heet "Andere kleur". Op de echte gegevens gaat het om ongeveer 340 dubbele artikelen minder.
Bestanden: `fetch_products.py` (functie `bundel_kleuren`), `index.html`, `functions/_helpers.js`, `functions/_live.js`.

## Eigen omschrijvingen (nieuw)
De omschrijving van tennispro wordt niet meer getoond. `fetch_products.py` bouwt per artikel een eigen tekst (functie `eigen_omschrijving`) uit het doel van de categorie (`SUB_DOEL`) en de gegevens van het artikel (materiaal, afmetingen, gewicht, capaciteit, kleuren). Rackets, snaren en grips hadden al een eigen tekst. Wil je voor één artikel een eigen tekst? Zet die in `aanpassingen.csv` (kolom `beschrijving`): die wint altijd.

## Namen en schrijfwijze (nieuw)
`vertalingen.csv` bevat nu ook: veegnet → sleepnet, scheidsrechterstoel → scheidsrechtersstoel, brossligne → lijnborstel, panier → mand, cone(s) → kegel(s), wendbaarheidsschaal → behendigheidsladder, ritmeschaal → ritmeladder, medailleband → medaillelint. Eenheden worden netjes geschreven (2M → 2 m, 50Cm → 50 cm, 60Cm*46Cm → 60 x 46 cm). Voeg zelf regels toe in de vorm `fout;juist`.

## Onderdelen gekoppeld aan hun artikel (nieuw)
Artikelen als "Vervangrubbers voor Super Waterschuiver" of "Uittrekhamer voor Tennis Twist Ballenmachine" tonen in het artikelvenster "Te gebruiken voor" met een link naar het hoofdartikel. Dat artikel toont omgekeerd "Onderdelen en accessoires voor dit artikel". De koppeling (`past_op` en `onderdelen`, functie `koppel_onderdelen` in `fetch_products.py`) gebeurt automatisch uit de titel ("... voor <artikel>") en alleen als de match duidelijk is.

## Racketmaat kind (racketmaat.html)
Digitale proef: de lengte van het kind invullen, een racketmaat (19 tot 27 inch) proberen en zien of de kop te hoog hangt (te klein), net bij de grond komt (ideaal) of op de grond staat met een geplooide arm (te groot). Rekenregel: hand/dop op 46,5 % van de lichaamslengte. Zit in het menu Service, als banner bij Juniorrackets en als knop in het detailvenster van een juniorracket. Aanpassen kan bovenaan in het script (HAND, TOL_BOVEN, TOL_ONDER en de lijst MATEN).

Racketmaat: jongen/meisje-figuur, voorstellen met kleur (uit titel of foto; vereist Pillow in update.yml: pip install requests pillow) en uitleg over kader en kwaliteit.

## Gripmaat en tubings bij rackets
Bij volwassen rackets staat in het detailvenster een uitklapbare uitleg met tekening over de gripmaat (meten van handlijn tot ringvinger, vingertest, rekenhulp en tabel L0 tot L5). Tubingsets worden aan het bijpassende racket gekoppeld (zelfde merk, model en versie); tubings horen niet meer onder Rackets maar onder Accessoires.

## Gripmaat-wijzer (gripmaat.html)
Interactieve pagina: de klant geeft de afstand van de onderste handlijn tot de top van de ringvinger in (schuifbalk, cm-veld of maatknoppen L0–L5) en ziet maat, tabel, doorsnede van de grip en de vingertest. De twee tekeningen zitten in het bestand zelf. Bereikbaar via Service > "Gripmaat kiezen", het hamburgermenu en de uitleg bij volwassen rackets. Grenzen staan bovenaan het script (`GRENS`, `MATEN`). Werkt na de Cloudflare-build; geen run nodig.

## Ballen: opgeruimd
De kleurfilter is verborgen bij Ballen (de stagefilter doet dat werk). De piepkleine subcategorie "Drukloos" is samengevoegd met "Overig" (drukloze trainingsballen, drukhouders, ball savers). Werkt volledig na de volgende run.

## Ballen: Drukloos, soorten, kleuren en stages
- De groep **Drukloos** bevat alle drukloze ballen (titel, tags of begin van de omschrijving met drukloos, pressureless, zonder druk, trainer, training, X Trainer; Tecnifibre XLD, Dunlop ATP drukloos, Babolat Gold Academy, Head Trainer). Stage-ballen (foam, Micro X) blijven bij Stage 1, 2 en 3; padelballen komen er niet in.
- Het filter **Alle soorten** toont altijd alle soorten met het aantal tussen haakjes (Met druk, Drukloos, Schuim, Gravel, Extra duty (hardcourt), Padel); lege soorten zijn grijs. Een bal kan meerdere soorten hebben (bv. Met druk én Extra duty).
- Het filter **Alle stages** staat enkel bij Alle ballen en Stage 1, 2 en 3; bij dozen en kokers is het weg (alle ballen zijn daar volledige ballen).
- **Kleuren** bij ballen komen uit de titel, de tags en de varianten; een stage-bal krijgt de kleur van zijn stage (rood, oranje, groen) en een gewone bal zonder kleurwoord is Geel.
- Namen: in `vertalingen.csv` staan "drukhouder voor ballen" en "Restore Tennis Ball Saver Tourna" (nu "Ballendrukhouder ...").


## Zoekmachines (SEO)
- Elk artikel heeft een eigen adres: `/artikel/<naam>`. De server (`functions/artikel/[[h]].js`) zet er titel, beschrijving, canonical, Open Graph en structured data (Product, prijs incl. BTW, voorraad) in. De webshop toont het artikel daarna zoals gewoonlijk.
- `/sitemap.xml` bevat de startpagina, de hulppagina's en alle artikelen (wordt automatisch opgebouwd uit de producten). `/robots.txt` sluit beheer, account, API en bedankpagina's uit.
- Op een `*.pages.dev`-adres staat alles op **noindex**: pas op het eigen domein (www.torisport.be) laat de shop zich indexeren.
- Na de domeinwissel: Google Search Console (domein verifiëren via een DNS-record bij Futurweb) en daar `https://www.torisport.be/sitemap.xml` indienen.
