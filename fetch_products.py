"""Haalt het assortiment op uit de Shopify-winkel van het hoofdkantoor en schrijft products.json.

Gebruik:
    python fetch_products.py            # producten ophalen
    python fetch_products.py --lijst    # alle collecties van de winkel tonen (om handles te vinden)
"""
import html
import json
import re
import sys
import time
import requests

SHOP = "https://www.tennispro.nl"        # of https://www.tennispro.fr (menu en collectienamen zijn per taal verschillend)
MARGE = 1.0                              # B2B-opslag: 1.10 = 10% bovenop de prijs van het hoofdkantoor
HEADERS = {"User-Agent": "Mozilla/5.0 (franchise-sync)"}

# (tak, subcategorie, zoekwoorden). De zoekwoorden worden gezocht in naam + type + labels + adres van elk artikel.
# Volgorde = voorrang: een artikel krijgt de eerste tak/subcategorie die past. Ballen krijgen apart hun tak
# (zie BAL_WOORDEN), de subcategorieën van Ballen staan in REGELS.
REGELS = [
    ("Bespanmachines", None, ["bespanmachine", "snaarbespan", "machine à corder", "machines à corder", "stringing machine"]),
    # Ballenmachines: eerst de onderdelen (enkel als er ook een machinenaam in staat), dan de machines zelf
    ("Ballenmachines", "Onderdelen & accessoires", ["batterij voor", "batterij-voor", "externe batterij", "externe-batterij", "klep", "uitwerpwiel", "beschermhoes", "afstandsbediening", "oplader",
                                                    "netadapter", "snellader", "korte tube", "korte-tube", "accu voor", "accu-voor",
                                                    "accu-ballenwerp", "reserve", "vervang", "wiel", "uitwerphamer", "veer voor", "veer-voor", "hamer"]),
    ("Ballenmachines", "Ballenmachines", ["ballenmachine", "ballenkanon", "balwerper", "ballenwerp", "lance-balles", "lance balles",
                                          "lanceur", "ball machine", "tutor", "ecannon", "balwerp"]),
    ("Terreinmateriaal", "Borstels & sleepnetten", ["borstel", "brosse", "sleepnet", "veegnet", "trekker", "egaliseerder"]),
    ("Terreinmateriaal", "Netten & palen", ["netten", "tennisnet", "palen", "poteaux", "filets", "netregelaar", "slalompaal"]),
    ("Terreinmateriaal", "Lijnen", ["lijnen", "lignes", "zijlijn", "netlijn", "markeringslijn", "vloermarkering", "lijnrechter"]),
    ("Terreinmateriaal", "Scoreborden", ["scorebord", "tableau"]),
    ("Terreinmateriaal", "Stoelen & banken", ["stoelen", "banken", "chaises", "bancs", "scheidsrecht", "zitting"]),
    ("Terreinmateriaal", "Medailles & prijzen", ["medaille", "trofee", "trophée"]),
    ("Trainersmateriaal", "Ballenopvang & ophalers", ["verzamelmand", "oppakken", "ophaalmand", "ballenverzamel"]),
    ("Trainersmateriaal", "Ballenmanden & trolleys", ["ballenmand", "panier", "mand", "verzamelmand", "trolley voor", "trolley-voor", "trolley met", "trolley-met",
                                                       "ballenkar", "ball cart", "ball-cart", "ballentrolley"]),
    ("Trainersmateriaal", "Ballenopvang & ophalers", ["ballenbuis", "ballenophaler", "ophaler", "ballenrapper", "verzamelen", "ramasse"]),
    ("Trainersmateriaal", "Kegels, pionnen & hoepels", ["kegel", "pion", "hoepel", "afzettingsset", "markeerschijf", "plot "]),
    ("Trainersmateriaal", "Ladders & coördinatie", ["ladder", "coördinatie", "coordinatie", "reflex", "springtouw"]),
    ("Trainersmateriaal", "Minitennis & jeugd", ["minitennis", "mini tennis", "mini-tennis"]),
    ("Trainersmateriaal", "Radars", ["radar"]),
    ("Trainersmateriaal", "Opwarming & pedagogisch", ["opwarming", "pedagogisch", "échauffement", "pédagogique", "trainingsset", "teaching", "coach"]),
    # Ballen: subcategorieën (enkel voor artikelen die als tennisbal herkend worden, zie BAL_WOORDEN)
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
    ("Snaren", "Snaren op spoel", ["spoel", "bobine", "bespanrol", "bespanningsrol", "100 meter", "200 meter"]),
    ("Snaren", "Snaren per set", ["snaar", "snaren", "cordages", "bespanning", "12 meter", "6 meter", "set"]),
    ("Accessoires", "Overgrips", ["overgrip"]),
    ("Accessoires", "Trillingsdempers", ["trillingsdemper", "demper", "vibra", "damp"]),
    ("Accessoires", "Tubings & uiteinden", ["tubing", "jonc", "uiteinden", "eindstuk"]),
    ("Accessoires", "Tape & loodband", ["tape", "loodband", "loodrol", "loodstrip", "balancer", "plomb", "bande", "beschermband", "beschermingsband"]),
    ("Accessoires", "Basisgrips", ["basisgrip", "basis grip", "replacement grip", "base grip", "syntec", "-grip", " grip"]),
    ("Accessoires", "Overig", ["sjabloon", "markeerstift", "kleefspray", "spray", "accessoires de tennis"]),
]
SNAREN_LABELS = ["cordages de tennis"]
ACCESSOIRE_LABELS = ["accessoires de tennis"]
ACCESSOIRE_WOORDEN = ["overgrip", "basisgrip", "trillingsdemper", "vibrastop", "antivibr"]   # ook zonder label herkend
# Ballenmachine-onderdelen worden enkel herkend als er ook een machinenaam in de tekst staat (anders zou 'zonneklep' erbij komen)
MACHINE_WOORDEN = ["tutor", "ballenkanon", "balwerp", "ballenwerp", "ecannon", "ballenmachine", "ball machine", "lance-balles"]
UITSLUITEN = ["padel", "pickleball", "badminton", "squash"]   # artikelen met deze woorden worden overgeslagen
# Kleding, schoenen en rackets zijn niet nodig: die komen ook niet in niet-ingedeeld.txt
NEGEREN_TYPES = ["heren", "dames", "unisex", "junior"]
NEGEREN_WOORDEN = ["schoen", "chaussure", "shirt", "polo", "short", "rok ", "jurk", "broek", "pantalon", "jas ", "trui",
                   "sweat", "hoodie", "legging", "sok", "chaussette", "pet ", "cap ", "visor", "polsband", "kleding",
                   "vêtement", "racket", "raquette", "tas ", "sac ", "rugzak", "sandaal", "slipper"]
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
PAUZE = 0.6              # seconden tussen twee pagina's, om de winkel niet te belasten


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


