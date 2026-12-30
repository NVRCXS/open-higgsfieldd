"""Who they are. Every face, build and outfit here is our own invention."""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from parts import Part, fabric, noise, painted, relief, rounded, shell, spread, tint, triangles

b = sys.modules["__main__"]


def skin_tone(img, color=(1, 1, 1), stubble=0.0, warmth=0.0):
    a = np.asarray(img.convert("RGB")).astype(float) / 255
    a = np.clip(a ** 1.12 * np.array(color), 0, 1)
    return Image.fromarray((a * 255).astype(np.uint8), "RGB").convert("RGBA")


def split(person, folder, styles, size, rough, normal=None, shade=None, fill=False, cut=None):
    """Dresses a garment piece by piece: `styles` picks a dye for each one."""
    g, v, w = person.garment(folder)
    if cut:
        v = cut(person, v, w)
    img = b.picture(f"{folder}/*diffuse.png")
    if fill:
        a = np.asarray(img.convert("RGB")).astype(int)
        img = spread(img, Image.fromarray(((a.max(2) > 30) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)))
    if shade:
        img = b.ao(img, shade)
    bumps = b.picture(normal, "RGB").resize((2048, 2048)) if normal else relief(img, 1.6, 1.2)
    labels = b.components(g)
    for label in sorted(set(labels), key=labels.index):
        faces = [f for f, l in zip(g.faces, labels) if l == label]
        ids = np.unique([c[0] for _, f in faces for c in f])
        style = styles(v[ids], faces, g, img)
        if style is None:
            continue
        for s in style if isinstance(style, list) else [style]:
            chosen = [f for f in faces if s.get("where", lambda q, uv: True)(v[[c[0] for c in f[1]]].mean(0), g.vt[[c[1] for c in f[1]]].mean(0))]
            if chosen:
                q = np.array([g.vt[c[1]] for f in chosen for c in f[1]])
                box = (q[:, 0].min(), 1 - q[:, 1].max(), q[:, 0].max(), 1 - q[:, 1].min())
                person.add(Part(v, g.vt, triangles(chosen), w, tint(img, s["color"], s.get("contrast", 1.1), s.get("gain", 1), box=box), bumps, s.get("size", size), s.get("rough", rough), kind=s.get("kind", 2)))
    return g, v, w


def tailor(waist=None, sleeve=0.066):
    """Takes a garment in. The patterns are cut loose, and loose cloth held up
    by bones alone balloons at the shoulder and hangs like a barrel."""
    def cut(person, v, w):
        v = v.copy()
        for s in "LR":
            a, f = person.at[f"arm{s}"], person.at[f"fore{s}"]
            axis = (f - a) / np.linalg.norm(f - a)
            mine = w[:, [b.B[f"arm{s}"], b.B[f"clav{s}"]]].sum(1)
            u = (v - a) @ axis
            side = v - a - u[:, None] * axis
            r = np.linalg.norm(side, axis=1)
            fit = np.where(r > sleeve, sleeve + (r - sleeve) * 0.4, r)
            k = np.clip(mine * 1.4 - 0.2, 0, 1) * np.clip((u + 0.05) / 0.06, 0, 1) * np.clip((np.linalg.norm(f - a) - u) / 0.05, 0, 1)
            v += side * (((fit - r) / np.maximum(r, 1e-6)) * k)[:, None]
        if waist:
            top, ease = waist
            body = person.v[(abs(person.v[:, 1] - top) < 0.05) & (abs(person.v[:, 0]) < 0.2)]
            ba, br = np.arctan2(body[:, 0], body[:, 2]), np.hypot(body[:, 0], body[:, 2])
            steps = np.linspace(-np.pi, np.pi, 49)
            near = [np.abs(np.arctan2(np.sin(ba - a), np.cos(ba - a))) < 0.2 for a in steps]
            hug = np.array([br[m].max() if m.any() else np.median(br) for m in near]) + ease
            a, r = np.arctan2(v[:, 0], v[:, 2]), np.hypot(v[:, 0], v[:, 2])
            slack = np.interp(a, steps, hug) + np.clip(abs(v[:, 1] - top) - 0.02, 0, None) * 0.3
            arms = w[:, [i for i, n in enumerate(b.BONES) if n.startswith(("arm", "fore", "hand"))]].sum(1)
            k = np.where((r > slack) & (v[:, 1] > top - 0.12) & (v[:, 1] < top + 0.3) & (arms < 0.3), slack / np.maximum(r, 1e-6), 1)
            v[:, 0] *= k
            v[:, 2] *= k
        return v
    return cut


# ---------- gear moulded to the body ----------

