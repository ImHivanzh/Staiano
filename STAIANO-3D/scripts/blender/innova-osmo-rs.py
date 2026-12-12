"""Innova OSMO RS: ricostruzione dalla scheda ufficiale (catalogo OSMO 2026).

Forma dalla foto della scheda: mobile a parete con estremita molto arrotondate,
mandata sull'estradosso con alette inclinate e fascia forata decorativa alla base
del frontale. Quote di catalogo: larghezze 680/880/1080/1280/1480 mm, altezza
580 mm, profondita 129 mm (la scheda la indica per RS e per la versione a soffitto).

Un GLB per larghezza: con la scala non uniforme del viewer le estremita tonde e il
passo delle alette si deformerebbero. La fascia forata e una texture, come le
lamiere forate Ecoclima.

Run: blender -b --factory-startup --python scripts/blender/innova-osmo-rs.py
"""
from pathlib import Path
import math

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WIDTHS = (680, 880, 1080, 1280, 1480)
HEIGHT, DEPTH = 0.580, 0.129

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Innova OSMO RS"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


white = mat("Bianco RAL 9003", (0.87, 0.87, 0.865), 0.0, 0.40)
dark = mat("Ombra feritoia", (0.03, 0.033, 0.033), 0.0, 0.8)


def texture_material(name, pixels, width, height, light):
    image = bpy.data.images.new(name, width=width, height=height)
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    m = mat(name, (light, light, light), 0.0, 0.52)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def slats_material(name, count):
    res_x, res_y = 512, 128
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    period = res_x / count
    xx = np.meshgrid(np.arange(res_x, dtype=np.float32), np.arange(res_y, dtype=np.float32))[0]
    px[..., 0:3][(xx % period) < period * 0.42] = 0.07
    px[..., 0:3][(xx % period) >= period * 0.42] = 0.84
    return texture_material(name, px, res_x, res_y, 0.84)


def perforated_band(name, cells=78):
    """Fascia decorativa forata: blocchi irregolari deterministici, come in foto."""
    res_x, res_y = 1024, 96
    rng = np.random.default_rng(7)
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    px[..., 0:3] = 0.92
    cell = res_x / cells
    for row in range(6):
        for column in range(cells):
            if rng.random() < 0.55:
                x0, x1 = int(column * cell) + 1, int((column + 1) * cell) - 1
                y0 = int(row * res_y / 6) + 1
                y1 = int((row + 1) * res_y / 6) - 1
                px[y0:y1, x0:x1, 0:3] = 0.20
    return texture_material(name, px, res_x, res_y, 0.92)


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


def outline(w, h, radius, segments=10):
    cx, cz = w / 2 - radius, h / 2 - radius
    points = []
    for index, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(segments + 1):
            angle = math.radians(90 * index + 90 * step / segments)
            points.append((sx * cx + radius * math.cos(angle), sz * cz + radius * math.sin(angle)))
    return points


def shell(coll, name, w, h, d, radius, material):
    profile = outline(w, h, radius)
    count = len(profile)
    verts = [(x, d / 2, z) for x, z in profile] + [(x, -d / 2, z) for x, z in profile]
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
    bevel.width, bevel.segments, bevel.limit_method = 0.010, 4, "ANGLE"
    obj.modifiers.new("Normali", "WEIGHTED_NORMAL")
    return obj


def plane(coll, name, loc, w, h, material, axis="Y"):
    hw, hh = w / 2, h / 2
    if axis == "Z":
        verts, faces = [(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)], [(0, 1, 2, 3)]
    else:
        verts, faces = [(-hw, 0, -hh), (hw, 0, -hh), (hw, 0, hh), (-hw, 0, hh)], [(0, 1, 2, 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.uv_layers.new().data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    coll.objects.link(obj)
    obj.data.materials.append(material)
    return obj


def build(width_mm):
    w, h, d = width_mm / 1000, HEIGHT, DEPTH
    tag = f"{width_mm}"
    coll = bpy.data.collections.new(f"OSMO RS {tag}")
    scene.collection.children.link(coll)
    radius = min(h * 0.11, w * 0.10, 0.070)
    shell(coll, "Mobile", w, h, d, radius, white)

    # Mandata sull'estradosso: feritoia con alette inclinate, arretrata dal fronte.
    slot_w, slot_d = w * 0.70, d * 0.46
    top = h / 2
    box(coll, "Cornice mandata", (0, d * 0.06, top - 0.0014), (slot_w + 0.014, slot_d + 0.012, 0.0028), dark, 0.002)
    # Piano alette 0,5 mm sopra la faccia superiore della cornice: prima era
    # 0,2 mm sotto e restava nascosto dentro la cornice solida.
    plane(coll, "Alette mandata", (0, d * 0.06, top + 0.0005), slot_w, slot_d, slats_material(f"Alette {tag}", 60), "Z")

    # Fascia forata decorativa alla base del frontale, 0,5 mm davanti al
    # fronte per evitare lo z-fighting con la lamiera (prima complanare).
    band_h = h * 0.115
    plane(coll, "Fascia forata", (0, -d / 2 - 0.0005, -h / 2 + band_h / 2 + h * 0.055), w * 0.82, band_h, perforated_band(f"Fascia {tag}"), "Y")

    # Giunto di cassa ai lati del frontale.
    for x in (-(w / 2 - 0.014), w / 2 - 0.014):
        box(coll, "Giunto fianco", (x, -d / 2 + 0.0008, 0), (0.0014, 0.0014, h - 0.10), dark)

    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(coll.objects))
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "public/models/hvac" / f"innova-osmo-rs-realistic-{tag}.glb"),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
    )
    coll.hide_render = coll.hide_viewport = True
    print(f"OSMO RS {tag}: {w*1000:.0f}x{h*1000:.0f}x{d*1000:.0f} mm")


for width in WIDTHS:
    build(width)

for coll in scene.collection.children:
    coll.hide_render = coll.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/innova-osmo-rs.blend"))
