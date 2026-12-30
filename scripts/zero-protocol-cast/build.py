"""Builds the Zero Protocol cast from MakeHuman's CC0 people and clothes.

    python build.py <makehuman checkout> <unzipped system assets> <out folder>

Five original characters: sculpted from shape targets, dressed in recoloured
garments and moulded gear, bound to the game's own skeleton. simplify.mjs then
adds the lighter versions and writes the final files."""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from mh import Base, Garment
from parts import Part, creases, fabric, islands, join, noise, pack, relief, spread, tint, triangles

SOURCE, ASSETS, OUT = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
ONLY = sys.argv[4:]
base = Base(SOURCE, ASSETS)
HEIGHT = 1.82

BONES = ["hips", "spine", "chest", "neck", "head", "clavL", "armL", "foreL", "handL", "clavR", "armR", "foreR", "handR",
         "thighL", "shinL", "footL", "toeL", "thighR", "shinR", "footR", "toeR", "coatBL", "coatBR", "coatFL", "coatFR",
         "hemBL", "hemBR", "hemFL", "hemFR"]
B = {n: i for i, n in enumerate(BONES)}
PARENT = {"hips": None, "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck"}
for s in "LR":
    PARENT.update({f"clav{s}": "chest", f"arm{s}": f"clav{s}", f"fore{s}": f"arm{s}", f"hand{s}": f"fore{s}",
                   f"thigh{s}": "hips", f"shin{s}": f"thigh{s}", f"foot{s}": f"shin{s}", f"toe{s}": f"foot{s}", f"coatB{s}": "hips", f"coatF{s}": "hips",
                   f"hemB{s}": f"coatB{s}", f"hemF{s}": f"coatF{s}"})


def owner(name):
    s = "R" if name.endswith(".R") else "L"
    n = name[:-2] if name[-2:] in (".L", ".R") else name
    rules = [(r"root|pelvis", "hips"), (r"spine0[45]", "spine"), (r"spine0[123]|breast", "chest"), (r"neck", "neck"), (r"clavicle|shoulder", "clav" + s), (r"upperarm", "arm" + s),
             (r"lowerarm", "fore" + s), (r"finger|wrist|metacarpal", "hand" + s),
             (r"upperleg", "thigh" + s), (r"lowerleg", "shin" + s), (r"foot", "foot" + s), (r"toe", "toe" + s)]
    for pattern, bone in rules:
        if re.match(pattern, n):
            return bone
    return "head"


WEIGHTS = np.zeros((len(base.v), len(BONES)))
for bone, rows in base.weights.items():
    for i, w in rows:
        WEIGHTS[i, B[owner(bone)]] += w
WEIGHTS /= np.maximum(WEIGHTS.sum(1, keepdims=True), 1e-9)

M = "macrodetails/"


def build_shape(race, muscle, weight=0.0, age=0.0, ideal=0.8, height=0.0, **face):
    """Macro targets blend the way MakeHuman blends them: by product of shares."""
    shape = {}
    for r, k in race.items():
        for a, ka in (("young", 1 - age), ("old", age)):
            if ka:
                shape[f"{M}{r}-male-{a}"] = k * ka
    m = {"averagemuscle": 1 - muscle, "maxmuscle": muscle} if muscle >= 0 else {"averagemuscle": 1 + muscle, "minmuscle": -muscle}
    w = {"averageweight": 1 - abs(weight), ("maxweight" if weight > 0 else "minweight"): abs(weight)}
    for a, ka in (("young", 1 - age), ("old", age)):
        for mn, mk in m.items():
            for wn, wk in w.items():
                k = ka * mk * wk
                if k < 1e-4:
                    continue
                shape[f"{M}universal-male-{a}-{mn}-{wn}"] = k
                shape[f"{M}proportions/male-{a}-{mn}-{wn}-idealproportions"] = k * ideal
                if height:
                    shape[f"{M}height/male-{a}-{mn}-{wn}-maxheight"] = k * height
    for name, k in face.items():
        group, _, rest = name.partition("__")
        rest = rest.replace("_", "-")
        if group in ("cheek", "eyes", "ears"):
            for side in "lr":
                shape[f"{group}/{side}-{rest}"] = k
        else:
            shape[f"{group}/{rest}"] = k
    return shape