def boots(person, color, size=230):
    split(person, "clothes/shoes03", lambda p, f, g, i: {"color": color, "contrast": 1.0, "gain": 1.3, "kind": 1}, size, 0.42)


def torso(q):
    return 1.06 < q[1] < 1.52 and abs(q[0]) < 0.19


def vest(person, surface, color, trim, size=520, lift=0.026, pouches=True):
    """Plate carrier: shaped by the shirt it is worn over."""
    v, faces, w = surface
    chest = person.at["chest"]
    W = H = 512
    img, _ = fabric(W, H, color, 3, 0.3, 0.3)
    d = ImageDraw.Draw(img, "RGBA")
    dark, light = (0, 0, 0, 120), (255, 255, 255, 26)
    for y in range(250, 512, 34):  # webbing rows
        d.rectangle((0, y, W, y + 17), fill=(0, 0, 0, 52))
        d.line((0, y, W, y), fill=light, width=1)
        for x in range(0, W, 30):
            d.line((x, y, x, y + 17), fill=dark, width=2)
    d.rectangle((0, 90, 214, 226), outline=dark, width=4)  # front panel
    d.rectangle((8, 98, 206, 218), outline=light, width=1)
    for y in (236, 506):
        d.line((0, y, W, y), fill=dark, width=3)
    d.rectangle((18, 122, 92, 134), fill=tuple(int(trim >> s & 255) for s in (16, 8, 0)) + (255,))
    bumps = relief(img, 2.4, 0.8)

    def uv(q):
        a = abs(np.arctan2(q[0], q[2] - chest[2] + 0.02)) / np.pi
        return [a, np.clip((q[1] - 1.04) / 0.52, 0, 1)]

    def where(q):
        side = abs(q[0])
        top = 1.5 if side < 0.125 else 1.33
        if q[1] > 1.40 and side < 0.075 and q[2] > chest[2]:
            return False
        return 1.075 < q[1] < top and side < 0.172 and not (side > 0.14 and q[1] > 1.36)

    person.add(shell(v, faces, only_torso(w), where, lift, 10, uv, img, bumps, size, 0.78, 0.012, kind=2))
    if not pouches:
        return
    cloth, weave = fabric(128, 128, color, 2, 0.5, 0.4)
    front = v[(abs(v[:, 0]) < 0.12) & (v[:, 1] > 1.08) & (v[:, 1] < 1.2)][:, 2].max() + lift
    for x in (-0.082, 0, 0.082):
        p, t, tr = rounded((x, 1.135, front - abs(x) * 0.28 + 0.008), (0.035, 0.058, 0.017), 6)
        person.add(Part(p, t, tr, rigid(len(p), "spine", "chest"), cloth, weave, 72, 0.8, kind=2, crop=False))
        p, t, tr = rounded((x, 1.182, front - abs(x) * 0.28 + 0.017), (0.036, 0.018, 0.011), 5, 8)
        person.add(Part(p, t, tr, rigid(len(p), "spine", "chest"), cloth, weave, 48, 0.8, kind=2, crop=False))


def only_torso(w):
    out = w.copy()
    arms = [b.B[n] for n in b.BONES if n.startswith(("arm", "fore", "hand"))]
    out[:, b.B["chest"]] += out[:, arms].sum(1)
    out[:, arms] = 0
    return out


def rigid(n, *bones):
    out = np.zeros((n, len(b.BONES)))
    for name in bones:
        out[:, b.B[name]] = 1 / len(bones)
    return out


def head_shell(person, where, lift, smooth, uv, art, bumps, size, rough, thick=0.006, glow=0.0, kind=0, settle=2, bone=None):
    w = b.WEIGHTS if bone is None else b.only(b.WEIGHTS, bone)
    person.add(shell(person.v, person.body, w, where, lift, smooth, uv, art, bumps, size, rough, thick, glow, kind, settle))


def eye_line(person):
    return b.base and person.place(b.base.joint(person.raw, "eye.L")[None])[0]


def balaclava(person, color, size=300, open_top=True):
    e = eye_line(person)
    art, bumps = fabric(384, 384, color, 2, 0.1, 0.35)

    def where(q):
        if q[1] < person.at["neck"][1] - 0.17 or abs(q[0]) > 0.15 or (q[1] < person.at["neck"][1] - 0.05 and abs(q[0]) > 0.1):
            return False
        slot = abs(q[1] - e[1] - 0.002) < 0.017 and q[2] > e[2] - 0.045 and abs(q[0]) < 0.056
        return not slot

    person.covered = lambda q: where(q) and (q[1] > person.at["neck"][1] - 0.1) and not (abs(q[1] - e[1]) < 0.03 and abs(q[0]) < 0.07 and q[2] > e[2] - 0.06)
    head_shell(person, where, 0.0062, 4, wrap(person, 4), art, bumps, size, 0.95, 0.004, kind=5, settle=1)


