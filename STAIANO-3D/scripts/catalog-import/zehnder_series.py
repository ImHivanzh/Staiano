"""Zehnder Easy/design radiators from the "Listino Tecnico 06/2026" datasheets.

Each fixed product is one row of a datasheet table: P H E L N, ΔT50, ΔT30, [Misto], V, M, Es, price.
A row is imported only when it passes every structural check, its price equals the Climanext
listino price of the same code, and (when the Climanext simulator publishes it) Q50/Q30 match.
Rows whose text layer is corrupted fail these checks and are skipped, never repaired by hand.
The only exceptions are the REPAIRED rows below: values read from the rendered page, pinned to
the document hash, so a revised listino stops the import instead of reusing the old reading.
"""
import csv
import hashlib
import re

# Highest whole-radiator weight published in the 06/2026 listino is 121,68 kg. A larger cell is a
# drawing label merged into the weight column (ORVD-180-014 prints "8217,9" = "82" + "17,9").
MAX_WEIGHT_KG = 250

# listino description label -> (datasheet names, visual shape)
SERIES = {
    "kleo": (["zehnder-kleo"], "panel"),
    "orbis": (["zehnder-orbis"], "panel"),
    "ax": (["zehnder-ax"], "panel"),
    "jet-x": (["zehnder-jetx"], "panel"),
    "arteplano": (["zehnder-arteplano"], "panel"),
    "metropolitan": (["zehnder-metropolitan"], "towel"),
    "toga": (["zehnder-toga"], "towel"),
    "excelsior": (["zehnder-excelsior"], "towel"),
    "zeno": (["zehnder-zeno"], "towel"),
    "aura": (["zehnder-aura"], "towel"),
    "subway": (["zehnder-subway"], "towel"),
    "quaro": (["zehnder-quaro"], "towel"),
    "ribbon": (["zehnder-ribbon"], "towel"),
    "klaro spa": (["zehnder-klaro"], "towel"),
    "metropolitan spa": (["zehnder-metropolitanspa"], "towel"),
    "forma spa": (["zehnder-forma"], "towel"),
    "vitalo spa": (["zehnder-vitalospa"], "towel"),
    "vitalo bar": (["zehnder-vitalobar"], "towel"),
    "fina lean bar": (["zehnder-finalean"], "towel"),
    "archibald": (["zehnder-archibald"], "towel"),
    "folio belt": (["zehnder-foliobelt"], "towel"),
    "metropolitan bar": (["zehnder-metropolitan"], "towel"),
    "charleston turned": (["zehnder-turned"], "tubular"),
    "flow form": (["zehnder-flowform"], "tubular"),
    "tetris": (["zehnder-tetris"], "decorative"),
    "pera": (["zehnder-pera"], "decorative"),
    "alban": (["zehnder-alban"], "decorative"),
    "chime": (["zehnder-chime"], "decorative"),
    "sfera": (["zehnder-sfera"], "decorative"),
    "yucca": (["zehnder-yucca"], "decorative"),
    "yucca asym": (["zehnder-yuccaasym"], "decorative"),
    "folio hybrid": (["zehnder-foliohybrid"], "decorative"),
    "roda twist spa air": (["zehnder-rodatwist"], "decorative"),
}
LABELS = {"jet-x": "Jet-X", "ax": "AX"}
INT = re.compile(r"\d+")
DECIMAL = re.compile(r"\d+(?:,\d{1,2})?")

