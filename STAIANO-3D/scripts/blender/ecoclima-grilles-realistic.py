"""Editable Ecoclima grille reconstructions from product photos and dimensions."""
from pathlib import Path
import json
import math
import bpy
from mathutils import Vector, noise

ROOT=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene; scene.name='Griglie Ecoclima'


def mat(name, rgb, metal=0, rough=.5):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m


white=mat('Alluminio bianco RAL 9016',(.87,.87,.86),.2,.42)
aluminium=mat('Alluminio anodizzato',(.59,.62,.62),.65,.4)
ebl_profile=mat('Profile alluminio',(.59,.62,.62),.65,.4)
shadow=mat('Interno',(.035,.04,.04),.05,.8)
filter_mat=mat('Filtro G2',(.58,.59,.57),0,.98)
hardware=mat('Cerniere e chiusura',(.19,.21,.21),.65,.5)

# Packed texture survives GLB export, unlike a procedural Noise shader.
fabric=bpy.data.images.new('Tessuto filtrante G2',width=256,height=256)
pixels=[]
for row in range(256):
    for col in range(256):
        value=.76 + .12*noise.noise(Vector((col*.12,row*.12,0))) + .06*noise.noise(Vector((col*.9,row*1.8,3)))
        pixels.extend((value,value,value*.98,1))