def picture(path, mode="RGBA"):
    return Image.open(next(iter(sorted(ASSETS.glob(path))))).convert(mode)


def both(name, amount):
    return {f"expression/units/caucasian/{name.replace('*', side)}": amount for side in (("left", "right") if "*" in name else ("",))}


"""What a face can do, richest use first: blink, effort with teeth bared, pain."""
LOOKS = [
    both("eye-*-closure", 1.0),
    {**both("eyebrows-*-down", 1.0), **both("eye-*-slit", 0.45), **both("nose-*-elevation", 0.8), **both("mouth-retraction", 0.55), **both("mouth-depression-retraction", 0.55), **both("mouth-open", 0.3)},
    {**both("eyebrows-*-inner-up", 0.7), **both("eye-*-closure", 0.72), **both("nose-compression", 0.6), **both("mouth-retraction", 0.35), **both("mouth-open", 0.85)},
]


class Person:
    def __init__(self, shape, looks=False):
        v = base.morph(shape)
        self.looks = [base.morph({**shape, **look}) for look in LOOKS] if looks else []
        body = np.unique([c[0] for g, f in base.faces if g == "body" for c in f])
        lo, hi = v[body, 1].min(), v[body, 1].max()
        self.k = HEIGHT / (hi - lo)
        self.raw = v
        self.floor = lo
        self.v = self.place(v)
        self.body = [f for f in base.faces if f[0] == "body"]
        self.hidden = set()
        self.parts = []
        self.covered = lambda q: False
        j = lambda bone, end="head": self.place(base.joint(v, bone, end)[None])[0]
        self.at = {"hips": j("root"), "spine": j("spine04"), "chest": j("spine02"), "neck": j("neck01"), "head": j("neck03")}
        self.at["hips"] = np.array([0, j("upperleg01.L")[1] + 0.02, 0])
        for s in "LR":
            q = lambda b, e="head": j(f"{b}.{s}", e)
            self.at.update({f"clav{s}": q("clavicle"), f"arm{s}": q("upperarm01"), f"fore{s}": q("lowerarm01"), f"hand{s}": q("wrist"),
                            f"thigh{s}": q("upperleg01"), f"shin{s}": q("lowerleg01"), f"foot{s}": q("foot"), f"toe{s}": q("toe3-1")})
            x = 0.1 if s == "L" else -0.1
            self.at[f"coatB{s}"] = np.array([x, 1.03, -0.07])
            self.at[f"coatF{s}"] = np.array([x * 1.2, 1.03, 0.08])
            self.at[f"hemB{s}"] = np.array([x * 1.2, 0.76, -0.1])
            self.at[f"hemF{s}"] = np.array([x * 1.4, 0.76, 0.11])
        # Which way the hand points and where its thumb is, for turning it.
        self.palm = {s: [j(f"finger3-1.{s}"), j(f"finger1-1.{s}")] for s in "LR"}
        self.fist = self.close(j)

    def place(self, p):
        return (p - [0, self.floor, 0]) * self.k

    def garment(self, folder, hide=True):
        g = Garment(ASSETS / folder)
        if hide:
            self.hidden |= g.hidden
        return g, self.place(g.fit(self.raw)), g.skin(WEIGHTS)

    def close(self, joint):
        """The body with both hands made into fists, every joint bent in turn."""
        out = self.v.copy()
        for s in "LR":
            J = {(f, k): joint(f"finger{f}-{k}.{s}") for f in range(1, 6) for k in (1, 2, 3)}
            J.update({(f, 4): joint(f"finger{f}-3.{s}", "tail") for f in range(1, 6)})
            across = J[2, 1] - J[5, 1]
            along = J[3, 2] - J[3, 1]
            palm = np.cross(along, across) * (1 if s == "L" else -1)
            palm /= np.linalg.norm(palm)
            M, bent = {}, {}

            def turn(axis, angle, at):
                x, y, z = axis / np.linalg.norm(axis)
                K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
                R = np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K
                T = np.eye(4)
                T[:3, :3], T[:3, 3] = R, at - R @ at
                return T

            move = lambda T, p: T[:3, :3] @ p + T[:3, 3]
            for f in range(2, 6):
                d = J[f, 2] - J[f, 1]
                d /= np.linalg.norm(d)
                # Closed fingers lie side by side, so first take out the spread.
                flat = d - palm * (d @ palm)
                want = along - palm * (along @ palm)
                a = np.arctan2(np.cross(flat, want) @ palm, flat @ want)
                T = turn(palm, a * 0.92, J[f, 1])
                for k, bend in ((1, 1.38), (2, 1.68), (3, 0.72)):
                    if k == 1:
                        hinge = np.cross(move(T, J[f, 2]) - move(T, J[f, 1]), palm)
                    T = turn(hinge, bend, move(T, J[f, k])) @ T
                    M[f, k] = T
                    bent[f, k] = move(T, J[f, k])
                bent[f, 4] = move(T, J[f, 4])
            # The thumb is led to rest across the first two fingers.
            goal = bent[3, 2] * 0.55 + bent[3, 3] * 0.35 + bent[4, 2] * 0.1 + palm * 0.017
            chain = {1: np.eye(4), 2: np.eye(4), 3: np.eye(4)}
            for _ in range(40):
                for k, share in ((3, 0.5), (2, 0.45), (1, 0.3)):
                    base_at, tip = move(chain[k], J[1, k]), move(chain[3], J[1, 4])
                    a, c = tip - base_at, goal - base_at
                    axis = np.cross(a, c)
                    if np.linalg.norm(axis) < 1e-9:
                        continue
                    T = turn(axis, share * np.arctan2(np.linalg.norm(axis), a @ c), base_at)
                    for q in range(k, 4):
                        chain[q] = T @ chain[q]
            M.update({(1, k): chain[k] for k in chain})
            for (f, k), T in M.items():
                for i, w in base.weights[f"finger{f}-{k}.{s}"]:
                    out[i] += w * (move(T, self.v[i]) - self.v[i])
        return out

    def moved(self, g=None):
        """The same points under each look."""
        return [self.place(r if g is None else g.fit(r)) for r in self.looks]

    def add(self, part):
        self.parts.append(part)

    def skin(self, albedo, face=900, hands=300, glove=None, rough=0.52):
        """Only what shows: the head and neck, and the hands."""
        faces = [f for f in self.body if not all(c[0] in self.hidden for c in f[1]) and not self.covered(self.v[[c[0] for c in f[1]]].mean(0))]
        neck = self.at["chest"][1] + 0.1
        head = [f for f in faces if self.v[[c[0] for c in f[1]]].mean(0)[1] > neck and abs(self.v[f[1][0][0]][0]) < 0.2]
        albedo = spread(albedo, self.footprint([f for f in self.body if self.v[f[1][0][0]][1] > neck and abs(self.v[f[1][0][0]][0]) < 0.2] + [f for f in self.body if WEIGHTS[f[1][0][0]][[B[n] for n in ("handL", "handR", "foreL", "foreR")]].sum() > 0.4], albedo.size))
        pores = relief(albedo, 1.3, 1.2)
        self.add(Part(self.v, base.vt, triangles(head), WEIGHTS, albedo, pores, face, rough, kind=3, looks=self.moved()))
        shut = self.fist - self.v
        for s, x in (("L", 1), ("R", -1)):
            hand = [f for f in faces if WEIGHTS[[c[0] for c in f[1]]][:, [B[f"hand{s}"]]].sum(1).mean() > 0.2 or
                    (WEIGHTS[[c[0] for c in f[1]]][:, B[f"fore{s}"]].mean() > 0.5 and self.along(s, self.v[[c[0] for c in f[1]]].mean(0)) > 0.82)]
            if glove is None:
                self.add(Part(self.v, base.vt, triangles(hand), WEIGHTS, albedo, pores, hands, rough, kind=3, shut=shut))
            else:
                n = relax_normals(self.v, triangles(self.body))
                leather, bumps = fabric(256, 256, glove, 2, 0.4, 0.4)
                self.add(Part(self.v + n * 0.0022, base.vt * 1.0, triangles(hand), WEIGHTS, cloth_over(leather, (2048, 2048)), cloth_over(bumps, (2048, 2048), "RGB"), hands, 0.55, kind=1, shut=shut))

    def footprint(self, faces, size):
        mask = Image.new("L", size)
        d = ImageDraw.Draw(mask)
        for _, c in faces:
            d.polygon([(base.vt[k[1]][0] * size[0], (1 - base.vt[k[1]][1]) * size[1]) for k in c], fill=255)
        return mask.filter(ImageFilter.MinFilter(5))

    def depth(self, v, vt, tris, where, size):
        """`where`, drawn into a texture: metres inside a line, over 3 cm."""
        w, h = size
        mask = Image.new("L", size)
        d = ImageDraw.Draw(mask)
        n = 5
        for f in tris:
            p, q = v[[c[0] for c in f]], vt[[c[1] for c in f]] * [w, -h] + [0, h]
            if max(where(a) for a in p) < -0.03:
                continue
            at = lambda i, k, m: m[0] + (m[1] - m[0]) * i / n + (m[2] - m[0]) * k / n
            for i in range(n):
                for k in range(n - i):
                    for cell in (((i, k), (i + 1, k), (i, k + 1)), ((i + 1, k), (i + 1, k + 1), (i, k + 1))):
                        if max(a + c for a, c in cell) > n:
                            continue
                        deep = where(np.mean([at(a, c, p) for a, c in cell], 0))
                        d.polygon([tuple(at(a, c, q)) for a, c in cell], fill=int(np.clip(128 + deep / 0.03 * 127, 1, 255)))
        return (np.asarray(mask.filter(ImageFilter.GaussianBlur(2))).astype(float) - 128) / 127

    def shade_skin(self, albedo, where, color, strength=0.93):
        """Paints hair stubble into the skin's own texture. `where` says how many
        metres inside the hairline a point is; the edge breaks up into strands."""
        w, h = albedo.size
        strands = noise(w, h, w // 5, 2) * 0.6 + noise(w, h, 60, 2) * 0.4
        k = np.clip((self.depth(self.v, base.vt, triangles(self.body), where, (w, h)) + (strands - 0.5) * 0.7 + 0.12) / 0.8, 0, 1)
        k = k * k * (3 - 2 * k) * strength
        return Image.composite(tint(albedo, color, 1.6), albedo, Image.fromarray((k * 255).astype(np.uint8)))

    def along(self, s, p):
        a, b = self.at[f"fore{s}"], self.at[f"hand{s}"]
        return float((p - a) @ (b - a) / ((b - a) @ (b - a)))

    def eyes(self, iris=None):
        g, v, w = self.garment("eyes/low-poly", hide=False)
        img = picture("eyes/materials/brown_eye.png")
        if iris:
            img = iris(img)
        self.add(Part(v, g.vt, triangles(g.faces), only(w, "head"), img, None, 160, 0.06, kind=6, looks=self.moved(g)))

    def teeth(self):
        g, v, w = self.garment("teeth/teeth_base", hide=False)
        img = picture("teeth/teeth_base/*.png")
        # The front ones, from the front: nothing else is ever seen.
        n, tris = relax_normals(v, triangles(g.faces)), triangles(g.faces)
        front = v[:, 2].max()
        tris = [f for f in tris if all(v[c[0]][2] > front - 0.03 and n[c[0]][2] > 0.1 for c in f)]
        self.add(Part(v, g.vt, tris, only(w, "head"), img, None, 110, 0.75, looks=self.moved(g)))

    def cards(self, folder, color=None, size=256, rough=0.6, paint=None, contrast=1.0, normal=None, fringe=None):
        g, v, w = self.garment(folder, hide=False)
        img = picture(f"{folder}/*.png" if normal is None else f"{folder}/*diffuse.png")
        if color is not None:
            img = tint(img, color, contrast)
        if paint:
            img = paint(img)
        if fringe:
            # Thinned strand by strand towards its front edge, not cut along it.
            a = np.asarray(img).astype(float)
            tone = np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(0.8))).astype(float)
            strand = (tone - np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(7))).astype(float)) / 26
            deep = self.depth(v, g.vt, triangles(g.faces), fringe, img.size)
            a[..., 3] *= np.clip((deep + strand * 0.55 - 0.16) / 0.28, 0, 1)
            img = Image.fromarray(a.astype(np.uint8), "RGBA")
        self.add(Part(v, g.vt, triangles(g.faces), only(w, "head"), img, relief(img, 1.6, 0.8) if normal is None else normal, size, rough, kind=4, looks=self.moved(g)))