def wrap(person, turns=1.0, low=None, high=None):
    """Cylindrical coordinates round the head, mirrored so there is no seam."""
    e = eye_line(person)
    lo = person.at["neck"][1] - 0.08 if low is None else low
    hi = e[1] + 0.17 if high is None else high

    def uv(q):
        return [abs(np.arctan2(q[0], q[2] - e[2] + 0.085)) / np.pi, 1 - np.clip((hi - q[1]) / (hi - lo), 0, 1)]
    return uv


def helmet(person, color, trim, size=420, low=False):
    """High-cut combat shell with rails, a front mount and a padded rim."""
    e = eye_line(person)
    art, _ = painted(512, 512, color, 1.0)
    d = ImageDraw.Draw(art, "RGBA")
    d.rectangle((0, 470, 512, 512), fill=(0, 0, 0, 150))
    d.line((0, 466, 512, 466), fill=(255, 255, 255, 40), width=2)
    for x, y in ((60, 250), (250, 330), (330, 180), (430, 300)):
        d.ellipse((x - 9, y - 9, x + 9, y + 9), fill=(0, 0, 0, 130))
        d.ellipse((x - 5, y - 6, x + 4, y + 3), fill=(255, 255, 255, 40))
    d.rectangle((0, 60, 34, 250), fill=(0, 0, 0, 90))
    bumps = relief(art, 1.8, 0.8)

    def where(q):
        back = np.clip((e[2] - 0.06 - q[2]) / 0.12, 0, 1)
        ear = np.exp(-(((q[2] - e[2] + 0.105) / 0.045) ** 2)) * 0.022
        rim = e[1] + 0.022 - back * (0.085 if low else 0.066) + ear * (0 if low else 1)
        return q[1] > rim

    head_shell(person, where, 0.034, 40, wrap(person, 1, e[1] - 0.05, e[1] + 0.19), art, bumps, size, 0.44, 0.02, settle=8, bone="head")
    metal, scratch = painted(96, 96, 0x17181a, 1.5)
    # Nothing on it can float: each fitting is seated on the shell just made.
    crown = person.parts[-1].v
    near = lambda x, y, z: crown[np.argmin(((crown - [x, y, z]) ** 2).sum(1))]
    for s in (-1, 1):
        q = near(s * 0.13, e[1] + 0.05, e[2] - 0.09)
        p, t, tr = rounded(q + [s * 0.001, 0, 0], (0.006, 0.010, 0.046), 6, 8)
        person.add(Part(p, t, tr, rigid(len(p), "head"), metal, scratch, 56, 0.4, crop=False))
    q = near(0, e[1] + 0.085, e[2] + 0.2)
    p, t, tr = rounded(q + [0, 0, 0.003], (0.015, 0.019, 0.007), 6, 8)
    person.add(Part(p, t, tr, rigid(len(p), "head"), metal, scratch, 56, 0.35, crop=False))


def goggles(person, lens, frame=0x101113, size=300):
    """One wide lens in a rubber frame, held by a strap."""
    e = eye_line(person)
    front = lambda q: q[2] > e[2] - 0.055

    def frame_where(q):
        return front(q) and abs(q[1] - e[1]) < 0.041 - max(0, 0.03 - abs(q[0])) * 0.3 * (q[1] < e[1]) and abs(q[0]) < 0.088

    rubber, grit = fabric(128, 128, frame, 2, 0.2, 0.3)
    head_shell(person, frame_where, 0.012, 26, wrap(person), rubber, grit, 110, 0.7, 0.016, settle=6, bone="head")
    glass = Image.new("RGB", (256, 256))
    c = np.array([lens >> 16 & 255, lens >> 8 & 255, lens & 255]) / 255
    y, x = np.mgrid[0:256, 0:256] / 255
    # Smoked glass, lit from inside along its lower edge.
    lit = np.exp(-(((y - 0.80) / 0.13) ** 2)) * np.clip(1.15 - x, 0, 1)
    rgb = c * (0.05 + 0.95 * lit[..., None])
    glass = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    # One clean curved pane, set into whatever shape the frame took.
    f = person.parts[-1].v
    at = lambda x: f[(np.abs(np.abs(f[:, 0]) - x) < 0.014) & (np.abs(f[:, 1] - e[1]) < 0.045)][:, 2].max()
    z0, z1 = at(0.012), at(0.066)
    pts, uvs, tris = [], [], []
    for r in range(7):
        for c in range(21):
            a, h = c / 10 - 1, r / 3 - 1
            nose = max(0, 0.32 - abs(a)) * 0.030 * max(0, -h)
            pts.append([a * 0.0725 * (1 - 0.06 * h * h), e[1] + h * (0.0262 - 0.008 * abs(a) ** 3) + nose, z0 + (z1 - z0) * a * a + 0.0035 - 0.004 * h * h])
            uvs.append([abs(a), r / 6])
    for r in range(6):
        for c in range(20):
            q = r * 21 + c
            tris += [tuple((m, m) for m in (q, q + 1, q + 21)), tuple((m, m) for m in (q + 1, q + 22, q + 21))]
    person.add(Part(np.array(pts), np.array(uvs), tris, rigid(len(pts), "head"), glass, None, 120, 0.05, 1.1, kind=6, crop=False))


