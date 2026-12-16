import sys, json, struct, io
import numpy as np
import cv2
import pygltflib
from PIL import Image
from shapely import Polygon, STRtree, constrained_delaunay_triangles, make_valid
from shapely.geometry import MultiPolygon, GeometryCollection

BLOK = 8


def lees_accessor(g, blob, i):
    a = g.accessors[i]
    v = g.bufferViews[a.bufferView]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a.type]
    dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[a.componentType]
    start = (v.byteOffset or 0) + (a.byteOffset or 0)
    stap = v.byteStride or n * np.dtype(dt).itemsize
    if stap == n * np.dtype(dt).itemsize:
        return np.frombuffer(blob, dt, a.count * n, start).reshape(a.count, n).copy()
    rauw = np.frombuffer(blob, np.uint8, stap * a.count, start).reshape(a.count, stap)
    return rauw[:, : n * np.dtype(dt).itemsize].copy().view(dt).reshape(a.count, n)


def labels_uit(pad):
    beeld = np.array(Image.open(pad).convert('RGB'))
    plat = beeld.reshape(-1, 3)
    kleuren, inv = np.unique(plat, axis=0, return_inverse=True)
    return inv.reshape(beeld.shape[:2]).astype(np.int32), [tuple(int(x) for x in k) for k in kleuren]


def schaalkaart(uv, pos, idx, W, H):
    kaart = np.zeros((H, W), np.float32)
    for t in idx:
        q = uv[t] * [W, H]
        a2 = abs((q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1]))
        w = np.linalg.norm(np.cross(pos[t[1]] - pos[t[0]], pos[t[2]] - pos[t[0]]))
        if a2 < 1e-9:
            continue
        cv2.fillPoly(kaart, [np.round(q * 4).astype(np.int32)], float(w / a2), shift=2)
    return kaart


def maak_schoon(L, n, schaal, totaal, sigma, aandeel, rondes=3):
    if sigma > 0:
        velden = np.stack([cv2.GaussianBlur((L == l).astype(np.float32), (0, 0), sigma) for l in range(n)])
        L = velden.argmax(0).astype(np.int32)
    grens = totaal * aandeel
    kern = np.ones((3, 3), np.uint8)
    for _ in range(rondes):
        veranderd = 0
        for l in range(n):
            m = (L == l).astype(np.uint8)
            k, comp, stats, _c = cv2.connectedComponentsWithStats(m, connectivity=8)
            if k <= 1:
                continue
            opp = np.bincount(comp.ravel(), weights=schaal.ravel(), minlength=k)
            for c in range(1, k):
                if opp[c] >= grens or opp[c] == 0:
                    continue
                x, y, w, h, _a = stats[c]
                x0, y0 = max(x - 2, 0), max(y - 2, 0)
                x1, y1 = min(x + w + 2, L.shape[1]), min(y + h + 2, L.shape[0])
                stuk = comp[y0:y1, x0:x1] == c
                rand = cv2.dilate(stuk.astype(np.uint8), kern).astype(bool) & ~stuk
                buren = L[y0:y1, x0:x1][rand]
                buren = buren[buren != l]
                if buren.size == 0:
                    continue
                L[y0:y1, x0:x1][stuk] = np.bincount(buren, minlength=n).argmax()
                veranderd += 1
        if not veranderd:
            break
    return L


def polygonen(L, n, eps, rand):
    uit = []
    for l in range(n):
        m = (L == l).astype(np.uint8)
        if not m.any():
            continue
        cont, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        if hier is None:
            continue
        hier = hier[0]
        for i, c in enumerate(cont):
            if hier[i][3] != -1:
                continue
            buiten = cv2.approxPolyDP(c, eps, True).reshape(-1, 2) + 0.5
            if len(buiten) < 3:
                continue
            gaten = []
            j = hier[i][2]
            while j != -1:
                g = cv2.approxPolyDP(cont[j], eps, True).reshape(-1, 2) + 0.5
                if len(g) >= 3:
                    gaten.append(g)
                j = hier[j][0]
            p = make_valid(Polygon(buiten, gaten)).buffer(rand, join_style='mitre')
            if not p.is_empty:
                uit.append((l, p))
    return uit


