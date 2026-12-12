"""KLAUDIA AD EVO dalla fotografia e dimensioni di catalogo."""
from pathlib import Path
import bpy
root=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name,rgb,metal=.12,rough=.4):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m
shell=mat('Rivestimento',(.025,.027,.028)); black=mat('Porta nera',(.014,.016,.017),.3); glass=mat('Vetro spento',(.027,.032,.033),.15,.16)
def box(name,loc,dims,material,bevel=.003):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc); o=bpy.context.object; o.name=name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(material)
    if bevel:
        b=o.modifiers.new('Raccordo','BEVEL'); b.width=bevel; b.segments=5; o.modifiers.new('Normali','WEIGHTED_NORMAL')
    return o

def fit_envelope(coll,w,d,h,flue_mm,mat):
    import math as _m
    from mathutils import Vector as _V
    def _bb(o):
        bpy.context.view_layer.update()
        pts=[o.matrix_world@_V(c) for c in o.bound_box]
        return ([min(p[i] for p in pts) for i in range(3)],[max(p[i] for p in pts) for i in range(3)])
    FRONT=.032; REAR=.035
    objs=list(coll.objects) if coll is not None else [o for o in bpy.context.scene.objects if o.type=='MESH']
    bodies=set()
    for o in objs:
        lo,hi=_bb(o)
        if hi[1]-lo[1]>.7*d and hi[0]-lo[0]>.4*w:
            bodies.add(id(o))
            o.scale.y*=(d-FRONT-REAR)/(hi[1]-lo[1])
            bpy.context.view_layer.update(); lo,hi=_bb(o)
            o.location.y+=(-d/2+FRONT)-lo[1]
            bpy.context.view_layer.update(); lo,hi=_bb(o)
            if hi[2]-lo[2]>.5*h and lo[2]<.12 and h-.035<hi[2]<=h:
                o.scale.z*=(h-.0015)/(hi[2]-lo[2])
                bpy.context.view_layer.update(); lo2,hi2=_bb(o); o.location.z+=.0005-lo2[2]
            bpy.context.view_layer.update(); lo,hi=_bb(o)
            if hi[2]>h+.001: o.location.z-=(hi[2]-(h+.001))
    bpy.context.view_layer.update()
    for o in objs:
        if id(o) in bodies: continue
        lo,hi=_bb(o)
        if lo[1] < -d/2+FRONT-.0005:
            off=min(max(-d/2-lo[1],.002),FRONT-.002)
            o.location.y+=(-d/2+FRONT-off)-lo[1]
            bpy.context.view_layer.update(); lo,hi=_bb(o)
        lo,hi=_bb(o)
        if hi[0]>w/2+.001 and lo[0]>0:
            o.location.x-=(hi[0]-(w/2+.001)); bpy.context.view_layer.update(); lo,hi=_bb(o)
        elif lo[0]<-w/2-.001 and hi[0]<0:
            o.location.x+=((-w/2-.001)-lo[0]); bpy.context.view_layer.update(); lo,hi=_bb(o)
        lo,hi=_bb(o)
        if hi[2]>h+.001:
            o.location.z-=(hi[2]-(h+.001)); bpy.context.view_layer.update(); lo,hi=_bb(o)
        if lo[2]<-.001:
            o.location.z+=(-.001-lo[2]); bpy.context.view_layer.update()
    existing=next((o for o in objs if 'Attacco fumi' in o.name),None)
    if existing is not None:
        lo,hi=_bb(existing); existing.location.y+=(d/2-.001)-hi[1]
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=flue_mm/2000,depth=.045,location=(0,d/2-.001-.0225,h*.20),rotation=(_m.pi/2,0,0))
        fo=bpy.context.object; fo.name=f'Attacco fumi {int(flue_mm)} mm'
        tgt=coll if coll is not None else bpy.context.scene.collection
        for old in list(fo.users_collection): old.objects.unlink(fo)
        tgt.objects.link(fo); fo.data.materials.append(mat)
    bpy.context.view_layer.update()
    allpts=[_bb(o) for o in objs]
    size=[max(x[1][i] for x in allpts)-min(x[0][i] for x in allpts) for i in range(3)]
    assert size[0]<=w+.002 and size[1]<=d+.002 and size[2]<=h+.002,(size,(w,d,h))

w,d,h=.498,.576,1.017
box('Corpo laterale',(0,0,h/2),(w,d,h-.024),shell,.055)
for side in (-1,1):
    box('Fianco posteriore nero',(side*(w/2+.001),d*.25,h*.50),(.004,d*.47,h-.065),black,.001)
box('Sommità',(0,0,h-.013),(w,d,.028),shell,.025)
box('Coperchio pellet',(0,.035,h+.002),(w*.54,d*.46,.005),black,.003)
box('Pannello superiore',(0,-d/2-.006,h*.87),(w*.56,.018,h*.11),shell,.003)
box('Sportello',(0,-d/2-.008,h*.51),(w*.56,.024,h*.57),black,.006)
box('Vetro sportello',(0,-d/2-.023,h*.49),(w*.29,.006,h*.30),glass,.004)
box('Maniglia',(-w*.25,-d/2-.025,h*.48),(.013,.022,.14),black,.004)
box('Pannello inferiore',(0,-d/2-.007,h*.12),(w*.56,.015,h*.20),shell,.004)
for i in range(3):box('Mandata orizzontale',(0,-d/2-.024,h*.76-i*.013),(w*.43,.006,.005),glass,.0005)
box('Base',(0,0,.012),(w*.9,d*.9,.024),black,.012)
fit_envelope(None,w,d,h,80,black)
bpy.ops.object.select_all(action='SELECT')
for label,rgb in [('nero',(.025,.027,.028)),('bordeaux',(.28,.025,.034)),('bianco',(.83,.84,.83))]:
    shell.diffuse_color=(*rgb,1); shell.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*rgb,1)
    bpy.ops.export_scene.gltf(filepath=str(root/'public/models/stoves'/f'nordica-klaudia-ad-evo-{label}.glb'),export_format='GLB',use_selection=True,export_apply=True)
shell.diffuse_color=(.025,.027,.028,1); shell.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.025,.027,.028,1)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/stufa-klaudia-ad-evo.blend'))
