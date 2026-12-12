"""AirLeaf SL and SLS visual reconstructions from official Innova photographs."""
from pathlib import Path
import bpy

ROOT=Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene; scene.name='Innova AirLeaf SL e SLS'


def mat(name,rgb,metal=.1,rough=.48):
    m=bpy.data.materials.new(name); m.diffuse_color=(*rgb,1); m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value=(*rgb,1); p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
    return m


white=mat('Bianco mobile',(.86,.86,.85))
side=mat('Fianchi',(.77,.78,.77))
dark=mat('Interno griglia',(.035,.04,.04),0,.8)


def box(coll,name,loc,dims,m,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object; o.name=name; o.dimensions=dims
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    for col in list(o.users_collection):col.objects.unlink(o)
    coll.objects.link(o); o.data.materials.append(m)
    if bevel:
        mod=o.modifiers.new('Bordo raccordato','BEVEL'); mod.width=bevel; mod.segments=3
    return o


# Un GLB per inviluppo di catalogo (family+W+H+D): con la scala del viewer un
# unico riferimento stirerebbe alette e testate. Le parti decorative restano
# dentro l'ingombro: corpo arretrato di 2 mm, sporgenze frontali entro 1 mm.
ENVELOPES_SL=[(.735,.579,.129),(.935,.579,.129),(1.135,.579,.129),(1.335,.579,.129),(1.535,.579,.129),
             (.737,.639,.131),(.937,.639,.131),(1.137,.639,.131),(1.337,.639,.131),(1.537,.639,.131)]
ENVELOPES_SLS=[(.735,.379,.129),(.935,.379,.129),(1.135,.379,.129),(1.335,.379,.129),(1.535,.379,.129)]
for family,envelopes in [('sl',ENVELOPES_SL),('sls',ENVELOPES_SLS)]:
  for w,h,d in envelopes:
    tag=f'{int(round(w*1000))}x{int(round(h*1000))}x{int(round(d*1000))}'
    c=bpy.data.collections.new(f'AirLeaf {family.upper()} {tag}'); scene.collection.children.link(c)
    box(c,'Corpo', (0,.001,0),(w,d-.002,h),side,.005)
    box(c,'Pannello frontale',(0,-d/2+.0025,.02),(w-.11,.003,h-.08),white,.001)
    intake_h=.075 if family=='sl' else .10
    z=-h/2+intake_h/2+.012
    box(c,'Ripresa inferiore',(0,-d/2+.0017,z),(w-.16,.003,intake_h),dark)
    for i in range(8):
        box(c,'Aletta ripresa',(0,-d/2+.0012,z-intake_h*.42+i*intake_h*.84/7),(w-.16,.003,.0025),white)
    box(c,'Uscita superiore',(0,0,h/2-.002),(w-.17,.07,.003),dark)
    fins=max(10,round((w-.20)/.0387)+1)
    for i in range(fins):
        x=-(w-.20)/2+i*(w-.20)/(fins-1)
        box(c,'Aletta mandata',(x,0,h/2-.001),(.003,.07,.003),white)
    for x in (-w/2+.029,w/2-.029):box(c,'Testata',(x,.0005,0),(.058,d-.001,h),white,.003)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in c.objects:obj.select_set(True)
    bpy.context.view_layer.objects.active=next(iter(c.objects))
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/hvac'/f'innova-airleaf-{family}-realistic-{tag}.glb'),export_format='GLB',use_selection=True,use_active_scene=True)
    c.hide_render=True; c.hide_viewport=True
for c in scene.collection.children:c.hide_render=False; c.hide_viewport=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/innova-airleaf-visible.blend'))
