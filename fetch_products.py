"""Haalt het assortiment op uit de Shopify-winkel van het hoofdkantoor en schrijft products.json.

Gebruik:
    python fetch_products.py            # producten ophalen
    python fetch_products.py --lijst    # alle collecties van de winkel tonen (om handles te vinden)
"""
import html
import json
import os
import re
import sys
import time
import requests

SHOP = os.environ.get("TORI_SHOP", "https://www.tennispro.nl")        # of https://www.tennispro.fr (menu en collectienamen zijn per taal verschillend)
# Prijzen op tennispro zijn INCLUSIEF BTW. Als verkoopprijs gebruiken we de adviesprijs (de doorgestreepte 'compare at'-prijs
# als die hoger is dan de tennispro-prijs, anders de tennispro-prijs zelf). Korting en marge stel je in via prijsregels.json.
BTW_FACTOR = 1.21
MARGE = 1.0                              # B2B-opslag: 1.10 = 10% bovenop de prijs van het hoofdkantoor
HEADERS = {"User-Agent": "Mozilla/5.0 (franchise-sync)"}

BESPAN_WOORDEN = ["bespanmachine", "bespanningsmachine", "bespaningsmachine", "snarenmachine", "snaarmachine", "stringmachine", "string machine", "stringer",
                  "bespantafel", "elektronische bespan", "snaarbespan", "machine à corder", "machines à corder", "stringing machine", "bespanapparaat",
                  "bespangereedschap", "bespantang", "stringing tool"]
# Woorden die zeggen dat het om een onderdeel, gereedschap of accessoire gaat (en niet om de machine zelf)
ONDERDEEL_WOORDEN = ["onderdel", "gereedschap", "klem", "tang", "ankerpunt", "adapter", "reserve", "vervang", "accessoire", "pièces", "pieces", "optie", "stringmeter", "spanningsmeter", "voet", "dubbele klem"]

# (tak, subcategorie, zoekwoorden). De zoekwoorden worden gezocht in naam + type + labels + adres van elk artikel.
# Volgorde = voorrang: een artikel krijgt de eerste tak/subcategorie die past. Ballen krijgen apart hun tak
# (zie BAL_WOORDEN), de subcategorieën van Ballen staan in REGELS.
REGELS = [
    ("Terreinmateriaal", "Borstels & sleepnetten", ["re:(?<![0-9])41081(?![0-9])", "line sweeper"]),     # onderdelen van de veegmachine, geen bespanmachine
    ("Bespanmachines", "Manuele bespanmachines", BESPAN_WOORDEN),     # splitst zelf in machines en onderdelen & gereedschap (zie deel_in)
    # Ballenmachines: eerst de onderdelen (enkel als er ook een machinenaam in staat), dan de machines zelf
    ("Ballenmachines", "Onderdelen & accessoires", ["batterij voor", "batterij-voor", "externe batterij", "externe-batterij", "klep", "uitwerpwiel", "beschermhoes", "afstandsbediening", "oplader",
                                                    "netadapter", "snellader", "korte tube", "korte-tube", "accu voor", "accu-voor",
                                                    "accu-ballenwerp", "reserve", "vervang", "wiel", "uitwerphamer", "veer voor", "veer-voor", "hamer"]),
    ("Ballenmachines", "Ballenmachines", ["ballenmachine", "ballenkanon", "balwerper", "ballenwerp", "lance-balles", "lance balles",
                                          "lanceur", "ball machine", "tutor", "ecannon", "balwerp"]),
    ("Terreinmateriaal", "Borstels & sleepnetten", ["borstel", "brosse", "sleepnet", "veegnet", "trekker", "egaliseerder"]),
    ("Terreinmateriaal", "Netten & palen", ["netten", "tennisnet", "palen", "netpaal", "tennispaal", "poteaux", "filets", "netregelaar", "slalompaal"]),
    ("Terreinmateriaal", "Lijnen", ["lijnen", "lignes", "zijlijn", "netlijn", "markeringslijn", "vloermarkering", "lijnrechter", "speziala", "lijnanker", "snarenspanner",
                                   "re:lijn(?:hamer)?(?![a-zà-ÿ])", "re:(?<![a-zà-ÿ])(?:achter|service|middel|mid|baan|zij|net)lijn"]),
    ("Terreinmateriaal", "Scoreborden", ["scorebord", "tableau"]),
    ("Terreinmateriaal", "Stoelen & banken", ["stoelen", "banken", "chaises", "bancs", "scheidsrecht", "zitting"]),
    ("Trainersmateriaal", "Medailles & prijzen", ["medaille", "trofee", "trophée", "beker", "bekers", "re:(?<![a-zà-ÿ])cup(?![a-zà-ÿ])"]),
    ("Trainersmateriaal", "Ballenrappers & ballenvangers", ["verzamelmand", "oppakken", "ophaalmand", "ballenverzamel"]),
    ("Trainersmateriaal", "Ballenmanden & trolleys", ["ballenmand", "panier", "mand", "verzamelmand", "trolley voor", "trolley-voor", "trolley met", "trolley-met",
                                                       "ballenkar", "ball cart", "ball-cart", "ballentrolley"]),
    ("Trainersmateriaal", "Ballenrappers & ballenvangers", ["ballenbuis", "ballenophaler", "ophaler", "ballenrapper", "verzamelen", "ramasse"]),
    ("Trainersmateriaal", "Kegels, pionnen & hoepels", ["kegel", "pion", "hoepel", "afzettingsset", "markeerschijf", "plot "]),
    ("Trainersmateriaal", "Ladders & coördinatie", ["ladder", "coördinatie", "coordinatie", "reflexbal", "reflex bal", "reflexstick", "springtouw"]),
    ("Trainersmateriaal", "Minitennis & jeugd", ["minitennis", "mini tennis", "mini-tennis", "mininet", "mini net", "mini-net", "kidsnet", "jeugdnet", "tennis kids", "tennis 10s", "10s tennis"]),
    ("Trainersmateriaal", "Radars", ["radar"]),
    ("Trainersmateriaal", "Opwarming & pedagogisch", ["opwarming", "pedagogisch", "échauffement", "pédagogique", "trainingsset", "teaching", "coach"]),
    # Ballen: subcategorieën (enkel voor artikelen die als tennisbal herkend worden, zie BAL_WOORDEN)
    ("Ballen", "Jumbo- & souvenirballen", ["jumbo", "maxi bal", "maxi-bal", "reuzenbal", "giant ball", "mega bal", "re:(?<![a-zà-ÿ])xxl"]),
    ("Ballen", "Gravelballen", ["gravel", "terre battue", "clay"]),
    ("Ballen", "Drukloos", ["drukloos", "drukloze", "pressureless", "sans pression"]),
    ("Ballen", "Stage 1, 2 en 3", ["stage", "foam", "mousse", "jumbo", "red felt", "red-felt", "tip orange", "tip-orange", "tip green", "tip-green",
                                   "tip groen", "tip-groen", "orange", "starter", "soft"]),
    ("Ballen", "Dozen (18 tot 36 kokers)", ["doos", "bak ", "baril", "barrel", "carton", "case "]),
    ("Ballen", "Kokers & bipacks", ["koker", "buis", "buizen", "tube", "bipack", "multipack", "blik", "pack"]),
    ("Ballen", "Overig", ["tennisballen", "balles de tennis", "tennisballs"]),
    ("Terreinmateriaal", "Overig", ["kort materiaal", "matériel de court", "terreinmateriaal", "matériel de club", "materiel de club"]),
    ("Trainersmateriaal", "Overig", ["trainingsmateriaal", "matériel d'entraînement"]),
    # Snaren (enkel artikelen met het label Cordages) en Accessoires (label Accessoires, of duidelijke woorden zoals overgrip)
    ("Snaren", "Snaren op rol", ["spoel", "bobine", "bespanrol", "bespanningsrol", "100 meter", "200 meter"]),
    ("Snaren", "Snaren per set", ["snaar", "snaren", "cordages", "bespanning", "12 meter", "6 meter", "set"]),
    ("Accessoires", "Overgrips", ["overgrip"]),
    ("Accessoires", "Trillingsdempers", ["trillingsdemper", "demper", "vibra", "damp"]),
    ("Accessoires", "Tubings, grommets & bumpers", ["tubing", "jonc", "brug", "grommet", "bumper", "uiteinden", "eindstuk"]),
    ("Accessoires", "Loodband & balancer", ["loodband", "loodrol", "loodstrip", "lead tape", "tungsten", "balancer", "plomb"]),
    ("Accessoires", "Beschermtape", ["tape", "bande", "beschermband", "beschermingsband", "beschermstrip", "protection"]),
    ("Accessoires", "Gripvergroters", ["handvatvergroter", "gripvergroter", "vergroter", "siz-up", "size-up"]),
    ("Accessoires", "Markeerstiften", ["markeerstift", "markeerpen"]),
    ("Accessoires", "Sjablonen", ["sjabloon", "stencil", "pochoir"]),
    ("Accessoires", "Basisgrips", ["basisgrip", "basis grip", "replacement grip", "base grip", "syntec", "re:(?<![a-zà-ÿ])grips?(?![a-zà-ÿ])"]),
    ("Accessoires", "Overig", ["sjabloon", "markeerstift", "kleefspray", "spray", "accessoires de tennis"]),
]
SNAREN_LABELS = ["cordages de tennis"]
ACCESSOIRE_LABELS = ["accessoires de tennis"]
ACCESSOIRE_WOORDEN = ["overgrip", "basisgrip", "trillingsdemper", "vibrastop", "antivibr", "syntec"]   # ook zonder label herkend
# Ballenmachine-onderdelen worden enkel herkend als er ook een machinenaam in de tekst staat (anders zou 'zonneklep' erbij komen)
MACHINE_WOORDEN = ["tutor", "ballenkanon", "balwerp", "ballenwerp", "ecannon", "ballenmachine", "ball machine", "lance-balles"]
UITSLUITEN = ["padel", "pickleball", "badminton", "squash"]   # artikelen met deze woorden worden overgeslagen
# Kleding, schoenen en rackets zijn niet nodig: die komen ook niet in niet-ingedeeld.txt
NEGEREN_TYPES = ["heren", "dames", "unisex", "junior"]
NEGEREN_WOORDEN = ["schoen", "chaussure", "shirt", "polo", "short", "rok ", "jurk", "broek", "pantalon", "jas ", "trui",
                   "sweat", "hoodie", "legging", "sok", "chaussette", "pet ", "cap ", "visor", "polsband", "kleding",
                   "vêtement", "duffle", "backpack", "sporttas", "tennistas", "racketbag", "thermobag", "racket", "raquette", "tas ", "sac ", "rugzak", "sandaal", "slipper"]
BAL_WOORDEN = ["tennisbal", "balles de tennis", "tennis ball", "tennisball"]

# Handles vast toevoegen of corrigeren als de automatische keuze niet klopt, bv.:
#   ("Terreinmateriaal", "Netten & palen"): ["tennisnetten-en-palen"],
EXTRA_HANDLES = {}


# Aantal in voorraad: Shopify geeft enkel beschikbaar ja/nee. Het thema van tennispro toont bij lage voorraad
# "Nog maar 2 op voorraad". Dat lezen we uit de productpagina. Staat er niets, dan is het aantal onbekend (null)
# en de site gebruikt dan een veilige standaardgrens (zie functions/_instellingen.js, MAX_ONBEKEND).
AANTAL_PATRONEN = [
    r"nog\s+maar\s+(\d+)\s+op\s+voorraad",
    r"nog\s+(\d+)\s+(?:stuks?\s+)?op\s+voorraad",
    r"plus\s+que\s+(\d+)",
    r"seulement\s+(\d+)\s+en\s+stock",
    r"only\s+(\d+)\s+left",
]
MAX_PAGINAS = 1500       # maximaal aantal productpagina's per run
# Tijdbudget (seconden sinds start): de run mag nooit door de maximale looptijd van GitHub (150 min) worden afgebroken,
# want dan wordt er niets opgeslagen. Elke stap stopt op tijd en de rest volgt in de volgende run.
START = time.time()
BUDGET_EXTRA = float(os.environ.get("TORI_BUDGET_EXTRA", "2100"))          # extra artikelen uit de sitemap: tot 35 min
BUDGET_COLLECTIES = float(os.environ.get("TORI_BUDGET_COLLECTIES", "4500"))  # collecties: tot 75 min
BUDGET_AANTALLEN = float(os.environ.get("TORI_BUDGET_AANTALLEN", "6300"))    # voorraadaantallen: tot 105 min


def verstreken():
    return time.time() - START

PAUZE = float(os.environ.get("TORI_PAUZE", "0.6"))              # seconden tussen twee pagina's, om de winkel niet te belasten


def zoek_aantal(html):
    schoon = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
    for p in AANTAL_PATRONEN:
        m = re.search(p, schoon, re.IGNORECASE)
        if m:
            return int(m.group(1))
    return None


_teller = {"n": 0}


def haal_aantal(url, variant_id):
    if _teller["n"] >= MAX_PAGINAS:
        return None
    if verstreken() > BUDGET_AANTALLEN:
        if not _teller.get("tijd_gemeld"):
            _teller["tijd_gemeld"] = 1
            print("Tijdbudget voor voorraadaantallen bereikt: de rest krijgt de standaardgrens.", flush=True)
        return None
    if _teller.get("geblokkeerd", 0) >= 5:      # tennispro remt ons af: voor deze run geen aantallen meer
        return None
    _teller["n"] += 1
    time.sleep(PAUZE)
    try:
        r = requests.get(url, params={"variant": variant_id}, headers=HEADERS, timeout=30)
        if r.status_code == 429:
            _teller["geblokkeerd"] = _teller.get("geblokkeerd", 0) + 1
            time.sleep(wacht_tijd(r, _teller["geblokkeerd"]))
            return None
        _teller["geblokkeerd"] = 0
        if r.status_code != 200:
            return None
        return zoek_aantal(r.text)
    except requests.RequestException:
        return None


def tekst(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html or "")).strip()


def prijs(waarde):
    if waarde is None:
        return None
    return round(float(waarde) * MARGE, 2)


PAUZE_API = float(os.environ.get("TORI_PAUZE", "1.2"))          # seconden tussen twee lijstverzoeken (tennispro geeft anders 429)


def wacht_tijd(r, poging):
    try:
        return min(float(r.headers.get("Retry-After", "")), 60)
    except ValueError:
        return min(5 * 2 ** poging, 60)


def vraag(pad, **params):
    """Haalt JSON op en wacht netjes en probeert opnieuw bij 429 (te veel verzoeken)."""
    for poging in range(6):
        time.sleep(PAUZE_API)
        r = requests.get(f"{SHOP}{pad}", params=params, headers=HEADERS, timeout=30)
        if r.status_code in (429, 503):
            time.sleep(wacht_tijd(r, poging))
            continue
        r.raise_for_status()
        return r.json()
    r.raise_for_status()
    return r.json()


def alle_producten():
    """Haalt de volledige productlijst op (/products.json, pagina per pagina)."""
    resultaat, pagina = [], 1
    while True:
        lijst = vraag("/products.json", limit=250, page=pagina).get("products", [])
        if not lijst:
            break
        resultaat.extend(lijst)
        print(f"  pagina {pagina}: {len(lijst)} producten (samen {len(resultaat)})", flush=True)
        if len(lijst) < 250:
            break
        pagina += 1
    return resultaat


def haal_tekst(url):
    for poging in range(5):
        time.sleep(PAUZE_API)
        r = requests.get(url, headers=HEADERS, timeout=60)
        if r.status_code in (429, 503):
            time.sleep(wacht_tijd(r, poging))
            continue
        r.raise_for_status()
        return r.text
    r.raise_for_status()
    return r.text


def sitemap_handles():
    """Alle productadressen uit de sitemap van de winkel (voor een controle op ontbrekende artikelen)."""
    index = haal_tekst(f"{SHOP}/sitemap.xml")
    delen = [html.unescape(u) for u in re.findall(r"<loc>([^<]+)</loc>", index) if "sitemap_products" in u]
    handles = set()
    for u in delen:
        xml = haal_tekst(u)
        handles.update(re.findall(r"<loc>https?://[^/]+/products/([^<?#]+)</loc>", xml))
    return handles, len(delen)


# Artikelen die enkel in de sitemap staan, halen we apart op via /products/<naam>.js
EXTRA_WOORDEN = ["net", "paal", "palen", "lijn", "borstel", "scorebord", "stoel", "bank", "ballenmand", "radar", "kegel",
                 "pion", "hoepel", "ladder", "machine", "ballenwerp", "scheidsrecht", "bespan", "training", "coach",
                 "sleep", "tennisbal", "ballen", "koker", "snaar", "snaren", "spoel", "tubing", "jonc", "demper",
                 "grip", "tape", "loodband", "sjabloon", "markeerstift", "uiteinden", "vervang", "zitting", "teaching",
                 "ballenbuis", "ballenophaler", "opwarm", "pedagog", "reflex", "smash", "vloer", "mat", "doek"]
EXTRA_NEGEREN = ["adidas", "nike", "bjorn-borg", "lotto", "boxer", "slip", "tanktop", "rok", "jurk", "short", "broek",
                 "shirt", "polo", "pet", "sokken", "kousen", "hoofdband", "polsband", "trui", "jas", "vest", "schoen",
                 "sneaker", "legging", "sportbh", "hoodie", "sweater", "baseball", "basketbal", "voetbal", "rugzak",
                 "tas", "dames", "heren", "meisjes", "jongens", "racket", "raquette", "zweetband", "zweetbandje", "kleding", "mini-tennis-set"]
MAX_EXTRA = 1600
# Eerst de zeldzame, belangrijke artikelen ophalen (machines, ballenmanden, ...), pas daarna de grote groepen.
PRIORITEIT_0 = ["machine", "kanon", "balwerp", "tutor", "ecannon", "mand", "cart", "trolley-voor", "trolley-met", "scheidsrecht", "bank", "stoel", "zitting",
                "radar", "scorebord", "sleepnet", "veegnet", "kegel", "ladder", "hoepel"]
PRIORITEIT_1 = ["overgrip", "grip", "demper", "tubing", "jonc", "tape", "loodband", "spoel", "ballen"]


def extra_prioriteit(h):
    if any(w in h for w in PRIORITEIT_0):
        return 0
    if any(w in h for w in PRIORITEIT_1):
        return 1
    return 2


def extra_negeren(h):
    """Kleding e.d. uitsluiten op hele woorden uit de handle ('prokennex' bevat bv. 'rok' maar is geen rok)."""
    for token in h.split("-"):
        for x in EXTRA_NEGEREN:
            if token == x or (len(x) >= 5 and token.startswith(x)):
                return True
    return False


def uit_js(j):
    """Zet het antwoord van /products/<naam>.js om naar het formaat van /products.json."""
    def euro(c):
        return None if c in (None, 0) else f"{c / 100:.2f}"
    return {
        "id": j["id"], "title": j["title"], "handle": j["handle"], "vendor": j.get("vendor"),
        "product_type": j.get("type") or "", "tags": j.get("tags") if isinstance(j.get("tags"), list) else [],
        "body_html": j.get("description") or "",
        "options": [o if isinstance(o, dict) else {"name": str(o), "values": []} for o in (j.get("options") or [])],
        "images": [{"src": ("https:" + u if str(u).startswith("//") else u)} for u in (j.get("images") or [])],
        "variants": [{"id": v["id"], "title": v.get("title") or v.get("public_title") or "Default Title",
                      "sku": v.get("sku"), "price": euro(v.get("price")) or "0",
                      "compare_at_price": euro(v.get("compare_at_price")), "available": bool(v.get("available")),
                      "grams": v.get("weight") or 0,
                      "option1": v.get("option1"), "option2": v.get("option2"), "option3": v.get("option3")}
                     for v in j.get("variants", [])],
    }


def haal_extra(handles, tot=None):
    """Haalt de artikelen op die niet in /products.json staan. Geeft (lijst, aantal_mislukt). Stopt als het tijdbudget `tot` bereikt is."""
    uit, mislukt = [], 0
    for h in handles:
        if tot is not None and verstreken() > tot:
            print("  ! Tijdbudget bereikt: de resterende extra artikelen volgen in de volgende run.", flush=True)
            break
        try:
            uit.append(uit_js(vraag(f"/products/{h}.js")))
        except (requests.RequestException, ValueError, KeyError):
            mislukt += 1
            if mislukt >= 15 and not uit:
                print("  ! De extra artikelen zijn niet op te halen via .js: overgeslagen.")
                break
    return uit, mislukt


def zoektekst(p):
    return " ".join([p.get("title") or "", p.get("product_type") or "", " ".join(p.get("tags") or []),
                     p.get("handle") or ""]).lower()


def is_onderdeel(t, machinewoorden):
    """Onderdeel of gereedschap (en niet de machine zelf)? Bv. 'Klem voor bespanmachine X', 'Optie Voet voor CB26' of 'Stringmeter'.
    Een onderdeelwoord NA de machinenaam telt niet ('Bespanmachine CB-26 zonder voet' blijft een machine)."""
    pos_m = [t.find(w) for w in machinewoorden if w in t]
    eerste = min(pos_m) if pos_m else None
    pos_o = [t.find(w) for w in ONDERDEEL_WOORDEN if w in t]
    voor = t.find(" voor ")
    if voor >= 0 and (eerste is None or voor < eerste):
        return bool(pos_m) or bool(pos_o)
    if not pos_o:
        return False
    return eerste is None or min(pos_o) < eerste


WOORDGRENS = {"pion"}      # moet aan het begin van een woord staan ('pion' zit ook in 'championship')
BAL_UITZONDERING = ["mand", "trolley", "ballenkar", "cart", "ophaler", "ballenbuis", "rapper", "verzamel", "minitennis", "mini tennis",
                    "mini-tennis", "pedagog", "coach", "teaching"] + MACHINE_WOORDEN + BESPAN_WOORDEN


def treft(t, woorden):
    for w in woorden:
        if w.startswith("re:"):
            if re.search(w[3:], t):
                return True
        elif w in WOORDGRENS:
            if re.search(r"(?<![a-zà-ÿ])" + re.escape(w), t):
                return True
        elif w in t:
            return True
    return False


ONDERDEEL_BEGIN = ["batterij", "accu", "oplader", "afstandsbediening", "beschermhoes", "hoes", "wiel", "klep", "uitwerp", "snellader", "netadapter", "veer",
                   "reserve", "vervang", "adapter", "kabel", "zekering", "motor", "riem", "tube"]


def begint_onderdeel(p):
    """Titel begint met een onderdeel ('Batterij Ballenmachine Wilson 1'): dat is een accessoire, niet de machine zelf."""
    t = (p.get("title") or "").lower().strip()
    return any(t.startswith(w) for w in ONDERDEEL_BEGIN)


ELEKTRONISCH_WOORDEN = ["elektronisch", "elektrisch", "electronic", "électronique", "electronique", "computer", "constant pull", "constante", "automatisch", "digitaal"]


def bespan_sub(t):
    """Subcategorie van een bespanmachine: manueel, elektronisch, of accessoires en onderdelen."""
    if is_onderdeel(t, BESPAN_WOORDEN) or (not re.search(r"bespanmachine|snaarbespan|^cb", t.strip()) and re.search(r"voeding|klem|trommel|(?<![a-z])voet|optie", t)):
        return "Accessoires & onderdelen"
    if re.search(r"(?<![a-z0-9])cb[ -]?(14|26)(?![0-9])", t):
        return "Elektronische bespanmachines"
    return "Elektronische bespanmachines" if any(w in t for w in ELEKTRONISCH_WOORDEN) else "Manuele bespanmachines"


def uitgesloten(p):
    """Padel, pickleball, badminton en squash zijn uitgesloten. Bespanmachines en bespanonderdelen die ook voor badminton of squash geschikt zijn
    (label 'badminton' bij een tennismachine) blijven wel staan, tenzij de titel zelf padel, pickleball of squash zegt of enkel badminton."""
    t = zoektekst(p)
    if not any(x in t for x in UITSLUITEN):
        return False
    titel = (p.get("title") or "").lower()
    # Tennisbanken en scheidsrechtersstoelen: een label 'padel' of 'squash' (zelfde bank voor meerdere sporten) mag ze niet weghalen
    if re.search(r"tennisbank|zitbank|spelersbank|scheidsrecht|(?<![a-zà-ÿ])bank(?![a-zà-ÿ])|zitting", titel) and not any(x in titel for x in UITSLUITEN):
        return False
    if re.search(r"bespan|stringing|(?<![a-z])cb[ -]?\d|trommel|machine|stringmeter|klem|alene|priem|voeding|tang|schaar|beitel|boor|handleiding|snaar", titel) \
            and not any(x in titel for x in ("padel", "pickleball", "squash")) and not ("badminton" in titel and "tennis" not in titel):
        return False
    return True


def deel_in(p):
    """Geeft (tak, subcategorie) of None als het artikel niet in onze assortiment past."""
    t = zoektekst(p)
    if uitgesloten(p):
        return None
    is_bal = any(w in t for w in BAL_WOORDEN)
    bal_voorrang = is_bal and not any(x in t for x in BAL_UITZONDERING)     # gewone tennisballen: nooit in trainersmateriaal e.d.
    # Snaren herken je aan het label van tennispro ("cordages de tennis"): dat telt zwaarder dan losse woorden in de naam
    # (anders belandt 'Head Reflex' bij Ladders & coördinatie omdat 'reflex' erin staat).
    snaar_voorrang = any(m in t for m in SNAREN_LABELS) and not any(x in t for x in MACHINE_WOORDEN + BESPAN_WOORDEN)
    t_zonder_tags = " ".join([p.get("title") or "", p.get("product_type") or "", p.get("handle") or ""]).lower()
    for tak, sub, woorden in REGELS:
        if bal_voorrang and tak != "Ballen":
            continue
        if snaar_voorrang and tak != "Snaren":
            continue
        if tak == "Ballen":
            if not is_bal:
                continue
            if sub == "Overig" or treft(t, woorden):
                return tak, sub
            continue
        if tak == "Bespanmachines":
            if not any(m in t for m in BESPAN_WOORDEN):
                continue
            return tak, bespan_sub(t)
        if tak == "Snaren" and not any(m in t for m in SNAREN_LABELS):
            continue
        if tak == "Accessoires" and not (any(m in t for m in ACCESSOIRE_LABELS) or any(w in t for w in ACCESSOIRE_WOORDEN)):
            continue
        if tak == "Ballenmachines" and not any(m in t for m in MACHINE_WOORDEN):
            continue
        if tak == "Ballenmachines" and sub == "Onderdelen & accessoires" and begint_onderdeel(p):
            return tak, sub
        if tak == "Ballenmachines" and sub == "Onderdelen & accessoires" and not (" voor " in t or "-voor-" in t or " pour " in t or begint_onderdeel(p)):
            continue      # 'batterij voor Tutor' is een onderdeel; 'Tutor op batterij' is de machine zelf
        if treft(t_zonder_tags if tak == "Accessoires" else t, woorden):     # bij accessoires tellen losse labels niet mee
            return tak, sub
    return None


