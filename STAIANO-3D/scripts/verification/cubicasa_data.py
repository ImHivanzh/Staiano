"""CubiCasa5K (CC BY-NC-SA 4.0, solo uso non commerciale) → dati per le reti.
Uso: python scripts/verification/cubicasa_data.py
Ritagli di train in tmp/walls/900000-{x,y}.npy; piante di test in tmp/cubi-test/.
"""
import json
import os
import random
import xml.etree.ElementTree as ET
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw

ROOT = "tmp/datasets/cubicasa/extracted/cubicasa5k"
SIDE, CROP, PER_PLAN = 1100, 256, 8


def polygons(folder, size):
    """Maschera dei muri senza le aperture, più i rettangoli delle aperture."""
    tree = ET.parse(f"{folder}/model.svg")
    walls, openings = [], []
    for group in tree.iter():
        kind = (group.get("class") or group.get("id") or "").split(" ")[0]
        if kind not in ("Wall", "Door", "Window"):
            continue
        for child in group:
            if child.tag.rsplit("}", 1)[-1] != "polygon":
                continue
            points = [tuple(map(float, p.split(","))) for p in child.get("points", "").split()]
            if len(points) >= 3:
                (walls if kind == "Wall" else openings).append((kind, points))
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    for _, points in walls:
        draw.polygon(points, fill=255)
    for _, points in openings:
        draw.polygon(points, fill=0)
    return mask, openings


def load(name):
    folder = ROOT + name.rstrip("/")
    image = Image.open(f"{folder}/F1_scaled.png")
    paper = Image.new("RGB", image.size, "white")
    paper.paste(image, mask=image.convert("RGBA").split()[3])
    return (paper, *polygons(folder, paper.size))


def crops(job):
    index, name = job
    try:
        image, mask, _ = load(name)
    except Exception as error:  # qualche campione del dataset è malformato
        print(name, error)
        return None
    rng = random.Random(index)
    scale = SIDE / max(image.size) * rng.uniform(0.7, 1.3)
    size = (max(CROP, round(image.width * scale)), max(CROP, round(image.height * scale)))
    x = np.asarray(image.resize(size, Image.BILINEAR))
    y = np.asarray(mask.resize(size, Image.BILINEAR)) > 127
    out = []
    for _ in range(PER_PLAN):
        left, top = rng.randrange(size[0] - CROP + 1), rng.randrange(size[1] - CROP + 1)
        out.append((x[top : top + CROP, left : left + CROP], y[top : top + CROP, left : left + CROP]))
    return np.stack([a for a, _ in out]), np.stack([b for _, b in out])


def test_plan(job):
    index, name = job
    try:
        image, mask, openings = load(name)
    except Exception as error:
        print(name, error)
        return
    # Come nell'importazione: il lato lungo non supera 2200 pixel.
    factor = min(1.0, 2200 / max(image.size))
    size = (round(image.width * factor), round(image.height * factor))
    image, mask = image.resize(size, Image.LANCZOS), mask.resize(size, Image.BILINEAR)
    openings = [(k, [(x * factor, y * factor) for x, y in p]) for k, p in openings]
    base = f"tmp/cubi-test/{index:04}"
    with open(base + ".rgba", "wb") as f:
        f.write(image.convert("RGBA").tobytes())
    (np.asarray(mask) > 127).astype(np.uint8).tofile(base + ".truth")
    with open(base + ".json", "w") as f:
        json.dump({"name": name, "width": image.width, "height": image.height,
                   "openings": [{"type": k.lower(), "points": p} for k, p in openings]}, f)


def names(split):
    with open(f"{ROOT}/{split}.txt") as f:
        return [line.strip() for line in f if line.strip()]


if __name__ == "__main__":
    os.makedirs("tmp/walls", exist_ok=True)
    os.makedirs("tmp/cubi-test", exist_ok=True)
    with Pool(max(1, (os.cpu_count() or 4) - 2)) as pool:
        parts = [p for p in pool.map(crops, list(enumerate(names("train"))), chunksize=4) if p]
        np.save("tmp/walls/900000-x.npy", np.concatenate([p[0] for p in parts]))
        np.save("tmp/walls/900000-y.npy", np.concatenate([p[1] for p in parts]))
        print(len(parts), "piante di train")
        pool.map(test_plan, list(enumerate(names("test"))), chunksize=4)
