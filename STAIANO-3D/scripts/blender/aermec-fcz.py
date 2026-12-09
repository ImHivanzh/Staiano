"""Aermec FCZ (a vista) e FCZ P/PO/PR/POR/PPC (senza mobile): ricostruzioni dalle foto ufficiali.

Fonti in catalog-data/sources/fan-coils:
  aermec-fcz.pdf   (sha c6553b66…, tabella dimensioni p. 15)  A altezza, B lunghezza, C profondità
  aermec-fcz-p.pdf (sha 1ec5da00…, tabella dimensioni p. 17)  A altezza, C profondità, D lunghezza
Foto: public/catalog-assets/fan-coils/aermec-fcz.png e aermec-fcz-p.png.

La versione a vista ha mobile bianco arrotondato, griglia di mandata sull'estradosso e
due piedini cilindrici; il modello esce per ogni combinazione larghezza/altezza di
catalogo, così i piedini restano tondi con la scala non uniforme del viewer. La
versione P/PO è il gruppo nudo in lamiera zincata con batteria a vista, attacchi
ottone e scarico condensa: un GLB per profondità di famiglia.

Run: blender -b --factory-startup --python scripts/blender/aermec-fcz.py
"""
from pathlib import Path
import math

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Aermec FCZ"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


white = mat("Bianco mobile", (0.87, 0.87, 0.86), 0.0, 0.38)
steel = mat("Lamiera zincata", (0.70, 0.72, 0.72), 0.75, 0.40)
dark = mat("Ombra griglia", (0.05, 0.055, 0.055), 0.0, 0.8)
brass = mat("Ottone", (0.72, 0.52, 0.22), 1.0, 0.32)
rubber = mat("Gomma nera", (0.02, 0.022, 0.022), 0.0, 0.85)


def box(coll, name, loc, dims, material, bevel=0.0, segments=3):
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


def slats(name, count, border=0.02, light=0.86, gap=0.08):
    """Texture a listelli: count barre chiare separate da fessure scure, con cornice."""
    res_x, res_y = 1024, 128
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    period = res_x / count
    xx, yy = np.meshgrid(np.arange(res_x, dtype=np.float32), np.arange(res_y, dtype=np.float32))
    px[..., 0:3][(xx % period) < period * 0.45] = gap
    px[..., 0:3][(xx % period) >= period * 0.45] = light
    edge = np.minimum.reduce([xx, yy, res_x - 1 - xx, res_y - 1 - yy])
    px[..., 0:3][edge < min(res_x, res_y) * border] = gap
    image = bpy.data.images.new(name, width=res_x, height=res_y)
    image.pixels.foreach_set(px.ravel())
    image.pack()
    m = mat(name, (light, light, light - 0.01), 0.0, 0.55)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def outline(w, h, radius, segments=10):
    cx, cz = w / 2 - radius, h / 2 - radius
    points = []
    for index, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(segments + 1):
            angle = math.radians(90 * index + 90 * step / segments)
            points.append((sx * cx + radius * math.cos(angle), sz * cz + radius * math.sin(angle)))
    return points


def shell(coll, name, w, h, d, radius, material, y=0.0, z=0.0):
    profile = outline(w, h, radius)
    count = len(profile)
    verts = [(x, y + d / 2, z0 + z) for x, z0 in profile] + [(x, y - d / 2, z0 + z) for x, z0 in profile]
    faces = [tuple(range(count)), tuple(range(count, 2 * count))]
    for i in range(count):
        j = (i + 1) % count
        faces.append((i, j, count + j, count + i))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    obj = bpy.data.objects.new(name, mesh)
    coll.objects.link(obj)
    obj.data.materials.append(material)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(False)
    bevel = obj.modifiers.new("Raccordi", "BEVEL")
    bevel.width, bevel.segments, bevel.limit_method = 0.005, 3, "ANGLE"
    obj.modifiers.new("Normali", "WEIGHTED_NORMAL")
    return obj