def pauldrons(person, surface, color, trim, size=220, reach=0.13):
    v, faces, w = surface
    art, _ = painted(256, 256, color, 1.2)
    d = ImageDraw.Draw(art, "RGBA")
    for y in (92, 168):
        d.line((0, y, 256, y), fill=(0, 0, 0, 170), width=6)
        d.line((0, y + 5, 256, y + 5), fill=(255, 255, 255, 40), width=2)
    d.rectangle((20, 40, 70, 52), fill=tuple(int(trim >> s & 255) for s in (16, 8, 0)) + (255,))
    bumps = relief(art, 2.6, 0.8)
    for s, x in (("L", 1), ("R", -1)):
        a, f = person.at[f"arm{s}"], person.at[f"fore{s}"]
        axis = (f - a) / np.linalg.norm(f - a)
        out = np.array([x, 0.35, 0]) / np.linalg.norm([1, 0.35, 0])

        def where(q):
            u = (q - a) @ axis
            side = (q - a - axis * u)
            return -0.05 < u < reach and side @ out > -0.004 and q[0] * x > 0.12

        only_arm = np.zeros_like(w)
        only_arm[:, b.B[f"arm{s}"]] = 0.75
        only_arm[:, b.B[f"clav{s}"]] = 0.25
        person.add(shell(v, faces, only_arm, where, 0.02, 14, lambda q: [np.clip(np.arctan2(q[2] - a[2], (q - a) @ out) / np.pi + 0.5, 0, 1), np.clip(1 - ((q - a) @ axis + 0.06) / (reach + 0.07), 0, 1)], art, bumps, size, 0.42, 0.01, settle=4))


def knee_pads(person, surface, color, size=150):
    v, faces, w = surface
    art, _ = painted(192, 192, color, 1.6)
    d = ImageDraw.Draw(art, "RGBA")
    d.rectangle((20, 70, 172, 76), fill=(0, 0, 0, 150))
    d.rectangle((20, 118, 172, 124), fill=(0, 0, 0, 150))
    bumps = relief(art, 2.4, 0.8)
    for s in "LR":
        k = person.at[f"shin{s}"]
        only_shin = np.zeros_like(w)
        only_shin[:, b.B[f"shin{s}"]] = 0.6
        only_shin[:, b.B[f"thigh{s}"]] = 0.4
        person.add(shell(v, faces, only_shin, lambda q: ((q[0] - k[0]) / 0.058) ** 2 + ((q[1] - k[1]) / 0.082) ** 2 < 1 and q[2] > k[2] - 0.004, 0.016, 12,
                         lambda q: [np.clip((q[0] - k[0]) / 0.14 + 0.5, 0, 1), np.clip((q[1] - k[1]) / 0.18 + 0.5, 0, 1)], art, bumps, size, 0.5, 0.009, settle=4))


