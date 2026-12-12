"""Cordivari living: un elemento per famiglia, ripetuto dal viewer.

Stessa convenzione di cordivari-rosy.py e cordivari-tandem.py: il GLB contiene UN elemento
centrato nell'origine, fronte verso +Z glTF (-Y in Blender), lunghezza lungo Y glTF (Z in
Blender), ripetuto dal viewer al passo della famiglia. Le lame sono lunghe 1800 mm di
riferimento e il viewer ne allunga solo la parte centrale (src/domain/catalogs/tandem-sections.ts).

Famiglie e profili dalle schede tecniche Cordivari 2025/2026:
  Alice 18/22/25   collettori orizzontali tondi Ø30, lame tonde Ø18/22/25, una o due file.
  Karin VX         collettori Ø30, lame rettangolari 15x20, una o due file.
  Keira            collettori Ø38, lame rettangolari 10x50; Tandem: lama unica 10x85
                   centrata (le due 10x50 sfalsate si sovrapponevano di 15 mm).
  Doriana          collettori semiovali 30x40, lame tonde Ø25.
  Giada 18 inox    stessi profili di Alice 18 (Ø30 + Ø18): riusa il GLB di Alice 18.
  Tamara           senza collettori tondi, lame ellittiche 50x25 e barre tonde posteriori
                   di estremita' (profondita' totale 30).
  Rosy 70           collettori Ø30, lame rettangolari 70x11, una o due file.
  Rosy Max         collettori Ø38, doppia fila di lame 50x10 (collettore a 20 mm dall'estremo).

Dove la scheda non quota la profondita' (Rosy 70, Rosy Max) si usano le quote di ingombro
del catalogo, gia' stimate dall'import; le teste restano fisse e la lama si allunga al centro.

Run:  blender -b --factory-startup --python scripts/blender/cordivari-living.py
"""
from pathlib import Path
import math

import bpy

ROOT = Path(__file__).resolve().parents[2]
MM = 0.001
H = 1.800  # altezza di riferimento, come Rosy/Tamara Tandem

# Un elemento per voce. Le quote sono in mm; y e depth negativi sono il fronte (-Y in Blender).
ELEMENTS = [
    dict(file="cordivari-alice18-element", pitch=25, depth=55, fixed=32, axis=15,
         blades=[dict(shape="round", y=-18.5, diameter=18)],
         collector=dict(shape="round", y=12.5, radius=15)),
    dict(file="cordivari-alice18-tandem-element", pitch=25, depth=85, fixed=32, axis=15,
         blades=[dict(shape="round", y=-33.5, diameter=18), dict(shape="round", y=33.5, diameter=18)],
         collector=dict(shape="round", y=0, radius=15)),
    dict(file="cordivari-alice22-element", pitch=30, depth=55, fixed=32, axis=15,
         blades=[dict(shape="round", y=-16.5, diameter=22)],
         collector=dict(shape="round", y=12.5, radius=15)),
    dict(file="cordivari-alice22-tandem-element", pitch=30, depth=85, fixed=32, axis=15,
         blades=[dict(shape="round", y=-31.5, diameter=22), dict(shape="round", y=31.5, diameter=22)],
         collector=dict(shape="round", y=0, radius=15)),
    dict(file="cordivari-alice25-element", pitch=37, depth=65, fixed=32, axis=15,
         blades=[dict(shape="round", y=-20, diameter=25)],
         collector=dict(shape="round", y=17.5, radius=15)),
    dict(file="cordivari-alice25-tandem-element", pitch=37, depth=95, fixed=32, axis=15,
         blades=[dict(shape="round", y=-35, diameter=25), dict(shape="round", y=35, diameter=25)],
         collector=dict(shape="round", y=0, radius=15)),
    dict(file="cordivari-karin-element", pitch=25, depth=55, fixed=32, axis=15,
         blades=[dict(shape="rect", y=-17.5, width=15, thickness=20)],
         collector=dict(shape="round", y=12.5, radius=15)),
    dict(file="cordivari-karin-tandem-element", pitch=25, depth=85, fixed=32, axis=15,
         blades=[dict(shape="rect", y=-32.5, width=15, thickness=20),
                 dict(shape="rect", y=32.5, width=15, thickness=20)],
         collector=dict(shape="round", y=0, radius=15)),
    dict(file="cordivari-keira-element", pitch=30, depth=55, fixed=40, axis=19,
         blades=[dict(shape="rect", y=-2.5, width=10, thickness=50)],
         collector=dict(shape="round", y=8.5, radius=19)),
    # Tandem: UNA lama rettangolare 10x85 centrata (le due 10x50 sfalsate si
    # sovrapponevano di 15 mm con facce laterali coplanari: z-fighting e
    # ingombro esterno identico). Stessa bbox 29,6x1800x85, un solo collettore.
    dict(file="cordivari-keira-tandem-element", pitch=30, depth=85, fixed=40, axis=19,
         blades=[dict(shape="rect", y=0, width=10, thickness=85)],
         collector=dict(shape="round", y=0, radius=19)),
    dict(file="cordivari-doriana-element", pitch=36, depth=40, fixed=48, axis=25,
         blades=[dict(shape="round", y=-7.5, diameter=25)],
         collector=dict(shape="oval", y=0, depth_size=40, height=30)),
    # Tamara: foto ufficiale con barre tonde posteriori alle due estremita'
    # (visibili sopra i tubi e negli interstizi in basso), nessun collettore
    # tondo davanti. Tubo ovale 50x25 sfalsato avanti di 2,5 mm, barre Ø10 a
    # y=+10 (dietro, Ø10 stimato da foto: nessuna quota in scheda): profondita'
    # totale 30 come in catalogo, centrata.
    dict(file="cordivari-tamara-element", pitch=60, depth=30, fixed=34, axis=17,
         blades=[dict(shape="oval", y=-2.5, width=50, depth_size=25)],
         endBars=dict(y=10, radius=5),
         collector=None),
    dict(file="cordivari-rosy70-element", pitch=76, depth=55, fixed=46, axis=29,
         blades=[dict(shape="rect", y=-22, width=70, thickness=11)],
         collector=dict(shape="round", y=12.5, radius=15)),
    dict(file="cordivari-rosy70-tandem-element", pitch=76, depth=85, fixed=46, axis=29,
         blades=[dict(shape="rect", y=-37, width=70, thickness=11),
                 dict(shape="rect", y=37, width=70, thickness=11)],
         collector=dict(shape="round", y=0, radius=15)),
    dict(file="cordivari-rosy-max-element", pitch=56, depth=85, fixed=41, axis=20,
         blades=[dict(shape="rect", y=-37.5, width=50, thickness=10),
                 dict(shape="rect", y=37.5, width=50, thickness=10)],
         collector=dict(shape="round", y=0, radius=19)),
]


