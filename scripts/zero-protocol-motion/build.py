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


FALLS = {"90_12", "90_13", "90_18"}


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
        if name in FALLS:  # mostly spent lying down, toes in the air
            self.floor = np.percentile(b.pos[:, :, 1].min(1), 3) - 0.03 / self.k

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


def matrix(q):
    x, y, z, w = np.moveaxis(q, -1, 0)
    rows = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
    return np.stack(rows, -1).reshape(*q.shape[:-1], 3, 3)


def warp(take, frames):
    """Reads a take at the given fractional frames."""
    i = np.clip(np.floor(frames).astype(int), 0, len(take[0]) - 1)
    j = np.minimum(i + 1, len(take[0]) - 1)
    return mix([v[i] for v in take], [v[j] for v in take], frames - np.floor(frames))


def fists(take, sides, first, last, ahead, bow):
    """Leans in and drives the fists into the floor from `first` to `last`,
    easing in and out over the frames around."""
    q, hips, toe = take
    m = matrix(q)
    B = BONES.index
    off = lambda a, b: np.subtract(at[b], at[a])
    for f in range(len(q)):
        w = np.interp(f, [first - 5, first, last, last + 9], [0, 1, 1, 0])
        w = w * w * (3 - 2 * w)
        if w == 0:
            continue
        c, s = np.cos(bow * w), np.sin(bow * w)
        lean = np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
        m[f, B("spine")] = m[f, B("spine")] @ lean
        m[f, B("neck")] = m[f, B("neck")] @ lean.T
        pelvis = m[f, B("hips")]
        spine = pelvis @ m[f, B("spine")]
        chest = spine @ m[f, B("chest")]
        # Root height, as the game will set it.
        p = np.array([0, hips[f] + at["hips"][1] - at["thighL"][1], 0]) + pelvis @ off("hips", "spine") + spine @ off("spine", "chest")
        for side in sides:
            clav, arm, fore = (B(b + side) for b in ("clav", "arm", "fore"))
            girdle = chest @ m[f, clav]
            shoulder = p + chest @ off("chest", "clav" + side) + girdle @ off("clav" + side, "arm" + side)
            upper, lower = dist("arm" + side, "fore" + side), dist("fore" + side, "hand" + side) + dist("hand" + side, "fing" + side) * 0.9
            goal = np.array([shoulder[0] * ahead[0], 0.05, shoulder[2] + ahead[1]])
            d = goal - shoulder
            n = min(np.linalg.norm(d), (upper + lower) * 0.985)
            d /= np.linalg.norm(d)
            # Elbows break back and outward, as they do under load.
            pole = np.array([0.5 if side == "L" else -0.5, 0.2, -1.0])
            pole -= d * (pole @ d)
            pole /= np.linalg.norm(pole)
            along = (upper ** 2 - lower ** 2 + n ** 2) / (2 * n)
            elbow = d * along + pole * np.sqrt(max(0, upper ** 2 - along ** 2))
            hinge = np.cross(pole, d)
            frame = lambda y: np.stack([hinge, y, np.cross(hinge, y)], -1)
            a = frame(-elbow / np.linalg.norm(elbow))
            g = frame(-(d * n - elbow) / np.linalg.norm(d * n - elbow))
            for bone, want in ((arm, girdle.T @ a), (fore, a.T @ g)):
                x, y = quaternion(m[f:f + 1, bone])[0], quaternion(want[None])[0]
                y = -y if x @ y < 0 else y
                z = x * (1 - w) + y * w
                m[f, bone] = matrix(z / np.linalg.norm(z))
    return np.stack([quaternion(m[:, b]) for b in range(len(BONES))], 1), hips, toe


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
    # boxing
    "straight": ("14_01", 1113, 1135, [1123], "RightHand"),
    "overhand": ("14_02", 1107, 1129, [1117], "RightHand"),
    "hookL": ("14_01", 720, 741, [728], "LeftHand"),
    "hookR": ("79_08", 69, 92, [79], "RightHand"),
    "uppercut": ("14_02", 440, 461, [448], "RightHand"),
    "gutUpper": ("14_02", 547, 570, [557], "RightHand"),
    "liver": ("13_17", 604, 632, [613], "LeftHand"),
    "bodyShots": ("14_03", 805, 831, [811, 816, 821], "RightHand"),
    "threes": ("17_10", 386, 424, [393, 402, 413], "RightHand"),
    "chain": ("80_10", 30, 94, [37, 52, 67, 83], "RightHand"),
    "flurry": ("79_08", 33, 91, [40, 51, 62, 78], "RightHand"),
    # karate
    "reverse": ("135_02", 248, 274, [260], "RightHand"),
    "frontKick": ("86_06", 801, 826, [813], "RightFoot"),
    "highKick": ("144_09", 217, 244, [226], "LeftFoot"),
    "smash": ("86_06", 1386, 1413, [1397], "RightHand"),
    # street
    "lowKick": ("74_04", 31, 50, [41], "RightFoot"),
    "crescent": ("89_04", 163, 187, [172], "RightFoot"),
    "tornado": ("90_07", 163, 197, [176], "LeftFoot"),
    "kickflip": ("85_06", 165, 209, [170, 182], "RightFoot"),
    "butterfly": ("88_04", 150, 181, [160, 165], "LeftFoot"),
    # powers: a scoop off the floor, both arms heaved overhead, a braced lunge
    "scoop": ("02_06", 24, 80, [50], "RightHand"),
    "uplift": ("81_10", 46, 118, [76], "RightHand"),
    "ward": ("144_26", 22, 62, [43], "RightHand"),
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
# One knee, up and back down: the chamber of a front kick, there and back.
t = get("135_04")
up = t.cut(79, 89, flat(t.point("RightFoot", 93) - t.point("Hips", 93)))
there = tuple(np.concatenate([v, v[-2::-1]]) for v in up)
out["kneeStrike"] = (*there, [10], 0)
out["stomp"] = (*there, [19], 0)
t = get("88_07")
out["wheel"] = (*t.cut(2, 31, flat(t.point("LeftHand", 1) - t.point("Hips", 1))), [36], 0)
t = get("18_03")
out["heave"] = (*t.cut(30, 66, flat(t.point("RightHand", 60) - t.point("Hips", 60))), [], 0)
t = get("90_08")
way = flat(t.point("Hips", 60) - t.point("Hips", 47))
out["sideFlip"] = (*t.cut(43, 68, np.array([-way[2], 0, way[0]])), [], 0)
t = get("140_08")
out["getup"] = (*t.cut(90, 172, -flat(t.point("Head", 62) - t.point("Hips", 62))), [60], 0)

