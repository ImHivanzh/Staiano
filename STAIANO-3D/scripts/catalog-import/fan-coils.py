"""Normalize acquired official fan-coil sources; retain exact conditions and unknown data.

Sources are in catalog-data/sources/fan-coils/manifest.json. Network acquisition
is explicit (--acquire-images); normal generation is deterministic and offline.
Use --aermec-p to update only P/PO from their acquired source, retaining other products.
"""
from pathlib import Path
from html.parser import HTMLParser
from datetime import datetime, timezone
import hashlib
import json
import re
import sys
import urllib.request
from pypdf import PdfReader
from fan_coil_olimpia_naked import bi2_naked_products

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "catalog-data/sources/fan-coils"
ASSETS = ROOT / "public/catalog-assets/fan-coils"
ASSETS.mkdir(parents=True, exist_ok=True)
MANIFEST = json.loads((SOURCE / "manifest.json").read_text(encoding="utf8"))
NOW = datetime.now(timezone.utc).isoformat()


def source_file(name, manufacturer):
    source = next(item for item in MANIFEST if item["name"] == name)
    extension = ".pdf" if source["sourceType"] == "pdf" else ".html"
    direct = SOURCE / (name + extension)
    if direct.exists():
        path = direct
    else:
        folder = re.sub(r"[^a-z0-9]+", "-", manufacturer.lower()).strip("-")
        matches = list((ROOT / "catalog-data/sources" / folder).glob(
            f"*{source['sha256'][:8]}{extension}"
        ))
        if len(matches) != 1:
            raise FileNotFoundError(f"Cannot resolve archived source {name} ({source['sha256']})")
        path = matches[0]
    if hashlib.sha256(path.read_bytes()).hexdigest() != source["sha256"]:
        raise ValueError(f"Source changed: review {name}")
    return path


def metadata(name, manufacturer, page=None):
    m = next(v for v in MANIFEST if v["name"] == name)
    source_file(name, manufacturer)
    return {"manufacturer": manufacturer, **{k: m[k] for k in ("sourceUrl", "sourceType", "sha256", "retrievedAt")},
            "documentRevision": "AirLeaf comandi RS Rev.10" if name == "innova-m7" else
            "Catalogo gennaio 2026" if name == "olimpia-bi2" else
            "FCZ_I_UN50_16 / dati Eurovent 2025" if name == "aermec-fcz" else
            "FCZ-P_I_UN50_16 / dati Eurovent 2025" if name == "aermec-fcz-p" else
            "Catalogo Ducto 2026, edizione 2026/1" if name == "innova-ducto-2026" else
            "Catalogo FILOTERRA 2026" if name == "innova-filoterra-2026" else "Pagina prodotto acquisita 07/10/2026",
            "importedAt": m["retrievedAt"], "page": page}