_deel_in_basis = deel_in


def deel_in(p):
    """Eerst op titel, type en adres (zonder labels) indelen: een label als 'netten en palen' mag een lijn of anker niet bij Netten & palen zetten.
    Valt er niets te vinden, dan tellen ook de labels mee."""
    t = zoektekst(p)
    if any(m in t for m in SNAREN_LABELS + ACCESSOIRE_LABELS):      # snaren en accessoires herken je aan het label: gewone werkwijze
        return _deel_in_basis(p)
    plek = _deel_in_basis(dict(p, tags=[]))
    return plek if plek and plek[0] in ("Terreinmateriaal", "Trainersmateriaal") else _deel_in_basis(p)


# ---------- indeling op titel: de titel wint van een verkeerd label, type of collectie ----------
TITEL_SNAAR = re.compile(r"(?<![a-zà-ÿ])(?:snaar|snaren|cordages?|tennissnaar|tennissnaren)(?![a-zà-ÿ])")
TITEL_GEEN_SNAAR = ["racket", "raquette", "machine", "bespanapparaat", "bespantafel", "bespantang", "overgrip", "basisgrip", "gripvergroter", "tas ", "hoes", "spanner", "spanningsmeter", "stringmeter", "tang",
                    "klem", "schaar", "tester", "snaargids", "priem", "knippen", "spanningsmeter", "bespanhandleiding", "gids", "tennisbal", "dempers", "demper", "voor snaren", "zonder snaren", "met snaren", "reiniger", "spray", "lijn"]


BAL_MAND_WOORDEN = ["mand", "trolley", "ballenkar", "cart", "ophaler", "ballenbuis", "rapper", "houder", "verzamel", "wieltjes", "container", "capaciteit", "hoes", "kanon", "machine", "werper"]


# Drinkflessen en gezondheid/herstel: ook herkend aan de titel, zodat een hernoemde collectie bij tennispro niets verandert
FLES_RE = re.compile(r"drinkfles|waterfles|sportfles|(?<![a-zà-ÿ])bidon(?![a-zà-ÿ])|(?<![a-zà-ÿ])gourde(?![a-zà-ÿ])|dop met rietje|rietjesdop|(?:waterdrop|nike|babolat|head|yonex|tecnifibre)\b.*(?:fles|bottle)")
GEZONDHEID_RE = re.compile(r"enkelbandage|enkelbrace|kniebrace|knieband|knieschijfband|patellabrace|elleboogband|elleboogbeschermer|anti[- ]?epicondylitis|tennis elbow|polsbrace|polsbandje|wrist\b|thumb guard|duimbrace|bandage|brace\b|orthese|(?<![a-zà-ÿ])zolen?(?![a-zà-ÿ])|inlegzool|inlegzolen|sorbothane|hakpad|gel pads?|koude spray|koudespray|spray de froid|kompres|compress|warmte-koude|arnica|balsem|baume|(?:tweede ?huid|tweedehuid)\s*pleister|pleister|strapping|zonnecr[eè]me|creme solaire|sunscreen|massage|kinesio|tape voor|herstel|ice pack|coldpack|hotpack")


def titel_plek(p):
    """(tak, sub) als de titel zelf duidelijk zegt waar het artikel hoort, anders None. Rackets en machines worden hier niet verplaatst."""
    titel = (p.get("title") or "").lower().strip()
    if not titel or is_racket(p):
        return None
    if TITEL_SNAAR.search(titel) and not any(x in titel + " " for x in TITEL_GEEN_SNAAR) and not any(x in titel for x in UITSLUITEN):
        return "Snaren", ("Snaren op rol" if re.search(r"spoel|bobine|\b(?:100|200)\s?m(?:eter)?\b|(?<![a-zà-ÿ])rol\b", titel) else "Snaren per set")
    if FLES_RE.search(titel) and not re.search(r"bespan|snaar|grip|racket|(?<![a-zà-ÿ])bal(?:len)?(?![a-zà-ÿ])", titel):
        return "Accessoires", "Drinkflessen"
    if GEZONDHEID_RE.search(titel) and not re.search(r"bespan|snaar|overgrip|basisgrip|racket|tubing|schoen", titel):
        return "Accessoires", "Gezondheid & herstel"
    # bekers en trofeeën voor toernooien (bv. "Beker Cp5232 C 22Cm") zijn geen drinkbekers
    if re.search(r"(?<![a-zà-ÿ])beker\s+[a-z]{1,3}\s?\d|trofee|trofeeën|trophy|(?<![a-zà-ÿ])coupe(?![a-zà-ÿ])|(?<![a-zà-ÿ])beker\b.*\d\s?cm|\bhars(?:en)?\b.*(?:trofee|beeld)", titel) and not re.search(r"bidon|drink|koffie|thermo|reis", titel):
        return "Trainersmateriaal", "Medailles & prijzen"
    # afzetsets met bekertjes zijn afbakeningsmateriaal, geen trofeeën
    if re.search(r"afzetset|afzet\s?set|bekertjes|(?<![a-zà-ÿ])bekers?\b.*(?:houder|extra zacht)", titel):
        return "Trainersmateriaal", "Kegels, pionnen & hoepels"
    # speelse pedagogische ballen
    if re.search(r"galaxie|bal\s+(?:stro|herisson|egel|met\s+nop)|stroballen?|egelbal|noppenbal|basis met nopjes", titel):
        return "Trainersmateriaal", "Opwarming & pedagogisch"
    # pedagogisch materiaal: soloboard met bal aan touw en reactieballen
    if re.search(r"tennis\s?trainer|solo\s?trainer|bal\s+(?:met|aan)\s+(?:touw|koord|elastiek)|rebound\s?(?:bal|trainer)", titel) and not re.search(r"racket|snaar|bespan|grip", titel):
        return "Trainersmateriaal", "Opwarming & pedagogisch"
    if re.search(r"reactive\s?bal|reactie\s?bal|reactiebal|reaction\s?ball|reflex\s?bal", titel):
        return "Trainersmateriaal", "Ladders & coördinatie"
    # haringen om lijnen en matten vast te zetten
    if re.search(r"(?<![a-zà-ÿ])haring(?:en)?(?![a-zà-ÿ])|lijnnagel|nagels voor lijn", titel):
        return "Terreinmateriaal", "Lijnen"
    # banken en zitbanken voor op de tennisbaan
    if re.search(r"tennisbank|zitbank|spelersbank|bankje|(?<![a-zà-ÿ])(?:bank|banc)(?![a-zà-ÿ])|(?:witte|groene|houten|aluminium|kunststof)\s+(?:tennis)?bank(?![a-zà-ÿ])", titel) and not re.search(r"bankschroef|bankstel|powerbank|werkbank|bankkaart|bankrekening|racket|snaar|bespan|bal(?:len)?\b", titel):
        return "Terreinmateriaal", "Stoelen & banken"
    # tennisnetten die niet "tennisnet" heten, en vervangnetten
    if re.search(r"^(?:vervangend(?:e)?\s+|reserve\s+)?net(?:ten)?\s+(?:model|toernooi|club|competition|voor een|\d|van)|^vervangend(?:e)?\s+net(?![a-zà-ÿ])|^(?:vervang|reserve)net(?:ten)?(?![a-zà-ÿ])|^net\s+model", titel) and not re.search(r"ballenmachine|bespan|racket|snaar|adapter|bal(?:len)?\s", titel):
        return "Terreinmateriaal", "Netten & palen"
    # 'Tube Ballenmachine Babolat': een lange buis om ballen mee op te rapen, geen onderdeel van een ballenmachine
    if re.match(r"tube\s+ballenmachine\b", titel):
        return "Trainersmateriaal", "Ballenrappers & ballenvangers"
    # waterschuivers (chasse-eau) en onderdelen: onderhoud van de baan
    if re.search(r"chasse.?eau|waterschuiver|waterafvoer|vervangingsmessen|vervangrubbers?", titel):
        return "Terreinmateriaal", "Borstels & sleepnetten"
    # prullenbakken en ander baan- en clubmateriaal
    if re.search(r"prullenbak|afvalbak|vuilnisbak|vuilbak", titel):
        return "Terreinmateriaal", "Baanaccessoires"
    # borstels en vegers om de lijnen schoon te maken zijn onderhoudsmateriaal, geen lijnen
    if re.search(r"lijnveger|lijnborstel|lijnbezem|brossligne|line\s?brush", titel):
        return "Terreinmateriaal", "Borstels & sleepnetten"
    # losse markeringslijnen (bv. Tretorn Court Lines) zijn trainingsmateriaal
    if re.search(r"court\s?lines?(?![a-z])|training\s?lines?(?![a-z])", titel) and not re.search(r"tape|lijnband|speziala", titel):
        return "Trainersmateriaal", "Kegels, pionnen & hoepels"
    # vloermarkering met lijnen en hoeken (bv. Wilson) is trainingsmateriaal om een speelveld af te bakenen
    if re.search(r"lijnen\s*(?:en|&|\+|met)\s*hoeken|hoeken\s*(?:en|&|\+)\s*lijnen|vloermarkering|vloerlijn|hoekmarkering|marker(?:ing)?s?\s?(?:lijnen|hoeken)", titel) and not re.search(r"tape|lijnband|lijnenband|\bnet\b", titel):
        return "Trainersmateriaal", "Kegels, pionnen & hoepels"
    # markeerstokken en afbakening horen bij trainersmateriaal (kegels, pionnen & hoepels), niet bij netten & palen
    if (re.match(r"markering\b", titel) and "lijn" not in titel) or re.search(r"markeer(?:stok|stokken|staaf|paal|palen)|markeringsstok|markeringspaal", titel):
        return "Trainersmateriaal", "Kegels, pionnen & hoepels"
    # ballenrappers en ballenvangers (ballen oprapen) versus ballenmanden en trolleys (ballen bewaren en vervoeren)
    if re.search(r"rapper|raper|ophaler|opraper|ballenvanger|ballenbuis|ballenopvang|ramasse|ballenverzamelaar", titel):
        return "Trainersmateriaal", "Ballenrappers & ballenvangers"
    # een tas of rugzak om ballen in te dragen (bv. balleentas voor scheidsrechters) is geen stoel
    if re.search(r"ballee?n-?(?:tas|rugzak)|ball(?:s)?\s?bag|ballenzak\b|ballen\s?rugzak", titel):
        return "Trainersmateriaal", "Ballenmanden & trolleys"
    if re.search(r"ballenmand|(?<![a-zà-ÿ])mand(?![a-zà-ÿ])|trolley|ballenkar|ball cart|ballenwagen|ballen-?trolley|ballenbak", titel):
        return "Trainersmateriaal", "Ballenmanden & trolleys"
    if re.search(r"tretorn", titel) and re.search(r"academy|micro", titel):
        return "Ballen", "Stage 1, 2 en 3"
    if re.search(r"tretorn", titel) and re.search(r"x.?trainer", titel):
        return "Ballen", "Drukloos"
    # gewone drukballen van Tretorn (Serie+, Tournament, Club, Control) zijn geen stage-ballen
    if re.search(r"tretorn", titel) and re.search(r"serie\s?\+|tournament|(?<![a-zà-ÿ])club|control", titel) and not re.search(r"academy|micro|stage|foam|schuim|x trainer|trainer", titel):
        return "Ballen", ("Dozen (18 tot 36 kokers)" if re.search(r"doos|dozen|(?<![a-zà-ÿ])vat(?![a-zà-ÿ])|ton\b|karton", titel) else "Kokers & bipacks")
    # middelgrote en reusachtige (souvenir)ballen
    if re.search(r"middelgrote?\s+(?:\w+\s+)?bal|(?<![a-zà-ÿ])mid\s?\d?\s+bal|midi.?bal|reusacht\w*\s*\w*bal|reusachtige", titel) and not re.search(r"ballen|doos|tas|mand", titel):
        return "Ballen", "Jumbo- & souvenirballen"
    # navullingen en zakken met veel ballen
    if re.search(r"(?:navulling|refill|zak|zakje|emmer|bucket|baril)\D{0,12}\d{2,3}\s*(?:ballen|balles?|bal)\b|(?:navulling|refill|zakje|zak|emmer)\s+van\s+\d{2,3}|(?:zakje|zak|emmer|bucket|baril)\s+van\s+\d{2,3}", titel) and not re.search(r"racket|snaar|grip", titel):
        if re.search(r"green|groen|orange|oranje|red|rood|stage|my new ball|mynewball|foam|schuim|soft", titel):
            return "Ballen", "Stage 1, 2 en 3"
        return "Ballen", "Dozen (18 tot 36 kokers)"
    if re.match(r"ballon\b", titel) or re.search(r"gymbal|pilatesbal|oefenbal", titel):
        return "Trainersmateriaal", "Opwarming & pedagogisch"
    if re.search(r"jumbo|reuzenbal|maxi.?bal|giant ball|mega.?bal", titel) and re.search(r"bal", titel) and not any(x in titel for x in BAL_MAND_WOORDEN) and not re.search(r"tas |bag|hoes|trolley|mand", titel):
        return "Ballen", "Jumbo- & souvenirballen"
    # ballen in een zakje, tas, emmer of doos zijn ballen en geen ballenmand of minitennismateriaal
    if (re.search(r"(?<![a-zà-ÿ])(?:ballen|balles|schuimballen|foamballen)(?![a-zà-ÿ])", titel) and "tennisbal" not in titel
            and not any(x in titel for x in BAL_MAND_WOORDEN)
            and re.search(r"baril|barrel|emmer|bucket|zakje|zipzak|(?<![a-zà-ÿ])zak(?![a-zà-ÿ])|tas met|doos|koker|bipack|pack|set van|(?:van|met)\s*\d{1,3}\s|(?<!\d)\d{1,3}\s*(?:stuks|ballen)|schuim|foam|soft|red felt|stage", titel)):
        if re.search(r"foam|schuim|soft|red felt|stage|orange|oranje|groen|green|micro.?x|shortex|mousse", titel):
            return "Ballen", "Stage 1, 2 en 3"
        if re.search(r"baril|barrel|emmer|bucket|doos|dozen", titel):
            return "Ballen", "Dozen (18 tot 36 kokers)"
        return "Ballen", "Kokers & bipacks"
    if re.search(r"(?<![a-zà-ÿ])(?:lier|liers|winch|treuil)(?![a-zà-ÿ])|reservelier", titel) and re.search(r"paal|palen|net|poteau", titel):
        return "Terreinmateriaal", "Netten & palen"            # liers (netspanners) voor tennispalen
    if re.search(r"(?<![0-9])41081(?![0-9])|line sweeper", titel):
        return "Terreinmateriaal", "Borstels & sleepnetten"      # onderdelen van de Brossilign Line Sweeper (veegmachine)
    # onderdelen en opties van een bespanmachine (klem, trommel, voeding, voet): bij de bespanmachines
    if re.search(r"delrin|dubbele klem|centrale klem|trommel|voeding voor|optie .*voet|optie voet|reserve |vervangende ", titel) and not re.search(r"snaar |snaren |overgrip|grip|tubing|grommet|bumper|jonc|brug|uiteinden|demper|racket", titel):
        return "Bespanmachines", "Accessoires & onderdelen"
    # gereedschap voor het bespannen: bespanaccessoires (geen snaren en geen machine)
    if "machine" not in titel and re.search(r"(?<![a-zà-ÿ])(?:schaar|snijtang|knijptang|kniptang|beitel|startklem|starttang|tang|klem|klemmen|spanningstester|spanning ?tester|tester|stringmeter|spanningsmeter|snaargids|priem|bespanhandleiding|bespanpen|bespanalen|alen|spanner|bespanhulp|starter ?klem|kalibratie|trekker)(?![a-zà-ÿ])", titel):
        return "Bespanmachines", "Accessoires & onderdelen"
    # accessoires voor het racket en de speler: duidelijke groepen op titel
    if re.search(r"handvatvergroter|gripvergroter|handvat vergroter|grip vergroter|siz-?up|size-?up|handvatverkleiner|gripverkleiner", titel):
        return "Accessoires", "Gripvergroters"
    if re.search(r"markeer ?stift|markeer ?pen|marker pen|(?<![a-zà-ÿ])marker(?![a-zà-ÿ])", titel):
        return "Accessoires", "Markeerstiften"
    if re.search(r"sjabloon|stencil|pochoir", titel):
        return "Accessoires", "Sjablonen"
    if re.search(r"loodband|loodrol|loodstrip|lead tape|tungsten|plomb|balancer", titel):
        return "Accessoires", "Loodband & balancer"
    if re.search(r"beschermband|beschermingsband|beschermingstape|beschermtape|beschermstrip|protection tape|protect tape|suptape|bande de protection", titel):
        return "Accessoires", "Beschermtape"
    if re.search(r"string ?glide|string ?saver|tourna cross|snaarbeschermer|kleefspray|grip ?spray|(?<![a-zà-ÿ])spray(?![a-zà-ÿ])", titel) and "bal" not in titel:
        return "Accessoires", "Verzorging & onderhoud"
    if re.search(r"(?<![a-zà-ÿ])(?:mok|pen|handdoek|magneet|magnet|sleutelhanger|bidon|beker|poster|sticker)(?![a-zà-ÿ])", titel) and not re.search(r"bespan|snaar|grip|racket|bal", titel):
        return "Accessoires", "Merchandise"
    # spoelen: 'Spoel Polyfibre Grip Spider (200 Meter)'
    if re.match(r"spoel\b", titel) and re.search(r"\d+\s*(?:m|meter)\b", titel):
        return "Snaren", "Snaren op rol"
    # ballen die onder 'Overig' belanden
    if re.search(r"giant|jumbo|reuzen|maxi.?bal|medium .*bal\b|promo.?bal|logo.?bal", titel) and re.search(r"bal", titel) and not any(x in titel for x in BAL_MAND_WOORDEN) and "tas " not in titel:
        return "Ballen", "Jumbo- & souvenirballen"
    if re.search(r"mini ?tennis|stage|foam|schuim|mousse|oranje|orange|(?<![a-zà-ÿ])rood|(?<![a-zà-ÿ])red(?![a-zà-ÿ])|groene? bal|green ball", titel) and re.search(r"bal", titel) and not any(x in titel for x in BAL_MAND_WOORDEN):
        return "Ballen", "Stage 1, 2 en 3"
    if re.search(r"(?<![a-zà-ÿ])(?:doos|box|karton)\b.*(?:tubes?|kokers?|buizen)", titel) and re.search(r"bal", titel):
        return "Ballen", "Dozen (18 tot 36 kokers)"
    if re.search(r"emmer|bucket", titel) and "bal" not in titel.replace("ballen", "x") and "ballen" not in titel:
        return "Trainersmateriaal", "Ballenmanden & trolleys"
    # basisgrips (vervangende grips) zijn geen overgrips
    if "overgrip" not in titel and re.search(r"basisgrip|replacement grip|base grip|syntec|cushion.?aire|premium leather|lederen grip|leather grip|hydrosorb pro", titel):
        return "Accessoires", "Basisgrips"
    # onderdelen van het racketframe zijn geen snaren
    if re.search(r"(?<![a-zà-ÿ])(?:brug|bruggen|grommets?|tubings?|joncs?|bumpers?|uiteinden?|eindstuk(?:ken)?)(?![a-zà-ÿ])", titel) and "racket" not in titel:
        return "Accessoires", "Tubings, grommets & bumpers"
    if re.search(r"gripvergroter|handvatvergroter", titel):
        return "Accessoires", "Overig"
    if re.search(r"aanbrengen|plaatsen van|instructie|handleiding", titel):
        return "Accessoires", "Overig"
    if "overgrip" in titel and not any(x in titel for x in ("racket", "tas ")):
        return "Accessoires", "Overgrips"
    if re.search(r"trillingsdemper|vibrastop", titel):
        return "Accessoires", "Trillingsdempers"
    if re.search(r"basisgrip|replacement grip|base grip", titel):
        return "Accessoires", "Basisgrips"
    return None


def corrigeer_op_titel(items, teller, verslag):
    """Verplaatst artikelen waarvan de titel duidelijk een andere categorie zegt dan de gekozen indeling (bv. 'Snaar Head Rip Control' onder Accessoires)."""
    n = 0
    for pid, it in list(items.items()):
        raw = RAW_P.get(it.get("_handle") or (it.get("url") or "").rsplit("/", 1)[-1])
        if not raw:
            continue
        if it["categorie"] != "Rackets" and is_racket(raw):
            teller[(it["categorie"], it.get("sub"))] = teller.get((it["categorie"], it.get("sub")), 1) - 1
            items[pid] = bouw(raw, "Rackets", racket_merk(raw))
            teller[("Rackets", items[pid]["sub"])] = teller.get(("Rackets", items[pid]["sub"]), 0) + 1
            verslag.append(f"  verplaatst naar Rackets: {it['titel']} (was {it['categorie']} / {it.get('sub')})")
            n += 1
            continue
        if it["categorie"] != "Rackets" and geen_assortiment(raw):
            teller[(it["categorie"], it.get("sub"))] = teller.get((it["categorie"], it.get("sub")), 1) - 1
            del items[pid]
            verslag.append(f"  verwijderd (tas, kleding of schoen): {it['titel']} ({it['categorie']} / {it.get('sub')})")
            n += 1
            continue
        plek = titel_plek(raw)
        labels = " ".join([raw.get("product_type") or ""] + list(raw.get("tags") or [])).lower()
        if not plek and it["categorie"] == "Snaren" and re.search(r"(?<![a-zà-ÿ])grips?(?![a-zà-ÿ])", (raw.get("title") or "").lower()):
            plek = ("Accessoires", "Overgrips" if "overgrip" in labels else "Basisgrips")
        if not plek and (it["categorie"], it.get("sub")) == ("Accessoires", "Basisgrips") and "overgrip" in labels and "basisgrip" not in labels:
            plek = ("Accessoires", "Overgrips")
        if not plek and (it["categorie"], it.get("sub")) == ("Accessoires", "Basisgrips") and re.search(
                r"(?<!\d)(?:3|6|10|12|24|30|50|60)\s*(?:stuks|st\b|pack|x\b|pcs)|(?:pack|doos|box|display|rol)\s*(?:van|met|of)?\s*(?:3|6|10|12|24|30|50|60)\b|(?<!\d)(?:3|6|10|12|24|30|50|60)\s*-?\s*(?:pack|grips)", (raw.get("title") or "").lower()) \
                and not re.search(r"syntec|basisgrip|replacement|leather|leder", (raw.get("title") or "").lower()):
            plek = ("Accessoires", "Overgrips")
        if not plek or (it["categorie"], it.get("sub")) == plek:
            continue
        if it["categorie"] == plek[0] == "Snaren":
            continue          # snaren: bestaande subcategorie (per set of op rol) laten staan
        teller[(it["categorie"], it.get("sub"))] = teller.get((it["categorie"], it.get("sub")), 1) - 1
        items[pid] = bouw(raw, *plek)
        teller[plek] = teller.get(plek, 0) + 1
        verslag.append(f"  verplaatst op titel: {it['titel']}: {it['categorie']} / {it.get('sub')} -> {plek[0]} / {plek[1]}")
        n += 1
    verslag.append(f"Indeling op titel gecontroleerd: {n} artikelen verplaatst")
    zd = sorted(it["titel"] for it in items.values() if it["categorie"] == "Snaren" and not it.get("diktes"))
    verslag.append(f"Snaren zonder dikte ({len(zd)}): controleer of dit echt snaren zijn")
    verslag.extend("  ? " + t for t in zd[:80])
    bm = [it["titel"] for it in items.values() if it["categorie"] == "Bespanmachines"]
    verslag.append(f"Bespanmachines in de winkel: {len(bm)}" + ("" if bm else " (geen gevonden: stuur dit bestand door)"))


_deel_in_zonder_rackets = deel_in


def deel_in(p):
    if is_racket(p):
        return "Rackets", racket_merk(p)
    tp = titel_plek(p)
    if tp:
        return tp
    return _deel_in_zonder_rackets(p)


# ---------- technische gegevens uit de beschrijving ----------
import html as _html
PROMO_WOORDEN = ["tennispro", "gratis verzending", "verzending", "retour", "bestel ", "bestellen", "levertijd", "klantenservice",
                 "promo", "korting", "nieuwsbrief", "abonneer", "webshop", "kortingscode", "e-mail"]


KOPPEN = {"kenmerken", "specificaties", "omschrijving", "beschrijving", "productkenmerken", "technische gegevens", "technische kenmerken",
          "eigenschappen", "productbeschrijving", "productinformatie", "details", "voordelen", "technische specificaties", "inhoud van het pakket"}


def _regels(body_html):
    """Zet de HTML om naar regels: lijstitems krijgen '• ', tabelcellen worden met ' | ' gescheiden."""
    h = body_html or ""
    h = re.sub(r"(?is)<(script|style).*?</\1>", " ", h)
    h = re.sub(r"(?i)<li[^>]*>", "\n• ", h)
    h = re.sub(r"(?i)</t[dh]>\s*<t[dh][^>]*>", " | ", h)
    h = re.sub(r"(?i)</?(p|br|div|tr|ul|ol|h[1-6]|table|tbody|thead|section)[^>]*>", "\n", h)
    h = re.sub(r"<[^>]+>", " ", h)
    h = _html.unescape(h).replace("\xa0", " ")
    h = re.sub(r"[ \t]+([,.;:!?])", r"\1", h)             # 'weegt 19 kg , waardoor' -> 'weegt 19 kg, waardoor' 
    uit = []
    for r in h.split("\n"):
        r = re.sub(r"\s+", " ", r).strip(" \t")
        if r and r != "•":
            uit.append(r)
    return uit


def _label(l):
    l = l.strip(" :•-\t")
    l = FR_LABELS.get(l.lower(), l)
    return (l[:1].upper() + l[1:]) if l else l


def _inkorten(t, n=400):
    """Kort af op een zinseinde (of anders een woordgrens), nooit midden in een woord."""
    t = re.sub(r"\s+", " ", t).strip()
    if len(t) <= n:
        return t
    knip = t[:n]
    z = max(knip.rfind(". "), knip.rfind("! "), knip.rfind("? "))
    if z >= n * 0.4:
        return knip[:z + 1]
    return knip.rsplit(" ", 1)[0].rstrip(" ,;:-") + "…"


FR_LABELS = {"taille": "Maat", "couleur": "Kleur", "poids": "Gewicht", "longueur": "Lengte", "largeur": "Breedte", "hauteur": "Hoogte",
             "matière": "Materiaal", "matiere": "Materiaal", "marque": "Merk", "diamètre": "Diameter", "diametre": "Diameter",
             "épaisseur": "Dikte", "epaisseur": "Dikte", "pointure": "Schoenmaat", "quantité": "Aantal", "quantite": "Aantal", "référence": "Referentie"}


def _eenheid(v):
    return _inkorten(v, 400)


