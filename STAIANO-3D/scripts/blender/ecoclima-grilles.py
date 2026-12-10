"""Ecoclima rectangular grilles and linear slot diffusers, one GLB per catalog variant (real scale, metres).

Archetypes (shapes from the manufacturer photos in public/catalog/, quotas not published by the maker
are reconstructed from them): "double" (EBA, EBV, EBIA, EBCV: front vertical + rear horizontal blades),
"bars" (EBL*: fixed horizontal bars), "slats" (EGA*, EGZ*, ETA, EGS, EAG*, EDC*: inclined slats),
"mesh" (EGQ*: square egg-crate), "perf" (EGFR, EGFF, EAGF, EGA-ONE: perforated plate, texture-tiled holes),
"round" (EAG-AL, EAG-INOX: circular frame with clipped slats), "floor" (EBP*: walkable bar grille), "nozzle" (EDMP*, EDMF: panel with rows of micro-nozzles),
"linear" (EDLH, EDLSV: slot diffusers, built 1000 mm long and scaled along x by the app, the section is constant), "emvs" (EMV-S flat grille: thin frame, inclined horizontal slats), "emvj" (EMV-J overpressure grille: thick frame, 3 wide curved pivoting blades), "emv350" (EMV-350 transfer grille: flat plate, 4 corner holes, 6 horizontal slats). Blade/bar/hole pitch is real, so counts follow the size.

EMV notes (catalog quotes in catalog-data/generated/ecoclima.json, shapes from the photos in public/catalog/):
- EMV-S "Griglia piana": face 154x110, 187x142, 204x179, 250x214 mm; depth (L) 15, 15, 16, 14 mm from bodyDepthMm, no collar tabulated. Slat pitch is not tabulated: reconstructed at 18 mm from the EGA archetype, so the largest size shows ~10 slats like the photo.
- EMV-J "Griglia di sovrapressione": face 154x110, 186x142, 250x214 mm; depth 15 mm. Exactly 3 curved blades per opening height, modelled half-open: the free edge protrudes 7 mm beyond the face plane as in the photo, and the body is recessed by the same amount so the overall depth stays at the catalog 15 mm.
- EMV-350 "Griglie di transito": face 368x130 mm, catalog depth null: modelled 15 mm, proportional to the other EMV. Flat plate with 4 corner holes and exactly 6 slats (pitch = opening/6, ~16 mm).
- EAMV-V "Bocchette in plastica a cappa": face 154/186 mm square, collar Ø100/125/150; hypotheses in build_eamvv (H opening = B-44, L frame depth, L1 hood protrusion, L2 overall depth).
- EDFLB-FL linear return with filter: fixed lengths 800-2000 mm, 3F/4F sections identical to the EDFL twin (A/B/C from catalog); 20 mm slots at 40 mm pitch and 52 mm depth from scripts/blender/edfl-realistic.py, filter mat behind.
Per-variant real size (here and for every grille family) because EcoclimaTerminalBody scales the GLB non-uniformly to the item face width/height and catalog depth: a single generic file (like the old 600x400 EGA6 realistic special, retired from the viewer) would stretch real blade pitch and thickness; at real size every viewer scale factor is ~1.
The outer size is the face the app draws (faceWidthMm/faceHeightMm, else widthMm/heightMm or the nominal
diameter, as in src/domain/air-terminals/geometry.ts terminalFaceDimensions) and the file is named after the
variant id, which is the productId of the project item.
Face on Blender y 0, body toward +y (glTF +Z is the face). Materials named "Profile*" take the finish
chosen in the app; "Interno", "Filtro" stay fixed.
Output: public/models/ecoclima/<family>/<variant id>.glb; the .blend keeps one variant per family.
Run: `blender -b -P scripts/blender/ecoclima-grilles.py` (glTF export does not work through the MCP).
"""
from pathlib import Path
import json
import math
import os
import bpy

ROOT = Path(__file__).resolve().parents[2]
MM = .001

