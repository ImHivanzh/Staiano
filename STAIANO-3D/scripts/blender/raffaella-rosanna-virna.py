"""RAFFAELLA IDRO H15/H18 e ROSANNA IDRO 50 (DAHIANA/MIRIANA-family parametrica, flue 100) + VIRNA IDRO16 (costruzione originale + fit): niente scaling GLB, niente doppio scaling."""
from pathlib import Path
import bpy

root=Path(__file__).resolve().parents[2]
out=root/'public/models/stoves'
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, rgb, metallic=.12, roughness=.42):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metallic; p.inputs['Roughness'].default_value=roughness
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

black=material('Acciaio scuro',(.018,.020,.021),.35)
glass=material('Vetro camera spenta',(.027,.032,.034),.18,.18)
metal=material('Maniglia e dettagli',(.065,.068,.069),.65,.28)
dark=material('Metallo nero',(.018,.020,.021),.35)
handle=material('Maniglia',(.055,.057,.058),.6)

def box(c,name,location,size,mat,bevel=.002):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location); o=bpy.context.object; o.name=name
    for old in list(o.users_collection):old.objects.unlink(o)
    c.objects.link(o); o.dimensions=size; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(mat)
    if bevel:
        b=o.modifiers.new('Raccordo','BEVEL'); b.width=bevel; b.segments=5
        o.modifiers.new('Normali','WEIGHTED_NORMAL')
    return o

def build_dahiana(c,w,d,h,shell,lower_black=False,lip=False):
    box(c,'Corpo arrotondato',(0,0,h/2),(w,d,h-.025),shell,.055)
    box(c,'Coperchio superiore',(0,0,h-.015),(w,d,.035),black,.025)
    box(c,'Bocchetta superiore',(0,-d*.03,h+.004),(w*.68,d*.48,.004),metal,.009)
    box(c,'Pannello porta',(0,-d/2-.010,h*.60),(w*.57,.026,h*.76),black,.006)
    box(c,'Vetro porta',(0,-d/2-.026,h*.58),(w*.32,.006,h*.48),glass,.006)
    box(c,'Pannello inferiore',(0,-d/2-.010,h*.115),(w*.57,.02,h*.19),black if lower_black else shell,.004)
    box(c,'Maniglia',(-w*.265,-d/2-.027,h*.46),(.013,.025,.14),metal,.004)
    box(c,'Fessura aria',(0,-d/2-.025,h*.955),(w*.43,.008,.012),metal,.002)
    box(c,'Zoccolo',(0,0,.012),(w*.91,d*.91,.024),black,.02)
    if lower_black:
        box(c,'Pannello superiore',(0,-d/2-.010,h*.89),(w*.57,.018,h*.14),black,.003)
    if lip:
        box(c,'Bordo frontale superiore',(0,-d*.40,h-.017),(w,d*.20,.030),shell,.009)

def build_angelica(c,w,d,h,shell):
    box(c,'Corpo laterale',(0,0,h/2),(w,d,h-.03),shell,.055)
    box(c,'Copertura superiore',(0,0,h-.015),(w,d,.03),dark,.025)
    box(c,'Pannello superiore',(0,-d/2-.001,h*.87),(w*.57,.015,h*.23),dark,.004)
    box(c,'Cornice sportello',(0,-d/2-.009,h*.50),(w*.57,.02,h*.52),dark,.005)
    box(c,'Vetro sportello',(0,-d/2-.021,h*.53),(w*.29,.006,h*.24),glass,.002)
    box(c,'Maniglia sportello',(-w*.24,-d/2-.027,h*.49),(.014,.025,h*.17),handle,.004)
    box(c,'Presa superiore',(0,-d/2-.023,h*.76),(w*.46,.01,.009),handle,.002)
    box(c,'Base frontale',(0,-d/2-.001,h*.12),(w*.57,.005,h*.22),shell,.002)
    for x in (-w*.36,w*.36):box(c,'Piedino',(x,0,.014),(.04,.09,.028),dark,.006)
    for i in range(9):box(c,'Fessura coperchio',((i-4)*.038,-.025,h+.001),(.006,.10,.002),dark,.0005)

def export(c,ident,shell,finishes):
    bpy.ops.object.select_all(action='DESELECT')
    for o in c.objects:o.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(c.objects))
    p=shell.node_tree.nodes.get('Principled BSDF')
    for label,rgb in finishes:
        shell.diffuse_color=(*rgb,1); p.inputs['Base Color'].default_value=(*rgb,1)
        bpy.ops.export_scene.gltf(filepath=str(out/f'{ident}-{label}.glb'),export_format='GLB',use_selection=True,export_apply=True)
    shell.diffuse_color=(*finishes[0][1],1); p.inputs['Base Color'].default_value=(*finishes[0][1],1)
    c.hide_viewport=True; c.hide_render=True

