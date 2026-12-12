"""TEODORA EVO: stufa compatta in ghisa con cornici e piedi, da foto di catalogo."""
from pathlib import Path
import bpy, math
root=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name,rgb,metal=.2,rough=.5):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough; return m
iron=mat('Ghisa antracite',(.025,.024,.023),.42,.56)
trim=mat('Rilievi ghisa',(.05,.047,.044),.46,.47)
dark=mat('Fessure',(.006,.007,.007),.05)
glass=mat('Vetro spento',(.029,.032,.032),.12,.15)
def box(name,loc,size,material,bevel=.003):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc); o=bpy.context.object; o.name=name; o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(material)
    if bevel:
        mod=o.modifiers.new('Bordi','BEVEL'); mod.width=bevel; mod.segments=3; o.modifiers.new('Normali','WEIGHTED_NORMAL')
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

w,d,h=.610,.632,.8105  # design fractions of .739/.912: final height = catalogue .739 (stretch removed)
box('Corpo ghisa',(0,0,h*.54),(w*.95,d*.94,h*.65),iron,.018)
box('Sommità',(0,0,h*.88),(w,d,.035),trim,.012)
box('Piano superiore',(0,0,h*.90),(w*.90,d*.80,.009),iron,.008)
box('Zoccolo ghisa',(0,0,h*.20),(w*.96,d*.94,.065),iron,.01)
for side in (-1,1):
    box('Montante anteriore',(side*w*.43,-d*.47,h*.54),(.055,.055,h*.63),trim,.018)
    for y in (-d*.39,d*.36):
        bpy.ops.mesh.primitive_cone_add(vertices=24,radius1=.014,radius2=.026,depth=h*.18,location=(side*w*.40,y,h*.09))
        leg=bpy.context.object; leg.name='Piede rastremato'; leg.data.materials.append(iron)
box('Cornice sportello',(0,-d*.485,h*.54),(w*.70,.025,h*.46),trim,.012)
box('Porta ghisa',(0,-d*.505,h*.54),(w*.62,.020,h*.39),iron,.007)
box('Cornice vetro',(0,-d*.520,h*.54),(w*.50,.010,h*.29),trim,.005)
box('Vetro sportello',(0,-d*.527,h*.54),(w*.44,.006,h*.25),glass,.003)
for i in range(26):
    for z in (h*.39,h*.69):box('Decoro cornice',((i-12.5)*w*.018,-d*.529,z),(.003,.004,.010),iron,.0005)
for i in range(14):
    for side in (-1,1):box('Decoro cornice',(side*w*.247,-d*.529,h*.41+i*h*.020),(.006,.004,.003),iron,.0005)
box('Maniglia',(-w*.32,-d*.53,h*.48),(.018,.030,.10),trim,.005)
for i in range(4):box('Mandata superiore',(0,-d*.495,h*.82-i*.014),(w*.70,.009,.006),dark,.0005)
for side in (-1,1):
    box('Pannello inferiore',(side*w*.17,-d*.493,h*.235),(w*.28,.013,h*.055),trim,.003)
    for i in range(12):box('Rilievo decorativo',(side*w*.17+(i-5.5)*.009,-d*.502,h*.235),(.003,.004,.035),iron,.0005)
    box('Pannello laterale',(side*w*.482,0,h*.54),(.013,d*.48,h*.30),trim,.004)
    curve=bpy.data.curves.new('Arco laterale','CURVE'); curve.dimensions='3D'; curve.bevel_depth=.002; curve.bevel_resolution=2
    spline=curve.splines.new('POLY'); points=[(-d*.13,h*.42),(-d*.13,h*.60)]
    points += [(d*.13*math.cos(math.pi-i*math.pi/16),h*.60+h*.105*math.sin(math.pi-i*math.pi/16)) for i in range(17)]
    points += [(d*.13,h*.42),(-d*.13,h*.42)]
    spline.points.add(len(points)-1)
    for point,(y,z) in zip(spline.points,points):point.co=(side*(w*.482+.008),y,z,1)
    ornament=bpy.data.objects.new('Arco decorativo laterale',curve); bpy.context.collection.objects.link(ornament); curve.materials.append(iron)
for i in range(9):box('Aerazione superiore',((i-4)*.045,-d*.30,h*.910),(.016,.065,.003),dark,.001)
fit_envelope(None,w,d,.739,80,trim)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(root/'public/models/stoves/nordica-teodora-evo-nero.glb'),export_format='GLB',use_selection=True,export_apply=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'assets/blender/stufa-teodora-evo.blend'))