def coat_tail(person, jacket, w_jacket, hem, color, swatch, bumps, size=640, flare=0.30, belt=0x17110f, top=1.0, rough=0.46):
    """The skirt of a long coat, cut to hang from the jacket above it."""
    ring = jacket[(jacket[:, 1] > top - 0.05) & (jacket[:, 1] < top + 0.05) & (abs(jacket[:, 0]) < 0.24)]
    ang = np.arctan2(ring[:, 0], ring[:, 2])
    rad = np.hypot(ring[:, 0], ring[:, 2])

    # How far out the jacket stands all the way round, evened into one curve.
    steps = np.linspace(-np.pi, np.pi, 73)
    out = []
    for a in steps:
        near = np.abs(np.arctan2(np.sin(ang - a), np.cos(ang - a))) < 0.16
        out.append(rad[near].max() if near.any() else np.nan)
    out = np.array(out)
    out = np.where(np.isnan(out), np.nanmax(out), out)
    for _ in range(3):
        out[1:-1] = np.maximum(out[1:-1], (out[:-2] + out[2:]) / 2)
    out = np.convolve(np.pad(out, 3, "wrap"), np.ones(7) / 7, "valid")
    reach = lambda a: np.interp(np.arctan2(np.sin(a), np.cos(a)), steps, out)

    cols, rows = 46, 30
    for s, x in (("L", 1), ("R", -1)):
        angles = np.linspace(0.16, np.pi - 0.02, cols)
        pts, uvs, ws = [], [], []
        for r in range(rows + 1):
            u = r / rows
            y = top - u * (top - hem)
            for c, a in enumerate(angles):
                fold = np.sin(a * 7.3 + 0.6 * np.sin(a * 3)) * 0.020 + np.sin(a * 15 + 1.1) * 0.008
                crease = 0.004 * np.sin(y * 34 + a * 5) * u
                d = reach(a * x) + 0.010 + u ** 1.25 * flare * (0.62 + 0.38 * abs(np.cos(a - 1.9))) + fold * max(0, min(1, u * 2.2 - 0.25)) + crease
                # Front edge falls open a little; the back vent stays close.
                a2 = a + 0.10 * u * np.exp(-a * 3)
                pts.append([np.sin(a2) * d * x, y, np.cos(a2) * d * 0.94])
                uvs.append([c / (cols - 1), 1 - u])
                hang = np.clip((top - 0.02 - y) / 0.2, 0, 1)
                front = np.clip((np.cos(a2) + 0.45) / 0.9, 0, 1)
                low = np.clip((0.86 - y) / 0.22, 0, 1)
                row = np.zeros(len(b.BONES))
                row[b.B["hips"]] = 1 - hang
                for end, share in (("F", front), ("B", 1 - front)):
                    row[b.B[f"coat{end}{s}"]] = hang * share * (1 - low)
                    row[b.B[f"hem{end}{s}"]] = hang * share * low
                ws.append(row)
        W = cols
        tris = []
        for r in range(rows):
            for c in range(cols - 1):
                q = r * W + c
                pair = ((q, q + W, q + 1), (q + 1, q + W, q + W + 1))
                tris += [tuple((k, k) for k in (f if x > 0 else f[::-1])) for f in pair]
        person.add(Part(np.array(pts), np.array(uvs), tris, np.array(ws), swatch, bumps, size, rough, kind=1, crop=False))
    # A belt over the seam where the skirt is sewn on.
    strap, wear = leather(256, 48, belt, seams=False)
    pts, uvs, tris = [], [], []
    n = 72
    for i in range(n + 1):
        a = 0.13 + (2 * np.pi - 0.26) * i / n
        for k, (dy, out_by) in enumerate(((0.022, 0.003), (0.018, 0.011), (-0.018, 0.012), (-0.022, 0.004))):
            d = reach(a) + out_by
            pts.append([np.sin(a) * d, top + dy, np.cos(a) * d * 0.94])
            uvs.append([i / n, k / 3])
    for i in range(n):
        for k in range(3):
            q = i * 4 + k
            tris += [tuple((m, m) for m in (q, q + 1, q + 4)), tuple((m, m) for m in (q + 1, q + 5, q + 4))]
    person.add(Part(np.array(pts), np.array(uvs), tris, rigid(len(pts), "hips", "spine"), strap, wear, 420, 0.45, kind=1, crop=False))


def leather(w, h, color, seams=True, trim=None):
    base = 0.86 + (noise(w, h, 5) - 0.5) * 0.5 + (noise(w, h, 60, 3) - 0.5) * 0.24
    y, x = np.mgrid[0:h, 0:w]
    worn = np.clip(noise(w, h, 14, 3) - 0.58, 0, 1) * 1.6
    c = np.array([color >> 16 & 255, color >> 8 & 255, color & 255])
    rgb = np.clip(base[..., None] * c + worn[..., None] * 60, 0, 255).astype(np.uint8)
    img = Image.fromarray(rgb, "RGB")
    grain = Image.fromarray(np.clip(noise(w, h, 120, 2) * 255 * 0.3 + noise(w, h, 7, 3) * 255 * 0.5 + 25, 0, 255).astype(np.uint8))
    d, g = ImageDraw.Draw(img, "RGBA"), ImageDraw.Draw(grain)
    if seams:
        for sx in (int(w * 0.36), int(w * 0.72)):
            d.line((sx, 0, sx, h), fill=(0, 0, 0, 130), width=3)
            d.line((sx + 5, 0, sx + 5, h), fill=(255, 255, 255, 26), width=1)
            g.line((sx, 0, sx, h), fill=20, width=4)
        d.rectangle((0, h - 26, w, h - 22), fill=(0, 0, 0, 120))
        g.rectangle((0, h - 26, w, h - 22), fill=30)
        d.rectangle((0, 0, 9, h), fill=(0, 0, 0, 70))
    if trim is not None:
        d.rectangle((0, 0, 7, h), fill=tuple(int(trim >> s & 255) for s in (16, 8, 0)) + (255,))
    return img, relief(grain, 0.28, 1.3)


