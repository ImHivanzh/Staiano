#!/usr/bin/env python3
"""Estrae dal catalogo pubblico FAN Europe (Intec Indoor) gli apparecchi con flusso e potenza.

Uso (dalla radice di STAIANO-3D, mai dentro catalog-data/sources):
  python scripts/catalog-import/fan-europe-lighting.py [--pdf PDF] [--out JSON] [--report JSON]

Le quote d'ingombro non si leggono in modo affidabile dal layout: non entrano nel catalogo.
Ogni apparecchio nasce da un blocco codice / EAN / FANEU del catalogo. Si tiene
solo cio' che il PDF scrive: campo mancante = null, mai dedotto. Gli articoli senza
lumen o senza watt non entrano nel catalogo (servono al dimensionamento) e vanno
nel report con il motivo. Nessuna rete: il PDF e' gia' in catalog-data/sources.
"""
import argparse
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PDF = ROOT / "catalog-data/sources/fan-europe/cat_intec_indoor.pdf"
SOURCE_URL = "https://faneurope.it/wp-content/uploads/2026/06/cat_intec_indoor.pdf"
MANUFACTURER = "FAN Europe Lighting"
FANEU = re.compile(r"^FANEU\d{8}$")
EAN = re.compile(r"^\d{13}$")
CODE = re.compile(r"^[A-Z0-9][A-Z0-9.\-/]{3,}$")
# Prefisso del codice articolo -> categoria. Solo apparecchi di illuminazione generale.
CATEGORIES = {"INC": "recessed", "LED": "surface", "SPOT": "surface"}
# Filtro di plausibilita' sull'efficacia (lm/W): fuori da qui la riga letta non e' coerente.
MIN_EFFICACY, MAX_EFFICACY = 30, 200
NUM = r"\d+(?:[.,]\d+)?"


def number(text):
    return float(text.replace(",", "."))


def lines(words):
    """Parole raggruppate per riga (top vicino), ordinate da sinistra a destra."""
    rows = []
    for word in sorted(words, key=lambda w: (w["top"], w["x0"])):
        if rows and abs(rows[-1][0] - word["top"]) <= 3:
            rows[-1][1].append(word)
        else:
            rows.append([word["top"], [word]])
    return [" ".join(w["text"] for w in sorted(row, key=lambda w: w["x0"])) for _, row in rows]


def parse_block(text):
    """Campi tecnici di un blocco. Ogni campo assente resta None."""
    out = {"lumens": None, "watts": None, "beamDeg": None}
    m = re.search(rf"({NUM}(?:[.,]\d{{3}})?)\s*lm\b", text)
    if m:
        raw = m.group(1)
        out["lumens"] = number(raw.replace(".", "").replace(",", "")) if re.fullmatch(r"\d{1,3}[.,]\d{3}", raw) else number(raw)
    m = re.search(rf"(?:(\d+)\s*[xX×]\s*)?({NUM})\s*W\b", text)
    if m:
        out["watts"] = number(m.group(2)) * (int(m.group(1)) if m.group(1) else 1)
    m = re.search(r"(\d{1,3})\s*[°º]", text)
    if m and 5 <= int(m.group(1)) <= 180:  # 300° dei tubi T8 non e' un fascio
        out["beamDeg"] = int(m.group(1))
    return out


