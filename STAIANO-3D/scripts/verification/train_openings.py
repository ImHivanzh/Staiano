"""Addestra la rete di porte e finestre su GPU: tmp/venv/Scripts/python.exe scripts/verification/train_openings.py
Legge tmp/train*/data-*.bin (opening-data.ts) e scrive src/domain/geometry/opening-model.json.
"""
import base64
import glob
import json

import numpy as np
import torch
from torch import nn

N = 32 * 32 + 32 * 16 + 3
torch.manual_seed(1)
rng = np.random.default_rng(1)
device = "cuda" if torch.cuda.is_available() else "cpu"

data = np.concatenate([np.fromfile(f, np.uint8).reshape(-1, N + 1) for f in sorted(glob.glob("tmp/train*/data-*.bin"))])
rng.shuffle(data)
print("device", device, "candidati", len(data), "per classe", np.bincount(data[:, N]), flush=True)
cut = len(data) // 25
valid, train = torch.from_numpy(data[:cut]), torch.from_numpy(data[cut:])
# Se non entra nella scheda resta in RAM e sale un lotto alla volta.
if train.numel() < 3e9:
    valid, train = valid.to(device), train.to(device)


def branch():
    layers, last = [], 1
    for channels in (8, 16, 32):
        layers += [nn.Conv2d(last, channels, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2)]
        last = channels
    return nn.Sequential(*layers, nn.Flatten())


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.wide, self.narrow = branch(), branch()
        self.head = nn.Sequential(nn.Linear(512 + 256 + 3, 96), nn.ReLU(), nn.Dropout(0.2), nn.Linear(96, 3))

    def forward(self, wide, narrow, extra):
        return self.head(torch.cat([self.wide(wide), self.narrow(narrow), extra], 1))


def batch(rows, flip):
    x = rows[:, :N].to(device).float() / 255
    y = rows[:, N].to(device).long()
    wide = x[:, :1024].reshape(-1, 1, 32, 32)
    narrow = x[:, 1024:1536].reshape(-1, 1, 16, 32)
    if flip:
        # Il muro si legge da entrambi i capi e da entrambi i lati.
        out = []
        for part in (wide, narrow):
            for axis in (2, 3):
                chosen = torch.rand(len(part), 1, 1, 1, device=device) < 0.5
                part = torch.where(chosen, part.flip(axis), part)
            out.append(part * (0.8 + 0.35 * torch.rand(len(part), 1, 1, 1, device=device)))
        wide, narrow = out
    return wide, narrow, x[:, 1536:] * 4, y


net = Net().to(device)
EPOCHS, SIZE = 30, 512
steps = len(train) // SIZE
optimiser = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=0.02)
schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 3e-3, total_steps=EPOCHS * steps)
for epoch in range(EPOCHS):
    net.train()
    order = torch.randperm(len(train), device=train.device)
    for at in range(steps):
        wide, narrow, extra, y = batch(train[order[at * SIZE : (at + 1) * SIZE]], True)
        loss = nn.functional.cross_entropy(net(wide, narrow, extra), y)
        optimiser.zero_grad()
        loss.backward()
        optimiser.step()
        schedule.step()
    if epoch % 3 == 2 or epoch == EPOCHS - 1:
        net.eval()
        with torch.no_grad():
            guesses, truth = [], []
            for at in range(0, len(valid), 4096):
                wide, narrow, extra, y = batch(valid[at : at + 4096], False)
                guesses.append(net(wide, narrow, extra).argmax(1))
                truth.append(y)
        guess, y = torch.cat(guesses), torch.cat(truth)
        hit = [round((guess[y == k] == k).float().mean().item(), 3) for k in range(3)]
        right = [round((y[guess == k] == k).float().mean().item(), 3) for k in range(3)]
        print(epoch + 1, "acc %.4f" % (guess == y).float().mean().item(), "richiamo", hit, "precisione", right, flush=True)


def pack(layer):
    w = layer.weight.detach().cpu().numpy().astype(np.float32)
    scale = float(np.abs(w).max()) / 127
    return {
        "shape": list(w.shape),
        "scale": scale,
        "w": base64.b64encode(np.round(w / scale).astype(np.int8).tobytes()).decode(),
        "b": [round(float(v), 5) for v in layer.bias.detach().cpu()],
    }


with open("src/domain/geometry/opening-model.json", "w") as f:
    json.dump(
        {
            "wide": [pack(l) for l in net.wide if isinstance(l, nn.Conv2d)],
            "narrow": [pack(l) for l in net.narrow if isinstance(l, nn.Conv2d)],
            "head": [pack(l) for l in net.head if isinstance(l, nn.Linear)],
        },
        f,
    )
