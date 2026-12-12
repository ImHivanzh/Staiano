"""Innova OSMO SL: reference visuals, based on the official product image.

Un GLB per larghezza di catalogo (680..1480 mm, altezza 580, profondita 129
come da scheda: il riferimento precedente misurava 119 mm e sforava in
altezza di 5 mm sopra il tetto). Stesso pattern di innova-osmo-rs.py.
"""
from pathlib import Path
import math, random
import bpy

ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'Innova OSMO SL'


def mat(name, rgb, rough=.5, metallic=0):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metallic
    return m


white=mat('Bianco verniciato',(.86,.86,.85),.37,.12)
edge=mat('Testata bianca',(.76,.77,.76),.48,.08)
dark=mat('Interno feritoie',(.055,.06,.062),.8)
perfs=mat('Fori ripresa',(.14,.15,.15),.8)


def box(coll, name, loc, dims, material, bevel=0, segments=4):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj=bpy.context.object; obj.name=name; obj.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj.data.materials.append(material)
    for col in list(obj.users_collection):col.objects.unlink(obj)
    coll.objects.link(obj)
    if bevel:
        b=obj.modifiers.new('Angoli arrotondati','BEVEL'); b.width=bevel; b.segments=segments
        b.affect='EDGES'
        n=obj.modifiers.new('Normali superfici','WEIGHTED_NORMAL'); n.keep_sharp=True
    return obj


HEIGHT, DEPTH = .580, .129
for width_mm in (680,880,1080,1280,1480):
    w=width_mm/1000
    coll=bpy.data.collections.new(f'OSMO SL {width_mm}'); scene.collection.children.link(coll)
    rear_outline=[]
    for cx,cz,start in ((w/2-.045,.245,0),(-(w/2-.045),.245,90),(-(w/2-.045),-.245,180),(w/2-.045,-.245,270)):
        for step in range(9):
            a=math.radians(start+step*90/8)
            rear_outline.append((cx+.045*math.cos(a),cz+.045*math.sin(a)))
    vertices=[(x,y,z) for y in (-.0515,.0645) for x,z in rear_outline]
    n=len(rear_outline)
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]
    faces += [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    mesh=bpy.data.meshes.new('Corpo a perimetro raggiato'); mesh.from_pydata(vertices,[],faces); mesh.update()
    body=bpy.data.objects.new('Corpo posteriore',mesh); coll.objects.link(body); body.data.materials.append(edge)
    mod=body.modifiers.new('Bordi morbidi','BEVEL'); mod.width=.003; mod.segments=3
    outline=[]
    for cx,cz,start in ((w/2-.0425,.248,0),(-(w/2-.0425),.248,90),(-(w/2-.0425),-.248,180),(w/2-.0425,-.248,270)):
        for step in range(9):
            a=math.radians(start+step*90/8)
            outline.append((cx+.04*math.cos(a),cz+.04*math.sin(a)))
    verts=[(x,y,z) for y in (-.0645,-.0515) for x,z in outline]
    n=len(outline)
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]
    faces += [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    mesh=bpy.data.meshes.new('Pannello con angoli raggiati'); mesh.from_pydata(verts,[],faces); mesh.update()
    front=bpy.data.objects.new('Pannello frontale arrotondato',mesh); coll.objects.link(front); front.data.materials.append(white)
    b=front.modifiers.new('Bordo morbido','BEVEL'); b.width=.0015; b.segments=3
    # Localized open slots across the top surface, rather than one broad black band.
    box(coll,'Intercapedine mandata', (0,.002,.286),(w-.16,.03,.003),dark,.001)
    fins=max(12,round((w-.18)/.0333)+1)
    for i in range(fins):
        x=-(w-.18)/2+i*(w-.18)/(fins-1)
        box(coll,'Aletta superiore', (x,.002,.2885),(.004,.03,.003),white,.0008)
    for y in (-.014,.018): box(coll,'Bordo griglia', (0,y,.288),((w-.18)+.04,.004,.004),white,.001)

    # The original has a stippled, tapered band of small inlet perforations near the base.
    rng=random.Random(749)
    vertices=[]; faces=[]
    cols=max(80,round(180*(w-.22)/.86))
    for col in range(cols):
        x=(col/(cols-1)-.5)*(w-.22)
        envelope=max(0,1-(abs(x)/((w-.22)/2))**1.7)
        for row in range(9):
            if rng.random() > .22+.77*envelope: continue
            z=-.232+(row-4)*.004 + rng.uniform(-.00045,.00045)
            r=rng.uniform(.0007,.00115)
            start=len(vertices)
            for j in range(6):
                a=j*math.tau/6
                vertices.append((x+r*math.cos(a),-.0648,z+r*math.sin(a)))
            faces.append(tuple(start+j for j in range(6)))
    mesh=bpy.data.meshes.new('Microfori ripresa'); mesh.from_pydata(vertices,[],faces); mesh.update()
    obj=bpy.data.objects.new('Microfori ripresa',mesh); coll.objects.link(obj); obj.data.materials.append(perfs)

    bpy.ops.object.select_all(action='DESELECT')
    for obj in coll.objects:obj.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(coll.objects))
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'public/models/hvac/innova-osmo-sl-realistic-{width_mm}.glb'),export_format='GLB',use_selection=True,use_active_scene=True)
    coll.hide_render=True; coll.hide_viewport=True

for coll in scene.collection.children:coll.hide_render=False; coll.hide_viewport=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/innova-osmo-sl-realistic.blend'))
