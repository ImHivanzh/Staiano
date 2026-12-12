"""Radiatori living Cordivari a lame (Alice, Doriana, Giada, Karin VX, Keira, Tamara, Rosy 70), semplici e Tandem.

Stessa struttura di scheda di Rosy (cordivari_rosy.py): dati per elemento a p.1, tabella di resa a p.2,
tabelle dettagliate a p.3-4. Le serie verticali sono a elementi (n x passo - offset); le orizzontali sono
prodotti completi (n tubi orizzontali, altezza = n x passo - offset). Ogni valore e' confrontato con la
tabella di resa pubblicata: le righe che non tornano, o i cui dati sono stati estratti fuori posto dal PDF,
non vengono importate ma restituite per la segnalazione. Nessuna interpolazione.
Passo e offset si ricavano dalla tabella di resa (L = n x passo - offset) e, per le verticali, si
confrontano con la formula "L = nr x passo" stampata in scheda.
"""
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cordivari_living_specs import LIVING
from cordivari_metal_finishes import register_metal_finishes

CODE = r"[A-Z]{2}\d{2}"
RUN = re.compile(r"\s*((?:[\d,]+\s*)+)")


def leading(text):
    """Valori numerici consecutivi a inizio riga (si ferma al primo testo o parentesi)."""
    found = RUN.match(text)
    out = []
    for token in found[1].split() if found else []:
        fused = re.fullmatch(r"(?:1,\d{4}){2,}", token)  # esponenti stampati senza spazio: tutti a 4 decimali
        if fused:
            out += [float(v.replace(",", ".")) for v in re.findall(r"1,\d{4}", token)]
            continue
        if not re.fullmatch(r"\d+(?:,\d+)?|,\d+", token):
            break  # valori fusi o malformati dall'estrazione del PDF: la riga non e' affidabile
        out.append(float(token.replace(",", ".")))
    return out


def values(lines, index, count):
    """Valori di una riga di tabella: dopo l'etichetta sulla stessa riga, altrimenti sulla successiva. None se mancano."""
    same = leading(re.sub(r"^[^\d]*(\[[^\]]*\])?", "", lines[index], count=1))
    if len(same) >= count:
        return same[:count]
    following = leading(lines[index + 1]) if index + 1 < len(lines) else []
    return following[:count] if len(following) >= count else None


def header(lines, index, label):
    """Valori di colonna dell'intestazione (anche sulla riga seguente); [] se non e' un'intestazione."""
    line = lines[index]
    start = line.find(label)  # puo' seguire sigle di allacciamento stampate sulla stessa riga (V09 V10 ...)
    if start < 0:
        return []
    rest = re.sub(r"^(?: *[LH] \[mm\])?", "", line[start + len(label):])
    found = leading(rest) or (leading(lines[index + 1]) if index + 1 < len(lines) else [])
    return [int(v) for v in found]


def material_depth(first_page, tandem):
    """Profondita' stimata dai profili (la scheda quota solo il disegno): collettore o tubo; doppia fila = collettore + tubo."""
    text = re.sub(r"\s+", " ", first_page)

    def size(label):
        match = re.search(label + r"[^•]*?(?:(?:ø|Ø) ?(\d+)|(\d+) ?x ?(\d+)) mm", text, re.I)
        if not match:
            raise AssertionError("materiali non leggibili")
        return (int(match[1]), int(match[1])) if match[1] else (max(int(match[2]), int(match[3])), min(int(match[2]), int(match[3])))

    collector = size(r"Collettori (?:orizzontali|verticali)")
    body = size(r"[Cc]orpi radianti (?:orizzontali|verticali)")
    if tandem:
        return collector[0] + body[1], f"doppia fila: collettore {collector[0]} mm + tubo {body[1]} mm"
    return max(collector[0], body[1]), f"collettore {collector[0]} mm, tubo {body[1]} mm"


# Quota di profondita' letta nel disegno laterale delle schede verticali (le cifre ruotate sono stampate al contrario: "56" = 65).
# La seconda fila dei Tandem aggiunge 30 mm (Rosy Tandem 55 -> 84, Keira Tandem e Rosy 70 Tandem 85). Non verificata sul disegno quotato.
DRAWING_DEPTH = {"alice-18": 55, "alice-22": 55, "alice-25": 65, "giada-18-inox-lucido": 55, "giada-18-inox-satinato": 55,
                 "karin-vx": 55, "keira": 55, "rosy-70": 55, "rosy-max": 55}
