"""Editable Ecoclima ceiling-diffuser and valve reconstructions, one GLB per shape family.

Real scale (metres), quotas from `originalDimensionsMm` of the first variant in
catalog-data/generated/ecoclima.json, shapes from the manufacturer photos in public/catalog/.
Ceiling plane = Blender y 0, body toward +y; glTF turns that into the face on +Z.
The app scales each model to the catalog face and body depth (EcoclimaTerminalBody.tsx).
Output: public/models/ecoclima/diffusers/<model>.glb and assets/blender/ecoclima-diffusers.blend.
Run: `blender -b -P scripts/blender/ecoclima-diffusers.py` (glTF export does not work through the MCP).
"""
from pathlib import Path
import json
import math
import os
import bpy

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/models/ecoclima/diffusers"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_homefile(use_empty=True)
scene = bpy.context.scene
scene.name = "Diffusori Ecoclima"
MM = .001


def mat(name, rgb, metal=0, rough=.5):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    return m


# "Profile*" takes the finish chosen in the app; the others never change.
PROFILE = mat("Profile bianco RAL 9016", (.9, .9, .88), 0, .45)
DARK = mat("Interno", (.03, .035, .035), .05, .8)
NECK = mat("Collare zincato", (.55, .57, .58), .7, .45)
MESH = mat("Rete forata", (.62, .64, .65), .8, .4)
BAR = mat("Barra nera", (.05, .05, .055), .1, .5)


def perforated(square=False):
    """Tiled perforation texture (staggered pair of dark holes per tile) on a white "Profile" material; the app tints it."""
    n = 64
    img = bpy.data.images.new("perforazione", n, n)
    px = []
    for j in range(n):
        for i in range(n):
            u, v = i / n, j / n
            d = min((math.hypot(((u - cu + .5) % 1) - .5, ((v - cv + .5) % 1) - .5) if not square else
                     max(abs(((u - cu + .5) % 1) - .5), abs(((v - cv + .5) % 1) - .5))) for cu, cv in ((.25, .25), (.75, .75)))
            px += [.04, .04, .04, 1] if d < (.17 if square else .15) else [1, 1, 1, 1]
    img.pixels[:] = px
    img.pack()
    m = mat("Profile perforato", (1, 1, 1), .2, .5)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    m.node_tree.links.new(tex.outputs["Color"], p.inputs["Base Color"])
    return m


PERF = perforated()
TILE = 6  # mm per perforation tile


def build_mesh(c, name, verts, faces, material, uv_tile=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if uv_tile:
        uv = me.uv_layers.new(name="UVMap")
        for loop in me.loops:
            x, _, z = verts[loop.vertex_index]
            uv.data[loop.index].uv = (x / (uv_tile * MM), z / (uv_tile * MM))
    me.update()
    o = bpy.data.objects.new(name, me)
    c.objects.link(o)
    o.data.materials.append(material)
    return o


def revolve(c, name, pts, material, seg=72, phase=0.0, uv_tile=None):
    """Surface of revolution about the Y axis; pts = [(radius_mm, y_mm)], open ends unless radius 0."""
    verts, faces = [], []
    for r, y in pts:
        for j in range(seg):
            a = phase + j * math.tau / seg
            verts.append((r * MM * math.cos(a), y * MM, r * MM * math.sin(a)))
    for i in range(len(pts) - 1):
        for j in range(seg):
            k = (j + 1) % seg
            faces.append((i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j))
    return build_mesh(c, name, verts, faces, material, uv_tile)


def square_tube(c, name, side, y0, y1, material):
    """Square duct collar of the given side (mm)."""
    return revolve(c, name, [(side / 2 * math.sqrt(2), y0), (side / 2 * math.sqrt(2), y1)], material, seg=4, phase=math.pi / 4)


def prism(c, name, base, y0, thick, material, uv_tile=None):
    """Slab: polygon `base` [(x_mm, z_mm)] extruded from y0 to y0 + thick (mm)."""
    n = len(base)
    verts = [(x * MM, y0 * MM, z * MM) for x, z in base] + [(x * MM, (y0 + thick) * MM, z * MM) for x, z in base]
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return build_mesh(c, name, verts, faces, material, uv_tile)


def square(side):
    return [(-side / 2, -side / 2), (side / 2, -side / 2), (side / 2, side / 2), (-side / 2, side / 2)]


def square_frustum(c, name, s_out, s_in, y0, y1, material):
    """Four sloping walls from a square of side s_out at y0 to one of side s_in at y1 (mm); y0 == y1 is a flat ledge."""
    verts = [(x * MM, y0 * MM, z * MM) for x, z in square(s_out)] + [(x * MM, y1 * MM, z * MM) for x, z in square(s_in)]
    return build_mesh(c, name, verts, [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)], material)


