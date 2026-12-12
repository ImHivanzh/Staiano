"""AirLeaf SLI/RSI/SLSI recessed core, shown without its optional aesthetic cover.

Un GLB per inviluppo di catalogo: larghezze 525..1325 mm, altezze 576 (SLI/RSI
2 tubi), 639 (SLI 4 tubi) e 376 (SLSI), profondita 126 mm. Le quote interne
sono frazioni di (larghezza, altezza) misurate sul riferimento 925x576; gli
attacchi acqua rientrano nel fianco sinistro (prima sporgevano di 11,5 mm).
"""
from pathlib import Path
import math
import bpy

ROOT=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene; scene.name='Innova SLI corpo a incasso'


def mat(name,rgb,metal=0,rough=.6):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m


sheet=mat('Lamiera zincata',(.62,.64,.63),.65,.42)
black=mat('Pannello tecnico nero',(.035,.038,.038),.08,.8)
void=mat('Apertura aria',(.012,.014,.014),0,.92)
copper=mat('Attacchi',(.58,.38,.18),.7,.38)


def box(coll,name,loc,dims,m,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object; o.name=name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(m)
    for col in list(o.users_collection):col.objects.unlink(o)
    coll.objects.link(o)
    if bevel:
        b=o.modifiers.new('Smusso','BEVEL'); b.width=bevel; b.segments=2
    return o


for width_mm in (525,725,925,1125,1325):
  for height_mm in (576,639,376):
    width,height,depth=width_mm/1000,height_mm/1000,.126
    tag=f'{width_mm}x{height_mm}'
    coll=bpy.data.collections.new(f'SLI core {tag}'); scene.collection.children.link(coll)
    box(coll,'Fondo cassaforma',(0,.060,0),(width,.004,height),sheet)
    for x in (-width/2+.003,width/2-.003):box(coll,'Fianco',(x,0,0),(.006,depth,height),sheet)
    for z in (-height/2+.003,height/2-.003):box(coll,'Bordo orizzontale',(0,0,z),(width,depth,.006),sheet)
    box(coll,'Mandata superiore',(0,-.052,.420*height),(.638*width,.014,.111*height),void)
    box(coll,'Traversa mandata',(0,-.057,.352*height),(.692*width,.012,.018),sheet)
    box(coll,'Pannello tecnico',(0,-.051,.009*height),(.778*width,.024,.458*height),black,.002)
    for x in (-.403*width,.403*width):
        for z in (-.174*height,.182*height):box(coll,'Staffa pannello',(x,-.047,z),(.025,.014,.013),black)
    box(coll,'Bacinella condensa',(0,-.034,-.286*height),(.703*width,.046,.025),sheet,.002)
    box(coll,'Ripresa inferiore',(0,-.056,-.396*height),(.670*width,.014,.148*height),void)
    for x in (-.340*width,.340*width):box(coll,'Montante ripresa',(x,-.057,-.396*height),(.012,.012,.165*height),sheet)
    for z in (-.479*height,-.309*height):box(coll,'Traversa ripresa',(0,-.057,z),(.692*width,.012,.008),sheet)
    for x in (-.162*width,0,.162*width):box(coll,'Rinforzo ripresa',(x,-.061,-.396*height),(.003,.004,.139*height),black)
    for z in (-.208*height,.174*height):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=.012,depth=.028,location=(-width/2+.014,.00,z),rotation=(0,math.pi/2,0))
        o=bpy.context.object; o.name='Attacco acqua'; o.data.materials.append(copper)
        for col in list(o.users_collection):col.objects.unlink(o)
        coll.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in coll.objects:obj.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(coll.objects))
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'public/models/hvac/innova-sli-core-realistic-{tag}.glb'),export_format='GLB',use_selection=True,use_active_scene=True)
    coll.hide_render=True; coll.hide_viewport=True

for coll in scene.collection.children:coll.hide_render=False; coll.hide_viewport=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/innova-sli-core-realistic.blend'))