def calm(img):
    """Eyes a shade darker and less red than the source photograph."""
    a = np.asarray(img.convert("RGB")).astype(float) / 255
    grey = a.mean(2, keepdims=True)
    a = (grey + (a - grey) * 0.6) * np.array([0.82, 0.84, 0.86])
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8), "RGB").convert("RGBA")


# ---------- the cast ----------

def hero():
    """Kade Arden, early thirties: lean, broken nose, silver through the fringe."""
    p = b.Person(b.build_shape({"caucasian": 0.62, "african": 0.38}, 0.62, -0.12, 0.04, 0.9,
                               head__head_rectangular=0.35, chin__chin_jaw_drop_incr=0.2, chin__chin_width_incr=0.25, chin__chin_cleft_incr=0.4, nose__nose_hump_incr=0.45, nose__nose_width2_incr=0.2,
                               cheek__cheek_bones_incr=0.45, cheek__cheek_inner_decr=0.25, eyebrows__eyebrows_trans_down=0.55, eyebrows__eyebrows_angle_down=0.45, mouth__mouth_scale_horiz_incr=0.2, mouth__mouth_upperlip_volume_decr=0.2, torso__torso_vshape_incr=0.35), looks=True)
    dark, COAT = 0x3a3b3e, 0x4a1210

    islands = [(0, 0.16, 0.10, 0.175), (0, 0.21, 0.175, 0.225), (0.57, 0.695, 0, 0.32), (0.83, 0.97, 0.24, 0.57), (0.60, 0.81, 0.55, 0.64)]
    shirt = lambda q, uv: any(x0 < uv[0] < x1 and y0 < 1 - uv[1] < y1 for x0, x1, y0, y1 in islands)
    jeans = lambda q, uv: 1 - uv[1] > 0.55 and uv[0] < 0.6

    def style(v, faces, g, img):
        return [{"color": 0x1f2024, "size": 640, "rough": 0.86, "contrast": 0.8, "where": jeans},
                {"color": dark, "size": 300, "rough": 0.9, "contrast": 0.1, "where": shirt},
                {"color": COAT, "size": 1000, "rough": 0.40, "kind": 1, "contrast": 1.0, "where": lambda q, uv: not jeans(q, uv) and not shirt(q, uv)}]

    g, v, w = split(p, "clothes/male_casualsuit05", style, 512, 0.7, "clothes/male_casualsuit05/*normal.png", None, True, tailor((1.0, 0.022)))
    boots(p, 0x2a211c)
    skirt, grain = leather(640, 640, COAT, trim=0xe8c9a0)
    coat_tail(p, v, w, 0.52, COAT, skirt, grain, 330, 0.075, top=1.0, rough=0.40)
    e = eye_line(p)

    # Height of the hairline above the eyes, from the forehead round to the nape:
    # a slight peak, temple, sideburn, over the ear, and down the neck.
    turn = [0, 0.22, 0.62, 0.84, 1.08, 1.26, 1.44, 1.58, 1.86, 2.02, 2.4, np.pi]
    line = [0.069, 0.071, 0.077, 0.052, 0.028, -0.014, -0.020, 0.010, 0.014, -0.034, -0.082, -0.094]

    def scalp(q):
        """Metres inside the hairline."""
        x, z = abs(q[0]), q[2] - e[2] + 0.085
        if x > 0.12 or q[1] < e[1] - 0.14:
            return -1
        return q[1] - e[1] - np.interp(np.arctan2(x, z), turn, line)

    p.skin(p.shade_skin(skin_tone(b.picture("skins/young_caucasian_male/*diffuse.png"), (0.86, 0.76, 0.68)), scalp, 0x1d1613), 1900, 700)
    p.eyes(calm)
    p.teeth()

    def streak(img):
        a = np.asarray(img).astype(float)
        h, wd = a.shape[:2]
        y, x = np.mgrid[0:h, 0:wd]
        band = np.exp(-(((x / wd - 0.455) / 0.022) ** 2)) * (y / h < 0.55)
        a[..., :3] = a[..., :3] * (1 - band[..., None] * 0.85) + np.clip(a[..., :3] * 4.2 + 30, 0, 235) * band[..., None] * 0.85
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")

    p.cards("hair/short04", 0x1d1613, 620, 0.5, streak, 1.1, fringe=scalp)
    p.cards("eyebrows/eyebrow005", 0x2a1d17, 260, 0.8)
    p.cards("eyelashes/eyelashes01", 0x0a0808, 160, 0.8)
    return p, 2048


