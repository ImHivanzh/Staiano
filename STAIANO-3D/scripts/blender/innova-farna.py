"""Innova FÄRNA SMALL e BIG: ricostruzione dal design ufficiale (Luca Papini).

Forme dalle immagini ufficiali innova.it (assets/references/2026-11-28):
mobile a spigoli molto arrotondati, cornice piena e pannello forato quadrato
centrale per la ripresa, feritoie sottili di mandata sui bordi superiore e
inferiore (doppio flusso). Quote dal catalogo fan coil: SMALL 650x440x131 mm,
BIG 793x540x131 mm, bianco RAL 9003.

Il pannello forato e una texture generata qui (passo 8 mm, foro 3,5 mm), la
stessa tecnica delle lamiere forate Ecoclima. Non e una dima di officina.

Run: blender -b --factory-startup --python scripts/blender/innova-farna.py
"""
from pathlib import Path
import math

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
PITCH, HOLE = 0.008, 0.0035  # perforazione del pannello, metri

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = "Innova FARNA"


def mat(name, rgb, metal=0.0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


white = mat("Bianco RAL 9003", (0.855, 0.855, 0.85), 0, 0.42)
dark = mat("Ombra feritoia", (0.035, 0.038, 0.038), 0, 0.8)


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


def perforated(name, panel_w, panel_h):
    """Texture del pannello: fori al passo reale + cornice d'ombra, proporzioni vere."""
    res_x = 1024
    res_y = max(256, round(res_x * panel_h / panel_w))
    px = np.ones((res_y, res_x, 4), dtype=np.float32)
    pitch_px = PITCH / panel_w * res_x
    hole_px = HOLE / panel_w * res_x
    xx, yy = np.meshgrid(np.arange(res_x, dtype=np.float32), np.arange(res_y, dtype=np.float32))
    u = ((xx - pitch_px / 2) % pitch_px) - pitch_px / 2
    v = ((yy - pitch_px / 2) % pitch_px) - pitch_px / 2
    px[..., 0:3][u * u + v * v < (hole_px / 2) ** 2] = 0.11
    border = np.minimum.reduce([xx, yy, res_x - 1 - xx, res_y - 1 - yy])
    px[..., 0:3][border < min(res_x, res_y) * 0.012] = 0.035
    px[..., 0:3][border < min(res_x, res_y) * 0.004] = 0.02

    image = bpy.data.images.new(name, width=res_x, height=res_y)
    image.pixels.foreach_set(px.ravel())
    image.pack()
    m = mat(name, (0.86, 0.86, 0.85), 0, 0.5)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def rounded_outline(w, h, radius, segments=10):
    """Contorno arrotondato in XZ, antiorario, centro nell'origine."""
    cx, cz = w / 2 - radius, h / 2 - radius
    points = []
    for index, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(segments + 1):
            angle = math.radians(90 * index + 90 * step / segments)
            points.append((sx * cx + radius * math.cos(angle), sz * cz + radius * math.sin(angle)))
    return points


def shell(coll, name, w, h, d, radius, material):
    """Mobile a sezione arrotondata: contorno estruso in profondita, chiuso."""
    outline = rounded_outline(w, h, radius)
    count = len(outline)
    front, back = -d / 2 + 0.0015, d / 2
    verts = [(x, back, z) for x, z in outline] + [(x, front, z) for x, z in outline]
    faces = [tuple(range(count)), tuple(range(count, 2 * count))]
    for i in range(count):
        j = (i + 1) % count
        faces.append((i, j, count + j, count + i))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (0, 0, 0)
    coll.objects.link(obj)
    obj.data.materials.append(material)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(False)
    shade = obj.modifiers.new("Raccordi", "BEVEL")
    shade.width, shade.segments, shade.limit_method = 0.012, 4, "ANGLE"
    obj.modifiers.new("Normali", "WEIGHTED_NORMAL")
    return obj


def build(tag, w, h, d):
    coll = bpy.data.collections.new(f"FÄRNA {tag.upper()}")
    scene.collection.children.link(coll)
    radius = min(h * 0.16, w * 0.12, 0.090)
    shell(coll, "Corpo", w, h, d, radius, white)

    # Ripresa quadrata, ~48% della larghezza o ~62% dell'altezza: nelle foto ufficiali
    # il pannello forato e quadrato e la cornice resta piu larga ai lati.
    panel_w = panel_h = min(w * 0.48, h * 0.62)
    half_w, half_h = panel_w / 2, panel_h / 2
    mesh = bpy.data.meshes.new(f"Griglia di ripresa {tag}")
    mesh.from_pydata(
        [(-half_w, 0, -half_h), (half_w, 0, -half_h), (half_w, 0, half_h), (-half_w, 0, half_h)],
        [],
        [(0, 1, 2, 3)],
    )
    mesh.uv_layers.new().data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    grid = bpy.data.objects.new(f"Griglia di ripresa {tag}", mesh)
    grid.location = (0, -d / 2, 0)
    coll.objects.link(grid)
    grid.data.materials.append(perforated(f"Foratura {tag}", panel_w, panel_h))

    # Mandata a doppio flusso: fessura sottile di cassa sopra e sotto la ripresa,
    # come il giunto del mobile nelle foto ufficiali (1,6 mm, non una griglia).
    for z in (-1, 1):
        zc = z * (h / 2 - 0.013)
        box(coll, "Fessura alta" if z > 0 else "Fessura bassa", (0, -d / 2 + 0.0009, zc), (w - 0.055, 0.0016, 0.0016), dark)

    bpy.ops.object.select_all(action="DESELECT")
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(coll.objects))
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "public/models/hvac" / f"innova-farna-{tag}-realistic.glb"),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
    )
    coll.hide_render = coll.hide_viewport = True
    print(f"FARNA {tag}: {w*1000:.0f}x{h*1000:.0f}x{d*1000:.0f} mm")


build("small", 0.650, 0.440, 0.131)
build("big", 0.793, 0.540, 0.131)
for c in scene.collection.children:
    c.hide_render = c.hide_viewport = False
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/innova-farna.blend"))