# frame: visible flange width; flange: its thickness (0 = frameless); ret: return wall thickness; depth: body depth (mm)
SPECS = {
    "EBA": dict(kind="double", frame=14, flange=3, ret=2, depth=46, front=(5, 26, 4), rear=(3, 16, 30), pitch=20),
    "EBV": dict(kind="double", frame=18, flange=2, ret=1.5, depth=40, front=(2.5, 18, 3), rear=(2.5, 14, 24), pitch=20),
    "EBCV": dict(kind="double", frame=18, flange=2, ret=1.5, depth=40, front=(2.5, 18, 3), rear=(2.5, 14, 24), pitch=20, curved=True),
    "EBIA": dict(kind="double", frame=20, flange=3, ret=2, depth=60, front=(4, 32, 4), rear=(4, 22, 38), pitch=40),
    "EBLF": dict(kind="bars", frame=3, flange=0, ret=3, depth=40, bar=(3, 25), pitch=12),
    "EBLR": dict(kind="bars", frame=10, flange=2, ret=2, depth=30, bar=(2, 20), pitch=12),
    "EBLS": dict(kind="bars", frame=18, flange=3, ret=2, depth=40, bar=(2, 18), pitch=12, perf_frame=True),
    "EBL3": dict(kind="bars", frame=15, flange=3, ret=2, depth=45, bar=(2, 24), pitch=12, tilt=20, filter=True),
    "EGA": dict(kind="slats", frame=18, flange=3, ret=1.5, pitch=25, chord=28, angle=45, thick=1.5),
    "EGA1-4": dict(kind="slats", frame=18, flange=3, ret=1.5, pitch=25, chord=28, angle=45, thick=1.5, filter=True),
    # EGA6: same slats as EGA1-4 (photo) but the frame is a PUSH door (fixed outer flange, door
    # border + slats hinge on runtime axis); one GLB per variant like every other grille, so the
    # 25 mm pitch stays real at every size (the old single 600x400 realistic file stretched it).
    "EGA6": dict(kind="slats-push", frame=18, flange=3, ret=1.5, pitch=25, chord=28, angle=45, thick=1.5),
    "EGA50": dict(kind="slats", frame=20, flange=3, ret=2, pitch=50, chord=57, angle=35, thick=2),
    "EGA50-3F": dict(kind="slats", frame=20, flange=3, ret=2, pitch=50, chord=57, angle=35, thick=2, filter=True),
    "EGA50-3S": dict(kind="slats", frame=20, flange=3, ret=2, pitch=50, chord=57, angle=35, thick=2),
    "EGZ50": dict(kind="slats", frame=20, flange=3, ret=2, pitch=50, chord=55, angle=40, thick=1.5),
    "EGZ100": dict(kind="slats", frame=20, flange=3, ret=2, pitch=100, chord=105, angle=35, thick=1.5),
    "ETA": dict(kind="slats", frame=12, flange=2, ret=1.5, pitch=20, chord=28, angle=50, thick=1.5),
    "EGS": dict(kind="slats", frame=10, flange=1, ret=1, pitch=10, chord=12, angle=35, thick=1, rib=True),
    "EAG-AL": dict(kind="round", frame=10, flange=2, ret=1.5, pitch=16, chord=18, angle=35, thick=1.5),
    "EAG-INOX": dict(kind="round", frame=8, flange=2, ret=1.5, pitch=16, chord=18, angle=35, thick=1.5),
    "EDLH": dict(kind="linear", frame=0, flange=3, ret=2, depth=60, end=10),
    "EDLSV": dict(kind="linear", frame=0, flange=3, ret=2, depth=90, end=10),
    "EAG": dict(kind="slats", frame=12, flange=2, ret=1.5, pitch=15, chord=17, angle=35, thick=1.5),
    "EAL": dict(kind="slats", frame=12, flange=2, ret=1.5, pitch=15, chord=17, angle=35, thick=1.5),
    "EDC1": dict(kind="slats", frame=15, flange=3, ret=1.5, pitch=18, chord=20, angle=30, thick=1.5),
    "EGQ": dict(kind="mesh", frame=20, flange=3, ret=2, depth=22, pitch=13, thick=1.5),
    "EGQR": dict(kind="mesh", frame=15, flange=3, ret=2, depth=22, pitch=13, thick=1.5),
    "EGQIF": dict(kind="mesh", frame=2, flange=0, ret=2, depth=26, pitch=13, thick=1.5),
    "EGQ1-4": dict(kind="mesh", frame=20, flange=3, ret=2, depth=40, pitch=13, thick=1.5, filter=True),
    "EGQ-PUSH": dict(kind="mesh", frame=15, flange=3, ret=2, depth=35, pitch=13, thick=1.2, filter=True, push_filter=True),
    "EGQR-PUSH": dict(kind="mesh", frame=15, flange=3, ret=2, depth=35, pitch=13, thick=1.2, filter=True, push_filter=True),
    "EGFR": dict(kind="perf", frame=15, flange=3, ret=2, depth=20, tile=6, hole=.3),
    "EGFF": dict(kind="perf", frame=3, flange=0, ret=3, depth=35, tile=6, hole=.3),
    "EAGF": dict(kind="perf", frame=12, flange=2, ret=2, depth=15, tile=8, hole=.3),
    "EGA-ONE": dict(kind="perf", frame=8, flange=2, ret=2, depth=15, tile=12, hole=.3, square=True),
    "EGFC": dict(kind="perf", frame=3, flange=0, ret=3, depth=120, tile=6, hole=.3),
    "EDMP-P": dict(kind="nozzle", frame=12, flange=3, ret=2, depth=30, pitch=50, row_pitch=50, r=10),
    "EDMP-C": dict(kind="nozzle", frame=12, flange=3, ret=2, depth=30, pitch=60, row_pitch=60, r=14),
    "EDMF-S": dict(kind="nozzle", frame=15, flange=2, ret=2, depth=30, pitch=30, row_pitch=30, r=7),
    "EBP": dict(kind="floor", frame=20, flange=8, ret=3, depth=22, pitch=12, thick=4),
    "EBP-T": dict(kind="floor", frame=25, flange=8, ret=3, depth=22, pitch=10, thick=3),
    "EMV-S": dict(kind="emvs", frame=16, flange=2, ret=1.5, pitch=18, chord=14, angle=40, thick=1.2),
    "EMV-J": dict(kind="emvj", frame=20, flange=3, ret=1.5, blades=3, protrude=7, thick=1.2, bulge=3),
    "EMV-350": dict(kind="emv350", frame=16, flange=2, ret=1.5, slats=6, chord=13, angle=40, thick=1.2, depth=15),
    # EAMV-V quotas come from the variant's originalDimensionsMm (B/H/L/L1/L2/D); EDFLB-FL section is the
    # EDFL twin's (scripts/blender/edfl-realistic.py: depth 52, slots 20 wide at 40 pitch), filter behind the slots.
    "EAMV-V": dict(kind="eamvv", frame=22, flange=3, ret=1.5),
    "EDFLB-FL": dict(kind="edflbfl", flange=3, depth=52, slot_w=20, pitch=40, end=10),
}
# EDC1..EDC6 share one photo and one shape
for n in range(2, 7):
    SPECS[f"EDC{n}"] = SPECS["EDC1"]