def plane(coll, name, loc, w, h, material, axis="Z"):
    half_w, half_h = w / 2, h / 2
    if axis == "Z":
        verts, faces = [(-half_w, -half_h, 0), (half_w, -half_h, 0), (half_w, half_h, 0), (-half_w, half_h, 0)], [(0, 1, 2, 3)]
    else:
        verts, faces = [(-half_w, 0, -half_h), (half_w, 0, -half_h), (half_w, 0, half_h), (-half_w, 0, half_h)], [(0, 1, 2, 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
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


def cabinet(w, h, d):
    """FCZ a vista: mobile arrotondato, griglia sull'estradosso, piedini cilindrici."""
    name = f"FCZ {w*1000:.0f}x{h*1000:.0f}"
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    feet = min(0.08, h * 0.17)
    body_h = h - feet
    z_body = feet / 2
    # Il guscio si ferma 2,5 mm sotto la quota: la griglia di mandata resta a filo
    # senza z-fighting e senza uscire dall'ingombro.
    shell(coll, "Mobile", w, body_h - 0.0025, d, min(0.030, body_h * 0.09), white, z=z_body - 0.00125)
    top = z_body - 0.00125 + (body_h - 0.0025) / 2
    grille_w, grille_d = w - 0.11, d - 0.11
    box(coll, "Cornice griglia", (0, 0, top + 0.0010), (grille_w + 0.014, grille_d + 0.014, 0.0020), white, 0.002)
    plane(coll, "Griglia di mandata", (0, 0, top + 0.0025), grille_w, grille_d, slats(f"Listelli {name}", 46), "Z")

    # Pannello frontale: giunto di cassa alla base e ai lati.
    box(coll, "Giunto base", (0, -d / 2 + 0.0007, z_body - body_h / 2 + 0.012), (w - 0.05, 0.0014, 0.0014), dark)
    for x in (-(w / 2 - 0.012), w / 2 - 0.012):
        box(coll, "Giunto fianco", (x, -d / 2 + 0.0007, z_body), (0.0014, 0.0014, body_h - 0.06), dark)

    # Piedini cilindrici: dentro l'ingombro, tondi perché il GLB è per taglia.
    for x in (-(w / 2 - 0.10), w / 2 - 0.10):
        cylinder(coll, "Piedino", (x, 0.005, -h / 2 + feet / 2), 0.042, feet, white, "Z", 20)
    # Fascia di aspirazione inferiore, in ombra sotto il mobile.
    box(coll, "Aspirazione", (0, 0, z_body - body_h / 2 - 0.004), (w - 0.16, d - 0.10, 0.008), dark)
    export(coll, f"aermec-fcz-realistic-{round(w*1000)}-{round(h*1000)}.glb")


def bare(w, h, d, filename, side=-1):
    """FCZ P/PO/PR/POR/PPC senza mobile: lamiera zincata, batteria a vista, attacchi e scarico.

    side=-1: attacchi a sinistra (P/PO/PPC); side=+1: lato destro (PR/POR).
    """
    name = f"FCZ P/PO {w*1000:.0f}x{h*1000:.0f}x{d*1000:.0f}" + (" lato destro" if side > 0 else "")
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    # Corpo arretrato di 5 mm: il fronte resta scoperto per batteria e pannello.
    box(coll, "Corpo", (0, 0.0025, 0), (w, d - 0.005, h), steel, 0.003)

    # Apertura frontale con la batteria alettata: listelli verticali (passo reale ~2,5 mm
    # letto a distanza di render come texture, come le lamiere forate Ecoclima).
    opening_w, opening_h = w - 0.10, h * 0.56
    opening_z = h / 2 - opening_h / 2 - h * 0.10
    plane(coll, "Batteria", (0, -d / 2 + 0.0022, opening_z), opening_w, opening_h, slats(f"Alette {name}", 120, 0.04, 0.50), "Y")
    # Pannello inferiore verniciato bianco (dalla foto).
    box(coll, "Pannello inferiore", (0, -d / 2 + 0.0030, -h / 2 + h * 0.17), (w - 0.06, 0.005, h * 0.30), white)

    # Attacchi idraulici e scarico condensa sul fianco (sinistro o destro), dentro l'ingombro.
    x_face = side * w / 2
    for z, radius, material, length in ((h * 0.22, 0.012, brass, 0.018), (-h * 0.22, 0.012, brass, 0.018), (-h * 0.02, 0.010, rubber, 0.014)):
        cylinder(coll, "Attacco", (x_face - side * length / 2, -d * 0.22, z), radius, length, material, "X", 16)

    # Staffe di sospensione sull'estradosso.
    for x in (-w * 0.32, w * 0.32):
        box(coll, "Staffa", (x, d * 0.12, h / 2 - 0.0008), (0.05, 0.02, 0.0016), steel)
    for i in range(4):
        x = -w / 2 + 0.05 + i * (w - 0.10) / 3
        cylinder(coll, "Vite", (x, -d * 0.35, h / 2 - 0.0006), 0.004, 0.0012, dark, "Z", 10)
    export(coll, filename)


# FCZ a vista: una taglia per combinazione di catalogo (piedini tondi con scala in X).
for width, height in ((640, 486), (750, 486), (980, 486), (1200, 486), (1320, 486), (1320, 591)):
    cabinet(width / 1000, height / 1000, 0.220)

# FCZ P/PO: il gruppo e lo stesso, cambia la profondita della taglia (453 o 558 mm).
# Il nome del file segue la profondita, non la famiglia: P e PO esistono in entrambe.
# La larghezza resta quella di riferimento 793 mm: in X il viewer scala la lamiera e
# il passo della batteria (texture), mentre viti e attacchi restano sotto il pixel.
bare(0.793, 0.216, 0.453, "aermec-fcz-bare-realistic-453.glb")
bare(0.793, 0.216, 0.558, "aermec-fcz-bare-realistic-558.glb")
# PR/POR: stessi gruppi con attacchi idraulici a destra (scheda FCZ-P, p. 2).
bare(0.793, 0.216, 0.453, "aermec-fcz-bare-right-realistic-453.glb", side=+1)
bare(0.793, 0.216, 0.558, "aermec-fcz-bare-right-realistic-558.glb", side=+1)

for coll in scene.collection.children:
    coll.hide_render = coll.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/aermec-fcz.blend"))
