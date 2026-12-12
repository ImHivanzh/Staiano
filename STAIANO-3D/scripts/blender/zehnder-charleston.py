"""Zehnder Charleston: un elemento per numero di colonne, ripetuto dal viewer.

Forma dalla foto ufficiale (public/catalog-assets/radiators/zehnder-charleston.png) e
dal catalogo Zehnder: passo 46 mm, profondità 62/100/136/173/210 mm per 2–6 colonne,
colonne ovali affiancate e collettori orizzontali continui in alto e in basso.

L'elemento è largo un passo, alto 600 mm di riferimento e profondo come il catalogo:
il viewer lo ripete ogni 46 mm, scala le testate (30 mm nel riferimento) a 58/66 mm e
allunga solo la parte centrale delle colonne. Interasse attacchi = altezza − 58
(2 colonne) oppure altezza − 66 (3–6 colonne).

Run: blender -b --factory-startup --python scripts/blender/zehnder-charleston.py
"""
from pathlib import Path
import math

import bpy

ROOT = Path(__file__).resolve().parents[2]
PITCH = 0.046
REFERENCE_H = 0.600
HEADER_H = 0.030
COLUMNS = {2: 0.062, 3: 0.100, 4: 0.136, 5: 0.173, 6: 0.210}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Zehnder Charleston"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


# Ghisa verniciata: dielettrico, come le altre finiture del viewer.
iron = mat("Ghisa verniciata", (0.42, 0.44, 0.45), 0.0, 0.48)


def cylinder(coll, name, loc, radius, length, material, axis='Z', vertices=14, oval=None):
    rotation = (0, math.pi / 2, 0) if axis == 'X' else (0, 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=length, location=loc, rotation=rotation)
    o = bpy.context.object
    o.name = name
    for old in list(o.users_collection):
        old.objects.unlink(o)
    coll.objects.link(o)
    if oval:
        o.scale = (oval[0], oval[1], 1)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(material)
    o.data.shade_smooth()
    return o


def build(columns, depth):
    coll = bpy.data.collections.new(f"Charleston {columns} colonne")
    scene.collection.children.link(coll)
    half = REFERENCE_H / 2
    column_h = REFERENCE_H - 2 * HEADER_H
    # Collettori: un manicotto tondo per colonna, si unisce al successivo col passo.
    for index in range(columns):
        y = (index - (columns - 1) / 2) * (depth / columns)
        for z in (half - HEADER_H / 2, -half + HEADER_H / 2):
            cylinder(coll, "Collettore", (0, y, z), HEADER_H / 2, PITCH, iron, "X", 12)
    # Colonne ovali affiancate, appoggiate ai collettori.
    for index in range(columns):
        y = (index - (columns - 1) / 2) * (depth / columns)
        cylinder(coll, "Colonna", (0, y, 0), 1.0, column_h, iron, "Z", 16,
                 oval=((PITCH - 0.005) / 2, depth / columns / 2))

    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(coll.objects))
    # Un solo oggetto: il viewer istanzia l'intero elemento, non una parte.
    bpy.ops.object.join()
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "public/models/hvac" / f"zehnder-charleston-{columns}-realistic.glb"),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
    )
    coll.hide_render = coll.hide_viewport = True
    print(f"Charleston {columns} colonne: {PITCH*1000:.0f}x{REFERENCE_H*1000:.0f}x{depth*1000:.0f} mm")


for count, depth in COLUMNS.items():
    build(count, depth)

for coll in scene.collection.children:
    coll.hide_render = coll.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/zehnder-charleston.blend"))
