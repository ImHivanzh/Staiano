"""Cordivari Tamara Tandem e Arianna Tandem: un elemento per famiglia, ripetuto dal viewer.

Come Global VIP/OSCAR, il GLB contiene UN solo elemento centrato nell'origine, fronte verso +Z
glTF (cioè -Y in Blender), asse lungo Y glTF; il viewer lo ripete a passo fisso, ne allunga solo
la parte centrale all'altezza del catalogo e aggiunge valvole e finiture del progetto.

  Tamara Tandem  passo 60 mm: due tubi ovali 50 × 40 mm, uno davanti e uno dietro, teste tonde.
                 Altezza di riferimento 1800 mm, teste fisse 22 mm (src/domain/catalogs/tandem-sections.ts).
  Arianna Tandem passo 56 mm: due tubi tondi Ø38 sovrapposti di 5 mm (profondità 71 mm dalla scheda),
                 collettore Ø30 in alto e in basso. Altezza di riferimento 1830 mm, estremità fisse 30 mm.

Quote da schede tecniche Cordivari (Tamara Tandem N-8-202, Arianna Tandem R-24-2026); la forma
segue le foto di prodotto. Il tubo ovale 50×25 della scheda è reso 50×40 per fare la profondità 95.

Run:  blender -b --factory-startup --python scripts/blender/cordivari-tandem.py
"""
from pathlib import Path
import math

import bmesh
import bpy

ROOT = Path(__file__).resolve().parents[2]
MM = 0.001


def material(name, color, roughness, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def part(name, make):
    bpy.ops.object.select_all(action="DESELECT")
    make()
    obj = bpy.context.object
    obj.name = name
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return obj


def ellipse_tube(name, x, y, z0, z1, rx, ry, dome):
    """Tubo ellittico lungo Z (Blender), da z0 a z1, con teste tonde se dome > 0."""
    parts = []
    length = z1 - z0 - (2 * dome)
    parts.append(part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=1, depth=length, location=(x, y, (z0 + z1) / 2))))
    parts[0].scale = (rx, ry, 1)
    for sign in (-1, 1) if dome else ():
        zc = (z1 - dome) if sign > 0 else (z0 + dome)
        sphere = part(f"{name}-testa", lambda: bpy.ops.mesh.primitive_uv_sphere_add(
            segments=40, ring_count=12, radius=1, location=(x, y, zc)))
        sphere.scale = (rx, ry, dome)
        # solo la metà esterna: la metà interna resta nascosta nel tubo, ma si toglie per pulizia
        parts.append(sphere)
    return parts


def collector(name, x, y, z, length, radius):
    obj = part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=radius, depth=length, location=(x, y, z), rotation=(0, math.pi / 2, 0)))
    return obj


def join(objects, name, mat):
    for obj in objects:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    merged = bpy.context.object
    merged.name = name
    merged.data.name = name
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


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
white = material("Bianco RAL 9010", (0.86, 0.855, 0.83), 0.30)

# --- Tamara Tandem: tubi ovali 50×40, due file in profondità (davanti -Y, dietro +Y) -------------
T_H, T_PITCH = 1.800, 60 * MM
rx, ry, dome = 25 * MM, 20 * MM, 20 * MM
tubes = []
for y in (-27.5 * MM, 27.5 * MM):
    tubes += ellipse_tube("Tubo", 0, y, -T_H / 2, T_H / 2, rx, ry, dome)
tamara = join(tubes, "Elemento Tamara Tandem", white)
export(tamara, "cordivari-tamara-tandem-element.glb")

# --- Arianna Tandem: tubi Ø38 a due file + collettori Ø30 -----------------------------------------
A_H, A_PITCH = 1.830, 56 * MM
parts = []
for y in (-16.5 * MM, 16.5 * MM):
    parts += ellipse_tube("Tubo", 0, y, -A_H / 2 + 15 * MM, A_H / 2 - 15 * MM, 19 * MM, 19 * MM, 0)
for z in (-(A_H / 2 - 15 * MM), A_H / 2 - 15 * MM):
    parts.append(collector("Collettore", 0, 0, z, A_PITCH, 15 * MM))
arianna = join(parts, "Elemento Arianna Tandem", white)
export(arianna, "cordivari-arianna-tandem-element.glb")

# --- anteprima di revisione: otto elementi per famiglia, su parete e con luce ------------------
review = bpy.data.collections.new("Anteprima")
scene.collection.children.link(review)
for element, pitch, count, shift in ((tamara, T_PITCH, 8, -0.45), (arianna, A_PITCH, 8, 0.45)):
    for i in range(count):
        copy = element.copy()
        copy.data = element.data
        copy.location = (shift + (i - (count - 1) / 2) * pitch, 0, element.dimensions.z / 2 + 0.2)
        review.objects.link(copy)
    element.hide_render = element.hide_viewport = True
wall_mat = material("Parete", (0.78, 0.76, 0.72), 0.9)
for name, size, loc in (("Parete", (3, 3, 0.02), (0, 0.0675, 1.5)), ("Pavimento", (3, 3, 0.02), (0, -1, 0))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size if name == "Pavimento" else (3, 0.02, 3)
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
scene.render.filepath = str(ROOT / "output/verifiche-realismo/cordivari-tandem.png")
bpy.ops.render.render(write_still=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/cordivari-tandem-realistic.blend"))
