"""Ritagli di planimetria con la maschera dei muri, per addestrare la rete.
Uso: python scripts/verification/wall_data.py DA A → tmp/walls/DA-{x,y}.npy
"""
import math
import os
import random
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw

from plan_bench import render

SIDE = 1100  # lato lungo a cui lavora la rete
CROP = 256
PER_PLAN = 6


def mask_of(truth):
    mask = Image.new("L", (truth["width"], truth["height"]), 0)
    draw = ImageDraw.Draw(mask)

    def quad(a, b, t, fill, ext):
        length = math.dist(a, b)
        ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = -uy * t / 2, ux * t / 2
        a = (a[0] - ux * ext, a[1] - uy * ext)
        b = (b[0] + ux * ext, b[1] + uy * ext)
        draw.polygon([(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)], fill=fill)

    for wall in truth["walls"]:
        quad(wall["a"], wall["b"], wall["t"], 255, wall["t"] / 2)
    # Le aperture non sono muratura.
    for opening in truth["openings"]:
        a, b = opening["a"], opening["b"]
        thick = max(
            (w["t"] for w in truth["walls"] if near(opening, w)),
            default=20,
        )
        quad(a, b, thick + 4, 0, 0)
    return mask


def near(opening, wall):
    (ax, ay), (bx, by) = wall["a"], wall["b"]
    mx = (opening["a"][0] + opening["b"][0]) / 2
    my = (opening["a"][1] + opening["b"][1]) / 2
    dx, dy = bx - ax, by - ay
    u = max(0, min(1, ((mx - ax) * dx + (my - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(mx - ax - u * dx, my - ay - u * dy) < 3


def crops(seed):
    image, truth = render(seed)
    mask = mask_of(truth)
    rng = random.Random(seed)
    scale = SIDE / max(image.size) * rng.uniform(0.8, 1.25)
    size = (max(CROP, round(image.width * scale)), max(CROP, round(image.height * scale)))
    x = np.asarray(image.resize(size, Image.BILINEAR))
    y = np.asarray(mask.resize(size, Image.BILINEAR)) > 127
    out = []
    for _ in range(PER_PLAN):
        left, top = rng.randrange(size[0] - CROP + 1), rng.randrange(size[1] - CROP + 1)
        out.append((x[top : top + CROP, left : left + CROP], y[top : top + CROP, left : left + CROP]))
    return np.stack([a for a, _ in out]), np.stack([b for _, b in out])


if __name__ == "__main__":
    first, last = int(sys.argv[1]), int(sys.argv[2])
    os.makedirs("tmp/walls", exist_ok=True)
    with Pool(max(1, (os.cpu_count() or 4) - 2)) as pool:
        parts = pool.map(crops, range(first, last), chunksize=4)
    np.save(f"tmp/walls/{first}-x.npy", np.concatenate([p[0] for p in parts]))
    np.save(f"tmp/walls/{first}-y.npy", np.concatenate([p[1] for p in parts]))
    print((last - first) * PER_PLAN, "ritagli")