def material(name, color, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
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


def blade_round(name, y, diameter, z0, z1):
    return part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=diameter / 2, depth=z1 - z0, location=(0, y, (z0 + z1) / 2)))


def blade_rect(name, y, width, thickness, z0, z1, x=0.0):
    return box(name, x - width / 2, x + width / 2, y - thickness / 2, y + thickness / 2,
               z0, z1, bevel=0.5 * MM)


def blade_oval(name, y, width, depth, z0, z1):
    """Lama ellittica con le testate tonde, come i tubi ovali Tamara."""
    rx, ry, dome = width / 2, depth / 2, depth / 2
    parts = [part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=1, depth=(z1 - z0) - 2 * dome,
        location=(0, y, (z0 + z1) / 2)))]
    parts[0].scale = (rx, ry, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for sign in (-1, 1):
        zc = (z1 - dome) if sign > 0 else (z0 + dome)
        sphere = part(f"{name}-testa", lambda: bpy.ops.mesh.primitive_uv_sphere_add(
            segments=40, ring_count=12, radius=1, location=(0, y, zc)))
        sphere.scale = (rx, ry, dome)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        parts.append(sphere)
    return parts


def collector_round(name, y, z, radius, length):
    return part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=radius, depth=length, location=(0, y, z),
        rotation=(0, math.pi / 2, 0)))


def collector_oval(name, y, z, depth_size, height, length):
    obj = part(name, lambda: bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=1, depth=length, location=(0, y, z),
        rotation=(0, math.pi / 2, 0)))
    # Dopo transform_apply l'asse lungo è X: la sezione ellittica scala Y (profondità) e Z (altezza).
    obj.scale = (1, depth_size / 2, height / 2)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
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


