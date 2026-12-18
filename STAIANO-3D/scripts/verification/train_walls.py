"""Rete dei muri: tmp/venv/Scripts/python.exe scripts/verification/train_walls.py
Legge tmp/walls/*.npy e scrive public/models/plan-walls.onnx.
"""
import glob
import sys

import numpy as np
import torch
from torch import nn

torch.manual_seed(1)
device = "cuda"


def block(a, b):
    return nn.Sequential(
        nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(),
        nn.Conv2d(b, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(),
    )


class UNet(nn.Module):
    def __init__(self, c=(24, 48, 96, 144, 192)):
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


def export(net, path):
    # L'esportatore chiede il pacchetto `onnx` solo per funzioni che qui non ci sono.
    from torch.onnx._internal.torchscript_exporter import onnx_proto_utils

    onnx_proto_utils._add_onnxscript_fn = lambda proto, _: proto
    torch.onnx.export(
        net.cpu().eval(), torch.zeros(1, 3, 256, 256), path,
        input_names=["image"], output_names=["walls"], opset_version=17, dynamo=False,
        dynamic_axes={"image": {2: "height", 3: "width"}, "walls": {2: "height", 3: "width"}},
    )


if len(sys.argv) > 1:  # `train_walls.py pesi.pt modello.onnx`: solo esportazione
    net = UNet()
    net.load_state_dict(torch.load(sys.argv[1]))
    export(net, sys.argv[2])
    sys.exit()

files = sorted(glob.glob("tmp/walls/*-x.npy"))
# Un blocco per file: concatenarli raddoppierebbe la memoria. Le piante vere
# (900000 CubiCasa5K, 900001 FloorPlanCAD) restano intere e contano doppio; di
# quelle sintetiche (le altre) bastano 5.000 ritagli per file.
real = [i for i, f in enumerate(files) if "-x.npy" in f and "9000" in f]


def load(path, i):
    return np.load(path) if i in real else np.array(np.load(path, mmap_mode="r")[:5000])


xs = [load(f, i) for i, f in enumerate(files)]
ys = [load(f.replace("-x.npy", "-y.npy"), i) for i, f in enumerate(files)]
starts = np.cumsum([0] + [len(x) for x in xs])
print("ritagli", starts[-1], flush=True)
order = torch.randperm(int(starts[-1]))
cut = max(64, len(order) // 40)
valid, train = order[:cut], order[cut:]
for i in real:
    train = torch.cat([train, train[(train >= int(starts[i])) & (train < int(starts[i + 1]))]])


def fetch(index):
    index = index.numpy()
    which = np.searchsorted(starts, index, "right") - 1
    x = np.stack([xs[w][i - starts[w]] for w, i in zip(which, index)])
    y = np.stack([ys[w][i - starts[w]] for w, i in zip(which, index)])
    return torch.from_numpy(x), torch.from_numpy(y)


def batch(index, augment):
    x, y = fetch(index)
    x = x.to(device).permute(0, 3, 1, 2).float() / 255
    y = y.to(device).float()[:, None]
    if augment:
        n = len(x)
        for axis in (2, 3):
            chosen = torch.rand(n, 1, 1, 1, device=device) < 0.5
            x = torch.where(chosen, x.flip(axis), x)
            y = torch.where(chosen, y.flip(axis), y)
        chosen = torch.rand(n, 1, 1, 1, device=device) < 0.5
        x = torch.where(chosen, x.transpose(2, 3), x)
        y = torch.where(chosen, y.transpose(2, 3), y)
        # Tinte, contrasto e grana diversi da quelli del generatore.
        chosen = torch.rand(n, 1, 1, 1, device=device) < 0.3
        x = torch.where(chosen, x[:, torch.randperm(3, device=device)], x)
        x = 1 - (1 - x) * (0.7 + 0.6 * torch.rand(n, 1, 1, 1, device=device))
        x = x + 0.02 * torch.randn_like(x)
        x = x.clamp(0, 1)
    return x, y


net = UNet().to(device)
EPOCHS, SIZE = 22, 32
steps = len(train) // SIZE
optimiser = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=0.01)
schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 2e-3, total_steps=EPOCHS * steps)
scaler = torch.amp.GradScaler()
for epoch in range(EPOCHS):
    net.train()
    shuffled = train[torch.randperm(len(train))]
    for at in range(steps):
        x, y = batch(shuffled[at * SIZE : (at + 1) * SIZE], True)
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
        schedule.step()
    if epoch % 3 == 2 or epoch == EPOCHS - 1:
        net.eval()
        inter = union = 0
        with torch.no_grad():
            for at in range(0, len(valid), SIZE):
                x, y = batch(valid[at : at + SIZE], False)
                p = net(x) > 0
                inter += (p & (y > 0.5)).sum().item()
                union += (p | (y > 0.5)).sum().item()
        print(epoch + 1, "IoU %.4f" % (inter / union), flush=True)

torch.save(net.state_dict(), "tmp/walls/net.pt")
export(net, "public/models/plan-walls.onnx")
print("onnx scritto")