def delen(geo):
    if isinstance(geo, Polygon):
        return [geo] if geo.area > 0 else []
    if isinstance(geo, (MultiPolygon, GeometryCollection)):
        return [d for g in geo.geoms for d in delen(g)]
    return []


def bary(q, p):
    m = np.array([[q[0, 0] - q[2, 0], q[1, 0] - q[2, 0]], [q[0, 1] - q[2, 1], q[1, 1] - q[2, 1]]])
    a, b = np.linalg.solve(m, p - q[2])
    return np.array([a, b, 1 - a - b])


def snij(src, kleur, uit, sigma=2.0, aandeel=0.0004, eps=1.0, rand=0.6, minstuk=0.02):
    g = pygltflib.GLTF2().load(src)
    blob = g.binary_blob()
    prim = g.meshes[0].primitives[0]
    pos = lees_accessor(g, blob, prim.attributes.POSITION).astype(np.float64)
    nor = lees_accessor(g, blob, prim.attributes.NORMAL).astype(np.float64)
    uv = lees_accessor(g, blob, prim.attributes.TEXCOORD_0).astype(np.float64)
    idx = lees_accessor(g, blob, prim.indices).reshape(-1, 3).astype(np.int64)

    L, kleuren = labels_uit(kleur)
    n = len(kleuren)
    H, W = L.shape
    schaal = schaalkaart(uv, pos, idx, W, H)
    totaal = float(np.sum([np.linalg.norm(np.cross(pos[t[1]] - pos[t[0]], pos[t[2]] - pos[t[0]])) for t in idx]))
    L = maak_schoon(L, n, schaal, totaal, sigma, aandeel)
    oppervlak = np.bincount(L.ravel(), weights=schaal.ravel(), minlength=n)
    volgorde = list(np.argsort(oppervlak))
    achter = int(volgorde[-1])
    polys = [(l, p) for l, p in polygonen(L, n, eps, rand) if l != achter]
    boom = STRtree([p for _, p in polys])

    sleutel = {}
    vid = np.zeros(len(pos), np.int64)
    for i, p in enumerate(pos):
        vid[i] = sleutel.setdefault(tuple(np.round(p, 7)), len(sleutel))

    def monster(q):
        x = int(np.clip(q[0], 0, W - 1))
        y = int(np.clip(q[1], 0, H - 1))
        return int(L[y, x])

    stukken = []
    for f, t in enumerate(idx):
        q = uv[t] * [W, H]
        T = Polygon(q)
        if not T.is_valid or T.area < 1e-6:
            stukken.append([(monster(q.mean(0)), None)])
            continue
        kand = boom.query(T, predicate='intersects')
        if len(kand) == 0:
            stukken.append([(achter, None)])
            continue
        rest = T
        lijst = []
        for l in volgorde:
            if l == achter:
                continue
            ps = [polys[k][1] for k in kand if polys[k][0] == l]
            if not ps:
                continue
            U = ps[0]
            for p in ps[1:]:
                U = U.union(p)
            stuk = rest.intersection(U)
            if stuk.area < minstuk * T.area and stuk.area < 2.0:
                continue
            lijst.append((int(l), stuk))
            rest = rest.difference(U)
            if rest.area < 1e-9:
                break
        if rest.area > 1e-9:
            lijst.append((achter, rest))
        if len(lijst) == 1:
            stukken.append([(lijst[0][0], None)])
        else:
            stukken.append(lijst)

    def rand_t(q, p):
        for k in range(3):
            a, b = q[k], q[(k + 1) % 3]
            d = b - a
            ll = d @ d
            if ll < 1e-18:
                continue
            s = (p - a) @ d / ll
            if -1e-9 <= s <= 1 + 1e-9 and np.linalg.norm(a + s * d - p) < 1e-6 * max(1.0, np.sqrt(ll)):
                return k, float(np.clip(s, 0, 1))
        return None

    randen = {}

    def rand_sleutel(t, k):
        a, b = vid[t[k]], vid[t[(k + 1) % 3]]
        return (a, b) if a < b else (b, a), a > b

    for f, t in enumerate(idx):
        if stukken[f][0][1] is None:
            continue
        q = uv[t] * [W, H]
        for _l, geo in stukken[f]:
            for d in delen(geo):
                for ring in [d.exterior, *d.interiors]:
                    for p in np.array(ring.coords):
                        r = rand_t(q, p)
                        if r is None:
                            continue
                        k, s = r
                        if s < 1e-6 or s > 1 - 1e-6:
                            continue
                        key, om = rand_sleutel(t, k)
                        randen.setdefault(key, []).append(1 - s if om else s)
    for key in randen:
        ts = sorted(randen[key])
        samen = []
        for s in ts:
            if not samen or s - samen[-1] > 1e-5:
                samen.append(s)
        randen[key] = np.array(samen)

    uit_pos, uit_nor, uit_lab = [], [], []

    def punt3d(t, q, p):
        r = rand_t(q, p)
        if r is not None:
            k, s = r
            if s < 1e-6:
                return pos[t[k]], nor[t[k]]
            if s > 1 - 1e-6:
                return pos[t[(k + 1) % 3]], nor[t[(k + 1) % 3]]
            key, om = rand_sleutel(t, k)
            ts = randen.get(key)
            sc = 1 - s if om else s
            if ts is not None and len(ts):
                sc = ts[np.argmin(np.abs(ts - sc))]
            i0, i1 = (t[(k + 1) % 3], t[k]) if om else (t[k], t[(k + 1) % 3])
            return pos[i0] + sc * (pos[i1] - pos[i0]), nor[i0] + sc * (nor[i1] - nor[i0])
        w = bary(q, p)
        return w @ pos[t], w @ nor[t]

    def op_randen(q, p):
        uit = {}
        for k in range(3):
            a, b = q[k], q[(k + 1) % 3]
            d = b - a
            ll = d @ d
            if ll < 1e-18:
                continue
            s = (p - a) @ d / ll
            if -1e-9 <= s <= 1 + 1e-9 and np.linalg.norm(a + s * d - p) < 1e-6 * max(1.0, np.sqrt(ll)):
                uit[k] = float(np.clip(s, 0, 1))
        return uit

    def extra_op_rand(t, q, a, b):
        ra, rb = op_randen(q, a), op_randen(q, b)
        for k in set(ra) & set(rb):
            key, om = rand_sleutel(t, k)
            ts = randen.get(key)
            if ts is None:
                return []
            sa, sb = ra[k], rb[k]
            lok = 1 - ts if om else ts
            lo, hi = min(sa, sb), max(sa, sb)
            binnen = sorted([s for s in lok if lo + 1e-5 < s < hi - 1e-5], reverse=sa > sb)
            qa, qb = q[k], q[(k + 1) % 3]
            return [qa + s * (qb - qa) for s in binnen]
        return []

    def verdicht(t, q, ring):
        c = np.array(ring.coords)[:-1]
        nieuw = []
        for i in range(len(c)):
            a, b = c[i], c[(i + 1) % len(c)]
            nieuw.append(a)
            nieuw.extend(extra_op_rand(t, q, a, b))
        return nieuw

    def leg(t, q, lab, d, fn):
        d = Polygon(verdicht(t, q, d.exterior), [verdicht(t, q, r) for r in d.interiors])
        if not d.is_valid:
            d = make_valid(d)
        for tri in delen(constrained_delaunay_triangles(d)) if not isinstance(d, (MultiPolygon, GeometryCollection)) else [x for p in delen(d) for x in delen(constrained_delaunay_triangles(p))]:
            hoeken = np.array(tri.exterior.coords)[:3]
            pp = [punt3d(t, q, h) for h in hoeken]
            P = np.array([x[0] for x in pp])
            N = np.array([x[1] for x in pp])
            c = np.cross(P[1] - P[0], P[2] - P[0])
            if np.linalg.norm(c) < 1e-14:
                continue
            if c @ fn < 0:
                P, N = P[::-1], N[::-1]
            uit_pos.extend(P)
            uit_nor.extend(N)
            uit_lab.extend([lab] * 3)

    for f, t in enumerate(idx):
        q = uv[t] * [W, H]
        fn = np.cross(pos[t[1]] - pos[t[0]], pos[t[2]] - pos[t[0]])
        heeft_extra = any(rand_sleutel(t, k)[0] in randen for k in range(3))
        if stukken[f][0][1] is None:
            lab = stukken[f][0][0]
            T = Polygon(q)
            if heeft_extra and T.is_valid and T.area > 1e-6:
                leg(t, q, lab, T, fn)
            else:
                uit_pos.extend(pos[t])
                uit_nor.extend(nor[t])
                uit_lab.extend([lab] * 3)
            continue
        for lab, geo in stukken[f]:
            for d in delen(geo):
                leg(t, q, lab, d, fn)

    P = np.round(np.array(uit_pos), 6).astype(np.float32)
    N = np.array(uit_nor)
    N = (N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)).astype(np.float32)
    lab = np.array(uit_lab)
    UV = np.stack([(lab + 0.5) / n, np.full(len(lab), 0.5)], 1).astype(np.float32)
    schrijf(g, uit, P, N, UV, kleuren)
    return len(idx), len(P) // 3, kleuren


