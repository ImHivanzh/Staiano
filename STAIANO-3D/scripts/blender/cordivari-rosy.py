"""Cordivari Rosy e Rosy Tandem: un elemento per famiglia, ripetuto dal viewer.

Come Tamara/Arianna Tandem, il GLB contiene UN solo elemento centrato nell'origine, fronte verso
+Z glTF (cioè -Y in Blender), lunghezza lungo Y glTF; il viewer lo ripete al passo di 56 mm, ne
allunga solo la parte centrale all'altezza del catalogo e, per le versioni orizzontali, lo ruota.

  Rosy         lama rettangolare 50×10 mm davanti, collettore Ø38 dietro (interasse H−58 → asse a
               29 mm dall'estremo), profondità 55 mm dal disegno di scheda.
  Rosy Tandem  due lame 50×10 mm, una davanti e una dietro, collettore Ø38 al centro, profondità 84 mm.

Altezza di riferimento 1800 mm, estremità fisse 50 mm (src/domain/catalogs/tandem-sections.ts):
ogni vertice diverso da quelli delle lame (solo agli estremi) sta entro i 50 mm.
Quote da schede tecniche Cordivari Rosy / Rosy Tandem (05-2025); la forma segue le foto di prodotto.

Run:  blender -b --factory-startup --python scripts/blender/cordivari-rosy.py
"""
from pathlib import Path
import math

import bpy

ROOT = Path(__file__).resolve().parents[2]
MM = 0.001
H = 1.800  # altezza di riferimento
PITCH = 56 * MM
R = 19 * MM  # collettore Ø38
AXIS = 29 * MM  # asse del collettore dall'estremo (interasse = H − 58)


def material(name, color, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def box(name, x0, x1, y0, y1, z0, z1, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (x1 - x0, y1 - y0, z1 - z0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new("Raggi", "BEVEL")
        mod.width, mod.segments, mod.limit_method = bevel, 2, "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def collector(name, y, z):
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=R, depth=PITCH - 0.2 * MM,
                                        location=(0, y, z), rotation=(0, math.pi / 2, 0))
    obj = bpy.context.object
    obj.name = name
    return obj


def join(objects, name, mat):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    merged = bpy.context.object
    merged.name = merged.data.name = name
    merged.data.materials.clear()
    merged.data.materials.append(mat)
    for polygon in merged.data.polygons:
        polygon.use_smooth = True
    return merged


def export(obj, filename):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/hvac" / filename),
                              export_format="GLB", use_selection=True, use_active_scene=True)


def element(tandem):
    depth = 84 * MM if tandem else 55 * MM
    front = -depth / 2
    parts = []
    if tandem:
        rows = [(front, front + 10 * MM), (-front - 10 * MM, -front)]
        yc, stubs = 0.0, [(front + 10 * MM - 0.5 * MM, -R + 2 * MM), (R - 2 * MM, -front - 10 * MM + 0.5 * MM)]
    else:
        rows = [(front, front + 10 * MM)]
        yc = depth / 2 - R
        stubs = [(front + 10 * MM - 0.5 * MM, yc - R + 2 * MM)]
    for y0, y1 in rows:  # lame: solo vertici agli estremi, quindi si allungano senza deformarsi
        parts.append(box("Lama", -25 * MM, 25 * MM, y0, y1, -H / 2, H / 2, bevel=0.6 * MM))
    for z in (-(H / 2 - AXIS), H / 2 - AXIS):
        parts.append(collector("Collettore", yc, z))
        for y0, y1 in stubs:  # ponte di saldatura lama-collettore
            parts.append(box("Ponte", -12 * MM, 12 * MM, y0, y1, z - 8 * MM, z + 8 * MM))
    return join(parts, "Elemento Rosy Tandem" if tandem else "Elemento Rosy", white)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
white = material("Bianco RAL 9010", (0.86, 0.855, 0.83), 0.30)

rosy = element(False)
export(rosy, "cordivari-rosy-element.glb")
tandem = element(True)
export(tandem, "cordivari-rosy-tandem-element.glb")

# --- anteprima di revisione: dieci elementi per famiglia, su parete e con luce -----------------
review = bpy.data.collections.new("Anteprima")
scene.collection.children.link(review)
for element_obj, shift in ((rosy, -0.45), (tandem, 0.45)):
    for i in range(10):
        copy = element_obj.copy()
        copy.data = element_obj.data
        copy.location = (shift + (i - 4.5) * PITCH, 0, H / 2 + 0.2)
        review.objects.link(copy)
    element_obj.hide_render = element_obj.hide_viewport = True
wall_mat = material("Parete", (0.78, 0.76, 0.72), 0.9)
for name, size, loc in (("Parete", (3, 0.02, 3), (0, 0.0675, 1.5)), ("Pavimento", (3, 3, 0.02), (0, -1, 0))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(wall_mat)
sun = bpy.data.lights.new("Sole", "AREA")
sun.energy, sun.size = 220, 2.0
sun_obj = bpy.data.objects.new("Luce", sun)
sun_obj.location, sun_obj.rotation_euler = (1.0, -2.0, 2.6), (math.radians(60), 0, math.radians(25))
scene.collection.objects.link(sun_obj)
camera = bpy.data.cameras.new("Camera")
camera.lens = 40
cam_obj = bpy.data.objects.new("Camera", camera)
cam_obj.location, cam_obj.rotation_euler = (0.2, -3.4, 1.15), (math.radians(88), 0, math.radians(3))
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj
scene.render.engine = "CYCLES"
scene.cycles.samples, scene.cycles.use_denoising = 24, True
scene.render.resolution_x, scene.render.resolution_y = 1280, 960
scene.render.resolution_percentage = 50
scene.render.filepath = str(ROOT / "output/verifiche-realismo/cordivari-rosy.png")
bpy.ops.render.render(write_still=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/cordivari-rosy-realistic.blend"))