def kenmerken(p, tak=None):
    """Geeft {'omschrijving', 'punten', 'specs'} uit de productbeschrijving, plus waarden uit titel en gewicht."""
    specs, punten, tekstregels, gezien = [], [], [], set()
    prefix = ""
    multi = []          # tabelrijen met meerdere kolommen (bv. tubings die op meerdere rackets passen)

    def voeg(l, v):
        l = _label((prefix + " – " if prefix else "") + _label(l)); v = _eenheid(v).rstrip(".")
        if l and v and l.lower() not in gezien and len(l) <= 40:
            gezien.add(l.lower()); specs.append([l, v])

    for r in _regels(p.get("body_html")):
        bullet = r.startswith("•") or bool(re.match(r"^[-–·]\s+\S", r))
        r2 = re.sub(r"^[•\-–·]\s*", "", r).strip()
        # reclamezinnen weglaten (zin per zin), de rest blijft
        zinnen = re.split(r"(?<=[.!?])\s+", r2)
        zinnen = [z for z in zinnen if not any(w in z.lower() for w in PROMO_WOORDEN)]
        r2 = " ".join(zinnen).strip()
        if not r2:
            continue
        if re.fullmatch(r"[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ\s&/\-]{2,30}:?", r2):     # kopje in hoofdletters, bv. GARANTIE:
            prefix = r2.strip(": ").capitalize(); continue
        if not bullet:
            prefix = ""
        if not bullet and len(r2) <= 32 and not re.search(r"[.!?:|]", r2) and r2.lower().rstrip(" :") in KOPPEN:
            continue                                     # losse kopjes zoals 'Kenmerken'
        r = ("• " if bullet else "") + r2
        if " | " in r2:                                  # tabelrij: label | waarde
            cellen = [c.strip() for c in r2.split(" | ") if c.strip() and c.strip() not in ("|", "-", "–")]
            if len(cellen) >= 4:
                multi.append(cellen); continue
            if len(cellen) >= 2:
                voeg("Referentie van het racket" if re.match(r"(?i)ref", cellen[0]) and multi else cellen[0], " / ".join(cellen[1:]) if re.match(r"(?i)ref", cellen[0]) else " ".join(cellen[1:])); continue
        m = re.match(r"^([^:]{2,40}):\s*(.{1,200})$", r2)
        if m and not re.search(r"[.!?]\s", m.group(1)):
            voeg(m.group(1), m.group(2)); continue
        if bullet:
            if len(r2) <= 160:
                punten.append(r2)
            continue
        tekstregels.append(r2)
    tabel = None
    if multi:
        n = len(multi[0])
        rijen_t = [r for r in multi if len(r) == n]
        for r in multi:
            if len(r) != n:
                voeg(r[0], " / ".join(r[1:]))
        if len(rijen_t) >= 2:
            tabel = {"kop": rijen_t[0], "rijen": rijen_t[1:]}
        else:
            for r in rijen_t:
                voeg(r[0], " / ".join(r[1:]))
    # afgeleid uit de titel
    t = p.get("title") or ""
    def titel(patroon, label, fmt):
        m = re.search(patroon, t, re.IGNORECASE)
        if m: voeg(label, fmt(m))
    titel(r"(\d+(?:[.,]\d+)?)\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)\s*(m|cm|mm)\b", "Afmetingen", lambda m: f"{m.group(1)} x {m.group(2)} {m.group(3)}")
    titel(r"(\d+(?:[.,]\d+)?)\s*(?:meter|m)\b", "Lengte", lambda m: f"{m.group(1)} m")
    titel(r"(\d+)\s*(?:kokers|koker|tubes|buizen|bipacks|multipacks)\s*(?:van|met)\s*(\d+)", "Inhoud", lambda m: f"{m.group(1)} kokers van {m.group(2)} ballen ({int(m.group(1)) * int(m.group(2))} ballen)")
    titel(r"(\d+)\s*ballen", "Inhoud", lambda m: f"{m.group(1)} ballen")
    titel(r"(\d+)\s*(?:stuks|st\.|pcs)\b", "Aantal in verpakking", lambda m: f"{m.group(1)} stuks")
    titel(r"(?<!\d\s)(?<!\d)\b(?:x|set van)\s?(\d{1,3})\b(?!\s?(?:cm|mm|m\b|x))", "Verpakking", lambda m: f"{m.group(1)} stuks")
    titel(r"(\d+(?:[.,]\d+)?)\s*kg\b", "Gewicht", lambda m: f"{m.group(1)} kg")
    if "afmetingen" not in gezien:
        titel(r"(\d+(?:[.,]\d+)?)\s*cm\b", "Afmeting", lambda m: f"{m.group(1)} cm")
    # materiaal, capaciteit en afmetingen uit de beschrijving (enkel als het artikel ze nog niet heeft)
    if tak != "Snaren" and tak != "Rackets":
        bron2 = (re.sub(r"<[^>]+>", " ", p.get("body_html") or "") + " " + t).lower()
        if "materiaal" not in gezien and "materialen" not in gezien:
            MAT = [("roestvrij staal", "Roestvrij staal"), ("rvs", "Roestvrij staal"), ("gegalvaniseerd", "Gegalvaniseerd staal"), ("staal", "Staal"), ("aluminium", "Aluminium"),
                   ("polyethyleen", "Polyethyleen"), ("polypropyleen", "Polypropyleen"), ("pvc", "PVC"), ("kunststof", "Kunststof"), ("plastic", "Kunststof"), ("rubber", "Rubber"),
                   ("hout", "Hout"), ("beuken", "Beukenhout"), ("katoen", "Katoen"), ("nylon", "Nylon"), ("polyester", "Polyester"), ("neopreen", "Neopreen"), ("schuim", "Schuim"),
                   ("eva", "EVA-schuim"), ("siliconen", "Siliconen"), ("leder", "Leder"), ("carbon", "Carbon"), ("glasvezel", "Glasvezel"), ("hars", "Hars"), ("metaal", "Metaal"), ("beton", "Beton")]
            gev = []
            for w, naam in MAT:
                if re.search(r"(?<![a-zà-ÿ])" + re.escape(w) + r"(?![a-zà-ÿ])", bron2) and naam not in gev and not any(naam != g and naam.split()[-1].lower() in g.lower() for g in gev):
                    gev.append(naam)
            if gev:
                voeg("Materiaal", ", ".join(gev[:3]))
        m2 = re.search(r"(?:capaciteit|bevat|biedt plaats aan|ruimte voor|tot)\s*(?:van\s*)?(?:ongeveer\s*|circa\s*|ca\.?\s*)?(\d{2,3})\s*(?:tennis)?ballen", bron2)
        if m2 and "capaciteit" not in gezien:
            voeg("Capaciteit", f"{m2.group(1)} ballen")
        if "afmetingen" not in gezien:
            m3 = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)(?:\s*(?:x|×)\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)\b", bron2)
            if m3:
                voeg("Afmetingen", " x ".join(x for x in m3.groups()[:3] if x) + " " + m3.group(4))
        m4 = re.search(r"(?:gewicht|weegt|weight)[^0-9]{0,20}(\d+(?:[.,]\d+)?)\s*(kg|g|gram)\b", bron2)
        if m4 and "gewicht" not in gezien and not multi:
            voeg("Gewicht", f"{m4.group(1)} {'g' if m4.group(2) in ('g', 'gram') else 'kg'}")
    # opties van het artikel (dikte, kleur, maat, ...): geven vaak de belangrijkste technische keuze
    for o in (p.get("options") or []):
        naam = o.get("name") if isinstance(o, dict) else None
        waarden = [str(x).strip() for x in ((o.get("values") if isinstance(o, dict) else None) or []) if str(x).strip()]
        if not naam or naam.lower() in ("title", "titel") or not waarden or waarden == ["Default Title"]:
            continue
        if len(waarden) > 1:      # meerdere keuzes: die lijst is nuttiger dan één waarde uit de tekst
            specs[:] = [x for x in specs if x[0].lower() != _label(naam).lower()]; gezien.discard(_label(naam).lower())
        voeg(naam, _inkorten(" · ".join(waarden), 160))
    # soort snaar uit titel, labels en tekst
    if tak == "Snaren":
        bron = (zoektekst(p) + " " + (p.get("body_html") or "")).lower()
        soorten = [("Polyester", ["polyester", "poly "]), ("Multifilament", ["multifilament", "multi-filament"]),
                   ("Natuurdarm", ["natuurdarm", "naturel", "boyau", "darmsnaar", "darmsnaren"]), ("Synthetische darm", ["synthetisch", "syntheti"]),
                   ("Kevlar", ["kevlar"])]
        gevonden = [naam for naam, ws in soorten if any(w in bron for w in ws)]
        if gevonden:
            voeg("Soort snaar", " / ".join(gevonden[:2]))
    # gewicht uit de varianten (gram)
    gr = {round(v.get("grams") or 0) for v in p.get("variants", []) if (v.get("grams") or 0) > 0}
    if len(gr) == 1 and "gewicht" not in gezien:
        g = gr.pop()
        voeg("Gewicht (verzending)", f"{g / 1000:.2f} kg".replace(".", ",") if g >= 1000 else f"{g} g")
    omschr = " ".join(tekstregels)
    machine = tak in ("Bespanmachines", "Ballenmachines")      # machines: zo veel mogelijk info, niets afkappen
    mx = 3000 if machine else 600
    if len(omschr) > mx:
        omschr = omschr[:mx].rsplit(". ", 1)[0] + "." if ". " in omschr[:mx] else omschr[:mx].rsplit(" ", 1)[0] + "…"
    return {"omschrijving": omschr, "punten": punten[:60 if machine else 10], "specs": specs[:60 if machine else 16], "tabel": tabel}



def adviesprijs_incl(v):
    """Adviesprijs incl. BTW: de hoogste van de tennispro-prijs en de doorgestreepte prijs."""
    p = float(v["price"])
    c = float(v["compare_at_price"]) if v.get("compare_at_price") else 0.0
    return round(max(p, c), 2)


DIKTE_NAMEN = ["dikte", "gauge", "diameter", "épaisseur", "epaisseur"]
KLEUR_NAMEN = ["kleur", "color", "colour", "couleur"]
KLEUR_WOORDEN = ["zwart", "wit", "geel", "rood", "blauw", "groen", "oranje", "roze", "zilver", "grijs", "paars", "naturel", "goud", "bruin"]


KLEUR_VERTALING = {
    "noir": "Zwart", "black": "Zwart", "zwart": "Zwart", "blanc": "Wit", "white": "Wit", "wit": "Wit", "jaune": "Geel", "yellow": "Geel", "geel": "Geel",
    "rouge": "Rood", "red": "Rood", "rood": "Rood", "bleu": "Blauw", "blue": "Blauw", "blauw": "Blauw", "vert": "Groen", "green": "Groen", "groen": "Groen",
    "orange": "Oranje", "oranje": "Oranje", "rose": "Roze", "pink": "Roze", "roze": "Roze", "fuchsia": "Roze", "violet": "Paars", "mauve": "Paars", "purple": "Paars", "paars": "Paars",
    "gris": "Grijs", "grey": "Grijs", "gray": "Grijs", "grijs": "Grijs", "argent": "Zilver", "silver": "Zilver", "zilver": "Zilver", "or": "", "gold": "Goud", "goud": "Goud",
    "marron": "Bruin", "brun": "Bruin", "brown": "Bruin", "bruin": "Bruin", "marine": "Marineblauw", "navy": "Marineblauw", "turquoise": "Turquoise", "fluo": "Fluo",
    "lime": "Lime", "beige": "Beige", "bordeaux": "Bordeaux", "anthracite": "Antraciet", "multicolore": "Meerkleurig", "multicolor": "Meerkleurig", "multi": "Meerkleurig",
    "mix": "Meerkleurig", "assorti": "Meerkleurig", "assortis": "Meerkleurig", "camo": "Camouflage", "transparent": "Transparant", "natural": "Naturel", "naturel": "Naturel",
}


def kleur_uit_foto(url):
    """Tennispro zet de kleur in de bestandsnaam van de foto, bv. '..._312400080_rose_1.webp' of '..._noir-blanc_1.webp'."""
    naam = (url or "").split("?")[0].rsplit("/", 1)[-1].lower()
    m = re.search(r"_\d{5,}_([a-z]+(?:[-_][a-z]+)*)_\d+\.(?:webp|jpe?g|png)$", naam)
    if not m:
        return []
    uit = []
    for w in re.split(r"[-_]", m.group(1)):
        k = KLEUR_VERTALING.get(w, "")
        if k and k not in uit:
            uit.append(k)
    return uit


KLEUR_CODES = {"BK": "Zwart", "WH": "Wit", "BL": "Blauw", "GN": "Groen", "OR": "Oranje", "PK": "Roze", "YE": "Geel", "YW": "Geel", "RD": "Rood", "PU": "Paars",
               "NV": "Marineblauw", "GR": "Grijs", "MX": "Meerkleurig", "MIX": "Meerkleurig", "WHT": "Wit", "BLK": "Zwart", "SL": "Zilver", "GD": "Goud"}


def kleur_uit_tags(tags):
    """Kleurcodes in de labels, bv. ['285345-BK', '285345-WH', 'YGroup_285345-BK']: de groepscode (YGroup_) is de basiskleur, een andere code
    met dezelfde voorloper is de kleur van dit artikel."""
    tags = [str(t) for t in (tags or [])]
    basis = next((t[len("YGroup_"):] for t in tags if t.startswith("YGroup_")), "")
    if not basis:
        return []
    def deel(t):
        m = re.match(r"^(.*?)-([A-Za-z]{2,7})(?:-\d+)?$", t)
        return (m.group(1), m.group(2).upper()) if m else None
    b = deel(basis)
    if not b:
        return []
    codes = [c for t in tags if not t.startswith("YGroup_") and t != basis for d in [deel(t)] if d and d[0] == b[0] for c in [d[1]]]
    code = codes[0] if codes else b[1]
    naam = KLEUR_CODES.get(code) or KLEUR_VERTALING.get(code.lower(), "")
    return [naam] if naam else []


def _dikte(w):
    m = re.search(r"(\d)[.,](\d{1,2})", str(w))
    if not m:
        return str(w).strip()
    return f"{m.group(1)},{m.group(2).ljust(2, '0')} mm"


VERPAKKING_NAMEN = ["verpakking", "pack", "aantal", "inhoud", "conditionnement"]


def opties_van(p, v):
    """Dikte, kleur en verpakking van een variant (uit de opties van het artikel)."""
    uit = {"dikte": "", "kleur": "", "verpakking": ""}
    for n, o in enumerate(p.get("options") or []):
        naam = (o.get("name") if isinstance(o, dict) else str(o) or "").lower()
        waarde = (v.get(f"option{n + 1}") or "").strip()
        if not waarde or waarde == "Default Title":
            continue
        if any(x in naam for x in DIKTE_NAMEN):
            uit["dikte"] = _dikte(waarde)
        elif any(x in naam for x in KLEUR_NAMEN):
            uit["kleur"] = waarde.strip().capitalize() if waarde.islower() else waarde.strip()
        elif any(x in naam for x in VERPAKKING_NAMEN):
            m = re.search(r"\d+", waarde)
            uit["verpakking"] = f"{int(m.group(0))} stuks" if m else waarde.strip()
    if not uit["dikte"]:       # samengestelde optie, bv. "Beige / 1.25mm"
        m = re.search(r"(?:^|[\s/])(\d[.,]\d{1,2})\s*mm\b", " / ".join(str(v.get(f"option{i}") or "") for i in (1, 2, 3)), re.I)
        if m:
            uit["dikte"] = _dikte(m.group(1))
            if not uit["kleur"]:
                eerste = str(v.get("option1") or "").split("/")[0].strip()
                if eerste and not re.search(r"\d\s*mm", eerste, re.I):
                    uit["kleur"] = eerste.capitalize() if eerste.islower() else eerste
    return uit


def bouw(p, tak, sub):
    kk = kenmerken(p, tak)
    varianten = [
        {
            "id": v.get("id"),
            "naam": v["title"],
            "sku": v.get("sku"),
            "prijs": round(adviesprijs_incl(v) / BTW_FACTOR, 2),          # adviesprijs excl. BTW
            "prijs_incl": adviesprijs_incl(v),                             # adviesprijs incl. BTW
            "tennispro_prijs_incl": round(float(v["price"]), 2),
            "oude_prijs": None,
            "op_voorraad": bool(v.get("available")),
            **opties_van(p, v),
        }
        for v in p["variants"]
    ]
    diktes = sorted({v["dikte"] for v in varianten if v["dikte"]}, key=lambda x: (not x[:1].isdigit(), x))
    kleuren = sorted({v["kleur"] for v in varianten if v["kleur"]})
    verpakkingen = sorted({v["verpakking"] for v in varianten if v["verpakking"]}, key=lambda x: (int(x.split()[0]) if x.split()[0].isdigit() else 10**6, x))
    titel_l = (p.get("title") or "").lower()
    if tak == "Accessoires" and not verpakkingen:          # bv. 'Overgrips Wilson Pro X12' of 'Pack van 3'
        m = re.search(r"(?<![a-z0-9])x\s?(\d{1,3})(?![a-z0-9])", titel_l) or re.search(r"(\d{1,3})\s*(?:stuks|pack|st\.)", titel_l)
        if m and int(m.group(1)) >= 1:
            verpakkingen = [f"{int(m.group(1))} stuks"]
    if tak == "Ballen" and not verpakkingen:               # bv. 'Doos 18 bipacks van 4' of 'Bipack van 4 ... ballen'
        m = re.search(r"(\d+)\s*(?:kokers|koker|tubes|buizen|bipacks|multipacks|blikken)\s*(?:van|met|x)\s*(\d+)", titel_l)
        m2 = re.search(r"(?:bipack|koker|tube|buis|blik|pack)\s*(?:van|met|x)?\s*(\d)\b", titel_l) or re.search(r"(?<![\d.])(\d{1,3})\s*ballen", titel_l)
        if m and int(m.group(1)) > 1:
            verpakkingen = [f"Doos: {int(m.group(1))} kokers van {int(m.group(2))}"]
        elif m2:
            verpakkingen = [f"Koker van {int(m2.group(1))} ballen" if int(m2.group(1)) <= 6 else f"{int(m2.group(1))} ballen"]
    if tak in ("Snaren", "Accessoires", "Ballen"):
        if tak == "Snaren" and not diktes:       # geen optie 'dikte': dan uit de titel (bv. 1.25 mm)
            m = re.search(r"(\d[.,]\d{1,2})\s*mm", titel_l)
            if m:
                diktes = [_dikte(m.group(1))]
            if not diktes:       # variant- of optiewaarden ('1.25mm', '16L'), daarna de beschrijving ('Dikte: 1,25 mm')
                waarden = [str(x) for o in (p.get("options") or []) if isinstance(o, dict) for x in (o.get("values") or [])] + [v["naam"] for v in varianten]
                gev = sorted({_dikte(mm.group(1)) for w in waarden for mm in [re.search(r"(\d[.,]\d{1,2})\s*mm", w.lower())] if mm})
                if not gev:
                    mm = re.search(r"(?:dikte|diameter|gauge|épaisseur)[^0-9]{0,20}(\d[.,]\d{1,2})\s*(?:mm)?", (p.get("body_html") or "").lower())
                    gev = [_dikte(mm.group(1))] if mm else []
                diktes = gev
        if not kleuren:
            gevonden = [k for k in KLEUR_WOORDEN if re.search(r"(?<![a-z])" + k + r"(?![a-z])", titel_l)]
            if gevonden:
                kleuren = [gevonden[0].capitalize()]
        if not kleuren and tak in ("Accessoires", "Ballen", "Snaren") and p.get("images"):
            kleuren = kleur_uit_foto(p["images"][0].get("src"))
        if not kleuren and tak in ("Accessoires", "Ballen", "Snaren"):
            kleuren = kleur_uit_tags(p.get("tags") if isinstance(p.get("tags"), list) else str(p.get("tags") or "").split(","))
    return {
        "titel": p["title"],
        "merk": p.get("vendor"),
        "url": f"{SHOP}/products/{p['handle']}",
        "foto": p["images"][0]["src"] if p["images"] else None,
        "fotos": [i["src"] for i in p["images"]][:4],
        "categorie": tak,
        "sub": sub,
        "tags": p.get("tags", []),
        "type": p.get("product_type"),
        "beschrijving": kk["omschrijving"],
        "punten": kk["punten"],
        "specs": kk["specs"],
        **({"tabel": kk["tabel"]} if kk.get("tabel") else {}),
        "prijs": min(v["prijs"] for v in varianten),
        "prijs_incl": min(v["prijs_incl"] for v in varianten),
        "oude_prijs": None,
        "op_voorraad": any(v["op_voorraad"] for v in varianten),
        "varianten": varianten,
        "diktes": diktes,
        "kleuren": kleuren,
        "verpakkingen": verpakkingen,
        "_handle": p["handle"],
    }


# ---------- eigen aanpassingen (aanpassingen.csv) en overzicht (producten-overzicht.csv) ----------
import csv
OVERZICHT_KOLOMMEN = ["ref", "titel", "merk", "categorie", "sub", "adviesprijs_incl", "tennispro_prijs_incl", "prijs_excl_btw", "voorraad", "kenmerken", "specificaties", "beschrijving", "aangepast"]
AANPASSING_KOLOMMEN = ["ref", "titel", "beschrijving", "kenmerken", "kenmerken+", "kenmerken-", "specificaties", "specificaties+", "specificaties-", "categorie", "sub", "merk", "foto", "verbergen"]
GELDIGE_TAKKEN = {t for t, _, _ in REGELS} | {"Rackets"}


def _lees_csv(pad):
    try:
        with open(pad, "rb") as f:
            ruw = f.read()
    except FileNotFoundError:
        return []
    try:
        tekst_ = ruw.decode("utf-8-sig")
    except UnicodeDecodeError:
        tekst_ = ruw.decode("cp1252", errors="replace")      # Excel op Windows bewaart vaak zo
    eerste = tekst_.splitlines()[0] if tekst_.strip() else ""
    delim = ";" if eerste.count(";") >= eerste.count(",") else ","
    return [{(k or "").strip().lower(): (v or "").strip() for k, v in rij.items()} for rij in csv.DictReader(tekst_.splitlines(), delimiter=delim)]


# Eigen-label artikelen van tennispro tonen we onder onze eigen naam (Torisport).
# Snaren, ballen, accessoires (grips, overgrips, dempers, ...) blijven 'Tennispro'.
# Artikelen waarop de naam Tennispro op de foto staat (handdoek, ...) ook.
MERK_OMZETTING = {"tennispro": "Torisport", "larde sports": "Torisport", "larde sport": "Torisport", "lardesports": "Torisport", "lardesport": "Torisport", "larde": "Torisport"}
MERK_OMZETTEN_IN = {"Terreinmateriaal", "Trainersmateriaal"}
MERK_BLIJFT_WOORDEN = ["handdoek", "towel", "zweetband", "polsband", "muts", "pet ", "cap ", "shirt", "t-shirt", "polo", "sweater", "hoodie", "jas ", "tas ", "rugzak", "short", "rok "]


def merk_omzetten(lijst):
    n = 0
    for p in lijst:
        nieuw = MERK_OMZETTING.get((p.get("merk") or "").strip().lower())
        if not nieuw or p.get("categorie") not in MERK_OMZETTEN_IN:
            continue
        zoek = " " + (p.get("titel") or "").lower() + " " + (p.get("type") or "").lower() + " "
        if any(w in zoek for w in MERK_BLIJFT_WOORDEN):
            continue
        p["merk"] = nieuw; n += 1
    print(f"Merk omgezet naar Torisport bij {n} artikelen")
    return lijst


def pas_vertalingen_toe(lijst, pad="vertalingen.csv"):
    """Verbetert foute vertalingen van tennispro (die is machinaal vertaald) in titels, beschrijving, kenmerken en specificaties.
    vertalingen.csv: kolommen 'fout;juist'. Hoofdletters blijven behouden (Snarenspanner -> Lijnspanner)."""
    rijen = [(r.get("fout", ""), r.get("juist", "")) for r in _lees_csv(pad) if r.get("fout")]
    if not rijen:
        return lijst
    regels = [(re.compile(r"(?<![a-zà-ÿ])" + re.escape(f) + r"(?![a-zà-ÿ])", re.IGNORECASE), j) for f, j in rijen]

    def eenheden(t):
        # schrijfwijze: 2M -> 2 m, 50Cm -> 50 cm, 500Gr -> 500 g, 60Cm*46Cm -> 60 x 46 cm, Diam -> diameter
        t = re.sub(r"(\d)\s*(?:Cm|CM)\s*[*xX]\s*(\d)", r"\1 x \2", t)
        t = re.sub(r"(\d)\s*[*×]\s*(\d)", r"\1 x \2", t)
        t = re.sub(r"\s+X\s+(?=\d)", " x ", t)
        t = re.sub(r"(\d)\s*(Cm|CM)\b", r"\1 cm", t)
        t = re.sub(r"(\d)\s*(Mm|MM)\b", r"\1 mm", t)
        t = re.sub(r"(\d)\s*(Kg|KG)\b", r"\1 kg", t)
        t = re.sub(r"(\d)\s*(Ml|ML|mL)\b", r"\1 ml", t)
        t = re.sub(r"(\d)\s*(Cl|CL)\b", r"\1 cl", t)
        t = re.sub(r"(\d)\s*(Gr|GR|Gram)\b", r"\1 g", t)
        t = re.sub(r"(\d)\s*M\b(?!\w)", r"\1 m", t)
        t = re.sub(r"\bDiam\.?(?=\s)", "diameter", t)
        return t

    def fix(t):
        if not isinstance(t, str) or not t:
            return t
        if t is not None and len(t) < 160:
            t = eenheden(t)
        for rx, j in regels:
            def vervang(m, j=j):
                w = m.group(0)
                return j.upper() if w.isupper() and len(w) > 1 else (j[:1].upper() + j[1:] if w[:1].isupper() else j)
            t = rx.sub(vervang, t)
        return t
    n = 0
    for p in lijst:
        voor = (p.get("titel"), p.get("beschrijving"))
        p["titel"] = fix(p.get("titel"))
        if p.get("categorie") == "Ballen" and p.get("titel"):          # uniforme verpakkingsnamen: koker/tube, bipack, polybag, ton
            p["titel"] = re.sub(r"\b(?:zakjes|zakken|poly ?bags)\b", lambda m: "Polybags" if m.group(0)[0].isupper() else "polybags", p["titel"], flags=re.I)
            p["titel"] = re.sub(r"\b(?:zakje|zak|poly ?bag)\b", lambda m: "Polybag" if m.group(0)[0].isupper() else "polybag", p["titel"], flags=re.I)
            p["titel"] = re.sub(r"(?i)\bbaril\s*(\d+)", r"Ton met \1", p["titel"])
            p["titel"] = re.sub(r"(?i)\bbaril\b", "Ton", p["titel"])
            p["titel"] = re.sub(r"\b(vat|vaten|ton|tonnen|emmer)\b(?=\s*(?:van|met)?\s*\d)", lambda m: "Ton" if m.group(0)[0].isupper() else "ton", p["titel"], flags=re.I)
            p["titel"] = re.sub(r"^(Ton)\s+(\d)", r"\1 van \2", p["titel"])
            p["titel"] = re.sub(r"(?i)^navulling\s+(\d+)\s+balle[n]?\b", r"Polybag van \1 ballen", p["titel"])
        if p.get("categorie") == "Snaren" and re.match(r"(?i)spoel\b", p["titel"] or ""):
            p["titel"] = re.sub(r"(?i)^spoel\b", "Rol", p["titel"])
        p["beschrijving"] = fix(p.get("beschrijving"))
        p["punten"] = [fix(x) for x in (p.get("punten") or [])]
        if p.get("tabel"):
            p["tabel"] = {"kop": [fix(x) for x in p["tabel"]["kop"]], "rijen": [[fix(x) for x in r] for r in p["tabel"]["rijen"]]}
        p["specs"] = [[fix(a), fix(b)] for a, b in (p.get("specs") or [])]
        n += voor != (p["titel"], p["beschrijving"])
    print(f"Vertalingen verbeterd bij {n} artikelen")
    return lijst