def square_frame(c, outer, inner, thick):
    """Flat square frame with a square opening."""
    o, i = outer / 2, inner / 2
    for k, base in enumerate((
        [(-o, -o), (o, -o), (o, -i), (-o, -i)], [(-o, i), (o, i), (o, o), (-o, o)],
        [(-o, -i), (-i, -i), (-i, i), (-o, i)], [(i, -i), (o, -i), (o, i), (i, i)],
    )):
        prism(c, "Profile_cornice", base, 0, thick, PROFILE)


def square_plate(c, size, thick, hole_r):
    """Square front plate (mm) with a round opening of radius hole_r."""
    n = 72
    corner = lambda a: (max(-1, min(1, math.cos(a) * 1.5)) * size / 2 * MM, max(-1, min(1, math.sin(a) * 1.5)) * size / 2 * MM)
    verts = []
    for y in (0, thick):
        verts += [(corner(j * math.tau / n)[0], y * MM, corner(j * math.tau / n)[1]) for j in range(n)]
        verts += [(hole_r * MM * math.cos(j * math.tau / n), y * MM, hole_r * MM * math.sin(j * math.tau / n)) for j in range(n)]
    faces = []
    for j in range(n):
        k = (j + 1) % n
        faces += [(j, k, n + k, n + j), (2 * n + j, 3 * n + j, 3 * n + k, 2 * n + k),
                  (n + j, n + k, 3 * n + k, 3 * n + j), (j, 2 * n + j, 2 * n + k, k)]
    return build_mesh(c, "Profile_piastra", verts, faces, PROFILE)


def blades(c, count, r0, r1, root_w, tip_deg, y, tilt_deg, thick=1.5):
    """Fan-shaped adjustable blades (EDRC / EDRF photos), pitched about their radial axis."""
    tip_w = 2 * r1 * math.sin(math.radians(tip_deg) / 2)
    tilt = math.radians(tilt_deg)
    for i in range(count):
        a = i * math.tau / count
        radial, tang = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
        base = []
        for r, t in ((r0, -root_w / 2), (r1, -tip_w / 2), (r1, tip_w / 2), (r0, root_w / 2)):
            base.append((radial[0] * r + tang[0] * t * math.cos(tilt), radial[1] * r + tang[1] * t * math.cos(tilt), t * math.sin(tilt)))
        verts = [(p[0] * MM, (y + p[2]) * MM, p[1] * MM) for p in base] + [(p[0] * MM, (y + p[2] + thick) * MM, p[1] * MM) for p in base]
        build_mesh(c, "Profile_pala", verts, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], PROFILE)


def torus_ring(r_in, r_out, depth):
    """Profile of a rounded ring: inner back, over the front bulge, outer back (mm)."""
    rc, rx, ry = (r_in + r_out) / 2, (r_out - r_in) / 2, depth / 2
    arc = [(rc + rx * math.cos(math.pi + k * math.pi / 16), ry + ry * math.sin(math.pi + k * math.pi / 16)) for k in range(17)]
    return [(r_in, depth)] + arc + [(r_out, depth)]


def disc(r, y):
    return [(0, y), (r, y)]


