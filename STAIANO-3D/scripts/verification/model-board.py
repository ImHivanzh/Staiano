"""Tavola di confronto foto ufficiale / render del modello, per la verifica di fedelta.

Uso (Python di sistema, richiede Pillow):
  python scripts/verification/model-board.py output/fidelity/farna.jpg \
      assets/references/2026-11-28/innova-farna-small-big.jpg "Foto ufficiale" \
      output/fidelity/farna-big/fronte.png "Render fronte"

Le immagini vengono scalate alla stessa altezza, affiancate e separate da una riga.
La tavola non prova nulla da sola: serve a leggere silhouette, proporzioni e
posizione dei dettagli contro la fonte.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HEIGHT = 640
PADDING = 24
LABEL = 22


def load(path: Path) -> Image.Image:
    image = Image.open(path).convert("RGB")
    ratio = HEIGHT / image.height
    return image.resize((max(1, round(image.width * ratio)), HEIGHT), Image.LANCZOS)


def main(argv: list[str]) -> int:
    if len(argv) < 4 or (len(argv) - 2) % 2:
        raise SystemExit("uso: <uscita.jpg> <immagine> <etichetta> [<immagine> <etichetta> ...]")
    out = Path(argv[1])
    panels = [load(Path(argv[i])) for i in range(2, len(argv), 2)]
    labels = [argv[i] for i in range(3, len(argv), 2)]
    width = sum(panel.width for panel in panels) + PADDING * (len(panels) + 1)
    height = HEIGHT + PADDING * 2 + LABEL
    board = Image.new("RGB", (width, height), (28, 30, 32))
    draw = ImageDraw.Draw(board)
    try:
        font = ImageFont.truetype("segoeui.ttf", LABEL)
    except OSError:
        font = ImageFont.load_default()
    x = PADDING
    for panel, label in zip(panels, labels):
        board.paste(panel, (x, PADDING))
        draw.text((x, PADDING + HEIGHT + 6), label, fill=(225, 228, 230), font=font)
        x += panel.width + PADDING
    out = Path(argv[1])
    out.parent.mkdir(parents=True, exist_ok=True)
    board.save(out, quality=90)
    print(f"tavola: {out} ({board.width}x{board.height})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
