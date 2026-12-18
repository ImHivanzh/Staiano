"""Planimetrie sintetiche con verità nota per misurare il riconoscimento muri.

Uso: python scripts/verification/plan_bench.py [numero] → tmp/bench/NNN.{png,rgba,json}
     python scripts/verification/plan_bench.py DA A CARTELLA → solo rgba e json, per l'addestramento
Dai seed 1000 in su i serramenti sono più vari (scorrevoli, porte doppie, telai).
Dai seed 20000 in su «estreme»: edifici molto grandi, tramezzi obliqui, rotazioni forti,
arredi, quote, scritte e impianti fitti, macchie di scansione.
Stesso numero, stessa planimetria: i seed sono l'indice.
"""
import io
import json
import math
import os
import random
import sys
from multiprocessing import Pool

from PIL import Image, ImageDraw, ImageFilter

OUT = "tmp/bench"
EXTREME = 20000
COMPLEX = 120  # dai seed successivi: edifici grandi e disegni affollati
STYLES = ["grigio", "nero", "colore", "retino", "doppia", "doppia_marcata", "tenue", "due_toni"]
SS = 2  # sovracampionamento


def split(rng, x, y, w, h, depth, rooms, cuts):
    """Divide il rettangolo (metri) in ambienti."""
    if depth == 0 or (w < 4.2 and h < 4.2):
        rooms.append((x, y, w, h))
        return
    vertical = w > h if abs(w - h) > 1 else rng.random() < 0.5
    size = w if vertical else h
    if size < 4.2:
        rooms.append((x, y, w, h))
        return
    at = rng.uniform(1.9, size - 1.9)
    if vertical:
        cuts.append(((x + at, y), (x + at, y + h)))
        split(rng, x, y, at, h, depth - 1, rooms, cuts)
        split(rng, x + at, y, w - at, h, depth - 1, rooms, cuts)
    else:
        cuts.append(((x, y + at), (x + w, y + at)))
        split(rng, x, y, w, at, depth - 1, rooms, cuts)
        split(rng, x, y + at, w, h - at, depth - 1, rooms, cuts)


def complex_shell(rng, extreme=False):
    """Edificio grande e irregolare: ambienti tolti dal bordo, muri dagli spigoli."""
    width, height = (rng.uniform(24, 36), rng.uniform(16, 24)) if extreme else (rng.uniform(16, 28), rng.uniform(11, 18))
    rooms, cuts = [], []
    split(rng, 0, 0, width, height, rng.randint(5, 6) if extreme else rng.randint(4, 5), rooms, cuts)
    edge = lambda r: r[0] < 0.01 or r[1] < 0.01 or r[0] + r[2] > width - 0.01 or r[1] + r[3] > height - 0.01
    for _ in range(rng.randint(1, 4)):
        candidates = [r for r in rooms if edge(r)]
        victim = rng.choice(candidates)
        rest = [r for r in rooms if r != victim]
        if connected(rest):
            rooms = rest
    outer = rng.uniform(0.25, 0.45)
    inner = rng.uniform(0.09, 0.16)
    lines = {}
    rooms = [tuple(rooms_i) for rooms_i in rooms]
    snap = lambda v: round(v, 4)
    for x, y, w, h in rooms:
        x, y, w, h = snap(x), snap(y), snap(x + w) - snap(x), snap(y + h) - snap(y)
        for key, low, high in (
            (("h", snap(y)), x, snap(x + w)),
            (("h", snap(y + h)), x, snap(x + w)),
            (("v", snap(x)), y, snap(y + h)),
            (("v", snap(x + w)), y, snap(y + h)),
        ):
            lines.setdefault(key, []).append((low, high))
    walls, outers = [], []
    for (axis, at), spans in lines.items():
        cuts_at = sorted({v for span in spans for v in span})
        pieces = []
        for low, high in zip(cuts_at, cuts_at[1:]):
            count = sum(1 for a, b in spans if a <= low + 1e-6 and b >= high - 1e-6)
            if not count:
                continue
            t = outer if count == 1 else inner
            if pieces and pieces[-1][1] == low and pieces[-1][2] == t:
                pieces[-1][1] = high
            else:
                pieces.append([low, high, t])
        for low, high, t in pieces:
            a, b = ((low, at), (high, at)) if axis == "h" else ((at, low), (at, high))
            (outers if t == outer else walls).append((a, b, t))
    sawtooth(rng, outers)
    return width, height, rooms, outers + walls, len(outers)


