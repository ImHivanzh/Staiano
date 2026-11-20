"""Lettura delle tabelle di resa degli scaldasalviette Cordivari (prodotti completi a misura fissa).

Le schede stampano l'altezza una sola volta per gruppo di righe (cella unita, a meta' del gruppo):
le righe di un gruppo hanno larghezze crescenti, quindi un gruppo finisce quando la larghezza
non cresce piu'. Il k-esimo gruppo prende la k-esima altezza; se i conti non tornano si
interrompe l'importazione invece di indovinare. Nessuna interpolazione.
"""
import re

CODE = re.compile(r"\b3\d{12}\b")
HEIGHT_LINE = re.compile(r"(\d{3,4})(?: \d{1,3})*")


def numbers(text):
    return [float(v.replace(",", ".")) for v in re.findall(r"\d+(?:[,.]\d+)?", text)]


def blocks(text):
    """Blocchi di tabella: [{label, header, rows}] dalla riga «Altezza … Larghezza» a «Per ΔT»/«I codici»."""
    lines = text.splitlines()
    found, current = [], None
    for index, line in enumerate(lines):
        starts = "Altezza" in line and "Larghezza" in line
        if starts and current is None:
            label = next((l for l in reversed(lines[max(0, index - 8):index]) if re.fullmatch(r"[A-Z0-9®°ÀÈÉÌÒÙ ,.+/-]{4,}", l) and "ELEMENTI" not in l and "INTERASSE" not in l), "")
            current = {"label": label, "header": [line], "rows": []}
            found.append(current)
            continue
        if current is None:
            continue
        if line.startswith("Per ΔT") or line.startswith("I codici"):
            current = None
            continue
        if not current["rows"] and not CODE.search(line) and not HEIGHT_LINE.fullmatch(line):
            current["header"].append(line)
            continue
        current["rows"].append(line)
    return found


def rows_of(block, name):
    """Righe di un blocco: dict con g (gruppo), larghezza, interasse, codici, peso, acqua, q50, q30, n."""
    header = " ".join(block["header"])
    has_interaxis = "Interasse" in header
    extra_columns = bool(re.search(r"Interasse A\b", header))
    has_weight = "Peso" in header or "vuoto" in header
    rows, heights, last_width, group = [], [], None, -1
    for line in block["rows"]:
        codes = CODE.findall(line)
        if not codes:
            match = HEIGHT_LINE.fullmatch(line)
            if not match:
                return [], []  # tabella con testo estraneo (allacci centrali, doppia tabella): non si indovina
            heights.append((group, int(match[1])))
            continue
        parts = re.split("(" + CODE.pattern + ")", line)
        pre, between, product_codes = parts[0], parts[2::2], parts[1::2]
        tail_index = next((i for i, segment in enumerate(between) if len(numbers(segment)) >= 5), None)
        if tail_index is None:
            return [], []  # tabella di soli codici (versioni allaccio): nessun dato da importare
        product_codes = product_codes[:tail_index + 1]
        tail = numbers(between[tail_index])
        lead = numbers(pre)
        base = 1 + has_interaxis
        height = None
        if extra_columns:  # colonne A/B stampate solo a meta' gruppo: w, i differiscono di 30 mm
            if len(lead) >= 2 and lead[0] - lead[1] == 30:
                lead = lead[:2]
            else:
                height, lead = int(lead[0]), lead[1:3]
        elif len(lead) == base + 1:
            height, lead = int(lead[0]), lead[1:]
        assert len(lead) == base, (name, line, lead)
        width, interaxis = lead[0], (lead[1] if has_interaxis else None)
        values = tail[:6] if has_weight else [None] + tail[:5]
        weight, _surface, water, q50, q30, n = values
        if last_width is None or width <= last_width:
            group += 1
        last_width = width
        if height is not None:
            heights.append((group, height))
        assert 1 < n < 1.5 and 0 < q30 < q50 < 5000 and 0 < water < 100 and (weight is None or 0 < weight < 100), (name, line)
        rows.append(dict(g=group, width=int(width), interaxis=None if interaxis is None else int(interaxis),
                         codes=product_codes, weight=weight, water=water, q50=int(q50), q30=int(q30), n=n))
    if not rows:
        return [], []
    groups = max(row["g"] for row in rows) + 1
    assert len(heights) == groups, (name, groups, heights)
    ordered = [height for _, height in sorted(heights)]
    assert ordered == sorted(set(ordered)), (name, ordered)
    for row in rows:
        row["height"] = ordered[row["g"]]
    return rows, ordered
