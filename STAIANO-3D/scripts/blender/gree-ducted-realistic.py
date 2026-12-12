"""Gree U-Match VI canalizzate: un GLB parametrico per carter (700x200x450,
1000x200x450, 1340x260x655, 1400x300x700) in public/models/hvac/.

Il file dettagliato u-match-ducted-realistic.glb (public/models/gree/),
costruito dalla versione precedente di questo script raffinando il
riferimento GUD71PHS1/A-S, NON viene sovrascritto: il suo bbox misura
944x262x663 mm (raccordi laterali fuori dal carter 900x260x655), quindi per
il gate esatto di catalogo questo script genera anche il 900 parametrico
(gree-u-match-realistic-900-655.glb, bbox entro 1 mm); il dettagliato resta
su disco ed e la referenza del gate manuale/generico nel viewer.

Quote catalogo per carter: W x H x D e bocca di mandata (connectionWidthMm x
connectionHeightMm, uguali alla luce libera documentata). Costruzione
parametrica (carter, collare, batteria inclinata, filtro Rejilla sul fondo),
non una riscalatura matriciale del 900: bocca, viti e nervature sono
ricalcolati per taglia.

Assunzioni dichiarate: profondita collare 20 mm (collarDepthMm null in
catalogo per Gree); due prese di ripresa laterali assenti (ripresa solo dal
basso, come sul riferimento); attacchi frigoriferi a sinistra lato fronte
come i raccordi del modello di riferimento.

Regola: nessuna parte esce dall'ingombro di catalogo, cosi il viewer scala
1:1. Run: blender -b --factory-startup --python scripts/blender/gree-ducted-realistic.py
"""
from pathlib import Path
import math

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Gree U-Match parametrico"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


sheet = mat("Lamiera zincata", (0.62, 0.65, 0.66), 0.85, 0.36)
dark = mat("Interno scuro", (0.03, 0.038, 0.045), 0.0, 0.85)
brass = mat("Ottone", (0.72, 0.52, 0.22), 1.0, 0.32)
rubber = mat("Gomma nera", (0.02, 0.022, 0.022), 0.0, 0.85)
filter_mat = mat("Rejilla", (0.10, 0.11, 0.11), 0.0, 0.9)


def box(coll, name, loc, dims, material, bevel=0.0):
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
        b.width, b.segments = bevel, 2
        o.modifiers.new("Normali", "WEIGHTED_NORMAL")
    return o


def cylinder(coll, name, loc, radius, length, material, axis="Y", vertices=20):
    rotation = (math.pi / 2, 0, 0) if axis == "Y" else ((0, math.pi / 2, 0) if axis == "X" else (0, 0, 0))
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=length, location=loc, rotation=rotation)
    o = bpy.context.object
    o.name = name
    for old in list(o.users_collection):
        old.objects.unlink(o)
    coll.objects.link(o)
    o.data.materials.append(material)
    return o


