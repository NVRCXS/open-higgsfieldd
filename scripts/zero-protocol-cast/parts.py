"""Pieces of a character: cut from the body or a garment, coloured, given a
place in the texture atlas, and joined into one skinned mesh."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

RNG = np.random.default_rng(7)


def triangles(faces):
    out = []
    for _, c in faces:
        out += [(c[0], c[i], c[i + 1]) for i in range(1, len(c) - 1)]
    return out


def vertex_normals(v, tris):
    n = np.zeros_like(v)
    t = np.array([[c[0] for c in f] for f in tris])
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def neighbours(count, tris):
    e = np.array([[f[a][0], f[b][0]] for f in tris for a, b in ((0, 1), (1, 2), (2, 0))])
    return np.unique(np.concatenate([e, e[:, ::-1]]), axis=0)


def relax(v, edges, rounds, amount=0.5, fixed=None):
    v = v.copy()
    deg = np.bincount(edges[:, 0], minlength=len(v)).astype(float)
    for _ in range(rounds):
        acc = np.zeros_like(v)
        np.add.at(acc, edges[:, 0], v[edges[:, 1]])
        mean = np.where(deg[:, None] > 0, acc / np.maximum(deg, 1)[:, None], v)
        nv = v + (mean - v) * amount
        if fixed is not None:
            nv[fixed] = v[fixed]
        v = nv
    return v


class Part:
    def __init__(self, v, vt, tris, weights, albedo, normal=None, size=512, rough=0.8, glow=0.0, kind=0, crop=True, normals=None, looks=(), shut=None):
        used = sorted({c for f in tris for c in f})
        index = {c: i for i, c in enumerate(used)}
        n = vertex_normals(v, tris) if normals is None else normals
        vi = np.array([c[0] for c in used])
        self.v, self.n, self.w = v[vi], n[vi], weights[vi]
        self.looks = np.stack([a[vi] - v[vi] for a in looks], 1) if len(looks) else np.zeros((len(vi), 3, 3))
        # How far each point goes as the hand closes, and how its normal turns.
        self.shut = np.zeros((len(vi), 6))
        if shut is not None:
            self.shut = np.concatenate([shut[vi], vertex_normals(v + shut, tris)[vi] - self.n], 1)
        self.uv = vt[np.array([c[1] for c in used])].copy()
        self.uv[:, 1] = 1 - self.uv[:, 1]
        self.t = np.array([[index[c] for c in f] for f in tris])
        self.albedo = albedo.convert("RGBA")
        self.normal = (normal or Image.new("RGB", (8, 8), (128, 128, 255))).convert("RGB")
        self.rough, self.glow, self.kind = rough, glow, kind
        if crop:
            lo, hi = np.clip(self.uv.min(0) - 0.004, 0, 1), np.clip(self.uv.max(0) + 0.004, 0, 1)
            self.albedo, self.normal = cut(self.albedo, lo, hi), cut(self.normal, lo, hi)
            self.uv = (self.uv - lo) / (hi - lo)
        w, h = self.albedo.size
        k = size / max(w, h)
        self.size = (max(8, round(w * k)), max(8, round(h * k)))


def cut(img, lo, hi):
    w, h = img.size
    return img.crop((int(lo[0] * w), int(lo[1] * h), max(int(lo[0] * w) + 1, int(np.ceil(hi[0] * w))), max(int(lo[1] * h) + 1, int(np.ceil(hi[1] * h)))))


# ---------- colour ----------

def spread(img, mask):
    """Continues an island's colour past its edge, so neither a gap in the
    source nor a mip level can show through as a seam."""
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    known = np.asarray(mask).astype(np.float32)[..., None] / 255
    known = (known > 0.5).astype(np.float32)
    out, have = a * known, known
    for r in (2, 6, 18):
        layers = [np.asarray(Image.fromarray(np.clip(out[..., k], 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) for k in range(3)]
        reach = np.asarray(Image.fromarray((have[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32)[..., None] / 255
        fill = np.dstack(layers) / np.maximum(reach, 1e-3)
        new = (have < 0.5) & (reach > 0.02)
        out = np.where(new, fill, out)
        have = np.where(new, 1, have)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def tint(img, color, contrast=1.0, gain=1.0, keep=0.0, box=None):
    """Dyes a photographed cloth: its folds and wear stay, its colour goes."""
    a = np.asarray(img.convert("RGBA")).astype(float) / 255
    luma = a[..., :3] @ [0.3, 0.59, 0.11]
    solid = (a[..., 3] > 0.5) & (luma > 0.03)
    if box is not None:  # judge the shade by the cloth in question, not its neighbours
        h, wd = luma.shape
        window = np.zeros_like(solid)
        window[int(box[1] * h):int(box[3] * h) + 1, int(box[0] * wd):int(box[2] * wd) + 1] = True
        solid &= window
    mid = np.median(luma[solid]) if solid.any() else 0.5
    shade = np.clip((luma / max(mid, 0.02)) ** contrast * gain, 0.12, 2.6)[..., None]
    c = np.array([(color >> 16) & 255, (color >> 8) & 255, color & 255]) / 255
    rgb = np.clip(shade * c, 0, 1) * (1 - keep) + a[..., :3] * keep
    return Image.fromarray((np.dstack([rgb, a[..., 3]]) * 255).astype(np.uint8), "RGBA")


def relief(img, strength=2.0, blur=1.0):
    """A normal map read off the shading of a photograph."""
    g = np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(blur))).astype(float) / 255
    broad = np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(24))).astype(float) / 255
    h = g - broad
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength * 8
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength * 8
    n = np.dstack([-dx, dy, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), "RGB")


def noise(w, h, scale, octaves=4):
    out = np.zeros((h, w))
    amp, total = 1.0, 0.0
    for o in range(octaves):
        k = max(2, int(scale * 2 ** o))
        cell = Image.fromarray((RNG.random((k, k)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += np.asarray(cell).astype(float) / 255 * amp
        total += amp
        amp *= 0.5
    return out / total


def fabric(w, h, color, weave=3, wear=0.25, blotch=0.35):
    """Woven synthetic with dirt and rubbed edges, and its normal map."""
    y, x = np.mgrid[0:h, 0:w]
    grid = ((x // weave + y // weave) % 2) * 0.10 + RNG.random((h, w)) * 0.07
    shade = 0.82 + grid + (noise(w, h, 4) - 0.5) * blotch * 2 + np.clip(noise(w, h, 26, 2) - 0.62, 0, 1) * wear * 3
    c = np.array([(color >> 16) & 255, (color >> 8) & 255, color & 255])
    img = Image.fromarray(np.clip(shade[..., None] * c, 0, 255).astype(np.uint8), "RGB")
    return img, relief(img, 0.7, 0.4)


def painted(w, h, color, chips=0.5):
    """Coated metal or composite: smooth, scuffed, scratched to bare."""
    shade = 0.92 + (noise(w, h, 3) - 0.5) * 0.35 + RNG.random((h, w)) * 0.03
    c = np.array([(color >> 16) & 255, (color >> 8) & 255, color & 255])
    img = Image.fromarray(np.clip(shade[..., None] * c, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img, "RGBA")
    for _ in range(int(90 * chips * w * h / 262144)):
        x, y = RNG.random(2) * (w, h)
        a, length = RNG.random() * 6.3, 4 + RNG.random() ** 3 * 46
        tone = 190 if RNG.random() > 0.35 else 10
        d.line((x, y, x + np.cos(a) * length, y + np.sin(a) * length), fill=(tone, tone, int(tone * 0.96), int(30 + RNG.random() * 70)), width=1)
    return img, relief(img, 0.35, 0.6)


# ---------- moulded gear ----------

def shell(v, faces, weights, choose, lift, smooth, uv, albedo, normal, size, rough, thick=0.008, glow=0.0, kind=0, settle=2):
    """Lifts a patch of surface off the body, smooths it into a hard form and
    turns its edge under, so gear sits on the person instead of floating."""
    tris = [f for f in triangles(faces) if choose(v[[c[0] for c in f]].mean(0))]
    ids = sorted({c[0] for f in tris for c in f})
    m = {i: k for k, i in enumerate(ids)}
    tris = [tuple((m[c[0]], m[c[0]]) for c in f) for f in tris]
    p, w = v[ids], weights[ids]
    edges = neighbours(len(p), tris)
    n = vertex_normals(p, tris)
    for _ in range(4):
        n = relax(n, edges, 3)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    base = relax(p, edges, smooth)
    # Smoothing shrinks; push back out so nothing beneath pokes through.
    out = base + n * lift
    gap = ((out - p) * n).sum(1)
    out += n * np.clip(lift * 0.75 - gap, 0, None)[:, None]
    out = relax(out, edges, settle)
    count = {}
    for f in tris:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            e = (f[a][0], f[b][0])
            count[tuple(sorted(e))] = count.get(tuple(sorted(e)), 0) + 1
    rim = [(f[a][0], f[b][0]) for f in tris for a, b in ((0, 1), (1, 2), (2, 0)) if count[tuple(sorted((f[a][0], f[b][0])))] == 1]
    ring = sorted({i for e in rim for i in e})
    # Even the cut edge, which otherwise follows the mesh in steps.
    along = np.array(rim + [(b, a) for a, b in rim])
    if len(along):
        out[ring] = relax(out, along, 14)[ring]
    under = {i: len(out) + k for k, i in enumerate(ring)}
    out = np.concatenate([out, out[ring] - n[ring] * (lift + thick)])
    w = np.concatenate([w, w[ring]])
    for a, b in rim:
        tris.append(((b, b), (a, a), (under[a], under[a])))
        tris.append(((b, b), (under[a], under[a]), (under[b], under[b])))
    coords = np.array([uv(q) for q in out])
    return Part(out, coords, tris, w, albedo, normal, size, rough, glow, kind, crop=False)


def rounded(center, half, power=5.0, seg=10):
    """A soft-cornered block, for pouches, rails and clasps."""
    vs, vts, tris = [], [], []
    for i in range(seg + 1):
        a = np.pi * (i / seg - 0.5)
        for j in range(2 * seg + 1):
            b = 2 * np.pi * j / (2 * seg)
            d = np.array([np.cos(a) * np.sin(b), np.sin(a), np.cos(a) * np.cos(b)])
            d /= (np.abs(d) ** power).sum() ** (1 / power)
            vs.append(np.array(center) + d * half)
            vts.append([j / (2 * seg), i / seg])
    W = 2 * seg + 1
    for i in range(seg):
        for j in range(2 * seg):
            q = i * W + j
            for f in ((q, q + 1, q + W + 1), (q, q + W + 1, q + W)):
                tris.append(tuple((k, k) for k in f))
    return np.array(vs), np.array(vts), tris


# ---------- assembly ----------

def islands(part):
    """Breaks a part into its separate cut-outs, so the atlas carries only cloth
    and skin that is actually worn. Texel density is unchanged."""
    p = np.arange(len(part.v))

    def find(a):
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a

    # Corners that share a place in the texture belong together.
    seen = {}
    for i, q in enumerate(np.round(part.uv * 4096).astype(int)):
        k = (int(q[0]), int(q[1]))
        if k in seen:
            p[find(i)] = find(seen[k])
        seen[k] = i
    for a, b, c in part.t:
        p[find(a)] = find(b)
        p[find(b)] = find(c)
    root = np.array([find(i) for i in range(len(p))])
    out = []
    w, h = part.albedo.size
    kx, ky = part.size[0] / w, part.size[1] / h
    for r in np.unique(root[part.t[:, 0]]):
        t = part.t[root[part.t[:, 0]] == r]
        ids, local = np.unique(t, return_inverse=True)
        uv = part.uv[ids]
        # Whole pixels, with a margin, so the crop and the coordinates agree.
        x0, y0 = np.floor(uv.min(0) * (w, h) - 2).clip(0)
        x1, y1 = np.minimum(np.ceil(uv.max(0) * (w, h) + 2), (w, h))
        q = object.__new__(Part)
        q.v, q.n, q.w, q.t = part.v[ids], part.n[ids], part.w[ids], local.reshape(-1, 3)
        q.looks, q.shut = part.looks[ids], part.shut[ids]
        q.uv = (uv * (w, h) - (x0, y0)) / (x1 - x0, y1 - y0)
        box = (int(x0), int(y0), int(x1), int(y1))
        nw, nh = part.normal.size
        q.albedo = part.albedo.crop(box)
        q.normal = part.normal.crop(tuple(int(round(a)) for a in (x0 * nw / w, y0 * nh / h, x1 * nw / w, y1 * nh / h)))
        q.rough, q.glow, q.kind = part.rough, part.glow, part.kind
        q.size = (max(6, round((x1 - x0) * kx)), max(6, round((y1 - y0) * ky)))
        tone = np.asarray(q.albedo.convert("RGB").resize((8, 8))).reshape(-1, 3).mean(0)
        if q.kind == 3 and tone[0] > tone[1] * 2.1:  # inside of the mouth: rarely seen
            q.size = (max(6, q.size[0] // 5), max(6, q.size[1] // 5))
        out.append(q)
    return out


def pack(parts, side):
    """Shelf packing, tallest first; everything shrinks together until it fits."""
    k = 1.7
    while True:
        boxes, x, y, row, ok = {}, 0, 0, 0, True
        for p in sorted(parts, key=lambda q: -q.size[1]):
            w, h = max(8, int(p.size[0] * k)), max(8, int(p.size[1] * k))
            if x + w + 4 > side:
                x, y, row = 0, y + row, 0
            if w + 4 > side or y + h + 4 > side:
                ok = False
                break
            boxes[id(p)] = (x + 2, y + 2, w, h)
            x, row = x + w + 4, max(row, h + 4)
        if ok:
            break
        k *= 0.97
    albedo = Image.new("RGBA", (side, side), (20, 20, 20, 255))
    normal = Image.new("RGB", (side, side), (128, 128, 255))
    for p in parts:
        x, y, w, h = boxes[id(p)]
        a, n = p.albedo.resize((w, h), Image.LANCZOS), p.normal.resize((w, h), Image.LANCZOS)
        # Bleed two pixels outward so mip levels never pull in a neighbour.
        albedo.paste(a.resize((w + 4, h + 4)), (x - 2, y - 2))
        normal.paste(n.resize((w + 4, h + 4)), (x - 2, y - 2))
        albedo.paste(a, (x, y))
        normal.paste(n, (x, y))
        p.uv = (np.clip(p.uv, 0, 1) * (w - 1, h - 1) + (x + 0.5, y + 0.5)) / side
    return albedo, normal, k


def join(parts):
    v, n, uv, w, t, extra, looks, shut, base = [], [], [], [], [], [], [], [], 0
    for p in parts:
        v.append(p.v); n.append(p.n); uv.append(p.uv); w.append(p.w); t.append(p.t + base)
        extra.append(np.tile([p.rough, p.glow, p.kind], (len(p.v), 1)))
        looks.append(p.looks)
        shut.append(p.shut)
        base += len(p.v)
    shut = np.concatenate(shut)
    return [np.concatenate(a) for a in (v, n, uv, w, t, extra, looks)] + [shut[:, :3], shut[:, 3:]]


def creases(v, n, t, cell=0.008, rays=48, steps=13):
    """How open each point is to the light, 0 to 1: under a lapel, behind a
    belt and between fingers it is not. Marched through a grid of the surface."""
    lo = v.min(0) - 0.15
    dims = np.ceil((v.max(0) + 0.15 - lo) / cell).astype(int)
    solid = np.zeros(dims, bool)
    for a, b in ((i, k) for i in range(5) for k in range(5 - i)):
        p = v[t[:, 0]] + (v[t[:, 1]] - v[t[:, 0]]) * a / 4 + (v[t[:, 2]] - v[t[:, 0]]) * b / 4
        solid[tuple(((p - lo) / cell).astype(int).T)] = True
    k = np.arange(rays) + 0.5
    z = 1 - 2 * k / rays
    a = k * 2.39996
    way = np.stack([np.cos(a) * np.sqrt(1 - z * z), np.sin(a) * np.sqrt(1 - z * z), z], 1)
    out, total = np.zeros(len(v)), np.zeros(len(v))
    for d in way:
        face = np.clip(n @ d, 0, None)
        clear = np.ones(len(v))
        for s in range(steps):
            p = v + n * cell * 1.9 + d * cell * (1.2 + s * 1.15)
            clear[solid[tuple(((p - lo) / cell).astype(int).T)] & (clear == 1)] = s / steps * 0.7
        out += clear * face
        total += face
    return np.clip(out / np.maximum(total, 1e-6), 0, 1) ** 1.2
