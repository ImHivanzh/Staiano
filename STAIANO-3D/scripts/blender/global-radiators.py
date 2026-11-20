"""Global Radiatori VIP and OSCAR: one element, sized for the Staiano viewer.

Shapes follow the manufacturer's photos and technical sheets (no hollow cut into the
top: that recess does not exist on the real radiators):

  VIP    flat rectangular front plate, flush top edge, closed top/bottom collector
         blocks behind it and a thin rear wall, one centre rib.
  OSCAR  (not OSCAR TONDO: the front plate is flat) flat front plate stopping short of
         the ends, a round tubular collector on top and one at the bottom, joined to the
         plate by two thin cast gussets at the element ends.

The viewer tiles the element (pitch 80 mm), stretches only the plain middle of the
front plate to the catalogue height and adds valves, lockshield, pipe covers and
air vent itself (finishes come from the project). The exported GLB therefore holds a
single bare element, centred on the origin, front towards +Z, depth 95 mm like the
catalogue. The .blend adds a ten-element review assembly with the same hardware.

Reference heights are the catalogue overall heights (VIP 600 = 690 mm, OSCAR 1200 =
1246 mm). Keep BOTTOM_FIXED / TOP_FIXED equal to src/domain/catalogs/global-sections.ts:
every feature other than the front plate and the VIP rear wall/rib must stay inside them.

Run:  blender -b --factory-startup --python scripts/blender/global-radiators.py -- vip|oscar
"""
from pathlib import Path
import math
import sys

import bmesh
import bpy

ROOT = Path(__file__).resolve().parents[2]
MODEL = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "vip"
PITCH, GAP, DEPTH = 0.080, 0.002, 0.095
ELEMENT_W = PITCH - GAP
FRONT, BACK = -DEPTH / 2.0, DEPTH / 2.0
PLATE_T = 0.012  # front plate thickness
BOTTOM_FIXED, TOP_FIXED = 0.055, 0.085  # untouched end zones, metres
SPEC = {
    "vip": {"height": 0.690, "interaxis": 0.600, "title": "Global VIP 600"},
    "oscar": {"height": 1.246, "interaxis": 1.200, "title": "Global OSCAR 1200"},
}[MODEL]
HEIGHT = SPEC["height"]