def element(spec, mat):
    pitch = spec["pitch"] * MM
    axis = spec["axis"] * MM
    half = H / 2
    parts = []
    for blade in spec["blades"]:
        y = blade["y"] * MM
        if blade["shape"] == "round":
            parts.append(blade_round("Lama", y, blade["diameter"] * MM, -half, half))
        elif blade["shape"] == "rect":
            parts.append(blade_rect("Lama", y, blade["width"] * MM, blade["thickness"] * MM,
                                    -half, half, blade.get("x", 0) * MM))
        else:
            parts.extend(blade_oval("Lama", y, blade["width"] * MM, blade["depth_size"] * MM,
                                    -half, half))
    bars = spec.get("endBars")
    if bars:  # barre tonde di estremita' a filo delle testate (Tamara)
        for z in (-(half - bars["radius"] * MM), half - bars["radius"] * MM):
            parts.append(collector_round("Barra", bars["y"] * MM, z,
                                         bars["radius"] * MM, pitch - 0.4 * MM))
    c = spec["collector"]
    if c is not None:
        for blade in spec["blades"]:  # ponte di saldatura lama-collettore alle due testate
            y = blade["y"] * MM
            if blade["shape"] == "round":
                rear = y + blade["diameter"] * MM / 2
            elif blade["shape"] == "rect":
                rear = y + blade["thickness"] * MM / 2
            else:
                rear = y + blade["depth_size"] * MM / 2
            front = (c["y"] * MM) - (
                (c["depth_size"] if c["shape"] == "oval" else c["radius"] * 2) * MM / 2)
            if front > rear + 0.4 * MM:
                for z in (-(half - axis), half - axis):
                    x = blade.get("x", 0) * MM
                    parts.append(box("Ponte", x - 12 * MM, x + 12 * MM, rear, front,
                                     z - 8 * MM, z + 8 * MM))
        for z in (-(half - axis), half - axis):
            if c["shape"] == "round":
                parts.append(collector_round("Collettore", c["y"] * MM, z,
                                             c["radius"] * MM, pitch - 0.4 * MM))
            else:
                parts.append(collector_oval("Collettore", c["y"] * MM, z,
                                            c["depth_size"] * MM, c["height"] * MM,
                                            pitch - 0.4 * MM))
    name = "Elemento " + spec["file"].replace("cordivari-", "").replace("-element", "")
    return join(parts, name, mat)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
white = material("Bianco RAL 9010", (0.86, 0.855, 0.83), 0.30)

exported = []
for spec in ELEMENTS:
    obj = element(spec, white)
    export(obj, spec["file"] + ".glb")
    exported.append((obj, spec))

# --- anteprima di revisione: cinque elementi per famiglia, su parete e con luce ---------------
review = bpy.data.collections.new("Anteprima")
scene.collection.children.link(review)
for index, (element_obj, spec) in enumerate(exported):
    row, column = divmod(index, 8)
    shift = (column - 3.5) * 0.86
    for i in range(5):
        copy = element_obj.copy()
        copy.data = element_obj.data
        copy.location = (shift + (i - 2) * spec["pitch"] * MM, 0,
                         row * 1.95 + H / 2 + 0.05)
        review.objects.link(copy)
    element_obj.hide_render = element_obj.hide_viewport = True
wall_mat = material("Parete", (0.78, 0.76, 0.72), 0.9)
for name, size, loc in (("Parete", (10, 0.02, 5.2), (0, 0.6, 2.2)),
                        ("Pavimento", (10, 6, 0.02), (0, -1.2, 0))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(wall_mat)
sun = bpy.data.lights.new("Sole", "AREA")
sun.energy, sun.size = 140, 2.5
sun_obj = bpy.data.objects.new("Luce", sun)
sun_obj.location, sun_obj.rotation_euler = (2.0, -3.0, 5.0), (math.radians(55), 0, math.radians(20))
scene.collection.objects.link(sun_obj)
fill = bpy.data.lights.new("Riempimento", "AREA")
fill.energy, fill.size = 40, 3.0
fill_obj = bpy.data.objects.new("Riempimento", fill)
fill_obj.location, fill_obj.rotation_euler = (-2.5, -2.0, 2.0), (math.radians(80), 0, math.radians(-25))
scene.collection.objects.link(fill_obj)
camera = bpy.data.cameras.new("Camera")
camera.type = "ORTHO"
camera.ortho_scale = 9.5
cam_obj = bpy.data.objects.new("Camera", camera)
cam_obj.location, cam_obj.rotation_euler = (0, -9.0, 2.3), (math.radians(90), 0, 0)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj
scene.render.engine = "CYCLES"
scene.cycles.samples, scene.cycles.use_denoising = 32, True
scene.render.resolution_x, scene.render.resolution_y = 2000, 1200
scene.render.resolution_percentage = 50
scene.view_settings.exposure = -0.4
scene.render.filepath = str(ROOT / "output/verifiche-realismo/cordivari-living.png")
bpy.ops.render.render(write_still=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets/blender/cordivari-living-realistic.blend"))