def embedded_photo(name, source_name, page, image_name, caption):
    source = next(v for v in MANIFEST if v["name"] == source_name)
    manufacturer = "Olimpia Splendid" if source_name == "olimpia-bi2" else "Aermec" if source_name.startswith("aermec") else "Innova"
    image = next(i for i in PdfReader(source_file(source_name, manufacturer)).pages[page - 1].images if i.name == image_name)
    path = ASSETS / f"{name}.png"
    image.image.save(path)
    m = next(v for v in MANIFEST if v["name"] == source_name)
    return {"localPath": f"/catalog-assets/fan-coils/{path.name}", "sourceUrl": m["sourceUrl"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "caption": caption}


def embedded_photo_jpeg(name, source_name, page, image_name, caption, max_width=1200):
    """Extract an official catalog image without shipping the full-resolution page asset."""
    source = next(v for v in MANIFEST if v["name"] == source_name)
    manufacturer = "Innova"
    image = next(i for i in PdfReader(source_file(source_name, manufacturer)).pages[page - 1].images if i.name == image_name)
    path = ASSETS / f"{name}.jpg"
    picture = image.image.convert("RGB")
    if picture.width > max_width:
        picture = picture.resize((max_width, round(picture.height * max_width / picture.width)))
    picture.save(path, quality=85)
    return {"localPath": f"/catalog-assets/fan-coils/{path.name}", "sourceUrl": source["sourceUrl"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "caption": caption}


def existing_photo(file_name, source_name, caption):
    source = next(v for v in MANIFEST if v["name"] == source_name)
    path = ASSETS / file_name
    return {"localPath": f"/catalog-assets/fan-coils/{path.name}", "sourceUrl": source["sourceUrl"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "caption": caption}


def acquired_photo(name, url, caption):
    path = ASSETS / f"{name}.jpg"
    if "--acquire-images" in sys.argv:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as response:
            data = response.read(8 * 1024 * 1024 + 1)
        if len(data) > 8 * 1024 * 1024 or not data.startswith(b"\xff\xd8\xff"):
            raise ValueError("Invalid product image")
        path.write_bytes(data)
    if not path.exists():
        raise ValueError(f"Acquire official image first: {url}")
    return {"localPath": f"/catalog-assets/fan-coils/{path.name}", "sourceUrl": url,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "caption": caption}


class ProductText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        if data.strip():
            self.parts.append(data.strip())


def innova_products(name, prefix, photo):
    parser = ProductText()
    parser.feed(source_file(name, "Innova").read_text(encoding="utf8"))
    text = re.sub(r"\s+", " ", " ".join(parser.parts))
    matches = list(re.finditer(rf"\b({prefix} (?:200|400|600|800|1000)(?: C)?(?: 4 tubi)?)\b(?= Resa totale)", text))
    if not matches:
        raise ValueError(f"No model blocks: {name}")
    for i, match in enumerate(matches):
        block = text[match.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
        powers = re.findall(r"([0-9]+,[0-9]+)\s*kW", block)[:2]
        dims = re.findall(r"([0-9]+)\s*mm", block)[:3]
        if len(powers) != 2 or len(dims) != 3:
            raise ValueError(f"Incomplete original block: {match[1]}")
        pipes = "4" if "4 tubi" in match[1] else "2"
        heating_conditions = "Acqua 65/55 °C; aria ambiente 20 °C" if pipes == "4" else "Acqua 45/40 °C; aria ambiente 20 °C"
        if pipes == "4" and "W 65/55" not in block:
            raise ValueError("Heating condition not declared")
        yield {"id": f"innova-airleaf-{match[1].lower().replace(' ', '-')}-{pipes}t", "manufacturer": "Innova",
               "family": f"AirLeaf {prefix}", "model": match[1], "pipes": pipes,
               "widthMm": int(dims[0]), "heightMm": int(dims[1]), "depthMm": int(dims[2]),
               "mountings": ["wall"] if prefix == "SLS" else ["wall", "ceiling"],
               "dimensionNote": "Dimensioni unità dichiarate dal produttore; accessori di posa da verificare.",
               "features": ["Motore DC inverter", "Modulazione continua della ventilazione",
                            "Installazione ad incasso" if prefix == "SLI" else "Profilo ribassato 379 mm" if prefix == "SLS" else "Mobile metallico a vista"],
               "productPhoto": photo, "operatingPoints": [{"label": "Punto nominale pubblicato",
                   "coolingW": float(powers[0].replace(',', '.')) * 1000, "heatingW": float(powers[1].replace(',', '.')) * 1000,
                   "airflowM3h": None, "noiseDbA": None,
                   "coolingConditions": "Acqua 7/12 °C; aria ambiente 27 °C", "heatingConditions": heating_conditions,
                   "noiseConditions": "Rumore non pubblicato in questa fonte; non dedotto dalla potenza."}],
               "sourceMetadata": metadata(name, "Innova")}


dest = ROOT / "catalog-data/generated/fan-coils.json"
update_aermec_p = "--aermec-p" in sys.argv
if update_aermec_p:
    existing = json.loads(dest.read_text(encoding="utf8"))
    products = [p for p in existing["products"] if p["family"] not in ["FCZ P", "FCZ PO"]]
else:
    photos = {
        "SL": acquired_photo("innova-sl", "https://www.innova.it/site/assets/files/1362/panoramica_-_sl.640x0.jpg", "Innova AirLeaf SL, immagine ufficiale della famiglia"),
        "SLS": acquired_photo("innova-sls", "https://www.innova.it/site/assets/files/1372/panoramica_sls.640x0.jpg", "Innova AirLeaf SLS, immagine ufficiale della famiglia"),
        "SLI": acquired_photo("innova-sli", "https://www.innova.it/site/assets/files/1374/panoramica_sli.640x0.jpg", "Innova AirLeaf SLI, immagine ufficiale della famiglia"),
        "RSI": acquired_photo("innova-airleaf-rsi", "https://www.innova.it/site/assets/files/1251/famiglia_rsi.640x0.jpg", "Innova AirLeaf RSI, immagine ufficiale della famiglia"),
        "SLSI": acquired_photo("innova-airleaf-slsi", "https://www.innova.it/site/assets/files/1253/airleaf-slsi-1.640x0.jpg", "Innova AirLeaf SLSI, immagine ufficiale della famiglia"),
    }
    products = []
    airleaf = json.loads((ROOT / "catalog-data/curation/innova-airleaf-2026.json").read_text(encoding="utf8"))
    airleaf_rows = airleaf["products"]
    for prefix, name in [("SL", "innova-sl-page"), ("SLS", "innova-sls-page"), ("SLI", "innova-sli-page")]:
        products.extend(innova_products(name, prefix, photos[prefix]))

    for prefix, sizes, height in [("RSI", [200, 400, 600, 800, 1000], 576), ("SLSI", [200, 400, 600, 800, 1000], 376)]:
        for size in sizes:
            product_id = f"innova-airleaf-{prefix.lower()}-{size}-2t"
            row = airleaf_rows[product_id]
            products.append({
                "id": product_id, "manufacturer": "Innova", "family": f"AirLeaf {prefix}",
                "model": f"{prefix} {size}", "pipes": "2", "widthMm": row["widthMm"],
                "heightMm": height, "depthMm": row["depthMm"], "recessDepthMm": 142,
                "mountings": ["wall"],
                "dimensionNote": f"Unità da incasso {row['widthMm']}×{height}×{row['depthMm']} mm; posa a parete con cassaforma da verificare per finitura e ingombro.",
                "features": ["Installazione ad incasso", "Motore DC inverter", *( ["Pannello frontale radiante"] if prefix == "RSI" else ["Profilo ribassato"] )],
                "productPhoto": photos[prefix],
                "operatingPoints": [{
                    "label": "Massima · 0 Pa", "coolingW": row["coolingW"], "heatingW": row["heatingW"],
                    "airflowM3h": row["airflowM3h"], "noiseDbA": row["noiseDbA"],
                    "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                    "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                    "noiseConditions": "Pressione sonora alla massima portata; distanza 1 m, ISO 7779. Non è potenza sonora.",
                }],
                "sourceMetadata": {**airleaf["sourceMetadata"], "page": row["page"]},
            })

    # Published tables have three distinct speeds, not one maximum reused for noise.
    olympia_pages_path = SOURCE / "olimpia-bi2.pages.json"
    if hashlib.sha256(olympia_pages_path.read_bytes()).hexdigest() != "37a8518bf5ff05a5f5b52492df8cc447a43033d08c20b8dd0338387d2d24ae41":
        raise ValueError("Olimpia BI2 extracted pages changed; review before import.")
    olimpia_pages = json.loads(olympia_pages_path.read_text(encoding="utf8"))
    olimpia_photo = embedded_photo("olimpia-bi2-air", "olimpia-bi2", 12, "Im0.jpg", "Olimpia Splendid Bi2 Air, immagine ufficiale della famiglia")
    for family, page_number, width_start, codes in [("Bi2 Air", 12, 695, ["01851", "01852", "01853", "01854"]),
                                                  ("Bi2 Smart S1", 20, 759, ["02122", "02123", "02124", "02125"])]:
        text = olimpia_pages[page_number - 1]
        def original_row(label):
            line = next(l for l in text.splitlines() if l.startswith(label))
            values = re.findall(r"(?<!\w)\d+(?:[.,]\d+)?", line.split("kW", 1)[-1] if "kW" in line else line.split("dB(A)", 1)[-1] if "dB(A)" in line else line.split("m3/h", 1)[-1] if "m3/h" in line else line.split("m³/h", 1)[-1])
            result = [float(v.replace(',', '.')) for v in values]
            if len(result) != 12:
                raise ValueError(f"Ambiguous original row {family}: {label}, {result}")
            return result
        cooling = original_row("Potenza resa totale in raffreddamento")
        heating = original_row("Potenza resa totale in riscaldamento a20/15 - w45/40")
        noise = original_row("Pressione sonora")
        flow = original_row("Portata d’aria")
        for i, size in enumerate([200, 400, 600, 800]):
            products.append({"id": f"olimpia-{codes[i]}", "manufacturer": "Olimpia Splendid", "family": family,
                             "model": f"SL AIR {size} DC TR" if family == "Bi2 Air" else f"SL SMART S1 {size} B DC", "pipes": "2",
                             "widthMm": width_start + i * 200, "heightMm": 599 if family == "Bi2 Air" else 579,
                             "depthMm": 150, "mountings": ["wall", "ceiling"],
                             "dimensionNote": "La scheda riporta profondità 129/150 mm: rappresentato ingombro cautelativo di 150 mm. Verificare allestimento prima della posa.",
                             "features": ["Motore DC brushless", "Controllo touch a bordo", "Telecomando di serie", "Multiset Control" if family == "Bi2 Air" else "Design total flat"],
                             "productPhoto": olimpia_photo if family == "Bi2 Air" else embedded_photo("olimpia-bi2-smart", "olimpia-bi2", 18, "Im0.png", "Olimpia Splendid Bi2 Smart, immagine ufficiale della famiglia"),
                             "operatingPoints": [{"label": label, "coolingW": cooling[i*3+j]*1000, "heatingW": heating[i*3+j]*1000,
                                 "airflowM3h": flow[i*3+j], "noiseDbA": noise[i*3+j],
                                 "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.",
                                 "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.",
                                 "noiseConditions": "Pressione sonora: ambiente 100 m³, riverbero 0,5 s, 1/4 sfera, distanza 3 m."} for j,label in enumerate(["Bassa", "Media", "Alta"])],
                             "sourceMetadata": metadata("olimpia-bi2", "Olimpia Splendid", page_number)})

    products.extend(
        bi2_naked_products(
            olimpia_pages,
            lambda page: metadata("olimpia-bi2", "Olimpia Splendid", page),
        )
    )

    aermec = json.loads((SOURCE / "aermec-fcz.pages.json").read_text(encoding="utf8"))[13]
    aermec_photo = embedded_photo("aermec-fcz", "aermec-fcz", 1, "Im0.jp2", "Aermec FCZ, versioni a vista nella scheda ufficiale")
    for block, sizes in [(aermec.split("FCZ600")[0], [100,150,200,250,300,350,400,450,500,550]),
                         ("FCZ600" + aermec.split("FCZ600",1)[1], [600,650,700,750,800,850,900,950,1000])]:
        def values(label, occurrence=0):
            line = [l for l in block.splitlines() if l.startswith(label)][occurrence]
            unit = "dB(A)" if "sonora" in label else "m³/h" if "Portata aria" in label else "kW"
            result = [float(v.replace(',', '.')) for v in line.split(unit)[-1].split()]
            if len(result) != len(sizes)*3: raise ValueError(f"Incomplete Aermec row: {label}")
            return result
        cooling = values("Potenza frigorifera kW")
        heating = values("Potenza termica kW",1)
        flow = values("Portata aria m³/h")
        noise = values("Livello di pressione sonora")
        for i,size in enumerate(sizes):
            width = 640 if size <=150 else 750 if size <=250 else 980 if size <=350 else 1200 if size <=550 else 1320
            products.append({"id": f"aermec-fcz{size}", "manufacturer": "Aermec", "family": "FCZ", "model": f"FCZ{size}",
                             "pipes": "2", "widthMm": width, "heightMm": 591 if size >=900 else 486, "depthMm": 220,
                             "mountings": ["wall", "ceiling"], "dimensionNote": "Ingombro versione a vista; allestimento, piedini e accessori da specificare.",
                             "features": ["Ventilatore centrifugo", "Tre velocità distinte", "Compatibile con sistema VMF (accessorio)", "Controllo T-touch opzionale"],
                             "productPhoto": aermec_photo, "operatingPoints": [{"label": label, "coolingW": cooling[i*3+j]*1000,
                                 "heatingW": heating[i*3+j]*1000, "airflowM3h": flow[i*3+j], "noiseDbA": noise[i*3+j],
                                 "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.", "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s.",
                                 "noiseConditions": "Pressione sonora pubblicata; metodo UNI EN 16583:15, condizioni della scheda."} for j,label in enumerate(["Bassa", "Media", "Alta"])],
                             "sourceMetadata": metadata("aermec-fcz", "Aermec",14)})

# P/PO have their own enclosure and performance tables; PO sound power is not sound pressure.
aermec_p = json.loads((SOURCE / "aermec-fcz-p.pages.json").read_text(encoding="utf8"))
aermec_p_photo = embedded_photo("aermec-fcz-p", "aermec-fcz-p", 1, "Im0.jp2", "Aermec FCZ P/PO da incasso, scheda ufficiale")
dimensions = {}
for page in aermec_p[16:18]:
    for table in re.split(r"(?=^FCZ\d+P)", page, flags=re.M):
        models = re.findall(r"FCZ\d+PO?", table.splitlines()[0]) if table.splitlines() else []
        if not models:
            continue
        rows = {}
        for axis in ["A", "C", "D"]:
            row = re.search(rf"^{axis} mm (.+)$", table, re.M)
            if not row:
                raise ValueError(f"Missing Aermec dimension {axis}")
            rows[axis] = [int(v) for v in row[1].split()]
            assert len(rows[axis]) == len(models), "Incomplete Aermec dimensions"
        for i, model in enumerate(models):
            # Scheda FCZ P/PO, pagina DIMENSIONI: A e l'altezza (verticale nel disegno),
            # C la profondita, D la lunghezza. L'ordine del catalogo e larghezza, altezza,
            # profondita: scambiarli disegna l'unita alta e sottile invece che bassa e fonda.
            dimensions[model] = (rows["D"][i], rows["A"][i], rows["C"][i])

for page_index in [13, 14, 15]:
    for table in re.split(r"(?=^FCZ\d+P)", aermec_p[page_index], flags=re.M)[1:]:
        models = re.findall(r"FCZ\d+PO?", table.splitlines()[0])
        pipes = "4" if all(int(re.search(r"\d+", m)[0]) % 100 == 1 for m in models) else "2"
        po = models[0].endswith("PO")
        def row_values(label, occurrence=0):
            row = [line for line in table.splitlines() if line.startswith(label)][occurrence]
            values = [None if v == "-" else float(v.replace(",", ".")) for v in row[len(label):].split()]
            assert len(values) == len(models) * 3, f"Incomplete Aermec row: {label}"
            return values
        cooling = row_values("Potenza frigorifera kW ")
        heating = row_values("Potenza termica kW ", 0 if pipes == "4" else 1)
        flow = row_values("Portata aria m³/h ")
        noise = None if po else row_values("Livello di pressione sonora dB(A) ")
        pressure = row_values("Pressione statica utile Pa ") if po else None
        for i, model in enumerate(models):
            width, height, depth = dimensions[model]
            points = []
            for j, label in enumerate(["Bassa", "Media", "Alta"]):
                k = i * 3 + j
                points.append({"label": f"{label} · {pressure[k]:g} Pa" if po else label,
                               "coolingW": round(cooling[k] * 1000), "heatingW": round(heating[k] * 1000),
                               "airflowM3h": flow[k], "noiseDbA": None if po else noise[k],
                               "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.",
                               "heatingConditions": f"Acqua {'65/55' if pipes == '4' else '45/40'} °C; aria 20 °C b.s.",
                               "noiseConditions": "Solo potenza sonora inlet + radiated / outlet pubblicata; pressione sonora non disponibile." if po else
                                                  "Pressione sonora pubblicata; metodo UNI EN 16583:15, condizioni della scheda."})
            products.append({"id": f"aermec-{model.lower()}", "manufacturer": "Aermec", "family": "FCZ PO" if po else "FCZ P",
                             "model": model, "pipes": pipes, "widthMm": width, "heightMm": height, "depthMm": depth,
                             "mountings": ["wall", "ceiling"], "dimensionNote": "Ingombro unità senza mobile (lunghezza × altezza × profondità); accessori, plenum e spazio manutenzione esclusi.",
                             "features": ["Installazione ad incasso senza mobile", "Installazione verticale e orizzontale",
                                          "Canalizzabile con motore potenziato e prevalenza utile" if po else "Unità senza prevalenza",
                                          "Ventilatore centrifugo", "Compatibile con sistema VMF (accessorio)"],
                             "productPhoto": aermec_p_photo, "operatingPoints": points,
                             "sourceMetadata": metadata("aermec-fcz-p", "Aermec", page_index + 1)})
assert len([p for p in products if p["family"] == "FCZ P"]) == 26
assert len([p for p in products if p["family"] == "FCZ PO"]) == 21

# Versioni da incasso della scheda FCZ P (p. 2): PR e POR hanno gli attacchi
# idraulici a destra, PPC il depuratore Cold Plasma. Le prestazioni sono quelle
# della versione base (stesse tabelle P/PO); cambia il codice d'ordine.
def aermec_variant(base_family, suffix, family, feature, pipes=None):
    base = [p for p in products if p["family"] == base_family
            and (pipes is None or p["pipes"] == pipes)]
    if not base:
        raise ValueError(f"Versioni Aermec mancanti per {base_family}")
    for item in base:
        products.append({
            **item,
            "id": f"aermec-{item['model'].lower()}{suffix.lower()}",
            "family": family,
            "model": f"{item['model']}{suffix}",
            "features": [*item["features"], feature],
            "operatingPoints": [dict(point) for point in item["operatingPoints"]],
        })

aermec_variant("FCZ P", "R", "FCZ PR", "Attacchi idraulici lato destro")
aermec_variant("FCZ PO", "R", "FCZ POR", "Attacchi idraulici lato destro")
aermec_variant("FCZ P", "PC", "FCZ PPC", "Depuratore Cold Plasma", pipes="2")
assert len([p for p in products if p["family"] == "FCZ PR"]) == 26
assert len([p for p in products if p["family"] == "FCZ POR"]) == 21
assert len([p for p in products if p["family"] == "FCZ PPC"]) == 19

if update_aermec_p:
    controls = existing["controls"]
else:
    controls = []
    m7_photo_path = ASSETS / "innova-m7-interface.png"
    m7_source = metadata("innova-m7", "Innova", 13)
    m7_photo = {"localPath": "/catalog-assets/fan-coils/innova-m7-interface.png", "sourceUrl": m7_source["sourceUrl"],
                "sha256": hashlib.sha256(m7_photo_path.read_bytes()).hexdigest(),
                "caption": "Interfaccia M7, disegno originale EEB749 nel manuale Innova"} if m7_photo_path.exists() else None
    for code, connection, boards, extra in [("EEB749II", "wired", ["ESE745II", "ESE748II"], []),
                                           ("EFB749II", "wifi-wired", ["ESE745II", "ESE748II"], ["Wi-Fi integrato e nuova App"]),
                                           ("EGB749II", "bluetooth", ["ESE746II", "ESE741II"], ["Collegamento Bluetooth"])]:
        controls.append({"id": f"innova-{code.lower()}", "manufacturer": "Innova", "series": "M7", "model": code,
                         "widthMm": 117, "heightMm": 80, "depthMm": 5, "connection": connection,
                         "features": ["Interfaccia tattile LED", "Termostato e sonda temperatura/umidità", "Colore bianco", *extra],
                         "compatibleFamilies": ["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"], "requiredBoards": boards,
                         "productPhoto": m7_photo, "sourceMetadata": metadata("innova-m7", "Innova",6)})

# Supplement only the matching maximum-speed point; no capacities exist for lower speeds.
airleaf_source = airleaf["sourceMetadata"]
airleaf_pdf = SOURCE / "innova-airleaf-2026.pdf"
if hashlib.sha256(airleaf_pdf.read_bytes()).hexdigest() != airleaf_source["sha256"]:
    raise ValueError("AirLeaf 2026 source changed: review before import")
horizontal_installations = {}
for family, key, file in [
    ("AirLeaf SL", "horizontalSlInstallation", "innova-airleaf-visible-manual-2026.pdf"),
    ("AirLeaf SLI", "horizontalSliInstallation", "innova-airleaf-concealed-manual-2026.pdf"),
]:
    installation = airleaf[key]
    if hashlib.sha256((SOURCE / file).read_bytes()).hexdigest() != installation["sourceMetadata"]["sha256"]:
        raise ValueError(f"AirLeaf horizontal installation source changed: {family}")
    horizontal_installations[family] = installation
innova = [p for p in products if p["manufacturer"] == "Innova"]
if {p["id"] for p in innova} != set(airleaf["products"]):
    raise ValueError("AirLeaf 2026 product coverage changed")
for product in innova:
    row = airleaf["products"][product["id"]]
    if len(product["operatingPoints"]) != 1:
        raise ValueError(f"Review AirLeaf operating points: {product['id']}")
    point = product["operatingPoints"][0]
    if any(abs(product[k] - row[k]) > 1e-6 for k in ["widthMm", "heightMm", "depthMm"]) or any(
        abs(point[k] - row[k]) > 1e-6 for k in ["coolingW", "heatingW"]
    ):
        raise ValueError(f"AirLeaf 2026 dimensions/capacities disagree: {product['id']}")
    if not 40 <= row["page"] <= 43 or row["airflowM3h"] <= 0 or row["noiseDbA"] < 0:
        raise ValueError(f"Invalid AirLeaf source row: {product['id']}")
    point.update({
        "label": "Massima · 0 Pa",
        "airflowM3h": row["airflowM3h"], "noiseDbA": row["noiseDbA"],
        "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
        "heatingConditions": f"Acqua {'65/55' if product['pipes'] == '4' else '45/40'} °C; aria 20 °C b.s. / 15 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
        "noiseConditions": "Pressione sonora alla massima portata; distanza 1 m, ISO 7779. Non è potenza sonora.",
    })
    product["sourceMetadata"] = {**airleaf_source, "page": row["page"]}
    if product["family"] in horizontal_installations:
        product["ceilingInstallation"] = horizontal_installations[product["family"]]

# Innova Filomuro Slim Fit: la pagina prodotto pubblica solo ingombro, potenze e attacchi.
# Portata, rumore e modalità di posa non sono pubblicate: restano null/assenti.
filomuro_meta = metadata("innova-filomuro-page", "Innova")
filomuro_meta["documentRevision"] = "Pagina prodotto Filomuro Slim Fit"
SITE = "https://www.innova.it/site/assets/files"
filomuro_photos = {
    "innova-filomuro-sw": acquired_photo("innova-filomuro-sw", f"{SITE}/1358/vista_9.640x0.jpg", "Innova Filomuro Slim Fit, immagine ufficiale"),
    "innova-filomuro-xl": acquired_photo("innova-filomuro-xl", f"{SITE}/3487/xl_frontale.640x0.jpg", "Innova Filomuro Slim Fit XL, immagine ufficiale"),
    "innova-filomuro-incasso": acquired_photo("innova-filomuro-incasso", f"{SITE}/1360/dettaglio_slwi.640x0.jpg", "Innova Filomuro Incasso, dettaglio ufficiale della piastra a filo muro"),
}
for size, width, cooling, heating in ((400, 815, 1240, 1500), (600, 1015, 1610, 2010), (800, 1215, 1940, 2350)):
    products.append({
        "id": f"innova-filomuro-sw-{size}", "manufacturer": "Innova", "family": "Filomuro Slim Fit",
        "model": f"SW {size}", "pipes": "2", "widthMm": float(width), "heightMm": 335.0, "depthMm": 128.0,
        "mountings": ["wall"],
        "dimensionNote": "Ingombro dalla pagina prodotto Innova; modalità di posa e accessori non pubblicati, da verificare.",
        "features": ['Profondità 128 mm', 'Attacchi idraulici Eurokonus 3/4", lato DX'],
        "productPhoto": filomuro_photos["innova-filomuro-sw"],
        "operatingPoints": [{
            "label": "Massima", "coolingW": float(cooling), "heatingW": float(heating),
            "airflowM3h": None, "noiseDbA": None,
            "coolingConditions": "Acqua 7/12 °C; aria 27 °C.", "heatingConditions": "Acqua 45/40 °C; aria 20 °C.",
            "noiseConditions": "Rumore non pubblicato.",
        }],
        "sourceMetadata": filomuro_meta,
    })

# Filomuro Slim Fit XL e Incasso: stesse pagine prodotto Innova, stessi dati pubblicati (ingombro, potenze, attacchi).
# L'Incasso è dichiarato "incassato in alto a muro": nessuna altra quota di posa è pubblicata.
filomuro_extra = (
    ("innova-filomuro-xl-page", "Pagina prodotto Filomuro Slim Fit XL", "innova-filomuro-xl", "Filomuro Slim Fit XL", "SW XL",
     335.0, 215.0, 'Attacchi idraulici Eurokonus 3/4", lato DX', ((400, 845, 1750, 2100), (800, 1245, 3120, 3450)), []),
    ("innova-filomuro-incasso-page", "Pagina prodotto Filomuro Incasso", "innova-filomuro-incasso", "Filomuro Incasso", "SWI",
     307.0, 128.0, 'Attacchi idraulici 3/4" EK', ((400, 804, 1240, 1500), (600, 1004, 1610, 2010), (800, 1204, 1940, 2350)),
     ["Installazione ad incasso"]),
)
for source, revision, prefix, family, model, height, depth, hydraulic, sizes, extra in filomuro_extra:
    meta = metadata(source, "Innova")
    meta["documentRevision"] = revision
    for size, width, cooling, heating in sizes:
        products.append({
            "id": f"{prefix}-{size}", "manufacturer": "Innova", "family": family,
            "model": f"{model} {size}", "pipes": "2", "widthMm": float(width), "heightMm": height, "depthMm": depth,
            "mountings": ["wall"],
            "dimensionNote": "Ingombro dalla pagina prodotto Innova; modalità di posa e accessori non pubblicati, da verificare.",
            "features": [f"Profondità {depth:g} mm", hydraulic, *extra],
            "productPhoto": filomuro_photos[prefix],
            "operatingPoints": [{
                "label": "Massima", "coolingW": float(cooling), "heatingW": float(heating),
                "airflowM3h": None, "noiseDbA": None,
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C.", "heatingConditions": "Acqua 45/40 °C; aria 20 °C.",
                "noiseConditions": "Rumore non pubblicato.",
            }],
            "sourceMetadata": meta,
        })

# Innova Ducto Multi e Ducto Multi THIN: schede tecniche del catalogo Ducto 2026
# (PDF pp. 26-27). Il produttore pubblica solo impianti a 2 tubi: nessuna taglia
# a 4 tubi compare nel catalogo né nelle pagine prodotto.
ducto_reader = PdfReader(source_file("innova-ducto-2026", "Innova"))
ducto_perf = ducto_reader.pages[25].extract_text()
ducto_tech = ducto_reader.pages[26].extract_text()


def ducto_row(text, label, occurrence=0):
    line = [l for l in text.splitlines() if l.startswith(label)][occurrence]
    values = re.findall(r"\d+(?:\.\d{3})*(?:,\d+)?", line[len(label):])
    if len(values) != 8:
        raise ValueError(f"Riga Ducto incompleta: {label}, {values}")
    # Numeri italiani: punto per le migliaia, virgola per i decimali.
    return [float(v.replace(".", "").replace(",", ".")) for v in values]


ducto_flow = ducto_row(ducto_perf, "Portata aria massima", 0)
ducto_zone_flow = ducto_row(ducto_perf, "Portata aria massima", 1)
ducto_heat = ducto_row(ducto_perf, "Potenza resa totale kW", 0)
ducto_zone_heat = ducto_row(ducto_perf, "Potenza resa totale kW", 1)
ducto_cool = ducto_row(ducto_perf, "Potenza resa totale kW", 2)
ducto_zone_cool = ducto_row(ducto_perf, "Potenza resa totale kW", 3)
ducto_noise = ducto_row(ducto_perf, "Pressione sonora media a 1 m Lp dB(A)")
ducto_fans = ducto_row(ducto_perf, "Numero Nr.", 0)
ducto_width = ducto_row(ducto_tech, "Larghezza mm")
ducto_depth = ducto_row(ducto_tech, "Lunghezza mm")
ducto_height = ducto_row(ducto_tech, "Altezza mm")
ducto_return = [
    int(v)
    for v in re.findall(
        r"\d+", [l for l in ducto_tech.splitlines() if l.startswith("Attacco aria ripresa")][0].split("mm", 1)[1]
    )
]

# Ingombri e ventilatori ripetuti identici nelle pagine prodotto ufficiali.
assert ducto_width == [790, 990, 1190, 1440] * 2, "Larghezze Ducto Multi cambiate"
assert ducto_depth == [695] * 4 + [575] * 4, "Lunghezze Ducto Multi cambiate"
assert ducto_height == [240] * 4 + [185] * 4, "Altezze Ducto Multi cambiate"
assert ducto_fans == [2, 3, 4, 5] * 2, "Ventilatori Ducto Multi cambiati"
assert ducto_return == [630, 150, 830, 150, 1030, 150, 1320, 150, 630, 100, 830, 100, 1030, 100, 1320, 100], "Riprese Ducto Multi cambiate"
assert all(a < b for a, b in zip(ducto_zone_flow, ducto_flow))
assert all(a < b for a, b in zip(ducto_zone_heat, ducto_heat))
assert all(a < b for a, b in zip(ducto_zone_cool, ducto_cool))

# Ingombro con la piastra di mandata multizona di serie (catalogo P.17).
ducto_plate_width = [930, 1130, 1330, 1620, 913, 1113, 1313, 1603]
ducto_plate_depth = [735] * 4 + [610] * 4
ducto_meta = metadata("innova-ducto-2026", "Innova", 26)
ducto_photos = {
    "Ducto Multi": acquired_photo("innova-ducto-multi", f"{SITE}/3787/ducto_multi.640x0.jpg",
                                  "Innova Ducto Multi, immagine ufficiale della famiglia"),
    "Ducto Multi THIN": acquired_photo("innova-ducto-multi-thin", f"{SITE}/5340/ducto_multi_thin.640x0.jpg",
                                       "Innova Ducto Multi THIN, immagine ufficiale della famiglia"),
}
for i, family in enumerate(["Ducto Multi"] * 4 + ["Ducto Multi THIN"] * 4):
    thin = family.endswith("THIN")
    size = [600, 800, 1000, 1200][i % 4]
    fans = int(ducto_fans[i])
    products.append({
        "id": f"innova-ducto-multi{'-thin' if thin else ''}-fnc-{size}",
        "manufacturer": "Innova", "family": family,
        "model": f"FNC+ {'THIN ' if thin else ''}{size}", "pipes": "2",
        "widthMm": ducto_width[i], "heightMm": ducto_height[i], "depthMm": ducto_depth[i],
        "mountings": ["wall", "ceiling"],
        "dimensionNote": f"Ingombro unità {ducto_width[i]:g}×{ducto_height[i]:g}×{ducto_depth[i]:g} mm (L×H×P); "
                         f"con la piastra di mandata multizona di serie {ducto_plate_width[i]:g}×{ducto_height[i]:g}×{ducto_plate_depth[i]:g} mm "
                         "da catalogo P.17. Installazione solo orizzontale, in parete o a controsoffitto.",
        "features": [
            f"Canalizzabile multizona: {fans} ventilatori EC brushless, {fans} zone indipendenti",
            "Ventilatori a portata costante al variare delle perdite di carico",
            "Prevalenza utile 100 Pa",
            "Bacinella condensa per installazione orizzontale",
            'Attacchi idraulici 3/4" EK',
            f"Attacchi aria: {fans} mandate DN 160 maschio, ripresa "
            f"{ducto_return[2 * i]}×{ducto_return[2 * i + 1]} mm; scarico condensa 19 mm",
        ],
        "productPhoto": ducto_photos[family],
        "operatingPoints": [{
            "label": "Massima · unità intera",
            "coolingW": round(ducto_cool[i] * 1000), "heatingW": round(ducto_heat[i] * 1000),
            "airflowM3h": ducto_flow[i], "noiseDbA": ducto_noise[i],
            "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima (regolamento EU 2016/2281).",
            "heatingConditions": "Acqua 45/40 °C; aria 20 °C; velocità massima (regolamento EU 2016/2281).",
            "noiseConditions": "Pressione sonora media a 1 m (UNI EN 3741 e UNI EN 3744); la scheda pubblica anche "
                               "Lp a 3 m e le potenze sonore Lw. Non è potenza sonora.",
        }, {
            "label": "Singola zona · massima",
            "coolingW": round(ducto_zone_cool[i] * 1000), "heatingW": round(ducto_zone_heat[i] * 1000),
            "airflowM3h": ducto_zone_flow[i], "noiseDbA": None,
            "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; una sola zona attiva (regolamento EU 2016/2281).",
            "heatingConditions": "Acqua 45/40 °C; aria 20 °C; una sola zona attiva (regolamento EU 2016/2281).",
            "noiseConditions": "Rumore della singola zona non pubblicato: la scheda dichiara i livelli dell'unità intera.",
        }],
        "sourceMetadata": ducto_meta,
    })

if not update_aermec_p:
    # Modelli pubblicati dai cataloghi correnti ma non ancora in catalogo.
    # Blocco additivo: le voci già presenti non vengono ricalcolate né modificate.

    # Innova OSMO SL / RS, catalogo OSMO 2026 (scheda tecnica P.32, dati sonori P.33).
    osmo_reader = PdfReader(source_file("innova-osmo-2026", "Innova"))
    osmo_tech = osmo_reader.pages[33].extract_text()
    osmo_sound = osmo_reader.pages[34].extract_text()


    def osmo_row(text, label, unit, count=10):
        line = next(line for line in text.splitlines() if line.startswith(label))
        values = [float(value.replace(",", ".")) for value in re.findall(r"\d+(?:[.,]\d+)?", line.split(unit, 1)[-1])]
        if len(values) != count:
            raise ValueError(f"Riga OSMO incompleta: {label}, {values}")
        return values


    osmo_cooling = osmo_row(osmo_tech, "Resa totale in raffreddamento", "kW")
    osmo_heating = osmo_row(osmo_tech, "Resa in riscaldamento", "kW")
    osmo_flow = osmo_row(osmo_tech, "Portata aria massima", "m3/h")
    osmo_noise = osmo_row(osmo_sound, "Pressione sonora alla massima portata aria", "dB(A)")
    osmo_sizes = [200, 400, 600, 800, 1000]
    osmo_widths = [680, 880, 1080, 1280, 1480]
    osmo_photo = embedded_photo_jpeg("innova-osmo-sl-family", "innova-osmo-2026", 21, "Im0.jpg",
                                     "Innova OSMO SL, immagine ufficiale della famiglia")
    osmo_rs_photo = acquired_photo("innova-osmo-rs", "https://www.innova.it/site/assets/files/5112/sl.640x0.jpg",
                                  "Innova OSMO RS, immagine ufficiale della famiglia")
    osmo_meta = metadata("innova-osmo-2026", "Innova", 32)
    osmo_meta["documentRevision"] = "Catalogo OSMO 2026, file 261023165919"
    for family, prefix, mountings, depth, photo in [
        ("OSMO SL", "SL", ["wall", "ceiling"], 129, osmo_photo),
        ("OSMO RS", "RS", ["wall"], 129, osmo_rs_photo),
    ]:
        for i, size in enumerate(osmo_sizes):
            products.append({
                "id": f"innova-osmo-{prefix.lower()}-{size}-2t",
                "manufacturer": "Innova", "family": family, "model": f"{prefix} {size}", "pipes": "2",
                "widthMm": osmo_widths[i], "heightMm": 580, "depthMm": depth,
                "mountings": mountings,
                "dimensionNote": ("Ingombro verticale 680–1480 × 580 × 119 mm; la posa orizzontale a soffitto "
                                  "ha profondità 129 mm. Rappresentato 129 mm per la posa a soffitto."
                                  if family == "OSMO SL" else
                                  "Ingombro verticale 680–1480 × 580 × 129 mm; versione solo verticale."),
                "features": ["Motore DC inverter", "Modulazione continua della ventilazione",
                             "Pannello frontale riscaldato" if family == "OSMO RS" else "Mobile metallico a vista"],
                "productPhoto": photo,
                "operatingPoints": [{
                    "label": "Massima · 0 Pa",
                    "coolingW": round(osmo_cooling[i] * 1000), "heatingW": round(osmo_heating[i] * 1000),
                    "airflowM3h": osmo_flow[i], "noiseDbA": osmo_noise[i],
                    "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                    "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                    "noiseConditions": "Pressione sonora alla massima portata; distanza 1 m, ISO 7779. Non è potenza sonora.",
                }],
                "sourceMetadata": osmo_meta,
            })

    # Innova FÄRNA, catalogo FÄRNA 2026 (scheda tecnica P.29).
    farna_tech = PdfReader(source_file("innova-farna-2026", "Innova")).pages[30].extract_text()


    def farna_row(label, unit, count=2):
        line = next(line for line in farna_tech.splitlines() if line.startswith(label))
        values = [float(value.replace(",", ".")) for value in re.findall(r"\d+(?:[.,]\d+)?", line.split(unit, 1)[-1])]
        if len(values) != count:
            raise ValueError(f"Riga FÄRNA incompleta: {label}, {values}")
        return values


    farna_cooling = farna_row("Resa totale in raffreddamento", "kW")
    farna_heating = farna_row("Resa in riscaldamento", "kW")
    farna_flow = farna_row("Portata aria massima", "m3/h")
    farna_noise = farna_row("Pressione sonora alla massima portata aria", "dB(A)")
    farna_photo = acquired_photo("innova-farna", "https://www.innova.it/site/assets/files/5205/small_e_big.640x0.jpg",
                                 "Innova FÄRNA, immagine ufficiale della famiglia")
    farna_meta = metadata("innova-farna-2026", "Innova", 29)
    farna_meta["documentRevision"] = "Catalogo FÄRNA 2026, file 261023171147"
    for i, (model, width, height) in enumerate([("SMALL", 650, 440), ("BIG", 793, 540)]):
        products.append({
            "id": f"innova-farna-{model.lower()}-2t",
            "manufacturer": "Innova", "family": "FÄRNA", "model": model, "pipes": "2",
            "widthMm": width, "heightMm": height, "depthMm": 131,
            "mountings": ["wall"],
            "dimensionNote": "Ingombro verticale a parete dalla scheda tecnica; accessori di posa da verificare.",
            "features": ["Motore DC inverter", "Modulazione continua della ventilazione", "Mobile metallico a vista"],
            "productPhoto": farna_photo,
            "operatingPoints": [{
                "label": "Massima · 0 Pa",
                "coolingW": round(farna_cooling[i] * 1000), "heatingW": round(farna_heating[i] * 1000),
                "airflowM3h": farna_flow[i], "noiseDbA": farna_noise[i],
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.; velocità massima, prevalenza utile 0 Pa (EN 1397).",
                "noiseConditions": "Pressione sonora alla massima portata; distanza 1 m. Non è potenza sonora.",
            }],
            "sourceMetadata": farna_meta,
        })

    # Innova DUCTO e DUCTO THIN, catalogo DUCTO 2026 (dimensioni P.15, prestazioni P.14).
    ducto_std_perf = ducto_reader.pages[15].extract_text()
    ducto_std_dims = ducto_reader.pages[16].extract_text()


    def ducto_std_row(text, label, occurrence=0, count=10):
        line = [line for line in text.splitlines() if line.startswith(label)][occurrence]
        values = re.findall(r"\d+(?:\.\d{3})*(?:,\d+)?", line[len(label):])
        if len(values) != count:
            raise ValueError(f"Riga DUCTO incompleta: {label}, {values}")
        # Numeri italiani: punto per le migliaia, virgola per i decimali.
        return [float(value.replace(".", "").replace(",", ".")) for value in values]


    ducto_std_width = ducto_std_row(ducto_std_dims, "Larghezza mm")
    ducto_std_depth = ducto_std_row(ducto_std_dims, "Lunghezza mm")
    ducto_std_height = ducto_std_row(ducto_std_dims, "Altezza mm")
    ducto_std_heat = ducto_std_row(ducto_std_perf, "Potenza resa totale kW", 0)
    ducto_std_cool = ducto_std_row(ducto_std_perf, "Potenza resa totale kW", 1)
    ducto_std_flow = ducto_std_row(ducto_std_perf, "Portata aria massima")
    ducto_std_noise = ducto_std_row(ducto_std_perf, "Pressione sonora media a 1 m Lp dB(A)")
    assert ducto_std_width == [590, 790, 990, 1190, 1440] * 2, "Larghezze DUCTO cambiate"
    assert ducto_std_depth == [695] * 5 + [575] * 5, "Lunghezze DUCTO cambiate"
    assert ducto_std_height == [240] * 5 + [185] * 5, "Altezze DUCTO cambiate"
    ducto_std_photo = embedded_photo_jpeg("innova-ducto-standard", "innova-ducto-2026", 10, "Im0.jpg",
                                          "Innova DUCTO e DUCTO THIN, immagine ufficiale della famiglia")
    ducto_std_meta = metadata("innova-ducto-2026", "Innova", 14)
    for i, family in enumerate(["Ducto"] * 5 + ["Ducto THIN"] * 5):
        thin = family.endswith("THIN")
        size = [400, 600, 800, 1000, 1200][i % 5]
        products.append({
            "id": f"innova-ducto{'-thin' if thin else ''}-fnc-{size}",
            "manufacturer": "Innova", "family": family,
            "model": f"FNC{' THIN' if thin else ''} {size}", "pipes": "2",
            "widthMm": ducto_std_width[i], "heightMm": ducto_std_height[i], "depthMm": ducto_std_depth[i],
            "mountings": ["wall", "ceiling"],
            "dimensionNote": f"Ingombro unità {ducto_std_width[i]:g}×{ducto_std_height[i]:g}×{ducto_std_depth[i]:g} mm "
                             "(L×H×P); installazione verticale o orizzontale, prevalenza utile pubblicata per taglia.",
            "features": ["Canalizzabile", "Ventilatore EC Brushless centrifugo a pale avanti",
                         "Installazione verticale e orizzontale", 'Attacchi idraulici 3/4" EK',
                         "Scarico condensa 19/22 mm"],
            "productPhoto": ducto_std_photo,
            "operatingPoints": [{
                "label": "Massima · prevalenza utile pubblicata",
                "coolingW": round(ducto_std_cool[i] * 1000), "heatingW": round(ducto_std_heat[i] * 1000),
                "airflowM3h": ducto_std_flow[i], "noiseDbA": ducto_std_noise[i],
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima (regolamento EU 2016/2281).",
                "heatingConditions": "Acqua 45/40 °C; aria 20 °C; velocità massima (regolamento EU 2016/2281).",
                "noiseConditions": "Pressione sonora media a 1 m (UNI EN 3741 e UNI EN 3744). Non è potenza sonora.",
            }],
            "sourceMetadata": ducto_std_meta,
        })

    # Aermec FCZ a 4 tubi: 10 modelli con prestazioni pubblicate (FCZ_I_UN50_16, p. 15),
    # assenti dal catalogo corrente. Le quote del corpo sono quelle della tabella A/B/C.
    aermec_four = json.loads((SOURCE / "aermec-fcz.pages.json").read_text(encoding="utf8"))[14]


    def aermec_four_row(label, unit=None, count=30):
        line = next(line for line in aermec_four.splitlines() if line.startswith(label))
        rest = line[len(label):]
        if unit:
            rest = rest.split(unit, 1)[-1]
        # Il PDF unisce due celle a 900/1000: 1120 m³/h e 1300 m³/h.
        values = [float(value.replace(",", ".")) for value in
                  re.findall(r"\d+(?:,\d+)?", rest.replace("11201300", "1120 1300"))]
        if len(values) != count:
            raise ValueError(f"Riga FCZ 4 tubi incompleta: {label}, {len(values)}")
        return values


    aermec_four_models = ["FCZ101", "FCZ201", "FCZ301", "FCZ401", "FCZ501",
                          "FCZ601", "FCZ701", "FCZ801", "FCZ901", "FCZ1001"]
    aermec_four_cool = aermec_four_row("Potenza frigorifera kW")
    aermec_four_heat = aermec_four_row("Potenza termica kW")
    aermec_four_flow = aermec_four_row("Portata aria", "/h")
    aermec_four_noise = aermec_four_row("Livello di pressione sonora")
    aermec_four_photo = existing_photo("aermec-fcz.png", "aermec-fcz",
                                        "Aermec FCZ, versioni a vista nella scheda ufficiale")
    for i, model in enumerate(aermec_four_models):
        base = int(model[3:-1] + "0")
        width = 640 if base <= 150 else 750 if base <= 250 else 980 if base <= 350 else 1200 if base <= 550 else 1320
        height = 591 if base >= 900 else 486
        products.append({
            "id": f"aermec-{model.lower()}", "manufacturer": "Aermec", "family": "FCZ",
            "model": model, "pipes": "4", "widthMm": width, "heightMm": height, "depthMm": 220,
            "mountings": ["wall", "ceiling"],
            "dimensionNote": "Ingombro versione a vista; allestimento, piedini e accessori da specificare.",
            "features": ["Ventilatore centrifugo", "Tre velocità distinte", "Doppia batteria (4 tubi)",
                         "Compatibile con sistema VMF (accessorio)", "Controllo T-touch opzionale"],
            "productPhoto": aermec_four_photo,
            "operatingPoints": [{
                "label": label, "coolingW": round(aermec_four_cool[i * 3 + j] * 1000),
                "heatingW": round(aermec_four_heat[i * 3 + j] * 1000),
                "airflowM3h": aermec_four_flow[i * 3 + j], "noiseDbA": aermec_four_noise[i * 3 + j],
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.",
                "heatingConditions": "Acqua 65/55 °C; aria 20 °C b.s.",
                "noiseConditions": "Pressione sonora pubblicata; metodo UNI EN 16583:15, condizioni della scheda.",
            } for j, label in enumerate(["Bassa", "Media", "Alta"])],
            "sourceMetadata": metadata("aermec-fcz", "Aermec", 15),
        })

    # Olimpia Splendid Bi2 Air, taglie 1100/1400/1600 (catalogo gennaio 2026, p. 14).
    olimpia_large = olimpia_pages[13]


    def olimpia_large_row(label, unit, count=9):
        line = next(line for line in olimpia_large.splitlines() if line.startswith(label))
        values = [float(value.replace(",", ".")) for value in re.findall(r"\d+(?:[.,]\d+)?", line.split(unit, 1)[-1])]
        if len(values) != count:
            raise ValueError(f"Riga Olimpia 1100-1600 incompleta: {label}, {values}")
        return values


    olimpia_large_cool = olimpia_large_row("Potenza resa totale in raffreddamento", "kW")
    olimpia_large_heat = olimpia_large_row("Potenza resa totale in riscaldamento a20/15 - w45/40", "kW")
    olimpia_large_noise = olimpia_large_row("Pressione sonora Lp (A)", "dB(A)")
    olimpia_large_flow = olimpia_large_row("Portata d", "m3/h")
    olimpia_large_photo = existing_photo("olimpia-bi2-air.png", "olimpia-bi2",
                                         "Olimpia Splendid Bi2 Air, immagine ufficiale della famiglia")
    for i, (size, width) in enumerate([(1100, 1345), (1400, 1345), (1600, 1415)]):
        products.append({
            "id": f"olimpia-bi2-air-{size}", "manufacturer": "Olimpia Splendid", "family": "Bi2 Air",
            "model": f"SL AIR {size} DC TR", "pipes": "2", "widthMm": width, "heightMm": 599, "depthMm": 179,
            "mountings": ["wall", "ceiling"],
            "dimensionNote": "La scheda riporta profondità 179 mm (SL) e 200 mm (SLR): rappresentato 179 mm "
                             "per la versione SL. Verificare allestimento prima della posa.",
            "features": ["Motore DC brushless", "Controllo touch a bordo", "Telecomando di serie", "Multiset Control"],
            "productPhoto": olimpia_large_photo,
            "operatingPoints": [{
                "label": label, "coolingW": round(olimpia_large_cool[i * 3 + j] * 1000),
                "heatingW": round(olimpia_large_heat[i * 3 + j] * 1000),
                "airflowM3h": olimpia_large_flow[i * 3 + j], "noiseDbA": olimpia_large_noise[i * 3 + j],
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.",
                "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.",
                "noiseConditions": "Pressione sonora: ambiente 100 m³, riverbero 0,5 s, 1/4 sfera, distanza 3 m.",
            } for j, label in enumerate(["Bassa", "Media", "Alta"])],
            "sourceMetadata": metadata("olimpia-bi2", "Olimpia Splendid", 14),
        })

    # Innova Filoterra: terminale da incasso a pavimento con griglia calpestabile
    # (catalogo FILOTERRA 2026, scheda tecnica PDF p. 20 = catalogo P.18).
    # Il produttore non pubblica una resa di riscaldamento a 50 °C: non si deduce.
    filoterra_text = PdfReader(source_file("innova-filoterra-2026", "Innova")).pages[19].extract_text()
    filoterra_photo = acquired_photo("innova-filoterra", "https://www.innova.it/site/assets/files/1382/famiglia-filoterra.640x0.jpg",
                                     "Innova Filoterra, immagine ufficiale della famiglia")
    filoterra_meta = metadata("innova-filoterra-2026", "Innova", 20)
    for size, length, cooling, heating, airflow, noise in (
        (400, 895.5, 1210, 1510, 228, 40),
        (600, 1095.5, 1620, 2030, 331, 41),
        (800, 1295.5, 2120, 2620, 440, 42),
    ):
        published = [f"{length:g}".replace(".", ","), f"{cooling / 1000:.2f}".replace(".", ","),
                     f"{heating / 1000:.2f}".replace(".", ","), str(airflow)]
        if not all(value in filoterra_text for value in published):
            raise ValueError(f"Filoterra: riga di catalogo cambiata per SLF {size}")
        products.append({
            "id": f"innova-filoterra-slf-{size}", "manufacturer": "Innova", "family": "Filoterra",
            "model": f"SLF {size}", "pipes": "2",
            "widthMm": length, "heightMm": 190, "depthMm": 431,
            "mountings": ["floor"],
            "dimensionNote": f"Unità {length:g}×190×431 mm (L×H×P) da incassare a pavimento: 190 mm di altezza "
                             "e 431 mm di profondità nel massetto. Griglia di copertura calpestabile e cassaforma "
                             "ad incasso sono accessori dedicati della stessa grandezza.",
            "features": ["Incasso a pavimento", "Griglia di copertura calpestabile removibile",
                         "Cassaforma per installazione ad incasso", "Deflettore fisso di mandata",
                         'Attacchi idraulici Eurokonus 3/4"', "Scarico condensa"],
            "productPhoto": filoterra_photo,
            "operatingPoints": [{
                "label": "Massima · 0 Pa",
                "coolingW": float(cooling), "heatingW": float(heating),
                "airflowM3h": float(airflow), "noiseDbA": float(noise),
                "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.; velocità massima, "
                                     "prevalenza utile 0 Pa (EN 1397).",
                "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.; velocità massima, "
                                     "prevalenza utile 0 Pa (EN 1397).",
                "noiseConditions": "Pressione sonora alla massima portata aria; la scheda pubblica anche la "
                                   "potenza sonora (EN 16583). Non è potenza sonora.",
            }],
            "sourceMetadata": filoterra_meta,
        })

    # Olimpia Splendid Bi2 SLR (pannello radiante): le rese sono quelle della
    # versione SL, pubblicate nella stessa tabella (catalogo gennaio 2026,
    # PDF pp. 12, 14 e 20 = pagine 151, 153 e 159). SLR non è compatibile con il
    # kit di posa a soffitto: parete bassa o pavimento. Una voce per taglia (TR),
    # come per Bi2 Air e Bi2 Smart S1.
    def slr_row(text, label, count):
        line = next(line for line in text.splitlines() if line.startswith(label))
        unit = "dB(A)" if "dB(A)" in line else "m3/h" if "m3/h" in line else "kW"
        values = [float(value.replace(",", ".")) for value in
                  re.findall(r"(?<!\w)\d+(?:[.,]\d+)?", line.split(unit, 1)[-1])]
        if len(values) != count * 3:
            raise ValueError(f"Riga Bi2 SLR incompleta: {label}, {values}")
        return values

    # Rese di punta dichiarate (velocità Alta), controllo di deriva del PDF.
    slr_maxima = {
        12: ([820, 1740, 2540, 3290], [160, 320, 460, 575]),
        14: ([3850, 4450, 4850], [765, 765, 820]),
        20: ([820, 1740, 2540, 3290], [160, 320, 460, 575]),
    }
    # Resa statica del pannello radiante a 50 °C e 70 °C: non è un punto EN 1397
    # della batteria, quindi va in nota e non fra i punti di funzionamento.
    slr_panel = {200: (370, 590), 400: (420, 710), 600: (500, 840), 800: (620, 1040),
                 1100: (450, 800), 1400: (450, 800), 1600: (500, 900)}
    for page_number, family, prefix, suffix, sizes, widths, height, depth, published_depth in (
        (12, "Bi2 SLR Air", "SLR AIR", "DC TR", [200, 400, 600, 800], [695, 895, 1095, 1295], 599, 150, "129/150"),
        (14, "Bi2 SLR Air", "SLR AIR", "DC TR", [1100, 1400, 1600], [1345, 1345, 1415], 599, 200, "179/200"),
        (20, "Bi2 SLR SMART S1", "SLR SMART S1", "B DC", [200, 400, 600, 800], [759, 959, 1159, 1359], 579, 150, "129/150"),
    ):
        text = olimpia_pages[page_number - 1]
        cooling = slr_row(text, "Potenza resa totale in raffreddamento", len(sizes))
        heating = slr_row(text, "Potenza resa totale in riscaldamento a20/15 - w45/40", len(sizes))
        noise = slr_row(text, "Pressione sonora", len(sizes))
        airflow = slr_row(text, "Portata d’aria", len(sizes))
        expected_cooling, expected_airflow = slr_maxima[page_number]
        if [round(value * 1000) for value in cooling[2::3]] != expected_cooling or \
                [round(value) for value in airflow[2::3]] != expected_airflow:
            raise ValueError(f"Bi2 SLR: rese di punta cambiate a pagina {page_number}")
        for i, size in enumerate(sizes):
            static_50, static_70 = slr_panel[size]
            points = []
            for j, label in enumerate(["Bassa", "Media", "Alta"]):
                index = i * 3 + j
                points.append({
                    "label": label, "coolingW": round(cooling[index] * 1000),
                    "heatingW": round(heating[index] * 1000),
                    "airflowM3h": airflow[index], "noiseDbA": noise[index],
                    "coolingConditions": "Acqua 7/12 °C; aria 27 °C b.s. / 19 °C b.u.",
                    "heatingConditions": "Acqua 45/40 °C; aria 20 °C b.s. / 15 °C b.u.",
                    "noiseConditions": "Pressione sonora: ambiente 100 m³, riverbero 0,5 s, "
                                       "installazione a pavimento/soffitto, 1/4 sfera a 3 m.",
                })
            products.append({
                "id": f"olimpia-bi2-slr-{'smart-s1' if 'SMART' in family else 'air'}-{size}",
                "manufacturer": "Olimpia Splendid", "family": family,
                "model": f"{prefix} {size} {suffix}", "pipes": "2",
                "widthMm": widths[i], "heightMm": height, "depthMm": depth,
                "mountings": ["wall", "floor"],
                "dimensionNote": f"Corpo {widths[i]}×{height}×{depth} mm: la scheda riporta profondità "
                                 f"{published_depth} mm e si rappresenta l'ingombro cautelativo. Pannello radiante: "
                                 f"resa statica {static_50} W a 50 °C e {static_70} W a 70 °C, fuori dai punti "
                                 "EN 1397 della batteria e non sommata alla resa dell'aria.",
                "features": ["Motore DC brushless", "Pannello frontale radiante",
                             "Controllo touch a bordo", "Telecomando di serie",
                             "Design total flat" if "SMART" in family else "Multiset Control",
                             "Stesse rese della versione SL"],
                "productPhoto": None,
                "operatingPoints": points,
                "sourceMetadata": metadata("olimpia-bi2", "Olimpia Splendid", page_number),
            })

data = {"products": products, "controls": controls}
version = "fan-coils-" + hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
dest = ROOT / "catalog-data/generated/fan-coils.json"
history = dest.with_name("fan-coils-history.json")
old = json.loads(dest.read_text(encoding="utf8")) if dest.exists() else None
versions = json.loads(history.read_text(encoding="utf8")) if history.exists() else {}
if old and old["version"] != version: versions[old["version"]] = old
history.write_text(json.dumps(versions, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
dest.write_text(json.dumps({"version": version, **data}, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
print(json.dumps({"version": version, "products": len(products), "controls": len(controls)}))
