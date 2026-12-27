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
from parts import Part, fabric, islands, join, pack, relief, spread, tint, triangles

SOURCE, ASSETS, OUT = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
ONLY = sys.argv[4:]
base = Base(SOURCE, ASSETS)
HEIGHT = 1.82

BONES = ["hips", "spine", "chest", "neck", "head", "clavL", "armL", "foreL", "handL", "fingL", "tipL", "thumbL", "clavR", "armR", "foreR", "handR", "fingR", "tipR", "thumbR",
         "thighL", "shinL", "footL", "toeL", "thighR", "shinR", "footR", "toeR", "coatBL", "coatBR", "coatFL", "coatFR"]
B = {n: i for i, n in enumerate(BONES)}
PARENT = {"hips": None, "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck"}
for s in "LR":
    PARENT.update({f"clav{s}": "chest", f"arm{s}": f"clav{s}", f"fore{s}": f"arm{s}", f"hand{s}": f"fore{s}", f"fing{s}": f"hand{s}", f"tip{s}": f"fing{s}", f"thumb{s}": f"hand{s}",
                   f"thigh{s}": "hips", f"shin{s}": f"thigh{s}", f"foot{s}": f"shin{s}", f"toe{s}": f"foot{s}", f"coatB{s}": "hips", f"coatF{s}": "hips"})