bpy.ops.wm.read_homefile(use_empty=True)
scene = bpy.context.scene
scene.name = "Griglie Ecoclima"


def mat(name, rgb, metal, rough):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


PROFILE = mat("Profile metallo", (.72, .74, .74), .95, .36)
DARK = mat("Interno", (.03, .035, .035), .05, .8)
FILTER = mat("Filtro", (.45, .5, .55), 0, .9)
FILTER_DARK = mat("Filtro scuro", (.22, .24, .26), 0, .9)  # EDFLB-FL mat behind the feritoie: must read dark through the slots
# Fixed PUSH filter cartridge hardware: never "Profile*" materials, the app must not tint them
FILTER_FRAME = mat("Filtro telaio", (.62, .64, .64), .6, .45)
FILTER_NET = mat("Filtro rete", (.3, .32, .32), .6, .5)
FILTER_CLIP = mat("Filtro fermo", (.9, .9, .88), 0, .5)


def perf_material(square):
    """Tiled perforation: a staggered pair of dark holes per tile, white plate (the app tints it)."""
    n = 64
    img = bpy.data.images.new("perforazione-quadra" if square else "perforazione", n, n)
    px = []
    for j in range(n):
        for i in range(n):
            u, v = i / n, j / n
            d = min(math.hypot(((u - cu + .5) % 1) - .5, ((v - cv + .5) % 1) - .5) if not square else
                    max(abs(((u - cu + .5) % 1) - .5), abs(((v - cv + .5) % 1) - .5)) for cu, cv in ((.25, .25), (.75, .75)))
            hole = d < (.17 if square else .15)
            px += [.04, .04, .04, 1] if hole else [1, 1, 1, 1]
    img.pixels[:] = px
    img.pack()
    m = mat("Profile perforato", (1, 1, 1), .2, .5)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    m.node_tree.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    return m


PERF = {False: perf_material(False), True: perf_material(True)}


def filter_material():
    """Near-white fibrous filter mat: packed fabric texture (pattern of ecoclima-grilles-realistic.py), material not tinted by the app."""
    from mathutils import Vector, noise
    n = 128
    img = bpy.data.images.new("Tessuto filtrante", n, n)
    px = []
    for row in range(n):
        for col in range(n):
            v = .88 + .07 * noise.noise(Vector((col * .12, row * .12, 0))) + .04 * noise.noise(Vector((col * .9, row * 1.8, 3)))
            v = min(max(v, .7), 1.0)
            px += [v, v, v * .99, 1]
    img.pixels[:] = px
    img.pack()
    m = mat("Filtro tessuto", (1, 1, 1), 0, .95)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    p = next(n_ for n_ in m.node_tree.nodes if n_.type == "BSDF_PRINCIPLED")
    m.node_tree.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    return m


FILTER_TEX = filter_material()


def solid(c, name, verts, faces, material, uv_tile=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if uv_tile:
        uv = me.uv_layers.new(name="UVMap")
        for loop in me.loops:
            co = me.vertices[loop.vertex_index].co
            uv.data[loop.index].uv = (co.x / (uv_tile * MM), co.z / (uv_tile * MM))
    me.update()
    o = bpy.data.objects.new(name, me)
    c.objects.link(o)
    o.data.materials.append(material)
    return o


def box(c, name, x0, x1, y0, y1, z0, z1, material, uv_tile=None):
    """Axis-aligned slab, all quotas in mm: x width, y depth (+ toward the back), z height."""
    v = [(x * MM, y * MM, z * MM) for y in (y0, y1) for z in (z0, z1) for x in (x0, x1)]
    return solid(c, name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 2, 6, 4), (1, 5, 7, 3), (0, 4, 5, 1), (2, 3, 7, 6)], material, uv_tile)


def prism(c, name, base, x0, x1, material):
    """Polygon base [(y_mm, z_mm)] extruded along x from x0 to x1 (mm); cross-section of tilted bars and slats."""
    n = len(base)
    v = [(x * MM, y * MM, z * MM) for x in (x0, x1) for y, z in base]
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return solid(c, name, v, faces, material)


def strip_z(c, name, pts, thick, z0, z1, material):
    """Thin wall following the polyline pts [(x_mm, y_mm)], thick (mm) in x, extruded over z0..z1."""
    outline = pts + [(x - math.copysign(thick, pts[0][0]), y) for x, y in reversed(pts)]
    v = [(x * MM, y * MM, z * MM) for z in (z0, z1) for x, y in outline]
    m = len(outline)
    faces = [tuple(range(m)), tuple(range(2 * m - 1, m - 1, -1))] + [(i, (i + 1) % m, m + (i + 1) % m, m + i) for i in range(m)]
    return solid(c, name, v, faces, material)


def tilted(cy, cz, half_y, half_z, deg):
    """Rectangle in the y/z plane rotated by deg about its centre."""
    a = math.radians(deg)
    return [(cy + dy * math.cos(a) - dz * math.sin(a), cz + dy * math.sin(a) + dz * math.cos(a))
            for dy, dz in ((-half_y, -half_z), (half_y, -half_z), (half_y, half_z), (-half_y, half_z))]