def build(code):
    c = bpy.data.collections.new(code)
    scene.collection.children.link(c)
    if code in ("edrc-round", "edrc-square"):
        # EDRC: face Ø393, inner opening Ø283, mesh Ø286, neck Ø248, total H 205 (PQR plate 597, H 145)
        if code.endswith("square"):
            square_plate(c, 597, 4, 150)
            wall, hub_y, mesh_y, r_open, neck_end = [(150, 4), (150, 34), (124, 52), (124, 145)], 22, 40, 142, 145
        else:
            revolve(c, "Profile_anello", torus_ring(141.5, 196.5, 50), PROFILE)
            wall, hub_y, mesh_y, r_open, neck_end = [(143, 30), (143, 60), (124, 85), (124, 205)], 34, 62, 138, 205
        revolve(c, "Collare", wall, NECK)
        revolve(c, "Rete", disc(r_open, mesh_y), MESH)
        revolve(c, "Interno", disc(124, neck_end - 1), DARK)
        blades(c, 6, 16, r_open - 4, 22, 66, hub_y, 26)
        revolve(c, "Profile_mozzo", [(0, hub_y - 3), (15, hub_y - 3), (15, hub_y + 6), (0, hub_y + 6)], PROFILE, seg=24)
    elif code in ("edrf-round", "edrf-square"):
        # EDRF: face Ø171, neck Ø122, hub Ø28, depth 55; eleven wide flat blades (photo)
        if code.endswith("square"):
            square_plate(c, 225, 3, 76)
            revolve(c, "Collare", [(76, 3), (76, 14), (61, 22), (61, 55)], NECK)
        else:
            revolve(c, "Profile_anello", torus_ring(70, 85.5, 14), PROFILE)
            revolve(c, "Collare", [(72, 12), (72, 18), (61, 26), (61, 55)], NECK)
        revolve(c, "Interno", disc(61, 54), DARK)
        blades(c, 11, 14, 72, 12, 40, 10, 24, thick=1)
        revolve(c, "Profile_mozzo", [(0, 7), (14, 7), (14, 15), (0, 15)], PROFILE, seg=24)
    elif code.startswith(("edra-", "edcs-")):
        # EDRA/EDCS: flange Ø250, opening Ø195, neck Ø96, height 85; EDRA three adjustable cones, EDCS one;
        # the -PQ versions sit on a square 595 plate instead of the round flange
        if code.endswith("square"):
            square_plate(c, 595, 3, 97.5)
        else:
            revolve(c, "Profile_flangia", [(125, 0), (125, 3), (97.5, 3), (97.5, 0), (125, 0)], PROFILE)
        revolve(c, "Collare", [(97.5, 3), (80, 22), (48, 34), (48, 85)], NECK)
        revolve(c, "Interno", disc(48, 84), DARK)
        cones = ((84, 14, 20), (60, 24, 20), (36, 34, 18)) if code.startswith("edra-") else ((84, 22, 22),)
        for k, (r, y, h) in enumerate(cones):
            revolve(c, f"Profile_cono{k}", [(r, y), (r * .55, y + h)], PROFILE)
        revolve(c, "Profile_mozzo", [(0, 30), (14, 38), (0, 46)], PROFILE, seg=24)
    elif code == "edqv-square":
        # EDQV: frame 300, six stepped square cones with flat ledges and a central pyramid (photo)
        square_frame(c, 300, 262, 3)
        sizes = [262, 220, 178, 136, 94, 52]
        for k, s in enumerate(sizes):
            y = 3 + k * 5.5
            square_frustum(c, f"Profile_gradino{k}", s, s - 14, y, y + 5.5, PROFILE)
            if k + 1 < len(sizes):
                square_frustum(c, f"Profile_riquadro{k}", s - 14, sizes[k + 1], y + 5.5, y + 5.5, PROFILE)
        b = 24 * MM
        build_mesh(c, "Profile_piramide", [(-b, 38 * MM, -b), (b, 38 * MM, -b), (b, 38 * MM, b), (-b, 38 * MM, b), (0, 26 * MM, 0)],
                   [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], PROFILE)
        square_tube(c, "Collare", 150, 38, 50, NECK)
        build_mesh(c, "Interno", [(x * MM, 39 * MM, z * MM) for x, z in square(60)], [(0, 1, 2, 3)], DARK)
    elif code == "edu-round":
        # EDU: flange Ø139, hole Ø115, ball Ø119, outlet Ø80 tilted 25 degrees (photo)
        revolve(c, "Profile_flangia", [(69.5, 0), (69.5, 3), (57.5, 3), (57.5, 0), (69.5, 0)], PROFILE)
        R, out_r, cy = 59.5, 40, 38
        t0 = math.degrees(math.asin(out_r / R))
        cap = [(R * math.sin(math.radians(t)), -R * math.cos(math.radians(t))) for t in list(range(int(t0), 181, 6)) + [180]]
        front = cap[0][1]
        ball = revolve(c, "Profile_sfera", cap, PROFILE)
        inner = revolve(c, "Interno", [(out_r, front), (out_r * .9, front + 30), (0, front + 30)], DARK)
        for o in (ball, inner):
            o.location = (0, cy * MM, 0)
            o.rotation_euler = (math.radians(25), 0, 0)
            # bake the tilt: a rotated node would inflate the bounding box the app scales the model by
            o.data.transform(o.matrix_basis)
            o.location, o.rotation_euler = (0, 0, 0), (0, 0, 0)
    elif code in ("ede-square", "ede2-square"):
        # EDE: white plate, louvres in two rings turned off-radial plus four long cardinal bars (photo);
        # EDE2R: two plain spiral rings of identical louvres
        S = 295
        plate = prism(c, "Profile_piastra", square(S), 0, 3, PROFILE)

        def louvre(r, a, length, rot):
            ang = a + rot
            ux, uz = math.cos(ang) * length / 2, math.sin(ang) * length / 2
            wx, wz = -math.sin(ang) * 4.75, math.cos(ang) * 4.75
            cx, cz = r * math.cos(a), r * math.sin(a)
            outline = [(cx - ux - wx, cz - uz - wz), (cx + ux - wx, cz + uz - wz), (cx + ux + wx, cz + uz + wz), (cx - ux + wx, cz - uz + wz)]
            cutter = prism(c, "Apertura_temporanea", outline, -1, 5, DARK)
            # Closed, outward-facing volumes are required by the exact boolean solver.
            import bmesh
            for mesh in (plate.data, cutter.data):
                bm = bmesh.new(); bm.from_mesh(mesh)
                bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
                bm.to_mesh(mesh); bm.free()
            bpy.context.view_layer.objects.active = plate
            modifier = plate.modifiers.new('Feritoia passante', 'BOOLEAN')
            modifier.object, modifier.operation = cutter, 'DIFFERENCE'
            bpy.ops.object.modifier_apply(modifier=modifier.name)
            bpy.data.objects.remove(cutter, do_unlink=True)
            prism(c, "Barra", outline, 2, 1, BAR)

        spiral = code == "ede2-square"
        if spiral:
            for i in range(24):
                louvre(S * .32, i * math.tau / 24, S * .24, .4)
        else:
            for i in range(28):
                length = S * (.38 if i % 7 == 0 else .2 if i % 2 else .29)
                louvre(S * .43 - length / 2, i * math.tau / 28, length, 0)
        square_tube(c, "Collare", S * .42, 3, 80, NECK)
    elif code in ("valve-round", "valve-abs", "valve-inox"):
        # EVVMC/EVVRC (steel neck, domed disc), EVPMC (all ABS, deeper rim), EAM-VRFN (stainless, conical disc): normalised on Ø200
        if code == "valve-abs":
            revolve(c, "Profile_anello", torus_ring(76, 100, 18), PROFILE)
            revolve(c, "Profile_collo", [(72, 14), (72, 55)], PROFILE)
        else:
            revolve(c, "Profile_anello", torus_ring(84, 100, 12), PROFILE)
            revolve(c, "Collare" if code == "valve-round" else "Profile_collo", [(76, 10), (76, 50)], NECK if code == "valve-round" else PROFILE)
        revolve(c, "Interno", disc(70, 48), DARK)
        if code == "valve-inox":
            revolve(c, "Profile_disco", [(0, 3), (66, 16), (66, 19)], PROFILE)
        else:
            revolve(c, "Profile_disco", [(0, 3), (30, 4), (52, 7), (66, 14), (66, 20)], PROFILE)
    elif code in ("edcf-round", "edcc-round"):
        # EDCF/EDCC: flange Ø300 with a shallow Ø240 plate (perforated / closed), black neck Ø125 (photo)
        perf = code == "edcf-round"
        revolve(c, "Profile_anello", torus_ring(118, 150, 20), PROFILE)
        revolve(c, "Profile_piastra", disc(120, 9), PERF if perf else PROFILE, uv_tile=TILE if perf else None)
        revolve(c, "Collare", [(62, 14), (62, 85)], NECK)
        revolve(c, "Interno", disc(62, 84), DARK)
    elif code in ("edqf-square", "edqc-square"):
        # EDQF/EDQC: square frame 300 with a perforated / closed 270 plate and a round neck Ø125
        perf = code == "edqf-square"
        square_frame(c, 300, 270, 4)
        prism(c, "Profile_piastra", square(270), 4, 1.5, PERF if perf else PROFILE, uv_tile=TILE if perf else None)
        revolve(c, "Collare", [(62, 5.5), (62, 80)], NECK)
        revolve(c, "Interno", disc(62, 79), DARK)
    elif code == "edea-round":
        # EDEA-SD: flange Ø300, three concentric fixed cones around a dome, steel neck Ø125 (photo)
        revolve(c, "Profile_anello", torus_ring(117, 150, 14), PROFILE)
        for k, (r, y) in enumerate(((112, 8), (84, 16), (56, 24))):
            revolve(c, f"Profile_cono{k}", [(r, y), (r * .85, y + 14)], PROFILE)
        revolve(c, "Profile_mozzo", [(0, 22), (30, 30), (30, 36), (0, 36)], PROFILE, seg=36)
        revolve(c, "Collare", [(62, 14), (62, 70)], NECK)
        revolve(c, "Interno", disc(62, 69), DARK)
    elif code in ("edqm-square", "edqm-round"):
        # EDQMQ: square plate 300 with a 10 x 10 grid of nozzles; EDQMC: nozzles on concentric rings (photo)
        prism(c, "Profile_piastra", square(300), 0, 3, PROFILE)
        if code == "edqm-square":
            spots = [(-126 + 28 * i, -126 + 28 * j) for i in range(10) for j in range(10)]
        else:
            spots = [(r * math.cos(a), r * math.sin(a)) for r, n in ((0, 1), (26, 6), (52, 12), (78, 18), (104, 24)) for a in [k * math.tau / n for k in range(n)]]
        for x, z in spots:
            # nozzle: raised ring on the face with a dark bore
            for o in (revolve(c, "Profile_ugello", [(10, 0), (9.5, -2), (6.5, -2.6)], PROFILE, seg=16), revolve(c, "Interno", disc(6.5, -2.2), DARK, seg=16)):
                o.location = (x * MM, 0, z * MM)
                o.data.transform(o.matrix_basis)
                o.location = (0, 0, 0)
        square_tube(c, "Collare", 250, 3, 40, NECK)
    elif code == "edfds-round":
        # EDFDS: floor diffuser, flange Ø200, disc with slanted slots, black neck (photo)
        revolve(c, "Profile_anello", torus_ring(85, 100, 8), PROFILE)
        revolve(c, "Profile_disco", disc(86, 3), PROFILE)
        for count, r, length in ((6, 28, 36), (12, 58, 30)):
            for i in range(count):
                a = i * math.tau / count
                cx, cz = r * math.cos(a), r * math.sin(a)
                ang = a + .9
                ux, uz, wx, wz = math.cos(ang) * length / 2, math.sin(ang) * length / 2, -math.sin(ang) * 3.5, math.cos(ang) * 3.5
                prism(c, "Barra", [(cx - ux - wx, cz - uz - wz), (cx + ux - wx, cz + uz - wz), (cx + ux + wx, cz + uz + wz), (cx - ux + wx, cz - uz + wz)], -1.5, 1.5, BAR)
        revolve(c, "Collo", [(72, 4), (72, 70)], DARK)
    elif code in ("edsc-round", "edsc-square"):
        # EDSC: plaster-in diffuser, wide frame with a recessed closed disc / plate
        if code.endswith("square"):
            square_frame(c, 300, 250, 4)
            prism(c, "Profile_piastra", square(240), 10, 2, PROFILE)
        else:
            revolve(c, "Profile_anello", torus_ring(100, 150, 14), PROFILE)
            # Closed solid, front face traversed inward: normal faces the room, so
            # single-sided export (iOS USDZ drops DoubleSide) does not cull it.
            revolve(c, "Profile_piastra", [(0, 12), (100, 12), (100, 10), (0, 10)], PROFILE)
        revolve(c, "Interno", disc(40, 13), DARK)
        revolve(c, "Collare", [(60, 12), (60, 60)], NECK)
    elif code == "eadd-square":
        # EADD: ABS four-side diffuser, 270 square panel hovering over a 300 flange, black neck (photo)
        prism(c, "Profile_flangia", square(300), 16, 5, PROFILE)
        prism(c, "Profile_pannello", square(270), 0, 16, PROFILE)
        prism(c, "Interno", square(285), 16, 1, DARK)
        revolve(c, "Collo", [(50, 21), (50, 80)], DARK)
    elif code == "emv-pfs-round":
        # EMV-PFS: ABS diffuser with four fixed concentric cones, mesh behind, rear collar (photo).
        # Modelled at EMV-200-PFS: face Ø240, neck Ø200, depth 58 (catalog sizes 141/100/58,
        # 166/125/58, 188/150/58, 240/200/58, 294/250/58, 371/315/58). The viewer scales Z to
        # bodyDepthMm 58, exact at every size; the neck stays proportional (Ø117 on the Ø141
        # face against catalog Ø100, the declared residual of the single archetype).
        revolve(c, "Profile_flangia", [(120, 0), (120, 4), (96, 4), (96, 0), (120, 0)], PROFILE)
        for k, (r, y) in enumerate(((92, 6), (72, 12), (53, 18), (36, 23))):
            revolve(c, f"Profile_cono{k}", [(r, y), (r - 14, y + 12)], PROFILE)
        revolve(c, "Profile_mozzo", [(0, 26), (15, 28), (15, 34), (0, 34)], PROFILE, seg=36)
        revolve(c, "Rete", disc(96, 38), MESH)
        revolve(c, "Profile_collo", [(100, 5), (100, 58)], PROFILE)
        revolve(c, "Interno", disc(100, 57), DARK)
    elif code in ("evvair-round", "evvair-square"):
        # EVVAIR-C/Q: adjustable front panel over a round/square flange with a perimeter shadow
        # gap (photo; article sheets: C "a pannello circolare", Q "a pannello quadro"), neck Ø125.
        # Real face sizes: C Ø228, Q 230x230 (catalogue, bodyDepth not published); depth 57
        # proportional to valve-round (50 on Ø200 face), front panel Ø0.86 of the face.
        if code == "evvair-round":
            revolve(c, "Profile_flangia", [(114, 6), (114, 11), (84, 11), (84, 6), (114, 6)], PROFILE)
            revolve(c, "Profile_disco", [(0, 0), (90, 0), (98, 3), (98, 8), (0, 8)], PROFILE)
        else:
            prism(c, "Profile_flangia", square(230), 7, 4, PROFILE)
            half, rad = 99, 14  # 198x198 front panel, lightly rounded corners like the photo
            base = [(cx + rad * math.cos(math.radians(a0 + 22.5 * k)), cz + rad * math.sin(math.radians(a0 + 22.5 * k)))
                    for cx, cz, a0 in ((half - rad, half - rad, 0), (-(half - rad), half - rad, 90),
                                       (-(half - rad), -(half - rad), 180), (half - rad, -(half - rad), 270))
                    for k in range(5)]
            prism(c, "Profile_pannello", base, 0, 6, PROFILE)
        revolve(c, "Collare", [(62.5, 9), (62.5, 57)], NECK)
        revolve(c, "Interno", disc(62.5, 56), DARK)
    elif code == "evvbor-round":
        # EVVBOR: stepped rings with 9 wavy horizontal bars (photo), modelled at EVVBOR-125:
        # face Ø165, neck Ø119, axial depth 24 (catalog sheet: 80 = Ø110/Ø74, 9-20 mm;
        # 125 = Ø165/Ø119, 12-24 mm). Opening Ø102 (0.62 of face) and 11 mm bar pitch are
        # proportional, so the 80 size renders Ø79 neck against catalog Ø74 (declared residual).
        revolve(c, "Profile_anello", torus_ring(63, 82.5, 10), PROFILE, seg=48)
        revolve(c, "Profile_piastra", [(51, 5), (70, 5), (70, 9), (51, 9), (51, 5)], PROFILE, seg=48)
        for i in range(9):
            z0 = -44 + 11 * i
            hx = math.sqrt(51 * 51 - z0 * z0) + 3
            xs = [-hx + 2 * hx * j / 16 for j in range(17)]
            wave = lambda x: 2.2 * math.sin(x * math.tau / 36)  # noqa: E731
            base = [(x, z0 + 1.5 + wave(x)) for x in xs] + [(x, z0 - 1.5 + wave(x)) for x in reversed(xs)]
            prism(c, "Profile_barra", base, 10, 1.5, PROFILE)
        revolve(c, "Collare", [(59.5, 9), (59.5, 24)], NECK, seg=48)
        revolve(c, "Interno", disc(59.5, 23), DARK, seg=48)
    elif code == "emv-bvs-round":
        # EMV-BVS: round grille with collar and 7 inclined horizontal slats (photo), modelled at
        # EMV 125 BVS: face Ø160, neck Ø125, hole pitch Ø148 (catalog sizes 128/100/118,
        # 160/125/148, 200/150/176; bodyDepth not published, collar 40 proportional to
        # valve-round 50 on Ø200 face). Neck proportional: exact at 100/125, Ø156 against
        # catalog Ø150 at the largest size (declared residual).
        revolve(c, "Profile_anello", torus_ring(64, 80, 14), PROFILE)
        tilt = math.radians(38)
        for i in range(7):
            z0 = -51 + 17 * i
            hx = math.sqrt(64 * 64 - z0 * z0) + 2
            verts = [(
                sx * hx * MM,
                (16 + sw * 7.5 * math.sin(tilt) + st * .75 * math.cos(tilt)) * MM,
                (z0 + sw * 7.5 * math.cos(tilt) - st * .75 * math.sin(tilt)) * MM,
            ) for sx, sw, st in ((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
                                 (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1))]
            build_mesh(c, "Profile_lamella", verts,
                       [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], PROFILE)
        revolve(c, "Collare", [(62.5, 12), (62.5, 40)], NECK)
        revolve(c, "Interno", disc(62.5, 39), DARK)
    elif code == "evrea-square":
        # EVREA: ABS square diffuser, blind rounded plate with a black round collar behind the centre (photo).
        # Modelled at EVREA-125: face A=185, neck D=118 (catalog sizes 119/73, 185/93, 185/118, 236/148,
        # 280/185). Hypothesis: B+C (29+30) is the total axial depth (thin plate step + collar step);
        # the viewer scales the collar proportionally (declared residual, like lotto A archetypes).
        # Residuals of the single archetype (bodyDepthMm null, so the viewer scales depth with the face):
        # collar 80 -> Ø76 vs catalog Ø73, 100 -> Ø118 vs Ø93 (+27%), 200 -> Ø178 vs Ø185;
        # depth 80 -> 38 vs B+C 50, 200 -> 89 vs B+C 71. Accepted: collar and depth sit in the ceiling
        # void / plenum, same prassi as lotto A archetypes.
        half, rad = 92.5, 14  # lightly rounded corners like the photo
        base = [(cx + rad * math.cos(math.radians(a0 + 22.5 * k)), cz + rad * math.sin(math.radians(a0 + 22.5 * k)))
                for cx, cz, a0 in ((half - rad, half - rad, 0), (-(half - rad), half - rad, 90),
                                   (-(half - rad), -(half - rad), 180), (half - rad, -(half - rad), 270))
                for k in range(5)]
        prism(c, "Profile_piastra", base, 0, 6, PROFILE)
        revolve(c, "Interno_raccordo", [(78, 5), (59, 16)], DARK, seg=48)
        revolve(c, "Interno_collo", [(59, 16), (59, 59)], DARK, seg=48)
        revolve(c, "Interno", disc(59, 58), DARK, seg=48)
    export_collection(c, code)


def export_collection(c, code):
    bpy.ops.object.select_all(action="DESELECT")
    for o in c.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(c.objects))
    target = OUT / f"{code}.glb"
    temporary = OUT / f"{code}.export.glb"
    bpy.ops.export_scene.gltf(filepath=str(temporary), export_format="GLB", use_selection=True, use_active_scene=True)
    temporary.replace(target)
    c.hide_viewport = c.hide_render = True


