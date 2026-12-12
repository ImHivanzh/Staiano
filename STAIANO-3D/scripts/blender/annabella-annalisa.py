"""ANNABELLA PLUS e ANNALISA PLUS: forme sottili e pannelli distintivi."""
from pathlib import Path
import bpy, math, random
root=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name,rgb,metal=.12,rough=.4):
    m=bpy.data.materials.new(name);m.diffuse_color=(*rgb,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*rgb,1);p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=rough;return m
black=mat('Acciaio nero',(.018,.02,.021),.3);dark=mat('Cornice',(.006,.007,.008),.15);glass=mat('Vetro spento',(.028,.033,.034),.2,.16)
def box(c,name,loc,size,m,bevel=.003):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object
    for old in list(o.users_collection):old.objects.unlink(o)
    c.objects.link(o);o.name=name;o.dimensions=size;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(m)
    if bevel:
        b=o.modifiers.new('Raccordo','BEVEL');b.width=bevel;b.segments=3;o.modifiers.new('Normali','WEIGHTED_NORMAL')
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

def export(c,ident,shell,finishes,textures=None):
    fit_envelope(c,w,d,h,80,dark)
    bpy.ops.object.select_all(action='DESELECT')
    for o in c.objects:o.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(c.objects));p=shell.node_tree.nodes.get('Principled BSDF')
    for label,rgb in finishes:
        shell.diffuse_color=(*rgb,1);p.inputs['Base Color'].default_value=(*rgb,1)
        if textures: textures[0].image=textures[1][label]
        bpy.ops.export_scene.gltf(filepath=str(root/'public/models/stoves'/f'{ident}-{label}.glb'),export_format='GLB',use_selection=True,export_apply=True)
    rgb=finishes[0][1];shell.diffuse_color=(*rgb,1);p.inputs['Base Color'].default_value=(*rgb,1)
    if textures: textures[0].image=textures[1][finishes[0][0]]
    c.hide_viewport=True;c.hide_render=True
c=bpy.data.collections.new('nordica-annabella-plus-50');bpy.context.scene.collection.children.link(c)
w,d,h=.703,.343,1.078;shell=mat('Annabella rivestimento',(.83,.84,.83))
box(c,'Corpo posteriore',(0,0,h/2),(w,d,h-.02),black,.012)
box(c,'Rivestimento frontale',(0,-d/2-.003,h*.50),(w,.012,h*.98),shell,.006)
box(c,'Cornice porta',(w*.14,-d/2-.006,h*.48),(w*.48,.016,h*.78),dark,.005)
box(c,'Sportello',(w*.14,-d/2-.016,h*.48),(w*.45,.012,h*.75),black,.005)
box(c,'Vetro porta',(w*.14,-d/2-.024,h*.55),(w*.22,.005,h*.31),glass,.003)
box(c,'Maniglia',(w*.38,-d/2-.024,h*.41),(.016,.018,.05),dark,.003)
box(c,'Sfondo griglia',(w*.14,-d/2-.014,h*.905),(w*.45,.012,h*.06),black,.002)
for i in range(5):box(c,'Griglia superiore',(w*.14,-d/2-.020,h*.90-i*.011),(w*.45,.005,.004),dark,.0005)
export(c,'nordica-annabella-plus-50',shell,[('bianco',(.83,.84,.83)),('nero',(.025,.027,.028)),('tortora-matt',(.47,.38,.33))])
for ident,finishes in [('nordica-annalisa-plus-crystal-evo',[('nero',(.012,.014,.015))]),('nordica-annalisa-plus-gres-evo',[('gres-ostuni',(.62,.59,.54)),('gres-corten',(.28,.14,.09))])]:
    c=bpy.data.collections.new(ident);bpy.context.scene.collection.children.link(c);w,d,h=.902,.436,1.150
    shell=mat('Pannello '+ident,finishes[0][1],.03,.68 if 'gres' in ident else .2)
    textures=None
    if 'gres' in ident:
        node=shell.node_tree.nodes.new('ShaderNodeTexImage'); images={}
        for label,base in [('gres-ostuni',(.80,.74,.68)),('gres-corten',(.39,.25,.17))]:
            random.seed(493 if label=='gres-ostuni' else 494); pixels=[]
            for y in range(256):
                for x in range(256):
                    variation=.018*math.sin(x*.037+math.sin(y*.045)*2)+.012*math.sin(y*.067+x*.019)+random.gauss(0,.012)
                    pixels.extend((*[max(0,min(1,v+variation)) for v in base],1))
            image=bpy.data.images.new(label,width=256,height=256);image.pixels=pixels;image.pack();images[label]=image
        node.image=images[finishes[0][0]];shell.node_tree.links.new(node.outputs['Color'],shell.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
        textures=(node,images)
    box(c,'Corpo',(0,0,h/2),(w,d,h-.02),black,.008)
    box(c,'Pannello laterale',(w*.29,-d/2-.005,h*.50),(w*.40,.014,h*.98),shell,.004)
    box(c,'Cornice sportello',(-w*.20,-d/2-.008,h*.56),(w*.40,.020,h*.59),dark,.004)
    box(c,'Sportello',(-w*.20,-d/2-.020,h*.56),(w*.38,.010,h*.56),black,.003)
    box(c,'Vetro sportello',(-w*.20,-d/2-.027,h*.57),(w*.22,.005,h*.36),glass,.003)
    box(c,'Pannello superiore',(-w*.20,-d/2-.008,h*.90),(w*.40,.014,h*.10),black,.003)
    box(c,'Pannello inferiore',(-w*.20,-d/2-.008,h*.13),(w*.40,.014,h*.24),black,.003)
    box(c,'Maniglia',(-w*.39,-d/2-.027,h*.48),(.009,.018,.14),dark,.003)
    export(c,ident,shell,finishes,textures)
for c in bpy.context.scene.collection.children:c.hide_viewport=False;c.hide_render=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/stufe-annabella-annalisa.blend'))
