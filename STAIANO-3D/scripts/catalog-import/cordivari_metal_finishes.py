"""Finiture metalliche Cordivari di fabbrica (cromato, inox, ottone, rame antico).

Le schede prodotto di queste famiglie non prevedono la gamma verniciata: ricevono
solo la loro finitura metallica di corpo. Valvole/detentori e copritubo riusano le
finiture accessorio Kristal già registrate (cordivari-valve-* / cordivari-pipe-*),
estese alle nuove famiglie. Registrazione idempotente su radiator-finishes.json:
chiamata da cordivari_towel.register_finishes e da cordivari_living.register_living_finishes.
"""

SOURCE_URL = "https://www.cordivari.it/wp-content/uploads/2023/10/Catalogo-Radiatori-e-Scaldasalviette-IT-2025.pdf"
PREVIEW_NOTE = "Campione indicativo per anteprima 3D; nessuna equivalenza colorimetrica certificata RAL. Texture e metallizzazione non sono riprodotte dal colore uniforme."

# id finitura corpo -> (code, label, colorHex indicativo)
METAL_BODY_FINISHES = {
    "cordivari-body-chrome": ("chrome", "Cromato", "#d9dee2"),
    "cordivari-body-inox-polished": ("inox-polished", "Inox lucido", "#ccd0d3"),
    "cordivari-body-inox-satin": ("inox-satin", "Inox satinato", "#b4b8ba"),
    "cordivari-body-brass": ("brass", "Ottone", "#b08d4f"),
    "cordivari-body-antique-copper": ("antique-copper", "Rame antico", "#8a5a3c"),
}

# id famiglia -> (alias esatti di catalogo, finitura corpo, valvola/detentore, copritubo)
METAL_FAMILIES = {
    "cordivari-chrome-towels": (
        ["Lisa 22 cromato", "Lisa 25 cromato", "Gloria 22 cromato"],
        "cordivari-body-chrome", "cordivari-valve-polished", "cordivari-pipe-polished",
    ),
    "cordivari-inox-polished": (
        ["Alessandra inox lucido", "Elen 18 inox lucido", "Elen 18 Wide inox lucido",
         "Elen 22 inox lucido", "Laura inox lucido", "Leila inox lucido", "Sandy inox lucido",
         "Giada 18 inox lucido orizzontale", "Giada 18 inox lucido verticale"],
        "cordivari-body-inox-polished", "cordivari-valve-polished", "cordivari-pipe-polished",
    ),
    "cordivari-inox-satin": (
        ["Alessandra inox satinato", "Elen 18 inox satinato", "Elen 22 inox satinato",
         "Laura inox satinato",
         "Giada 18 inox satinato orizzontale", "Giada 18 inox satinato verticale"],
        "cordivari-body-inox-satin", "cordivari-valve-satin", "cordivari-pipe-satin",
    ),
    "cordivari-brass": (
        ["Laura ottone"],
        "cordivari-body-brass", "cordivari-valve-brass", "cordivari-pipe-bronze",
    ),
    "cordivari-antique-copper": (
        ["Laura rame antico"],
        "cordivari-body-antique-copper", "cordivari-valve-antique-copper", "cordivari-pipe-antique-copper",
    ),
}


def _add_availability(catalog, finish_id, role, family_id):
    finish = next((f for f in catalog["finishes"] if f["id"] == finish_id), None)
    if finish is None:
        raise AssertionError(f"finitura accessorio mancante: {finish_id}")
    finish["supportedRoles"] = finish.get("supportedRoles") or []
    if role not in finish["supportedRoles"]:
        finish["supportedRoles"].append(role)
    families = finish.setdefault("availability", {}).setdefault(role, [])
    if family_id not in families:
        families.append(family_id)


def register_metal_finishes(catalog):
    """Registra in-place le famiglie metalliche Cordivari (idempotente)."""
    for finish_id, (code, label, color_hex) in METAL_BODY_FINISHES.items():
        if finish_id not in {f["id"] for f in catalog["finishes"]}:
            catalog["finishes"].append({
                "id": finish_id,
                "manufacturer": "Cordivari",
                "code": code,
                "label": label,
                "colorHex": color_hex,
                "kind": "metal",
                "supportedRoles": ["body"],
                "availability": {"body": []},
                "sourceId": "cordivari-colours",
                "sourcePage": None,
                "previewMethod": "representative-display",
                "previewNote": PREVIEW_NOTE,
                "availabilityNote": "Finitura metallica di fabbrica della famiglia (scheda prodotto); nessuna gamma verniciata.",
                "sourceUrl": SOURCE_URL,
            })
    for family_id, (aliases, body, valve, pipe_cover) in METAL_FAMILIES.items():
        existing = next((f for f in catalog["families"] if f["id"] == family_id), None)
        if existing is None:
            catalog["families"].append({
                "id": family_id,
                "manufacturer": "Cordivari",
                "aliases": list(aliases),
                "defaultFinishIds": {
                    "body": body,
                    "valve": valve,
                    "lockshield": valve,
                    "pipeCover": pipe_cover,
                },
                "note": "",
            })
        else:
            existing["aliases"] += [a for a in aliases if a not in existing["aliases"]]
            existing["defaultFinishIds"].update({
                "body": body,
                "valve": valve,
                "lockshield": valve,
                "pipeCover": pipe_cover,
            })
        _add_availability(catalog, body, "body", family_id)
        _add_availability(catalog, valve, "valve", family_id)
        _add_availability(catalog, valve, "lockshield", family_id)
        _add_availability(catalog, pipe_cover, "pipeCover", family_id)
    return catalog
