"""Daikin FBA-A / FBA-A9 (Sky Air): un GLB per larghezza di carter (700/1000/1400).

Quote da catalogo (catalog-data/generated/hvac.json, kind ducted) e disegni
3D094988B/3D094918B/3D094983B/3D094915B/3D094914B in catalog-data/sources
(txt in sources/hvac/daikin-fba*.txt): carter 245x800 (AxPxL), flangia di
mandata KJ 515/815/1215 x 178 (luce documentata 492/792/1192), collare 25 mm,
attacchi KA liquido / KB gas / KC+KF scarico VP20 (OD 26), presa aria fresca KK.

Assunzioni dichiarate (non quotate separatamente nei documenti letti in repo):
- altezza luce mandata 155 mm (178 meno gli stessi 11,5 mm/lato della luce
  in larghezza documentata: 515->492, 815->792, 1215->1192);
- passo fori cornice ~145 mm dai frammenti "3x140=420"/"5x146=730"/"7x156=1092"
  dei disegni;
- batteria inclinata -18 gradi dietro la bocca; attacchi sul fianco sinistro
  lato fronte; foro aria fresca KK sull'estradosso posteriore destro (disco
  tappato, come da disegno).

Regola: nessuna parte esce dall'ingombro di catalogo (245x800xW), cosi il
viewer scala 1:1 e collare/bocca non si deformano tra una taglia e l'altra.

Run: blender -b --factory-startup --python scripts/blender/daikin-fba.py
"""
from pathlib import Path
import math

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Daikin FBA-A"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


sheet = mat("Lamiera zincata", (0.60, 0.63, 0.64), 0.85, 0.38)
dark = mat("Interno scuro", (0.03, 0.038, 0.045), 0.0, 0.85)
brass = mat("Ottone", (0.72, 0.52, 0.22), 1.0, 0.32)
rubber = mat("Gomma nera", (0.02, 0.022, 0.022), 0.0, 0.85)
filter_mat = mat("Filtro ripresa", (0.10, 0.11, 0.11), 0.0, 0.9)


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
    """Texture a listelli verticali per le alette della batteria (passo ~2,5 mm a schermo)."""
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


FIT = 0.016  # fascia laterale per gli attacchi, dentro l'ingombro in X