# ---------- air and ground ----------
# A corkscrew over the top: the heel comes down at 12 m/s, then he lands on one
# knee, one arm thrown back. Only the fist's last few centimetres are added.
t = get("85_02")
z = 126
out["slam"] = (*fists(t.cut(z, 184, np.array([1.0, 0, -0.1])), "R", 155 - z, 164 - z, (0.6, 0.12), 0.35), [139 - z, 155 - z], 0)
# A leap off a ledge, with the arms of a man splitting logs.
t = get("82_04")
z = 54
ahead = flat(t.point("Hips", 74) - t.point("Hips", 54))
body = t.cut(z, 122, ahead)
chop = get("80_71")
arms = warp(chop.cut(140, 240, forward(chop, 180)), np.interp(np.arange(len(body[0])) + z, [54, 63, 70, 79, 122], [5, 16, 60, 86, 100]))
upper = [BONES.index(b + s) for b in ("clav", "arm", "fore") for s in "LR"]
body[0][:, upper] = arms[0][:, upper]
out["pound"] = (*fists(body, "LR", 80 - z, 88 - z, (0.55, 0.16), 0.45), [80 - z], 0)
out["leap"] = (*t.cut(48, 68, ahead), [], 0)
out["land"] = (*t.cut(75, 124, ahead), [], 0)
out["knees"] = (*t.cut(47, 100, ahead), [58 - 47], 0)
t = get("87_01")
out["airThree"] = (*t.cut(49, 76, flat(t.point("RightFoot", 57) - t.point("Hips", 57))), [57 - 49, 65 - 49], 0)
# People hitting the floor, on their own terms.
back = np.array([0, 0, 1.0])
out["fling"] = (*get("90_12").cut(119, 162, back), [142 - 119], 0)
out["flingB"] = (*get("90_13").cut(128, 172, back), [150 - 128], 0)
out["trip"] = (*get("90_18").cut(16, 50, back), [32 - 16], 0)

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
