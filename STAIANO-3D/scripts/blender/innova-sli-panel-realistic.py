"""Innova AirLeaf SLI cover, after the manufacturer's product photograph.

Un GLB per inviluppo pannello effettivamente combinato in catalogo
(fanCoilPanelDimensions in fan-coils.ts): tradizionale (larghezze taglia+572,
altezze 553 SLSI / 754 2 tubi / 814 4 tubi) e rasomuro (taglia+507, altezze
523 SLSI / 723 2 tubi), profondita 30 mm. Fessure e microfori a 0,4 mm dal
fronte, dentro il tollerabile di 1 mm sull'inviluppo.
"""
from pathlib import Path
import math, random
import bpy

ROOT=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene; scene.name='Innova AirLeaf SLI pannello'


def mat(name,color,metal=.1,rough=.48):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*color,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m


white=mat('Bianco verniciato',(.87,.87,.86))
dark=mat('Feritoie mandata',(.07,.075,.075),.05,.75)
holes=mat('Microfori ripresa',(.16,.17,.17),0,.8)


def box(coll,name,loc,dims,m,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object; o.name=name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(m)
    for col in list(o.users_collection):col.objects.unlink(o)
    coll.objects.link(o)
    if bevel:
        b=o.modifiers.new('Bordi','BEVEL'); b.width=bevel; b.segments=3
    return o


PANELS=[]
for width_mm in (772,972,1172,1372,1572):
    for height_mm in (553,754,814): PANELS.append((width_mm,height_mm))
for width_mm in (707,907,1107,1307,1507):
    for height_mm in (523,723): PANELS.append((width_mm,height_mm))

for width_mm,height_mm in PANELS:
    width,height,depth=width_mm/1000,height_mm/1000,.03
    tag=f'{width_mm}x{height_mm}'
    coll=bpy.data.collections.new(f'SLI pannello {tag}'); scene.collection.children.link(coll)
    box(coll,'Pannello metallico', (0,0,0),(width,depth,height),white,.002)
    for i in range(4):
        z=height/2-.057+i*.012
        box(coll,'Fessura superiore',(0,-depth/2+.0002,z),(width-.035,.0012,.004),dark)

    verts=[]; faces=[]; rng=random.Random(109)
    cols=max(80,round(220*width/1.172))
    for col in range(cols):
        x=(col/(cols-1)-.5)*(width-.16)
        envelope=max(0,1-(abs(x)/((width-.16)/2))**1.7)
        for row in range(12):
            if rng.random()>.25+.7*envelope:continue
            z=-height/2+.058+(row-5.5)*.0035+rng.uniform(-.0003,.0003)
            r=.00105; start=len(verts)
            for j in range(6):
                a=math.tau*j/6
                verts.append((x+r*math.cos(a),-depth/2-.0004,z+r*math.sin(a)))
            faces.append(tuple(start+j for j in range(6)))
    mesh=bpy.data.meshes.new('Perforazione inferiore'); mesh.from_pydata(verts,[],faces); mesh.update()
    o=bpy.data.objects.new('Perforazione inferiore',mesh); coll.objects.link(o); o.data.materials.append(holes)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in coll.objects:obj.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(coll.objects))
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'public/models/hvac/innova-sli-panel-realistic-{tag}.glb'),export_format='GLB',use_selection=True,use_active_scene=True)
    coll.hide_render=True; coll.hide_viewport=True

for coll in scene.collection.children:coll.hide_render=False; coll.hide_viewport=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/innova-sli-panel-realistic.blend'))