def boss():
    """Director Voss, sixty: heavy jaw, shaved head, a lens where the left eye was."""
    p = b.Person(b.build_shape({"caucasian": 1.0}, 0.55, 0.25, 0.55, 0.7,
                               head__head_square=0.5, chin__chin_width_incr=0.6, chin__chin_prominent_incr=0.4, chin__chin_jaw_drop_incr=0.35, nose__nose_curve_convex=0.35, nose__nose_scale_vert_incr=0.3,
                               eyebrows__eyebrows_trans_down=0.5, eyebrows__eyebrows_angle_down=0.4, mouth__mouth_angles_down=0.6, mouth__mouth_scale_vert_decr=0.3, neck__neck_scale_horiz_incr=0.35, forehead__forehead_temple_decr=0.3), looks=True)

    def style(v, faces, g, img):
        if v[:, 1].max() < 1.2 or len(faces) < 2000:
            return {"color": 0x2a2624, "size": 560, "rough": 0.85, "gain": 1.0}
        collar = lambda q, uv: 0.33 < uv[0] < 0.51 and (uv[1] > 0.885 or (uv[0] < 0.43 and uv[1] > 0.80))
        cuff = lambda q, uv: 0.315 < uv[0] < 0.395 and 0.53 < uv[1] < 0.9 and not collar(q, uv)
        return [{"color": 0x3d090d, "size": 260, "rough": 0.7, "where": collar, "contrast": 0.55, "gain": 0.8}, {"color": 0x3d090d, "size": 90, "rough": 0.7, "where": cuff, "contrast": 0.4},
                {"color": 0xb7ae9c, "size": 1000, "rough": 0.72, "contrast": 1.5, "where": lambda q, uv: not collar(q, uv) and not cuff(q, uv)}]

    g, v, w = split(p, "clothes/male_elegantsuit01", style, 512, 0.75, cut=tailor((1.0, 0.03), 0.07))
    boots(p, 0x3a1512)
    skirt, grain = fabric(640, 640, 0xc9c0ae, 2, 0.0, 0.07)
    d = ImageDraw.Draw(skirt, "RGBA")
    d.rectangle((0, 0, 8, 640), fill=(140, 100, 30, 255))
    for x in (230, 460):
        d.line((x, 0, x, 640), fill=(0, 0, 0, 90), width=3)
    d.line((0, 612, 640, 612), fill=(0, 0, 0, 70), width=2)
    coat_tail(p, v, w, 0.36, 0xb7ae9c, skirt, grain, 340, 0.13, top=1.0, rough=0.78)
    p.skin(skin_tone(b.picture("skins/middleage_caucasian_male/*diffuse.png"), (0.92, 0.86, 0.82)), 1900, 500, glove=0x3d0d10)
    p.eyes(calm)
    p.teeth()
    p.cards("eyebrows/eyebrow008", 0x5a5047, 260, 0.8)
    p.cards("eyelashes/eyelashes01", 0x15110f, 160, 0.8)
    # The implant: a plate let into the temple, a machined ring, dark glass and
    # one small lit iris behind it.
    e = eye_line(p)
    brass, wear = painted(128, 128, 0x77643a, 1.4)
    head_shell(p, lambda q: q[0] > e[0] + 0.006 and abs(q[1] - e[1] - 0.004 - (q[0] - e[0]) * 0.12) < 0.021 - (q[0] - e[0]) * 0.22 and q[2] > e[2] - 0.075, 0.0024, 6,
               lambda q: [np.clip((q[2] - e[2] + 0.08) / 0.1, 0, 1), np.clip((q[1] - e[1]) / 0.06 + 0.5, 0, 1)], brass, wear, 110, 0.32, 0.003, settle=2, bone="head")
    for r, z, depth, color, rough, glow in ((0.0165, 0.0085, 0.0085, None, 0.28, 0), (0.0128, 0.0128, 0.0062, (9, 8, 9), 0.04, 0), (0.0048, 0.0166, 0.0034, (255, 74, 28), 0.1, 3.2)):
        q, t, tr = rounded((e[0] + 0.001, e[1], e[2] + z), (r, r, depth), 2.4, 12)
        p.add(Part(q, t, tr, rigid(len(q), "head"), brass if color is None else Image.new("RGB", (32, 32), color), wear if color is None else None, 70 if color is None else 16, rough, glow, crop=False))
    return p, 2048