def slats(name, count, light=0.42, gap=0.06):
    """Texture a listelli verticali per le alette della batteria inclinata."""
    res_x, res_y = 1024, 128
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    period = res_x / count
    xx, _ = np.meshgrid(np.arange(res_x, dtype=np.float32), np.arange(res_y, dtype=np.float32))
    px[..., 0:3][(xx % period) < period * 0.45] = gap
    px[..., 0:3][(xx % period) >= period * 0.45] = light
    image = bpy.data.images.new(name, width=res_x, height=res_y)
    image.pixels.foreach_set(px.ravel())
    image.pack()
    m = mat(name, (light, light, light - 0.01), 0.3, 0.55)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def plane(coll, name, loc, w, h, material):
    """Piano verticale (asse Y) con UV, fronte verso -Y come aermec-fcz.py."""
    half_w, half_h = w / 2, h / 2
    verts = [(-half_w, 0, -half_h), (half_w, 0, -half_h), (half_w, 0, half_h), (-half_w, 0, half_h)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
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


FIT = 0.016  # fascia laterale per i raccordi, dentro l'ingombro in X


def build(w_mm, h_mm, d_mm, ow_mm, oh_mm, filename):
    w, h, d = w_mm / 1000, h_mm / 1000, d_mm / 1000
    ow, oh = ow_mm / 1000, oh_mm / 1000
    outer_w, outer_h = ow + 0.024, oh + 0.024
    collar = 0.020  # assunzione dichiarata: collarDepthMm null in catalogo
    casing_w = w - FIT
    ccx = FIT / 2
    coll = bpy.data.collections.new(f"Gree U-Match {w_mm}x{d_mm}")
    scene.collection.children.link(coll)

    yf = -d / 2 + collar
    body_depth = d - collar - 0.055
    box(coll, "Corpo", (ccx, yf + 0.055 + body_depth / 2, 0), (casing_w, body_depth, h), sheet, 0.002)

    # Pannello frontale in 4 strisce intorno alla bocca (luce = quote catalogo).
    strip_h = (h - oh) / 2
    for sgn in (1, -1):
        box(coll, "Striscia frontale", (ccx, yf + 0.002, sgn * (oh / 2 + strip_h / 2)), (casing_w, 0.004, strip_h), sheet, 0.001)
    strip_w = (casing_w - ow) / 2
    for sgn in (1, -1):
        box(coll, "Striscia frontale", (ccx + sgn * (ow / 2 + strip_w / 2), yf + 0.002, 0), (strip_w, 0.004, oh), sheet, 0.001)
    for dz in (oh / 2 + 0.006, -(oh / 2 + 0.006)):
        box(coll, "Giunto frontale", (ccx, yf - 0.0003, dz), (casing_w - 0.02, 0.0006, 0.0012), dark)

    # Collare di mandata: cornice intorno alla luce, profonda 20 mm.
    wall = 0.012
    yc = -d / 2 + collar / 2
    for sgn in (1, -1):
        box(coll, "Collare", (ccx, yc, sgn * (oh / 2 + wall / 2)), (outer_w, collar, wall), sheet, 0.001)
        box(coll, "Collare", (ccx + sgn * (ow / 2 + wall / 2), yc, 0), (wall, collar, oh), sheet, 0.001)
    screws = max(3, round(ow / 0.15))
    for row in (1, -1):
        for i in range(screws):
            x = ccx - (screws - 1) * 0.15 / 2 + i * 0.15
            if abs(x - ccx) > ow / 2 + wall - 0.008:
                continue
            cylinder(coll, "Vite cornice", (x, -d / 2 + 0.0005, row * (oh / 2 + wall / 2)), 0.0028, 0.001, dark, "Y", 12)

    # Interno scuro e batteria inclinata -18 gradi (come il riferimento GUD71).
    box(coll, "Interno", (ccx, yf + 0.032, 0), (casing_w - 0.008, 0.003, h - 0.008), dark)
    coil = plane(coll, f"Alette {w_mm}", (ccx, yf + 0.018, 0), ow - 0.02, oh * 0.94, slats(f"Alette Gree {w_mm}", 140))
    coil.rotation_euler.x = math.radians(-18)

    # Ripresa dal basso (Rejilla): pannello scuro con traversini, a filo del fondo.
    gw, gd = casing_w - 0.10, d * 0.50
    box(coll, "Rejilla ripresa", (ccx, d * 0.10, -h / 2 + 0.001), (gw, gd, 0.002), filter_mat)
    for i in range(6):
        y = d * 0.10 - gd / 2 + (i + 0.5) * gd / 6
        box(coll, "Traversino ripresa", (ccx, y, -h / 2 + 0.001), (gw, 0.008, 0.0022), sheet)

    # Nervature pressate sull'estradosso (5, come sul riferimento), a filo.
    for i in range(5):
        y = -d * 0.32 + i * d * 0.16
        box(coll, "Nervatura", (ccx, y, h / 2 - 0.0008), (casing_w - 0.08, 0.012, 0.0016), sheet)
    # Linguette di sospensione agli angoli dell'estradosso.
    for sx in (1, -1):
        for sy in (1, -1):
            x, y = ccx + sx * (casing_w / 2 - 0.07), sy * (d / 2 - 0.09)
            box(coll, "Linguetta sospensione", (x, y, h / 2 - 0.0012), (0.055, 0.026, 0.0024), sheet)
            cylinder(coll, "Foro linguetta", (x, y, h / 2 - 0.0012), 0.005, 0.0026, dark, "Z", 12)

    # Raccordi frigoriferi e scarico a sinistra lato fronte (come il riferimento).
    x_face = ccx - casing_w / 2
    for z, radius, material in ((h * 0.16, 0.008, brass), (-h * 0.04, 0.005, brass), (-h * 0.26, 0.011, rubber)):
        cylinder(coll, "Attacco", (x_face - FIT / 2, -d * 0.16, z), radius, FIT, material, "X", 18)
        cylinder(coll, "Attacco dado", (x_face - FIT + 0.004, -d * 0.16, z), radius * 1.45, 0.008, material, "X", 6)
    export(coll, filename)


# (larghezza, altezza, profondita, bocca W, bocca H) da dischargeConnection catalogo §2.2.7.1.
for args in (
    (700, 200, 450, 585, 122),
    (1000, 200, 450, 885, 122),
    (900, 260, 655, 740, 215),
    (1340, 260, 655, 1153, 215),
    (1400, 300, 700, 1151, 197),
):
    build(*args, f"gree-u-match-realistic-{args[0]}-{args[2]}.glb")

for c in scene.collection.children:
    c.hide_render = c.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/gree-u-match-parametric.blend"))