def pas_aanpassingen_toe(lijst, pad="aanpassingen.csv"):
    """Past de rijen uit aanpassingen.csv toe. Een lege cel betekent: laat zoals het is."""
    rijen = _lees_csv(pad)
    if not rijen:
        return lijst, set()
    index = {}
    for n, p in enumerate(lijst):
        for v in p["varianten"]:
            if v.get("sku"):
                index.setdefault(str(v["sku"]).strip().lower(), n)
        index.setdefault((p["titel"] or "").strip().lower(), n)
    aangepast, verberg = set(), set()
    for rij in rijen:
        for ref in [r.strip().lower() for r in rij.get("ref", "").split(",") if r.strip()]:
            n = index.get(ref)
            if n is None:
                print(f"! aanpassingen.csv: artikel '{ref}' niet gevonden")
                continue
            p = lijst[n]; aangepast.add(n)
            if rij.get("verbergen", "").lower() in ("ja", "x", "1", "true", "yes"):
                verberg.add(n); continue
            if rij.get("titel"): p["titel"] = rij["titel"]
            if rij.get("merk"): p["merk"] = rij["merk"]
            if rij.get("beschrijving"): p["beschrijving"] = rij["beschrijving"]; p["_eigen_besch"] = True
            if rij.get("kenmerken"): p["punten"] = [x.strip() for x in rij["kenmerken"].split("|") if x.strip()]
            if rij.get("specificaties"):
                p["specs"] = [[a.strip(), b.strip()] for a, _, b in (x.partition("=") for x in rij["specificaties"].split("|")) if a.strip() and b.strip()]
            # toevoegen (+) en verwijderen (-) zonder de rest te herschrijven
            def delen(cel):
                return [x.strip() for x in cel.split("|") if x.strip()]
            for x in delen(rij.get("kenmerken+", "")):
                if x not in p["punten"]: p["punten"].append(x)
            weg = {x.lower() for x in delen(rij.get("kenmerken-", ""))}
            if weg: p["punten"] = [x for x in p["punten"] if x.lower() not in weg]
            for x in delen(rij.get("specificaties+", "")):
                a, _, b = x.partition("=")
                if a.strip() and b.strip():
                    p["specs"] = [s_ for s_ in p["specs"] if s_[0].lower() != a.strip().lower()] + [[a.strip(), b.strip()]]
            weg = {x.lower() for x in delen(rij.get("specificaties-", ""))}
            if weg: p["specs"] = [s_ for s_ in p["specs"] if s_[0].lower() not in weg]
            if rij.get("categorie"):
                if rij["categorie"] in GELDIGE_TAKKEN:
                    p["categorie"] = rij["categorie"]; p["sub"] = rij.get("sub") or None
                else:
                    print(f"! aanpassingen.csv: categorie '{rij['categorie']}' bestaat niet (kies uit: {', '.join(sorted(GELDIGE_TAKKEN))})")
            elif rij.get("sub"):
                p["sub"] = rij["sub"]
            if rij.get("foto"):
                p["foto"] = rij["foto"]; p["fotos"] = [rij["foto"]] + [f for f in (p.get("fotos") or []) if f != rij["foto"]][:3]
    print(f"Aanpassingen toegepast op {len(aangepast)} artikelen ({len(verberg)} verborgen)")
    return [p for n, p in enumerate(lijst) if n not in verberg], aangepast


def pas_snarenprofielen_toe(lijst, pad="snarenprofielen.csv"):
    """Eigen beoordeling per snaar voor de Snarenhulp: cijfers 1 tot 5 en voor- en nadelen (gescheiden met |).
    Een lege cel betekent: gebruik de standaardwaarde voor dat soort snaar."""
    n = 0
    rijen = _lees_csv(pad)
    if not rijen:
        return lijst
    index = {}
    for i, p in enumerate(lijst):
        for v in p["varianten"]:
            if v.get("sku"):
                index.setdefault(str(v["sku"]).strip().lower(), i)
        index.setdefault((p["titel"] or "").strip().lower(), i)
    for rij in rijen:
        for ref in [r.strip().lower() for r in rij.get("ref", "").split(",") if r.strip()]:
            i = index.get(ref)
            if i is None:
                print(f"! snarenprofielen.csv: artikel '{ref}' niet gevonden")
                continue
            prof = {}
            for k in ("controle", "kracht", "comfort", "spin", "duurzaamheid"):
                if rij.get(k, "").isdigit() and 1 <= int(rij[k]) <= 5:
                    prof[k] = int(rij[k])
            for k in ("voordelen", "nadelen"):
                if rij.get(k):
                    prof[k] = [x.strip() for x in rij[k].split("|") if x.strip()]
            if prof:
                lijst[i]["profiel"] = prof; n += 1
    print(f"Snarenprofielen toegepast op {n} artikelen")
    return lijst