def owner(name):
    s = "R" if name.endswith(".R") else "L"
    n = name[:-2] if name[-2:] in (".L", ".R") else name
    rules = [(r"root|pelvis", "hips"), (r"spine0[45]", "spine"), (r"spine0[123]|breast", "chest"), (r"neck", "neck"), (r"clavicle|shoulder", "clav" + s), (r"upperarm", "arm" + s),
             (r"lowerarm", "fore" + s), (r"finger1-", "thumb" + s), (r"finger\d-1", "fing" + s), (r"finger\d-[23]", "tip" + s), (r"wrist|metacarpal", "hand" + s),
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


class Person:
    def __init__(self, shape):
        v = base.morph(shape)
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
            self.at.update({f"clav{s}": q("clavicle"), f"arm{s}": q("upperarm01"), f"fore{s}": q("lowerarm01"), f"hand{s}": q("wrist"), f"fing{s}": q("finger3-1"), f"tip{s}": q("finger3-2"),
                            f"thumb{s}": q("finger1-1"), f"thigh{s}": q("upperleg01"), f"shin{s}": q("lowerleg01"), f"foot{s}": q("foot"), f"toe{s}": q("toe3-1")})
            x = 0.1 if s == "L" else -0.1
            self.at[f"coatB{s}"] = np.array([x, 1.03, -0.07])
            self.at[f"coatF{s}"] = np.array([x * 1.2, 1.03, 0.08])
        self.tip = {s: j(f"finger3-3.{s}", "tail") for s in "LR"}

    def place(self, p):
        return (p - [0, self.floor, 0]) * self.k

    def garment(self, folder, hide=True):
        g = Garment(ASSETS / folder)
        if hide:
            self.hidden |= g.hidden
        return g, self.place(g.fit(self.raw)), g.skin(WEIGHTS)

    def add(self, part):
        self.parts.append(part)

    def skin(self, albedo, face=900, hands=300, glove=None, rough=0.52):
        """Only what shows: the head and neck, and the hands."""
        faces = [f for f in self.body if not all(c[0] in self.hidden for c in f[1]) and not self.covered(self.v[[c[0] for c in f[1]]].mean(0))]
        neck = self.at["chest"][1] + 0.1
        head = [f for f in faces if self.v[[c[0] for c in f[1]]].mean(0)[1] > neck and abs(self.v[f[1][0][0]][0]) < 0.2]
        albedo = spread(albedo, self.footprint([f for f in self.body if self.v[f[1][0][0]][1] > neck and abs(self.v[f[1][0][0]][0]) < 0.2] + [f for f in self.body if WEIGHTS[f[1][0][0]][[B[n] for n in ("handL", "handR", "fingL", "fingR", "tipL", "tipR", "thumbL", "thumbR", "foreL", "foreR")]].sum() > 0.4], albedo.size))
        pores = relief(albedo, 1.3, 1.2)
        self.add(Part(self.v, base.vt, triangles(head), WEIGHTS, albedo, pores, face, rough, kind=3))
        for s, x in (("L", 1), ("R", -1)):
            hand = [f for f in faces if WEIGHTS[[c[0] for c in f[1]]][:, [B[f"{b}{s}"] for b in ("hand", "fing", "tip", "thumb")]].sum(1).mean() > 0.2 or
                    (WEIGHTS[[c[0] for c in f[1]]][:, B[f"fore{s}"]].mean() > 0.5 and self.along(s, self.v[[c[0] for c in f[1]]].mean(0)) > 0.82)]
            if glove is None:
                self.add(Part(self.v, base.vt, triangles(hand), WEIGHTS, albedo, pores, hands, rough, kind=3))
            else:
                n = relax_normals(self.v, triangles(self.body))
                leather, bumps = fabric(256, 256, glove, 2, 0.4, 0.4)
                self.add(Part(self.v + n * 0.0022, base.vt * 1.0, triangles(hand), WEIGHTS, cloth_over(leather, (2048, 2048)), cloth_over(bumps, (2048, 2048), "RGB"), hands, 0.55, kind=1))

    def footprint(self, faces, size):
        mask = Image.new("L", size)
        d = ImageDraw.Draw(mask)
        for _, c in faces:
            d.polygon([(base.vt[k[1]][0] * size[0], (1 - base.vt[k[1]][1]) * size[1]) for k in c], fill=255)
        return mask.filter(ImageFilter.MinFilter(5))

    def shade_skin(self, albedo, where, color, soft=9, strength=0.93):
        """Paints a region of the body straight into its own texture."""
        w, h = albedo.size
        mask = Image.new("L", (w, h))
        d = ImageDraw.Draw(mask)
        for f in triangles(self.body):
            if where(self.v[[c[0] for c in f]].mean(0)):
                d.polygon([(base.vt[c[1]][0] * w, (1 - base.vt[c[1]][1]) * h) for c in f], fill=int(255 * strength))
        return Image.composite(tint(albedo, color, 1.6), albedo, mask.filter(ImageFilter.GaussianBlur(soft)))

    def along(self, s, p):
        a, b = self.at[f"fore{s}"], self.at[f"hand{s}"]
        return float((p - a) @ (b - a) / ((b - a) @ (b - a)))

    def eyes(self, iris=None):
        g, v, w = self.garment("eyes/low-poly", hide=False)
        img = picture("eyes/materials/brown_eye.png")
        if iris:
            img = iris(img)
        self.add(Part(v, g.vt, triangles(g.faces), only(w, "head"), img, None, 160, 0.06, kind=6))

    def cards(self, folder, color=None, size=256, rough=0.6, paint=None, contrast=1.0, normal=None):
        g, v, w = self.garment(folder, hide=False)
        img = picture(f"{folder}/*.png" if normal is None else f"{folder}/*diffuse.png")
        if color is not None:
            img = tint(img, color, contrast)
        if paint:
            img = paint(img)
        self.add(Part(v, g.vt, triangles(g.faces), only(w, "head"), img, relief(img, 1.6, 0.8) if normal is None else normal, size, rough, kind=4))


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
    v, n, uv, w, t, extra = join(pieces)
    # Four strongest bones each.
    order = np.argsort(-w, axis=1)[:, :4]
    top = np.take_along_axis(w, order, 1)
    top /= np.maximum(top.sum(1, keepdims=True), 1e-9)
    OUT.mkdir(parents=True, exist_ok=True)
    np.savez(OUT / f"{name}.npz", v=v, n=n, uv=uv, t=t, bones=order, weights=top, extra=extra)
    raw = {"v": v.astype("<f4"), "n": n.astype("<f4"), "uv": uv.astype("<f4"), "t": t.astype("<u4"), "bones": order.astype("u1"), "weights": np.round(top * 255).astype("u1"), "extra": extra.astype("<f4")}
    with open(OUT / f"{name}.raw", "wb") as f:
        head = {}
        for key, a in raw.items():
            head[key] = [f.tell(), int(a.size)]
            f.write(a.tobytes())
    json.dump({"layout": head, "bones": BONES, "parent": PARENT, "at": {b: [round(float(x), 5) for x in person.at[b]] for b in BONES}, "fingertip": {s: [round(float(x), 5) for x in person.tip[s]] for s in "LR"}},
              open(OUT / f"{name}.json", "w"))
    albedo.save(OUT / f"{name}.albedo.webp", quality=88, alpha_quality=90, method=6)
    normal.save(OUT / f"{name}.normal.webp", quality=84, method=6)
    print(f"{name}: {len(v)} vertices, {len(t)} triangles, atlas scale {k:.2f}, "
          f"{(OUT / f'{name}.albedo.webp').stat().st_size // 1024} + {(OUT / f'{name}.normal.webp').stat().st_size // 1024} KB")
