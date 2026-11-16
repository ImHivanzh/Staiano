"""Cordivari Tamara Tandem (verticale/orizzontale) e Arianna Tandem.

Dati letti dai testi delle schede tecniche acquisite; le righe per elemento sono
confrontate con le tabelle di resa pubblicate prima di essere usate. Nessuna
interpolazione. Chiamato da radiators-extended.py come zehnder_series.
"""
import re


def import_tandem(products, base, pages, numbers):
    heights = [600, 634, 800, 1000, 1200, 1400, 1600, 1800, 1900, 2000]
    q50 = [69.7, 73.2, 90.1, 110.1, 129.8, 149.3, 168.7, 188, 197.7, 207.3]
    q30 = [36.2, 37.8, 46.7, 56.9, 66.9, 76.7, 86.4, 96.6, 101.6, 106.7]
    weight = [1.528, 1.614, 1.972, 2.415, 2.858, 3.302, 3.745, 4.188, 4.202, 4.419]
    water = [1.195, 1.255, 1.587, 1.980, 2.373, 2.765, 3.158, 3.551, 3.747, 3.943]
    exp_vertical = [1.2831, 1.2843, 1.2883, 1.2935, 1.2987, 1.3038, 1.3089, 1.3042, 1.3034, 1.2994]
    q30_horizontal = [34.3, 36.8, 46.1, 58.0, 69.6, 81.3, 93.0, 104.7, 109.8, 116.3]
    exp_horizontal = [1.1929, 1.1729, 1.1749, 1.1568, 1.1550, 1.1532, 1.1514, 1.1516, 1.1517, 1.1518]

    def max_counts(text, pitch, addition, wanted):
        """Numero massimo di elementi per altezza dalla tabella di resa: ogni riga
        elenca un valore per ogni altezza ancora disponibile."""
        table, current = {}, None
        for line in text.splitlines():
            if line.startswith("Height H [mm]") and "Width" not in line:
                current = numbers(line.split("]", 1)[1])
                continue
            match = re.fullmatch(r"(\d+) (\d+)((?: \d+)+)", line)
            if not match or current is None or int(match[1]) != int(match[2]) * pitch + addition:
                continue
            for index, value in enumerate(match[3].split()):
                table.setdefault(int(current[index]), []).append((int(match[2]), int(value)))
        result = {}
        for height in wanted:
            counts = [n for n, _ in table[height]]
            assert counts == list(range(counts[0], counts[-1] + 1)), (height, counts)
            result[height] = (counts[0], counts[-1], dict(table[height]))
        return result

    def row_after(text, label):
        row = next(l for l in text.splitlines() if l.startswith(label))
        return numbers(row.split("]")[-1] if "]" in row else row[len(label):])

    # --- Tamara Tandem verticale: L = elementi × 60 mm, 634 mm escluso (misura di ricambio).
    name = "cordivari-tamara-tandem-vertical"
    vertical = pages(name)
    page0 = vertical[0]
    assert row_after(page0, "Height H [mm]") == heights
    assert row_after(page0, "Water content") == water
    assert row_after(page0, "Exponent n") == exp_vertical
    for values in (q50, q30, weight):
        assert any(len(numbers(l)) == 10 and numbers(l) == values for l in page0.splitlines()), values
    used = [h for h in heights if h != 634]
    counts = max_counts("\n".join(vertical), 60, 0, used)
    for i, height in enumerate(heights):
        if height == 634:
            continue
        low, high, quoted = counts[height]
        assert low == 5 and abs(quoted[5] - q50[i] * 5) <= 1.0 and abs(quoted[high] - q50[i] * high) <= high * 0.05, height
        item = base(name, "Tamara Tandem verticale", 1)
        item.update(id=f"cordivari-tamara-tandem-verticale-{height}", model=f"Tamara Tandem verticale H{height}",
                    construction="sectional", visualShape="panel", heightMm=height, interaxisMm=height - 34,
                    depthMm=95, pitchMm=60, commercialElementCounts=list(range(low, high + 1)),
                    elementOutputW=q50[i], elementOutput30W=q30[i], exponentN=exp_vertical[i],
                    waterContentL=water[i], weightKg=weight[i], maxPressureBar=5, maxTemperatureC=110,
                    connections='2 × 1/2" G + 1 × 1/8" G', geometryAccuracy="schematic",
                    geometryNote="Profondità 95 mm dal disegno di scheda: collettori Ø30, elementi ellittici doppi 50×25.",
                    widthNote="L = elementi × 60 mm. Assemblaggio di fabbrica da 5 elementi fino al massimo per altezza della tabella resa. Interasse verticale H−34 per V03/V04; valvole escluse. Scheda p.1–2.")
        products.append(item)

    # --- Tamara Tandem orizzontale: H = elementi × 60 mm; modelli delle tabelle dettagliate p.3–4.
    name = "cordivari-tamara-tandem-horizontal"
    horizontal = pages(name)
    detail = []
    for page_number in (2, 3):
        for line in horizontal[page_number].splitlines():
            match = re.fullmatch(r"(?:\d+ )?(\d{3,4}) (1,\d{4}) ([\d,]+) (\d+) (\d+) (\d+) TT50 (\d\d) (\d{3}) H__ __ A", line)
            if match:
                detail.append(match.groups())
    assert len(detail) == 52, len(detail)
    overview = {}
    for line in horizontal[1].splitlines():
        match = re.fullmatch(r"(\d+) (\d+)((?: \d+)+)", line)
        if match and int(match[1]) == int(match[2]) * 60:
            overview[int(match[2])] = [int(v) for v in match[3].split()]
    assert row_after(horizontal[0], "Exponent n") == exp_horizontal
    for width_s, exponent_s, weight_s, q50_s, _q40, q30_s, n_s, code in detail:
        width, n, total50, total30 = int(width_s), int(n_s), int(q50_s), int(q30_s)
        index = heights.index(width)
        assert int(code) * 10 == width, (width, code)
        assert overview[n][index] == total50, (n, width, total50)
        assert abs(float(exponent_s.replace(",", ".")) - exp_horizontal[index]) < 1e-9, width
        # Il peso stampato per n = 10 è troncato (es. «2,4» per 24,1 kg): vale solo il valore per elemento.
        # Il peso stampato per n = 10 è troncato (24,1 kg diventa «2,4»): lì vale il peso per elemento × 10.
        # Gli altri pesi sono quelli della tabella (a 2000 mm, n = 14 e 16, differiscono fino al 5 % dal prodotto per elemento).
        table_weight = float(weight_s.replace(",", "."))
        if n != 10:
            assert abs(table_weight - weight[index] * n) <= weight[index] * n * 0.06, (width, n, weight_s)
        # La riga per elemento a 1200 mm (69,6) non torna con la tabella dettagliata (425 W a n=6): vale la tabella.
        if width != 1200:
            assert abs(q30_horizontal[index] * n - total30) <= n * 1.2, (width, n, total30)
        height = n * 60
        item = base(name, "Tamara Tandem orizzontale", 3 if n <= 10 else 4)
        item.update(id=f"cordivari-tamara-tandem-orizzontale-{width}x{height}",
                    model=f"Tamara Tandem orizzontale {height}×{width}",
                    construction="fixed", visualShape="panel", heightMm=height, pitchMm=width,
                    interaxisMm=width - 34, depthMm=130, elementOutputW=total50, elementOutput30W=total30,
                    exponentN=exp_horizontal[index], waterContentL=round(water[index] * n, 2),
                    weightKg=table_weight if n != 10 else round(weight[index] * n, 2), maxPressureBar=5, maxTemperatureC=110,
                    connections='2 × 1/2" G + 1 × 1/2" G', geometryAccuracy="schematic",
                    geometryNote="Profondità 130 mm dal disegno (130–140): collettori Ø30, elementi ellittici doppi 50×25.",
                    widthNote=f"Prodotto completo con {n} elementi orizzontali (H = {n} × 60 mm), larghezza {width} mm. Resa dell'intero radiatore; peso come da tabella (per n = 10 valore per elemento × 10) e acqua = valore per elemento × {n}. Interasse H01–H03: L−34; valvole escluse. Tabelle p.3–4.")
        products.append(item)

    # --- Arianna Tandem: L = elementi × 56 − 18 mm, doppi tubi Ø38, altezze pubblicate.
    name = "cordivari-arianna-tandem"
    arianna = pages(name)
    lines = arianna[0].splitlines()

    def blocks(prefix):
        found = [l for l in lines if l.startswith(prefix)]
        return found

    def values_of(line):
        return [float(v.replace(",", ".")) for v in re.findall(r"\d+(?:,\d+)?", line.split("Δ")[0].split("]")[-1])]
    heights_a = [int(h) for line in blocks("Height H [mm]") for h in values_of(line)]
    thermal = blocks("Therm. output per el.")
    assert len(heights_a) == 15 and len(thermal) == 4
    q50_a = values_of(thermal[0]) + values_of(thermal[2])
    q30_a = values_of(thermal[1]) + values_of(thermal[3])

    def per_height(prefix):
        return [v for line in blocks(prefix) for v in values_of(line)]
    weight_a, water_a, exp_a = per_height("Dry Weight"), per_height("Water content"), per_height("Exponent n")
    assert all(len(v) == 15 for v in (q50_a, q30_a, weight_a, water_a, exp_a))
    counts_a = max_counts("\n".join(arianna), 56, -18, heights_a)
    for i, height in enumerate(heights_a):
        low, high, quoted = counts_a[height]
        assert low == 6 and abs(quoted[6] - q50_a[i] * 6) <= 1.5 and abs(quoted[high] - q50_a[i] * high) <= high * 0.05, height
        item = base(name, "Arianna Tandem", 1)
        item.update(id=f"cordivari-arianna-tandem-{height}", model=f"Arianna Tandem H{height}",
                    construction="sectional", visualShape="tubular", heightMm=height, interaxisMm=height - 30,
                    depthMm=71, pitchMm=56, widthAdditionMm=-18, commercialElementCounts=list(range(low, high + 1)),
                    elementOutputW=q50_a[i], elementOutput30W=q30_a[i], exponentN=exp_a[i],
                    waterContentL=water_a[i], weightKg=weight_a[i], maxPressureBar=8, maxTemperatureC=110,
                    connections='2 × 1/2" G + 1 × 1/8" G', geometryAccuracy="schematic",
                    geometryNote="Profondità 71 mm dal disegno di scheda (124 mm con staffa): collettori Ø30, doppi tubi verticali Ø38.",
                    widthNote="L = elementi × 56 − 18 mm. Da 6 elementi fino al massimo per altezza della tabella resa; le altezze intermedie 430–2030 mm sono su richiesta, qui le sole altezze pubblicate. Interasse verticale H−30 per V03/V04; valvole escluse. Scheda p.1–2.")
        products.append(item)