MODELS = ("edrc-round", "edrc-square", "edrf-round", "edrf-square", "edra-round", "edra-square", "edcs-round", "edcs-square", "edqv-square", "edu-round",
          "ede-square", "ede2-square", "valve-round", "valve-abs", "valve-inox", "edcf-round", "edcc-round", "edqf-square", "edqc-square", "edea-round",
          "edqm-square", "edqm-round", "edfds-round", "edsc-round", "edsc-square", "eadd-square",
          "emv-pfs-round", "evvair-round", "evvair-square", "evvbor-round", "emv-bvs-round", "evrea-square")
VARIANTS_ONLY = bool(os.environ.get("ECOCLIMA_VARIANTS_ONLY"))
if not VARIANTS_ONLY:
    for model in globals().get('ONLY_MODELS', MODELS):
        build(model)

# --- Per-variant GLBs (one file per catalog productId) -------------------------------
# Quotes from catalog-data/generated/ecoclima.json `originalDimensionsMm` (semantics
# verified on the manufacturer sheets in catalog-data/sources/ecoclima):
#  EDRA/EDCS (+PQ): ØA collar, ØB round flange, ØE opening, ØForo ceiling hole, C depth.
#  EDRC/EDRCS (+PQR): ØN collar, ØC face, ØE opening, ØB mesh, H depth (H1 on PQR plate).
#  EDE1/EDE2/EDE5/EDE1R/EDE2R: panel/face from catalog faceWidth/HeightMm; collar Ød and
#  depth 50 mm from the sheet plenum tables (complete-ede*.txt): 300->146, 400/500->198,
#  600/625->248, 800->298. "/600" panel variants: diffuser field = plain counterpart size,
#  collar Ød of the plain counterpart, on the 595 panel.

