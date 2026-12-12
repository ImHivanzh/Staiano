"""Valvola termostatizzabile a squadra Caleffi 338 + detentore 342 (DN15, G1/2").

Fonte: famiglie Revit ufficiali Caleffi 338_339 / 342_343 DN10_DN15 scaricate dal
portale bim.caleffi.com (files/media/revit/), convertite in GLB nel browser con
innerscene.com/tools/rvt-to-glb (WASM locale, nessun upload) e salvate in
tmp/preview/valve3d/ (valve338.glb, lockshield342.glb). Conversione e
ridistribuzione in questo EXE: consenso del produttore dichiarato dall'operatore
("ci collaboriamo, abbiamo il consenso"), non verificato su documento. Quote di
riferimento: depliant Caleffi 01009/16 (338402: C 53,5 D 20,5 E 51,5;
342402: C 53,5 D 21,5 E 39).

Normalizzazioni rispetto al GLB innerscene:
- Scala /4: l'export innerscene e' 4x il reale (verificato sul disco codolo
  G1/2" del detentore: diametro 83,4 unita' -> 20,9 mm = filettatura G1/2";
  ingombro valvola risultante ~59x44x75 mm vs scheda D+E=72 mm).
- Valvola: la famiglia contiene anche la configurazione dritta (339) come
  gamba orizzontale bianca a +X; viene tagliata (solo componente bianco,
  x > 100 unita' originali) per tenere la configurazione a squadra (338).
- Detentore: rotazione -90 gradi attorno a Y (cappuccio bianco in alto,
  uscita con ghiera in basso) + 180 gradi attorno a Z (ingresso sul lato
  radiatore). La famiglia 342 e' modellata con l'asse cappuccio lungo X.
- Origine nel centro della faccia di attacco lato radiatore.
  Convenzione locale finale (glTF/three.js): +X dal radiatore verso l'esterno
  (asse attacco), +Y in alto verso testa/cappuccio, -Y giu' verso il tubo,
  +Z fronte. In Blender il modello importato ha gia' X attacco, Z in alto,
  Y indietro: l'export glTF (X, Z, -Y) produce esattamente questa cornice,
  quindi per la valvola non serve nessuna rotazione, solo scala/origine.

Esecuzione (da STAIANO-3D/): blender -b --python scripts/blender/valve-caleffi.py
Input attesi in tmp/preview/valve3d/{valve338,lockshield342}.glb.
Output: public/models/hvac/valve-angled.glb, lockshield-angled.glb.
Nodi: *-body (materiale "body": ottone/grey) e *-cap (materiale "cap": bianco).
"""

import bpy
import os
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "tmp", "preview", "valve3d")
OUT = os.path.join(ROOT, "public", "models", "hvac")
SCALE = 0.25


def import_glb(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name))
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    return meshes


def bake(meshes, matrix):
    """Applica `matrix` ai vertici e azzera i transform degli oggetti."""
    for obj in meshes:
        world = obj.matrix_world.copy()
        obj.data.transform(matrix @ world)
        obj.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()


def cut_faces(obj, keep):
    """Ricostruisce la mesh tenendo i poligoni per cui keep(vertici) e' vero.

    Via data API: il delete bmesh in edit mode non persiste su questa mesh
    importata (triangoli con normali split)."""
    mesh = obj.data
    verts = []
    index = {}
    polys = []
    removed = 0
    for poly in mesh.polygons:
        coords = [tuple(mesh.vertices[vi].co) for vi in poly.vertices]
        if not keep(coords):
            removed += 1
            continue
        face = []
        for vi, co in zip(poly.vertices, coords):
            if vi not in index:
                index[vi] = len(verts)
                verts.append(co)
            face.append(index[vi])
        polys.append(face)
    print(f"  cut {obj.name}: {removed} facce rimosse su {len(mesh.polygons)}")
    new = bpy.data.meshes.new(mesh.name + "-cut")
    new.from_pydata(verts, [], polys)
    new.update()
    for poly in new.polygons:
        poly.use_smooth = True
    if mesh.materials:
        new.materials.append(mesh.materials[0])
    obj.data = new


