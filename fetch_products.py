"""Haalt het assortiment op uit de Shopify-winkel van het hoofdkantoor en schrijft products.json.

Gebruik:
    python fetch_products.py            # producten ophalen
    python fetch_products.py --lijst    # alle collecties van de winkel tonen (om handles te vinden)
"""
import json
import re
import sys
import time
import requests

SHOP = "https://www.tennispro.nl"        # of https://www.tennispro.fr (menu en collectienamen zijn per taal verschillend)
MARGE = 1.0                              # B2B-opslag: 1.10 = 10% bovenop de prijs van het hoofdkantoor
HEADERS = {"User-Agent": "Mozilla/5.0 (franchise-sync)"}

# (tak, subcategorie, zoekwoorden in de collectienaam). Volgorde = voorrang: een artikel dat in meerdere
# collecties zit, krijgt de eerste tak/subcategorie die past. De namen volgen het menu van het hoofdkantoor.
REGELS = [
    ("Bespanmachines", None, ["bespanmachine", "machine à corder", "machines à corder", "stringing machine"]),
    ("Ballenmachines", None, ["ballenmachine", "lance-balles", "lance balles", "lanceur", "ball machine"]),
    ("Terreinmateriaal", "Borstels & borstelnetten", ["borstel", "brosse"]),
    ("Terreinmateriaal", "Netten & palen", ["netten", "palen", "poteaux", "filets", "sleepnet"]),
    ("Terreinmateriaal", "Lijnen", ["lijnen", "lignes"]),
    ("Terreinmateriaal", "Scoreborden", ["scorebord", "tableau"]),
    ("Terreinmateriaal", "Stoelen & banken", ["stoelen", "banken", "chaises", "bancs"]),
    ("Trainersmateriaal", "Ballenmanden", ["ballenmand", "panier"]),
    ("Trainersmateriaal", "Radars", ["radar"]),
    ("Trainersmateriaal", "Opwarming & pedagogisch", ["opwarming", "pedagogisch", "échauffement", "pédagogique"]),
    ("Ballen", "Gravelballen", ["gravel", "terre battue"]),
    ("Ballen", "Drukloos", ["drukloos", "sans pression"]),
    ("Ballen", "Stage 1, 2 en 3", ["stage", "foam", "mousse", "jumbo"]),
    ("Ballen", "Overig", ["tennisballen", "balles de tennis", "tennisballs"]),
    ("Terreinmateriaal", "Overig", ["kort materiaal", "matériel de court", "terreinmateriaal"]),
    ("Trainersmateriaal", "Overig", ["trainingsmateriaal", "matériel d'entraînement"]),
]
UITSLUITEN = ["padel", "pickleball", "badminton", "squash"]   # collecties met deze woorden worden overgeslagen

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


def alle_collecties():
    resultaat, pagina = [], 1
    while True:
        cols = vraag("/collections.json", limit=250, page=pagina).get("collections", [])
        if not cols:
            break
        resultaat.extend(cols)
        if len(cols) < 250:
            break
        pagina += 1
    return resultaat


def haal_collectie(handle):
    resultaat, pagina = [], 1
    while True:
        producten = vraag(f"/collections/{handle}/products.json", limit=250, page=pagina).get("products", [])
        if not producten:
            break
        resultaat.extend(producten)
        if len(producten) < 250:
            break
        pagina += 1
    return resultaat


def kies_collecties():
    """Geeft een lijst (tak, subcategorie, handle) in volgorde van voorrang."""
    gevonden, gebruikt = [], set()
    for (tak, sub), handles in EXTRA_HANDLES.items():
        for h in handles:
            gevonden.append((tak, sub, h))
            gebruikt.add(h)
    cols = alle_collecties()
    for tak, sub, woorden in REGELS:
        for c in cols:
            if c["handle"] in gebruikt or c.get("products_count", 1) == 0:
                continue
            naam = f"{c.get('title', '')} {c['handle']}".lower()
            if any(x in naam for x in UITSLUITEN):
                continue
            if any(w in naam for w in woorden):
                gevonden.append((tak, sub, c["handle"]))
                gebruikt.add(c["handle"])
    return gevonden


def main():
    if "--lijst" in sys.argv:
        for c in sorted(alle_collecties(), key=lambda c: c["handle"]):
            print(f"{c['handle']:60} | {c.get('title', '')} ({c.get('products_count', '?')})")
        return 0

    items, teller, mislukt = {}, {}, 0
    gekozen = kies_collecties()
    for tak, sub, handle in gekozen:
        try:
            producten = haal_collectie(handle)
        except requests.RequestException as e:
            print(f"  ! {handle} overgeslagen: {e}")
            mislukt += 1
            continue
        nieuw = 0
        for p in producten:
            if p["id"] in items or not p.get("variants"):
                continue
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
            if "--zonder-aantallen" not in sys.argv:
                for v, rec in zip(p["variants"], varianten):
                    rec["voorraad"] = haal_aantal(f"{SHOP}/products/{p['handle']}", v["id"]) if rec["op_voorraad"] else 0
            items[p["id"]] = {
                "titel": p["title"],
                "merk": p.get("vendor"),
                "url": f"{SHOP}/products/{p['handle']}",
                "foto": p["images"][0]["src"] if p["images"] else None,
                "fotos": [i["src"] for i in p["images"]][:3],
                "categorie": tak,
                "sub": sub,
                "tags": p.get("tags", []),
                "type": p.get("product_type"),
                "beschrijving": tekst(p.get("body_html"))[:300],
                "prijs": min(v["prijs"] for v in varianten),
                "oude_prijs": max((v["oude_prijs"] or 0) for v in varianten) or None,
                "op_voorraad": any(v["op_voorraad"] for v in varianten),
                "varianten": varianten,
            }
            nieuw += 1
        teller[(tak, sub)] = teller.get((tak, sub), 0) + nieuw
        print(f"{tak} / {sub or '-'}: {handle} ({nieuw} nieuwe producten)")

    for tak in dict.fromkeys(t for t, _, _ in REGELS):
        if not any(k[0] == tak and v for k, v in teller.items()):
            print(f"! Geen producten gevonden voor {tak}: controleer de zoekwoorden in REGELS of vul EXTRA_HANDLES in.")

    if not items:
        print("Geen producten gevonden: products.json blijft ongewijzigd. Controleer SHOP en REGELS.")
        return 1

    if gekozen and mislukt / len(gekozen) > 0.15:
        print(f"{mislukt} van {len(gekozen)} collecties mislukt: products.json blijft ongewijzigd (volgende run opnieuw).")
        return 1

    lijst = sorted(items.values(), key=lambda x: (x["categorie"], x["sub"] or "", x["titel"]))
    with open("products.json", "w", encoding="utf-8") as f:
        json.dump(lijst, f, ensure_ascii=False, indent=1)
    print(f"{len(lijst)} producten opgeslagen")
    return 0


if __name__ == "__main__":
    sys.exit(main())