def schrijf_overzicht(lijst, aangepast_titels):
    with open("producten-overzicht.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(OVERZICHT_KOLOMMEN)
        for p in lijst:
            skus = [str(v["sku"]) for v in p["varianten"] if v.get("sku")]
            w.writerow([skus[0] if skus else "", p["titel"], p.get("merk") or "", p["categorie"], p.get("sub") or "",
                        str(p["varianten"][0]["prijs_incl"]).replace(".", ","), str(p["varianten"][0]["tennispro_prijs_incl"]).replace(".", ","), str(p["varianten"][0]["prijs"]).replace(".", ","),
                        "ja" if p["op_voorraad"] else "nee", " | ".join(p.get("punten") or []),
                        " | ".join(f"{a}={b}" for a, b in (p.get("specs") or [])), p.get("beschrijving") or "",
                        "ja" if p["titel"] in aangepast_titels else ""])



# ---------- collecties van de winkel volgen ----------
# De productlijst van tennispro (zoals "Mandjes voor tennisballen") is de beste bron voor de indeling: we lezen die
# collecties zelf uit, ook de artikelen die niet in /products.json staan, en delen ze in volgens de collectienaam.
# (woorden in de naam of het adres van de collectie, tak, vaste subcategorie of None = bepaal per artikel)
COLLECTIE_REGELS = [
    (["mandje", "ballenmand", "ballenkar", "ballentrolley", "ball cart", "paniers", "panier à balles", "paniers à balles"],
     "Trainersmateriaal", "Ballenmanden & trolleys"),
    (["ballenbuis", "ballenbuizen", "ballenophaler", "ballenrapper", "ballenverzamel", "ramasse"],
     "Trainersmateriaal", "Ballenrappers & ballenvangers"),
    (["kegel", "pionnen", "hoepel", "markeerschijf"], "Trainersmateriaal", "Kegels, pionnen & hoepels"),
    (["ladder", "coördinatie", "coordinatie"], "Trainersmateriaal", "Ladders & coördinatie"),
    (["minitennis", "mini tennis"], "Trainersmateriaal", "Minitennis & jeugd"),
    (["radar"], "Trainersmateriaal", "Radars"),
    (["borstel", "sleepnet", "veegnet"], "Terreinmateriaal", "Borstels & sleepnetten"),
    (["tennisnet", "netpalen", "tennispalen"], "Terreinmateriaal", "Netten & palen"),
    (["scorebord"], "Terreinmateriaal", "Scoreborden"),
    (["zijlijn", "netlijn", "markeringslijn", "vloermarkering", "re:(?<![a-zà-ÿ])lijnen"], "Terreinmateriaal", "Lijnen"),
    (["medaille", "trofee", "trophée", "beker", "beloning"], "Trainersmateriaal", "Medailles & prijzen"),
    (["scheidsrechter", "stoelen"], "Terreinmateriaal", "Stoelen & banken"),
    (["ballenmachine", "ballenkanon", "lance-balles", "ball machine", "balwerper"], "Ballenmachines", None),
    (["bespanmachine", "bespanmachines", "machines a corder", "machine a corder", "machines à corder", "machine à corder", "stringing machine", "bespangereedschap", "bespantang"],
     "Bespanmachines", None),
    # Gezondheid en drinkflessen. De naam bij tennispro is deels Frans ('Parafarmacie'): wij tonen 'Gezondheid & herstel'
    (["parafarmacie", "parapharmacie", "gezondheid", "herstel", "blessure", "sante", "santé"], "Accessoires", "Gezondheid & herstel"),
    (["tennisfles", "tennisflessen", "tennisbidon", "tennisbidons", "drinkfles", "drinkflessen", "waterfles", "bidon", "gourde"], "Accessoires", "Drinkflessen"),
    # Accessoires voor rackets: de subcollecties van tennispro
    (["overgrip"], "Accessoires", "Overgrips"),
    (["trillingsdemper", "vibrastop"], "Accessoires", "Trillingsdempers"),
    (["loodstrip", "loodband", "loodrol"], "Accessoires", "Loodband & balancer"),
    (["beschermstrip", "beschermband", "beschermingsband"], "Accessoires", "Beschermtape"),
    (["tubingset", "vervangende tubing", "tubing", "doppen", "uiteinden"], "Accessoires", "Tubings, grommets & bumpers"),
    (["spanningsmeter", "gripvergroter", "handvatvergroter", "transpirant", "bespanaccessoire", "bespaaraccessoire"], "Accessoires", "Overig"),
    (["re:(?<![a-zà-ÿ])(?:basis|tennis)?grips?(?![a-zà-ÿ])"], "Accessoires", "Basisgrips"),
    (["spoel", "bobine", "bespanrol"], "Snaren", "Snaren op rol"),
    # Alleen echte snarencollecties: 'Rackets zonder snaren' of 'Rackets met snaren' horen hier NIET bij
    (["tennissnaren", "tennis snaren", "re:^snaren", "re:(?<!zonder )(?<!met )(?<!voor )(?<!en )(?<!bespannen met )(?<![a-zà-ÿ])snaren(?![a-zà-ÿ])"], "Snaren", None),
    (["tennisballen", "balles de tennis"], "Ballen", None),
    (["terreinmateriaal", "kort materiaal", "clubmateriaal", "materiaal voor de baan"], "Terreinmateriaal", None),
    (["trainersmateriaal", "trainingsmateriaal"], "Trainersmateriaal", None),
    (["tennisaccessoires", "racketaccessoires", "accessoires voor rackets", "accessoires voor tennisrackets"], "Accessoires", None),
]
COLLECTIE_NEGEREN = ["padel", "pickleball", "badminton", "squash", "tas", "rugzak", "kleding", "racket", "rackets", "raquette", "raquettes", "schoenen", "chaussures"]
SNAAR_WOORDEN = ["snaar", "snaren", "cordage", "string", "bespanning", "spoel", "bobine"]


BOEK_RE = re.compile(r"(?:boek|boeken|boekje|boekjes|schrift|schriften|(?<![a-zà-ÿ])(?:livre|livres|cahier|cahiers|roman|magazine|tijdschrift|agenda|kalender|calendrier))(?![a-zà-ÿ])")


KLEDING_RE = re.compile(r"(?<![a-zà-ÿ])(jas|jassen|jack|jacket|veste|vest|trainingsjas|trainingspak|polo|t-shirt|shirt|short|shorts|broek|rok|jurk|trui|sweater|sweat|hoodie|cap|pet|muts|sjaal|handschoenen|sokken|chaussettes|legging|tanktop|windjack|regenjas|parka|bodywarmer|survetement|survêtement)(?![a-zà-ÿ])", re.I)


def geen_assortiment(p):
    """Rackets, kleding, schoenen en tassen horen nooit in onze indeling, ook niet als ze in een collectie staan."""
    t_zt = " ".join([p.get("title") or "", p.get("product_type") or "", p.get("handle") or ""]).lower()
    if re.search(r"(?<![a-zà-ÿ])(collier|colliers|halsketting|halskettingen|bijou|bijoux|juweel|juwelen|pendentif|terra access|terra by)(?![a-zà-ÿ])", t_zt + " " + (p.get("vendor") or "").lower()):
        return True          # juwelen (bv. Terra by Roland Garros collier en medaille) horen niet in de winkel
    if BOEK_RE.search(t_zt):
        return True          # boeken, schriften en dergelijke (vaak Franstalig) komen niet op de site
    titel_l = (p.get("title") or "").lower()
    if re.search(r"f[eé]d[eé]ration fran[cç]aise|(?<![a-zà-ÿ])fft(?![a-zà-ÿ])|ligue de|roland[- ]garros collection", titel_l):
        return True          # specifiek Frans (federatie, ligue): niet voor onze klanten
    if (GEZONDHEID_RE.search(titel_l) or FLES_RE.search(titel_l)) and not re.search(r"schoen|racket|bespan|snaar", titel_l):
        return False         # braces, zolen, kompressen en drinkflessen horen wel bij ons (o.a. 'Polsbandje' is geen kleding)
    if re.match(r"\s*(?:aanbrengen|plaatsen|installatie) van (?:de |het |een )?\w+", titel_l):
        return True          # dienst/uitleg van tennispro (bv. 'Aanbrengen van de Overgrip'): niet in de shop
    if KLEDING_RE.search(titel_l) and not re.search(r"grip|snaar|string|bespan", titel_l):
        return True          # kleding blijft kleding, ook als er 'ballenraper' of 'tennis' in de titel staat (bv. Lacoste jas Ballenraper)
    if is_racket(p):
        return False
    soort = (p.get("product_type") or "").lower()
    if any(x in soort for x in ("racket", "raquette", "schoen", "chaussure", "kleding", "vêtement", "tas", "sac")):
        return True
    return any(x in t_zt for x in NEGEREN_WOORDEN) and not any(w in t_zt for w in SNAAR_WOORDEN + ["ballen", "mand", "bespan"])

# ---------- rackets ----------
# Tennisrackets (volwassenen en junior) met alle technische kenmerken. Testrackets en tweedehandsrackets krijgen "rtype" ("test" of
# "tweedehands") en blijven in products.json staan; de webshop toont ze pas als je dat in Beheer > Website-instellingen aanzet.
RAW_P = {}              # handle -> ruw product (voor de beschrijving)
RACKET_COLS = {}        # handle -> namen van collecties waarin het racket zit (bv. 'Adult rackets', 'Gevorderd')
RACKET_NIET = ["hoes", "rackettas", "racket tas", "racketbag", "racket bag", "tennistas", "tas ", "bag", "rugzak", "cover", "beschermband", "beschermtape", "bescherm",
               "overgrip", "basisgrip", "demper", "vibra", "snaar", "snaren", "string", "bespanning", "cordage", "bespanmachine", "accessoire", "armband",
               "polsband", "schoen", "shirt", "short", "kleding", "pet ", "ballen", "bal ", "net ", "stringer", "gewicht voor", "lood", "tape", "sleeve",
               "tubing", "grommet", "sticker", "sleutelhanger", "keyring", "gripmaat", "grip size", "gripsize", "verkleiner", "vergroter", "handvat", "pommel", "eindkap", "gauge", "sensor", "tracker", "stand ", "display", "houder", "hanger", "poster", "stencil", "label", "onderdeel", "reservedeel", "miniracket", "mini racket", "mini-racket", "signed", "gesigneerd", "cadeau"]
RACKET_NIET_RE = re.compile(r"(?<![a-z])(?:" + "|".join(re.escape(x.strip()) for x in RACKET_NIET) + r")")
RACKET_MERKEN = ["Babolat", "Head", "Wilson", "Yonex", "Tecnifibre", "Prince", "Dunlop", "Pro Kennex", "Solinco", "Lacoste", "Gamma", "Volkl", "Völkl", "Slazenger",
                 "Artengo", "Tennispro", "Donnay", "Diadem", "Mantis", "Oliver", "Technifibre", "Fischer", "Gosen", "Wilson Junior", "Black Crown", "Tretorn"]


def racket_woord(t):
    return bool(re.search(r"racket|raquette", t))


RACKET_BEWIJS = re.compile(r"\b\d{3}\s?(?:g|gr|gram)\b|\d{3}\s?(?:cm²|cm2|cm\s?2|sq|in²|inch²)|\b1[4-9]\s?[x×]\s?[12]\d\b|kopgrootte|head ?size|snarenpatroon|string pattern|balans|balance|swingweight|\bRA\b|stijfheid|gripmaat|\bL[0-5]\b", re.I)


def racket_bewijs(p):
    """Een echt racket heeft een gewicht, kopgrootte, snarenpatroon of grip in de titel of tekst, of een racketprijs (vanaf 60 euro)."""
    t = " ".join([p.get("title") or "", re.sub(r"<[^>]+>", " ", p.get("body_html") or ""), " ".join(p.get("tags") or [])])
    if RACKET_BEWIJS.search(t):
        return True
    try:
        return max(float(v.get("price") or 0) for v in p.get("variants", [])) >= 60
    except ValueError:
        return False


def is_racket(p):
    t = " ".join([p.get("title") or "", p.get("handle") or "", p.get("product_type") or ""]).lower().replace("-", " ") + " "
    if not racket_woord(t) and not racket_woord((p.get("product_type") or "").lower()):
        return False
    if any(x in t for x in UITSLUITEN) or "beach" in t:
        return False
    titel = (p.get("title") or "").lower() + " "
    if not racket_bewijs(p):
        return False
    # 'Babolat Pure Drive Racket (300 gr)': de naam begint niet met een accessoireswoord en bevat geen van de uitsluitwoorden
    return not RACKET_NIET_RE.search(titel) and not any(x in (p.get("product_type") or "").lower() for x in ("accessoire", "tas", "hoes", "bag", "snaar", "string"))


def racket_merk(p):
    v = (p.get("vendor") or "").strip()
    t = (p.get("title") or "").lower()
    for m in sorted(RACKET_MERKEN, key=len, reverse=True):
        if m.lower() == v.lower() or re.search(r"(?<![a-z])" + re.escape(m.lower()) + r"(?![a-z])", t):
            return {"Technifibre": "Tecnifibre", "Völkl": "Volkl"}.get(m, m)
    return v.title() if v else "Overige merken"


def racket_vlag(p, kols=()):
    t = " ".join([p.get("title") or "", p.get("handle") or "", p.get("product_type") or "", " ".join(p.get("tags") or []), " ".join(kols)]).lower().replace("-", " ")
    if re.search(r"tweedehands|tweede hands|occasion|seconde main|second hand|secondhand|reconditionn|refurbished|gebruikt", t):
        return "tweedehands"
    if re.search(r"\btest ?racket|\btestracket|test rackets|try before|proefracket|essai|\bdemo\b|\btest\b", t):
        return "test"
    return ""


def _getal(x):
    try:
        return float(str(x).replace(",", "."))
    except ValueError:
        return 0.0


def _nl(x, d=1):
    f = float(x)
    return (str(int(f)) if f == int(f) else f"{f:.{d}f}".rstrip("0").rstrip(".")).replace(".", ",")


RACKET_SLEUTELS = [   # (sleutel, label, mogelijke labels in de tekst)
    ("gewicht", "Gewicht", ["gewicht", "weight", "poids", "gewicht (onbespannen)", "gewicht onbespannen", "gewicht zonder snaren"]),
    ("kop", "Bladformaat", ["bladformaat", "kopgrootte", "head size", "headsize", "kop", "tamis", "slagvlak", "oppervlak", "hoofdgrootte", "grootte kop"]),
    ("balans", "Balans", ["balans", "balance", "équilibre", "evenwicht", "balanspunt"]),
    ("lengte", "Lengte", ["lengte", "length", "longueur"]),
    ("patroon", "Snarenpatroon", ["snarenpatroon", "string pattern", "patroon", "motif de cordage", "bespanningspatroon"]),
    ("ra", "Stijfheid (RA)", ["stijfheid", "stiffness", "rigidité", "ra", "stijfheid (ra)", "flex"]),
    ("swingweight", "Swingweight", ["swingweight", "swing weight"]),
    ("profiel", "Profiel", ["profiel", "beam", "profile", "frame profiel", "dikte frame", "profiel (mm)", "balkdikte"]),
    ("materiaal", "Materiaal", ["materiaal", "samenstelling", "composition", "material", "frame"]),
    ("grip", "Originele grip", ["originele grip", "grip", "original grip", "grip type"]),
    ("snaar", "Originele snaar", ["originele snaar", "original string", "snaar"]),
]
RACKET_VOORAF = {"gewicht": 1, "kop": 2, "balans": 3, "lengte": 4, "patroon": 5, "ra": 6, "swingweight": 7, "profiel": 8, "materiaal": 9, "grip": 10, "snaar": 11}


def racket_specs(p, specs, titel, tekst):
    """Haalt de kenmerken uit de (reeds ingelezen) specificaties en daarna uit de ruwe tekst en de titel."""
    gev = {}
    for lab, val in specs:
        l = lab.strip().lower()
        if "verzending" in l:
            continue
        for sl, _, woorden in RACKET_SLEUTELS:
            if sl not in gev and (l in woorden or (len(l) > 4 and any(l.startswith(w + " ") for w in woorden if len(w) > 4))):
                gev[sl] = val
    tk = " " + tekst + " "
    def zoek(sl, pat, f=lambda m: m.group(1)):
        if sl not in gev:
            m = re.search(pat, tk, re.I)
            if m:
                gev[sl] = f(m)
    zoek("gewicht", r"(?:gewicht|weight|poids)[^0-9]{0,18}(\d{3}(?:[.,]\d)?)\s*(?:gr?\b|gram)")
    zoek("gewicht", r"\((\d{3})\s*gr?\)", lambda m: m.group(1))
    zoek("gewicht", r"(?<![\d.,])(\d{3})\s*(?:gr\b|gram\b)")
    zoek("kop", r"(\d{3}(?:[.,]\d)?)\s*(?:cm²|cm2|cm\^2|vierkante cm)")
    zoek("kop", r"(?<!\d)(\d{2,3}(?:[.,]\d)?)\s*(?:sq\.?\s*in|in²|inch²|square inch)")
    zoek("balans", r"(?:balans|balance|évidence|équilibre)[^0-9]{0,18}(\d{2}(?:[.,]\d)?)\s*cm")
    zoek("lengte", r"(?:lengte|length|longueur)[^0-9]{0,18}(\d{2}(?:[.,]\d)?)\s*cm")
    zoek("patroon", r"(?<![\d.,])(1[4-9]|20)\s*[x×]\s*(1[5-9]|2[0-2])(?![\d.,])", lambda m: f"{m.group(1)} x {m.group(2)}")
    zoek("ra", r"(?:stijfheid|stiffness|rigidité|\bra\b)[^0-9]{0,14}(\d{2})(?:\s*ra)?")
    zoek("ra", r"(?<!\d)(\d{2})\s*ra\b")
    zoek("swingweight", r"swing\s?weight[^0-9]{0,14}(\d{3})")
    zoek("profiel", r"(\d{1,2}(?:[.,]\d)?)\s*[-–/]\s*(\d{1,2}(?:[.,]\d)?)\s*[-–/]\s*(\d{1,2}(?:[.,]\d)?)\s*mm", lambda m: f"{m.group(1)} - {m.group(2)} - {m.group(3)} mm")
    zoek("materiaal", r"(?:materiaal|composition|samenstelling|material)[^a-z0-9]{0,8}([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ /+\-]{3,40})")
    zoek("grip", r"(?:originele grip|original grip)[^a-z0-9]{0,8}([A-Za-z0-9][A-Za-z0-9 \-]{3,40})")
    # gewicht uit de titel: 'Pure Drive (300 gr)' of 'Pure Drive 300g'
    if "gewicht" not in gev:
        m = re.search(r"(\d{3})\s*g(?:r|ram)?\b", titel, re.I)
        if m:
            gev["gewicht"] = m.group(1)
    uit = {}
    # opschonen en normaliseren naar getallen met eenheid
    g = re.search(r"(\d{2,3}(?:[.,]\d)?)", gev.get("gewicht", ""))
    if g:
        v = _getal(g.group(1)); uit["gewicht_g"] = round(v * 1000) if v < 2 else round(v)
    k = re.search(r"(\d{2,3}(?:[.,]\d)?)", gev.get("kop", ""))
    if k:
        v = _getal(k.group(1))
        if "cm" in gev.get("kop", "").lower() or v > 400:
            uit["kop_cm2"] = round(v)
        elif 70 <= v <= 140:
            uit["kop_cm2"] = round(v * 6.4516)
    b = re.search(r"(\d{2}(?:[.,]\d)?)", gev.get("balans", ""))
    if b:
        uit["balans_cm"] = _getal(b.group(1))
    l = re.search(r"(\d{2}(?:[.,]\d)?)", gev.get("lengte", ""))
    if l:
        v = _getal(l.group(1)); uit["lengte_cm"] = v if v < 100 else round(v / 10, 1)
    pt = re.search(r"(\d{2})\s*[x×]\s*(\d{2})", gev.get("patroon", ""))
    if pt:
        uit["patroon"] = f"{pt.group(1)} x {pt.group(2)}"
    r = re.search(r"(\d{2,3})", gev.get("ra", ""))
    if r:
        uit["ra"] = int(r.group(1))
    sw = re.search(r"(\d{3})", gev.get("swingweight", ""))
    if sw:
        uit["swingweight"] = int(sw.group(1))
    if gev.get("profiel"):
        uit["profiel"] = re.sub(r"\s*[-–/]\s*", " - ", gev["profiel"]).replace(" mm", "").strip() + " mm"
    for sl in ("materiaal", "grip", "snaar"):
        if gev.get(sl):
            uit[sl] = gev[sl].strip(" .,;:")[:60]
    if uit.get("materiaal") and not re.search(r"graphi|grafiet|carbon|koolstof|aluminium|composi|titan|basalt|vezel|fib(?:er|re)|kevlar|hout|staal|magnesium|graphene", uit["materiaal"], re.I):
        del uit["materiaal"]      # losse zin uit de tekst, geen materiaal
    return uit


def racket_niveau(tekst):
    t = tekst.lower()
    uit = []
    for naam, pat in [("Gevorderd", r"gevorderd|advanced|avancé|competitie|expert|tour"), ("Gemiddeld", r"gemiddeld|intermediate|intermédiaire|medium level"),
                      ("Beginner / Vrije tijd", r"beginner|vrije tijd|recreatief|débutant|loisir|starter|instap"), ("Senior", r"\bsenior")]:
        if re.search(pat, t):
            uit.append(naam)
    return uit


def racket_type(tekst):
    t = tekst.lower()
    uit = []
    for naam, pat in [("Power", r"\bpower\b|\bpuissance\b|\bvermogen\b|potenza"), ("Spin", r"\bspin\b|\btopspin\b"),
                      ("Veelzijdigheid", r"veelzijdig|polyvalen|versatil|allround|all-round"), ("Controle", r"\bcontrol|\bcontrôle|\bcontrole")]:
        if re.search(pat, t):
            uit.append(naam)
    return uit


def racket_genre(titel, tekst):
    t = (titel + " " + tekst).lower()
    if re.search(r"junior|\bjr\b|kids?\b|kinder|jeugd|enfant|\bjunior|(?<![\d.,])(?:19|21|23|25|26)\s*(?:\"|inch|in\b|''|”|’’)", t) or re.search(r"\((?:19|21|23|25|26)\)", titel):
        return "Junior"
    return "Volwassenen"


JUNIOR_MATEN = {19: (48.3, "3 tot 4 jaar", "tot ca. 100 cm"), 21: (53.3, "5 tot 6 jaar", "ca. 100 tot 115 cm"), 23: (58.4, "7 tot 8 jaar", "ca. 115 tot 130 cm"),
                25: (63.5, "9 tot 10 jaar", "ca. 130 tot 140 cm"), 26: (66.0, "10 tot 12 jaar", "ca. 140 tot 150 cm")}


def racket_junior(titel, tekst, r):
    """Juniormaat (inch), leeftijd en lichaamslengte: uit de tekst indien vermeld, anders als richtlijn per maat."""
    t = (titel + " " + tekst)
    m = re.search(r"(?<![\d.,])(19|21|23|25|26)\s*(?:\"|inch|inches|in\b|''|”|’’|pouces|\))", t, re.I) or re.search(r"\b(19|21|23|25|26)\b", titel)
    uit = {}
    inch = int(m.group(1)) if m else None
    if not inch and r.get("lengte_cm"):
        inch = min(JUNIOR_MATEN, key=lambda k: abs(JUNIOR_MATEN[k][0] - r["lengte_cm"])) if abs(min(JUNIOR_MATEN.values(), key=lambda v: abs(v[0] - r["lengte_cm"]))[0] - r["lengte_cm"]) < 3 else None
    if inch in JUNIOR_MATEN:
        cm, leeftijd, lichaam = JUNIOR_MATEN[inch]
        uit["maat_inch"] = inch
        uit["lengte_cm_maat"] = cm
        uit["leeftijd"] = leeftijd; uit["leeftijd_richtlijn"] = True
        uit["lichaamslengte"] = lichaam
    a = re.search(r"(?<!\d)(\d{1,2})\s*(?:-|–|tot|à|to|/)\s*(\d{1,2})\s*(?:jaar|jaren|jr\b|ans\b|years|yrs|j\b)", t, re.I)
    if a and 2 <= int(a.group(1)) < int(a.group(2)) <= 16:
        uit["leeftijd"] = f"{a.group(1)} tot {a.group(2)} jaar"; uit.pop("leeftijd_richtlijn", None)
    b = re.search(r"(?<!\d)(\d{2,3})\s*(?:-|–|tot|à|to)\s*(\d{2,3})\s*cm", t, re.I)
    if b and 85 <= int(b.group(1)) < int(b.group(2)) <= 170:
        uit["lichaamslengte"] = f"{b.group(1)} tot {b.group(2)} cm"
    return uit


def racket_tekst(it, r, genre, niv, typ):
    """Eigen omschrijving, opgebouwd uit de technische gegevens (niet overgenomen van de leverancier)."""
    naam = re.sub(r"\s*\([^)]*\)\s*", " ", it["titel"]).strip()
    naam = re.sub(r"\s+racket\b", "", naam, flags=re.I).strip()
    soort = "juniorracket" if genre == "Junior" else "tennisracket"
    zin = [f"De {naam} is een {soort}"]
    if niv:
        zin[0] += " voor " + {"Beginner / Vrije tijd": "beginners en recreatieve spelers", "Gemiddeld": "gemiddelde spelers", "Gevorderd": "gevorderde spelers", "Senior": "senioren"}.get(niv[0], niv[0].lower()) + (" en " + {"Beginner / Vrije tijd": "recreatieve spelers", "Gemiddeld": "gemiddelde spelers", "Gevorderd": "gevorderde spelers", "Senior": "senioren"}.get(niv[1], niv[1].lower()) if len(niv) > 1 else "")
    zin[0] += "."
    feiten = []
    if r.get("maat_inch"): feiten.append(f"een lengte van {r['maat_inch']} inch")
    if r.get("gewicht_g"): feiten.append(f"een gewicht van {r['gewicht_g']} gram")
    if r.get("kop_cm2"): feiten.append(f"een bladformaat van {r['kop_cm2']} cm²")
    if r.get("patroon"): feiten.append(f"een snarenpatroon van {r['patroon']}")
    if feiten:
        zin.append("Het racket heeft " + ", ".join(feiten[:-1]) + (" en " if len(feiten) > 1 else "") + feiten[-1] + ".")
    if r.get("balans_cm"):
        b = r["balans_cm"]
        zin.append(f"Met een balans van {_nl(b)} cm is het " + ("kopzwaar: meer kracht en stabiliteit." if b >= 33 else "gebalanceerd." if b >= 31.5 else "kopluchtig: wendbaar en makkelijk te hanteren."))
    if typ:
        zin.append("Het speelkarakter is vooral " + " en ".join(x.lower() for x in typ[:2]) + ".")
    if r.get("leeftijd"):
        zin.append(f"Geschikt voor kinderen van {r['leeftijd']}" + (" (richtlijn, kies vooral op lengte van het kind)." if r.get("leeftijd_richtlijn") else "."))
    return " ".join(zin)


RACKET_SERIES = ["Pro Staff", "Blade", "Clash", "Ultra", "Burn", "Shift", "Steam", "Pro Open", "Speed", "Radical", "Gravity", "Extreme", "Boom", "Prestige", "Instinct",
                 "Pure Drive", "Pure Aero", "Pure Strike", "Pure Win", "Boost", "Evo", "Ezone", "Vcore", "Percept", "Regna", "Astrel", "Tour", "T-Fight", "TF40", "TF-X1", "Tempo", "T-Rebound",
                 "Tfight", "Tfit", "Wawrinka", "CX", "SX", "FX", "LX", "Hyper", "Phantom", "Textreme", "Warrior", "Ripcord", "Beast", "Graphite", "Airflo", "Tweener",
                 "Bullet", "Pro", "Team", "Elite", "Attitude", "Falcon", "Falcon Pro", "Challenger", "Legacy", "Lite", "Ace", "Rebel", "Slam", "Drive", "Aero", "Strike"]


def racket_serie(titel, merk=""):
    """Modellijn van een racket (bv. 'Blade', 'Pro Staff', 'Pure Drive'), voor de filter op type of collectie. Leeg als niets herkend wordt."""
    t = " " + re.sub(r"[^a-z0-9\- ]+", " ", (titel or "").lower()) + " "
    for w in sorted(RACKET_SERIES, key=len, reverse=True):
        if w in ("Pro", "Team", "Elite", "Lite", "Ace", "Slam", "Drive", "Aero", "Strike", "Tour", "Hyper", "Evo", "Boost"):
            continue
        if " " + w.lower() + " " in t or (" " + w.lower()) in t and w.lower() in ("cx", "sx", "fx", "lx"):
            return w
    for w in ("Pure Drive", "Pure Aero", "Boost", "Evo", "Tour", "Hyper", "Drive", "Aero", "Strike"):
        if " " + w.lower() + " " in t:
            return w
    return ""


def pas_rackets_toe(lijst):
    """Bouwt per racket de technische kenmerken op (specs, vaste volgorde), filtergegevens ('racket') en de vlag test/tweedehands."""
    n = test = tweede = 0
    tellers = {"gewicht_g": 0, "kop_cm2": 0, "balans_cm": 0, "patroon": 0, "ra": 0, "swingweight": 0}
    zonder = []
    for it in lijst:
        if it.get("categorie") != "Rackets":
            continue
        n += 1
        handle = (it.get("url") or "").rsplit("/", 1)[-1]
        raw = RAW_P.get(handle) or {}
        kols = sorted(RACKET_COLS.get(handle, ()))
        body = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", raw.get("body_html") or "")))
        tekst = " ".join([body, it.get("beschrijving") or "", " ".join(it.get("punten") or [])])
        gev = racket_specs(raw or {"title": it["titel"]}, it.get("specs") or [], it["titel"], tekst)
        tagtekst = " ".join([it["titel"], it.get("type") or "", " ".join(it.get("tags") or []), " ".join(kols)] + [f"{a} {b}" for a, b in (it.get("specs") or []) if a.lower() in ("niveau", "type", "type racket", "speelstijl", "speler", "genre", "doelgroep", "level")])
        niv = racket_niveau(tagtekst + " " + " ".join(b for a, b in (it.get("specs") or []) if a.lower() in ("niveau", "level", "speelniveau")))
        typ = racket_type(tagtekst + " " + " ".join(b for a, b in (it.get("specs") or []) if a.lower() in ("type", "type racket", "speelstijl")))
        genre = racket_genre(it["titel"], " ".join([it.get("type") or "", " ".join(it.get("tags") or []), " ".join(kols)]))
        lt = (it["titel"] + " " + " ".join(it.get("tags") or []) + " " + (raw.get("handle") or "")).lower()
        bespannen = None
        mb = re.search(r"(?:fabrieksbespanning|factory strung|bespannen|bespanning inbegrepen)[^a-z0-9]{0,6}(ja|nee|yes|no|oui|non)", tekst.lower())
        if mb:
            bespannen = mb.group(1) in ("ja", "yes", "oui")
        elif re.search(r"\(bespannen\)|\(besnaard\)|\(gesnaard\)|\bgesnaard\b|\bbesnaard\b|\bbespannen\b|\bstrung\b|cordé", lt):
            bespannen = True
        elif re.search(r"onbespannen|unstrung|non cordé", lt):
            bespannen = False
        hoes = None
        mh = re.search(r"(?:hoes|cover|case)[^a-z0-9]{0,12}(?:inbegrepen|included)?[^a-z0-9]{0,6}(ja|nee|yes|no)", tekst.lower())
        if mh:
            hoes = mh.group(1) in ("ja", "yes")
        ref = next((b for a, b in (it.get("specs") or []) if a.lower() in ("ref", "referentie", "reference")), "")
        vlag = racket_vlag(raw or {"title": it["titel"], "tags": it.get("tags"), "handle": handle}, kols)
        if vlag == "test": test += 1
        if vlag == "tweedehands": tweede += 1
        r = {"genre": genre, "niveau": niv, "type": typ, "bespannen": bespannen, "serie": racket_serie(it["titel"], it.get("merk") or "")}
        r.update(gev)
        r["gewicht_klasse"] = ("Licht (tot 280 g)" if r["gewicht_g"] < 281 else "Medium (281 tot 300 g)" if r["gewicht_g"] <= 300 else "Zwaar (meer dan 300 g)") if r.get("gewicht_g") else ""
        r["kop_klasse"] = ("Klein (tot 630 cm²)" if r["kop_cm2"] <= 630 else "Medium (630 tot 660 cm²)" if r["kop_cm2"] <= 660 else "Groot (meer dan 660 cm²)") if r.get("kop_cm2") else ""
        if hoes is not None: r["hoes"] = hoes
        if ref: r["ref"] = ref
        if genre == "Junior":
            jr = racket_junior(it["titel"], tekst, r)
            r.update(jr)
            if jr.get("lengte_cm_maat") and not r.get("lengte_cm"): r["lengte_cm"] = jr["lengte_cm_maat"]
        for k in tellers:
            if r.get(k): tellers[k] += 1
        # specificaties: vaste volgorde met eenheden, daarna de overige gegevens
        nieuw = []
        def zet(label, waarde):
            if waarde not in (None, "") and not any(x[0] == label for x in nieuw): nieuw.append([label, str(waarde)])
        if r.get("gewicht_g"): zet("Gewicht", f"{r['gewicht_g']} g")
        if r.get("kop_cm2"): zet("Bladformaat", f"{r['kop_cm2']} cm² ({round(r['kop_cm2'] / 6.4516)} sq in)")
        if r.get("balans_cm"): zet("Balans", f"{_nl(r['balans_cm'])} cm")
        if r.get("maat_inch"): zet("Juniormaat", f"{r['maat_inch']} inch")
        if r.get("lengte_cm"): zet("Lengte", f"{_nl(r['lengte_cm'])} cm")
        if r.get("leeftijd"): zet("Leeftijd", r["leeftijd"] + (" (richtlijn)" if r.get("leeftijd_richtlijn") else ""))
        if r.get("lichaamslengte"): zet("Lengte kind", r["lichaamslengte"] + (" (richtlijn)" if r.get("leeftijd_richtlijn") else ""))
        zet("Snarenpatroon", r.get("patroon"))
        if r.get("ra"): zet("Stijfheid (RA)", f"{r['ra']} RA")
        if r.get("swingweight"): zet("Swingweight", r["swingweight"])
        zet("Profiel", r.get("profiel")); zet("Materiaal", r.get("materiaal")); zet("Originele grip", r.get("grip")); zet("Originele snaar", r.get("snaar"))
        if bespannen is not None: zet("Fabrieksbespanning", "Ja" if bespannen else "Nee")
        if hoes is not None: zet("Hoes inbegrepen", "Ja" if hoes else "Nee")
        zet("Speler", genre)
        if niv: zet("Niveau", ", ".join(niv))
        if typ: zet("Type racket", ", ".join(typ))
        bekend = {"gewicht", "weight", "kopgrootte", "bladformaat", "head size", "balans", "lengte", "snarenpatroon", "stijfheid", "swingweight", "profiel", "materiaal",
                  "originele grip", "originele snaar", "juniormaat", "leeftijd", "lengte kind", "gewicht (verzending)", "niveau", "ref", "referentie", "speler", "type racket", "fabrieksbespanning", "hoes inbegrepen", "hoes", "grip", "kop"}
        for a, b in (it.get("specs") or []):
            if a.lower() in ("maat", "taille", "grip", "gripmaat"):
                a = "Grip"           # 'Taille' (Frans) = gripmaat van het racket
            if a == "Grip":
                zet("Grip", b); continue
            if len(str(b)) > 60:
                continue             # lange marketingteksten van de leverancier nemen we niet letterlijk over
            if a.lower() not in bekend and not any(x[0].lower() == a.lower() for x in nieuw):
                nieuw.append([a, b])
        if ref: zet("Referentie", ref)
        it["specs"] = nieuw[:22]
        it["beschrijving"] = racket_tekst(it, r, genre, niv, typ)
        it["punten"] = []
        if genre == "Junior":
            it["sub"] = "Juniorrackets"
        if (it.get("merk") or "").lower().endswith(" junior"):
            it["merk"] = it["merk"][:-7].strip()
        it["racket"] = {k: v for k, v in r.items() if v not in (None, "", [])}
        it["rtype"] = vlag
        if not r.get("gewicht_g") or not r.get("kop_cm2"):
            zonder.append(it["titel"])
    print(f"Rackets: {n} (test {test}, tweedehands {tweede}); gewicht {tellers['gewicht_g']}, kopgrootte {tellers['kop_cm2']}, balans {tellers['balans_cm']}, "
          f"patroon {tellers['patroon']}, RA {tellers['ra']}, swingweight {tellers['swingweight']}")
    RACKET_VERSLAG[:] = [f"{n} rackets, waarvan {test} testrackets en {tweede} tweedehands (verborgen tot je ze aanzet in Beheer).",
                         f"Met gewicht: {tellers['gewicht_g']}, kopgrootte: {tellers['kop_cm2']}, balans: {tellers['balans_cm']}, snarenpatroon: {tellers['patroon']}, "
                         f"stijfheid RA: {tellers['ra']}, swingweight: {tellers['swingweight']}."] + [f"  zonder gewicht of kopgrootte: {t}" for t in zonder[:40]]
    return lijst


# ---------- ballen: stage en soort als filters ----------
def grip_gegevens(it):
    """Technische gegevens van een grip of overgrip, uit titel, beschrijving en specs. Enkel wat er echt in staat; niets wordt verzonnen."""
    t = " ".join([it.get("titel") or "", it.get("beschrijving") or "", " ".join(str(x) for sp in (it.get("specs") or []) for x in sp)]).lower()
    titel = (it.get("titel") or "").lower()
    over = it.get("sub") == "Overgrips"
    g = {"soort": "Overgrip" if over else "Basisgrip"}
    if re.search(r"semi[- ]?perfor|semi[- ]?gaatjes", t):
        g["oppervlak"] = "Semi-geperforeerd"
    elif re.search(r"perfor|gaatjes|geperf|holes|trous", t):
        g["oppervlak"] = "Geperforeerd"
    elif re.search(r"(?<![a-z])(glad|lisse|smooth)(?![a-z])", t):
        g["oppervlak"] = "Glad"
    dm = re.search(r"(\d[.,]\d{1,2})\s*mm", " ".join(str(x) for sp in (it.get("specs") or []) if re.search(r"dikte|épaisseur", str(sp[0]), re.I) for x in sp) + " " + t)
    if dm:
        mm = float(dm.group(1).replace(",", "."))
        g["dikte_mm"] = f"{mm:.2f}".replace(".", ",") + " mm"
        g["dikte"] = ("Dun" if mm < (0.5 if over else 1.6) else "Dik" if mm > (0.7 if over else 2.2) else "Standaard")
    elif re.search(r"(?<![a-z])(zeer |extra |ultra )?dun(heid|ne)?(?![a-z])|thin|slim|mince", t):
        g["dikte"] = "Dun"
    elif re.search(r"(?<![a-z])(zeer |extra )?dik(ke)?(?![a-z])|thick|épais|cushion|xl comfort", t):
        g["dikte"] = "Dik"
    if re.search(r"tacky|plakkerig|kleverig|klevend|tac(?![a-z])|gecko", t):
        g["gevoel"] = "Tacky (kleverig)"
    elif re.search(r"droog|dry|absorb|zweet|badstof|fluweel|towel|sweat", t):
        g["gevoel"] = "Droog (zuigt zweet op)"
    elif re.search(r"comfort|zacht|soft|schok|demping|cushion|gel(?![a-z])|skin feel", t):
        g["gevoel"] = "Zacht en comfortabel"
    elif re.search(r"leder|leather|cuir", t):
        g["gevoel"] = "Leder"
    if re.search(r"leder|leather|cuir", t):
        g["materiaal"] = "Leder"
    elif re.search(r"polyurethaan|(?<![a-z])pu(?![a-z])", t):
        g["materiaal"] = "Polyurethaan (PU)"
    elif re.search(r"badstof|towel", t):
        g["materiaal"] = "Badstof"
    ab = re.search(r"absorptie[^.]{0,40}?(\d{2,3})\s*%", t)
    if ab:
        g["absorptie"] = ab.group(1) + " %"
    gw = re.search(r"(\d{1,2}(?:[.,]\d)?)\s*(?:g|gr|gram)(?![a-z])", t)
    if gw and float(gw.group(1).replace(",", ".")) < 60:
        g["gewicht"] = gw.group(1).replace(".", ",") + " g"
    return g


GRIP_UITLEG_SOORT = {
    "Overgrip": "Een overgrip wikkel je over je bestaande grip. Je vervangt hem snel en goedkoop, en hij bepaalt hoe stroef en droog je racket aanvoelt. Hoe vaker je speelt of zweet, hoe vaker je hem vervangt.",
    "Basisgrip": "Een basisgrip vervangt de originele grip van je racket en bepaalt de dikte en demping van je handvat. Je legt er eventueel een overgrip over voor extra stroefheid.",
}
GRIP_UITLEG_DIKTE = {
    "Dun": "Dun: je voelt je racket directer en je handvat wordt nauwelijks dikker. Kies dit als je meer gevoel wilt of liever een kleinere gripmaat houdt.",
    "Standaard": "Standaarddikte: een goede balans tussen gevoel en demping.",
    "Dik": "Dik: meer demping en comfort, en je handvat wordt iets dikker. Handig voor wie schokken en druk op de hand wil verminderen.",
}
GRIP_UITLEG_OPPERVLAK = {
    "Geperforeerd": "Geperforeerd: de gaatjes voeren zweet af en zorgen voor extra grip bij warm weer of bij een zweterige hand.",
    "Semi-geperforeerd": "Semi-geperforeerd: minder gaatjes, een compromis tussen zweetafvoer en een gelijkmatig oppervlak.",
    "Glad": "Glad oppervlak: gelijkmatig aanvoelend, meestal met meer tack (kleefkracht).",
}
GRIP_UITLEG_GEVOEL = {
    "Tacky (kleverig)": "Tacky: kleverig en veel grip. Ideaal voor spelers die een stevige, stroeve greep willen.",
    "Droog (zuigt zweet op)": "Droog: zuigt zweet op en blijft stroef. Ideaal voor wie veel zweet of in warme omstandigheden speelt.",
    "Zacht en comfortabel": "Zacht: dempt schokken en voelt aangenaam aan. Ideaal voor wie comfort zoekt of gevoelige polsen of ellebogen heeft.",
    "Leder": "Leder: klassiek, stevig en natuurlijk gevoel.",
}


def voor_wie_grip(g):
    d = []
    if g.get("gevoel") == "Tacky (kleverig)":
        d.append("spelers die veel grip willen")
    if g.get("gevoel") == "Droog (zuigt zweet op)" or g.get("oppervlak") == "Geperforeerd":
        d.append("spelers met een zweterige hand of die in warm weer spelen")
    if g.get("gevoel") == "Zacht en comfortabel" or g.get("dikte") == "Dik":
        d.append("spelers die comfort en demping zoeken")
    if g.get("dikte") == "Dun":
        d.append("spelers die veel racketgevoel willen")
    return d


def _grip_profiel(titel, rijen):
    """Meest specifieke rij uit gripprofielen.csv waarvan alle zoekwoorden (gescheiden door +) in de titel staan."""
    t = (titel or "").lower()
    beste, score = None, 0
    for r in rijen:
        woorden = [w.strip().lower() for w in (r.get("zoek") or "").split("+") if w.strip()]
        if woorden and all(w in t for w in woorden) and sum(len(w) for w in woorden) > score:
            beste, score = r, sum(len(w) for w in woorden)
    return beste


def pas_grips_toe(lijst, pad="gripprofielen.csv"):
    """Technische gegevens en uitleg bij grips en overgrips (dikte, oppervlak, gevoel, voor wie).
    Gegevens uit gripprofielen.csv (nagekeken op de site van het merk) gaan voor op wat uit de tekst van tennispro gehaald wordt."""
    n = 0
    profielen = _lees_csv(pad) or []
    for it in lijst:
        if not (it.get("categorie") == "Accessoires" and it.get("sub") in ("Basisgrips", "Overgrips")):
            continue
        g = grip_gegevens(it)
        prof = _grip_profiel(it.get("titel"), profielen)
        if prof:
            for k in ("oppervlak", "gevoel", "materiaal", "absorptie", "gewicht", "lengte", "breedte", "dikte_mm", "bron"):
                if (prof.get(k) or "").strip():
                    g[k] = prof[k].strip()
            if g.get("dikte_mm"):
                try:
                    mm = float(re.search(r"\d+[.,]?\d*", g["dikte_mm"]).group(0).replace(",", "."))
                    over = it.get("sub") == "Overgrips"
                    g["dikte_mm"] = f"{mm:.2f}".replace(".", ",") + " mm"
                    g["dikte"] = ("Dun" if mm < (0.5 if over else 1.6) else "Dik" if mm > (0.7 if over else 2.2) else "Standaard")
                except Exception:
                    pass
            if (prof.get("dikte") or "").strip():
                g["dikte"] = prof["dikte"].strip()
        it["grip"] = g
        bestaand = {str(x[0]).lower() for x in (it.get("specs") or [])}
        rijen = []
        for label, sleutel in (("Soort", "soort"), ("Dikte", "dikte_mm"), ("Diktegroep", "dikte"), ("Oppervlak", "oppervlak"), ("Gevoel", "gevoel"), ("Materiaal", "materiaal"), ("Absorptie", "absorptie"), ("Gewicht", "gewicht"), ("Lengte", "lengte"), ("Breedte", "breedte")):
            if g.get(sleutel) and label.lower() not in bestaand and not (label == "Dikte" and "dikte" in bestaand):
                rijen.append([label, g[sleutel]])
        wie = voor_wie_grip(g)
        if wie:
            rijen.append(["Geschikt voor", "; ".join(wie)])
        it["specs"] = rijen + list(it.get("specs") or [])
        uitleg = [GRIP_UITLEG_SOORT[g["soort"]]]
        for sl, tabel in (("dikte", GRIP_UITLEG_DIKTE), ("oppervlak", GRIP_UITLEG_OPPERVLAK), ("gevoel", GRIP_UITLEG_GEVOEL)):
            if g.get(sl) in tabel:
                uitleg.append(tabel[g[sl]])
        if wie:
            uitleg.append("Past bij: " + "; ".join(wie) + ".")
        it["punten"] = uitleg[1:] if len(uitleg) > 1 else []
        # eigen korte omschrijving (de tekst van tennispro is een letterlijke vertaling); zonder bruikbare gegevens blijft de oude tekst staan
        oud = (it.get("beschrijving") or "")
        zacht = {"Tacky (kleverig)": "een kleverig (tacky) gevoel met veel grip", "Droog (zuigt zweet op)": "een droog gevoel dat zweet opzuigt",
                 "Zacht en comfortabel": "een zacht en comfortabel gevoel", "Leder": "een natuurlijk lederen gevoel"}
        delen = []
        if g.get("gevoel") in zacht:
            delen.append(zacht[g["gevoel"]])
        if g.get("oppervlak") == "Geperforeerd":
            delen.append("een geperforeerd oppervlak voor extra zweetafvoer")
        if g.get("dikte_mm"):
            delen.append("een dikte van " + re.sub(r"\s*mm$", "", str(g["dikte_mm"])) + " mm")
        elif g.get("dikte") in ("Dun", "Dik"):
            delen.append("een dunne opbouw" if g["dikte"] == "Dun" else "een dikke, extra gedempte opbouw")
        if delen:
            zin = f"Deze {g['soort'].lower()}" + (f" van {it['merk']}" if it.get("merk") else "") + " heeft " + (", ".join(delen[:-1]) + " en " + delen[-1] if len(delen) > 1 else delen[0]) + "."
            m = re.search(r"(?:verpakking van|set van|per|pak van)\s*(\d+)|(\d+)\s*(?:stuks|overgrips|grips)\b", (it.get("titel") or "") + " " + oud, re.I)
            if m:
                zin += f" Verpakking van {m.group(1) or m.group(2) or m.group(3)}."
            it["beschrijving"] = zin
            it["uitleg"] = uitleg[0]
        elif uitleg and not oud.strip():
            it["beschrijving"] = uitleg[0]
        elif uitleg:
            it["uitleg"] = uitleg[0]
        n += 1
    print(f"Grips en overgrips: technische gegevens bij {n} artikelen")
    return lijst


BAL_KLEUREN = [("Rood", r"rood|rode|(?<![a-zà-ÿ])red(?![a-zà-ÿ])|rouge"), ("Oranje", r"oranje|orange"), ("Groen", r"groen|groene|green(?! ?dot)|(?<![a-zà-ÿ])vert(?![a-zà-ÿ])"),
               ("Geel", r"geel|gele|yellow|jaune|fluo"), ("Roze", r"roze|pink|(?<![a-zà-ÿ])rose(?![a-zà-ÿ])"), ("Blauw", r"blauw|blauwe|(?<![a-zà-ÿ])blue(?![a-zà-ÿ])|bleu"),
               ("Wit", r"(?<![a-zà-ÿ])wit(?![a-zà-ÿ])|witte|(?<![a-zà-ÿ])white(?![a-zà-ÿ])|blanc"), ("Zwart", r"zwart|zwarte|(?<![a-zà-ÿ])black(?![a-zà-ÿ])|noir"),
               ("Paars", r"paars|paarse|purple|violet")]
DRUKLOOS_RX = re.compile(r"drukloos|drukloze|pressureless|pressure-less|sans pression|non.?pressuri[sz]|zonder druk|x.?trainer|(?<![a-zà-ÿ])trainer(?![a-zà-ÿ])|(?<![a-zà-ÿ])training(?![a-zà-ÿ])|trainingsbal")


def pas_ballen_toe(lijst):
    """Per bal: stage, soort(en) en kleur(en) voor de filters. Drukloze ballen krijgen de eigen groep 'Drukloos'."""
    n = 0; drukloos = 0
    for it in lijst:
        if it.get("categorie") != "Ballen" or it.get("sub") in ("Jumbo- & souvenirballen",):
            continue
        titel = it["titel"].lower()
        t = " ".join([it["titel"], it.get("sub") or "", " ".join(it.get("tags") or []), " ".join(it.get("kleuren") or [])]).lower()
        stage = ""
        _ms = re.search(r"stage ?([123])(?![0-9])", titel)
        if _ms and not re.search(r"stage ?[123]\s*(,|&|/|\+|en|and)\s*(stage ?)?[123](?![0-9])", titel):
            stage = {"3": "Stage 3 (rood)", "2": "Stage 2 (oranje)", "1": "Stage 1 (groen)"}[_ms.group(1)]
        elif re.search(r"stage ?3|(?<![a-zà-ÿ])rood|(?<![a-zà-ÿ])red(?![a-zà-ÿ])|rouge", t): stage = "Stage 3 (rood)"
        elif re.search(r"stage ?2|oranje|orange", t): stage = "Stage 2 (oranje)"
        elif re.search(r"stage ?1|groen|green(?! ?dot)|(?<![a-zà-ÿ])vert(?![a-zà-ÿ])", t) and re.search(r"stage|mini|foam|schuim|kids|jeugd", t): stage = "Stage 1 (groen)"
        elif it.get("sub") in ("Kokers & bipacks", "Dozen (18 tot 36 kokers)", "Drukloos", "Gravelballen", "Overig") or re.search(r"x.?trainer", t): stage = "Volledige bal (geel)"
        stage_sub = it.get("sub") == "Stage 1, 2 en 3"
        # soorten (een bal kan meerdere eigenschappen hebben)
        kort = (it.get("beschrijving") or "")[:250].lower()
        zoek = t + " " + kort
        soorten = []
        if re.search(r"foam|schuim|mousse", t): soorten.append("Schuim")
        if DRUKLOOS_RX.search(t) or re.search(r"drukloos|drukloze|pressureless|sans pression", kort) or it.get("sub") == "Drukloos":
            if not stage_sub or re.search(r"x.?trainer", t):
                soorten.append("Drukloos")
        if re.search(r"gravel|clay|terre battue", zoek) or it.get("sub") == "Gravelballen": soorten.append("Gravel (terre battue)")
        if re.search(r"extra.?duty|hard.?court|(?<![a-zà-ÿ])dur(?![a-zà-ÿ])|surface dure|all.?court", zoek): soorten.append("Extra duty (hardcourt)")
        if re.search(r"padel", t): soorten.append("Padel")
        if it.get("sub") in ("Kokers & bipacks", "Dozen (18 tot 36 kokers)", "Overig", "Gravelballen") and not any(x in soorten for x in ("Drukloos", "Schuim", "Padel")):
            soorten.insert(0, "Met druk")
        # eigen groep voor drukloze ballen (stage-ballen blijven bij de stages)
        if "Drukloos" in soorten and "Padel" not in soorten and it.get("sub") in ("Kokers & bipacks", "Dozen (18 tot 36 kokers)", "Overig", "Gravelballen", "Stage 1, 2 en 3") and "Schuim" not in soorten:
            if it.get("sub") != "Stage 1, 2 en 3" or re.search(r"x.?trainer", t):
                it["sub"] = "Drukloos"; drukloos += 1
        # kleuren uit titel, tags en varianten; zonder kleurwoord krijgt een gewone bal 'Geel', een stage-bal de kleur van de stage
        kl = []
        zoek_kl = " ".join([it["titel"], " ".join(it.get("tags") or []), " ".join(it.get("kleuren") or [])]).lower()
        for naam, rx in BAL_KLEUREN:
            if re.search(rx, zoek_kl): kl.append(naam)
        sk = {"Stage 3 (rood)": "Rood", "Stage 2 (oranje)": "Oranje", "Stage 1 (groen)": "Groen"}.get(stage)
        if sk and not re.search(r"stage ?[123]\s*(,|&|/|\+|en|and)\s*(stage ?)?[123](?![0-9])", titel): kl = [sk]   # een stage-bal heeft precies de kleur van zijn stage
        elif sk and sk not in kl: kl.append(sk)
        if not kl and stage == "Volledige bal (geel)": kl.append("Geel")
        bal = {}
        if stage: bal["stage"] = stage
        if soorten: bal["soort"] = soorten[0]; bal["soorten"] = soorten
        if kl: bal["kleur"] = kl
        if bal:
            it["bal"] = bal; n += 1
    print(f"Ballen met stage/soort/kleur: {n}; in de groep Drukloos: {drukloos}")
    return lijst


# ---------- ballen: inhoud, kenmerken en koppeling tussen koker/bipack en karton ----------
def _bal_verpakking(titel):
    """(soort, aantal kokers, ballen per koker) uit de titel: 'Doos met 18 tubes van 4', 'Bipack van 4', 'Tube van 3'."""
    t = (titel or "").lower()
    m = re.search(r"(?:doos|karton)\D{0,12}(\d+)\s*(?:tubes?|kokers?|bipacks?|buizen|polybags?)\D{0,6}(\d)\b", t) or re.search(r"(\d+)\s*(?:tubes?|kokers?|bipacks?|buizen|polybags?)\s*(?:van|met|à|a)\s*(\d)\b", t)
    if m and re.search(r"doos|dozen|karton", t):
        return ("doos", int(m.group(1)), int(m.group(2)))
    m = re.search(r"(bipack|bi-pack|tube|koker|buis|polybag|ton)\s*(?:van|met)?\s*(\d+)\b", t)
    if m:
        w = m.group(1)
        return ("bipack" if w.startswith("bi") else "polybag" if w == "polybag" else "ton" if w == "ton" else "koker", 2 if w.startswith("bi") else 1, int(m.group(2)))
    return None


_BAL_RUIS = {"doos", "dozen", "karton", "met", "van", "tubes", "tube", "kokers", "koker", "bipack", "bipacks", "ballen", "tennisballen", "tennisbal", "bal", "pack", "buizen", "padelballen"}


def _bal_model(titel):
    t = (titel or "").lower().replace("padelballen", "padel")
    t = re.sub(r"\(.*?\)", " ", t).replace("tennisballen", " ")
    return {w for w in re.split(r"[^a-z0-9à-ÿ+]+", t) if len(w) >= 2 and w not in _BAL_RUIS and not w.isdigit()}


def verrijk_ballen(lijst):
    """Voegt per bal de inhoud en kenmerken toe, en koppelt een koker/bipack aan het overeenkomstige karton (en omgekeerd)."""
    n = 0
    singles, dozen = [], []
    for it in lijst:
        if it.get("categorie") != "Ballen" or it.get("sub") in ("Jumbo- & souvenirballen",):
            continue
        vp = _bal_verpakking(it.get("titel"))
        t = (it.get("titel") or "").lower()
        specs = it.setdefault("specs", [])
        have = {str(a).lower() for a, _ in specs}
        def voeg(a, b):
            if a.lower() not in have and b:
                specs.append([a, b]); have.add(a.lower())
        if vp:
            soort, k, per = vp
            specs[:] = [s for s in specs if str(s[0]).lower() != "inhoud"]; have.discard("inhoud")      # de verpakking uit de titel wint (bv. "Tmp-30 ballen" is een modelnaam, geen aantal)
            noun = "polybags" if re.search(r"poly ?bag|zakje", t) else "bipacks" if re.search(r"bipack", t) and soort == "doos" and not re.search(r"tubes?|kokers?", t) else "kokers"
            bw = "bal" if per == 1 else "ballen"
            it["verpakkingen"] = [{"doos": f"Doos met {k} {noun} van {per} {bw}", "bipack": f"Bipack (2 kokers van {per} ballen)", "polybag": f"Polybag van {per} {bw}",
                                   "ton": f"Ton van {per} {bw}", "koker": f"Koker van {per} {bw}"}[soort]]
            if soort == "doos":
                voeg("Inhoud", f"{k} kokers met {per} ballen ({k * per} ballen)"); dozen.append((it, k, per))
            elif soort == "polybag":
                voeg("Inhoud", f"Polybag met {per} ballen"); singles.append((it, soort, per))
            elif soort == "ton":
                voeg("Inhoud", f"Ton met {per} ballen")
            elif soort == "bipack":
                voeg("Inhoud", f"Bipack: 2 kokers met elk {per} ballen ({2 * per} ballen)"); singles.append((it, soort, per))
            else:
                voeg("Inhoud", f"1 koker met {per} ballen"); singles.append((it, soort, per))
        bal = it.get("bal") or {}
        if bal.get("soort"): voeg("Soort bal", bal["soort"])
        elif "Padel" not in str(bal.get("soorten") or "") and str(bal.get("stage") or "Volledige").startswith("Volledige"): voeg("Soort bal", "Drukbal (met interne luchtdruk)")
        if bal.get("kleur"): voeg("Kleur", ", ".join(bal["kleur"]).lower().capitalize())
        ond = [naam for rx, naam in ((r"all.?court", "alle ondergronden"), (r"clay|gravel|terre|sand|zand", "gravel (terre battue)"), (r"hard.?court|hardcourt|indoor|tapijt", "hardcourt en indoor")) if re.search(rx, t)]
        if ond: voeg("Ondergrond", ", ".join(ond))
        if re.search(r"australian open", t): voeg("Toernooi", "Officiële bal van de Australian Open (Grand Slam)")
        elif re.search(r"(?<![a-z])atp(?![a-z])", t): voeg("Toernooi", "Bal van de ATP-tour")
        n += 1
    k = 0
    for dz, kk, per in dozen:
        mod = _bal_model(dz.get("titel"))
        if not mod:
            continue
        for sg, soort, p2 in singles:
            if (sg.get("merk") or "").lower() != (dz.get("merk") or "").lower() or _bal_model(sg.get("titel")) != mod:
                continue
            if p2 != per:
                continue
            sg.setdefault("karton", [])
            if all(x["url"] != dz["url"] for x in sg["karton"]):
                sg["karton"].append({"titel": dz["titel"], "url": dz["url"], "kokers": kk, "ballen": per})
            dz.setdefault("per_stuk", [])
            if all(x["url"] != sg["url"] for x in dz["per_stuk"]) and len(dz["per_stuk"]) < 6:
                dz["per_stuk"].append({"titel": sg["titel"], "url": sg["url"], "soort": soort, "ballen": p2})
            k += 1
    print(f"Ballen verrijkt: {n}; kokers/bipacks gekoppeld aan een karton: {k}")
    return lijst


def koppel_ballenmanden(lijst):
    """Grote hoeveelheden ballen (ton, polybag van 36+, karton) en drukloze trainingsballen: stel een ballenmand voor."""
    manden = []
    for m in lijst:
        if m.get("sub") != "Ballenmanden & trolleys" or not m.get("varianten"):
            continue
        t = m.get("titel") or ""
        if re.search(r"vervanging|tas\b|emmer|deksel", t, re.I):
            continue
        c = re.search(r"(\d{2,3})\s*(?:ballen|tennisballen)|ballen\D{0,3}(\d{2,3})|capaciteit\D{0,4}(\d{2,3})|voor\s+(\d{2,3})\b|(?<!\d)(\d{2,3})\s+tretorn", t, re.I)
        cap = next((int(g) for g in (c.groups() if c else ()) if g), 0)
        if cap < 50:
            continue
        manden.append((cap, float(m["varianten"][0].get("prijs_incl") or m["varianten"][0].get("prijs") or 0), m))
    if not manden:
        return lijst
    n = 0
    for it in lijst:
        if it.get("categorie") != "Ballen":
            continue
        vp = _bal_verpakking(it.get("titel"))
        totaal = 0
        if vp:
            s_, k, per = vp
            totaal = k * per
        bal = it.get("bal") or {}
        if "Padel" in (bal.get("soorten") or []) or it.get("sub") == "Jumbo- & souvenirballen":
            continue
        if not (totaal >= 36 or it.get("sub") == "Drukloos" or "Drukloos" in (bal.get("soorten") or [])):
            continue
        vraag = min(max(totaal, 72), 150)
        kand = [(cap, pr, m) for cap, pr, m in manden if cap >= min(vraag, 72) and m["varianten"][0].get("op_voorraad")]
        kand.sort(key=lambda x: (x[0] < vraag, abs(x[0] - vraag), x[1]))
        gekozen = []
        for cap, pr, m in kand:
            if all(m["url"] != g["url"] for g in gekozen):
                gekozen.append({"titel": m["titel"], "url": m["url"]})
            if len(gekozen) == 4:
                break
        if gekozen:
            it["mand"] = gekozen; n += 1
    print(f"Ballen met voorstel voor een ballenmand: {n}")
    return lijst


# ---------- eigen teksten voor artikelen met een foute of ontbrekende naam of uitleg ----------
EIGEN_TEKSTEN = [
    (re.compile(r"bespanhandleiding|snaargids"), {
        "titel": "Snaargids (bespanpriem)",
        "categorie": "Bespanmachines", "sub": "Accessoires & onderdelen",
        "beschrijving": "De snaargids, ook bespanpriem of bespanalen genoemd, is een klein gereedschap voor wie rackets bespant. Het is een dunne metalen pen met een handgreep. "
                        "Hij zorgt dat de snaar makkelijk door de oogjes (de gaatjes in het frame) glijdt, zodat je minder moet duwen en wringen en de snaar niet beschadigt. "
                        "Dat werkt vooral prettig bij een volle bespanning, dikke snaren of kleine oogjes.",
        "punten": ["Zo werkt het: steek de punt van de pen in het oogje van het frame en laat de snaar langs de pen naar binnen glijden.",
                   "Tweede manier: rijg de snaar eerst door de gids zelf en schuif het geheel door het oogje, zo gaat de snaar meteen goed door.",
                   "Trek de pen en de snaar samen door het frame en ga verder volgens je bespanschema.",
                   "Gebruik de gids rustig en forceer niet: de pen is dun en kan buigen.",
                   "Handig voor bespanners in de winkel of club en voor wie thuis een racket bespant."],
        "specs": [["Gebruik", "Snaar door de oogjes van het frame leiden"], ["Soort", "Bespanaccessoire (handgereedschap)"], ["Uitvoering", "Metalen pen met handgreep"]],
    }),
    (re.compile(r"luxilon(?!.*rough).*element|element(?!.*rough).*luxilon"), {
        "beschrijving": "De Luxilon Element is een co-polyester snaar met Multi-Mono-technologie: de snaar bestaat uit meerdere dunne monofilamentdraadjes die samen één snaar vormen (volgens testers tien). "
                        "Zo krijg je de controle en spin van een polyester, maar met meer gevoel en comfort dan bij een klassieke, stugge poly. "
                        "Luxilon rekent hem zelf tot zijn zachtste en meest comfortabele snaren, ideaal voor spelers met een snelle, volle slag die harde trillingen niet prettig vinden. "
                        "Het zwakke punt is de duurzaamheid: de snaar verliest sneller spanning en slijt sneller dan een gewone poly.",
        "punten": ["Multi-Mono: meerdere dunne monofilamenten fuseren tot één snaar. Het is dus geen multifilament zoals synthetische of natuurlijke darm.",
                   "Zacht en comfortabel voor een polyester, met weinig harde trillingen.",
                   "Veel controle en een goede balpakking, met solide spin en goed gevoel bij touch-slagen.",
                   "Volgens testers krachtiger dan de meeste Luxilon-polyesters.",
                   "Beperkte duurzaamheid: de snaar verliest spanning en slijt sneller. Vervang hem tijdig, bij veel singles na ongeveer 2 tot 4 uur spelen.",
                   "De 1,30 mm is duurzamer dan de 1,25 mm; de 1,25 mm geeft iets meer gevoel."],
        "specs_set": {"Soort snaar": "Co-polyester (Multi-Mono)"},
        "profiel": {"controle": 5, "kracht": 3, "comfort": 4, "spin": 4, "duurzaamheid": 2,
                    "uitleg": "Een polyester die zacht aanvoelt: meerdere dunne monofilamenten vormen samen één snaar. Je houdt de controle en spin van poly, met veel meer comfort voor je arm.",
                    "voordelen": ["Veel controle en een zuivere balpakking", "Zacht en armvriendelijk voor een polyester", "Solide spin en meer kracht dan een gewone poly"],
                    "nadelen": ["Beperkte duurzaamheid: slijt en verliest sneller spanning", "Duurder dan een gewone polyester", "Minder spin-bijt dan een gevormde of ruwe poly"]},
    }),
]


SUB_DOEL = {
    "Kegels, pionnen & hoepels": "om oefenzones af te bakenen en loop- en coördinatieoefeningen op te zetten",
    "Ballenmanden & trolleys": "om ballen vlot te verzamelen, te bewaren en te verplaatsen tijdens de training",
    "Ballenrappers & ballenvangers": "om ballen snel van de grond op te rapen zonder te bukken",
    "Opwarming & pedagogisch": "om techniek, reactie en balgevoel op een speelse manier te trainen",
    "Ladders & coördinatie": "om voetenwerk, snelheid en coördinatie te trainen",
    "Medailles & prijzen": "als prijs of herinnering bij toernooien en clubactiviteiten",
    "Borstels & sleepnetten": "om de gravelbaan na het spelen glad en speelklaar te maken",
    "Netten & palen": "om een tennisbaan of oefenveld correct in te richten",
    "Lijnen": "om de lijnen van de tennisbaan aan te brengen of te onderhouden",
    "Scoreborden": "om de stand tijdens de wedstrijd duidelijk zichtbaar te houden",
    "Stoelen & banken": "om spelers, scheidsrechters en toeschouwers langs de baan te laten zitten",
    "Gripvergroters": "om het handvat van je racket dikker te maken zonder een nieuwe grip te kopen",
    "Markeerstiften": "om je snaren of racket duidelijk te markeren",
    "Sjablonen": "om een logo of tekst netjes op de snaren aan te brengen",
    "Loodband & balancer": "om gewicht en balans van je racket nauwkeurig aan te passen",
    "Beschermtape": "om de rand van je racketkop te beschermen tegen krassen en slagen",
    "Verzorging & onderhoud": "om je materiaal langer in goede staat te houden",
    "Merchandise": "als leuk aandenken of cadeau voor tennisspelers",
    "Drinkflessen": "om op de baan en onderweg voldoende te blijven drinken",
    "Gezondheid & herstel": "om gewrichten te ondersteunen, blessures te helpen voorkomen en sneller te herstellen",
    "Trillingsdempers": "om trillingen van de snaren te dempen en het gevoel te verbeteren",
    "Tubings, grommets & bumpers": "om de snaarenrand van je racket te beschermen en te herstellen",
    "Accessoires & onderdelen": "om je bespanmachine of bespangereedschap aan te vullen of te herstellen",
    "Jumbo- & souvenirballen": "als opvallende ballen voor decoratie, handtekeningen of pretspelletjes",
    "Dozen (18 tot 36 kokers)": "voor clubs, trainers en spelers die veel ballen nodig hebben",
    "Kokers & bipacks": "voor wedstrijden en training, per koker of verpakking",
    "Drukloos": "voor training en ballenmachines: drukloze ballen verliezen geen druk en gaan langer mee",
}
TAK_DOEL = {"Bespanmachines": "om rackets zelf of in de club te bespannen", "Ballenmachines": "om ballen automatisch te laten uitspelen tijdens de training"}


def ballenmand_specs(lijst):
    """Bij ballenmanden is 'Inhoud: 72 ballen' de capaciteit: ballen zijn nooit inbegrepen."""
    n = 0
    for it in lijst:
        if it.get("sub") != "Ballenmanden & trolleys":
            continue
        sp = it.get("specs") or []
        namen = [str(a).lower() for a, _ in sp]
        nieuw = []
        for a, b in sp:
            if str(a).lower() in ("inhoud", "aantal in verpakking", "verpakking") and "capaciteit" not in namen:
                a = "Capaciteit"; n += 1
            elif str(a).lower() in ("inhoud", "aantal in verpakking", "verpakking"):
                continue
            nieuw.append([a, b] if isinstance(sp[0], list) else (a, b))
        it["specs"] = nieuw
    print(f"Ballenmanden: capaciteit i.p.v. inhoud bij {n} artikelen")
    return lijst


def eigen_omschrijving(it):
    """Eigen, begrijpelijke omschrijving uit de gegevens van het artikel (nooit de tekst van de leverancier)."""
    naam = re.sub(r"\s+", " ", re.sub(r"\s*\([^)]*\)\s*", " ", it.get("titel") or "")).strip()
    if it.get("sub") == "Jumbo- & souvenirballen" and naam:
        tl = (it.get("titel") or "").lower()
        z = [f"{naam} is een extra grote tennisbal, bedoeld als souvenir, relatie- of clubgeschenk en als blikvanger in de winkel, de club of thuis."]
        z.append("Het is geen wedstrijdbal: hij is veel te groot om mee te spelen, maar wel leuk om te laten signeren of als herinnering aan een toernooi, speler of merk.")
        if re.search(r"giant|reuzen|jumbo|geante", tl): z.append("Dit is een grote uitvoering van het merk.")
        elif re.search(r"mid|middel|medium", tl): z.append("Dit is een middelgrote uitvoering: groter dan een gewone bal, maar handiger dan de grote jumbobal.")
        sp0 = {str(x).lower(): str(y) for x, y in (it.get("specs") or [])}
        if sp0.get("afmetingen") or sp0.get("afmeting"): z.append("Afmetingen: " + (sp0.get("afmetingen") or sp0.get("afmeting")) + ".")
        if sp0.get("materiaal"): z.append("Materiaal: " + sp0["materiaal"].lower() + ".")
        return " ".join(z)
    doel = SUB_DOEL.get(it.get("sub") or "") or TAK_DOEL.get(it.get("categorie") or "")
    if not naam or not doel:
        return ""
    sp = {str(a).lower(): str(b) for a, b in (it.get("specs") or [])}
    if it.get("sub") == "Borstels & sleepnetten" and re.search(r"sleepnet|veegnet", it.get("titel") or "", re.I):
        spx = {str(a).lower(): str(b) for a, b in (it.get("specs") or [])}
        tl = (it.get("titel") or "").lower()
        z = [f"{naam} is een sleepnet om de gravelbaan na het spelen glad en speelklaar te maken. Je trekt het achter je aan over de baan, zodat het gravel weer mooi vlak ligt."]
        hout = "hout" in tl
        pvc = (not hout) and ("pvc" in tl or "pvc" in (spx.get("materiaal") or "").lower())
        balk = "een houten balk" if hout else "een PVC-balk" if pvc else "een balk"
        if re.search(r"\benkel", tl):
            z.append(f"Dit model heeft {balk} met daarachter een enkel, zwart net. Er bestaat ook een uitvoering met een dubbel net.")
        elif "dubbelstructuur" in tl or "dubbel" in tl:
            z.append(f"Dit model heeft {balk} met een dubbel net, voor een grondiger resultaat dan een enkel net.")
        elif hout or pvc:
            z.append(f"Dit model heeft {balk} waaraan het net vasthangt.")
        if pvc: z.append("PVC is lichter dan hout, zodat het sleepnet gemakkelijker te hanteren is.")
        af = spx.get("afmetingen") or spx.get("afmeting")
        if not af and spx.get("breedte") and spx.get("lengte"): af = f"{spx['breedte']} breed en {spx['lengte']} lang"
        elif not af and spx.get("breedte"): af = spx["breedte"] + " breed"
        if af: z.append("Afmetingen: " + af + ".")
        return " ".join(z)
    zin = [f"{naam} is bedoeld {doel}."]
    feiten = []
    if sp.get("materiaal"): feiten.append("is gemaakt van " + sp["materiaal"].lower())
    afm = sp.get("afmetingen") or sp.get("afmeting")
    if afm: feiten.append("meet " + afm)
    if sp.get("gewicht"): feiten.append("weegt " + sp["gewicht"])
    if sp.get("capaciteit"): feiten.append("biedt plaats aan " + sp["capaciteit"])
    if feiten:
        zin.append("Het artikel " + ", ".join(feiten[:-1]) + (" en " if len(feiten) > 1 else "") + feiten[-1] + ".")
    inh = sp.get("inhoud") or sp.get("aantal in verpakking") or sp.get("verpakking")
    if it.get("sub") == "Ballenmanden & trolleys":
        zin.append("Ballen zijn niet inbegrepen.")
    elif inh: zin.append(f"Per verpakking krijg je: {inh}.")
    if it.get("categorie") == "Ballen":
        sp2 = {str(a).lower(): str(b) for a, b in (it.get("specs") or [])}
        extra = []
        if sp2.get("toernooi"): extra.append(sp2["toernooi"] + ".")
        if sp2.get("soort bal"): extra.append("Soort: " + sp2["soort bal"].lower() + ".")
        if sp2.get("ondergrond"): extra.append("Geschikt voor " + sp2["ondergrond"] + ".")
        bk = (it.get("bal") or {}).get("kleur") or []
        if bk: extra.append("Kleur: " + ", ".join(x.lower() for x in bk) + ".")
        if it.get("karton"): extra.append("Veel spelers of een club? Dit artikel is ook per karton verkrijgbaar (zie hieronder).")
        return " ".join(zin + extra)
    kl = it.get("kleuren") or []
    if isinstance(kl, str): kl = [kl]
    if len(kl) > 1: zin.append(f"Verkrijgbaar in {len(kl)} kleuren: {', '.join(k.lower() for k in kl[:8])}.")
    elif len(kl) == 1: zin.append(f"Kleur: {kl[0].lower()}.")
    return " ".join(zin)


def herschrijf_omschrijvingen(lijst, eigen):
    """Vervangt de tekst van de leverancier door een eigen omschrijving, behalve waar jij zelf een tekst schreef."""
    n = 0
    for it in lijst:
        if id(it) in eigen or it.get("racket") or it.get("grip") or it.get("_eigen_besch"):
            continue
        if it.get("categorie") == "Snaren" or it.get("uitleg"):
            continue
        it["beschrijving"] = eigen_omschrijving(it); n += 1
    for it in lijst:
        it.pop("_eigen_besch", None)
    print(f"Eigen omschrijvingen gemaakt: {n}")
    return lijst


def sleepnet_specs(lijst):
    """Bij sleepnetten is 'Materiaal' het materiaal van de balk waar het net aan hangt (hout of PVC)."""
    for it in lijst:
        if it.get("sub") != "Borstels & sleepnetten" or not re.search(r"sleepnet|veegnet", it.get("titel") or "", re.I):
            continue
        tl = (it.get("titel") or "").lower()
        sp = [s for s in (it.get("specs") or []) if str(s[0]).lower() != "materiaal"]
        oud = next((str(s[1]) for s in (it.get("specs") or []) if str(s[0]).lower() == "materiaal"), "")
        if "hout" in tl: sp.insert(0, ["Materiaal balk", "Hout"])
        elif "pvc" in tl or "pvc" in oud.lower(): sp.insert(0, ["Materiaal balk", "PVC (lichter dan hout)"])
        else: sp = (it.get("specs") or [])
        if re.search(r"\benkel", tl): sp.append(["Net", "Enkel net (zwart)"])
        elif "dubbel" in tl: sp.append(["Net", "Dubbel net"])
        it["specs"] = sp
    return lijst


def pas_eigen_teksten_toe(lijst):
    n = 0
    for it in lijst:
        hs = (it.get("titel") or "").lower() + " " + (it.get("url") or "").lower()
        for patroon, data in EIGEN_TEKSTEN:
            if patroon.search(hs):
                it.update({k: v for k, v in data.items() if k != "specs_set"})
                for lab, val in (data.get("specs_set") or {}).items():
                    sp = [x for x in (it.get("specs") or []) if str(x[0]).lower() != lab.lower()]
                    it["specs"] = [[lab, val]] + sp
                if data.get("beschrijving"): it["_eigen_besch"] = True
                n += 1
    print(f"Eigen teksten toegepast: {n}")
    return lijst


RACKET_VERSLAG = []
OVERGRIP_IDS = set()

MAX_PER_COLLECTIE = 600
VASTE_COLLECTIES = [("stoelen-banken-tennisbaan", "Stoelen / Banken"), ("tennisflessen", "Drinkflessen"), ("parafarmacie", "Gezondheid & herstel"), ("tennisbespanmachines", "Tennisbespanmachines"), ("bespanmachines", "Bespanmachines"), ("tennisrackets", "Tennisrackets"), ("rackets", "Rackets"), ("bespanmachines-tennis", "Bespanmachines tennis"), ("tennis-bespanmachines", "Tennis bespanmachines"), ("machines-a-corder", "Machines à corder")]


def collecties():
    """Alle collecties van de winkel: lijst van {handle, title}."""
    uit, pagina = [], 1
    while pagina <= 20:
        try:
            lijst = vraag("/collections.json", limit=250, page=pagina).get("collections", [])
        except (requests.RequestException, ValueError):
            break
        if not lijst:
            break
        uit.extend(lijst)
        if len(lijst) < 250:
            break
        pagina += 1
    return uit


def collectie_plek(c):
    naam = ((c.get("title") or "") + " " + (c.get("handle") or "").replace("-", " ")).lower()
    if racket_woord(naam) and not any(x in naam for x in ("tas", "hoes", "accessoire", "snaar", "bag", "overgrip", "padel", "pickle", "badminton", "squash", "beach")):
        return "Rackets", None, naam
    if any(re.search(r"\b" + re.escape(x) + r"\b", naam) for x in COLLECTIE_NEGEREN):
        return None
    for woorden, tak, sub in COLLECTIE_REGELS:
        if treft(naam, woorden):
            return tak, sub, naam
    return None


def collectie_handles(handle):
    """Alle artikel-handles van een collectie: eerst via de JSON-lijst, daarna aangevuld met de links op de collectiepagina."""
    gevonden, objecten = [], {}
    for pagina in range(1, 12):
        try:
            lijst = vraag(f"/collections/{handle}/products.json", limit=250, page=pagina).get("products", [])
        except (requests.RequestException, ValueError):
            break
        if not lijst:
            break
        for p in lijst:
            if p["handle"] not in objecten:
                objecten[p["handle"]] = p
                gevonden.append(p["handle"])
        if len(lijst) < 250:
            break
    for pagina in range(1, 15):
        try:
            pagina_html = haal_tekst(f"{SHOP}/collections/{handle}?page={pagina}")
        except requests.RequestException:
            break
        nieuw = [h for h in dict.fromkeys(re.findall(r"/products/([a-z0-9][a-z0-9\-_%]*)", pagina_html)) if h not in gevonden]
        if not nieuw:
            break
        gevonden.extend(nieuw)
        if len(gevonden) >= MAX_PER_COLLECTIE:
            break
    return gevonden[:MAX_PER_COLLECTIE], objecten


BESPAN_GEREEDSCHAP = re.compile(r"schaar|kniptang|startklem|starttang|(?<![a-z])tang|stringmeter|spanningsmeter|handleiding|snaargids|priem|alene|beitel|boormachine|boor\b|oogjes|knip", re.I)


def collectie_indeling(p, tak, sub):
    """Tak/subcategorie voor een artikel uit een collectie. Voor de machines houden we de splitsing machine/onderdeel aan."""
    t = zoektekst(p)
    tp = titel_plek(p)
    if tak == "Bespanmachines" and BESPAN_GEREEDSCHAP.search((p.get("title") or "").lower()) and not re.search(r"machine\s+(cb|met)", (p.get("title") or "").lower()):
        return "Bespanmachines", "Accessoires & onderdelen"
    if tp and (tak not in ("Rackets", "Ballenmachines", "Bespanmachines") or re.match(r"tube\s+ballenmachine\b", (p.get("title") or "").lower())):
        return tp
    if sub:
        return tak, sub
    plek = deel_in(p)
    if plek and plek[0] == tak:
        return plek
    if tak == "Snaren":
        if plek and plek[0] == "Snaren":
            return plek
        return tak, ("Snaren op rol" if re.search(r"spoel|bobine|(?<![a-zà-ÿ])rol\b|\b(?:100|200)\s?m", t) else "Snaren per set")
    if tak == "Ballen":
        return plek if plek and plek[0] == "Ballen" else (tak, "Overig")
    if tak in ("Terreinmateriaal", "Trainersmateriaal") and plek:
        return plek                      # algemene collectie: de zoekwoorden bepalen waar het artikel hoort
    if tak == "Accessoires":
        t_zt = " ".join([p.get("title") or "", p.get("product_type") or "", p.get("handle") or ""]).lower()
        for tk, sb, woorden in REGELS:
            if tk == "Accessoires" and treft(t_zt, woorden):
                return tk, sb
        return tak, "Overig"
    if tak == "Rackets":
        return tak, racket_merk(p)
    if tak == "Bespanmachines":
        if BESPAN_GEREEDSCHAP.search((p.get("title") or "").lower()):
            return "Bespanmachines", "Accessoires & onderdelen"      # losse gereedschappen die bij elke machine passen
        return tak, bespan_sub(t)
    if tak == "Ballenmachines":
        return tak, ("Onderdelen & accessoires" if (is_onderdeel(t, MACHINE_WOORDEN) or " voor " in t or begint_onderdeel(p)) else "Ballenmachines")
    return tak, "Overig"


def collectie_stap(alle, items, teller, verslag):
    """Voegt de artikelen uit de relevante collecties toe aan items (en corrigeert de indeling). Schrijft een verslag."""
    per_handle = {p["handle"]: p for p in alle}
    RAW_P.update(per_handle)
    try:
        cols = collecties()
    except Exception as e:
        verslag.append(f"Collecties ophalen mislukt: {e}")
        return
    verslag.append(f"{len(cols)} collecties in de winkel")
    # Vaste collecties die we altijd ophalen, ook als de winkel ze niet in de collectielijst toont (naam zoals op tennispro.nl)
    for h, titel in VASTE_COLLECTIES:
        if not any(c.get("handle") == h for c in cols):
            cols.append({"handle": h, "title": titel})
            verslag.append(f"  (vaste collectie toegevoegd: {h})")
    toegevoegd = gecorrigeerd = 0
    gekozen = []
    for c in cols:
        plek = collectie_plek(c)
        if not plek:
            verslag.append(f"  - {c.get('title')} ({c.get('handle')}): niet gebruikt")
            continue
        gekozen.append((c, plek))
    # eerst de algemene collecties, daarna de specifieke (die winnen); binnen elk deel eerst de machines en de rest, de rackets-collecties helemaal achteraan
    # (rackets komen al uit de productlijst), zodat een tijdbudget nooit de bespan- en ballenmachines of accessoires afsnijdt
    # de ruim 100 racketcollecties (per merk, niveau, enz.) kosten het meeste tijd en komen helemaal achteraan: de rackets zelf komen al uit de productlijst
    gekozen.sort(key=lambda x: (x[1][0] == "Rackets", x[1][1] is not None, x[1][0] not in ("Bespanmachines", "Ballenmachines")))
    for c, plek in gekozen:
        tak, sub, _ = plek
        if verstreken() > BUDGET_COLLECTIES:
            verslag.append(f"  ! Tijdbudget bereikt: collectie {c.get('title')} en de volgende zijn overgeslagen (volgende run).")
            continue
        handles, objecten = collectie_handles(c["handle"])
        if not handles:
            import difflib
            kand = difflib.get_close_matches(c["handle"], [x.get("handle") or "" for x in cols if x is not c], n=3, cutoff=0.5)
            verslag.append(f"  ! LET OP: collectie {c.get('title')} ({c['handle']}) geeft geen artikelen. Hernoemd of verwijderd bij tennispro? Mogelijk nieuwe naam: {', '.join(kand) or 'onbekend'}")
        nieuw_h = [h for h in handles if h not in per_handle and h not in objecten]
        extra, mislukt = haal_extra(nieuw_h, BUDGET_COLLECTIES) if nieuw_h else ([], 0)
        for p in extra:
            per_handle[p["handle"]] = p
        for h, p in objecten.items():
            per_handle.setdefault(h, p)
        RAW_P.update(per_handle)
        n_nieuw = n_corr = 0
        for h in handles:
            p = per_handle.get(h)
            if not p or not p.get("variants"):
                continue
            if uitgesloten(p) or geen_assortiment(p):
                verslag.append(f"    ! overgeslagen uit {c.get('handle')}: {p.get('title')} ({h}) - uitgesloten of geen assortiment")
                continue
            if tak != "Rackets" and is_racket(p):
                continue          # rackets horen enkel bij Rackets, nooit bij accessoires, snaren e.d.
            if tak == "Rackets":
                if not is_racket(p):
                    continue
                RACKET_COLS.setdefault(p["handle"], set()).add(((c.get("title") or "") + " " + (c.get("handle") or "")).strip())
            nt, ns = collectie_indeling(p, tak, sub)
            if (nt, ns) == ("Accessoires", "Overgrips"):
                OVERGRIP_IDS.add(p["id"])
            elif (nt, ns) == ("Accessoires", "Basisgrips") and p["id"] in OVERGRIP_IDS:
                continue          # staat al in de collectie Overgrips: die wint van een algemene gripcollectie
            bestaand = items.get(p["id"])
            if bestaand and bestaand["categorie"] == nt and (bestaand.get("sub") == ns or sub is None):
                continue          # al goed ingedeeld (bij een algemene collectie blijft de bestaande subcategorie)
            if bestaand:
                teller[(bestaand["categorie"], bestaand.get("sub"))] = teller.get((bestaand["categorie"], bestaand.get("sub")), 1) - 1
                n_corr += 1
            else:
                n_nieuw += 1
            items[p["id"]] = bouw(p, nt, ns)
            teller[(nt, ns)] = teller.get((nt, ns), 0) + 1
        toegevoegd += n_nieuw
        gecorrigeerd += n_corr
        verslag.append(f"  + {c.get('title')} ({c.get('handle')}): {len(handles)} artikelen -> {tak} / {sub or 'per artikel'}; "
                       f"nieuw {n_nieuw}, verplaatst {n_corr}, niet op te halen {mislukt}")
    print(f"Collecties: {toegevoegd} artikelen toegevoegd, {gecorrigeerd} verplaatst", flush=True)


def licht_update():
    """Snelle update: enkel prijs en voorraad (beschikbaar of niet) van de bestaande artikelen, zonder collecties, sitemap of voorraadaantallen.
    Duurt een paar minuten en kost dus weinig GitHub-minuten. De volledige update (indeling, teksten, nieuwe artikelen) blijft apart draaien."""
    try:
        with open("products.json", encoding="utf-8") as f:
            bestaand = json.load(f)
    except (OSError, ValueError) as e:
        print(f"products.json niet te lezen ({e}): eerst de volledige update draaien.")
        return 1
    try:
        alle = alle_producten()
    except requests.RequestException as e:
        print(f"Productlijst ophalen mislukt: {e}. products.json blijft ongewijzigd.")
        return 1
    per_handle = {p["handle"]: p for p in alle}
    prijs_gewijzigd = voorraad_gewijzigd = niet_gevonden = 0
    for it in bestaand:
        handle = (it.get("url") or "").rsplit("/", 1)[-1]
        p = per_handle.get(handle)
        if not p:
            niet_gevonden += 1
            continue
        per_id = {v.get("id"): v for v in p.get("variants", [])}
        for rec in it.get("varianten", []):
            v = per_id.get(rec.get("id"))
            if v is None:
                if rec.get("op_voorraad"):
                    rec["op_voorraad"] = False; rec["voorraad"] = 0; voorraad_gewijzigd += 1
                continue
            nieuw_incl = adviesprijs_incl(v)
            if abs(nieuw_incl - (rec.get("prijs_incl") or 0)) > 0.004:
                rec["prijs_incl"] = nieuw_incl; rec["prijs"] = round(nieuw_incl / BTW_FACTOR, 2); prijs_gewijzigd += 1
            rec["tennispro_prijs_incl"] = round(float(v["price"]), 2)
            nu = bool(v.get("available"))
            if nu != bool(rec.get("op_voorraad")):
                voorraad_gewijzigd += 1
                rec["op_voorraad"] = nu
                rec["voorraad"] = None if nu else 0        # weer op voorraad: aantal onbekend tot de volgende volledige update
            elif not nu:
                rec["voorraad"] = 0
        if it.get("varianten"):
            it["prijs"] = min(r["prijs"] for r in it["varianten"])
            it["prijs_incl"] = min(r["prijs_incl"] for r in it["varianten"])
            it["op_voorraad"] = any(r.get("op_voorraad") for r in it["varianten"])
    print(f"Lichte update: {len(bestaand)} artikelen, {prijs_gewijzigd} prijswijzigingen, {voorraad_gewijzigd} voorraadwijzigingen, "
          f"{niet_gevonden} artikelen niet in de publieke lijst (blijven ongewijzigd tot de volgende volledige update)")
    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(bestaand, f, ensure_ascii=False, indent=1)
    return 0


_TAGKLEUR = {"ROUGE": "Rood", "JAUNE": "Geel", "BLEU": "Blauw", "VERT": "Groen", "ORANGE": "Oranje", "NOIR": "Zwart", "BLANC": "Wit",
             "ROSE": "Roze", "VIOLET": "Paars", "GRIS": "Grijs", "FLUO": "Fluo", "MARINE": "Marineblauw"}


def _tagkleuren(m):
    uit = []
    for t in (m.get("tags") or []):
        mm = re.match(r"^[A-Z]{2,4}\d{2,4}[A-Z]?-([A-Z]+)$", str(t))
        if mm and mm.group(1) in _TAGKLEUR and _TAGKLEUR[mm.group(1)] not in uit:
            uit.append(_TAGKLEUR[mm.group(1)])
    return uit


def _eigen_kleur_uit_tags(m, leden):
    """Tennispro zet bij elke kleurversie de tags van de hele reeks. De kleur die enkel bij dit artikel staat is de zijne;
    heeft het er geen extra, dan is het de kleur die alle leden delen."""
    eigen = _tagkleuren(m)
    if not eigen:
        return ""
    gedeeld = set(eigen)
    for o in leden:
        gedeeld &= set(_tagkleuren(o))
    uniek = [k for k in eigen if k not in gedeeld]
    if len(uniek) == 1:
        return uniek[0]
    if not uniek and len(gedeeld) == 1:
        return next(iter(gedeeld))
    return ""


def normaliseer_kleuren(lijst):
    for p in lijst:
        kl_ = p.get("kleuren")
        if isinstance(kl_, str):
            p["kleuren"] = [x.strip() for x in re.split(r"[,/;]", kl_) if x.strip()]
        elif isinstance(kl_, (list, tuple)) and len(kl_) > 2 and all(isinstance(x, str) and len(x) == 1 for x in kl_):
            p["kleuren"] = ["".join(kl_)]
    return lijst


def bundel_kleuren(lijst):
    """Tennispro zet elke kleur als apart product online (zelfde titel, eigen link). Wij bundelen die tot 1 artikel met een kleurkeuze."""
    groepen = {}
    for p in lijst:
        kl_ = p.get("kleuren")           # altijd een lijst (een losse tekst "Zwart" werd anders letter per letter een kleur)
        if isinstance(kl_, str):
            p["kleuren"] = [x.strip() for x in re.split(r"[,/;]", kl_) if x.strip()]
        elif isinstance(kl_, (list, tuple)) and kl_ and all(isinstance(x, str) and len(x) == 1 for x in kl_) and len(kl_) > 2:
            p["kleuren"] = ["".join(kl_)]
        if p.get("racket") or not p.get("varianten"):
            continue
        sl = ((p.get("titel") or "").strip().lower(), (p.get("merk") or "").strip().lower(), p.get("categorie"), p.get("sub"))
        groepen.setdefault(sl, []).append(p)
    weg = set(); gebundeld = 0
    # enkel bundelen wat echt dezelfde uitvoering in een andere kleur is: de prijs moet (bijna) gelijk zijn.
    # Zelfde titel maar andere prijs = ander model (bv. bank met of zonder rugleuning): die blijven apart.
    clusters = []
    for leden in groepen.values():
        leden = sorted(leden, key=lambda m: (m["varianten"][0].get("prijs_incl") or 0))
        huidig = []
        for m in leden:
            pr = m["varianten"][0].get("prijs_incl") or 0
            if huidig and pr > (huidig[0]["varianten"][0].get("prijs_incl") or 0) * 1.1 + 0.005:
                clusters.append(huidig); huidig = []
            huidig.append(m)
        if huidig:
            clusters.append(huidig)
    # artikelen met een andere afmeting (hoogte, lengte, diameter, ...) zijn geen kleurvarianten van elkaar: apart houden
    def afm(m):
        uit = {}
        for a, b in (m.get("specs") or []):
            lab = str(a).lower()
            if re.search(r"afmeting|hoogte|lengte|breedte|diameter|doorsnede|grootte|maat", lab) and not re.search(r"verpakking|inhoud|aantal", lab):
                uit[re.sub(r"s$", "", lab.strip())] = re.sub(r"[^0-9a-z]", "", str(b).lower())
        return uit
    def _compat(x, y):
        gem = set(x) & set(y)
        if gem:
            return all(x[k] == y[k] for k in gem)
        return not x or not y or True
    nieuwe = []
    for leden in clusters:
        subs = []
        for m in leden:
            sig = afm(m)
            for sb in subs:
                if _compat(sb[0], sig):
                    sb[1].append(m)
                    if not sb[0]: sb[0].update(sig)
                    break
            else:
                subs.append([dict(sig), [m]])
        nieuwe.extend(sb[1] for sb in subs)
    if len(nieuwe) != len(clusters):
        print(f"Kleurbundels gesplitst op afmeting: {len(nieuwe) - len(clusters)} extra groepen")
    clusters = nieuwe
    for leden in clusters:
        if len(leden) < 2:
            continue
        basis = leden[0]
        varianten, namen, skus = [], set(), set()
        for m in leden:
            kl = (m.get("kleuren") or [""])[0] or _eigen_kleur_uit_tags(m, leden)
            for v in m["varianten"]:
                sku = str(v.get("sku") or "")
                if sku and sku in skus:
                    continue
                nv = dict(v); nv["url"] = m["url"]; nv["foto"] = m.get("foto") or ""
                naam = v.get("naam") or ""
                if naam in ("", "Default Title"):
                    naam = kl
                elif kl and kl.lower() not in naam.lower():
                    naam = f"{kl} / {naam}"
                if not naam:
                    naam = "Andere kleur"
                basisnaam, n = naam, 2
                while naam in namen:
                    naam = f"{basisnaam} ({n})"; n += 1
                namen.add(naam); nv["naam"] = naam
                if kl and not nv.get("kleur"):
                    nv["kleur"] = kl
                if sku:
                    skus.add(sku)
                varianten.append(nv)
        if len(varianten) < 2:
            continue
        def uniek(sleutel):
            uit = []
            for m in leden:
                for x in (m.get(sleutel) or []):
                    if x not in uit:
                        uit.append(x)
            return uit
        fotos = []
        for m in leden:
            for f_ in [m.get("foto")] + list((m.get("fotos") or [])[:1]):
                if f_ and f_ not in fotos:
                    fotos.append(f_)
        voorraad = [v for v in varianten if v.get("op_voorraad")]
        eerste = (voorraad or varianten)[0]
        basis["varianten"] = varianten
        basis["fotos"] = fotos[:14]
        basis["urls"] = [m["url"] for m in leden]
        for sl in ("kleuren", "diktes", "verpakkingen"):
            basis[sl] = uniek(sl)
        basis["op_voorraad"] = bool(voorraad)
        for sl in ("prijs", "prijs_incl", "oude_prijs"):
            basis[sl] = eerste.get(sl)
        if basis["kleuren"]:
            basis["specs"] = [x for x in (basis.get("specs") or []) if str(x[0]).lower() != "kleur"] + [["Kleur", ", ".join(basis["kleuren"])]]
        for m in leden[1:]:
            weg.add(id(m))
        gebundeld += len(leden) - 1
    uit = [p for p in lijst if id(p) not in weg]
    print(f"Kleuren gebundeld: {gebundeld} dubbele artikelen samengevoegd")
    return uit


ONDERDEEL_RE = re.compile(r"vervang|reserve|onderdel|zitting|beschermhoes|^batterij|^accu(?![a-zà-ÿ])|netadapter|(?<![a-zà-ÿ])optie|trommel|voeding|klep|(?<![a-zà-ÿ])veer(?![a-zà-ÿ])|uittrekhamer|o-ring|delrin|messen|rubbers?\b|tas voor|hoes voor|kit voor", re.I)
LINK_STOP = {"voor", "met", "van", "de", "het", "een", "set", "stuks", "tennis", "ref", "model", "type", "breedte", "lengte", "hoogte", "super", "pro", "plus"}


def _linkwoorden(t):
    t = (t or "").lower()
    t = re.sub(r"chasse.?eau apparaat", "waterschuiver", t)
    t = re.sub(r"scheidsrechter(?:s)?stoel", "scheidsrechtersstoel", t)
    t = re.sub(r"\bref\.?\s*\w+|\bkwaliteit\b", " ", t)
    return {w for w in re.split(r"[^a-z0-9à-ÿ]+", t) if len(w) >= 3 and w not in LINK_STOP and not w.isdigit()}


def koppel_onderdelen(lijst):
    """Koppelt onderdelen en vervangstukken ("... voor <artikel>") aan het artikel waarvoor ze dienen, in beide richtingen."""
    n = 0
    hoofd = [p for p in lijst if not ONDERDEEL_RE.search(p.get("titel") or "") and p.get("categorie") not in ("Rackets", "Snaren")]
    freq = {}
    for h in hoofd:
        for w in _linkwoorden(h.get("titel")):
            freq[w] = freq.get(w, 0) + 1
    for p in lijst:
        t = p.get("titel") or ""
        if not ONDERDEEL_RE.search(t):
            continue
        m = re.search(r"\bvoor\b\s+(.+)$", t, re.I)
        if not m:
            continue
        doel = _linkwoorden(m.group(1))
        if len(doel) < 1 or not any(freq.get(w, 99) <= 3 for w in doel):      # minstens 1 onderscheidend woord, anders raden we maar
            continue
        beste = []
        for h in hoofd:
            if h is p:
                continue
            hw = _linkwoorden(h.get("titel"))
            if not hw:
                continue
            gemeen = doel & hw
            cd = {x for x in re.findall(r"(?<![\d.,])\b\d\b(?![\d.,])", m.group(1))}
            if cd and not (cd & set(re.findall(r"(?<![\d.,])\b\d\b(?![\d.,])", h.get("titel") or ""))):
                continue
            score = len(gemeen) / len(doel)
            if score >= 0.99 and (len(gemeen) >= 2 or (len(doel) == 1 and len(next(iter(doel))) >= 5)):
                beste.append((len(hw), h))
        if not beste:
            continue
        beste.sort(key=lambda x: x[0])
        gekozen = [h for _, h in beste[:3]]
        p["past_op"] = [{"titel": h["titel"], "url": h["url"]} for h in gekozen]
        for h in gekozen:
            h.setdefault("onderdelen", [])
            if len(h["onderdelen"]) < 12 and all(o["url"] != p["url"] for o in h["onderdelen"]):
                h["onderdelen"].append({"titel": p["titel"], "url": p["url"]})
        n += 1
    print(f"Onderdelen gekoppeld aan hun artikel: {n}")
    return lijst


STOK_RE = re.compile(r"^(slalom|markeer|gleuf)?\s*(stok|stokken|stang|staaf|slalompaal|slalomstok|slalomstokken|baton|jalon|piket)\b|\b(slalompaal|slalomstok|slalomstokken|jalons?)\b", re.I)
GATKEGEL_RE = re.compile(r"\b(kegel|cone|kegels|cones)\b.*\b(gat|gaten|trous|inkeping)\b|\b(gat|gaten)\b.*\b(kegel|cone)\b", re.I)


def koppel_stokken(lijst):
    """Stokken/slalompalen worden in de gaten van kegels met gaten gestoken: koppel ze in beide richtingen."""
    stokken = [p for p in lijst if p.get("categorie") in ("Trainersmateriaal", "Terreinmateriaal") and STOK_RE.search(p.get("titel") or "")
               and not re.search(r"kegel|cone|hoepel|ladder|touw", p.get("titel") or "", re.I)]
    kegels = [p for p in lijst if GATKEGEL_RE.search(p.get("titel") or "") and p.get("categorie") in ("Trainersmateriaal", "Terreinmateriaal")]
    n = 0
    if not stokken or not kegels:
        return lijst
    for st in stokken:
        st["past_op"] = [{"titel": k["titel"], "url": k["url"]} for k in kegels[:3]]
        for k in kegels:
            k.setdefault("onderdelen", [])
            if len(k["onderdelen"]) < 12 and all(o["url"] != st["url"] for o in k["onderdelen"]):
                k["onderdelen"].append({"titel": st["titel"], "url": st["url"]})
        n += 1
    print(f"Stokken gekoppeld aan kegels met gaten: {n}")
    return lijst


def _cb_modellen(tekst):
    """CB-modellen uit een tekst: 'Cb14Pro - Cb10' -> {'cb14pro', 'cb10'}."""
    return {m.group(1) + ("pro" if m.group(2) else "") for m in re.finditer(r"(?<![a-z])cb[\s-]?(\d{1,2})(?:[\s-]?(pro))?(?![a-z0-9])", (tekst or "").lower())}


def koppel_bespanmachine_onderdelen(lijst):
    """Onderdelen van CB-bespanmachines (trommel, voet, voeding, klem) koppelen aan de machines waarvoor ze dienen, in beide richtingen."""
    machines = [p for p in lijst if p.get("categorie") == "Bespanmachines" and p.get("sub") != "Accessoires & onderdelen" and _cb_modellen(p.get("titel"))]
    onderdelen = [p for p in lijst if p.get("categorie") == "Bespanmachines" and p.get("sub") == "Accessoires & onderdelen"]
    n = 0
    for o in onderdelen:
        mod = _cb_modellen(o.get("titel")) or _cb_modellen(" ".join([o.get("beschrijving") or "", " ".join(o.get("punten") or [])])[:400])
        if not mod:
            continue
        gek = [m for m in machines if _cb_modellen(m.get("titel")) & mod]
        gek.sort(key=lambda m: bool(re.search(r"tweedehands|gereviseerd|refurbished", m.get("titel") or "", re.I)))
        if not gek:
            continue
        o["past_op"] = [{"titel": m["titel"], "url": m["url"]} for m in gek[:4]]
        for m in gek:
            m.setdefault("onderdelen", [])
            if len(m["onderdelen"]) < 14 and all(x["url"] != o["url"] for x in m["onderdelen"]):
                m["onderdelen"].append({"titel": o["titel"], "url": o["url"]})
        n += 1
    print(f"Bespanmachine-onderdelen gekoppeld aan hun machine: {n}")
    return lijst


def koppel_sjablonen(lijst):
    """Een sjabloon (logo op de snaren) gebruik je met een markeerstift: koppel ze in beide richtingen."""
    sjablonen = [p for p in lijst if p.get("categorie") == "Accessoires" and (p.get("sub") == "Sjablonen" or re.match(r"\s*sjabloon", p.get("titel") or "", re.I))]
    stiften = [p for p in lijst if p.get("categorie") == "Accessoires" and re.search(r"markeerstift|stift", p.get("titel") or "", re.I)]
    if not sjablonen or not stiften:
        return lijst
    stiften.sort(key=lambda x: (not x.get("op_voorraad"), x.get("titel") or ""))
    uniek, gezien = [], set()
    for k in stiften:
        if k["url"] not in gezien and (k.get("titel") or "").lower() not in gezien:
            gezien.add(k["url"]); gezien.add((k.get("titel") or "").lower()); uniek.append(k)
    for sj in sjablonen:
        sj["onderdelen"] = [{"titel": k["titel"], "url": k["url"]} for k in uniek[:6]]
    for k in uniek:
        k["past_op"] = [{"titel": sj["titel"], "url": sj["url"]} for sj in sjablonen[:6]]
    print(f"Sjablonen gekoppeld aan markeerstiften: {len(sjablonen)} sjablonen, {len(uniek)} markeerstiften")
    return lijst


def koppel_ballentassen(lijst):
    """Een losse ballentas/-mand (zonder frame) en de volledige trolley van hetzelfde merk en dezelfde capaciteit horen bij elkaar."""
    sub = [p for p in lijst if p.get("sub") == "Ballenmanden & trolleys"]
    trol_re = re.compile(r"wieltjes|trolley|karretje|\bcart\b|onderstel|opvouw|frame", re.I)
    def cap(p):
        m = re.search(r"\b(\d{2,3})\s*(?:ballen|balls|balles)\b|capaciteit\s*(\d{2,3})", p.get("titel") or "", re.I)
        return int(m.group(1) or m.group(2)) if m else 0
    n = 0
    tas_re = re.compile(r"\btas\b|ballentas|tennistas|\bbag\b|vervanging", re.I)
    for tr in [p for p in sub if trol_re.search(p.get("titel") or "") and cap(p)]:
        for tas in sub:
            if tas is tr or trol_re.search(tas.get("titel") or "") or tas.get("merk") != tr.get("merk"):
                continue
            pt, ptr = (tas.get("prijs") or 0), (tr.get("prijs") or 0)
            if cap(tas):
                if cap(tas) != cap(tr) or not (pt and ptr and pt < ptr * 0.6):
                    continue
            else:      # tas zonder aantal in de titel (bv. "Tennistas Ballen Head - Vervanging Ballenmand"): enkel bij duidelijk duurdere trolleys
                if not (tas_re.search(tas.get("titel") or "") and pt and ptr and ptr > pt * 2.5 and cap(tr) >= 100):
                    continue
            tas.setdefault("past_op", [])
            tr.setdefault("onderdelen", [])
            if all(o["url"] != tr["url"] for o in tas["past_op"]):
                tas["past_op"].append({"titel": tr["titel"], "url": tr["url"]})
            if all(o["url"] != tas["url"] for o in tr["onderdelen"]):
                tr["onderdelen"].append({"titel": tas["titel"], "url": tas["url"]})
            n += 1
    if n:
        print(f"Ballentassen gekoppeld aan hun trolley: {n}")
    return lijst


def hernoem_ballenrapers(lijst):
    """Geeft de artikelen onder 'Ballenrappers & ballenvangers' hun gangbare naam: tennistube, ballenmand pick-up of ballenkar."""
    n = 0
    for p in lijst:
        if p.get("sub") != "Ballenrappers & ballenvangers":
            continue
        t = p.get("titel") or ""
        tl = t.lower()
        if KLEDING_RE.search(tl):
            continue
        prijs = p.get("prijs") or 0
        if re.search(r"\bkar\b|\bcart\b|trolley|wiel", tl):
            soort = "Ballenkar"
        elif re.search(r"\btube\b|tennistube|ballenbuis|\bbuis\b", tl):
            soort = "Tennistube"
        elif re.search(r"\bmand\b|panier|opvang|hi-?rise|whopper|pick-?\s?up|\bkorf\b", tl):
            soort = "Ballenmand pick-up"
        elif prijs >= 100:
            soort = "Ballenkar"
        else:
            soort = "Tennistube"
        rest = re.sub(r"(?<![a-zà-ÿ])(ballenvangers?|ballenrapers?|ballenopraper|ballenopvangmand|ballenopvanger|tubes?|tennistubes?|mand|panier|pick-?\s?up|korf|kar)(?![a-zà-ÿ])", " ", t, flags=re.I)
        rest = re.sub(r"\s+", " ", rest).strip(" -")
        nieuw = f"{soort} {rest}".strip()
        if nieuw != t:
            p["titel"] = nieuw
            n += 1
    if n:
        print(f"Ballenrapers hernoemd: {n}")
    return lijst


KLEUR_TITEL = [("Roze", r"pink|roze|rose|rosa|fuchsia|fushia|magenta"), ("Paars", r"paars|purple|violet|lila|lavend"), ("Rood", r"(?<![a-z])(red|rood|rouge)(?![a-z])"),
               ("Blauw", r"(?<![a-z])(blue|blauw|bleu|navy|marine)(?![a-z])"), ("Groen", r"(?<![a-z])(green|groen|vert|lime)(?![a-z])"),
               ("Geel", r"(?<![a-z])(yellow|geel|jaune|fluo)(?![a-z])"), ("Oranje", r"(?<![a-z])(orange|oranje)(?![a-z])"), ("Zwart", r"(?<![a-z])(black|zwart|noir)(?![a-z])")]


def kleur_uit_foto(url):
    """Hoofdkleur van het frame op de productfoto. Werkt enkel als Pillow beschikbaar is (anders geen kleur, geen fout)."""
    try:
        from PIL import Image
        import io, colorsys
        r = requests.get(url + ("&" if "?" in url else "?") + "width=120", timeout=15)
        r.raise_for_status()
        im = Image.open(io.BytesIO(r.content)).convert("RGB").resize((60, 60))
        tel, donker, tot = {}, 0, 0
        for (rr, gg, bb) in im.getdata():
            h, sat, v = colorsys.rgb_to_hsv(rr / 255, gg / 255, bb / 255)
            if v > 0.92 and sat < 0.12:
                continue          # witte achtergrond
            tot += 1
            if v < 0.22:
                donker += 1
                continue
            if sat < 0.22 or v < 0.3:
                continue
            d = h * 360
            k = "Rood" if (d < 12 or d >= 345) else "Oranje" if d < 40 else "Geel" if d < 72 else "Groen" if d < 170 else "Blauw" if d < 262 else "Paars" if d < 300 else "Roze"
            if k == "Rood" and sat < 0.55 and v > 0.8:
                k = "Roze"        # lichtrood is roze
            tel[k] = tel.get(k, 0) + 1
        if not tot:
            return ""
        if tel:
            top, n = max(tel.items(), key=lambda x: x[1])
            if n >= 0.04 * tot and n >= donker * 0.5:
                return top
        return "Zwart" if donker >= 0.12 * tot else ""
    except Exception:
        return ""


def verrijk_juniorrackets(lijst):
    """Kleur (uit titel of foto) en kwaliteitsniveau van juniorrackets, voor de racketmaat-tool."""
    n = k = 0
    for p in lijst:
        if p.get("sub") != "Juniorrackets" or not p.get("racket"):
            continue
        r = p["racket"]
        kl = ""
        t = (p.get("titel") or "").lower()
        for naam, pat in KLEUR_TITEL:
            if re.search(pat, t):
                kl = naam; break
        if not kl and p.get("foto") and k < 120:
            kl = kleur_uit_foto(p["foto"]); k += 1
        if kl:
            r["kleur"] = kl; n += 1
        prijs = (p.get("prijs_incl") or p.get("prijs") or 0)
        r["niveau_prijs"] = "Instap" if prijs < 45 else ("Gemiddeld" if prijs < 90 else "Performance")
    print(f"Juniorrackets met kleur: {n}")
    return lijst


_TUB_STOP = set("tubings tubing vervangende vervangend set voor van met en de het doos zwarte kleur rood zwart blue blast brown beige sand espresso midnight navy dark red atp".split())
_RK_RUIS = set("racket rackets test van gr gram gesnaard gesnared tennisracket tennissracket set occasionele occasion".split())


def _woorden(t, merk=""):
    t = re.sub(r"\(.*?\)", " ", t.lower())
    return [w for w in re.findall(r"[a-z]+\d*|\d+[a-z]?", t) if w != merk and w not in _TUB_STOP and w not in _RK_RUIS]


def koppel_tubings(lijst):
    """Koppelt een tubingset aan de rackets waarop hij past: zelfde merk, alle modelwoorden en versie komen overeen. In beide richtingen."""
    tub = [p for p in lijst if p.get("categorie") == "Accessoires" and p.get("sub") == "Tubings, joncs & bruggen"
           and re.search(r"tubings?", p.get("titel") or "", re.I) and not re.search(r"universele|doos van", p.get("titel") or "", re.I)]
    rk = [p for p in lijst if p.get("categorie") == "Rackets" and p.get("racket") and p.get("sub") != "Juniorrackets" or (p.get("categorie") == "Rackets" and p.get("racket"))]
    rk = [r for r in rk if not re.search(r"\btest\b|set van|occasion|tweedehands|gesnaard|gesnared|\bsigned\b|gesigneerd", (r.get("titel") or "").lower())]
    if not tub or not rk:
        return lijst
    n = 0
    for tb in tub:
        merk = (tb.get("merk") or "").lower()
        tw = _woorden(tb["titel"], merk)
        tjaren = {w for w in tw if re.fullmatch(r"20\d\d", w)}
        tkern = {w for w in tw if w not in tjaren}
        tgen = {w for w in tkern if re.fullmatch(r"(gen\d+|v\d+)", w)}
        # delen van de titel ("A / B / C"): latere delen erven het begin (de familie) van het eerste deel
        ruw = re.sub(r"\(.*?\)", " ", tb["titel"].lower())
        delen = [_woorden(x, merk) for x in re.split(r"\s*(?:/|&|:|,|\ben\b)\s*", ruw)]
        delen = [[w for w in d if not re.fullmatch(r"20\d\d", w)] for d in delen if d]
        delen = [d for d in delen if d]
        VAR = {"team", "lite", "mp", "pro", "tour", "s", "ul", "super", "junior", "jr", "l", "t", "si"}
        fam = list(delen[0]) if delen else []
        while fam and (fam[-1] in VAR or fam[-1].isdigit()) and len(fam) > 1:
            fam.pop()
        volledig = []
        for i, d in enumerate(delen):
            volledig.append(set(d if (i == 0 or (fam and d[0] == fam[0])) else fam + d))
        gekozen, gezien = [], set()
        for r in rk:
            if (r.get("merk") or "").lower() != merk:
                continue
            rw = _woorden(r["titel"], merk)
            rjaren = {w for w in rw if re.fullmatch(r"20\d\d", w)}
            rkern = {w for w in rw if w not in rjaren and not re.fullmatch(r"gen\d+", w)}
            rgen = {w for w in rw if re.fullmatch(r"(gen\d+|v\d+)", w)}
            if len(rkern) < 2 or not rkern <= tkern:
                continue
            if not any(len(w) >= 4 or w.isdigit() for w in rkern):
                continue
            if not any(dl <= (rkern | rgen) for dl in volledig):
                continue
            KL = {"blue", "blast", "brown", "espresso", "beige", "sand", "midnight", "navy", "dark", "red"}
            tc = set(re.findall(r"[a-z]+", tb["titel"].lower())) & KL; rc = set(re.findall(r"[a-z]+", r["titel"].lower())) & KL
            if tc and rc and not (tc & rc):
                continue
            if tgen and not (tgen <= rgen | set()):
                if any(g for g in tgen if g.startswith("v")) or not rgen:
                    continue
            if tjaren and rjaren and not (tjaren & rjaren):
                continue
            sl = " ".join(sorted(rkern | rjaren))
            if sl in gezien:
                continue
            gezien.add(sl); gekozen.append(r)
        if not gekozen:
            continue
        tb["past_op"] = [{"titel": r["titel"], "url": r["url"]} for r in gekozen[:3]]
        for r in gekozen:
            r.setdefault("onderdelen", [])
            if len(r["onderdelen"]) < 8 and all(o["url"] != tb["url"] for o in r["onderdelen"]):
                r["onderdelen"].append({"titel": tb["titel"], "url": tb["url"]})
        n += 1
    print(f"Tubingsets gekoppeld aan rackets: {n}")
    return lijst


# ---------- controle tegen tennispro.fr ----------
# Enkel een verslag (onderaan niet-ingedeeld.txt): niets wordt toegevoegd. Boeken en specifiek Franse artikelen worden niet meegeteld.
FR_SPECIFIEK_RE = re.compile(r"(?<![a-zà-ÿ])(?:fft|ligue|comité|comite|équipe de france|equipe de france|fran[cç]ais|fran[cç]aise|en france|livre|livres|cahier|manuel|guide|dvd|formation|stage de|abonnement|carte cadeau)(?![a-zà-ÿ])", re.I)


def _fr_producten():
    resultaat, pagina = [], 1
    while pagina <= 40:
        r = None
        for poging in range(6):
            time.sleep(PAUZE_API)
            r = requests.get("https://www.tennispro.fr/products.json", params={"limit": 250, "page": pagina}, headers=HEADERS, timeout=30)
            if r.status_code in (429, 503):
                time.sleep(wacht_tijd(r, poging))
                continue
            break
        r.raise_for_status()
        lijst = r.json().get("products", [])
        if not lijst:
            break
        resultaat.extend(lijst)
        if len(lijst) < 250:
            break
        pagina += 1
    return resultaat


def fr_controle(lijst):
    """Vergelijkt onze artikelen met tennispro.fr (op artikelnummer) en schrijft het verslag onderaan niet-ingedeeld.txt. Geen enkele wijziging aan products.json."""
    regels = []
    try:
        fr = _fr_producten()
    except Exception as e:
        regels.append(f"tennispro.fr ophalen mislukt: {e}")
        fr = []
    onze_sku = set()
    for it in lijst:
        for v in it.get("varianten") or []:
            if v.get("sku"):
                onze_sku.add(str(v["sku"]).strip().lower())
    totaal = overgeslagen_fr = gekoppeld = 0
    ontbreekt, boeken_frans, ongekoppeld_nl = [], [], []
    for p in fr:
        skus = {str(v.get("sku") or "").strip().lower() for v in p.get("variants") or []} - {""}
        titel = p.get("title") or ""
        zt = " ".join([titel, p.get("product_type") or "", p.get("handle") or "", " ".join(p.get("tags") or [])])
        if BOEK_RE.search(zt.lower()) or FR_SPECIFIEK_RE.search(titel):
            boeken_frans.append(f"{titel} | {p.get('handle')}")
            continue
        if uitgesloten(p) or geen_assortiment(p):
            overgeslagen_fr += 1
            continue
        totaal += 1
        if not skus:
            continue
        if skus & onze_sku:
            gekoppeld += 1
        else:
            prijs_fr = (p.get("variants") or [{}])[0].get("price")
            ontbreekt.append(f"{titel} | {p.get('vendor') or '-'} | {p.get('product_type') or '-'} | {prijs_fr} EUR | {', '.join(sorted(skus)[:3])} | https://www.tennispro.fr/products/{p.get('handle')}")
    fr_sku = {str(v.get("sku") or "").strip().lower() for p in fr for v in p.get("variants") or []}
    for it in lijst:
        sk = {str(v.get("sku") or "").strip().lower() for v in it.get("varianten") or []} - {""}
        if fr and sk and not (sk & fr_sku):
            ongekoppeld_nl.append(f"{it.get('titel')} | {it.get('categorie')} / {it.get('sub')} | {', '.join(sorted(sk)[:3])}")
    regels += [f"Controle tegen tennispro.fr ({time.strftime('%Y-%m-%d %H:%M')})",
               f"Artikelen op .fr (zonder boeken, Franse specials en uitgesloten sporten): {totaal}",
               f"Daarvan ook bij ons (zelfde artikelnummer): {gekoppeld}",
               f"Op .fr maar NIET bij ons: {len(ontbreekt)}",
               f"Bij ons maar niet op .fr gevonden (artikelnummer): {len(ongekoppeld_nl)}",
               f"Niet meegeteld: {len(boeken_frans)} boeken of Franse specials, {overgeslagen_fr} uitgesloten (padel, kleding, rackets, ...)",
               "", "=== OP .FR, NIET BIJ ONS (titel | merk | type | prijs fr | artikelnummer | link) ==="] + sorted(ontbreekt) + \
              ["", "=== BIJ ONS, NIET OP .FR (titel | indeling | artikelnummer) ==="] + sorted(ongekoppeld_nl) + \
              ["", "=== OVERGESLAGEN: BOEKEN EN FRANSE SPECIALS ==="] + sorted(boeken_frans)
    with open("niet-ingedeeld.txt", "a", encoding="utf-8") as f:
        f.write("\n\n=== CONTROLE TEGEN TENNISPRO.FR ===\n" + "\n".join(regels))
    print(f"FR-controle: {len(ontbreekt)} artikelen enkel op .fr, {len(ongekoppeld_nl)} enkel bij ons", flush=True)


def main():
    if "--licht" in sys.argv:
        return licht_update()
    if "--lijst" in sys.argv:
        types = {}
        for p in alle_producten():
            k = p.get("product_type") or "(leeg)"
            types[k] = types.get(k, 0) + 1
        for k, n in sorted(types.items(), key=lambda x: -x[1]):
            print(f"{n:6}  {k}")
        return 0

    try:
        alle = alle_producten()
    except requests.RequestException as e:
        print(f"Productlijst ophalen mislukt: {e}. products.json blijft ongewijzigd.")
        return 1
    print(f"{len(alle)} producten in de winkel")
    RAW_P.update({p["handle"]: p for p in alle})

    items, teller, niet_herkend, regels_nh = {}, {}, {}, []
    for p in alle:
        if not p.get("variants"):
            continue
        plek = deel_in(p)
        if not plek:
            k = p.get("product_type") or "(leeg)"
            niet_herkend[k] = niet_herkend.get(k, 0) + 1
            tt = zoektekst(p) + " "
            if not uitgesloten(p) and not any(x in tt for x in NEGEREN_WOORDEN) and (p.get("product_type") or "").lower() not in NEGEREN_TYPES:
                regels_nh.append(f"{p.get('vendor') or '-'} | {p.get('title')} | type={k} | {', '.join((p.get('tags') or [])[:6])}")
            continue
        tak, sub = plek
        if p["id"] in items:
            continue
        items[p["id"]] = bouw(p, tak, sub)
        teller[(tak, sub)] = teller.get((tak, sub), 0) + 1

    extra = []
    try:
        sm, n_sm = sitemap_handles()
        eigen = {p["handle"] for p in alle}
        ontbreekt = sorted(h for h in sm - eigen
                           if not any(x in h for x in UITSLUITEN + NEGEREN_WOORDEN))
        print(f"Sitemap: {len(sm)} producten in {n_sm} bestanden; in products.json-lijst: {len(eigen)}; "
              f"alleen in sitemap: {len(sm - eigen)} (zonder kleding/padel: {len(ontbreekt)})")
        extra = ["", "=== ALLEEN IN SITEMAP (niet in de publieke productlijst) ==="] + ontbreekt
        kandidaten = sorted((h for h in ontbreekt if any(w in h for w in EXTRA_WOORDEN) and not extra_negeren(h)),
                            key=lambda h: (extra_prioriteit(h), h))[:MAX_EXTRA]
        print(f"Extra artikelen uit de sitemap om op te halen: {len(kandidaten)}", flush=True)
        extra_prod, fout = haal_extra(kandidaten, BUDGET_EXTRA)
        print(f"  opgehaald: {len(extra_prod)}, mislukt: {fout}", flush=True)
        for p in extra_prod:
            if not p.get("variants"):
                continue
            plek = deel_in(p)
            if plek and p["id"] not in items:
                items[p["id"]] = bouw(p, *plek)
                teller[plek] = teller.get(plek, 0) + 1
            elif not plek:
                regels_nh.append(f"(sitemap) {p.get('vendor') or '-'} | {p.get('title')} | {', '.join((p.get('tags') or [])[:6])}")
    except Exception as e:
        print(f"Sitemap-controle mislukt: {e}")
    col_verslag = []
    try:
        collectie_stap(alle, items, teller, col_verslag)
    except Exception as e:
        col_verslag.append(f"Collecties verwerken mislukt: {e}")
        print(f"Collecties verwerken mislukt: {e}")
    try:
        corrigeer_op_titel(items, teller, col_verslag)
    except Exception as e:
        col_verslag.append(f"Controle op titel mislukt: {e}")
    for r in col_verslag:
        print(r)
    extra = extra + ["", "=== COLLECTIES ==="] + col_verslag
    for (tak, sub), n in sorted(teller.items(), key=lambda x: (x[0][0], x[0][1] or "")):
        print(f"{tak} / {sub or '-'}: {n} producten")
    top = sorted(niet_herkend.items(), key=lambda x: -x[1])[:25]
    print("Niet ingedeeld (type: aantal): " + ", ".join(f"{k}: {n}" for k, n in top))

    acc = [f"{(it.get('sub') or '-')} | {it['titel']} | {', '.join((it.get('tags') or [])[:3])}" for it in items.values() if it["categorie"] == "Accessoires"]
    with open("niet-ingedeeld.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(sorted(regels_nh) + extra + ["", "=== INDELING ACCESSOIRES (subcategorie | titel | labels) ==="] + sorted(acc)))
    for tak in dict.fromkeys(t for t, _, _ in REGELS):
        if not any(k[0] == tak and v for k, v in teller.items()):
            print(f"! Geen producten gevonden voor {tak}: controleer de zoekwoorden in REGELS.")
    if not items:
        print("Geen producten ingedeeld: products.json blijft ongewijzigd.")
        return 1

    # Aantal in voorraad lezen (enkel voor artikelen die op voorraad zijn)
    if "--zonder-aantallen" not in sys.argv:
        for it in items.values():
            for rec in it["varianten"]:
                rec["voorraad"] = haal_aantal(it["url"], rec["id"]) if rec["op_voorraad"] else 0
    for it in items.values():
        it.pop("_handle", None)

    lijst = sorted(items.values(), key=lambda x: (x["categorie"], x["sub"] or "", x["titel"]))
    lijst = merk_omzetten(lijst)
    lijst = normaliseer_kleuren(lijst)
    lijst = pas_vertalingen_toe(lijst)
    lijst = hernoem_ballenrapers(lijst)
    lijst, aangepast_n = pas_aanpassingen_toe(lijst)
    lijst = pas_snarenprofielen_toe(lijst)
    lijst = pas_rackets_toe(lijst)
    lijst = pas_ballen_toe(lijst)
    lijst = verrijk_ballen(lijst)
    lijst = pas_grips_toe(lijst)
    lijst = pas_eigen_teksten_toe(lijst)
    lijst = sleepnet_specs(lijst)
    lijst = ballenmand_specs(lijst)
    lijst = herschrijf_omschrijvingen(lijst, set())
    lijst = bundel_kleuren(lijst)
    lijst = koppel_onderdelen(lijst)
    lijst = koppel_stokken(lijst)
    lijst = koppel_sjablonen(lijst)
    lijst = koppel_bespanmachine_onderdelen(lijst)
    lijst = koppel_ballentassen(lijst)
    lijst = koppel_ballenmanden(lijst)
    lijst = koppel_tubings(lijst)
    lijst = verrijk_juniorrackets(lijst)
    if os.environ.get("TORI_FR_CONTROLE", "1") == "1" and SHOP.endswith(".nl"):
        try:
            fr_controle(lijst)
        except Exception as e:
            print(f"FR-controle mislukt: {e}", flush=True)
    try:
        with open("niet-ingedeeld.txt", "a", encoding="utf-8") as f:
            f.write("\n\n=== RACKETS ===\n" + "\n".join(RACKET_VERSLAG))
    except OSError:
        pass
    lijst.sort(key=lambda x: (x["categorie"], x["sub"] or "", x["titel"]))
    schrijf_overzicht(lijst, {p["titel"] for p in lijst if any(str(v.get("sku") or "").lower() in {r.get("ref", "").lower() for r in _lees_csv("aanpassingen.csv")} for v in p["varianten"])})
    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(lijst, f, ensure_ascii=False, indent=1)
    print(f"{len(lijst)} producten opgeslagen")
    return 0


if __name__ == "__main__":
    sys.exit(main())