# Zehnder Orbis pp.6-7: rows whose text layer merges a drawing label into a cell. Values read on
# the rendered page and cross-checked against the Climanext simulator for Q50/Q30.
ZEHNDER_ORBIS_SHA256 = "0715466f5d6835f4402733715a2f9f1a31337884b2bfe7a28765ee1fff3ff929"
REPAIRED = {  # code: (page, P, H, L, N, Q50, Q30, V, M, Es)
    "ORV-180-022-S007-9016": (6, 47, 1800, 418, 369, 1014, 532, 3.52, 14.7, 1.26),
    "ORVD-180-014-S007-9016": (6, 56, 1800, 266, 217, 914, 470, 4.06, 17.9, 1.3),
    "ORVD-180-018-S007-9016": (6, 56, 1800, 342, 293, 1175, 605, 5.22, 23.0, 1.3),
    "ORHD-041-1000-S007-9016": (7, 56, 418, 1000, 950, 1000, 517, 3.91, 16.0, 1.29),
    "ORHD-057-1000-S007-9016": (7, 56, 570, 1000, 950, 1310, 678, 5.33, 21.65, 1.29),
    "ORHD-057-1400-S007-9016": (7, 56, 570, 1400, 1350, 1834, 949, 7.46, 30.31, 1.29),
}
# N is measured between the two connections: vertical on Excelsior, horizontal on the other panels.
VERTICAL_INTERAXIS = {"excelsior"}


def read_csv(path):
    return list(csv.DictReader(open(path, encoding="utf-8-sig"), delimiter=";"))


def price(text):
    return text.replace(".", "")


def parse_row(tokens, listino_price, has_misto, simulator, size):
    """Return (P, N, Q50, Q30, V, M, Es) or None when any check fails."""
    if len(tokens) < 9 or price(tokens[-2]) != price(listino_price):
        return None
    es, mass, water = tokens[-3], tokens[-4], tokens[-5]
    tail = -7 if has_misto else -6
    if has_misto and not re.fullmatch(r"\d+|-", tokens[-6]):
        return None
    q30, q50, interaxis = tokens[tail], tokens[tail - 1], tokens[tail - 2].removesuffix("/50")
    if not (DECIMAL.fullmatch(water) and DECIMAL.fullmatch(mass) and re.fullmatch(r"\d,\d{1,2}", es)):
        return None
    if not all(INT.fullmatch(v) for v in (tokens[0], interaxis, q50, q30)):
        return None
    depth, interaxis, q50, q30 = int(tokens[0]), int(interaxis), int(q50), int(q30)
    values = [float(v.replace(",", ".")) for v in (water, mass, es)]
    if not (20 <= depth <= 200 and 0 < q30 < q50 <= 3000 and 1.1 <= values[2] <= 1.6 and interaxis > 0):
        return None
    if not 0 < values[1] <= MAX_WEIGHT_KG:
        return None
    if abs(q30 / q50 - 0.6 ** values[2]) > 0.035:  # a datasheet cell that contradicts its own exponent
        return None
    if not all(str(v) in tokens[1:tail - 2] for v in size):
        return None
    if simulator and simulator != (q50, q30):
        return None
    return depth, interaxis, q50, q30, *values


