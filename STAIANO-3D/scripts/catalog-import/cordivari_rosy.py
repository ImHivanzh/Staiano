"""Cordivari Rosy e Rosy Tandem (verticale e orizzontale).

Dati letti dai testi delle schede tecniche acquisite. Le serie verticali sono a
sezioni (dati per elemento, p.1; numero elementi dalla tabella di resa, p.2); le
orizzontali sono prodotti completi (tabelle dettagliate p.3-4). Ogni valore e'
confrontato con la tabella di resa pubblicata: le righe che non tornano non
vengono importate ma restituite per la segnalazione. Nessuna interpolazione.
Chiamato da radiators-extended.py come import_tandem.
"""
import re

PITCH = 56  # mm, L = elementi x 56
PRESSURE_BAR, MAX_TEMP_C = 5, 110
# Profondita' dal disegno di scheda (laterale): 55 mm per la fila singola, 84 mm quando
# nel disegno e' quotata anche la seconda fila (Tandem). Forma delle lame 50x10 mm.
DEPTH = {"rosy": 55, "tandem": 84}


def import_rosy(products, base, pages, numbers):
    rejected = []

    def lines_of(text):
        return text.splitlines()

    def nine(lines, index, count=9):
        """Valori di una riga di tabella: sulla stessa riga dopo l'etichetta, altrimenti sulla successiva."""
        same = numbers(re.sub(r"^[^\d]*(\[[^\]]*\])?", "", lines[index], count=1))
        if len(same) >= count:
            return same[:count]
        following = numbers(lines[index + 1])
        assert len(following) >= count, (lines[index], lines[index + 1])
        return following[:count]

    def overview(text, header, pitch):
        """{valore di colonna: {n elementi: Watt a 50 K}} dalla tabella di resa p.2."""
        table, columns = {}, None
        for line in lines_of(text):
            if line.startswith(header):
                columns = [int(v) for v in numbers(line.split("]", 1)[1])]
                continue
            tokens = line.split()
            if columns is None or len(tokens) < 3 or not all(re.fullmatch(r"\d+", t) for t in tokens[:2]):
                continue
            length, n = int(tokens[0]), int(tokens[1])
            values = [t for t in tokens[2:] if re.fullmatch(r"\d+", t)]
            if length != n * pitch or len(values) < len(columns):
                continue
            for column, value in zip(columns, values):
                table.setdefault(column, {})[n] = int(value)
        return table

    def vertical(name, family, key, code, interaxis_step, depth):
        source = pages(name)
        lines = lines_of(source[0])
        heights, q50, q30, weight, water, exponent, interaxis = [], [], [], [], [], [], []
        outputs = 0
        for index, line in enumerate(lines):
            if line.startswith("Altezza H [mm]"):
                heights += [int(v) for v in numbers(line.split("]", 1)[1])[:9]]
                outputs = 0
            elif line.startswith("Pot. term. per elemento"):
                (q50 if outputs == 0 else q30).extend(nine(lines, index + 1 if not numbers(line) else index))
                outputs += 1
            elif line.startswith("Peso a vuoto"):
                weight += nine(lines, index)
            elif line.startswith("Contenuto d'acqua"):
                water += nine(lines, index)
            elif line.startswith("Esponente n"):
                exponent += nine(lines, index)
            elif line.startswith("Interasse I"):
                interaxis += [int(v) for v in nine(lines, index)]
        counts_wanted = len(heights)
        assert counts_wanted == 18 and all(len(v) == counts_wanted for v in (q50, q30, weight, water, exponent, interaxis)), (
            name, counts_wanted, [len(v) for v in (q50, q30, weight, water, exponent, interaxis)])
        table = overview(source[1], "Altezza H [mm]", PITCH)
        assert sorted(table) == sorted(heights), (name, sorted(table))
        details = {}
        for page_number in (2, 3):
            for found in re.finditer(r"(\d+) (\d+) ([\d,]+) (\d+) (\d+) (\d+) R[OT]50 (\d\d) (\d{3}) V __ __ A", source[page_number]):
                n_s, length_s, weight_s, w50, _w40, w30, code_n, code_h = found.groups()
                details[(int(code_h) * 10, int(code_n))] = (int(n_s), int(length_s), float(weight_s.replace(",", ".")), int(w50), int(w30))
        assert details, name
        for index, height in enumerate(heights):
            quoted = table[height]
            counts = sorted(quoted)
            assert counts == list(range(counts[0], counts[-1] + 1)) and counts[0] == 4, (name, height, counts)
            assert interaxis[index] == height - interaxis_step, (name, height, interaxis[index])
            bad = [n for n in counts if abs(quoted[n] - q50[index] * n) > 0.03 * q50[index] * n + 1.5]
            if bad:
                rejected.append((name, height, "resa tabella non coerente con la riga per elemento a n=" + ",".join(map(str, bad))))
                continue
            for (detail_height, n), (n_s, length, kg, w50, w30) in details.items():
                if detail_height != height:
                    continue
                assert n_s == n and length == n * PITCH, (name, height, n, n_s, length)
                if w50 != quoted[n]:
                    rejected.append((name, height, f"tabella dettagliata {w50} W contro tabella di resa {quoted[n]} W a n={n}"))
            item = base(name, family, 1)
            item.update(id=f"cordivari-{key}-verticale-{height}", model=f"{family} H{height}",
                        construction="sectional", visualShape="panel", heightMm=height,
                        interaxisMm=height - interaxis_step, depthMm=depth, pitchMm=PITCH,
                        commercialElementCounts=counts, elementOutputW=q50[index],
                        elementOutput30W=q30[index], exponentN=exponent[index],
                        waterContentL=water[index], weightKg=weight[index],
                        maxPressureBar=PRESSURE_BAR, maxTemperatureC=MAX_TEMP_C,
                        connections='2 × 1/2" G + 1 × 1/8" G', geometryAccuracy="schematic",
                        geometryNote=f"Profondità {depth} mm dal disegno di scheda: collettori orizzontali Ø38, lame verticali 50×10.",
                        widthNote=f"L = elementi × {PITCH} mm. Assemblaggio di fabbrica da {counts[0]} a {counts[-1]} elementi (tabella di resa p.2). Interasse H−{interaxis_step} per V03/V04; valvole escluse. Scheda p.1–2.")
            products.append(item)
        return dict(zip(heights, zip(water, weight)))

    def horizontal(name, family, key, code, depth, vertical_elements):
        source = pages(name)
        lines = lines_of(source[0])
        widths = [i for i, line in enumerate(lines) if line.startswith("Larghezza") and (len(numbers(line)) >= 8 or (i + 1 < len(lines) and len(numbers(lines[i + 1])) >= 8))]
        element = {}
        for position, start in enumerate(widths):
            stop = widths[position + 1] if position + 1 < len(widths) else len(lines)
            segment = lines[start:stop]
            columns = [int(v) for v in (numbers(segment[0]) if len(numbers(segment[0])) >= 8 else numbers(segment[1]))]
            weight_row = next(i for i, l in enumerate(segment) if l.startswith("Peso a vuoto"))
            weights = nine(segment, weight_row, len(columns))
            water_row = next(l for l in segment if ("acqua" in l or l.startswith("Contenuto")) and len(re.findall(r"\d,\d{3}", l)) >= len(columns))
            waters = [float(v.replace(",", ".")) for v in re.findall(r"\d,\d{3}", water_row)][:len(columns)]
            assert len(waters) == len(columns), (name, columns, waters)
            for column, kg, litres in zip(columns, weights, waters):
                element[column] = (kg, litres)
        assert len(element) in (17, 18), (name, sorted(element))
        for length, (litres_v, kg_v) in vertical_elements.items():
            if length in element:
                assert element[length][1] == litres_v, (name, length, element[length][1], litres_v)
        table = overview(source[1], "Larghezza L [mm]", PITCH)
        assert sorted(table) == sorted(element), (name, sorted(table))
        found_rows = 0
        for page_number in (2, 3):
            for line in source[page_number].splitlines():
                match = re.fullmatch(r"(?:\d+ )?(\d{3,4}) (1,\d{3,4}) ([\d,]+) (\d+) (\d+) (\d+) R[OT]50 (\d\d) (\d{3}) H __ __ A", line)
                if not match:
                    continue
                found_rows += 1
                width_s, exponent_s, weight_s, w50_s, _w40, w30_s, n_s, code_s = match.groups()
                width, n, w50, w30 = int(width_s), int(n_s), int(w50_s), int(w30_s)
                assert int(code_s) * 10 == width and width in element, (name, width, code_s)
                label = f"{n * PITCH}×{width}"
                if table[width].get(n) != w50:
                    rejected.append((name, label, f"tabella dettagliata {w50} W contro tabella di resa {table[width].get(n)} W"))
                    continue
                per_element_kg, per_element_l = element[width]
                kg = float(weight_s.replace(",", "."))
                if abs(kg - per_element_kg * n) > per_element_kg * n * 0.06:
                    # peso troncato nel testo (es. «2,4» per 24,1 kg): vale il peso per elemento per n
                    if abs(kg * 10 - per_element_kg * n) > per_element_kg * n * 0.06:
                        rejected.append((name, label, f"peso {kg} kg non coerente con {per_element_kg} kg × {n}"))
                        continue
                    kg = round(per_element_kg * n, 2)
                height = n * PITCH
                item = base(name, family, 3 if n <= 10 else 4)
                item.update(id=f"cordivari-{key}-orizzontale-{width}x{height}", model=f"{family} {height}×{width}",
                            construction="fixed", visualShape="panel", heightMm=height, pitchMm=width,
                            interaxisMm=width - 58, depthMm=depth, elementOutputW=w50, elementOutput30W=w30,
                            exponentN=float(exponent_s.replace(",", ".")), waterContentL=round(per_element_l * n, 2),
                            weightKg=kg, maxPressureBar=PRESSURE_BAR, maxTemperatureC=MAX_TEMP_C,
                            connections='2 × 1/2" G + 1 × 1/2" G', geometryAccuracy="schematic",
                            geometryNote=f"Profondità {depth} mm dal disegno di scheda: collettori verticali Ø38, lame orizzontali 50×10.",
                            widthNote=f"Prodotto completo con {n} elementi orizzontali (H = {n} × {PITCH} mm), larghezza {width} mm. Resa, peso e acqua dell'intero radiatore (acqua = valore per elemento × {n}). Interasse H01–H03: L−58; valvole escluse. Tabelle p.3–4.")
                products.append(item)
        assert found_rows >= 90, (name, found_rows)

    rosy = vertical("cordivari-rosy-vertical", "Rosy verticale", "rosy", "RO50", 58, DEPTH["rosy"])
    tandem = vertical("cordivari-rosy-tandem-vertical", "Rosy Tandem verticale", "rosy-tandem", "RT50", 58, DEPTH["tandem"])
    horizontal("cordivari-rosy-horizontal", "Rosy orizzontale", "rosy", "RO50", DEPTH["rosy"], rosy)
    horizontal("cordivari-rosy-tandem-horizontal", "Rosy Tandem orizzontale", "rosy-tandem", "RT50", DEPTH["tandem"], tandem)
    return rejected