def bbox_mm(meshes):
    pts = [v.co for o in meshes for v in o.data.vertices]
    mn = [min(p[i] for p in pts) * 1000 for i in range(3)]
    mx = [max(p[i] for p in pts) * 1000 for i in range(3)]
    return mn, mx


def export_glb(meshes, filename):
    for obj in list(bpy.data.objects):
        if obj not in meshes:
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    path = os.path.join(OUT, filename)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True
    )
    mn, mx = bbox_mm(meshes)
    size = [round(mx[i] - mn[i], 1) for i in range(3)]
    print(f"EXPORT {filename}: bbox_mm size={size} min={[round(x,1) for x in mn]} max={[round(x,1) for x in mx]}")
    print("  nodi:", [(o.name, [m.name if m else None for m in o.data.materials]) for o in meshes])


def rename(meshes, body_name, cap_name):
    # Riusa i datablock originali (preserva PBR): ottone -> "body", bianco -> "cap".
    mats = {}
    kinds = {}
    for obj in meshes:
        if obj.data.materials:
            mats[obj.data.materials[0].name] = obj.data.materials[0]
            kinds[obj.name] = obj.data.materials[0].name
    body = mats.get("Metal Brass Chrome")
    if body:
        body.name = "body"
    cap = mats.get("Technopolymer White")
    if cap:
        cap.name = "cap"
    for obj in meshes:
        mat = kinds.get(obj.name, "")
        if mat == "Technopolymer White":
            obj.name = cap_name
        else:
            obj.name = body_name + ("-brass" if "Brass" in mat else "-grey")
            if body:
                obj.data.materials[0] = body


# --- Valvola 338: taglio gamba dritta, scala, origine sul codolo (x=-122.4U, z=137.1U)
meshes = import_glb("valve338.glb")
white = [o for o in meshes if o.data.materials and o.data.materials[0].name == "Technopolymer White"][0]
# coordinate locali = mondo all'import (nessun transform sui nodi GLB); soglia 100 unita' originali
cut_faces(white, lambda coords: all(c[0] <= 0.100 for c in coords))
rename(meshes, "valve-body", "valve-cap")
origin = Vector((-0.1224, 0.0, 0.1371)) * SCALE
bake(meshes, Matrix.Translation(-origin) @ Matrix.Scale(SCALE, 4))
export_glb(meshes, "valve-angled.glb")

# --- Detentore 342: RotY(-90) poi RotZ(180), scala, origine sulla faccia ingresso
# Faccia ingresso (ex scatola sotto il corpo): centro modello (0, 0, 31.3U).
meshes = import_glb("lockshield342.glb")
rename(meshes, "lockshield-body", "lockshield-cap")
# Rz(180) @ Ry(-90): cappuccio +X -> +Z (in alto), ingresso -Z -> -X -> +X (verso l'esterno)
rot = Matrix.Rotation(3.14159265, 4, "Z") @ Matrix.Rotation(-90 * 3.14159265 / 180, 4, "Y")
face_local = rot @ (Vector((0.0, 0.0, 0.0313)) * SCALE)
bake(meshes, Matrix.Translation(-face_local) @ rot @ Matrix.Scale(SCALE, 4))
# La gamba d'ingresso della famiglia 342 e' separata dal corpo da ~6,6 mm
# (faccia a x=0, fine gamba a x~11 mm, corpo da ~16 mm): la si allunga x1.75
# lungo X per richiudere il giunto, senza spostare la faccia dall'origine.
for obj in meshes:
    if obj.name.startswith("lockshield-body"):
        for v in obj.data.vertices:
            if v.co.x < 0.012:
                v.co.x *= 1.75
export_glb(meshes, "lockshield-angled.glb")
print("DONE")