def import_series(products, base, pages, root):
    if hashlib.sha256((root / "zehnder-orbis.pdf").read_bytes()).hexdigest() != ZEHNDER_ORBIS_SHA256:
        raise ValueError("Zehnder Orbis revision changed: re-read the REPAIRED rows on the rendered pages")
    listino = {r["Codice"]: r for r in read_csv(root / "zehnder-climanext-listino.csv")}
    simulator = {}
    for r in read_csv(root / "zehnder-climanext-simulatore.csv"):
        m = re.search(r"([\d,.]+) W a 75/65.*?([\d,.]+) W a 55/45", r["Prestazione"])
        if m and r["Codice"].endswith("-9016"):
            simulator[r["Codice"]] = tuple(round(float(v.replace(",", "."))) for v in m.groups())
    rejected = []
    for code, row in listino.items():
        description = row["Prodotto"]
        match = re.match(r"(.+?) (\d+) \S (\d+) mm(?: \S (.*))?$", description)
        if not code.endswith("-9016") or not match or row["Famiglia"] != "Radiatori e scaldasalviette":
            continue
        key = match[1].lower()
        if key not in SERIES:
            continue
        names, shape = SERIES[key]
        label = LABELS.get(key, match[1])
        height, width = int(match[2]), int(match[3])
        variant = [p for p in re.split(r"\s[^\w\s]\s", match[4] or "") if p and not re.match(r"(bianco|classe)\b|\d+ elementi", p)]
        found = None
        repaired = REPAIRED.get(code)
        if repaired:
            number, depth, fixed_height, fixed_width, interaxis, q50, q30, water, mass, exponent = repaired
            assert (fixed_height, fixed_width) == (height, width), code  # listino row and rendered page
            assert not simulator.get(code) or simulator[code] == (q50, q30), code
            assert abs(q30 / q50 - 0.6 ** exponent) <= 0.035, code  # a typo cannot pass both checks
            found = ("zehnder-orbis", number, None, (depth, interaxis, q50, q30, water, mass, exponent))
        else:
            for name in names:
                for number, text in enumerate(pages(name), 1):
                    for line in text.splitlines():
                        words = line.split()
                        if code in words:
                            parsed = parse_row(words[words.index(code) + 1:], row["Prezzo di listino"], "Misto" in text, simulator.get(code), (height, width))
                            if parsed:
                                found = (name, number, text, parsed)
                                break
                    if found:
                        break
                if found:
                    break
        if not found:
            rejected.append(code)
            continue
        name, number, text, (depth, interaxis, q50, q30, water, mass, exponent) = found
        pressure = re.search(r"Pressione max di esercizio: (\d+(?:,\d)?) bar", "\n".join(pages(name)))
        temperature = re.search(r"Temperatura max di esercizio: (\d+) °C", "\n".join(pages(name)))
        family = " ".join([label, *variant])
        connection = code.split("-")[-2] if code.count("-") >= 2 else None
        item = base(name, family, number)
        item.update(id="zehnder-" + re.sub(r"[^a-z0-9]+", "-", code.lower()).strip("-"),
                    model=f"{label} {height}×{width}" + (" " + " ".join(variant) if variant else ""),
                    code=code, visualShape=shape, heightMm=height, pitchMm=width, interaxisMm=interaxis, depthMm=depth,
                    elementOutputW=q50, elementOutput30W=q30, exponentN=exponent, waterContentL=water, weightKg=mass,
                    maxPressureBar=float(pressure[1].replace(",", ".")) if pressure else None,
                    maxTemperatureC=float(temperature[1]) if temperature else None,
                    connections=f"Allacciamento {connection}" if connection else None,
                    widthNote=f"Prodotto completo a dimensioni fisse bianco 9016. Quote, rese, acqua e peso dell'intero radiatore da p.{number} del listino tecnico 06/2026; altre finiture con maggiorazione. Interasse {'verticale' if key in VERTICAL_INTERAXIS else 'orizzontale'}; valvole escluse.")
        products.append(item)
    return rejected


def register_finishes(path, products):
    """Abbina ogni famiglia Zehnder al bianco 9016, il colore standard pubblicato in ogni tabella."""
    import json
    catalog = json.loads(path.read_text(encoding="utf8"))
    white = next(f for f in catalog["finishes"] if f["id"] == "zehnder-9016")
    known = {re.sub(r"[^a-z0-9]", "", alias.lower()) for f in catalog["families"] for alias in f["aliases"]}
    for family in dict.fromkeys(p["family"] for p in products):
        slug = "zehnder-" + re.sub(r"[^a-z0-9]+", "-", family.lower()).strip("-")
        if re.sub(r"[^a-z0-9]", "", family.lower()) in known:
            continue
        catalog["families"].append(dict(id=slug, manufacturer="Zehnder", aliases=[family],
                                        defaultFinishIds={"body": "zehnder-9016"},
                                        note="Bianco 9016 di serie; gli altri colori della cartella Zehnder hanno maggiorazione."))
        white["availability"].setdefault("body", []).append(slug)
    path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
