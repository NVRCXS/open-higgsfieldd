"""Reads motion-capture BVH files into joint rotations and world positions."""
import numpy as np


def axis_matrix(axis, deg):
    a = np.radians(deg)
    c, s, z, o = np.cos(a), np.sin(a), np.zeros_like(a), np.ones_like(a)
    rows = {"X": [o, z, z, z, c, -s, z, s, c], "Y": [c, z, s, z, o, z, -s, z, c], "Z": [c, -s, z, s, c, z, z, z, o]}[axis]
    return np.stack(rows, -1).reshape(*a.shape, 3, 3)


class Bvh:
    def __init__(self, path, step=4):
        """`step` thins 120 frames a second down to 30."""
        lines = open(path).read().split("\n")
        self.names, self.parent, self.offset, channels, stack, i = [], [], [], [], [], 0
        end = False
        while not lines[i].startswith("MOTION"):
            t = lines[i].split()
            if t and t[0] in ("ROOT", "JOINT"):
                self.names.append(t[1])
                self.parent.append(stack[-1] if stack else -1)
                stack.append(len(self.names) - 1)
                channels.append([])
            elif t and t[0] == "End":
                end = True
                stack.append(-9)
            elif t and t[0] == "OFFSET" and not end:
                self.offset.append([float(x) for x in t[1:4]])
            elif t and t[0] == "CHANNELS":
                channels[stack[-1]] = t[2:]
            elif t and t[0] == "}":
                if stack.pop() == -9:
                    end = False
            i += 1
        data = np.array([[float(x) for x in l.split()] for l in lines[i + 3:] if l.strip()])[1::step]
        self.offset = np.array(self.offset)
        self.frames = len(data)
        self.index = {n: k for k, n in enumerate(self.names)}
        n = len(self.names)
        self.world = np.zeros((self.frames, n, 3, 3))
        self.pos = np.zeros((self.frames, n, 3))
        at = 0
        for j in range(n):
            local = np.tile(np.eye(3), (self.frames, 1, 1))
            shift = np.tile(self.offset[j], (self.frames, 1))
            for c in channels[j]:
                v = data[:, at]
                at += 1
                if c.endswith("position"):
                    shift[:, "XYZ".index(c[0])] = v
                else:
                    local = local @ axis_matrix(c[0], v)
            p = self.parent[j]
            if p < 0:
                self.world[:, j], self.pos[:, j] = local, shift
            else:
                self.world[:, j] = self.world[:, p] @ local
                self.pos[:, j] = self.pos[:, p] + (self.world[:, p] @ shift[..., None])[..., 0]

    def p(self, name):
        return self.pos[:, self.index[name]]

    def r(self, name):
        return self.world[:, self.index[name]]