def relax_normals(v, tris):
    from parts import vertex_normals
    return vertex_normals(v, tris)


def cloth_over(img, size, mode="RGBA"):
    """Repeats a swatch across a whole texture space."""
    out = Image.new("RGB", size)
    for x in range(0, size[0], img.size[0]):
        for y in range(0, size[1], img.size[1]):
            out.paste(img, (x, y))
    return out.convert(mode)


def only(w, bone):
    out = np.zeros_like(w)
    out[:, B[bone]] = 1
    return out


def components(g):
    """Labels every face by the connected piece of cloth it belongs to."""
    p = list(range(len(g.v0)))

    def find(a):
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a

    for _, c in g.faces:
        for q in c[1:]:
            p[find(q[0])] = find(c[0][0])
    return [find(c[0][0]) for _, c in g.faces]


def ao(img, path):
    shade = np.asarray(picture(path, "L").resize(img.size)).astype(float) / 255
    a = np.asarray(img.convert("RGBA")).astype(float)
    a[..., :3] *= (0.35 + 0.65 * shade)[..., None]
    return Image.fromarray(a.astype(np.uint8), "RGBA")


from cast import CAST  # noqa: E402  (needs everything above)

for name, make in CAST.items():
    if ONLY and name not in ONLY:
        continue
    person, side = make()
    pieces = [q for part in person.parts for q in islands(part)]
    albedo, normal, k = pack(pieces, side)
    v, n, uv, w, t, extra, looks, shut, shut_n = join(pieces)
    extra = np.concatenate([extra, creases(v, n, t)[:, None]], 1)
    # Four strongest bones each.
    order = np.argsort(-w, axis=1)[:, :4]
    top = np.take_along_axis(w, order, 1)
    top /= np.maximum(top.sum(1, keepdims=True), 1e-9)
    OUT.mkdir(parents=True, exist_ok=True)
    np.savez(OUT / f"{name}.npz", v=v, n=n, uv=uv, t=t, bones=order, weights=top, extra=extra)
    raw = {"v": v.astype("<f4"), "n": n.astype("<f4"), "uv": uv.astype("<f4"), "t": t.astype("<u4"), "bones": order.astype("u1"), "weights": np.round(top * 255).astype("u1"), "extra": extra.astype("<f4"), "looks": looks.astype("<f4"), "shut": shut.astype("<f4"), "shutN": shut_n.astype("<f4")}
    with open(OUT / f"{name}.raw", "wb") as f:
        head = {}
        for key, a in raw.items():
            head[key] = [f.tell(), int(a.size)]
            f.write(a.tobytes())
    json.dump({"layout": head, "bones": BONES, "parent": PARENT, "at": {b: [round(float(x), 5) for x in person.at[b]] for b in BONES}, "palm": {s: [[round(float(x), 5) for x in p] for p in person.palm[s]] for s in "LR"}},
              open(OUT / f"{name}.json", "w"))
    albedo.save(OUT / f"{name}.albedo.webp", quality=88, alpha_quality=90, method=6)
    normal.save(OUT / f"{name}.normal.webp", quality=84, method=6)
    print(f"{name}: {len(v)} vertices, {len(t)} triangles, atlas scale {k:.2f}, "
          f"{(OUT / f'{name}.albedo.webp').stat().st_size // 1024} + {(OUT / f'{name}.normal.webp').stat().st_size // 1024} KB")