def sawtooth(rng, outers):
    """Muro seghettato: un fronte superiore diventa una serie di denti."""
    top = [w for w in outers if w[0][1] == w[1][1] == 0 and w[1][0] - w[0][0] > 3.2]
    if not top or rng.random() > 0.6:
        return
    (x0, _), (x1, _), t = rng.choice(top)
    outers.remove(rng.choice([w for w in top if w[0][0] == x0]))
    teeth = int((x1 - x0) // rng.uniform(1.4, 2.4)) * 2 + 1
    step, depth = (x1 - x0) / teeth, rng.uniform(0.3, 0.6)
    level = 0.0
    for k in range(teeth):
        a, b = x0 + k * step, x0 + (k + 1) * step
        next_level = -depth if k % 2 else 0.0
        if next_level != level:
            outers.append(((a, level), (a, next_level), t))
        outers.append(((a, next_level), (b, next_level), t))
        level = next_level
    if level:
        outers.append(((x1, level), (x1, 0.0), t))


def connected(rooms):
    def touch(a, b):
        ox = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
        oy = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
        return (ox > 0.5 and oy > -0.01) or (oy > 0.5 and ox > -0.01)

    seen, todo = {0}, [0]
    while todo:
        i = todo.pop()
        for j in range(len(rooms)):
            if j not in seen and touch(rooms[i], rooms[j]):
                seen.add(j)
                todo.append(j)
    return len(seen) == len(rooms)


def is_complex(seed):
    if seed >= EXTREME:
        return True
    return seed >= COMPLEX if seed < 1000 else (seed // 8) % 2 == 0


def diagonals(rng, rooms):
    """Tramezzi obliqui che smussano l'angolo di qualche ambiente."""
    out = []
    for x, y, w, h in rooms:
        if w < 2.8 or h < 2.8 or rng.random() > 0.2:
            continue
        a, b = rng.uniform(1.0, w - 1.2), rng.uniform(1.0, h - 1.2)
        right, bottom = rng.random() < 0.5, rng.random() < 0.5
        cx, cy = x + w if right else x, y + h if bottom else y
        out.append(((cx - a if right else cx + a, cy), (cx, cy - b if bottom else cy + b), rng.uniform(0.09, 0.16)))
    return out


def plan(seed):
    rng = random.Random(seed)
    style = STYLES[seed % len(STYLES)]
    if is_complex(seed):
        width, height, rooms, walls, outside = complex_shell(rng, seed >= EXTREME)
        if seed >= EXTREME:
            walls = walls + diagonals(rng, rooms)
    else:
        width, height = rng.uniform(8, 14), rng.uniform(6, 10)
        rooms, cuts = [], []
        split(rng, 0, 0, width, height, rng.randint(2, 3), rooms, cuts)
        outer = rng.uniform(0.25, 0.42)
        inner = rng.uniform(0.09, 0.15)
        walls = [
            ((0, 0), (width, 0), outer),
            ((width, 0), (width, height), outer),
            ((width, height), (0, height), outer),
            ((0, height), (0, 0), outer),
        ] + [(a, b, inner) for a, b in cuts]
        outside = 4

    # Aperture: (indice muro, da, a, tipo) in metri lungo il muro.
    openings = []
    for index, (a, b, t) in enumerate(walls):
        length = math.dist(a, b)
        crossings = []
        for j, (c, d, u) in enumerate(walls):
            if j == index:
                continue
            for p in (c, d):
                ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
                off = abs((p[0] - a[0]) * -uy + (p[1] - a[1]) * ux)
                along = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy
                if off < 0.01 and -0.01 <= along <= length + 0.01:
                    crossings.append((along, u))
        stops = sorted(set([(0.0, t), (length, t)] + crossings))
        free = [
            (p + u / 2 + 0.15, q - v / 2 - 0.15)
            for (p, u), (q, v) in zip(stops, stops[1:])
        ]
        kind = "window" if index < outside else "door"
        for low, high in free:
            span = rng.uniform(0.8, 1.8) if kind == "window" else rng.uniform(0.75, 0.95)
            chance = 0.55 if kind == "window" else 0.7
            if high - low < span + 0.1 or rng.random() > chance:
                continue
            start = rng.uniform(low, high - span)
            openings.append((index, start, start + span, kind))
            if kind == "door":
                break
    return rng, style, width, height, walls, openings, rooms


def render(seed):
    rng, style, width, height, walls, openings, rooms = plan(seed)
    ppm = rng.uniform(55, 120)
    angle = rng.choice([0] * 8 + [rng.uniform(2, 12), rng.uniform(-12, -2)])
    margin = 1.8
    extreme = seed >= EXTREME
    extent = (width, height)
    if extreme:
        if rng.random() < 0.5:
            angle = rng.uniform(-45, 45)
        c, d = abs(math.cos(math.radians(angle))), abs(math.sin(math.radians(angle)))
        extent = (width * c + height * d, width * d + height * c)
    size = (int((extent[0] + margin * 2) * ppm), int((extent[1] + margin * 2) * ppm))
    scale = min(1.0, (2600 if extreme else 2200) / max(size))
    ppm *= scale
    size = (int(size[0] * scale), int(size[1] * scale))
    paper = rng.choice([(255, 255, 255)] * 4 + [(250, 248, 242)])
    image = Image.new("RGB", (size[0] * SS, size[1] * SS), paper)
    draw = ImageDraw.Draw(image)
    cx, cy = size[0] / 2, size[1] / 2
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))

    def px(x, y):
        """Metri → pixel (senza sovracampionamento)."""
        u, v = (x - width / 2) * ppm, (y - height / 2) * ppm
        return (cx + u * cos - v * sin, cy + u * sin + v * cos)

    def P(x, y):
        u, v = px(x, y)
        return (u * SS, v * SS)

    thin = max(1, round(SS * rng.choice([1, 1, 1.5])))
    ink = rng.choice([(0, 0, 0), (40, 40, 40), (70, 70, 70)])

    def line(a, b, color=ink, w=thin):
        draw.line([P(*a), P(*b)], fill=color, width=w)

    def quad(a, b, t, color, ext=0.0):
        length = math.dist(a, b)
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = -uy * t / 2, ux * t / 2
        a = (a[0] - ux * ext, a[1] - uy * ext)
        b = (b[0] + ux * ext, b[1] + uy * ext)
        draw.polygon(
            [P(a[0] + nx, a[1] + ny), P(b[0] + nx, b[1] + ny), P(b[0] - nx, b[1] - ny), P(a[0] - nx, a[1] - ny)],
            fill=color,
        )

    # Pavimenti: piastrelle o campiture tenui.
    for x, y, w, h in rooms:
        r = rng.random()
        if r < 0.18:
            step = rng.uniform(0.3, 0.6)
            grid = rng.choice([(190, 190, 190), (215, 215, 215), (150, 150, 150)])
            i = x
            while i < x + w:
                line((i, y), (i, y + h), grid, SS)
                i += step
            i = y
            while i < y + h:
                line((x, i), (x + w, i), grid, SS)
                i += step
        elif r < 0.28:
            tint = rng.choice([(253, 236, 216), (228, 240, 226), (232, 232, 232)])
            draw.polygon([P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)], fill=tint)

    # Arredi al tratto.
    for x, y, w, h in rooms:
        for _ in range(rng.randint(0, 4)):
            fw, fh = rng.uniform(0.4, 2.0), rng.uniform(0.4, 1.0)
            if fw > w - 0.6 or fh > h - 0.6:
                continue
            fx, fy = rng.uniform(x + 0.25, x + w - fw - 0.25), rng.uniform(y + 0.25, y + h - fh - 0.25)
            corners = [(fx, fy), (fx + fw, fy), (fx + fw, fy + fh), (fx, fy + fh)]
            for a, b in zip(corners, corners[1:] + corners[:1]):
                line(a, b, (90, 90, 90), SS)
            if rng.random() < 0.5:
                line((fx + 0.08, fy + 0.08), (fx + fw - 0.08, fy + 0.08), (120, 120, 120), SS)
            if rng.random() < 0.3:
                u, v = P(fx + fw / 2, fy + fh / 2)
                r = min(fw, fh) * ppm * SS * 0.35
                draw.ellipse([u - r, v - r, u + r, v + r], outline=(90, 90, 90), width=SS)

    # Muratura: prima il contorno (tratto), poi il riempimento sopra.
    face = max(1, round(ppm * 0.015)) if style != "doppia_marcata" else max(2, round(ppm * 0.03))
    face_m = face / ppm
    fill = {
        "grigio": rng.choice([(225, 225, 220), (200, 200, 200), (170, 170, 170), (150, 152, 155)]),
        "nero": (10, 10, 10),
        "colore": rng.choice([(196, 176, 140), (150, 120, 65), (205, 90, 80), (240, 200, 90), (130, 160, 200)]),
        "retino": paper,
        "doppia": paper,
        "doppia_marcata": paper,
        "tenue": (214, 214, 214),
        "due_toni": (160, 160, 165),
    }[style]
    outline = style != "tenue"
    if outline:
        for a, b, t in walls:
            quad(a, b, t + face_m * 2, ink if style != "nero" else fill, ext=t / 2 + face_m)
    for i, (a, b, t) in enumerate(walls):
        color = fill
        if style == "due_toni" and i >= 4:
            color = (222, 214, 196)
        quad(a, b, t, color, ext=t / 2)
    if style == "retino":
        # Tratteggio a 45° ritagliato sulla muratura.
        mask = Image.new("L", image.size, 0)
        md = ImageDraw.Draw(mask)
        for a, b, t in walls:
            length = math.dist(a, b)
            ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
            nx, ny = -uy * t / 2, ux * t / 2
            s = (a[0] - ux * t / 2, a[1] - uy * t / 2)
            e = (b[0] + ux * t / 2, b[1] + uy * t / 2)
            md.polygon([P(s[0] + nx, s[1] + ny), P(e[0] + nx, e[1] + ny), P(e[0] - nx, e[1] - ny), P(s[0] - nx, s[1] - ny)], fill=255)
        hatch = Image.new("RGB", image.size, paper)
        hd = ImageDraw.Draw(hatch)
        step = int(max(4, ppm * rng.uniform(0.05, 0.09)) * SS)
        for k in range(-image.size[1], image.size[0], step):
            hd.line([(k, image.size[1]), (k + image.size[1], 0)], fill=(60, 60, 60), width=SS)
        image.paste(hatch, (0, 0), mask)
        draw = ImageDraw.Draw(image)

    # Aperture.
    glass = rng.choice([ink, (90, 90, 90), (60, 130, 210), (90, 170, 230)])
    panes = rng.choice([2, 3, 4])
    for index, start, end, kind in openings:
        a, b, t = walls[index]
        length = math.dist(a, b)
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = -uy, ux
        p = (a[0] + ux * start, a[1] + uy * start)
        q = (a[0] + ux * end, a[1] + uy * end)
        quad(p, q, t + face_m * 2 + 0.01, paper)
        for jamb in (p, q):
            if outline:
                line((jamb[0] + nx * t / 2, jamb[1] + ny * t / 2), (jamb[0] - nx * t / 2, jamb[1] - ny * t / 2))
        variant = rng.random() if seed >= 1000 else 1.0
        span = end - start
        along = lambda s, o=0.0: (p[0] + ux * s + nx * o, p[1] + uy * s + ny * o)
        if kind == "door" and variant < 0.12:
            # Scorrevole: due ante sfalsate dentro il muro.
            for o, a0, a1 in ((0.18, 0, 0.55), (-0.18, 0.45, 1)):
                for d in (-0.08, 0.08):
                    line(along(span * a0, t * (o + d)), along(span * a1, t * (o + d)))
        elif kind == "door" and variant < 0.24:
            # Porta a due ante.
            side = rng.choice([1, -1])
            for hinge, toward in ((0.0, 1), (span, -1)):
                points = [P(*along(hinge + toward * math.cos(math.radians(a)) * span / 2, side * (t / 2 + math.sin(math.radians(a)) * span / 2))) for a in range(0, 91, 6)]
                draw.line(points, fill=(80, 80, 80), width=SS)
                line(along(hinge, side * t / 2), along(hinge, side * (t / 2 + span / 2)))
        elif kind == "door" and variant < 0.3:
            pass  # solo il varco
        elif kind == "window" and variant < 0.25:
            # Telaio pieno azzurro con montanti, come nei CAD arredati.
            tint = rng.choice([(150, 200, 250), (190, 220, 250), (170, 170, 170)])
            half = rng.uniform(0.08, 0.2)
            shift = rng.uniform(-0.25, 0.25)
            for o in (shift - half, shift, shift + half):
                line(along(0, t * o), along(span, t * o), tint, SS * 2)
            for k in (0, 0.5, 1):
                line(along(span * k, t * (shift - half)), along(span * k, t * (shift + half)), tint, SS)
        elif kind == "window":
            offsets = {2: [-0.5, 0.5], 3: [-0.5, 0, 0.5], 4: [-0.5, -0.12, 0.12, 0.5]}[panes]
            for o in offsets:
                line((p[0] + nx * t * o, p[1] + ny * t * o), (q[0] + nx * t * o, q[1] + ny * t * o), glass, SS)
        else:
            side = rng.choice([1, -1])
            hinge, toward = (p, 1) if rng.random() < 0.5 else (q, -1)
            hx, hy = hinge[0] + nx * side * t / 2, hinge[1] + ny * side * t / 2
            span = end - start
            points = []
            for k in range(25):
                r = math.radians(90 * k / 24)
                points.append(P(hx + ux * toward * math.cos(r) * span + nx * side * math.sin(r) * span, hy + uy * toward * math.cos(r) * span + ny * side * math.sin(r) * span))
            draw.line(points, fill=(80, 80, 80), width=SS)
            line((hx, hy), (hx + nx * side * span, hy + ny * side * span))

    hard = is_complex(seed)
    if hard:
        # Scale, pilastri, balconi, impianti colorati e controsoffitti tratteggiati.
        big = [r for r in rooms if r[2] > 2.6 and r[3] > 2.6]
        rng.shuffle(big)
        if big:
            x, y, w, h = big[0]
            for k in range(9):
                line((x + 0.3 + k * 0.27, y + 0.3), (x + 0.3 + k * 0.27, y + 1.4), (70, 70, 70), SS)
            for v in (0.3, 1.4):
                line((x + 0.3, y + v), (x + 2.46, y + v), (70, 70, 70), SS)
        if len(big) > 1 and rng.random() < 0.6:
            x, y, w, h = big[1]
            colour = rng.choice([(235, 120, 120), (170, 90, 160), (120, 170, 220)])
            k = -h
            while k < w:
                line((x + max(k, 0), y + max(-k, 0)), (x + min(k + h, w), y + min(h, w - k)), colour, SS)
                k += 0.35
        for _ in range(rng.randint(2, 8)):
            colour = rng.choice([(40, 200, 80), (220, 40, 40), (40, 60, 220), (40, 210, 220)])
            points = [P(rng.uniform(1, width - 1), rng.uniform(1, height - 1)) for _ in range(rng.randint(2, 4))]
            draw.line(points, fill=colour, width=SS)
        if rng.random() < 0.5:
            line((0, -1.3), (width * 0.6, -1.3), (110, 110, 110), SS)
            line((0, -1.3), (0, 0), (110, 110, 110), SS)
            line((width * 0.6, -1.3), (width * 0.6, 0), (110, 110, 110), SS)
        for x, y, w, h in rooms:
            if rng.random() < 0.12:
                cx_, cy_ = x + rng.uniform(0.5, w - 0.5), y + rng.uniform(0.5, h - 0.5)
                draw.polygon([P(cx_, cy_), P(cx_ + 0.3, cy_), P(cx_ + 0.3, cy_ + 0.3), P(cx_, cy_ + 0.3)], fill=(60, 60, 60))

    if extreme:
        # Arredi fitti (anche tondi), quote interne, richiami e scritte sopra i muri.
        for x, y, w, h in rooms:
            for _ in range(rng.randint(2, 9)):
                fx, fy = rng.uniform(x + 0.15, x + w - 0.5), rng.uniform(y + 0.15, y + h - 0.5)
                fw, fh = rng.uniform(0.2, max(0.25, min(1.8, x + w - fx - 0.15))), rng.uniform(0.2, max(0.25, min(0.9, y + h - fy - 0.15)))
                shade = rng.choice([(90, 90, 90), (140, 140, 140), (60, 90, 160), (150, 110, 70)])
                if rng.random() < 0.3:
                    u, v = P(fx + fw / 2, fy + fh / 2)
                    r = min(fw, fh) * ppm * SS / 2
                    draw.ellipse([u - r, v - r, u + r, v + r], outline=shade, width=SS)
                else:
                    corners = [(fx, fy), (fx + fw, fy), (fx + fw, fy + fh), (fx, fy + fh)]
                    for a, b in zip(corners, corners[1:] + corners[:1]):
                        line(a, b, shade, SS)
            if rng.random() < 0.4:
                y0 = y + rng.uniform(0.3, h - 0.3)
                line((x, y0), (x + w, y0), (130, 130, 130), SS)
                u, v = P(x + w / 2, y0 - 0.25)
                draw.text((u, v), f"{w:.2f}", fill=ink, font_size=int(0.2 * ppm * SS))
        for _ in range(rng.randint(4, 14)):
            a = (rng.uniform(0, width), rng.uniform(0, height))
            b = (a[0] + rng.uniform(-5, 5), a[1] + rng.uniform(-3, 3))
            colour = rng.choice([ink, (220, 40, 40), (40, 60, 220), (170, 90, 160)])
            line(a, b, colour, SS)
            u, v = P(*b)
            draw.text((u, v), rng.choice(["Pf 3.80kWf", "FANCOIL 750x455", "h=2.70", "Controsoffitto", "UTA-02", "Ø160"]), fill=colour, font_size=int(rng.uniform(0.18, 0.4) * ppm * SS))

    # Quote, testi e cartiglio.
    if rng.random() < 0.7:
        for y in (-0.8, height + 0.8):
            line((0, y), (width, y), (60, 60, 60), SS)
            for x in (0, width * 0.4, width):
                line((x, y - 0.12), (x, y + 0.12), (60, 60, 60), SS)
            u, v = P(width * 0.2, y - 0.2)
            draw.text((u, v), f"{width * 0.4:.2f}", fill=ink, font_size=int(0.22 * ppm * SS))
    if rng.random() < 0.6:
        for x, y, w, h in rooms:
            u, v = P(x + w / 2 - 0.5, y + h / 2)
            draw.text((u, v), rng.choice(["CAMERA", "BAGNO", "CUCINA", "SOGGIORNO", "STUDIO"]), fill=ink, font_size=int(0.2 * ppm * SS))
    if rng.random() < 0.3:
        draw.rectangle([8 * SS, 8 * SS, (size[0] - 8) * SS, (size[1] - 8) * SS], outline=ink, width=SS)

    image = image.resize(size, Image.LANCZOS)
    # Bordi seghettati: scansioni a bassa risoluzione senza sfumature.
    if hard and rng.random() < 0.3:
        factor = rng.uniform(0.55, 0.75)
        small = (int(size[0] * factor), int(size[1] * factor))
        image = image.resize(small, Image.NEAREST).resize(size, Image.NEAREST)
    r = rng.random()
    if r < 0.15:
        image = image.filter(ImageFilter.GaussianBlur(0.6))
    if r > 0.8:
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=rng.randint(55, 80))
        image = Image.open(buffer).convert("RGB")

    if extreme:
        noise = ImageDraw.Draw(image)
        for _ in range(rng.randint(0, 1500)):
            u, v = rng.randrange(size[0]), rng.randrange(size[1])
            g = rng.randint(40, 190)
            noise.rectangle([u, v, u + rng.randint(0, 1), v + rng.randint(0, 1)], fill=(g, g, g))

    truth = {
        "style": style,
        "angle": angle,
        "width": size[0],
        "height": size[1],
        "walls": [{"a": px(*a), "b": px(*b), "t": t * ppm} for a, b, t in walls],
        "openings": [],
        "rooms": len(rooms),
    }
    for index, start, end, kind in openings:
        a, b, t = walls[index]
        length = math.dist(a, b)
        at = lambda s: px(a[0] + (b[0] - a[0]) * s / length, a[1] + (b[1] - a[1]) * s / length)
        truth["openings"].append({"a": at(start), "b": at(end), "type": kind})
    return image, truth


def write_training(args):
    seed, folder = args
    image, truth = render(seed)
    with open(f"{folder}/{seed}.rgba", "wb") as f:
        f.write(image.convert("RGBA").tobytes())
    with open(f"{folder}/{seed}.json", "w") as f:
        json.dump(truth, f)


if __name__ == "__main__":
    if len(sys.argv) == 4:
        folder = sys.argv[3]
        os.makedirs(folder, exist_ok=True)
        with Pool(max(1, (os.cpu_count() or 4) - int(os.environ.get("SPARE", "0")))) as pool:
            pool.map(write_training, [(s, folder) for s in range(int(sys.argv[1]), int(sys.argv[2]))], chunksize=4)
        sys.exit()
    os.makedirs(OUT, exist_ok=True)
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 240
    for seed in range(count):
        image, truth = render(seed)
        image.save(f"{OUT}/{seed:03}.png")
        with open(f"{OUT}/{seed:03}.rgba", "wb") as f:
            f.write(image.convert("RGBA").tobytes())
        with open(f"{OUT}/{seed:03}.json", "w") as f:
            json.dump(truth, f)
    print(count, "planimetrie in", OUT)
