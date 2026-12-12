"""Innova DUCTO, DUCTO MULTI e DUCTO MULTI THIN: ricostruzione dalle foto ufficiali.

Forme da public/catalog-assets/fan-coils/innova-ducto-*.jpg e quote di catalogo
(innova-ducto-fnc-*, innova-ducto-multi-fnc-*, innova-ducto-multi-thin-fnc-*).
Mandata DN 160 maschio e ripresa rettangolare dalle schede; filtri, attacchi
idraulici e viti sono ricostruzioni illustrative dentro l'ingombro dichiarato.

Regola: nessuna parte esce dall'ingombro di catalogo. Il corpo e quindi piu
corto di quanto sporgono guarnizioni e attacchi, cosi il GLB si scala 1:1 sulle
quote del prodotto. Per i MULTI esce un GLB per larghezza: l'imbocco tondo non
deve ovalizzarsi con la scala in X del viewer.

Run: blender -b --factory-startup --python scripts/blender/innova-ducto.py
"""
from pathlib import Path
import math

import bpy

ROOT = Path(__file__).resolve().parents[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Innova Ducto"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


# Lamiera verniciata: la vernice e dielettrica (vedi docs/3d-realism.md).
sheet = mat("Lamiera verniciata", (0.79, 0.80, 0.79), 0.0, 0.38)
dark = mat("Guarnizione", (0.045, 0.05, 0.05), 0.0, 0.72)
rubber = mat("Gomma nera", (0.02, 0.022, 0.022), 0.0, 0.85)
brass = mat("Ottone", (0.72, 0.52, 0.22), 1.0, 0.32)
filter = mat("Filtro grigio", (0.52, 0.54, 0.54), 0.0, 0.9)
steel = mat("Acciaio zincato", (0.62, 0.64, 0.645), 0.9, 0.34)


def box(coll, name, loc, dims, material, bevel=0.0, segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    for old in list(o.users_collection):
        old.objects.unlink(o)
    coll.objects.link(o)
    o.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(material)
    if bevel:
        b = o.modifiers.new("Raccordi", "BEVEL")
        b.width, b.segments = bevel, segments
        o.modifiers.new("Normali", "WEIGHTED_NORMAL")
    return o


def cylinder(coll, name, loc, radius, length, material, axis="Y", vertices=24):
    rotation = (math.pi / 2, 0, 0) if axis == "Y" else ((0, math.pi / 2, 0) if axis == "X" else (0, 0, 0))
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=length, location=loc, rotation=rotation)
    o = bpy.context.object
    o.name = name
    for old in list(o.users_collection):
        old.objects.unlink(o)
    coll.objects.link(o)
    o.data.materials.append(material)
    return o


def export(coll, filename):
    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(coll.objects))
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "public/models/hvac" / filename),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
    )
    coll.hide_render = coll.hide_viewport = True
    print(f"{filename}: ok")


def casing(coll, w, h, d, y_center=0.0, x_center=0.0):
    front = y_center - d / 2
    # dimensions in Blender: X larghezza, Y profondita, Z altezza.
    box(coll, "Corpo", (x_center, y_center, 0), (w, d, h), sheet, 0.004, 2)
    for z in (h * 0.28, -h * 0.28):
        box(coll, "Giunto pannello", (x_center, front + 0.0006, z), (w - 0.06, 0.0012, 0.0012), dark)
    for x in (x_center - w * 0.32, x_center + w * 0.32):
        box(coll, "Giunto verticale", (x, front + 0.0006, 0), (0.0012, 0.0012, h - 0.05), dark)
    screws(coll, w, h, d, y_center, x_center)


def screws(coll, w, h, d, y_center=0.0, x_center=0.0):
    for i in range(6):
        x = x_center - w / 2 + 0.05 + i * (w - 0.10) / 5
        cylinder(coll, "Vite", (x, y_center - d * 0.22, h / 2 - 0.0006), 0.0045, 0.0012, dark, "Z", 10)


def hydraulic(coll, x_face, h, length=0.012):
    """Attacchi 3/4" EK e scarico condensa sul fianco destro, dentro l'ingombro."""
    for z, radius, material in ((h * 0.18, 0.012, brass), (-h * 0.18, 0.012, brass), (-h * 0.02, 0.010, rubber)):
        cylinder(coll, "Attacco", (x_face + length / 2, 0, z), radius, length, material, "X", 16)
        cylinder(coll, "Ghiera", (x_face + 0.002, 0, z), radius * 1.5, 0.004, material, "X", 16)


