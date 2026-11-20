"""Scaldasalviette idronici Cordivari (prodotti completi a misura fissa) dalle schede tecniche di cordivari_towel_specs.py.

Una riga di tabella = un prodotto. Resa, peso e acqua sono quelli dell'intero radiatore stampati nella scheda;
nessuna riga viene interpolata. Una tabella che non si legge in modo coerente viene scartata e riportata.
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cordivari_towel_specs import SPECS
from cordivari_towel_tables import blocks, rows_of


def materials(first_page):
    """(collettore, tubo) dalla voce MATERIALI: [(tipo, dimensioni)], tipo 'ø' o 'rett'."""
    text = re.sub(r"\s+", " ", first_page)
    found = {}
    for key, label in (("collector", r"Collettori verticali"), ("body", r"(?:Doppia fila di )?[Cc]orpi radianti orizzontali(?: curvi)?")):
        match = re.search(label + r"[^•]*?(?:(?:ø|Ø) ?(\d+)|(\d+)x(\d+)) mm", text)
        if not match:
            return None
        found[key] = ("ø", int(match[1])) if match[1] else ("rett", int(match[2]), int(match[3]))
    found["double"] = "Doppia fila" in text
    return found


def depth_of(mats, name):
    """Profondita' dedotta dai profili: la scheda non riporta una quota di profondita'."""
    collector, body = mats["collector"], mats["body"]
    if collector == ("rett", 30, 40):
        return 45, "collettori semiovali 30×40 mm come la Lisa 22 già in catalogo (profondità 45 mm)"
    size = lambda v: v[1] if v[0] == "ø" else max(v[1:])
    thickness = lambda v: v[1] if v[0] == "ø" else min(v[1:])
    depth = max(size(collector), thickness(body))
    return depth, f"collettore {size(collector)} mm, tubi {thickness(body)} mm"


def connections(page):
    match = re.search(r"n° (\d+) da ([\d/]+)” G - (\d+) da ([\d/]+)” G", page)
    return f'{match[1]} × {match[2]}" G + {match[3]} × {match[4]}" G' if match else None


def import_towel(products, base, pages, numbers):
    rejected, added = [], 0
    known = {p["id"] for p in products}
    for spec in SPECS:
        name = spec["name"]
        source_pages = pages(name)
        first = source_pages[0]
        pressure = re.search(r"Pressione max: (\d+) bar", first)
        temperature = re.search(r"Temperatura massima d.esercizio: (\d+)\s?°C", first)
        mats = materials(first)
        if not (pressure and mats):
            rejected.append((name, "pressione o materiali non leggibili"))
            continue
        try:
            tables = [(b, *rows_of(b, name)) for b in blocks("\n".join(source_pages))]
            tables = [(b, rows) for b, rows, _ in tables if rows]
        except AssertionError as error:
            rejected.append((name, f"tabella incoerente: {str(error)[:120]}"))
            continue
        if len(tables) != len(spec["families"]):
            rejected.append((name, f"{len(tables)} tabelle per {len(spec['families'])} famiglie"))
            continue
        depth, depth_note = depth_of(mats, name)
        for family, (_, rows) in zip(spec["families"], tables):
            for row in rows:
                code = row["codes"][0]
                page = next(i for i, text in enumerate(source_pages, 1) if code in text)
                item = base(name, family, page)
                item.update(
                    id=f"{name}-{code}", model=f"{family} {row['height']}×{row['width']}" + (" bianco R01" if spec["finish"] == "bianco R01" else ""), code=code,
                    geometryAccuracy="schematic",
                    geometryNote=f"La scheda non riporta la profondità: stimata dai profili ({depth_note}). Quote di ingombro non verificate sul disegno.",
                    heightMm=row["height"], pitchMm=row["width"], interaxisMm=row["interaxis"], depthMm=depth,
                    weightKg=row["weight"], waterContentL=row["water"], elementOutputW=row["q50"],
                    elementOutput30W=row["q30"], exponentN=row["n"], maxPressureBar=int(pressure[1]),
                    maxTemperatureC=int(temperature[1]) if temperature else None, connections=connections(first))
                item["widthNote"] += f" Codici in scheda: {', '.join(row['codes'])}."
                assert item["id"] not in known, item["id"]
                known.add(item["id"])
                products.append(item)
                added += 1
    return rejected, added


# Famiglie la cui scheda ammette la tabella colori completa / solo R01 e R02: usano i campioni delle famiglie già in catalogo.
PAINTED = ["Alessandra CL 50", "Alessandra CL 70", "Laura CL 22", "Fabiana", "Federica", "Gloria 22 Plus", "Katia VXn Plus", "Lucy 18 Plus", "Lucy 25 Plus"]
WHITES = ["Lisa 25", "Lisa 22 Curvo", "Lisa 25 Curvo"]


def register_finishes(path):
    """Abbina le nuove famiglie verniciate ai campioni colore esistenti (Belen, Roberta e i metalli restano senza scelta colore)."""
    import json
    catalog = json.loads(path.read_text(encoding="utf8"))
    for family_id, names in (("cordivari-claudia", PAINTED), ("cordivari-lisa22", WHITES)):
        family = next(f for f in catalog["families"] if f["id"] == family_id)
        family["aliases"] += [n for n in names if n not in family["aliases"]]
    path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
