"""FloorPlanCAD (CC BY-NC 4.0, solo uso non commerciale) → ritagli per la rete.
Uso: python scripts/verification/floorplancad_data.py
Serve tmp/datasets/floorplancad/samples.json (mirror Voxel51/FloorPlanCAD);
le immagini vengono scaricate accanto. Ritagli in tmp/walls/900001-{x,y}.npy.
"""
import base64
import io
import json
import os
import random
import re
import urllib.request
import zlib
from multiprocessing import Pool

import numpy as np
from PIL import Image

ROOT = "tmp/datasets/floorplancad"
URL = "https://huggingface.co/datasets/Voxel51/FloorPlanCAD/resolve/main/"
CROP, PER_PLAN, GAP = 256, 3, 22  # GAP: spessore massimo di un muro, in pixel


def fill(lines):
    """Sono annotate le facce: il muro è lo spazio fra due linee vicine."""
    out = lines.copy()
    for source, target in ((lines, out), (lines.T, out.T)):
        for row in np.flatnonzero(source.any(1)):
            at = np.flatnonzero(source[row])
            for a, b in zip(at[:-1], at[1:]):
                if 1 < b - a <= GAP:
                    target[row, a:b] = True
    return out


def load(sample):
    name = os.path.basename(sample["filepath"])
    if not re.fullmatch(r"[\w-]+\.png", name):
        raise ValueError(name)
    path = f"{ROOT}/images/{name}"
    if not os.path.exists(path):
        data = urllib.request.urlopen(URL + "data/" + name, timeout=60).read()
        with open(path, "wb") as f:
            f.write(data)
    image = Image.open(path).convert("RGBA")
    paper = Image.new("RGB", image.size, "white")
    paper.paste(image, mask=image.split()[3])
    lines = np.zeros((image.height, image.width), bool)
    for d in sample["ground_truth"]["detections"]:
        if d["label"] != "wall" or "mask" not in d:
            continue
        raw = zlib.decompress(base64.b64decode(d["mask"]["$binary"]["base64"]))
        m = np.load(io.BytesIO(raw), allow_pickle=False) > 0
        left = round(d["bounding_box"][0] * image.width)
        top = round(d["bounding_box"][1] * image.height)
        part = lines[top : top + m.shape[0], left : left + m.shape[1]]
        part |= m[: part.shape[0], : part.shape[1]]
    return paper, fill(lines)


def crops(job):
    index, sample = job
    try:
        image, wall = load(sample)
    except Exception as error:
        print(sample["filepath"], error)
        return None
    rng = random.Random(index)
    scale = rng.uniform(0.9, 1.8)
    size = (round(image.width * scale), round(image.height * scale))
    x = np.asarray(image.resize(size, Image.BILINEAR))
    y = np.asarray(Image.fromarray(wall.astype(np.uint8) * 255).resize(size, Image.BILINEAR)) > 127
    out, tries = [], 0
    while len(out) < PER_PLAN and tries < 30:
        tries += 1
        left, top = rng.randrange(size[0] - CROP + 1), rng.randrange(size[1] - CROP + 1)
        part = y[top : top + CROP, left : left + CROP]
        # Le tavole hanno molto bianco: si preferiscono i ritagli con dei muri.
        if part.mean() > 0.01 or tries > 20:
            out.append((x[top : top + CROP, left : left + CROP], part))
    return np.stack([a for a, _ in out]), np.stack([b for _, b in out])


if __name__ == "__main__":
    os.makedirs(f"{ROOT}/images", exist_ok=True)
    os.makedirs("tmp/walls", exist_ok=True)
    with open(f"{ROOT}/samples.json", encoding="utf-8") as f:
        samples = [
            s for s in json.load(f)["samples"]
            if any(d["label"] == "wall" for d in s["ground_truth"]["detections"])
        ]
    with Pool(8) as pool:
        parts = [p for p in pool.map(crops, list(enumerate(samples)), chunksize=8) if p]
    np.save("tmp/walls/900001-x.npy", np.concatenate([p[0] for p in parts]))
    np.save("tmp/walls/900001-y.npy", np.concatenate([p[1] for p in parts]))
    print(len(parts), "tavole")