def build(width_mm, flange_w_mm, clear_w_mm, gas_r, liquid_r, filename):
    w, h, d = width_mm / 1000, 0.245, 0.800
    fw, fh = flange_w_mm / 1000, 0.178
    ow, oh = clear_w_mm / 1000, 0.155  # altezza luce: assunzione dichiarata
    collar = 0.025
    casing_w = w - FIT
    ccx = FIT / 2
    coll = bpy.data.collections.new(f"FBA {width_mm}")
    scene.collection.children.link(coll)

    yf = -d / 2 + collar
    body_depth = d - collar - 0.055
    box(coll, "Corpo", (ccx, yf + 0.055 + body_depth / 2, 0), (casing_w, body_depth, h), sheet, 0.002)

    # Pannello frontale in 4 strisce intorno alla luce di mandata.
    strip_h = (h - oh) / 2
    for sgn in (1, -1):
        box(coll, "Striscia frontale", (ccx, yf + 0.002, sgn * (oh / 2 + strip_h / 2)), (casing_w, 0.004, strip_h), sheet, 0.001)
    strip_w = (fw - ow) / 2 + (casing_w - fw) / 2
    for sgn in (1, -1):
        box(coll, "Striscia frontale", (ccx + sgn * (fw / 2 + (casing_w - fw) / 4 - (fw - ow) / 4), yf + 0.002, 0), (strip_w, 0.004, oh), sheet, 0.001)
    for dz in (oh / 2 + 0.006, -(oh / 2 + 0.006)):
        box(coll, "Giunto frontale", (ccx, yf - 0.0003, dz), (casing_w - 0.02, 0.0006, 0.0012), dark)

    # Cornice flangia KJ sporgente di 25 mm: esterno = quote flangia, luce = clear.
    yc = -d / 2 + collar / 2
    wall_w = (fw - ow) / 2
    wall_h = (fh - oh) / 2
    for sgn in (1, -1):
        box(coll, "Flangia mandata", (ccx, yc, sgn * (oh / 2 + wall_h / 2)), (fw, collar, wall_h), sheet, 0.001)
        box(coll, "Flangia mandata", (ccx + sgn * (ow / 2 + wall_w / 2), yc, 0), (wall_w, collar, oh), sheet, 0.001)
    screws = max(2, round(ow / 0.145))
    for row in (1, -1):
        for i in range(screws):
            x = ccx - (screws - 1) * 0.145 / 2 + i * 0.145
            if abs(x - ccx) > fw / 2 - 0.01:
                continue
            cylinder(coll, "Vite cornice", (x, -d / 2 + 0.0005, row * (oh / 2 + wall_h / 2)), 0.0028, 0.001, dark, "Y", 12)

    # Interno scuro e batteria inclinata dietro la bocca (assunzione dichiarata).
    box(coll, "Interno", (ccx, yf + 0.032, 0), (casing_w - 0.008, 0.003, h - 0.008), dark)
    coil = plane(coll, f"Alette {width_mm}", (ccx, yf + 0.018, 0), ow - 0.02, oh * 0.94, slats(f"Alette FBA {width_mm}", 140))
    coil.rotation_euler.x = math.radians(-18)

    # Ripresa dal basso: pannello filtro scuro con traversini, a filo del fondo.
    gw, gd = casing_w - 0.10, d * 0.50
    box(coll, "Filtro ripresa", (ccx, d * 0.10, -h / 2 + 0.001), (gw, gd, 0.002), filter_mat)
    for i in range(6):
        y = d * 0.10 - gd / 2 + (i + 0.5) * gd / 6
        box(coll, "Traversino ripresa", (ccx, y, -h / 2 + 0.001), (gw, 0.008, 0.0022), sheet)

    # Attacchi KA/KB e scarico KC/KF VP20 sul fianco sinistro, dentro FIT.
    x_face = ccx - casing_w / 2
    for z, radius, material in ((h * 0.16, gas_r, brass), (-h * 0.04, liquid_r, brass), (-h * 0.26, 0.013, rubber)):
        cylinder(coll, "Attacco", (x_face - FIT / 2, -d * 0.16, z), radius, FIT, material, "X", 18)
        cylinder(coll, "Attacco dado", (x_face - FIT + 0.004, -d * 0.16, z), radius * 1.45, 0.008, material, "X", 6)

    # Staffe di sospensione a filo dell'estradosso + disco aria fresca KK tappato.
    for sx in (1, -1):
        for sy in (1, -1):
            x, y = ccx + sx * (casing_w / 2 - 0.075), sy * (d / 2 - 0.10)
            box(coll, "Staffa sospensione", (x, y, h / 2 - 0.0012), (0.06, 0.028, 0.0024), sheet)
            cylinder(coll, "Foro staffa", (x, y, h / 2 - 0.0012), 0.005, 0.0026, dark, "Z", 12)
    fx, fy = ccx + casing_w * 0.28, d * 0.28
    cylinder(coll, "Presa aria fresca", (fx, fy, h / 2 - 0.001), 0.050, 0.002, dark, "Z", 28)
    cylinder(coll, "Presa aria fresca", (fx, fy, h / 2 - 0.0008), 0.042, 0.0024, sheet, "Z", 28)
    export(coll, filename)


# (larghezza, flangia KJ, luce documentata, raggio gas, raggio liquido) da disegni 3D0949xx.
for args in (
    (700, 515, 492, 0.0048, 0.0032),
    (1000, 815, 792, 0.0064, 0.0032),
    (1400, 1215, 1192, 0.008, 0.0048),
):
    build(*args, f"daikin-fba-realistic-{args[0]}.glb")

for c in scene.collection.children:
    c.hide_render = c.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/daikin-fba.blend"))