def positions(span, pitch):
    """Element centres on a regular pitch, centred in the opening."""
    n = max(1, int(span // pitch))
    start = -(n - 1) * pitch / 2
    return [start + i * pitch for i in range(n)]


def frame_and_walls(c, sp, X, Z, depth, flange_name="Profile_cornice"):
    """Flange (if any) and return walls; returns the opening half sizes."""
    F, T, R = sp["frame"], sp["flange"], sp["ret"]
    ix, iz = X - F, Z - F
    if T:
        m, tile = (PERF[False], 6) if sp.get("perf_frame") else (PROFILE, None)  # EBLS: punched frame (photo)
        box(c, flange_name, -X, X, 0, T, iz, Z, m, uv_tile=tile)
        box(c, flange_name, -X, X, 0, T, -Z, -iz, m, uv_tile=tile)
        box(c, flange_name, -X, -ix, 0, T, -iz, iz, m, uv_tile=tile)
        box(c, flange_name, ix, X, 0, T, -iz, iz, m, uv_tile=tile)
    wx = ix if T else X - R
    wz = iz if T else Z - R
    box(c, "Profile_ritorno", -wx - R, wx + R, T, depth, wz, wz + R, PROFILE)
    box(c, "Profile_ritorno", -wx - R, wx + R, T, depth, -wz - R, -wz, PROFILE)
    box(c, "Profile_ritorno", -wx - R, -wx, T, depth, -wz, wz, PROFILE)
    box(c, "Profile_ritorno", wx, wx + R, T, depth, -wz, wz, PROFILE)
    return ix, iz


def back(c, sp, ix, iz, depth):
    box(c, "Interno", -ix, ix, depth + 1, depth + 2, -iz, iz, DARK)
    if sp.get("filter"):
        box(c, "Filtro", -ix, ix, depth - 4, depth - 3, -iz, iz, FILTER)


def build_double(c, sp, X, Z):
    FRONT, REAR = sp["front"], sp["rear"]
    ix, iz = frame_and_walls(c, sp, X, Z, sp["depth"])
    for x in positions(2 * ix, sp["pitch"]):
        box(c, "Profile_aletta_verticale", x - FRONT[0] / 2, x + FRONT[0] / 2, FRONT[2], FRONT[2] + FRONT[1], -iz, iz, PROFILE)
    for z in positions(2 * iz, sp["pitch"]):
        box(c, "Profile_aletta_orizzontale", -ix, ix, REAR[2], REAR[2] + REAR[1], z - REAR[0] / 2, z + REAR[0] / 2, PROFILE)
    if sp.get("curved"):
        # end plates bent back around the round duct (photo)
        for sign in (-1, 1):
            arc = [(sign * (X - 20 * (1 - math.cos(s * math.pi / 2))), 40 * math.sin(s * math.pi / 2)) for s in [k / 8 for k in range(9)]]
            strip_z(c, "Profile_fianco", arc, 1.5, -Z, Z, PROFILE)
    back(c, sp, ix, iz, sp["depth"])


def build_bars(c, sp, X, Z):
    thick, chord = sp["bar"]
    ix, iz = frame_and_walls(c, sp, X, Z, sp["depth"])
    for z in positions(2 * iz, sp["pitch"]):
        prism(c, "Profile_barra", tilted(chord / 2 + 1, z, chord / 2, thick / 2, sp.get("tilt", 0)), -ix, ix, PROFILE)
    back(c, sp, ix, iz, sp["depth"])


def build_slats(c, sp, X, Z):
    reach = sp["chord"] * math.sin(math.radians(sp["angle"])) + sp["thick"] * math.cos(math.radians(sp["angle"]))
    depth = max(sp["flange"] + 2, round(reach + 3))
    if sp.get("filter"):
        depth += 8
    ix, iz = frame_and_walls(c, sp, X, Z, depth)
    for z in positions(2 * iz, sp["pitch"]):
        prism(c, "Profile_lamella", tilted(reach / 2 + 1, z, sp["thick"] / 2, sp["chord"] / 2, sp["angle"]), -ix, ix, PROFILE)
    if sp.get("rib"):
        box(c, "Profile_montante", -2, 2, 0, reach + 2, -iz, iz, PROFILE)
    back(c, sp, ix, iz, depth)


def build_slats_push(c, sp, X, Z):
    """EGA6 with PUSH closure (photo): the outer flange stays fixed on the wall (Cornice_fissa,
    outside the viewer door pattern); the door is its own border plus the inclined slats inside
    it (Profile_cornice_porta/Profile_lamella, the pattern the viewer hinges). Slats keep the
    EGA pitch count over the full opening (their ends tuck behind the door border, same rigid
    door) and the filter cartridge sits right behind the slat backs, fixed like EGQ-PUSH."""
    a = math.radians(sp["angle"])
    reach = sp["chord"] * math.sin(a) + sp["thick"] * math.cos(a)
    back_y = reach / 2 + 1 + sp["thick"] / 2 * math.cos(a) + sp["chord"] / 2 * math.sin(a)
    cart_y = back_y + 0.9
    depth = int(round(cart_y + 5.2)) + 2
    ix, iz = frame_and_walls(c, sp, X, Z, depth, flange_name="Cornice_fissa")
    b = 8  # door border width, like the EGQ-PUSH door
    box(c, "Profile_cornice_porta", -ix, ix, 0, sp["flange"], iz - b, iz, PROFILE)
    box(c, "Profile_cornice_porta", -ix, ix, 0, sp["flange"], -iz, -iz + b, PROFILE)
    box(c, "Profile_cornice_porta", -ix, -ix + b, 0, sp["flange"], -iz + b, iz - b, PROFILE)
    box(c, "Profile_cornice_porta", ix - b, ix, 0, sp["flange"], -iz + b, iz - b, PROFILE)
    for z in positions(2 * iz, sp["pitch"]):
        prism(c, "Profile_lamella", tilted(reach / 2 + 1, z, sp["thick"] / 2, sp["chord"] / 2, sp["angle"]), -ix, ix, PROFILE)
    filter_cartridge(c, ix, iz, cart_y)
    box(c, "Interno", -ix, ix, depth + 1, depth + 2, -iz, iz, DARK)


def build_flat(c, sp, X, Z, total_depth, count=None):
    """Flat EMV grille: thin frame and inclined horizontal slats inside the catalog depth.

    frame_and_walls/back take total_depth-2 because back() closes the body 1 mm past
    `depth` with a 1 mm dark plate, so the GLB overall depth is exactly total_depth.
    """
    body = total_depth - 2
    ix, iz = frame_and_walls(c, sp, X, Z, body)
    reach = sp["chord"] * math.sin(math.radians(sp["angle"])) + sp["thick"] * math.cos(math.radians(sp["angle"]))
    if count:
        step = 2 * iz / count
        centres = [-iz + step * (i + .5) for i in range(count)]
    else:
        centres = positions(2 * iz, sp["pitch"])
    for z in centres:
        prism(c, "Profile_lamella", tilted(reach / 2 + 1, z, sp["thick"] / 2, sp["chord"] / 2, sp["angle"]), -ix, ix, PROFILE)
    back(c, sp, ix, iz, body)


def build_emvs(c, sp, X, Z, total_depth):
    build_flat(c, sp, X, Z, total_depth)


def build_emv350(c, sp, X, Z, total_depth):
    build_flat(c, sp, X, Z, total_depth, count=sp["slats"])
    for sx in (-1, 1):  # 4 corner holes of the photo: small dark discs flush with the plate
        for sz in (-1, 1):
            hole = ring(c, "Interno", 0, 2.5, -.4, .8, DARK, 16)
            hole.location = ((X - 9) * sx * MM, 0, (Z - 9) * sz * MM)


def build_emvj(c, sp, X, Z, total_depth):
    """Overpressure grille: 3 curved blades half-open, free edge `protrude` mm beyond the face (photo).

    The body is recessed by the protrusion (back plate at total-protrude), so the overall
    depth measured on the GLB stays at the catalog L instead of growing with the open blades.
    """
    P = sp["protrude"]
    body = total_depth - P - 2
    ix, iz = frame_and_walls(c, sp, X, Z, body)
    step = 2 * iz / sp["blades"]
    drop = step * 1.15  # overlap like the photo
    for i in range(sp["blades"]):
        cz = iz - step * (i + .5)
        front = []
        for k in range(5):
            t = k / 4
            y = 3 + (-P - 3) * t - sp["bulge"] * math.sin(math.pi * t)
            front.append((y, cz + drop / 2 - drop * t))
        base = front + [(y + sp["thick"], z) for y, z in reversed(front)]
        prism(c, "Profile_pala", base, -ix, ix, PROFILE)
    back(c, sp, ix, iz, body)


def ring(c, name, r0, r1, y0, y1, material, sides=64):
    """Annulus r0..r1 (mm) extruded along y from y0 to y1; r0 = 0 gives a disc."""
    pts = [(math.cos(k * math.tau / sides), math.sin(k * math.tau / sides)) for k in range(sides)]
    v = [(r * px * MM, y * MM, r * pz * MM) for r in (r1, r0) for y in (y0, y1) for px, pz in pts]
    o, i = 0, 2 * sides  # outer rings at y0 / y1, inner rings at y0 / y1
    faces = []
    for k in range(sides):
        n = (k + 1) % sides
        faces += [(o + k, o + n, o + sides + n, o + sides + k)]  # outer wall
        if r0:
            faces += [(i + k, i + sides + k, i + sides + n, i + n), (o + k, i + k, i + n, o + n), (o + sides + k, o + sides + n, i + sides + n, i + sides + k)]
    if not r0:
        faces += [tuple(range(sides)), tuple(range(2 * sides - 1, sides - 1, -1))]
    return solid(c, name, v, faces, material)


def build_round(c, sp, X, Z):
    """Circular grille: flange ring, return tube and inclined slats clipped to the opening (X = radius)."""
    reach = sp["chord"] * math.sin(math.radians(sp["angle"])) + sp["thick"] * math.cos(math.radians(sp["angle"]))
    depth = max(sp["flange"] + 2, round(reach + 3))
    ri = X - sp["frame"]
    ring(c, "Profile_cornice", ri, X, 0, sp["flange"], PROFILE)
    ring(c, "Profile_ritorno", ri, ri + sp["ret"], sp["flange"], depth, PROFILE)
    for z in positions(2 * ri, sp["pitch"]):
        half = math.sqrt(max(ri * ri - (z + sp["thick"]) ** 2, 0))
        if half > 3:
            prism(c, "Profile_lamella", tilted(reach / 2 + 1, z, sp["thick"] / 2, sp["chord"] / 2, sp["angle"]), -half, half, PROFILE)
    ring(c, "Interno", 0, ri, depth + 1, depth + 2, DARK)


def filter_cartridge(c, ix, iz, y=21.8):
    """Fixed PUSH filter cartridge behind the door (photo: mat in an aluminium frame, wire net, white clips at the bottom).

    Sizes from the variant opening (ix/iz are the half sizes inside the frame): the frame
    outer edge is the opening inset by 2 mm on each side, the mat sits inside its 10 mm border.
    Stack along +y from `y` (net wires), frame and 4 mm mat at y+0.8..y+5.2: with y=21.8 (default,
    EGQ-PUSH egg-crate back at 21) the cartridge front is ~22 mm behind the face instead of the
    flat grey plate at the bottom of the return tube; EGA6 passes its slat back + 0.9.
    Object names stay out of the viewer door pattern (Filtro*) and no material starts with
    "Profile", so the cartridge neither rotates with the door nor is tinted by the app.
    """
    cx, cz = ix - 2, iz - 2  # cartridge frame outer half sizes
    mx, mz = cx - 10, cz - 10  # mat half sizes, inside the frame border
    box(c, "Filtro_telaio", -cx, cx, y + .8, y + 5.2, mz, cz, FILTER_FRAME)
    box(c, "Filtro_telaio", -cx, cx, y + .8, y + 5.2, -cz, -mz, FILTER_FRAME)
    box(c, "Filtro_telaio", -cx, -mx, y + .8, y + 5.2, -mz, mz, FILTER_FRAME)
    box(c, "Filtro_telaio", mx, cx, y + .8, y + 5.2, -mz, mz, FILTER_FRAME)
    box(c, "Filtro", -mx, mx, y + 1.2, y + 5.2, -mz, mz, FILTER_TEX, uv_tile=25)
    for x in positions(2 * mx, 20):  # protective wire net, 20 mm pitch like the realistic models
        box(c, "Filtro_rete", x - .3, x + .3, y, y + .6, -mz, mz, FILTER_NET)
    for z in positions(2 * mz, 20):
        box(c, "Filtro_rete", -mx, mx, y, y + .6, z - .3, z + .3, FILTER_NET)
    for sx in (-1, 1):  # white retaining clips on the bottom frame bar (photo)
        box(c, "Filtro_fermo", sx * mx * .55 - 8, sx * mx * .55 + 8, y - .4, y + 1.2, -cz + 1, -cz + 11, FILTER_CLIP)


def build_mesh(c, sp, X, Z):
    P, t, d = sp["pitch"], sp["thick"], sp["depth"]
    mesh_d = 20
    if sp.get("push_filter"):
        if d != 35 or mesh_d != 20:
            raise ValueError(f"filter_cartridge stack y 21.8-27 is hardcoded for depth=35, mesh_d=20; got depth={d}, mesh_d={mesh_d}")
        # PUSH door per the photo: the outer flange stays fixed on the wall (Cornice_fissa,
        # outside the viewer door pattern); the door is its own border plus the egg-crate grid
        # inside it (Profile_cornice_porta/Profile_maglia*, the pattern the viewer hinges).
        ix, iz = frame_and_walls(c, sp, X, Z, d, flange_name="Cornice_fissa")
        b = 8  # door border width, the grid spans the opening inside it
        box(c, "Profile_cornice_porta", -ix, ix, 0, sp["flange"], iz - b, iz, PROFILE)
        box(c, "Profile_cornice_porta", -ix, ix, 0, sp["flange"], -iz, -iz + b, PROFILE)
        box(c, "Profile_cornice_porta", -ix, -ix + b, 0, sp["flange"], -iz + b, iz - b, PROFILE)
        box(c, "Profile_cornice_porta", ix - b, ix, 0, sp["flange"], -iz + b, iz - b, PROFILE)
        for x in positions(2 * (ix - b), P):
            box(c, "Profile_maglia_verticale", x - t / 2, x + t / 2, 1, 1 + mesh_d, -(iz - b), iz - b, PROFILE)
        for z in positions(2 * (iz - b), P):
            box(c, "Profile_maglia_orizzontale", -(ix - b), ix - b, 1, 1 + mesh_d, z - t / 2, z + t / 2, PROFILE)
        filter_cartridge(c, ix, iz)
        box(c, "Interno", -ix, ix, d + 1, d + 2, -iz, iz, DARK)
        return
    ix, iz = frame_and_walls(c, sp, X, Z, d)
    for x in positions(2 * ix, P):
        box(c, "Profile_maglia_verticale", x - t / 2, x + t / 2, 1, 1 + mesh_d, -iz, iz, PROFILE)
    for z in positions(2 * iz, P):
        box(c, "Profile_maglia_orizzontale", -ix, ix, 1, 1 + mesh_d, z - t / 2, z + t / 2, PROFILE)
    back(c, sp, ix, iz, d)


def build_perf(c, sp, X, Z):
    ix, iz = frame_and_walls(c, sp, X, Z, sp["depth"])
    box(c, "Profile_lamiera_forata", -ix, ix, 0, 1.2, -iz, iz, PERF[bool(sp.get("square"))], uv_tile=sp["tile"])
    back(c, sp, ix, iz, sp["depth"])


def build_floor(c, sp, X, Z):
    ix, iz = frame_and_walls(c, sp, X, Z, sp["depth"])
    for z in positions(2 * iz, sp["pitch"]):
        box(c, "Profile_barra", -ix, ix, 0, sp["depth"] - 4, z - sp["thick"] / 2, z + sp["thick"] / 2, PROFILE)
    for x in positions(2 * ix, 160):
        box(c, "Profile_traverso", x - 2, x + 2, sp["depth"] - 8, sp["depth"] - 4, -iz, iz, PROFILE)


def cup(c, x, z, r, sides=12):
    """Raised nozzle ring on the face (y -3 .. 0) with a dark bore."""
    ring = [(x + r * math.cos(k * math.tau / sides), z + r * math.sin(k * math.tau / sides)) for k in range(sides)]
    bore = [(x + r * .6 * math.cos(k * math.tau / sides), z + r * .6 * math.sin(k * math.tau / sides)) for k in range(sides)]
    v = [(px * MM, 0, pz * MM) for px, pz in ring] + [(px * MM, -3 * MM, pz * MM) for px, pz in bore]
    solid(c, "Profile_ugello", v, [(k, (k + 1) % sides, sides + (k + 1) % sides, sides + k) for k in range(sides)], PROFILE)
    solid(c, "Interno", v[sides:], [tuple(range(sides - 1, -1, -1))], DARK)


def build_nozzle(c, sp, X, Z):
    ix, iz = frame_and_walls(c, sp, X, Z, sp["depth"])
    box(c, "Profile_pannello", -ix, ix, 0, 1.5, -iz, iz, PROFILE)
    for z in positions(2 * iz - 2 * sp["r"], sp["row_pitch"]):
        for x in positions(2 * ix - 2 * sp["r"], sp["pitch"]):
            cup(c, x, z, sp["r"])
            collar = ring(c, "Profile_collare", sp["r"] * .9, sp["r"] * 1.35, -1.5, 0, PROFILE, 24)  # shallow collar around each nozzle (photo)
            collar.location = (x * MM, 0, z * MM)
    back(c, sp, ix, iz, sp["depth"])


def build_eamvv(c, sp, X, Z, H, L, L1, L2, D):
    """Plastic supply/return vent with a curved hood ("bocca di lupo", photo): flat square frame, hood
    sheet dropping from the top of the central opening and bending outward, triangular side cheeks,
    rear round collar. Quotas (catalog variant): B=face (154/186), D=collar (100/125/150).
    Declared hypotheses: H is the square opening/hood height (H = B-44 on every size, so the frame
    border is 22 mm), L=15 is the frame depth, L1 is the hood protrusion beyond the face and L2 the
    overall depth from hood tip to collar end (collar end at L2-L1 behind the face).
    Ripartizione L1/L2 non verificabile dal catalogo: L1=sporgenza adottata; l'alternativa (L1=collo)
    darebbe sporgenze 42/56/51 con bbox invariata.
    One screw in the top-right corner (photo)."""
    ix, iz = frame_and_walls(c, sp, X, Z, L)
    hx, hz = H / 2, H / 2
    back_y = L2 - L1
    box(c, "Interno", -ix, ix, L - 1, L, -iz, iz, DARK)
    ring(c, "Profile_collo", D / 2 - 1.5, D / 2, 6, back_y, PROFILE, 48)
    ring(c, "Interno", 0, D / 2 - 1.5, back_y - 1, back_y, DARK, 48)
    front = [(-L1 * (1 - math.cos(t * math.pi / 2)), hz - H * math.sin(t * math.pi / 2)) for t in [k / 24 for k in range(25)]]
    sheet = front + [(y + 1.5, z) for y, z in reversed(front)]
    cappa = prism(c, "Profile_cappa", sheet, -hx, hx, PROFILE)
    for p in cappa.data.polygons:
        p.use_smooth = True
    cheek = front + [(0, -hz)]
    prism(c, "Profile_fianco", cheek, -hx, -hx + 1.5, PROFILE)
    prism(c, "Profile_fianco", cheek, hx - 1.5, hx, PROFILE)
    screw = ring(c, "Interno_vite", 0, 2.5, -1.2, .3, FILTER_CLIP, 16)  # raised white button (photo), fixed material, never tinted
    screw.location = ((X - 11) * MM, 0, (Z - 11) * MM)


def build_edflbfl(c, sp, X, Z, slots):
    """Return linear diffuser with filter (photo): white flange with `slots` feritoie at the EDFL twin's
    40 mm pitch / 20 mm slot (scripts/blender/edfl-realistic.py), filter mat behind the slots, 52 mm body
    (twin depth; catalog bodyDepthMm is null and A/B/C match EDFL 3F/4F exactly: 126/150/121, 166/190/161)."""
    T, depth, end = sp["flange"], sp["depth"], sp["end"]
    centres = [(k - (slots - 1) / 2) * sp["pitch"] for k in range(slots)]
    edges = [-Z]
    for zc in centres:
        edges += [zc - sp["slot_w"] / 2, zc + sp["slot_w"] / 2]
    edges.append(Z)
    for k in range(0, len(edges), 2):
        if edges[k + 1] > edges[k]:
            box(c, "Profile_cornice", -X, X, 0, T, edges[k], edges[k + 1], PROFILE)
    for zc in centres:
        box(c, "Profile_testata", -X, -X + end, 0, T, zc - sp["slot_w"] / 2, zc + sp["slot_w"] / 2, PROFILE)
        box(c, "Profile_testata", X - end, X, 0, T, zc - sp["slot_w"] / 2, zc + sp["slot_w"] / 2, PROFILE)
        for s in (-1, 1):  # slot walls sit outside the free 20 mm opening, in the separator land
            lo = zc + s * sp["slot_w"] / 2 + (0 if s > 0 else -2)
            box(c, "Profile_parete", -X + end, X - end, T, depth - 2, lo, lo + 2, PROFILE)
    box(c, "Filtro", -X + end, X - end, 28, 34, centres[0] - sp["slot_w"] / 2, centres[-1] + sp["slot_w"] / 2, FILTER_DARK)
    box(c, "Profile_ritorno", -X, X, T, depth - 2, Z - 2, Z, PROFILE)
    box(c, "Profile_ritorno", -X, X, T, depth - 2, -Z, -Z + 2, PROFILE)
    box(c, "Interno", -X, X, depth - 2, depth, -Z, Z, DARK)


def build_linear(c, sp, X, Z, slots, slot_w):
    """Flush slot diffuser: white flange with `slots` dark slots across its width, body behind."""
    T, depth, end = sp["flange"], sp["depth"], sp["end"]
    centres = [(k - (slots - 1) / 2) * (2 * Z / slots) for k in range(slots)]
    edges = [-Z]
    for zc in centres:
        edges += [zc - slot_w / 2, zc + slot_w / 2]
    edges.append(Z)
    for k in range(0, len(edges), 2):
        if edges[k + 1] > edges[k]:
            box(c, "Profile_cornice", -X, X, 0, T, edges[k], edges[k + 1], PROFILE)
    for zc in centres:
        box(c, "Profile_testata", -X, -X + end, 0, T, zc - slot_w / 2, zc + slot_w / 2, PROFILE)
        box(c, "Profile_testata", X - end, X, 0, T, zc - slot_w / 2, zc + slot_w / 2, PROFILE)
        box(c, "Interno", -X + end, X - end, depth, depth + 1, zc - slot_w / 2, zc + slot_w / 2, DARK)
    box(c, "Profile_ritorno", -X, X, T, depth, Z - 2, Z, PROFILE)
    box(c, "Profile_ritorno", -X, X, T, depth, -Z, -Z + 2, PROFILE)


BUILDERS = dict(round=build_round, nozzle=build_nozzle, double=build_double, bars=build_bars, slats=build_slats, mesh=build_mesh, perf=build_perf, floor=build_floor)
BUILDERS["slats-push"] = build_slats_push


def build(fam, v, w, h, keep):
    code = v["id"]
    out = ROOT / "public/models/ecoclima" / fam.lower()
    out.mkdir(parents=True, exist_ok=True)
    c = bpy.data.collections.new(code)
    scene.collection.children.link(c)
    sp = SPECS[fam]
    if sp["kind"] == "linear":
        build_linear(c, sp, w / 2, h / 2, v["slotCount"] or 1, v["slotWidthMm"] or 20)
    elif sp["kind"] == "eamvv":
        d = v["originalDimensionsMm"]
        build_eamvv(c, sp, w / 2, h / 2, d["H"], d["L"], d["L1"], d["L2"], d["D"])
    elif sp["kind"] == "edflbfl":
        build_edflbfl(c, sp, w / 2, h / 2, v["slotCount"] or 1)
    elif sp["kind"] in ("emvs", "emvj", "emv350"):
        # EMV overall depth is tabulated per variant (bodyDepthMm = catalog L); EMV-350 falls back to the modelled 15 mm
        total = v.get("bodyDepthMm") or sp.get("depth") or 15
        {"emvs": build_emvs, "emvj": build_emvj, "emv350": build_emv350}[sp["kind"]](c, sp, w / 2, h / 2, total)
    else:
        BUILDERS[sp["kind"]](c, sp, w / 2, h / 2)
    bpy.ops.object.select_all(action="DESELECT")
    for o in c.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(c.objects))
    target = out / f"{code}.glb"
    temporary = out / f"{code}.export.glb"
    bpy.ops.export_scene.gltf(filepath=str(temporary), export_format="GLB", use_selection=True, use_active_scene=True, export_normals=False)
    temporary.replace(target)
    if keep:
        c.hide_viewport = c.hide_render = True
    else:
        for o in list(c.objects):
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        bpy.data.collections.remove(c)


def face(family, v):
    """Same rule as terminalFaceDimensions (src/domain/air-terminals/geometry.ts); linear slot diffusers use a 1000 mm reference length."""
    w = v.get("faceWidthMm") or v.get("widthMm") or v.get("nominalDiameterMm")
    h = v.get("faceHeightMm") or v.get("heightMm") or v.get("nominalDiameterMm") or (v.get("widthMm") if family.get("isLinearPerMeter") else None)
    if SPECS[family["familyCode"]]["kind"] == "linear":
        w = 1000
    return (round(w), round(h)) if w and h else None


catalog = json.loads((ROOT / "catalog-data/generated/ecoclima.json").read_text(encoding="utf-8"))
built = {}
ONLY = set(filter(None, os.environ.get("ECO_ONLY", "").split(",")))  # partial rebuild: other families keep the GLBs they have, the scene goes to its own .blend
for fam in SPECS:
    if ONLY and fam not in ONLY:
        continue
    family = next((f for f in catalog["families"] if f["familyCode"] == fam), None)
    todo = [(v, face(family, v)) for v in family["variants"]] if family else []
    todo = [(v, wh) for v, wh in todo if wh]
    if not todo:
        print("skipped", fam)
        continue
    for i, (v, (w, h)) in enumerate(todo):
        build(fam, v, w, h, i == len(todo) // 2)
    built[fam] = len(todo)
print("built", built)
for c in scene.collection.children:
    c.hide_viewport = c.hide_render = False
bpy.context.preferences.filepaths.save_version = 0
blend = "ecoclima-grilles" + ("-" + "-".join(sorted(ONLY)).lower() if ONLY else "")
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / f"assets/blender/{blend}.blend"))
