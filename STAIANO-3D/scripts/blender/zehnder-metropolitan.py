"""Zehnder Metropolitan Bar/Spa (AEC-DATA): GLB interi per taglia esatta.

Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com.
Elaborazione e ridistribuzione di derivati coperte da consenso dichiarato
dall'operatore in sessione (2026-12-12, non verificato su documento); i
termini AEC-DATA (https://www.aec-data.com/en/licensing-conditions)
richiedono la citazione della fonte, riportata qui e in zehnder-sections.ts.

Copertura AEC (26 modelli): solo Metropolitan Bar (MEP, 14 taglie, tutte
presenti in catalogo) e Metropolitan Spa (MET, 12 taglie: manca solo
MET-180-075 del catalogo). Le famiglie Metropolitan verticale (MEV, 12) e
orizzontale (MEH, 16) non hanno modelli AEC: restano procedurali.
Questa wave converte le 2 taglie pilota scaricate; le altre taglie AEC
restano allo sketch finche' non vengono scaricate/convertite.

Il corpo e' un unico componente connesso (collettori laterali + traverse
orizzontali; la Spa ha due grandi vuoti porta-asciugamani): si esporta solo
chi sta dentro il suo involucro (regola in kept_components: componenti
contenute nell'involucro del componente principale, tolleranza 0,5 mm).
Escluse cosi' le staffe angolari (sporgono 40 mm dal fronte) e l'oggetto
accessorio 'kov' del file AEC (barra 530 mm a 448 mm sopra il corpo, piu'
un pezzo da ~17 mm a 150 mm sopra la barra: accessorio scollegato, non la
traversa superiore, gia' presente nel corpo chiuso a 1540 mm). Corpo
39,0 mm = ingombro di catalogo 39 mm (scostamento 0 mm); nominali AEC
79-116 mm includono staffe e accessori.

Sorgenti (download in tmp/preview/aec-zehnder/metropolitan/, non versionati):
  MEP-150-060.3ds -> zehnder-metropolitan-mep-150-060.glb
  MET-150-050.3ds -> zehnder-metropolitan-met-150-050.glb
Pagine: https://www.aec-data.com/en/download/zehnder/zehnder-metropolitan/mep-150-060/000-81-1493-22998
        https://www.aec-data.com/en/download/zehnder/zehnder-metropolitan/met-150-050/000-81-1493-23009
(formati 3DS scaricati con le credenziali mass-download pubblicate da Zehnder).

Assi viewer come nel pilota Nova (scripts/blender/zehnder-nova.py): Blender
(bx=X-centro, by=profondita' dal fronte, bz=Zraw-centro altezza, Zraw in su
come da foto di catalogo per la Spa); l'export glTF mappa (bx,bz,-by):
fronte a Z=0, corpo verso il muro in negativo.
Run: blender -b --factory-startup --python scripts/blender/zehnder-metropolitan.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from aec_3ds import parse_3ds, world_verts, bbox, components

import bpy

ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = ROOT / "tmp/preview/aec-zehnder/metropolitan"


def kept_components(data):
    """Solo il corpo: componenti contenute nel suo involucro (±0,5 mm).

    Candidati = componenti connesse di ogni oggetto 3DS; il corpo e' quello
    con piu' triangoli. Staffe (fuori involucro in Y) e accessorio 'kov'
    (fuori in Z/Y) restano fuori. Ritorna (tenute, escluse, involucro);
    ogni voce e' (oggetto, insieme_vertici, verts_mondo, bbox, n_triangoli).
    """
    cands = []
    for obj in data["objects"]:
        if not obj["verts"] or not obj["faces"]:
            continue
        verts = world_verts(obj, data["master_scale"])
        for comp in components(verts, obj["faces"]):
            s = set(comp)
            n_tris = sum(1 for f in obj["faces"] if f[0] in s)
            cands.append((obj, s, verts, bbox([verts[i] for i in comp]), n_tris))
    env = max(cands, key=lambda c: c[4])[3]
    kept, excluded = [], []
    for c in cands:
        bb = c[3]
        inside = all(bb["min"][k] >= env["min"][k] - 0.5 and bb["max"][k] <= env["max"][k] + 0.5
                     for k in range(3))
        (kept if inside else excluded).append(c)
    return kept, excluded, env


def build_whole(src, out_name, expected_width=None):
    data = parse_3ds(src)
    kept, excluded, env = kept_components(data)
    if expected_width is not None:
        want = (expected_width, 39.0, 1540.0)
        assert all(abs(env["size"][k] - want[k]) <= 1 for k in range(3)), \
            f"{out_name}: involucro {env['size']} != atteso {want}"
    for obj, _s, _v, bb, n_tris in excluded:
        print(f"Metropolitan {out_name}: esclusa {obj['name']} tris={n_tris} "
              f"size_mm={[round(x, 1) for x in bb['size']]} min_mm={[round(x, 1) for x in bb['min']]}")
    tris, body = [], []
    for _name, s, verts, _bb, _n in kept:
        body += [verts[i] for i in s]
    # Facce tenute: ricalcolo per oggetto (stesso ordine del file sorgente).
    for obj in data["objects"]:
        if not obj["faces"]:
            continue
        verts = world_verts(obj, data["master_scale"])
        keep_sets = [s for o, s, _v, _b, _n in kept if o is obj]
        for f in obj["faces"]:
            if any(all(i in s for i in f) for s in keep_sets):
                tris.append(tuple(verts[i] for i in f))
    bb = bbox(body)
    cx = (bb["min"][0] + bb["max"][0]) / 2
    cz = (bb["min"][2] + bb["max"][2]) / 2
    ymin = bb["min"][1]
    vv = []
    for tri in tris:
        for (x, y, z) in tri:
            vv.append(((x - cx) / 1000, (y - ymin) / 1000, (z - cz) / 1000))
    faces = [tuple(range(i, i + 3)) for i in range(0, len(vv), 3)]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new(out_name)
    mesh.from_pydata(vv, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(out_name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mat = bpy.data.materials.new("Verniciato")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.85, 0.86, 0.86, 1)
    bsdf.inputs["Roughness"].default_value = 0.35
    mesh.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    out_path = ROOT / "public/models/hvac" / out_name
    bpy.ops.export_scene.gltf(
        filepath=str(out_path), export_format="GLB",
        use_selection=True, use_active_scene=True, export_apply=True,
    )
    size = bb["size"]
    print(f"Metropolitan {out_name}: tris={len(tris)} size_mm=({size[0]:.2f}x{size[1]:.2f}x{size[2]:.2f}) -> {out_path}")


jobs = [
    (SRC_DIR / "MEP-150-060.3ds", "zehnder-metropolitan-mep-150-060.glb", 600),
    (SRC_DIR / "MET-150-050.3ds", "zehnder-metropolitan-met-150-050.glb", 500),
]
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if argv:
    opts = dict(zip(argv[::2], argv[1::2]))
    width = {o: w for _s, o, w in jobs}.get(opts["--out"])
    jobs = [(opts["--src"], opts["--out"], width)]
for src, out_name, width in jobs:
    build_whole(src, out_name, width)
