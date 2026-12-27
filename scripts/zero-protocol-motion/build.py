"""Cuts Zero Protocol's animations out of CMU motion capture.

    python build.py <cmu-mocap checkout> <hero.zpc> <out file>

Each take is turned to face its target, moved onto the game's skeleton (where
an unturned body stands with its arms hanging) and stored at 30 frames a second
as joint rotations, hip height and how far the lower foot is off the floor.
Layout: u32 header length, JSON header, then int16 data."""
import glob
import json
import struct
import sys

import numpy as np

from bvh import Bvh

ROOT, HERO, OUT = sys.argv[1:4]
BONES = ["hips", "spine", "chest", "neck", "head", "clavL", "armL", "foreL", "handL", "clavR", "armR", "foreR", "handR", "thighL", "shinL", "footL", "toeL", "thighR", "shinR", "footR", "toeR"]
FROM = dict(hips="Hips", spine="LowerBack", chest="Spine1", neck="Neck", head="Head")
for s, side in (("L", "Left"), ("R", "Right")):
    FROM.update({f"clav{s}": f"{side}Shoulder", f"arm{s}": f"{side}Arm", f"fore{s}": f"{side}ForeArm", f"hand{s}": f"{side}Hand",
                 f"thigh{s}": f"{side}UpLeg", f"shin{s}": f"{side}Leg", f"foot{s}": f"{side}Foot", f"toe{s}": f"{side}ToeBase"})
PARENT = dict(spine="hips", chest="spine", neck="chest", head="neck")
for s in "LR":
    PARENT.update({f"clav{s}": "chest", f"arm{s}": f"clav{s}", f"fore{s}": f"arm{s}", f"hand{s}": f"fore{s}", f"thigh{s}": "hips", f"shin{s}": f"thigh{s}", f"foot{s}": f"shin{s}", f"toe{s}": f"foot{s}"})
#: Limbs hang in the game's rest pose but stick out in the capture's.
ALIGN = {f"{b}{s}": child for s, side in (("L", "Left"), ("R", "Right")) for b, child in
         (("arm", f"{side}ForeArm"), ("fore", f"{side}Hand"), ("hand", f"{side}Hand"), ("thigh", f"{side}Leg"), ("shin", f"{side}Foot"))}

raw = open(HERO, "rb").read()
at = json.loads(raw[4:4 + struct.unpack("<I", raw[:4])[0]])["at"]
dist = lambda a, b: float(np.linalg.norm(np.subtract(at[a], at[b])))
LEG = dist("thighL", "shinL") + dist("shinL", "footL")