def prism(name, points, x0, x1):
    """Closed (y, z) polygon extruded along X from x0 to x1."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((x0, y, z)) for y, z in points])
    moved = [g for g in bmesh.ops.extrude_face_region(bm, geom=[face])["geom"]
             if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(x1 - x0, 0, 0), verts=moved)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def box(name, y0, y1, z0, z1, x0, x1):
    return prism(name, [(y0, z0), (y1, z0), (y1, z1), (y0, z1)], x0, x1)


def tube(name, y, z, radius, x0, x1, segments=48):
    """Round collector along X."""
    pts = [(y + radius * math.cos(a), z + radius * math.sin(a))
           for a in (2 * math.pi * i / segments for i in range(segments))]
    return prism(name, pts, x0, x1)


def bevel(obj, width, segments=2, angle=35.0):
    mod = obj.modifiers.new("Raggi", "BEVEL")
    mod.width, mod.segments = width, segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)


def cylinder(name, radius, depth, location, axis="X", vertices=32):
    rotation = {"X": (0, math.pi / 2, 0), "Z": (0, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth,
                                        location=location, rotation=rotation)
    obj = bpy.context.object
    obj.name = name
    return obj


def material(name, color, roughness, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def vip_parts(x0, x1):
    h, t = HEIGHT, PLATE_T
    plate = prism("Piastra", [(FRONT, 0.034), (FRONT + 0.003, 0.030), (FRONT + t, 0.030),
                              (FRONT + t, h), (FRONT + 0.004, h), (FRONT, h - 0.004)], x0, x1)
    xi0, xi1 = x0 + 0.001, x1 - 0.001
    top = box("Collettore alto", FRONT + t - 0.001, BACK, h - 0.040, h - 0.002, xi0, xi1)
    bottom = box("Collettore basso", FRONT + t - 0.001, BACK, 0.0, 0.034, xi0, xi1)
    rear = box("Parete posteriore", BACK - 0.004, BACK, 0.0, h - 0.002, xi0, xi1)
    rib = box("Nervatura", FRONT + t - 0.001, BACK - 0.003, 0.030, h - 0.040, -0.0015, 0.0015)
    return [plate, top, bottom, rear, rib]


def oscar_parts(x0, x1):
    h, t, r = HEIGHT, PLATE_T, 0.0235
    plate = prism("Piastra", [(FRONT, 0.050), (FRONT + 0.003, 0.045), (FRONT + t, 0.045),
                              (FRONT + t, h - 0.045), (FRONT + 0.004, h - 0.045),
                              (FRONT, h - 0.050)], x0, x1)
    yc = FRONT + t + r - 0.001
    parts = [plate,
             tube("Collettore alto", yc, h - r, r, x0 + 0.0025, x1 - 0.0025),
             tube("Collettore basso", yc, r, r, x0 + 0.0025, x1 - 0.0025)]
    # cast gusset: rises from the plate top round the collector and slopes to the back
    top = [(FRONT, h - 0.058), (FRONT + 0.010, h - 0.032), (FRONT + 0.024, h - 0.006),
           (yc, h), (yc + 0.026, h - 0.007), (BACK, h - 0.022), (BACK, h - 0.070),
           (FRONT + t, h - 0.070), (FRONT + t, h - 0.058)]
    # same gusset upside down, squeezed to stay inside the 55 mm bottom end zone
    bottom = [(y, (HEIGHT - z) * 0.052 / 0.070) for y, z in top]
    for side, (a, b) in (("sx", (x0, x0 + 0.0025)), ("dx", (x1 - 0.0025, x1))):
        parts.append(prism(f"Pinna alta {side}", top, a, b))
        parts.append(prism(f"Pinna bassa {side}", bottom, a, b))
    return parts


def element(x0, x1):
    parts = (oscar_parts if MODEL == "oscar" else vip_parts)(x0, x1)
    for part in parts:
        bevel(part, 0.0006, segments=2, angle=40.0)
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = "Elemento"
    obj.data.materials.append(white)
    bpy.ops.object.shade_auto_smooth(angle=math.radians(30))
    return obj


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = SPEC["title"]
scene.unit_settings.system = "METRIC"

white = material("Bianco RAL 9010", (0.86, 0.855, 0.83), 0.30)
chrome = material("Cromo", (0.80, 0.81, 0.82), 0.07, 1.0)
brass = material("Ottone", (0.72, 0.55, 0.28), 0.28, 1.0)

# --- one element, centred on the origin, exported alone --------------------------
single = element(-ELEMENT_W / 2.0, ELEMENT_W / 2.0)
for vertex in single.data.vertices:
    vertex.co.z -= HEIGHT / 2.0

bpy.ops.object.select_all(action="DESELECT")
single.select_set(True)
bpy.context.view_layer.objects.active = single
bpy.ops.export_scene.gltf(filepath=str(ROOT / f"public/models/hvac/global-{MODEL}-section.glb"),
                          export_format="GLB", use_selection=True, use_active_scene=True)

# --- review assembly: ten elements at the reference height ---------------------------
ELEMENTS = 10
review = bpy.data.collections.new("Anteprima 10 elementi")
scene.collection.children.link(review)
for i in range(ELEMENTS):
    copy = single.copy()
    copy.data = single.data
    copy.name = f"Elemento {i + 1:02d}"
    copy.location = ((i - (ELEMENTS - 1) / 2.0) * PITCH, 0, 0)
    review.objects.link(copy)
single.hide_render = single.hide_viewport = True
width = ELEMENTS * PITCH
conn_z, conn_y = -SPEC["interaxis"] / 2.0, DEPTH / 2.0 - 0.0325  # glTF +Z is Blender -Y
for side in (-1, 1):  # bottom valve and lockshield, side connection, brass body, white wheel
    x = side * width / 2.0
    for obj, mat in (
        (cylinder("Raccordo", 0.016, 0.012, (x + side * 0.006, conn_y, conn_z), vertices=48), white),
        (cylinder("Corpo valvola", 0.0125, 0.030, (x + side * 0.027, conn_y, conn_z), vertices=6), brass),
        (cylinder("Volantino", 0.020, 0.018, (x + side * 0.051, conn_y, conn_z), vertices=48), white),
        (cylinder("Tubo", 0.011, 0.060, (x + side * 0.027, conn_y, conn_z - 0.045), "Z"), chrome),
    ):
        obj.data.materials.append(mat)
        review.objects.link(obj)
        bpy.context.collection.objects.unlink(obj)
vent = cylinder("Sfiato aria", 0.010, 0.016, (width / 2.0 - 0.040, 0.0, HEIGHT / 2.0 + 0.004), "Z")
vent.data.materials.append(white)
review.objects.link(vent)
bpy.context.collection.objects.unlink(vent)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / f"assets/blender/global-{MODEL}-realistic.blend"))