def build_ducto(w, h, d, name, filename):
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    body_w = w - 0.024
    casing(coll, body_w, h, d)
    hydraulic(coll, body_w / 2, h)
    # Filtro estraibile a scomparsa sul fianco sinistro: cornice, rete, alette.
    x_face = -body_w / 2
    box(coll, "Cornice filtro", (x_face - 0.006, 0, 0), (0.012, d - 0.05, h - 0.05), sheet, 0.002)
    box(coll, "Filtro", (x_face - 0.010, 0, 0), (0.004, d - 0.09, h - 0.09), filter)
    export(coll, filename)


def build_multi(w, h, d, name, filename, body_depth, zones):
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    # Corpo piu corto di 12 mm e spostato di -6 mm: gli attacchi idraulici
    # (12 mm) finiscono esattamente sul filo di catalogo a destra e gli
    # attuatori sul filo a sinistra (prima il corpo era spostato di +6 mm
    # e gli attacchi uscivano di 12 mm oltre la larghezza di catalogo).
    body_w, x_center = w - 0.012, -0.006
    casing(coll, body_w, h, body_depth, y_center=(d - body_depth) / 2, x_center=x_center)
    hydraulic(coll, x_center + body_w / 2, h)
    # Mandate DN 160 maschio: una per zona di catalogo (600->2, 800->3,
    # 1000->4, 1200->5). Passo = 72% del corpo diviso (zone-1): guarnizione
    # da 172 mm sempre dentro il passo (minimo 255 mm sulla 1200).
    spacing = body_w * 0.72 / (zones - 1) if zones > 1 else 0.0
    for i in range(zones):
        x = (i - (zones - 1) / 2) * spacing
        cylinder(coll, "Bocchetta mandata", (x, -d / 2 + 0.024, 0), 0.080, 0.048, steel, "Y", 28)
        cylinder(coll, "Guarnizione bocchetta", (x, -d / 2 + 0.010, 0), 0.086, 0.020, rubber, "Y", 28)
        cylinder(coll, "Interno bocchetta", (x, -d / 2 + 0.047, 0), 0.072, 0.002, dark, "Y", 28)
    # Serrande di zona sul fianco sinistro: una per zona, arco complessivo
    # 60% della profondita come nel riferimento a quattro serrande.
    step = (d * 0.60) / (zones - 1) if zones > 1 else 0.0
    for i in range(zones):
        y = (i - (zones - 1) / 2) * step
        box(coll, "Attuatore", (x_center - body_w / 2 + 0.017, y, h * 0.06), (0.034, d * 0.14, h * 0.34), rubber, 0.003)
    # Ripresa rettangolare sull'estradosso, con traversini.
    bw = w * 0.87
    box(coll, "Ripresa", (0, 0, h / 2 - 0.0009), (bw, d * 0.28, 0.0012), dark)
    for i in range(5):
        y = -d * 0.14 + i * (d * 0.28) / 4
        box(coll, "Traversino ripresa", (0, y, h / 2 - 0.0008), (bw, 0.002, 0.0016), sheet)
    export(coll, filename)


# Ducto standard e THIN: un GLB per larghezza di catalogo (590..1440 mm),
# come i MULTI: un unico riferimento da 990 mm stirato deformava filtro e
# attacchi laterali fino a 1,45x.
for suffix, w in ((400, 0.590), (600, 0.790), (800, 0.990), (1000, 1.190), (1200, 1.440)):
    build_ducto(w, 0.240, 0.695, f"Ducto FNC {suffix}", f"innova-ducto-realistic-{int(w * 1000)}.glb")
for suffix, w in ((400, 0.590), (600, 0.790), (800, 0.990), (1000, 1.190), (1200, 1.440)):
    build_ducto(w, 0.185, 0.575, f"Ducto THIN FNC {suffix}", f"innova-ducto-thin-realistic-{int(w * 1000)}.glb")

# MULTI e MULTI THIN: un GLB per larghezza, con il corpo piu corto di 52 mm in
# profondita per lasciare spazio agli imbocchi dentro l'ingombro di catalogo.
# Zone da catalogo Ducto 2026 (fan-coil-ducto-multi.test.ts).
for suffix, w, zones in ((600, 0.790, 2), (800, 0.990, 3), (1000, 1.190, 4), (1200, 1.440, 5)):
    build_multi(w, 0.240, 0.695, f"Ducto Multi FNC+ {suffix}", f"innova-ducto-multi-realistic-{suffix}.glb", 0.695 - 0.052, zones)
for suffix, w, zones in ((600, 0.790, 2), (800, 0.990, 3), (1000, 1.190, 4), (1200, 1.440, 5)):
    build_multi(w, 0.185, 0.575, f"Ducto Multi THIN FNC+ {suffix}", f"innova-ducto-multi-thin-realistic-{suffix}.glb", 0.575 - 0.052, zones)

for c in scene.collection.children:
    c.hide_render = c.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/innova-ducto.blend"))