def between(a, b):
    """Shortest rotation from one direction to another."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def quaternion(m):
    """Matrices to quaternions, kept on one side so neighbours can be blended."""
    w = np.sqrt(np.maximum(0, 1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2])) / 2
    x = np.copysign(np.sqrt(np.maximum(0, 1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2])) / 2, m[..., 2, 1] - m[..., 1, 2])
    y = np.copysign(np.sqrt(np.maximum(0, 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2])) / 2, m[..., 0, 2] - m[..., 2, 0])
    z = np.copysign(np.sqrt(np.maximum(0, 1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2])) / 2, m[..., 1, 0] - m[..., 0, 1])
    q = np.stack([x, y, z, w], -1)
    q /= np.linalg.norm(q, axis=-1, keepdims=True)
    for f in range(1, len(q)):
        q[f] *= np.where((q[f] * q[f - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    return q


#: Recorded at 60 frames a second, though every file claims 120: a body in the
#: air falls four times too fast otherwise. Frame numbers below count quarters
#: of the claimed rate, so these takes hold two frames for each.
SIXTY = {"75", "88", "141", "143"}


class Take:
    def __init__(self, name):
        self.s = 2 if name.split("_")[0] in SIXTY else 1
        b = self.b = Bvh(glob.glob(f"{ROOT}/data/*/{name}.bvh")[0], 4 // self.s)
        leg = np.linalg.norm(b.offset[b.index["LeftLeg"]]) + np.linalg.norm(b.offset[b.index["LeftFoot"]])
        self.k = LEG / leg
        self.align = {}
        for bone, child in ALIGN.items():
            self.align[bone] = between(np.array([0, -1.0, 0]), b.offset[b.index[child]])
        toes = np.minimum(b.p("LeftToeBase")[:, 1], b.p("RightToeBase")[:, 1])
        self.floor = np.percentile(toes, 8)

    def point(self, name, f):
        return self.b.p(name)[f * self.s] * self.k

    def cut(self, first, last, facing):
        """`facing` is the world direction that should become straight ahead."""
        f = np.arange(round(first * self.s), min(round(last * self.s), self.b.frames - 1) + 1)
        yaw = -np.arctan2(facing[0], facing[2])
        turn = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
        world = {bone: turn @ self.b.r(FROM[bone])[f] @ self.align.get(bone, np.eye(3)) for bone in BONES}
        local = [world[bone] if bone == "hips" else np.swapaxes(world[PARENT[bone]], -1, -2) @ world[bone] for bone in BONES]
        q = np.stack([quaternion(m) for m in local], 1)
        toe = np.minimum(self.b.p("LeftToeBase")[f, 1], self.b.p("RightToeBase")[f, 1])
        hips = (self.b.p("Hips")[f, 1] + self.b.offset[self.b.index["LeftUpLeg"]][1] - self.floor) * self.k
        return q, hips, np.maximum(0, toe - self.floor) * self.k


def flat(v):
    return np.array([v[0], 0, v[2]])


def mix(a, b, t):
    """Blends frames of (rotations, hips, toe)."""
    qa, qb = a[0], np.where((a[0] * b[0]).sum(-1, keepdims=True) < 0, -b[0], b[0])
    q = qa * (1 - t[:, None, None]) + qb * t[:, None, None]
    return (q / np.linalg.norm(q, axis=-1, keepdims=True), *(x * (1 - t) + y * t for x, y in zip(a[1:], b[1:])))


def loop(take, blend=6):
    """Fades the tail into the head so a cycle has no seam."""
    n = len(take[0]) - blend
    head = mix([x[n:] for x in take], [x[:blend] for x in take], np.arange(1, blend + 1) / (blend + 1))
    return tuple(np.concatenate([h, x[blend:n]]) for h, x in zip(head, take))


def resample(take, count):
    x = np.linspace(0, len(take[0]), count, endpoint=False)
    i = np.floor(x).astype(int)
    return mix([v[i] for v in take], [v[(i + 1) % len(v)] for v in take], x % 1)


# name: recording, first and last frame, impact frames, limb that lands
STRIKES = {
    "jab": ("14_01", 242, 256, [249], "LeftHand"),
    "cross": ("14_01", 253, 270, [260], "RightHand"),
    "elbow": ("143_23", 48, 68, [57], "LeftHand"),
    "kick": ("135_07", 17, 44, [30], "RightFoot"),
    "launcher": ("135_04", 82, 106, [93], "RightFoot"),
    "backfist": ("135_11", 74, 99, [86], "RightFoot"),
    "axe": ("88_06", 3, 34, [18], "LeftFoot"),
    "hurricane": ("87_01", 42, 84, [57, 65, 70], "RightFoot"),
    "heavy": ("13_17", 47, 76, [57], "RightHand"),
    "palms": ("143_23", 68, 92, [79], "RightHand"),
    "dash": ("135_09", 60, 88, [75], "RightHand"),
    "flyingKick": ("75_16", 49, 74, [60], "RightFoot"),
    "backdraft": ("14_01", 233, 268, [240, 249, 259], "RightHand"),
}
out = {}
takes = {}
get = lambda n: takes.setdefault(n, Take(n))
for name, (source, a, b, marks, limb) in STRIKES.items():
    t = get(source)
    out[name] = (*t.cut(a, b, flat(t.point(limb, marks[0]) - t.point("Hips", marks[0]))), [(m - a) * t.s for m in marks], 0)

forward = lambda t, f: flat(t.b.r("Hips")[f * t.s] @ np.array([0, 0, 1.0]))
t = get("88_01")
out["backflip"] = (*t.cut(4, 30, forward(t, 0)), [24], 0)
out["knee"] = (*t.cut(6, 30, forward(t, 0)), [16], 0)
t = get("128_10")
out["roll"] = (*t.cut(14, 66, flat(t.point("Hips", 40) - t.point("Hips", 8))), [26], 0)
t = get("143_07")
step = flat(t.point("Hips", 95) - t.point("Hips", 82))
# Stored moving to the left; the game mirrors it for the right.
out["aerial"] = (*t.cut(82, 100, np.array([-step[2], 0, step[0]])), [], 0)
print("sidestep hips vs travel", np.degrees(np.arctan2(*forward(t, 85)[[0, 2]]) - np.arctan2(-step[2], step[0])).round())
t = get("140_08")
out["getup"] = (*t.cut(90, 172, -flat(t.point("Head", 62) - t.point("Hips", 62))), [60], 0)

# ---------- loops ----------
t = get("14_01")
hands = lambda f: flat((t.point("LeftHand", f) + t.point("RightHand", f)) / 2 - t.point("Hips", f))
speed = np.linalg.norm(np.gradient(t.b.p("RightHand") - t.b.p("Hips"), axis=0), axis=1) + np.linalg.norm(np.gradient(t.b.p("LeftHand") - t.b.p("Hips"), axis=0), axis=1)
best = None
for a in range(100, t.b.frames - 60):
    for n in (34, 42, 50):
        if a + n + 6 >= t.b.frames:
            continue
        d = hands(a)
        d = d / np.linalg.norm(d)
        lead = (t.point("LeftFoot", a) - t.point("RightFoot", a)) @ d
        if lead < 0.12:
            continue
        gap = np.abs((t.b.pos[a] - t.b.pos[a, 0]) - (t.b.pos[a + n] - t.b.pos[a + n, 0])).mean() * t.k
        busy = speed[a:a + n].max() * t.k * 30
        spin = np.abs(np.degrees(np.arccos(np.clip(forward(t, a) @ forward(t, a + n) / np.linalg.norm(forward(t, a)) / np.linalg.norm(forward(t, a + n)), -1, 1))))
        score = gap * 14 + busy * 0.35 + spin * 0.03
        if best is None or score < best[0]:
            best = (score, a, n, busy, gap)
print("stance", [round(float(x), 3) for x in best])
_, a, n, *_ = best
out["stance"] = (*loop(t.cut(a, a + n + 6, hands(a + n // 2))), [], 0)
t = get("140_06")
out["ease"] = (*loop(t.cut(20, 20 + 76, forward(t, 40)), 14), [], 0)


def cycle(name, source, lo=2, hi=None, count=32):
    """One full stride, starting as the left foot reaches furthest forward."""
    t = get(source)
    lo, hi = lo * t.s, hi or t.b.frames - 8
    p = t.b.pos * t.k
    # The hips turn with each step; a stride's worth of travel does not.
    travel = lambda a, b: flat(p[b, 0] - p[a, 0])
    back = -1 if name == "back" else 1
    d = travel(lo, hi) * back
    d /= np.linalg.norm(d)
    reach = (t.b.p("LeftFoot") - t.b.p("RightFoot")) @ d
    peaks = [f for f in range(lo + 1, hi) if reach[f] == reach[max(0, f - 6):f + 7].max() and reach[f] > 0]
    pairs = [(np.abs((p[a] - p[a, 0]) - (p[b] - p[b, 0])).mean(), a, b) for a, b in zip(peaks, peaks[1:]) if b - a > 12]
    if not pairs:
        raise ValueError(f"no full stride, peaks {peaks}")
    _, a, b = min(pairs)
    way = travel(a, b) * back
    stride = float(np.linalg.norm(way))
    if stride < 1:
        raise ValueError("runs on the spot")
    end = min(b + 5, t.b.frames - 1)
    take = t.cut(a / t.s, end / t.s, way)
    take = resample(loop(take, end - b) if end > b else take, count)
    print(f"{name}: {source} frames {a}-{b}, stride {stride:.2f} m, {stride / ((b - a) / 30):.1f} m/s")
    out[name] = (*take, [], round(stride, 3))


cycle("walk", "07_01")
cycle("back", "141_31", 20)
for name, sources in (("jog", ("35_17", "16_36", "16_35", "35_18")), ("run", ("143_01", "143_42", "127_06", "16_55", "09_05", "104_48"))):
    for source in sources:  # some recordings are shorter than one stride
        try:
            cycle(name, source, 0, get(source).b.frames - 1)
            break
        except (IndexError, ValueError) as e:
            print("skipped", source, e)
    else:
        raise SystemExit(f"no {name}")

header, data, start = {"bones": BONES, "takes": {}}, [], 0
for name, (q, h, toe, marks, stride) in out.items():
    block = np.concatenate([np.round(q * 32767).astype("<i2").reshape(len(q), -1), np.round(np.stack([h, toe], 1) * 10000).astype("<i2")], 1)
    header["takes"][name] = {"start": start, "frames": len(q), "marks": marks, "stride": stride}
    data.append(block.tobytes())
    start += block.size
body = json.dumps(header).encode()
body += b" " * (-len(body) % 4)
open(OUT, "wb").write(struct.pack("<I", len(body)) + body + b"".join(data))
print(f"{len(out)} takes, {sum(len(o[0]) for o in out.values())} frames, {(len(body) + start * 2) // 1024} KB; hips stand at {at['hips'][1]:.3f}, leg {LEG:.3f}")