EDE_NECK = {300: 146, 400: 198, 500: 198, 600: 248, 625: 248, 800: 298}


def rect(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def edra_variant(c, dims, face_w, square_plate_size, cones_count):
    """EDRA (3 cones) / EDCS (1 cone), round flange or -PQ square plate. dims: ØA/ØE/C."""
    r_e, r_a, depth = dims["Ø E"] / 2, dims["Ø A"] / 2, dims["C"]
    if square_plate_size:
        square_plate(c, square_plate_size, 3, r_e)
    else:
        r_b = face_w / 2
        revolve(c, "Profile_flangia", [(r_b, 0), (r_b, 3), (r_e, 3), (r_e, 0), (r_b, 0)], PROFILE)
    revolve(c, "Collare", [(r_e, 3), (r_a + (r_e - r_a) * .55, depth * .26), (r_a, depth * .4), (r_a, depth)], NECK)
    revolve(c, "Interno", disc(r_a, depth - 1), DARK)
    cones = ((.86, .16, .24), (.62, .28, .24), (.37, .4, .21))[:cones_count] if cones_count == 3 else ((.86, .26, .26),)
    for k, (rf, yf, hf) in enumerate(cones):
        revolve(c, f"Profile_cono{k}", [(r_e * rf, depth * yf), (r_e * rf * .55, depth * (yf + hf))], PROFILE)
    revolve(c, "Profile_mozzo", [(0, depth * .35), (r_a * .29, depth * .45), (0, depth * .54)], PROFILE, seg=24)


def edrc_variant(c, dims, face_w, square_plate_size, depth):
    """EDRC/EDRCS round ring or -PQR square plate. dims: ØN/ØC/ØE/ØB; depth H (round) or H1 (plate)."""
    r_e, r_n = dims["Ø E"] / 2, dims["Ø N"] / 2
    # Pitched blades sweep axially by tip_half*sin(tilt): keep the hub far enough back
    # that no blade tip pokes in front of the face plane (would inflate the GLB depth).
    tip_off = (r_e - 7.5) * math.sin(math.radians(33)) * math.sin(math.radians(26))
    if square_plate_size:
        square_plate(c, square_plate_size, 4, r_e)
        wall = [(r_e, 4), (r_e, depth * .23), (r_n, depth * .36), (r_n, depth)]
        hub_y, mesh_y = max(depth * .15, tip_off + 4), depth * .27
    else:
        revolve(c, "Profile_anello", torus_ring(r_e, face_w / 2, depth * .24), PROFILE)
        wall = [(r_e + 1.5, depth * .146), (r_e + 1.5, depth * .29), (r_n, depth * .41), (r_n, depth)]
        hub_y, mesh_y = max(depth * .166, tip_off + 4), depth * .30
    revolve(c, "Collare", wall, NECK)
    revolve(c, "Rete", disc(r_e - 3.5, mesh_y), MESH)
    revolve(c, "Interno", disc(r_n, depth - 1), DARK)
    blades(c, 6, 16, r_e - 7.5, 22, 66, hub_y, 26)
    revolve(c, "Profile_mozzo", [(0, hub_y - 3), (15, hub_y - 3), (15, hub_y + 6), (0, hub_y + 6)], PROFILE, seg=24)


def ede_louvres(c, field, spiral):
    """Dark louvre slots on the plate front (archetype pattern scaled to the diffuser field).

    Shortcut: slots are dark insets on the solid plate instead of boolean cuts, same front
    reading as the archetype, much faster to generate per variant.
    """
    side = field
    if spiral:
        spots = [(side * .32, i * math.tau / 24, side * .24, .4) for i in range(24)]
    else:
        spots = []
        for i in range(28):
            length = side * (.38 if i % 7 == 0 else .2 if i % 2 else .29)
            spots.append((side * .43 - length / 2, i * math.tau / 28, length, 0))
    for r, a, length, rot in spots:
        ang = a + rot
        ux, uz = math.cos(ang) * length / 2, math.sin(ang) * length / 2
        wx, wz = -math.sin(ang) * 4.75, math.cos(ang) * 4.75
        cx, cz = r * math.cos(a), r * math.sin(a)
        outline = [(cx - ux - wx, cz - uz - wz), (cx + ux - wx, cz + uz - wz), (cx + ux + wx, cz + uz + wz), (cx - ux + wx, cz - uz + wz)]
        # plate front face is y=0: bars sit just proud of it (0.35 mm) so the dark slots read from the room side
        prism(c, "Barra", outline, -0.35, 1.0, BAR)


def ede_variant(c, face_w, face_h, field, neck, spiral, round_face):
    depth = 50
    if round_face:
        r = face_w / 2
        revolve(c, "Profile_piastra", [(0, 0), (r, 0), (r, 3), (0, 3)], PROFILE)
        revolve(c, "Collare", [(neck / 2, 3), (neck / 2, depth)], NECK)
    else:
        prism(c, "Profile_piastra", rect(face_w, face_h), 0, 3, PROFILE)
        square_tube(c, "Collare", neck, 3, depth, NECK)
    ede_louvres(c, field, spiral)


def build_variant(family_code, variant):
    dims = variant.get("originalDimensionsMm") or {}
    pid = variant["id"]
    c = bpy.data.collections.new(pid)
    scene.collection.children.link(c)
    if family_code in ("EDRA", "EDRA-PQ", "EDCS", "EDCS-PQ"):
        cones = 3 if family_code.startswith("EDRA") else 1
        plate = variant["faceWidthMm"] if family_code.endswith("-PQ") else None
        edra_variant(c, dims, variant["faceWidthMm"], plate, cones)
    elif family_code in ("EDRC", "EDRCS", "EDRC-PQR", "EDRCS-PQR"):
        plate = variant["faceWidthMm"] if family_code.endswith("-PQR") else None
        depth = variant.get("bodyDepthMm") or dims["H"]
        edrc_variant(c, dims, variant["faceWidthMm"], plate, depth)
    elif family_code in ("EDE1", "EDE2", "EDE5", "EDE1R", "EDE2R", "EDE2S"):
        spiral = family_code in ("EDE2", "EDE2R", "EDE2S")
        round_face = family_code in ("EDE1R", "EDE2R")
        nominal = dims.get("nominalDiffuserMm")
        field = nominal - 5 if nominal else variant["faceWidthMm"]
        model_no = nominal or int(pid.rsplit("-", 1)[-1].split("-")[0])
        ede_variant(c, variant["faceWidthMm"], variant["faceHeightMm"], field, EDE_NECK[model_no], spiral, round_face)
    else:
        raise ValueError(f"variant builder not scoped for {family_code}")
    export_collection(c, pid)


VARIANT_FAMILIES = ("EDRA", "EDRA-PQ", "EDCS", "EDCS-PQ", "EDRC", "EDRCS", "EDRC-PQR", "EDRCS-PQR",
                    "EDE1", "EDE1R", "EDE2", "EDE2R", "EDE2S", "EDE5")
_catalog = json.loads((ROOT / "catalog-data/generated/ecoclima.json").read_text(encoding="utf-8"))
_only = {s for s in os.environ.get("ECOCLIMA_VARIANT_IDS", "").split(",") if s}
for _family in _catalog["families"]:
    if _family["familyCode"] not in VARIANT_FAMILIES:
        continue
    for _variant in _family["variants"]:
        if _only and _variant["id"] not in _only:
            continue
        build_variant(_family["familyCode"], _variant)

if VARIANTS_ONLY:
    raise SystemExit(0)
for c in scene.collection.children:
    c.hide_viewport = c.hide_render = False
bpy.context.preferences.filepaths.save_version = 0
blend_name = 'ecoclima-diffusers-ede-refined' if 'ONLY_MODELS' in globals() else 'ecoclima-diffusers'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / f"assets/blender/{blend_name}.blend"))