TANDEM_EXTRA = 30


def depth_of(spec, first_page):
    drawn = DRAWING_DEPTH.get(spec["key"].replace("-tandem", ""))
    if drawn is None:
        return material_depth(first_page, spec["tandem"])
    depth = drawn + (TANDEM_EXTRA if spec["tandem"] else 0)
    return depth, f"quota di profondità del disegno laterale {drawn} mm" + (f" + {TANDEM_EXTRA} mm per la seconda fila, come Rosy Tandem" if spec["tandem"] else "")


def fit(rows):
    """(passo, offset) con lunghezza = n x passo - offset, dalle righe (lunghezza, n) della tabella di resa."""
    steps = Counter()
    ordered = sorted(set(rows), key=lambda r: r[1])
    for (l1, n1), (l2, n2) in zip(ordered, ordered[1:]):
        if n2 > n1 and (l2 - l1) % (n2 - n1) == 0:
            steps[(l2 - l1) // (n2 - n1)] += 1
    pitch = steps.most_common(1)[0][0]
    offsets = Counter(pitch * n - length for length, n in rows)
    offset = offsets.most_common(1)[0][0]
    return pitch, offset


def overview(text, label):
    """({colonna: {n: W a 50 K}}, passo, offset) dalla tabella di resa p.2."""
    lines = text.splitlines()
    columns, rows, cells, extras = None, [], [], {}
    for index, line in enumerate(lines):
        found = header(lines, index, label)
        if found:
            columns = found
            continue
        tokens = line.split()
        if columns is None or len(tokens) < 3 or not all(re.fullmatch(r"\d+", t) for t in tokens[:2]):
            continue
        quoted = [t for t in tokens[2:] if re.fullmatch(r"\d+", t)]
        if len(quoted) >= len(columns):
            rows.append((int(tokens[0]), int(tokens[1])))
            cells.append((int(tokens[0]), int(tokens[1]), columns, quoted))
            exponent = next((float(t.replace(",", ".")) for t in tokens[2:] if re.fullmatch(r"1,\d{4}", t)), None)
            extras[(int(tokens[0]), int(tokens[1]))] = (int(quoted[len(columns)]) if len(quoted) > len(columns) else None, exponent)
    pitch, offset = fit(rows)
    table = {}
    for length, n, cols, quoted in cells:
        if pitch * n - length != offset:
            continue
        for column, value in zip(cols, quoted):
            table.setdefault(column, {})[n] = int(value)
    return table, pitch, offset, extras


def connections(page, fallback):
    match = re.search(r"n° (\d+) da ([\d/]+)” G - (\d+) da ([\d/]+)” G", page)
    return f'{match[1]} × {match[2]}" G + {match[3]} × {match[4]}" G' if match else fallback


def import_living(products, base, pages, numbers):
    rejected = []

    def vertical(spec, source):
        first, name, family = source[0], spec["name"], spec["family"]
        lines = first.splitlines()
        starts = [i for i, line in enumerate(lines) if len(header(lines, i, "Altezza H [mm]")) >= 2]
        table, pitch, offset, _ = overview(source[1], "Altezza H [mm]")
        formula = re.search(r"L = nr x (\d+)(?: *([+-]) *(\d+))?", first)
        if formula:
            assert (int(formula[1]), (-1 if formula[2] == "+" else 1) * int(formula[3] or 0)) == (pitch, offset), (name, formula[0], pitch, offset)
        pressure = re.search(r"Pressione max: (\d+) bar", source[1])
        depth, depth_note = depth_of(spec, first)
        per_height, steps = {}, Counter()
        for position, start in enumerate(starts):
            block = lines[start:starts[position + 1] if position + 1 < len(starts) else len(lines)]
            heights = header(block, 0, "Altezza H [mm]")
            labelled = lambda label: [i for i, l in enumerate(block) if l.startswith(label)]
            power = labelled("Pot. term. per elemento")
            one = lambda label: values(block, labelled(label)[0], len(heights)) if labelled(label) else None
            data = dict(
                q50=values(block, power[0], len(heights)) if len(power) > 0 else None,
                q30=values(block, power[1], len(heights)) if len(power) > 1 else None,
                weight=one("Peso a vuoto"), water=one("Contenuto d'acqua"),
                exponent=one("Esponente n"), interaxis=one("Interasse I"))
            for index, height in enumerate(heights):
                row = {key: (v[index] if v else None) for key, v in data.items()}
                if row["interaxis"]:
                    steps[height - int(row["interaxis"])] += 1
                per_height[height] = row
        assert steps and len(steps) == 1, (name, dict(steps))
        step = next(iter(steps))
        for height in sorted(set(table) - set(per_height)):
            rejected.append((name, f"H{height}", "altezza senza riga per elemento in scheda (intestazione assente nel PDF)"))
        for height, row in per_height.items():
            if any(row[k] is None for k in ("q50", "q30", "weight", "water", "exponent")) or not 1 < row["exponent"] < 1.5 or not 0 < row["q30"] < row["q50"]:
                rejected.append((name, f"H{height}", "valori per elemento mancanti o illeggibili nel PDF"))
                continue
            if height not in table:
                rejected.append((name, f"H{height}", "altezza assente dalla tabella di resa"))
                continue
            quoted = table[height]
            counts = sorted(quoted)
            bad = [n for n in counts if abs(quoted[n] - row["q50"] * n) > 0.03 * row["q50"] * n + 1.5]
            if bad:
                rejected.append((name, f"H{height}", "resa in tabella non coerente con la riga per elemento a n=" + ",".join(map(str, bad))))
                continue
            item = base(name, family, 1)
            item.update(id=f"cordivari-{spec['key']}-verticale-{height}", model=f"{family.replace(' verticale', '')} H{height}",
                        construction="sectional", visualShape="panel", heightMm=height,
                        interaxisMm=height - step, depthMm=depth, pitchMm=pitch, widthAdditionMm=-offset,
                        commercialElementCounts=counts, elementOutputW=row["q50"],
                        elementOutput30W=row["q30"], exponentN=row["exponent"],
                        waterContentL=row["water"], weightKg=row["weight"],
                        maxPressureBar=int(pressure[1]) if pressure else 8, maxTemperatureC=110,
                        connections=connections(source[1], spec["connections"]),
                        geometryAccuracy="schematic",
                        geometryNote=f"La scheda non riporta la profondità in tabella: stimata ({depth_note}).",
                        widthNote=f"L = elementi × {pitch} mm{f' − {offset}' if offset > 0 else f' + {-offset}' if offset < 0 else ''}. Elementi disponibili da {counts[0]} a {counts[-1]} (tabella di resa p.2). Interasse H−{step}; valvole escluse. Scheda p.1–2.")
            products.append(item)

    def horizontal(spec, source):
        first, name, family = source[0], spec["name"], spec["family"]
        lines = first.splitlines()
        starts = [i for i, line in enumerate(lines) if len(header(lines, i, "Larghezza")) >= 2]
        element = {}
        for position, start in enumerate(starts):
            block = lines[start:starts[position + 1] if position + 1 < len(starts) else len(lines)]
            columns = header(block, 0, "Larghezza")
            at = lambda label: next((i for i, l in enumerate(block) if l.startswith(label)), None)
            one = lambda label: values(block, at(label), len(columns)) if at(label) is not None else None
            weights, waters, inters = one("Peso a vuoto"), one("Contenuto"), one("Interasse I")
            if not (weights and waters and inters):
                continue
            for column, kg, litres, inter in zip(columns, weights, waters, inters):
                element[column] = (kg, litres, int(inter))
        assert element, name
        steps = Counter(width - inter for width, (_, _, inter) in element.items())
        assert len(steps) == 1, (name, dict(steps))
        step = next(iter(steps))
        table, pitch, offset, extras = overview(source[1], "Larghezza")
        pressure = re.search(r"Pressione max: (\d+) bar", source[1])
        depth, depth_note = depth_of(spec, first)
        pattern = r"(?:\d{1,2} )?(\d{3,4}) (1,\d{3,4}) ([\d,]+) (\d+) (\d+) (\d+) " + CODE + r" (\d\d) (\d{3}) H ?__ (?:__ |[A-Z]\d\d )?[A-Z]"
        rows, block_height = 0, None
        for page_number in range(2, len(source)):
            for line in source[page_number].splitlines():
                heading = re.fullmatch(r"H (\d+)(?: mm)?", line.strip())
                if heading:
                    block_height = int(heading[1])
                    continue
                match = re.fullmatch(pattern, line.strip())
                if not match or block_height is None:
                    continue
                rows += 1
                width_s, exponent_s, weight_s, w50_s, _w40, w30_s, code_n, code_s = match.groups()
                # il numero di elementi segue l'altezza del gruppo di righe: il codice stampato ha refusi (es. Alice 18 H 650 col codice di H 400)
                width, w50, w30 = int(width_s), int(w50_s), int(w30_s)
                height = block_height
                n = (height + offset) // pitch
                label = f"{height}×{width}"
                if (height + offset) % pitch:
                    rejected.append((name, label, "altezza non multipla del passo"))
                    continue
                if int(code_s) * 10 != width or width not in element:
                    rejected.append((name, label, "larghezza non coerente con il codice o senza dati per elemento"))
                    continue
                quoted = table.get(width, {}).get(n)
                if quoted is None or abs(quoted - w50) > 1:
                    rejected.append((name, label, f"tabella dettagliata {w50} W contro tabella di resa {quoted} W"))
                    continue
                per_kg, per_l, inter = element[width]
                kg = float(weight_s.replace(",", "."))
                weight_note = ""
                if abs(kg - per_kg * n) > per_kg * n * 0.06:
                    if abs(kg * 10 - per_kg * n) > per_kg * n * 0.06:
                        rejected.append((name, label, f"peso {kg} kg non coerente con {per_kg} kg × {n} elementi"))
                        continue
                    # cifra iniziale persa nell'estrazione del PDF (come Tamara Tandem): vale il peso per elemento × n
                    kg, weight_note = round(per_kg * n, 2), " Peso = valore per elemento × n (la scheda lo riporta troncato)."
                item = base(name, family, page_number + 1)
                item.update(id=f"cordivari-{spec['key']}-orizzontale-{width}x{height}", model=f"{family.replace(' orizzontale', '')} {height}×{width}",
                            construction="fixed", visualShape="panel", heightMm=height, pitchMm=width,
                            interaxisMm=inter, depthMm=depth, elementOutputW=w50, elementOutput30W=w30,
                            exponentN=float(exponent_s.replace(",", ".")), waterContentL=round(per_l * n, 3),
                            weightKg=kg, maxPressureBar=int(pressure[1]) if pressure else 8, maxTemperatureC=110,
                            connections=connections(source[1], spec["connections"]),
                            geometryAccuracy="schematic",
                            geometryNote=f"La scheda non riporta la profondità in tabella: stimata ({depth_note}).",
                            widthNote=f"Prodotto completo con {n} elementi orizzontali (H = {n} × {pitch} mm{f' − {offset}' if offset > 0 else f' + {-offset}' if offset < 0 else ''}), larghezza {width} mm. Resa e peso dell'intero radiatore; acqua = valore per elemento × {n}. Interasse L−{step}; valvole escluse. Tabelle p.3–4.{weight_note}")
                products.append(item)
        if rows:
            return
        # senza tabelle dettagliate (Rosy 70): resa e esponente per riga dalla tabella di resa p.2, peso e acqua per elemento × n
        made = 0
        for width in sorted(table):
            if width not in element:
                rejected.append((name, f"L{width}", "larghezza senza dati per elemento"))
                continue
            per_kg, per_l, inter = element[width]
            for n, w50 in sorted(table[width].items()):
                height = n * pitch - offset
                exponent = extras[(height, n)][1]
                if exponent is None:
                    rejected.append((name, f"{height}×{width}", "esponente non leggibile"))
                    continue
                item = base(name, family, 2)
                item.update(id=f"cordivari-{spec['key']}-orizzontale-{width}x{height}", model=f"{family.replace(' orizzontale', '')} {height}×{width}",
                            construction="fixed", visualShape="panel", heightMm=height, pitchMm=width,
                            interaxisMm=inter, depthMm=depth, elementOutputW=w50, elementOutput30W=None,
                            exponentN=exponent, waterContentL=round(per_l * n, 3), weightKg=round(per_kg * n, 2),
                            maxPressureBar=int(pressure[1]) if pressure else 8, maxTemperatureC=110,
                            connections=connections(source[1], spec["connections"]),
                            geometryAccuracy="schematic",
                            geometryNote=f"La scheda non riporta la profondità in tabella: stimata ({depth_note}).",
                            widthNote=f"Prodotto completo con {n} elementi orizzontali (H = {n} × {pitch} mm{f' − {offset}' if offset > 0 else f' + {-offset}' if offset < 0 else ''}), larghezza {width} mm. Resa a Δt 50 e esponente dalla tabella di resa (la scheda non ha tabelle dettagliate); peso e acqua = valore per elemento × {n}. Interasse L−{step}; valvole escluse. Scheda p.1–2.")
                products.append(item)
                made += 1
        assert made, (name, "nessuna riga")

    def mirror(spec, source):
        """Rosy Mirror: due misure complete, stessi dati per le tre versioni di specchio (centrale, destra, sinistra)."""
        name, first, page = spec["name"], source[0], source[1]
        rows = re.findall(r"^(\d{4}) (\d{3}) (\d{4}) ([\d,]+) ([\d,]+) ([\d,]+) (\d+) (\d+) (1,\d{4})$", page, re.M)
        assert len(rows) == 2, (name, len(rows))
        pressure = re.search(r"Pressione max: (\d+) bar", first)
        for height_s, width_s, inter_s, kg, _surface, litres, w50, w30, exponent in rows:
            height, width = int(height_s), int(width_s)
            item = base(name, spec["family"], 2)
            item.update(id=f"cordivari-{spec['key']}-{height}x{width}", model=f"Rosy Mirror {height}×{width}",
                        construction="fixed", visualShape="panel", heightMm=height, pitchMm=width,
                        interaxisMm=int(inter_s), depthMm=84, elementOutputW=int(w50), elementOutput30W=int(w30),
                        exponentN=float(exponent.replace(",", ".")), waterContentL=float(litres.replace(",", ".")),
                        weightKg=float(kg.replace(",", ".")), maxPressureBar=int(pressure[1]) if pressure else 5, maxTemperatureC=110,
                        connections=connections(first, '2 × 1/2" G + 1 × 1/8" G'),
                        geometryAccuracy="schematic",
                        geometryNote="La scheda non riporta la profondità in tabella: stimata dal disegno laterale (quota 84 mm con lo specchio, non verificata).",
                        widthNote=f"Prodotto completo, altezza {height} mm, larghezza {width} mm; peso comprensivo dello specchio. Codici MC50 (specchio centrale), MD50 (laterale a destra), MS50 (laterale a sinistra): stessi dati per le tre versioni. Interasse H−{height - int(inter_s)}; valvole escluse. Tabella p.2.")
            products.append(item)

    for spec in LIVING:
        if spec["kind"] == "specchio":
            try:
                mirror(spec, pages(spec["name"]))
            except AssertionError as error:
                rejected.append((spec["name"], "scheda", f"non letta: {str(error)[:160]}"))
            continue
        if spec["kind"] not in ("verticale", "orizzontale"):
            continue
        spec = dict(spec, connections='2 × 1/2" G + 1 × ' + ('1/8"' if spec["kind"] == "verticale" else '1/2"') + " G")
        try:
            (horizontal if spec["kind"] == "orizzontale" else vertical)(spec, pages(spec["name"]))
        except (AssertionError, StopIteration, IndexError) as error:
            rejected.append((spec["name"], "scheda", f"non letta: {str(error)[:160]}"))
    return rejected


def register_living_finishes(path):
    """Le famiglie verniciate usano la tabella colori di Rosy/Tamara; Giada (inox) riceve solo la finitura metallica."""
    import json
    catalog = json.loads(path.read_text(encoding="utf8"))
    family = next(f for f in catalog["families"] if f["id"] == "cordivari-rosy")
    names = {s["family"] for s in LIVING if "Giada" not in s["family"]}
    family["aliases"] += sorted(n for n in names if n not in family["aliases"])
    register_metal_finishes(catalog)
    path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + chr(10), encoding="utf8")