PAUZE_API = 1.2          # seconden tussen twee lijstverzoeken (tennispro geeft anders 429)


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
PRIORITEIT_0 = ["machine", "kanon", "balwerp", "tutor", "ecannon", "mand", "cart", "trolley-voor", "trolley-met", "scheidsrecht",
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
        "images": [{"src": ("https:" + u if str(u).startswith("//") else u)} for u in (j.get("images") or [])],
        "variants": [{"id": v["id"], "title": v.get("title") or v.get("public_title") or "Default Title",
                      "sku": v.get("sku"), "price": euro(v.get("price")) or "0",
                      "compare_at_price": euro(v.get("compare_at_price")), "available": bool(v.get("available")),
                      "grams": v.get("weight") or 0}
                     for v in j.get("variants", [])],
    }


def haal_extra(handles):
    """Haalt de artikelen op die niet in /products.json staan. Geeft (lijst, aantal_mislukt)."""
    uit, mislukt = [], 0
    for h in handles:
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


def deel_in(p):
    """Geeft (tak, subcategorie) of None als het artikel niet in onze assortiment past."""
    t = zoektekst(p)
    if any(x in t for x in UITSLUITEN):
        return None
    is_bal = any(w in t for w in BAL_WOORDEN)
    for tak, sub, woorden in REGELS:
        if tak == "Ballen":
            if not is_bal:
                continue
            if sub == "Overig" or any(w in t for w in woorden):
                return tak, sub
            continue
        if tak == "Snaren" and not any(m in t for m in SNAREN_LABELS):
            continue
        if tak == "Accessoires" and not (any(m in t for m in ACCESSOIRE_LABELS) or any(w in t for w in ACCESSOIRE_WOORDEN)):
            continue
        if tak == "Ballenmachines" and not any(m in t for m in MACHINE_WOORDEN):
            continue
        if tak == "Ballenmachines" and sub == "Onderdelen & accessoires" and not (" voor " in t or "-voor-" in t or " pour " in t):
            continue      # 'batterij voor Tutor' is een onderdeel; 'Tutor op batterij' is de machine zelf
        if any(w in t for w in woorden):
            return tak, sub
    return None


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
    uit = []
    for r in h.split("\n"):
        r = re.sub(r"\s+", " ", r).strip(" \t")
        if r and r != "•":
            uit.append(r)
    return uit


