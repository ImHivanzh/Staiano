"""Olimpia Splendid Bi2 Naked (SLI/SLIR): ricostruzione dalla scheda ufficiale.

Fonte: `file-4581` (Bi2 SLI naked, pagina prodotto) scaricato dal download ufficiale
olimpiasplendid.it, salvato in assets/references/2026-11-28/olimpia-bi2-naked-scheda.pdf.
Foto e disegni quotati: A = larghezza (525…1125), B = altezza (576), C = profondità
(126) per la serie ultraslim; la serie slim (1100/1400/1600) sta a 599 × 198.

L'unità è da incasso: in ambiente si vede il pannello estetico a filo muro, bianco,
con due feritoie di mandata in alto e una griglia lineare in basso; dietro, la cassa in
lamiera. Il modello riproduce il pannello e un corpo arretrato dentro l'ingombro di
catalogo. Un GLB per larghezza di catalogo: la griglia mantiene il passo dei listelli
in mm (8,18 mm dalla foto sulla 1125), non un conteggio fisso riscalato.

Run: blender -b --factory-startup --python scripts/blender/olimpia-bi2-naked.py
"""
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Olimpia Bi2 Naked"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


white = mat("Bianco pannello", (0.88, 0.88, 0.875), 0.0, 0.36)
steel = mat("Lamiera zincata", (0.66, 0.68, 0.68), 0.8, 0.40)
dark = mat("Ombra feritoia", (0.03, 0.033, 0.033), 0.0, 0.8)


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


def grille_material(name, count=110):
    """Griglia lineare di ripresa: listelli fitti, cornice d'ombra."""
    res_x, res_y = 1024, 128
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    period = res_x / count
    xx, yy = np.meshgrid(np.arange(res_x, dtype=np.float32), np.arange(res_y, dtype=np.float32))
    px[..., 0:3][(xx % period) < period * 0.45] = 0.10
    px[..., 0:3][(xx % period) >= period * 0.45] = 0.84
    edge = np.minimum.reduce([xx, yy, res_x - 1 - xx, res_y - 1 - yy])
    px[..., 0:3][edge < 2] = 0.05
    image = bpy.data.images.new(name, width=res_x, height=res_y)
    image.pixels.foreach_set(px.ravel())
    image.pack()
    m = mat(name, (0.84, 0.84, 0.835), 0.0, 0.5)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def plane(coll, name, loc, w, h, material):
    hw, hh = w / 2, h / 2
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(-hw, 0, -hh), (hw, 0, -hh), (hw, 0, hh), (-hw, 0, hh)], [], [(0, 1, 2, 3)])
    mesh.uv_layers.new().data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    coll.objects.link(obj)
    obj.data.materials.append(material)
    return obj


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


def build(tag, w, h, d, filename):
    coll = bpy.data.collections.new(f"Bi2 Naked {tag}")
    scene.collection.children.link(coll)
    panel = 0.006  # spessore del pannello estetico, dalla scheda "ultrasottile"
    inset = 0.0010  # il pannello arretra di 1 mm: feritoie e griglia restano a filo

    # Cassa arretrata: si vede solo di taglio, resta dentro l'ingombro.
    box(coll, "Cassa", (0, (panel + inset) / 2, 0), (w - 0.010, d - panel - inset, h - 0.010), steel, 0.003)
    # Pannello estetico appena arretrato rispetto al filo muro.
    box(coll, "Pannello estetico", (0, -d / 2 + inset + panel / 2, 0), (w, panel, h), white, 0.0025)

    # Due feritoie di mandata in alto, a filo del pannello.
    slot_h = h * 0.026
    for index, offset in enumerate((0.055, 0.105)):
        box(coll, f"Feritoia {index + 1}", (0, -d / 2 + 0.0005, h / 2 - h * offset),
            (w * 0.72, 0.0010, slot_h), dark)

    # Griglia lineare di ripresa in basso, a filo. Passo listelli costante in mm:
    # 110 listelli sulla griglia da 900 mm della 1125, non un conteggio fisso.
    grille_h = h * 0.085
    slats = max(8, round(w * 0.80 / 0.00818))
    plane(coll, "Griglia di ripresa", (0, -d / 2, -h / 2 + grille_h / 2 + h * 0.045),
          w * 0.80, grille_h, grille_material(f"Listelli {tag}", slats))

    # Giunto perimetrale del pannello: filo d'ombra continuo, a filo.
    for z in (-(h / 2 - 0.004), h / 2 - 0.004):
        box(coll, "Giunto orizzontale", (0, -d / 2 + 0.0005, z), (w - 0.004, 0.0010, 0.0016), dark)
    for x in (-(w / 2 - 0.004), w / 2 - 0.004):
        box(coll, "Giunto verticale", (x, -d / 2 + 0.0005, 0), (0.0016, 0.0010, h - 0.004), dark)

    export(coll, filename)


# Serie ultraslim (525…1125 × 576 × 126) e slim (1110/1180 × 599 × 198):
# un GLB per larghezza distinta di catalogo, ingombro esatto per variante.
for w in (525, 725, 925, 1125):
    build(f"ultraslim {w}", w / 1000, 0.576, 0.126,
          f"olimpia-bi2-naked-ultraslim-realistic-{w}.glb")
for w in (1110, 1180):
    build(f"slim {w}", w / 1000, 0.599, 0.198,
          f"olimpia-bi2-naked-slim-realistic-{w}.glb")

for coll in scene.collection.children:
    coll.hide_render = coll.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/olimpia-bi2-naked.blend"))
