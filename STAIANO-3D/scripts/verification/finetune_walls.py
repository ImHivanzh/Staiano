"""Rifinitura breve della rete in uso, ripassando di più i ritagli reali che sbaglia:
tmp/venv/Scripts/python.exe scripts/verification/finetune_walls.py [minuti]
Scrive tmp/walls/plan-walls-ft.onnx (il modello in uso non viene toccato).
"""
import sys
import time

import numpy as np
import torch
from torch import nn

from onnx_weights import read

torch.manual_seed(1)
MINUTES = float(sys.argv[1]) if len(sys.argv) > 1 else 20
SIZE = 48


def block(a, b):
    return nn.Sequential(nn.Conv2d(a, b, 3, padding=1), nn.ReLU(), nn.Conv2d(b, b, 3, padding=1), nn.ReLU())


class UNet(nn.Module):
    """Come quella di train_walls.py, con la BatchNorm già fusa nelle convoluzioni."""

    def __init__(self, c=(16, 32, 64, 96, 128)):
        super().__init__()
        self.down = nn.ModuleList(block(a, b) for a, b in zip((3,) + c[:-1], c))
        self.up = nn.ModuleList(block(a + b, a) for a, b in zip(c[:-1], c[1:]))
        self.head = nn.Conv2d(c[0], 1, 1)

    def forward(self, x):
        skips = []
        for i, layer in enumerate(self.down):
            x = layer(nn.functional.max_pool2d(x, 2) if i else x)
            skips.append(x)
        for i in range(len(self.up) - 1, -1, -1):
            x = nn.functional.interpolate(x, scale_factor=2.0, mode="nearest")
            x = self.up[i](torch.cat([skips[i], x], 1))
        return self.head(x)


net = UNet()
weights, nodes = read("public/models/plan-walls.onnx")
# Le convoluzioni del grafo sono in ordine di esecuzione: discesa, poi salita dal fondo.
convs = [m for b in net.down for m in b if isinstance(m, nn.Conv2d)]
convs += [m for b in reversed(net.up) for m in b if isinstance(m, nn.Conv2d)]
convs.append(net.head)
for module, (_, inputs) in zip(convs, [n for n in nodes if n[0] == "Conv"], strict=True):
    for target, name in zip((module.weight, module.bias), inputs[1:], strict=True):
        assert target.shape == weights[name].shape, name
        target.data = torch.from_numpy(weights[name])
net = net.cuda()

# Piante vere intere (CubiCasa5K train, FloorPlanCAD) e un po' di sintetiche.
real = [(np.load(f"tmp/walls/{n}-x.npy"), np.load(f"tmp/walls/{n}-y.npy")) for n in (900000, 900001)]
synth = [tuple(np.array(np.load(f"tmp/walls/{n}-{k}.npy", mmap_mode="r")[:5000]) for k in "xy") for n in (1000, 40000)]
files = real + synth
starts = np.cumsum([0] + [len(x) for x, _ in files])
reals = int(starts[len(real)])


def batch(index, augment=False):
    which = np.searchsorted(starts, index, "right") - 1
    x = torch.from_numpy(np.stack([files[w][0][i - starts[w]] for w, i in zip(which, index)]))
    y = torch.from_numpy(np.stack([files[w][1][i - starts[w]] for w, i in zip(which, index)]))
    x = x.cuda().permute(0, 3, 1, 2).float() / 255
    y = y.cuda().float()[:, None]
    if augment:
        n = len(x)
        for axis in (2, 3):
            chosen = torch.rand(n, 1, 1, 1, device="cuda") < 0.5
            x = torch.where(chosen, x.flip(axis), x)
            y = torch.where(chosen, y.flip(axis), y)
        chosen = torch.rand(n, 1, 1, 1, device="cuda") < 0.5
        x = torch.where(chosen, x.transpose(2, 3), x)
        y = torch.where(chosen, y.transpose(2, 3), y)
        x = 1 - (1 - x) * (0.7 + 0.6 * torch.rand(n, 1, 1, 1, device="cuda"))
        x = (x + 0.02 * torch.randn_like(x)).clamp(0, 1)
    return x, y


def score(index):
    """IoU di ogni ritaglio; NaN se è quasi senza muri."""
    net.eval()
    out = []
    with torch.no_grad():
        for at in range(0, len(index), SIZE):
            x, y = batch(index[at : at + SIZE])
            p, t = net(x) > 0, y > 0.5
            iou = (p & t).sum((1, 2, 3)) / (p | t).sum((1, 2, 3)).clamp(min=1)
            iou[t.float().mean((1, 2, 3)) < 0.01] = float("nan")
            out.append(iou.cpu())
    return torch.cat(out).numpy()


rng = np.random.default_rng(1)
valid = rng.choice(reals, 2000, replace=False)
train = np.setdiff1d(np.arange(starts[-1]), valid)
print("IoU iniziale %.4f" % np.nanmean(score(valid)), flush=True)
pool = train[train < reals]
ious = score(pool)
hard = pool[ious < np.nanquantile(ious, 0.3)]
print("ritagli difficili", len(hard), flush=True)
train = np.concatenate([train, hard, hard])

LR = 3e-4
optimiser = torch.optim.AdamW(net.parameters(), lr=LR, weight_decay=0.01)
scaler = torch.amp.GradScaler()
start, step = time.time(), 0
order = rng.permutation(train)
while (done := (time.time() - start) / (MINUTES * 60)) < 1:
    at = (step * SIZE) % (len(order) - SIZE)
    step += 1
    # Rampa iniziale, poi discesa a coseno fino allo scadere del tempo.
    for group in optimiser.param_groups:
        group["lr"] = LR * min(1, step / 200) * (1 + np.cos(np.pi * done)) / 2
    net.train()
    x, y = batch(order[at : at + SIZE], True)
    with torch.autocast("cuda"):
        out = net(x)
    out = out.float()
    p = out.sigmoid()
    dice = 1 - (2 * (p * y).sum() + 1) / (p.sum() + y.sum() + 1)
    loss = nn.functional.binary_cross_entropy_with_logits(out, y) + dice
    optimiser.zero_grad()
    scaler.scale(loss).backward()
    scaler.step(optimiser)
    scaler.update()
    if step % 250 == 0:
        print(step, "%.0f%% IoU %.4f" % (done * 100, np.nanmean(score(valid))), flush=True)

print("IoU finale %.4f, passi %d" % (np.nanmean(score(valid)), step), flush=True)
from torch.onnx._internal.torchscript_exporter import onnx_proto_utils

onnx_proto_utils._add_onnxscript_fn = lambda proto, _: proto
torch.onnx.export(
    net.cpu().eval(), torch.zeros(1, 3, 256, 256), "tmp/walls/plan-walls-ft.onnx",
    input_names=["image"], output_names=["walls"], opset_version=17, dynamo=False,
    dynamic_axes={"image": {2: "height", 3: "width"}, "walls": {2: "height", 3: "width"}},
)
print("onnx scritto")