for ident,w,d,h,finishes,raffaella in [
    ('nordica-raffaella-idro-h15-5016',.633,.626,1.176,[('bianco',(.83,.84,.83)),('bordeaux',(.28,.025,.034)),('grigio-luce',(.50,.50,.49))],True),
    ('nordica-raffaella-idro-h18-5016',.633,.626,1.176,[('grigio-luce',(.50,.50,.49)),('avorio',(.76,.64,.44))],True),
    ('nordica-rosanna-idro-50',.511,.632,1.150,[('nero',(.025,.027,.028)),('bordeaux',(.28,.025,.034)),('avorio',(.76,.64,.44)),('bronzo',(.31,.18,.12))],False),
]:
    c=bpy.data.collections.new(ident); bpy.context.scene.collection.children.link(c)
    shell=material('Rivestimento '+ident,finishes[0][1])
    build_dahiana(c,w,d,h,shell,lower_black=True)
    if raffaella:
        for side in (-1,1):
            for i in range(3):
                box(c,'Feritoia superiore',(side*w*.13,-d/2-.022,h*(.92-i*.018)),(w*.18,.005,.004),black,.0005)
    fit_envelope(c,w,d,h,100,black)
    export(c,ident,shell,finishes)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender'/f'stufa-{ident}.blend'))

# VIRNA IDRO16: costruzione originale invariata, solo fit_envelope prima dell'export.
def mat2(name,rgb,rough=.4):
    m=bpy.data.materials.new(name);m.diffuse_color=(*rgb,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*rgb,1);p.inputs['Roughness'].default_value=rough;return m
shell2=mat2('Rivestimento virna',(.55,.008,.018));black2=mat2('Telaio nero virna',(.018,.02,.021));dark2=mat2('Porta virna',(.006,.007,.008));glass2=mat2('Vetro spento virna',(.028,.033,.034),.16)
def box2(name,loc,size,m,bevel=.003):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=size;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(m)
    if bevel:
        b=o.modifiers.new('Raccordi','BEVEL');b.width=bevel;b.segments=4;o.modifiers.new('Normali','WEIGHTED_NORMAL')
    return o
w,d,h=.793,.384,1.105
cv=bpy.data.collections.new('nordica-virna-idro16'); bpy.context.scene.collection.children.link(cv)
def boxv(name,loc,size,m,bevel=.003):
    o=box2(name,loc,size,m,bevel)
    for old in list(o.users_collection):old.objects.unlink(o)
    cv.objects.link(o); return o
boxv('Corpo',(0,0,h/2),(w,d,h-.02),black2,.01)
boxv('Pannello laterale',(w*.24,-d/2-.006,h*.50),(w*.51,.015,h*.96),shell2,.01)
boxv('Montante',(-w*.44,-d/2-.006,h*.50),(w*.11,.015,h*.96),shell2,.01)
boxv('Cornice superiore',(0,-d*.50 if False else -d/2-.006,h*.96),(w,.015,h*.07),shell2,.008)
boxv('Porta',(-w*.20,-d/2-.009,h*.50),(w*.38,.018,h*.74),dark2,.004)
boxv('Vetro sportello',(-w*.20,-d/2-.020,h*.54),(w*.15,.005,h*.32),glass2,.002)
boxv('Maniglia',(-w*.02,-d/2-.021,h*.44),(.01,.012,.08),black2,.002)
boxv('Zoccolo',(0,0,.01),(w*.92,d*.90,.02),black2,.004)
fit_envelope(cv,w,d,h,100,black2)
bpy.ops.object.select_all(action='DESELECT')
for o in cv.objects:o.select_set(True)
bpy.context.view_layer.objects.active=next(iter(cv.objects));p=shell2.node_tree.nodes.get('Principled BSDF')
for label,rgb in [('bordeaux',(.55,.008,.018)),('bianco',(.83,.84,.83)),('tortora-matt',(.47,.38,.33))]:
    shell2.diffuse_color=(*rgb,1);p.inputs['Base Color'].default_value=(*rgb,1)
    bpy.ops.export_scene.gltf(filepath=str(out/'nordica-virna-idro16-{}.glb'.format(label)),export_format='GLB',use_selection=True,export_apply=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/stufa-nordica-virna-idro16.blend'))
