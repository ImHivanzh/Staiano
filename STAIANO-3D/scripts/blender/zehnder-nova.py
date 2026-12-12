"""Zehnder Nova (AEC-DATA): un elemento-profilo per fila, ripetuto dal viewer.

Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com.
Elaborazione e ridistribuzione di derivati coperte da consenso dichiarato
dall'operatore in sessione (2026-12-12, non verificato su documento); i
termini AEC-DATA (https://www.aec-data.com/en/licensing-conditions)
richiedono la citazione della fonte, riportata qui e in zehnder-sections.ts.

Sorgenti (download in tmp/preview/aec-zehnder/, non versionati):
  NV-180-10.3ds   (singola, 720x70x1800, 10 profili) -> zehnder-nova-element.glb
  NVV-180-10.3ds  (doppia,  720x81x1800, 10 profili) -> zehnder-nova-double-element.glb
Pagine: https://www.aec-data.com/en/download/zehnder/zehnder-nova/000-81-2619
(formati 3DS scaricati con le credenziali mass-download pubblicate da Zehnder).

Blender 5.2 non importa .3ds nativamente: questo script parsa i chunk 3DS,
ritaglia la cella di un profilo interno (lamelle frontali da 67 mm a passo
70,9 mm; taglio a metà intercapedine, collettori inclusi nella cella, staffe
a parete escluse perche' solo sui profili 2 e 9) e costruisce la mesh Blender
negli assi del viewer (X larghezza, Y altezza, Z profondita': fronte a Z=0,
verso il muro in negativo; origine X/Z al centro cella/altezza).
Misure elemento (mm): singola 70,9 x 1800 x 45,0; doppia 70,9 x 1800 x 53,1
(corpo senza staffe; catalogo ZNV 47 mm, ZNVV 55 mm: ingombro con 2 mm di
gioco a parete, il viewer allinea il fronte all'ingombro di catalogo).

Run: blender -b --factory-startup --python scripts/blender/zehnder-nova.py
     [-- --src FILE --out NAME --cell N]  (default: i due piloti sopra)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from aec_3ds import parse_3ds, world_verts, clip_x

import bpy

ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = ROOT / "tmp/preview/aec-zehnder"


def build_element(src, out_name, cell_index):
    parsed = parse_3ds(src)
    objects = parsed["objects"]
    body = max(objects, key=lambda o: len(o["verts"]))
    verts = world_verts(body, parsed["master_scale"])
    ymin = min(p[1] for p in verts)
    zmin = min(p[2] for p in verts)
    zmax = max(p[2] for p in verts)
    # lamelle frontali: facce a Y minima con larghezza X > 50 mm
    sheets = set()
    for f in body["faces"]:
        pts = [verts[i] for i in f]
        if all(p[1] < ymin + 2 for p in pts):
            xs = [p[0] for p in pts]
            if max(xs) - min(xs) > 50:
                sheets.add((round(min(xs), 2), round(max(xs), 2)))
    sheets = sorted(sheets)
    if not (0 < cell_index < len(sheets)):
        cell_index = len(sheets) // 2
    lo = (sheets[cell_index - 1][1] + sheets[cell_index][0]) / 2
    hi = (sheets[cell_index][1] + sheets[cell_index + 1][0]) / 2
    cx, cz = (lo + hi) / 2, (zmin + zmax) / 2

    tris = []
    for f in body["faces"]:
        poly = clip_x([verts[i] for i in f], lo, hi)
        for k in range(1, len(poly) - 1):
            tris.append((poly[0], poly[k], poly[k + 1]))
    # Assi viewer in Blender: bx=X, by=+Yraw (fronte a 0), bz=Zraw (altezza);
    # l'export glTF mappa (bx,bz,-by) -> fronte a Z>=0... in negativo verso il muro.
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
    size = (hi - lo, zmax - zmin, max(p[1] for t in tris for p in t) - ymin)
    print(f"Nova {out_name}: cella {cell_index} tris={len(tris)} "
          f"size_mm=({size[0]:.2f}x{size[1]:.2f}x{size[2]:.2f}) -> {out_path}")


jobs = [
    (SRC_DIR / "NV-180-10.3ds", "zehnder-nova-element.glb", 4),
    (SRC_DIR / "NVV-180-10.3ds", "zehnder-nova-double-element.glb", 4),
]
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if argv:
    opts = dict(zip(argv[::2], argv[1::2]))
    jobs = [(opts["--src"], opts["--out"], int(opts.get("--cell", 4)))]
for src, out_name, cell in jobs:
    build_element(src, out_name, cell)