def _label(l):
    l = l.strip(" :•-\t")
    return (l[:1].upper() + l[1:]) if l else l


def _eenheid(v):
    return re.sub(r"\s+", " ", v).strip()[:120]


def kenmerken(p):
    """Geeft {'omschrijving', 'punten', 'specs'} uit de productbeschrijving, plus waarden uit titel en gewicht."""
    specs, punten, tekstregels, gezien = [], [], [], set()

    def voeg(l, v):
        l = _label(l); v = _eenheid(v)
        if l and v and l.lower() not in gezien and len(l) <= 40:
            gezien.add(l.lower()); specs.append([l, v])

    for r in _regels(p.get("body_html")):
        bullet = r.startswith("•")
        r2 = r.lstrip("• ").strip()
        # reclamezinnen weglaten (zin per zin), de rest blijft
        zinnen = re.split(r"(?<=[.!?])\s+", r2)
        zinnen = [z for z in zinnen if not any(w in z.lower() for w in PROMO_WOORDEN)]
        r2 = " ".join(zinnen).strip()
        if not r2:
            continue
        if not bullet and len(r2) <= 32 and not re.search(r"[.!?:|]", r2) and r2.lower().rstrip(" :") in KOPPEN:
            continue                                     # losse kopjes zoals 'Kenmerken'
        r = ("• " if bullet else "") + r2
        if " | " in r2:                                  # tabelrij: label | waarde
            cellen = [c.strip() for c in r2.split(" | ") if c.strip()]
            if len(cellen) >= 2:
                voeg(cellen[0], " ".join(cellen[1:])); continue
        m = re.match(r"^([^:]{2,40}):\s*(.{1,200})$", r2)
        if m and not re.search(r"[.!?]\s", m.group(1)):
            voeg(m.group(1), m.group(2)); continue
        if bullet:
            if len(r2) <= 160:
                punten.append(r2)
            continue
        tekstregels.append(r2)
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
    # gewicht uit de varianten (gram)
    gr = {round(v.get("grams") or 0) for v in p.get("variants", []) if (v.get("grams") or 0) > 0}
    if len(gr) == 1 and "gewicht" not in gezien:
        g = gr.pop()
        voeg("Gewicht (verzending)", f"{g / 1000:.2f} kg".replace(".", ",") if g >= 1000 else f"{g} g")
    omschr = " ".join(tekstregels)
    if len(omschr) > 600:
        omschr = omschr[:600].rsplit(". ", 1)[0] + "." if ". " in omschr[:600] else omschr[:600].rsplit(" ", 1)[0] + "…"
    return {"omschrijving": omschr, "punten": punten[:10], "specs": specs[:16]}



def bouw(p, tak, sub):
    kk = kenmerken(p)
    varianten = [
        {
            "id": v.get("id"),
            "naam": v["title"],
            "sku": v.get("sku"),
            "prijs": prijs(v["price"]),
            "oude_prijs": prijs(v.get("compare_at_price")),
            "op_voorraad": bool(v.get("available")),
        }
        for v in p["variants"]
    ]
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
        "prijs": min(v["prijs"] for v in varianten),
        "oude_prijs": max((v["oude_prijs"] or 0) for v in varianten) or None,
        "op_voorraad": any(v["op_voorraad"] for v in varianten),
        "varianten": varianten,
        "_handle": p["handle"],
    }


def main():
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

    items, teller, niet_herkend, regels_nh = {}, {}, {}, []
    for p in alle:
        if not p.get("variants"):
            continue
        plek = deel_in(p)
        if not plek:
            k = p.get("product_type") or "(leeg)"
            niet_herkend[k] = niet_herkend.get(k, 0) + 1
            tt = zoektekst(p) + " "
            if not any(x in tt for x in UITSLUITEN + NEGEREN_WOORDEN) and (p.get("product_type") or "").lower() not in NEGEREN_TYPES:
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
        extra_prod, fout = haal_extra(kandidaten)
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
    for (tak, sub), n in sorted(teller.items(), key=lambda x: (x[0][0], x[0][1] or "")):
        print(f"{tak} / {sub or '-'}: {n} producten")
    top = sorted(niet_herkend.items(), key=lambda x: -x[1])[:25]
    print("Niet ingedeeld (type: aantal): " + ", ".join(f"{k}: {n}" for k, n in top))

    with open("niet-ingedeeld.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(sorted(regels_nh) + extra))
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
    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(lijst, f, ensure_ascii=False, indent=1)
    print(f"{len(lijst)} producten opgeslagen")
    return 0


if __name__ == "__main__":
    sys.exit(main())
