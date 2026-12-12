"""SABRY AD: generatore ANGELICA-family parametrico alle quote proprie (456x555x924, flue 80)."""
from pathlib import Path
import bpy

root=Path(__file__).resolve().parents[2]
out=root/'public/models/stoves'
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, metal=.1, rough=.4):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*color,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m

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

dark=material('Metallo nero',(.018,.020,.021),.35)
glass=material('Vetro spento',(.028,.035,.036),.2,.18); handle=material('Maniglia',(.055,.057,.058),.6)
def box(c,name,location,size,mat,bevel=.003):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location); o=bpy.context.object; o.name=name
    for old in list(o.users_collection):old.objects.unlink(o)
    c.objects.link(o); o.dimensions=size; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(mat)
    if bevel:
        mod=o.modifiers.new('Spigoli raccordati','BEVEL'); mod.width=bevel; mod.segments=4
        o.modifiers.new('Normali','WEIGHTED_NORMAL')
    return o

def build_angelica(c,w,d,h,shell,upper_shell=False,door_rel=None,grille=False):
    box(c,'Corpo laterale',(0,0,h/2),(w,d,h-.03),shell,.055)
    box(c,'Copertura superiore',(0,0,h-.015),(w,d,.03),dark,.025)
    if upper_shell:
        box(c,'Pannello superiore',(0,-d/2-.001,h*.934),(w*.57,.015,h*.10),shell,.004)
    else:
        box(c,'Pannello superiore',(0,-d/2-.001,h*.87),(w*.57,.015,h*.23),dark,.004)
    dz,zh=door_rel if door_rel else (h*.50,h*.52)
    box(c,'Cornice sportello',(0,-d/2-.009,dz),(w*.57,.02,zh),dark,.005)
    box(c,'Vetro sportello',(0,-d/2-.021,h*.53),(w*.29,.006,h*.24),glass,.002)
    box(c,'Maniglia sportello',(-w*.24,-d/2-.027,h*.49),(.014,.025,h*.17),handle,.004)
    box(c,'Presa superiore',(0,-d/2-.023,h*.88 if upper_shell else h*.76),(w*.46,.01,.009),handle,.002)
    box(c,'Base frontale',(0,-d/2-.001,h*.12),(w*.57,.005,h*.22),shell,.002)
    for x in (-w*.36,w*.36):box(c,'Piedino',(x,0,.014),(.04,.09,.028),dark,.006)
    for i in range(9):box(c,'Fessura coperchio',((i-4)*.038,-.025,h+.001),(.006,.10,.002),dark,.0005)
    if grille:
        for i in range(3):box(c,'Griglia superiore',(0,-d/2-.025,h*.87-i*.010),(w*.43,.006,.004),dark,.0005)

def export(c,ident,shell,finishes):
    bpy.ops.object.select_all(action='DESELECT')
    for o in c.objects:o.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(c.objects))
    p=shell.node_tree.nodes.get('Principled BSDF')
    for label,rgb in finishes:
        shell.diffuse_color=(*rgb,1); p.inputs['Base Color'].default_value=(*rgb,1)
        bpy.ops.export_scene.gltf(filepath=str(out/f'{ident}-{label}.glb'),export_format='GLB',use_selection=True,export_apply=True)
    shell.diffuse_color=(*finishes[0][1],1); p.inputs['Base Color'].default_value=(*finishes[0][1],1)

ident,w,d,h='nordica-sabry-ad',.456,.555,.924
c=bpy.data.collections.new(ident); bpy.context.scene.collection.children.link(c)
finishes=[('grigio-grafite',(.045,.05,.051)),('avorio',(.78,.66,.44)),('bronzo',(.13,.055,.028)),('nero',(.025,.027,.028))]
shell=material('Rivestimento '+ident,finishes[0][1])
build_angelica(c,w,d,h,shell,upper_shell=True,door_rel=(h*.55,h*.66))
fit_envelope(c,w,d,h,80,dark)
export(c,ident,shell,finishes)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/stufa-sabry-ad.blend'))
