"""Maschere della rete dei muri per il banco: python scripts/verification/wall_masks.py CARTELLA"""
import glob
import json
import os
import sys

import numpy as np
import onnxruntime as ort
from PIL import Image

session = ort.InferenceSession(sys.argv[2] if len(sys.argv) > 2 else "public/models/plan-walls.onnx", providers=["CPUExecutionProvider"])
for path in glob.glob(f"{sys.argv[1]}/*.rgba"):
    with open(path[:-4] + "json") as f:
        truth = json.load(f)
    image = Image.frombytes("RGBA", (truth["width"], truth["height"]), open(path, "rb").read()).convert("RGB")
    scale = int(os.environ.get("WALL_SIDE", 1100)) / max(image.size)
    w, h = round(image.width * scale), round(image.height * scale)
    pad = np.full(((h + 15) // 16 * 16, (w + 15) // 16 * 16, 3), 255, np.uint8)
    pad[:h, :w] = np.asarray(image.resize((w, h), Image.BILINEAR))
    logits = session.run(None, {"image": pad.transpose(2, 0, 1)[None].astype(np.float32) / 255})[0][0, 0, :h, :w]
    mask = Image.fromarray(((logits > 0) * 255).astype(np.uint8)).resize(image.size, Image.BILINEAR)
    (np.asarray(mask) > 127).astype(np.uint8).tofile(path[:-4] + "mask")
