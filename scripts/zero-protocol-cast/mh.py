"""Readers for MakeHuman's CC0 data: the base mesh, shape targets, garments and
skin weights. Units in are decimetres; everything here comes out in metres."""
import json
import re
from pathlib import Path

import numpy as np


def read_obj(path):
    """Vertices, texture coordinates, and faces as (group, [(v, vt), ...])."""
    v, vt, faces, group = [], [], [], ""
    for line in open(path, encoding="utf-8", errors="replace"):
        head, _, rest = line.partition(" ")
        if head == "v":
            v.append([float(n) for n in rest.split()[:3]])
        elif head == "vt":
            vt.append([float(n) for n in rest.split()[:2]])
        elif head == "g":
            group = rest.strip()
        elif head == "f":
            corners = []
            for c in rest.split():
                a = c.split("/")
                corners.append((int(a[0]) - 1, int(a[1]) - 1 if len(a) > 1 and a[1] else 0))
            faces.append((group, corners))
    return np.array(v), np.array(vt or [[0, 0]]), faces


class Base:
    def __init__(self, source, assets):
        self.data = Path(source) / "makehuman/data"
        self.assets = Path(assets)
        self.v, self.vt, self.faces = read_obj(self.data / "3dobjs/base.obj")
        skeleton = json.load(open(self.data / "rigs/default.mhskel"))
        self.joints = skeleton["joints"]
        self.bones = skeleton["bones"]
        self.weights = json.load(open(self.data / "rigs/default_weights.mhw"))["weights"]

    def target(self, name):
        out = np.zeros_like(self.v)
        for line in open(self.data / "targets" / f"{name}.target"):
            if line.startswith("#") or not line.strip():
                continue
            i, x, y, z = line.split()
            out[int(i)] = [float(x), float(y), float(z)]
        return out

    def morph(self, shape):
        """`shape` maps target names to amounts, on top of the neutral base."""
        v = self.v.copy()
        for name, amount in shape.items():
            v += self.target(name) * amount
        return v

    def joint(self, v, bone, end="head"):
        return v[self.joints[self.bones[bone][end]]].mean(0)


class Garment:
    """Anything fitted to the body by MakeHuman's .mhclo binding."""

    def __init__(self, folder):
        folder = Path(folder)
        clo = next(folder.glob("*.mhclo"))
        self.v0, self.vt, self.faces = read_obj(next(folder.glob("*.obj")))
        self.folder = folder
        self.scale, self.hidden, rows, mode = {}, set(), [], ""
        for line in open(clo, encoding="utf-8", errors="replace"):
            t = line.split("#")[0].split()
            if not t:
                continue
            if t[0] in ("x_scale", "y_scale", "z_scale"):
                self.scale[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
            elif t[0] in ("verts", "delete_verts", "weights"):
                mode = t[0]
            elif mode == "verts":
                if len(t) == 1:
                    rows.append([int(t[0])] * 3 + [1, 0, 0, 0, 0, 0])
                elif len(t) >= 9:
                    rows.append([int(n) for n in t[:3]] + [float(n) for n in t[3:9]])
            elif mode == "delete_verts":
                for a, b in re.findall(r"(\d+)(?:\s*-\s*(\d+))?", " ".join(t)):
                    self.hidden.update(range(int(a), int(b or a) + 1))
        rows = np.array(rows)
        self.ref = rows[:, :3].astype(int)
        self.w = rows[:, 3:6]
        self.d = rows[:, 6:9]
        assert len(rows) == len(self.v0), (folder, len(rows), len(self.v0))

    def fit(self, body):
        s = np.ones(3)
        for k, axis in enumerate("xyz"):
            if axis in self.scale:
                a, b, den = self.scale[axis]
                s[k] = abs(body[a, k] - body[b, k]) / den
        return (body[self.ref] * self.w[:, :, None]).sum(1) + self.d * s

    def skin(self, weights):
        """Weights follow the three body points each vertex hangs from."""
        w = np.clip(self.w, 0, None)
        w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
        return (weights[self.ref] * w[:, :, None]).sum(1)