def extract(pdf_path):
    sha = hashlib.sha256(pdf_path.read_bytes()).hexdigest()
    products, skipped, seen = [], [], {}
    with pdfplumber.open(pdf_path) as pdf:
        for page_index, page in enumerate(pdf.pages):
            words = page.extract_words()
            anchors = [w for w in words if FANEU.match(w["text"])]
            for anchor in anchors:
                above = [
                    w for w in words
                    if abs(w["x0"] - anchor["x0"]) < 4 and 0 < anchor["top"] - w["top"] < 30
                ]
                ean = next((w for w in above if EAN.match(w["text"])), None)
                code = next(
                    (w for w in sorted(above, key=lambda w: anchor["top"] - w["top"], reverse=True) if CODE.match(w["text"]) and not EAN.match(w["text"])),
                    None,
                )
                if not code:
                    skipped.append({"page": page_index + 1, "id": anchor["text"], "reason": "codice articolo non trovato"})
                    continue
                column = [a for a in anchors if abs(a["x0"] - anchor["x0"]) < 40 and a["top"] > anchor["top"]]
                limit = min((a["top"] for a in column), default=anchor["top"] + 200) - 24
                block = [
                    w for w in words
                    if anchor["x0"] - 2 <= w["x0"] <= anchor["x0"] + 260 and code["top"] - 3 <= w["top"] <= limit
                ]
                text = "\n".join(lines(block))
                fields = parse_block(text)
                family_match = re.match(r"^[A-Z]+-([A-Z0-9]+)", code["text"])
                record = {
                    "id": anchor["text"],
                    "code": code["text"],
                    "ean": ean["text"] if ean else None,
                    "family": family_match.group(1) if family_match else None,
                    **fields,
                    "sourceMetadata": {
                        "manufacturer": MANUFACTURER,
                        "sourceUrl": SOURCE_URL,
                        "sha256": sha,
                        "page": page_index + 1,
                    },
                }
                prefix = record["code"].split("-")[0]
                missing = [k for k in ("lumens", "watts") if record[k] is None]
                if prefix not in CATEGORIES:
                    continue  # binari, strisce, accessori, sistemi lineari: fuori ambito
                record["category"] = CATEGORIES[prefix]
                if missing:
                    skipped.append({"page": page_index + 1, "id": record["id"], "code": record["code"], "reason": "manca " + ", ".join(missing)})
                elif not MIN_EFFICACY <= record["lumens"] / record["watts"] <= MAX_EFFICACY:
                    skipped.append({"page": page_index + 1, "id": record["id"], "code": record["code"], "reason": f"efficacia implausibile ({record['lumens'] / record['watts']:.0f} lm/W): da verificare a mano"})
                elif record["id"] in seen:
                    first = seen[record["id"]]
                    if (first["lumens"], first["watts"]) != (record["lumens"], record["watts"]):
                        skipped.append({"page": page_index + 1, "id": record["id"], "code": record["code"], "reason": "articolo ripetuto con valori diversi"})
                else:
                    seen[record["id"]] = record
                    products.append(record)
    return sha, products, skipped


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF)
    parser.add_argument("--out", type=Path, default=ROOT / "catalog-data/generated/fan-europe-lighting.staging.json")
    parser.add_argument("--apply", action="store_true", help="scrive anche catalog-data/generated/fan-europe-lighting.json")
    parser.add_argument("--report", type=Path, default=ROOT / "catalog-data/generated/fan-europe-lighting.report.json")
    args = parser.parse_args()
    if Path.cwd().resolve().is_relative_to((ROOT / "catalog-data/sources").resolve()):
        sys.exit("Eseguire dalla radice di STAIANO-3D, non dentro catalog-data/sources.")
    sha, products, skipped = extract(args.pdf)
    by_prefix = Counter(p["code"].split("-")[0] for p in products)
    skipped_prefix = Counter((s.get("code") or "?").split("-")[0] for s in skipped)
    catalog = {"manufacturer": MANUFACTURER, "sourceSha256": sha, "products": products}
    args.out.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.apply:
        final = ROOT / "catalog-data/generated/fan-europe-lighting.json"
        if final.exists():
            final.replace(final.with_suffix(".previous.json"))
        final.write_text(args.out.read_text(encoding="utf-8"), encoding="utf-8")
    args.report.write_text(
        json.dumps({"kept": len(products), "skipped": len(skipped), "keptByPrefix": by_prefix, "skippedByPrefix": skipped_prefix, "skippedItems": skipped}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"{len(products)} apparecchi tenuti, {len(skipped)} scartati")
    print("tenuti per prefisso:", dict(by_prefix))
    print("scartati per prefisso:", dict(skipped_prefix))


if __name__ == "__main__":
    main()
