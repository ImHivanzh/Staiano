"""Zehnder Yucca / Yucca Asym (AEC-DATA): GLB interi per taglia esatta di catalogo.

Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com.
Elaborazione e ridistribuzione di derivati coperte da consenso dichiarato
dall'operatore in sessione (2026-12-12, non verificato su documento); i
termini AEC-DATA (https://www.aec-data.com/en/licensing-conditions)
richiedono la citazione della fonte, riportata qui e in zehnder-sections.ts.

Yucca (YS/YSD) e Yucca Asym (YA/YAD) NON sono profili verticali ripetibili:
due collettori verticali Ø30 con tubi orizzontali Ø20 a passo 36 mm
(Yucca: alternati sinistra/destra dai collettori centrali; Asym: collettori
spostati a sinistra, tubi a tutta larghezza). Si esporta quindi il modello
intero della taglia, escludendo connessioni/tappi/staffe di estremita'
(componenti piccole ai capi: i raccordi posteriori Y-superano il corpo).
Corpo: YS/YA semplici 800x45,0x1772 / 578x45,0x1736 mm (catalogo 47 mm:
retro a -2 mm, il viewer allinea il fronte alla profondita' di catalogo,
come Nova). Il doppio YSD misura 60,0 mm contro 64 mm di catalogo (-4 mm,
oltre la tolleranza +/-2 mm): NON convertito, resta allo sketch.

Sorgenti (download in tmp/preview/aec-zehnder/yucca/, non versionati):
  YS-180-080.3ds  (800x82x1772 nominali) -> zehnder-yucca-ys-180-080.glb
  YA-170-060.3ds  (578x82x1736 nominali) -> zehnder-yucca-ya-170-060.glb
Pagine: https://www.aec-data.com/en/download/zehnder/zehnder-yucca/ys-180-080/000-81-1503-23134
        https://www.aec-data.com/en/download/zehnder/zehnder-yucca-asymmetric/ya-170-060/000-81-1504-23155
(formati 3DS scaricati con le credenziali mass-download pubblicate da Zehnder).

Assi viewer come nel pilota Nova (scripts/blender/zehnder-nova.py): Blender
(bx=X-centro, by=profondita' dal fronte, bz=Zraw-centro altezza); l'export
glTF mappa (bx,bz,-by): fronte a Z=0, corpo verso il muro in negativo.
Run: blender -b --factory-startup --python scripts/blender/zehnder-yucca.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from aec_3ds import parse_3ds, world_verts, bbox, components

import bpy

ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = ROOT / "tmp/preview/aec-zehnder/yucca"


def kept_faces(obj, scale):
    """Tubi orizzontali (X>400) e collettori verticali (Z>1000); via il resto."""
    verts = world_verts(obj, scale)
    keep = set()
    for comp in components(verts, obj["faces"]):
        bb = bbox([verts[i] for i in comp])
        if bb["size"][0] > 400 or bb["size"][2] > 1000:
            keep.update(comp)
    tris = []
    for f in obj["faces"]:
        if all(i in keep for i in f):
            tris.append(tuple(verts[i] for i in f))
    body = [verts[i] for i in keep]
    return tris, body


def build_whole(src, out_name):
    data = parse_3ds(src)
    tris, body = [], []
    for obj in data["objects"]:
        if not obj["verts"] or not obj["faces"]:
            continue
        t, b = kept_faces(obj, data["master_scale"])
        tris += t
        body += b
    bb = bbox(body)
    cx = (bb["min"][0] + bb["max"][0]) / 2
    cz = (bb["min"][2] + bb["max"][2]) / 2
    ymin = bb["min"][1]
    vv = []
    for tri in tris:
        for (x, y, z) in tri:
            vv.append(((x - cx) / 1000, (y - ymin) / 1000, (z - cz) / 1000))
    faces = [tuple(range(i, i + 3)) for i in range(0, len(vv), 3)]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new(out_name)
    mesh.from_pydata(vv, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(out_name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mat = bpy.data.materials.new("Verniciato")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.85, 0.86, 0.86, 1)
    bsdf.inputs["Roughness"].default_value = 0.35
    mesh.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    out_path = ROOT / "public/models/hvac" / out_name
    bpy.ops.export_scene.gltf(
        filepath=str(out_path), export_format="GLB",
        use_selection=True, use_active_scene=True, export_apply=True,
    )
    size = bb["size"]
    print(f"Yucca {out_name}: tris={len(tris)} size_mm=({size[0]:.2f}x{size[1]:.2f}x{size[2]:.2f}) -> {out_path}")


jobs = [
    (SRC_DIR / "YS-180-080.3ds", "zehnder-yucca-ys-180-080.glb"),
    (SRC_DIR / "YA-170-060.3ds", "zehnder-yucca-ya-170-060.glb"),
]
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if argv:
    opts = dict(zip(argv[::2], argv[1::2]))
    jobs = [(opts["--src"], opts["--out"])]
for src, out_name in jobs:
    build_whole(src, out_name)