def soldier(shape, cloth, plate, trim, skin, lens, gear):
    p = b.Person(shape)

    def style(v, faces, g, img):
        belt = lambda q, uv: q[1] > 0.98
        return [{"color": cloth, "size": 760, "rough": 0.88, "contrast": 1.15, "gain": 1.0, "where": belt}, {"color": cloth, "size": 660, "rough": 0.9, "contrast": 1.0, "gain": 0.86, "where": lambda q, uv: not belt(q, uv) and q[1] > 0.13}]

    g, v, w = split(p, "clothes/male_casualsuit01", style, 640, 0.88, "clothes/male_casualsuit01/*normal.png", "clothes/male_casualsuit01/*ao.png", cut=tailor())
    boots(p, 0x1b1a19, 120)
    surface = (v, g.faces, w)
    vest(p, surface, plate, trim, 400, 0.024 if gear != "elite" else 0.03, gear != "elite")
    knee_pads(p, surface, plate, 110)
    p.skin(skin_tone(b.picture(f"skins/{skin}/*.png"), (0.85, 0.78, 0.72)), 420, 300, glove=0x161616)
    if gear == "striker":
        balaclava(p, 0x2b2620, 200)
        p.eyes(calm)
        goggles(p, lens, size=200)
        cap(p, plate)
    else:
        balaclava(p, 0x131416, 200)
        helmet(p, plate, trim, 300, gear == "elite")
        goggles(p, lens)
    if gear == "elite":
        pauldrons(p, surface, plate, trim, 170, 0.15)
    return p, 1024


def cap(person, color):
    """Soft field cap with a headset over it."""
    e = eye_line(person)
    art, weave = fabric(256, 256, color, 3, 0.4, 0.5)
    d = ImageDraw.Draw(art, "RGBA")
    d.line((0, 214, 256, 214), fill=(0, 0, 0, 150), width=3)
    head_shell(person, lambda q: q[1] > e[1] + 0.036 - np.clip((e[2] - 0.05 - q[2]) / 0.12, 0, 1) * 0.045, 0.021, 26, wrap(person, 1, e[1] - 0.02, e[1] + 0.17), art, relief(art, 1.6, 0.8), 200, 0.9, 0.006, kind=2, settle=4, bone="head")
    crown = person.parts[-1].v
    # The peak grows out of the band's own front edge.
    pts, uvs, tris = [], [], []
    middle = np.array([0, 0, e[2] - 0.085])
    ang = np.arctan2(crown[:, 0], crown[:, 2] - middle[2])
    for r in range(5):
        for c in range(17):
            a = (c / 16 - 0.5) * 1.9
            near = crown[np.abs(ang - a) < 0.14]
            edge = near[near[:, 1].argmin()]
            out = np.array([np.sin(a) * 0.35, 0, 1.0])
            k = r / 4 * 0.062 * np.cos(a * 0.9)
            pts.append(edge + out * k + [0, 0.006 - k * 0.42, 0])
            uvs.append([c / 16, r / 4 * 0.3])
    for r in range(4):
        for c in range(16):
            q = r * 17 + c
            for f in ((q, q + 17, q + 1), (q + 1, q + 17, q + 18)):
                tris += [tuple((k, k) for k in f), tuple((k, k) for k in f[::-1])]
    person.add(Part(np.array(pts), np.array(uvs), tris, rigid(len(pts), "head"), art, weave, 100, 0.9, kind=2, crop=False))
    shellac, wear = painted(96, 96, 0x141516, 1.2)
    for s in (-1, 1):
        side = person.v[np.argmin(((person.v - [s * 0.09, e[1] - 0.012, e[2] - 0.115]) ** 2).sum(1))]
        q, t, tr = rounded(side + [s * 0.012, 0, 0], (0.016, 0.034, 0.028), 3.4, 10)
        person.add(Part(q, t, tr, rigid(len(q), "head"), shellac, wear, 70, 0.4, crop=False))


def warden():
    return soldier(b.build_shape({"caucasian": 0.7, "asian": 0.3}, 0.6, 0.1, 0.1, 0.7), 0x33363b, 0x464a50, 0xff4a1c, "young_caucasian_male2", 0xff4a1c, "warden")


def striker():
    return soldier(b.build_shape({"caucasian": 0.5, "african": 0.5}, 0.35, -0.1, 0.1, 0.8), 0x5d5142, 0x6e6049, 0xff4a1c, "young_african_male", 0xff6a2c, "striker")


def elite():
    return soldier(b.build_shape({"caucasian": 1.0}, 0.95, 0.25, 0.1, 0.8, torso__torso_vshape_incr=0.6), 0x1a1b1e, 0x16181b, 0xff4a1c, "young_caucasian_male", 0xff3a10, "elite")


CAST = {"hero": hero, "boss": boss, "warden": warden, "striker": striker, "elite": elite}
