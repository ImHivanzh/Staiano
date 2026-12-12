"""Parser 3DS minimo condiviso per le conversioni AEC-DATA (Zehnder wave 2).

Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com.
Elaborazione e ridistribuzione di derivati coperte da consenso dichiarato
dall'operatore in sessione (2026-12-12, non verificato su documento); i
termini AEC-DATA (https://www.aec-data.com/en/licensing-conditions)
richiedono la citazione della fonte, riportata qui e in zehnder-sections.ts.

Estratto/generalizzato da scripts/blender/zehnder-nova.py (pilota Nova,
lasciato funzionante): chunk 3DS (0x4D4D > 0x3D3D > 0x4000/0x4100 >
0x4110 vertici, 0x4120 facce, 0x4160 matrice oggetto), master_scale
(0x0100) applicata ai vertici mondo, taglio cella Sutherland-Hodgman su X.
Nota: i nodi 0xB000 non sono valutati, come nel pilota (nei file AEC le
matrici oggetto sono gia' le trasformazioni mondo).
"""
import struct
from pathlib import Path


def _chunks(data, start, end):
    i = start
    while i + 6 <= end:
        cid, ln = struct.unpack_from("<HI", data, i)
        if ln < 6:
            break
        yield cid, i + 6, min(i + ln, end)
        i += ln


def parse_3ds(path):
    """Restituisce {objects: [{name, verts, faces, mat}], master_scale}."""
    data = Path(path).read_bytes()
    objects = []
    master_scale = 1.0
    for cid, s, e in _chunks(data, 0, len(data)):
        if cid == 0x0100 and e - s >= 4:
            master_scale = struct.unpack_from("<f", data, s)[0] or 1.0
        if cid != 0x4D4D:
            continue
        for cid2, s2, e2 in _chunks(data, s, e):
            if cid2 == 0x0100 and e2 - s2 >= 4:
                master_scale = struct.unpack_from("<f", data, s2)[0] or 1.0
            if cid2 != 0x3D3D:
                continue
            for cid3, s3, e3 in _chunks(data, s2, e2):
                if cid3 != 0x4000:
                    continue
                nul = data.index(b"\x00", s3)
                name = data[s3:nul].decode("utf-8", "ignore")
                verts = faces = mat = None
                for cid4, s4, e4 in _chunks(data, nul + 1, e3):
                    if cid4 != 0x4100:
                        continue
                    for cid5, s5, e5 in _chunks(data, s4, e4):
                        if cid5 == 0x4110:
                            n = struct.unpack_from("<H", data, s5)[0]
                            verts = [struct.unpack_from("<3f", data, s5 + 2 + 12 * k) for k in range(n)]
                        elif cid5 == 0x4120:
                            n = struct.unpack_from("<H", data, s5)[0]
                            faces = [struct.unpack_from("<3H", data, s5 + 2 + 8 * k) for k in range(n)]
                        elif cid5 == 0x4160:
                            mat = struct.unpack_from("<12f", data, s5)
                objects.append({"name": name, "verts": verts or [], "faces": faces or [], "mat": mat})
    return {"objects": objects, "master_scale": master_scale}


def world_verts(obj, master_scale=1.0):
    verts, m = obj["verts"], obj["mat"]
    if not m:
        return [(x * master_scale, y * master_scale, z * master_scale) for (x, y, z) in verts]
    return [(
        (m[0] * x + m[3] * y + m[6] * z + m[9]) * master_scale,
        (m[1] * x + m[4] * y + m[7] * z + m[10]) * master_scale,
        (m[2] * x + m[5] * y + m[8] * z + m[11]) * master_scale,
    ) for (x, y, z) in verts]


def bbox(verts):
    xs = [p[0] for p in verts]
    ys = [p[1] for p in verts]
    zs = [p[2] for p in verts]
    return {
        "min": (min(xs), min(ys), min(zs)),
        "max": (max(xs), max(ys), max(zs)),
        "size": (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)),
    }


def clip_axis(poly, axis, lo, hi):
    """Sutherland-Hodgman su un asse (0=x, 1=y, 2=z): tiene lo <= v <= hi."""
    def clip(poly, keep_le, bound):
        out = []
        for a, b in zip(poly, poly[1:] + poly[:1]):
            a_in = a[axis] <= bound if keep_le else a[axis] >= bound
            b_in = b[axis] <= bound if keep_le else b[axis] >= bound
            if a_in:
                out.append(a)
            if a_in != b_in:
                t = (bound - a[axis]) / (b[axis] - a[axis])
                out.append(tuple(a[i] + t * (b[i] - a[i]) for i in range(3)))
        return out

    poly = clip(poly, False, lo)
    return clip(poly, True, hi) if poly else poly


def clip_x(poly, lo, hi):
    return clip_axis(poly, 0, lo, hi)


def triangulate(poly):
    return [(poly[0], poly[k], poly[k + 1]) for k in range(1, len(poly) - 1)] if len(poly) >= 3 else []


def components(verts, faces):
    """Componenti connesse (union-find sulle facce): indici vertici per gruppo."""
    parent = list(range(len(verts)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for f in faces:
        for i in f[1:]:
            ra, rb = find(f[0]), find(i)
            if ra != rb:
                parent[ra] = rb
    groups = {}
    for i in range(len(verts)):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())