def schrijf(g, uit, P, N, UV, kleuren):
    palet = np.zeros((BLOK, BLOK * len(kleuren), 3), np.uint8)
    for i, k in enumerate(kleuren):
        palet[:, i * BLOK:(i + 1) * BLOK] = k
    buf = io.BytesIO()
    Image.fromarray(palet).save(buf, 'PNG')
    png = buf.getvalue()
    delen_ = [P.tobytes(), N.tobytes(), UV.tobytes(), png]
    views, blob, off = [], b'', 0
    for d in delen_:
        views.append(pygltflib.BufferView(buffer=0, byteOffset=off, byteLength=len(d)))
        pad = (4 - len(d) % 4) % 4
        blob += d + b'\0' * pad
        off += len(d) + pad
    acc = [
        pygltflib.Accessor(bufferView=0, componentType=5126, count=len(P), type='VEC3', min=P.min(0).tolist(), max=P.max(0).tolist()),
        pygltflib.Accessor(bufferView=1, componentType=5126, count=len(N), type='VEC3'),
        pygltflib.Accessor(bufferView=2, componentType=5126, count=len(UV), type='VEC2'),
    ]
    wereld = g.nodes[0]
    nieuw = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=[0])],
        nodes=[
            pygltflib.Node(name=wereld.name, translation=wereld.translation, rotation=wereld.rotation, scale=wereld.scale, matrix=wereld.matrix, children=[1]),
            pygltflib.Node(name='geometry_0', mesh=0),
        ],
        meshes=[pygltflib.Mesh(primitives=[pygltflib.Primitive(attributes=pygltflib.Attributes(POSITION=0, NORMAL=1, TEXCOORD_0=2), material=0)])],
        materials=[pygltflib.Material(name='kleuren', pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(baseColorTexture=pygltflib.TextureInfo(index=0), metallicFactor=0))],
        textures=[pygltflib.Texture(source=0, sampler=0)],
        samplers=[pygltflib.Sampler(magFilter=9728, minFilter=9728)],
        images=[pygltflib.Image(bufferView=3, mimeType='image/png')],
        accessors=acc,
        bufferViews=views,
        buffers=[pygltflib.Buffer(byteLength=len(blob))],
    )
    nieuw.set_binary_blob(blob)
    nieuw.save_binary(uit)


if __name__ == '__main__':
    opties = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
    voor, na, kleuren = snij(sys.argv[1], sys.argv[2], sys.argv[3], **opties)
    print(json.dumps({'voor': voor, 'na': na, 'kleuren': [','.join(map(str, k)) for k in kleuren]}))
