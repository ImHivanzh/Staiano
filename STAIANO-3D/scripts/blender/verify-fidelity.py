"""Misura e rende un GLB per la verifica di fedelta.

Controlla che l'ingombro del modello coincida con la quota di catalogo e produce
le viste ortografiche (fronte, lato, tre quarti) da confrontare con la foto
ufficiale. Il criterio e documentato in docs/FEDELTA-MODELLI-3D.md.

Run:
  blender -b --factory-startup --python scripts/blender/verify-fidelity.py -- \
      public/models/hvac/innova-farna-small-realistic.glb 650 440 131 \
      output/fidelity/farna-small
"""
from pathlib import Path
import json
import os
import sys

import bpy
from mathutils import Vector

TOLERANCE_MM = 1.0

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if len(argv) < 5:
    raise SystemExit("uso: <glb> <larghezza_mm> <altezza_mm> <profondita_mm> <cartella>")
root = Path(__file__).resolve().parents[2]
glb = Path(argv[0])
if not glb.is_absolute():
    glb = (root / glb).resolve()
expected = [float(value) for value in argv[1:4]]
# La cartella di uscita e relativa al repository, come il GLB: lanciando da un'altra
# cartella le viste non finiscono altrove.
out = Path(argv[4])
if not out.is_absolute():
    out = (root / out).resolve()
if not glb.is_file():
    raise SystemExit(f"GLB non trovato: {glb}")
out.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(glb))

meshes = [o for o in scene.objects if o.type == "MESH"]
if not meshes:
    raise SystemExit("nessuna mesh nel GLB")
corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
hi = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
# Blender importa il glTF con Z in alto: X = larghezza, Y = profondita, Z = altezza.
blender_size = (hi - lo) * 1000.0
size = [blender_size.x, blender_size.z, blender_size.y]
deviation = [abs(size[i] - expected[i]) for i in range(3)]
triangles = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
vertices = sum(len(o.data.vertices) for o in meshes)
images = {image.name: list(image.size) for image in bpy.data.images if image.source == "FILE" or image.packed_file}

report = {
    "glb": os.path.relpath(glb, root).replace("\\", "/"),
    "bytes": glb.stat().st_size,
    "objects": len(meshes),
    "vertices": vertices,
    "triangles": triangles,
    "materials": len(bpy.data.materials),
    "images": images,
    "expectedMm": expected,
    "measuredMm": [round(value, 2) for value in size],
    "deviationMm": [round(value, 2) for value in deviation],
    "withinTolerance": all(value <= TOLERANCE_MM for value in deviation),
}

# Luce da studio: ambiente chiaro, sole morbido e due area per leggere i raccordi.
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = scene.render.resolution_y = 720
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new("Studio")
scene.world.use_nodes = True
background = scene.world.node_tree.nodes["Background"]
background.inputs[0].default_value = (0.86, 0.87, 0.88, 1)
background.inputs[1].default_value = 1.0
bpy.ops.object.light_add(type="AREA", location=(1.2, -1.6, 1.4))
key = bpy.context.object
key.data.energy, key.data.size = 260, 1.6
bpy.ops.object.light_add(type="AREA", location=(-1.4, -0.9, 0.6))
fill = bpy.context.object
fill.data.energy, fill.data.size = 90, 1.8

center = (hi + lo) / 2
extent = max(size) / 1000.0 * 1.35
bpy.ops.object.camera_add(location=(0, -3, 0))
camera = bpy.context.object
camera.data.type = "ORTHO"
camera.data.ortho_scale = extent
scene.camera = camera


def aim(location):
    camera.location = location
    direction = center - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


views = {
    "fronte": (center.x, lo.y - 3.0, center.z),
    "lato": (hi.x + 3.0, center.y, center.z),
    "tre-quarti": (center.x + 2.2, lo.y - 2.6, center.z + 1.4),
    "alto": (center.x + 0.6, lo.y - 1.6, hi.z + 2.4),
}
# L'ortoscale segue l'ingombro proiettato della vista: con il massimo assoluto una
# macchina bassa e fonda dall'alto resterebbe piccola e decentrata.
spans = {
    "fronte": (size[0], size[1]),
    "lato": (size[2], size[1]),
    "tre-quarti": (size[0], size[2]),
    "alto": (size[0], size[2]),
}
for name, location in views.items():
    camera.data.ortho_scale = max(spans[name]) / 1000.0 * 1.25
    aim(Vector(location))
    scene.render.filepath = str(out / f"{name}.png")
    bpy.ops.render.render(write_still=True)

(out / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report, indent=2))
if not report["withinTolerance"]:
    raise SystemExit(
        "ingombro fuori tolleranza: misurato "
        + "x".join(f"{value:.1f}" for value in size)
        + " mm, atteso "
        + "x".join(f"{value:.1f}" for value in expected)
        + " mm"
    )