fabric.pixels.foreach_set(pixels); fabric.pack()
nodes=filter_mat.node_tree.nodes; links=filter_mat.node_tree.links
tex=nodes.new('ShaderNodeTexImage'); tex.image=fabric
links.new(tex.outputs['Color'],next(n for n in nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'])


def box(c, name, loc, dims, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o=bpy.context.object; o.name=name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    for col in list(o.users_collection): col.objects.unlink(o)
    c.objects.link(o); o.data.materials.append(material)
    return o


def miter_frame(c, name, width, height, border, y, material):
    w,h=width/2,height/2; a,b=w-border,h-border
    strips=[ [(-w,h),(w,h),(a,b),(-a,b)], [(-w,-h),(-a,-b),(a,-b),(w,-h)],
             [(-w,-h),(-w,h),(-a,b),(-a,-b)], [(w,-h),(a,-b),(a,b),(w,h)] ]
    for poly in strips:
        vertices=[(x, yy, z) for yy in (y-.002,y+.002) for x,z in poly]
        faces=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        mesh=bpy.data.meshes.new(name); mesh.from_pydata(vertices,[],faces); mesh.update()
        o=bpy.data.objects.new(name,mesh); c.objects.link(o); o.data.materials.append(material)


def perf_material():
    # Tiled perforation: 5 mm holes at 7 mm centres in a repeating 14 mm square tile
    # (texture, like the perf archetypes in ecoclima-grilles.py: real geometry per hole
    # x ~90 variants would explode file size and generation time).
    n = 64
    img = bpy.data.images.new('perforazione EGF', n, n)
    px = []
    centres = ((.25, .25), (.75, .25), (.25, .75), (.75, .75))
    for j in range(n):
        for i in range(n):
            u, v = i / n, j / n
            hole = min(math.hypot(u - cu, v - cv) for cu, cv in centres) < .16
            px += [.04, .04, .04, 1] if hole else [1, 1, 1, 1]
    img.pixels[:] = px
    img.pack()
    m = mat('Profile perforato', (1, 1, 1), .2, .5)
    tex = m.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.extension = 'REPEAT'
    tex.interpolation = 'Linear'
    principled = next(node for node in m.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    m.node_tree.links.new(tex.outputs['Color'], principled.inputs['Base Color'])
    return m


PERF_MAT = perf_material()
PERF_TILE = .014


def perf_panel(c, name, width, height, y):
    o = box(c, name, (0, y, 0), (width, .002, height), PERF_MAT)
    uv = o.data.uv_layers.active or o.data.uv_layers.new(name='UVMap')
    for loop in o.data.loops:
        co = o.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (co.x / PERF_TILE, co.z / PERF_TILE)
    return o


def filter_cartridge(c, W, H):
    mw, mh = W - .075, H - .075
    media = box(c, 'Filtro', (0, .013, 0), (mw, .012, mh), filter_mat)
    uv = media.data.uv_layers.active or media.data.uv_layers.new(name='UVMap')
    for loop in media.data.loops:
        co = media.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (co.x / mw + .5, co.z / mh + .5)
    miter_frame(c, 'Filtro_telaio', mw + .02, mh + .02, .010, .013, aluminium)
    # Protective wire net on the front of the removable 12 mm cartridge (20 mm mesh).
    nx = max(1, int(mw / .02))
    for i in range(nx):
        box(c, 'Filtro_rete', ((i - (nx - 1) / 2) * .02, .006, 0), (.0006, .0006, mh), hardware)
    nz = max(1, int(mh / .02))
    for i in range(nz):
        box(c, 'Filtro_rete', (0, .0055, (i - (nz - 1) / 2) * .02), (mw, .0006, .0006), hardware)
    cx = min(W / 2 - .10, mw / 2 - .014)
    cz = min(H / 2 - .03, mh / 2 - .014)
    for x in (-cx, cx):
        for z in (-cz, cz):
            box(c, 'Filtro_fermo', (x, .004, z), (.014, .003, .009), hardware)



def export_collection(c, path, push=False, H=None):
    bpy.ops.object.select_all(action='DESELECT')
    hinge = None
    if push:
        hinge = bpy.data.objects.new('Asse_botola', None)
        hinge.location = (0, -.023, H / 2 - .026)
        c.objects.link(hinge)
    for o in c.objects: o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(c.objects))
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True, use_active_scene=True)
    # Remove the hinge empty: Blender would suffix it .001, .002... on later variants and
    # the viewer looks up the exact name "Asse_botola".
    if hinge is not None:
        bpy.data.objects.remove(hinge, do_unlink=True)
    c.hide_viewport = True
    c.hide_render = True


# EGA6: single generic realistic file kept as before (the viewer uses the per-variant
# slats-push models from ecoclima-grilles.py for EGA6).
c = bpy.data.collections.new('EGA6'); scene.collection.children.link(c)
miter_frame(c, 'Cornice_fissa', .6, .4, .024, -.021, aluminium)
filter_cartridge(c, .6, .4)
miter_frame(c, 'Cornice_mobile', .552, .352, .016, -.023, aluminium)
for _i in range(9):
    _z = -.161 + _i * .322 / 8
    _o = box(c, 'Aletta', (0, -.014, _z), (.54, .046, .003), aluminium)
    _o.rotation_euler.x = math.radians(45)
export_collection(c, ROOT / 'public/models/hvac/ega6-realistic.glb')

# EBL / EGF / EGF-PUSH / EGFR-PUSH: one GLB per catalog variant at real size, like the
# other per-variant grilles (public/models/ecoclima/<family>/<productId>.glb). The old
# single 600x400 files stretched bars/holes anisotropically up to ~9x. EBL bar count
# follows the real 36 mm pitch (old file: 10 bars over a 400 mm face); EGF holes are
# a texture tile at real pitch (see perf_material).
catalog = json.loads((ROOT / 'catalog-data/generated/ecoclima.json').read_text(encoding='utf-8'))
for fam in catalog['families']:
    code = fam['familyCode']
    if code not in ('EBL', 'EGF', 'EGF-PUSH', 'EGFR-PUSH'):
        continue
    push = code in ('EGF-PUSH', 'EGFR-PUSH')
    out = ROOT / 'public/models/ecoclima' / code.lower()
    out.mkdir(parents=True, exist_ok=True)
    for variant in fam['variants']:
        W = variant['widthMm'] / 1000
        H = variant['heightMm'] / 1000
        c = bpy.data.collections.new(code + ' ' + variant['id'])
        scene.collection.children.link(c)
        border = min(.024, .18 * min(W, H))
        miter_frame(c, 'Cornice_fissa', W, H, border, -.021, ebl_profile if code == 'EBL' else white)
        if push:
            filter_cartridge(c, W, H)
            # 2 mm visual clearance per side; the mobile frame hinges on Asse_botola.
            miter_frame(c, 'Cornice_mobile', W - .052, H - .052, .016, -.023, white)
            for x in (-(W / 2 - .05), W / 2 - .05):
                box(c, 'Cerniera', (x, -.002, H / 2 - .031), (.014, .018, .012), hardware)
                box(c, 'Chiusura_push', (x, -.006, -(H / 2 - .031)), (.014, .02, .02), hardware)
        else:
            box(c, 'Interno', (0, .012, 0), (W - .05, .012, H - .05), shadow)
        if code == 'EBL':
            opening = H - 2 * border
            count = max(2, round(opening / .036))
            span = max(opening - .024, 0)
            for i in range(count):
                z = -span / 2 + (i * span / (count - 1) if count > 1 else 0)
                box(c, 'Aletta', (0, -.024, z), (W - .06, .013, .012), ebl_profile)
            for x in (-(W / 2 - .065), W / 2 - .065):
                if abs(x) < W / 2 - border:
                    box(c, 'Distanziale barre', (x, -.022, 0), (.008, .012, max(opening - .016, .006)), ebl_profile)
        else:
            pw = W - (.085 if push else .055)
            ph = H - (.085 if push else .055)
            perf_panel(c, 'Pannello_forato', pw, ph, -.026)
            miter_frame(c, 'Pannello_forato_bordo', pw + .005, ph + .005, .007, -.026, white)
        export_collection(c, out / (variant['id'] + '.glb'), push, H)


for c in scene.collection.children: c.hide_viewport=False; c.hide_render=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/ecoclima-grilles-realistic.blend'))
