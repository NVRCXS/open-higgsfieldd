import * as THREE from "three";

import { box, cyl, damp, merge, part, radialTexture, smooth, solidMaterial } from "./parts";
import type { PartOptions } from "./parts";

/* PLACEHOLDER ASSETS: skinned characters modelled in code after the wardrobe
   references. The operative wears an open full-length leather coat, black tee,
   combat trousers and boots; the agents wear a charcoal suit, white shirt,
   black tie and earpiece. Both wear dark glasses. A GLB with the same bone
   names can replace the geometry without touching combat or animation. */

const BONES = {
  hips: [0, 0.97, 0, null],
  spine: [0, 1.1, 0, "hips"],
  head: [0, 1.55, 0, "spine"],
  armL: [0.2, 1.46, 0, "spine"],
  foreL: [0.2, 1.18, 0, "armL"],
  armR: [-0.2, 1.46, 0, "spine"],
  foreR: [-0.2, 1.18, 0, "armR"],
  thighL: [0.095, 0.93, 0, "hips"],
  shinL: [0.095, 0.5, 0, "thighL"],
  thighR: [-0.095, 0.93, 0, "hips"],
  shinR: [-0.095, 0.5, 0, "thighR"],
  coatBL: [0.1, 1.02, -0.06, "hips"],
  coatBR: [-0.1, 1.02, -0.06, "hips"],
  coatFL: [0.12, 1.02, 0.06, "hips"],
  coatFR: [-0.12, 1.02, 0.06, "hips"],
} as const;

type BoneName = keyof typeof BONES;
const NAMES = Object.keys(BONES) as BoneName[];
const id = (name: BoneName) => NAMES.indexOf(name);

type Skin = NonNullable<PartOptions["skin"]>;
const rigid = (name: BoneName): Skin => () => [[id(name), 1]];
/** Blends from `below` to `above` across a joint at height y. */
const joint = (below: BoneName, above: BoneName, y: number, half: number): Skin => (_x, py) => {
  const w = smooth(y - half, y + half, py);
  return [[id(below), 1 - w], [id(above), w]];
};

export type Role = "operative" | "agent" | "gunman" | "enforcer";

const SKIN = 0xb98a6c;
const HAIR = 0x0b0a0a;
const LEATHER = 0x15181a;
const WOOL = 0x24282d;
const CLOTH = 0x0d0f11;
const FLAT = 0.62;

type Profile = [number, number][];
const TORSO: Profile = [[0.212, 0.8], [0.2, 0.93], [0.178, 1.08], [0.2, 1.22], [0.224, 1.34], [0.226, 1.415], [0.2, 1.465], [0.13, 1.508], [0.06, 1.545]];

function radiusAt(profile: Profile, y: number) {
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1];
    const [r1, y1] = profile[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return profile[profile.length - 1][0];
}

const lathe = (profile: Profile, seg = 28, from = 0, length = Math.PI * 2) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, from, length);

const grow = (profile: Profile, by: number): Profile => profile.map(([r, y]) => [r + by, y]);

/** A strip that hugs the chest between two edges: shirt front, tie, lapels. */
function decal(profile: Profile, y0: number, y1: number, left: (y: number) => number, right: (y: number) => number, lift: number) {
  const rows = 12;
  const cols = 4;
  const g = new THREE.PlaneGeometry(1, 1, cols, rows);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = y0 + (p.getY(i) + 0.5) * (y1 - y0);
    const x = left(y) + (p.getX(i) + 0.5) * (right(y) - left(y));
    const r = radiusAt(profile, y);
    p.setXYZ(i, x, y, Math.sqrt(Math.max(0, r * r - x * x)) * FLAT + lift);
  }
  g.computeVertexNormals();
  return g;
}

/** One smooth surface from brow to chin: a sphere with a tapered jaw. */
function skull() {
  const g = new THREE.SphereGeometry(1, 28, 22);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const down = Math.max(0, -y);
    const front = Math.max(0, p.getZ(i));
    p.setXYZ(i, p.getX(i) * (1 + down * (0.9 - down) * 0.35), y, p.getZ(i) + front * down * (1 - down * 0.4) * 0.35 + (y < -0.6 ? front * 0.1 : 0));
  }
  g.computeVertexNormals();
  return g;
}

function head(operative: boolean) {
  const skin = rigid("head");
  const on = (g: THREE.BufferGeometry, color: number, pos: [number, number, number], scale?: [number, number, number], rough = 0.55, rot?: [number, number, number], glow = 0) =>
    part(g, color, { pos, scale, rough, rot, glow, skin });
  const ball = (d = 20) => new THREE.SphereGeometry(1, d, Math.round(d * 0.7));
  const out = [
    on(cyl(0.052, 0.062, 0.14, 16), SKIN, [0, 1.555, -0.008]),
    on(skull(), SKIN, [0, 1.703, 0.004], [0.075, 0.114, 0.094]),
    on(ball(10), SKIN, [0, 1.684, 0.098], [0.012, 0.024, 0.019], 0.55, [-0.25, 0, 0]),
    on(ball(10), 0x9a6655, [0, 1.643, 0.092], [0.022, 0.0055, 0.008]),
    on(ball(), HAIR, [0, 1.742, -0.016], operative ? [0.084, 0.096, 0.1] : [0.081, 0.09, 0.098], 0.28),
    on(ball(12), HAIR, [0, 1.79, 0.022], [0.066, 0.034, 0.072], 0.28),
    on(box(0.02, 0.05, 0.03), HAIR, [0.073, 1.715, 0.012], undefined, 0.3),
    on(box(0.02, 0.05, 0.03), HAIR, [-0.073, 1.715, 0.012], undefined, 0.3),
    on(box(0.024, 0.006, 0.008), 0x050607, [0, 1.717, 0.103], undefined, 0.1),
  ];
  for (const s of [-1, 1]) {
    out.push(on(ball(10), SKIN, [s * 0.078, 1.69, -0.004], [0.012, 0.027, 0.018]));
    out.push(
      operative
        ? on(ball(14), 0x030506, [s * 0.036, 1.713, 0.088], [0.034, 0.016, 0.016], 0.04, [0, s * 0.35, s * 0.1])
        : on(box(0.054, 0.029, 0.01), 0x030506, [s * 0.035, 1.71, 0.092], undefined, 0.04, [0, s * 0.3, 0]),
    );
    out.push(on(box(0.004, 0.008, 0.1), 0x050607, [s * 0.075, 1.716, 0.042], undefined, 0.1, [0, s * 0.1, 0]));
  }
  if (!operative) {
    out.push(on(ball(8), 0x111418, [0.09, 1.686, 0.004], [0.007, 0.011, 0.009], 0.2));
    out.push(on(ball(6), 0x5affc8, [0.096, 1.688, 0.006], [0.003, 0.003, 0.003], 0.2, undefined, 4));
  }
  return out;
}

function limbs(operative: boolean) {
  const sleeve = operative ? LEATHER : WOOL;
  const sleeveRough = operative ? 0.27 : 0.85;
  const trouser = operative ? CLOTH : WOOL;
  const out: THREE.BufferGeometry[] = [];
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? 1 : -1;
    const arm = joint(`fore${side}`, `arm${side}`, 1.18, 0.05);
    const leg: Skin = (x, y, z) => (y > 0.86 ? joint(`thigh${side}`, "hips", 0.93, 0.07)(x, y, z) : joint(`shin${side}`, `thigh${side}`, 0.5, 0.06)(x, y, z));
    const w = operative ? 0.008 : 0;
    out.push(
      part(lathe([[0.046 + w, 0.905], [0.05 + w, 0.95], [0.053 + w, 1.1], [0.057 + w, 1.18], [0.06 + w, 1.3], [0.07 + w, 1.4], [0.058 + w, 1.455], [0.03 + w, 1.486], [0, 1.494]], 14), sleeve, { pos: [s * 0.2, 0, 0], rough: sleeveRough, skin: arm }),
      part(new THREE.SphereGeometry(1, 12, 9), SKIN, { pos: [s * 0.2, 0.862, 0.012], scale: [0.027, 0.056, 0.042], rough: 0.55, skin: rigid(`fore${side}`) }),
      part(new THREE.SphereGeometry(1, 8, 6), SKIN, { pos: [s * 0.185, 0.875, 0.045], scale: [0.013, 0.034, 0.014], rough: 0.55, skin: rigid(`fore${side}`) }),
      part(lathe([[0.062, 0.1], [0.066, 0.3], [0.072, 0.44], [0.074, 0.52], [0.086, 0.7], [0.1, 0.88], [0.094, 0.98], [0, 1.02]], 16), trouser, { pos: [s * 0.095, 0, 0], rough: 0.85, skin: leg }),
    );
    const shin = rigid(`shin${side}`);
    if (operative) {
      out.push(
        part(cyl(0.077, 0.066, 0.25, 14), 0x121314, { pos: [s * 0.095, 0.205, 0], rough: 0.35, skin: shin }),
        part(new THREE.SphereGeometry(1, 14, 10), 0x121314, { pos: [s * 0.095, 0.065, 0.055], scale: [0.058, 0.062, 0.135], rough: 0.32, skin: shin }),
        part(cyl(1, 1, 0.034, 20), 0x060707, { pos: [s * 0.095, 0.017, 0.055], scale: [0.061, 1, 0.14], rough: 0.9, skin: shin }),
        /* Cuff strap, epaulette, thigh webbing. */
        part(cyl(0.061, 0.061, 0.022, 14), 0x0b0c0d, { pos: [s * 0.2, 0.95, 0], rough: 0.25, skin: rigid(`fore${side}`) }),
        part(box(0.1, 0.014, 0.045), 0x0e1011, { pos: [s * 0.175, 1.505, 0], rot: [0, 0, s * -0.5], rough: 0.25, skin: rigid("spine") }),
        part(cyl(0.093, 0.09, 0.022, 14), 0x050606, { pos: [s * 0.095, 0.7, 0], rough: 0.7, skin: rigid(`thigh${side}`) }),
        part(cyl(0.098, 0.096, 0.022, 14), 0x050606, { pos: [s * 0.095, 0.78, 0], rough: 0.7, skin: rigid(`thigh${side}`) }),
      );
    } else {
      out.push(
        part(cyl(0.05, 0.05, 0.02, 14), 0xdfe3e6, { pos: [s * 0.2, 0.9, 0], rough: 0.7, skin: rigid(`fore${side}`) }),
        part(new THREE.SphereGeometry(1, 14, 10), 0x08090a, { pos: [s * 0.095, 0.052, 0.055], scale: [0.048, 0.048, 0.14], rough: 0.14, skin: shin }),
        part(cyl(1, 1, 0.02, 20), 0x040505, { pos: [s * 0.095, 0.01, 0.055], scale: [0.049, 1, 0.142], rough: 0.9, skin: shin }),
      );
    }
  }
  return out;
}

function operativeBody() {
  const spine = joint("hips", "spine", 1.08, 0.07);
  const flat: [number, number, number] = [1, 1, FLAT];
  const coat = grow(TORSO.slice(2), 0.022);
  const out = [
    part(lathe(grow(TORSO.slice(1), -0.006)), CLOTH, { scale: flat, rough: 0.8, skin: spine }),
    /* Upper coat, open down the front. */
    part(lathe(coat, 28, 0.42, Math.PI * 2 - 0.84), LEATHER, { scale: flat, rough: 0.26, skin: spine }),
    part(cyl(0.186, 0.19, 0.045, 26), 0x050606, { pos: [0, 1.0, 0], scale: [1, 1, FLAT + 0.02], rough: 0.5, skin: rigid("hips") }),
    part(box(0.07, 0.042, 0.02), 0x24282a, { pos: [0, 1.0, 0.126], rough: 0.2, skin: rigid("hips") }),
    part(lathe([[0.098, 1.49], [0.082, 1.56], [0.09, 1.575]], 20, 0.75, Math.PI * 2 - 1.5), LEATHER, { scale: [1, 1, 0.88], pos: [0, 0, -0.012], rough: 0.25, skin: rigid("spine") }),
  ];
  for (const s of [-1, 1]) {
    const a = (y: number) => s * (0.05 + (1.5 - y) * 0.1);
    const b = (y: number) => s * (0.075 + Math.sin(smooth(1.18, 1.5, y) * Math.PI * 0.8) * 0.055);
    out.push(part(decal(grow(TORSO, 0.022), 1.18, 1.5, s > 0 ? a : b, s > 0 ? b : a, 0.008), 0x1b1f21, { rough: 0.22, skin: rigid("spine") }));
    /* Skirt half, split at the back. Weights fade from belt to hem, front to back. */
    const L = s > 0;
    const back = id(L ? "coatBL" : "coatBR");
    const front = id(L ? "coatFL" : "coatFR");
    const skirt: Skin = (x, y, z) => {
      const hang = smooth(1.04, 0.78, y);
      const f = smooth(-0.1, 0.12, z / Math.max(0.6, Math.hypot(x, z) / 0.2));
      return [[id("hips"), 1 - hang], [front, hang * f], [back, hang * (1 - f)]];
    };
    const rows: Profile = [];
    for (let i = 0; i <= 10; i++) rows.push([0.325 - (i / 10) * 0.12 - Math.sin((i / 10) * Math.PI) * 0.012, 0.34 + (i / 10) * 0.75]);
    const g = lathe(rows, 16, L ? 0.4 : Math.PI + 0.02, Math.PI - 0.42);
    out.push(part(g, LEATHER, { scale: [1, 1, 0.74], rough: 0.27, skin: skirt }));
  }
  return out;
}

function agentBody() {
  const flat: [number, number, number] = [1, 1, FLAT];
  const spine = joint("hips", "spine", 1.08, 0.07);
  const chest = rigid("spine");
  const v = (y: number) => Math.max(0, (y - 1.19) / 0.31) * 0.062;
  const out = [
    part(lathe(TORSO), WOOL, { scale: flat, rough: 0.85, skin: spine }),
    part(decal(TORSO, 1.19, 1.515, (y) => -v(y), v, 0.007), 0xe4e8ea, { rough: 0.7, skin: chest }),
    part(decal(TORSO, 1.2, 1.5, (y) => -Math.min(v(y) * 0.9, 0.021 - (y - 1.2) * 0.022), (y) => Math.min(v(y) * 0.9, 0.021 - (y - 1.2) * 0.022), 0.013), 0x08090b, { rough: 0.45, skin: chest }),
    part(box(0.03, 0.03, 0.018), 0x08090b, { pos: [0, 1.512, 0.076], rough: 0.45, skin: chest }),
    part(lathe([[0.074, 1.5], [0.066, 1.555]], 18), 0xe4e8ea, { rough: 0.7, skin: chest }),
    part(cyl(0.007, 0.007, 0.006, 8), 0x050607, { rot: [Math.PI / 2, 0, 0], pos: [0, 1.13, 0.124], rough: 0.2, skin: chest }),
    part(box(0.05, 0.006, 0.008), 0x3a4047, { pos: [0.1, 1.33, 0.127], rot: [0, 0.35, 0.05], rough: 0.8, skin: chest }),
  ];
  for (const s of [-1, 1]) {
    const inner = (y: number) => s * v(y);
    const outer = (y: number) => s * (v(y) + 0.045 * smooth(1.19, 1.4, y) * (1 - smooth(1.44, 1.5, y) * 0.7));
    out.push(part(decal(TORSO, 1.19, 1.5, s > 0 ? inner : outer, s > 0 ? outer : inner, 0.01), 0x2e3339, { rough: 0.8, skin: chest }));
    out.push(part(box(0.075, 0.02, 0.012), 0x1c2024, { pos: [s * 0.125, 0.93, 0.103], rot: [0, s * 0.45, 0], rough: 0.85, skin: rigid("hips") }));
  }
  return out;
}

function buildGeometry(role: Role) {
  const operative = role === "operative";
  const parts = [...head(operative), ...limbs(operative), ...(operative ? operativeBody() : agentBody())];
  if (role === "gunman") {
    const grip = rigid("foreR");
    parts.push(part(box(0.026, 0.19, 0.036), 0x14171a, { pos: [-0.2, 0.77, 0.045], rough: 0.2, skin: grip }));
    parts.push(part(box(0.024, 0.036, 0.09), 0x0a0c0e, { pos: [-0.2, 0.85, 0.01], rough: 0.4, skin: grip }));
  }
  return merge(parts);
}

const geometryCache = new Map<Role, THREE.BufferGeometry>();

/* ---------- poses and clips ---------- */

type V3 = [number, number, number];
export type Pose = Partial<Record<BoneName, V3>> & { y?: number };
export interface Clip {
  length: number;
  keys: [number, Pose][];
  /** How sharply bones chase each key. */
  rate?: number;
}

const GUARD: Pose = {
  spine: [0.1, -0.32, 0], head: [-0.02, 0.3, 0],
  armL: [-1.05, 0, 0.12], foreL: [-1.55, 0, -0.25], armR: [-0.65, 0, -0.22], foreR: [-1.95, 0, 0.3],
  thighL: [-0.38, 0, 0.1], shinL: [0.42, 0, 0], thighR: [0.2, 0, -0.14], shinR: [0.42, 0, 0], y: -0.06,
};
const IDLE: Pose = {
  spine: [0.02, 0, 0], armL: [0.05, 0, 0.16], foreL: [-0.28, 0, 0], armR: [0.05, 0, -0.16], foreR: [-0.28, 0, 0],
  thighL: [0, 0, 0.07], thighR: [0, 0, -0.07],
};
const AIM: Pose = {
  spine: [0.02, -0.5, 0], head: [0, 0.48, 0], armR: [-1.52, 0.42, 0], foreR: [-0.06, 0, 0], armL: [-0.1, 0, 0.2], foreL: [-0.5, 0, 0],
  thighL: [-0.25, 0, 0.1], shinL: [0.2, 0, 0], thighR: [0.2, 0, -0.12], shinR: [0.15, 0, 0], y: -0.03,
};
const WIND: Pose = {
  spine: [0, -0.85, 0], head: [0, 0.75, 0], armR: [-0.55, 0, -0.75], foreR: [-2.15, 0, 0], armL: [-1.1, 0, 0.1], foreL: [-1.5, 0, 0],
  thighL: [-0.45, 0, 0.1], shinL: [0.5, 0, 0], thighR: [0.35, 0, -0.1], shinR: [0.3, 0, 0], y: -0.07,
};

export const CLIPS = {
  jab: { length: 0.3, rate: 34, keys: [[0, { ...GUARD, spine: [0.05, -0.6, 0] }], [0.05, { ...GUARD, spine: [0.16, 0.0, 0], armL: [-1.55, -0.1, 0.05], foreL: [-0.05, 0, 0], thighL: [-0.7, 0, 0.1], shinL: [0.55, 0, 0], thighR: [0.5, 0, -0.1], y: -0.1 }], [0.2, GUARD]] },
  cross: { length: 0.34, rate: 34, keys: [[0, WIND], [0.07, { ...GUARD, spine: [0.18, 0.75, 0], head: [0, -0.6, 0], armR: [-1.55, 0.1, 0], foreR: [-0.04, 0, 0], armL: [-0.7, 0, 0.3], foreL: [-2, 0, 0], thighL: [-0.75, 0, 0.1], shinL: [0.6, 0, 0], thighR: [0.6, 0, -0.1], y: -0.12 }], [0.24, GUARD]] },
  kick: { length: 0.46, rate: 30, keys: [[0, { ...GUARD, thighR: [-1.2, 0, -0.3], shinR: [1.7, 0, 0], spine: [-0.1, 0.4, 0] }], [0.12, { spine: [-0.55, 0.5, 0.15], armL: [-0.8, 0, 0.7], foreL: [-1.3, 0, 0], armR: [0.5, 0, -0.7], foreR: [-0.9, 0, 0], thighR: [-1.75, 0, -0.35], shinR: [0.04, 0, 0], thighL: [0.12, 0, 0.05], shinL: [0.16, 0, 0], y: 0 }], [0.32, GUARD]] },
  launcher: { length: 0.55, rate: 28, keys: [[0, { ...WIND, spine: [0.5, -0.8, 0], armR: [0.5, 0, -0.3], foreR: [-1.4, 0, 0], thighL: [-0.95, 0, 0.1], shinL: [1.2, 0, 0], shinR: [0.9, 0, 0], y: -0.24 }], [0.13, { spine: [-0.28, 0.6, 0], head: [0.1, -0.4, 0], armR: [-2.5, 0, 0.1], foreR: [-0.7, 0, 0], armL: [0.3, 0, 0.35], foreL: [-1.3, 0, 0], thighL: [-0.1, 0, 0.05], shinL: [0.05, 0, 0], thighR: [0.35, 0, -0.1], shinR: [0.5, 0, 0], y: 0.08 }], [0.4, GUARD]] },
  heavy: { length: 0.72, rate: 26, keys: [[0, { ...WIND, spine: [-0.3, -1.05, 0], armR: [-2.6, 0, -0.5], foreR: [-1.3, 0, 0], armL: [-1.5, 0, 0.2], y: 0.02 }], [0.24, { spine: [0.65, 0.55, 0], head: [-0.4, -0.4, 0], armR: [-1.35, 0.1, 0], foreR: [-0.12, 0, 0], armL: [0.6, 0, 0.5], foreL: [-1, 0, 0], thighL: [-1.05, 0, 0.1], shinL: [1.05, 0, 0], thighR: [0.75, 0, -0.1], shinR: [0.45, 0, 0], y: -0.22 }], [0.52, GUARD]] },
  /* Airborne spinning kick; the game spins the root while it plays. */
  finisher: { length: 0.95, rate: 24, keys: [[0, { ...WIND, thighL: [-1, 0, 0.1], shinL: [1.3, 0, 0], thighR: [-0.5, 0, -0.1], shinR: [1.2, 0, 0], spine: [0.5, -0.8, 0], y: -0.26 }], [0.16, { spine: [-0.35, 0.5, 0.3], head: [0, -0.3, 0], armL: [-0.4, 0, 1.4], foreL: [-0.4, 0, 0], armR: [0.4, 0, -1.3], foreR: [-0.5, 0, 0], thighR: [-1.65, 0, -0.5], shinR: [0.03, 0, 0], thighL: [-0.5, 0, 0.2], shinL: [1.7, 0, 0], y: 0.1 }], [0.7, { ...GUARD, thighL: [-1.1, 0, 0.2], shinL: [1.5, 0, 0], thighR: [0.4, 0, -0.2], shinR: [1.4, 0, 0], armR: [0.3, 0, -0.9], foreR: [-0.3, 0, 0], y: -0.4 }]] },
  dodge: { length: 0.42, rate: 26, keys: [[0, { spine: [0.95, 0, 0], head: [-0.5, 0, 0], armL: [0.9, 0, 0.5], foreL: [-0.6, 0, 0], armR: [0.9, 0, -0.5], foreR: [-0.6, 0, 0], thighL: [-1.5, 0, 0.1], shinL: [1.5, 0, 0], thighR: [0.7, 0, -0.1], shinR: [0.6, 0, 0], y: -0.34 }], [0.3, GUARD]] },
  windup: { length: 9, rate: 12, keys: [[0, WIND]] },
  aim: { length: 9, rate: 12, keys: [[0, AIM]] },
  shoot: { length: 0.35, rate: 40, keys: [[0, { ...AIM, armR: [-1.85, 0.42, 0], foreR: [-0.35, 0, 0], spine: [-0.08, -0.55, 0] }], [0.1, AIM]] },
  staggerA: { length: 0.42, rate: 28, keys: [[0, { spine: [-0.45, 0.6, 0.1], head: [-0.3, 0.6, 0], armL: [-0.4, 0, 0.8], foreL: [-0.7, 0, 0], armR: [0.3, 0, -0.6], foreR: [-0.8, 0, 0], thighL: [-0.35, 0, 0.1], shinL: [0.6, 0, 0], thighR: [0.5, 0, -0.1], shinR: [0.3, 0, 0], y: -0.06 }], [0.26, GUARD]] },
  staggerB: { length: 0.42, rate: 28, keys: [[0, { spine: [0.6, -0.5, -0.1], head: [0.4, -0.5, 0], armL: [-0.5, 0, 0.3], foreL: [-1.6, 0, 0], armR: [-0.5, 0, -0.3], foreR: [-1.6, 0, 0], thighL: [-0.55, 0, 0.1], shinL: [0.9, 0, 0], thighR: [0.2, 0, -0.1], shinR: [0.6, 0, 0], y: -0.12 }], [0.26, GUARD]] },
  airborne: { length: 9, rate: 14, keys: [[0, { spine: [0.35, 0, 0], head: [0.5, 0, 0], armL: [-1.7, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-1.5, 0, -0.7], foreR: [-0.5, 0, 0], thighL: [-0.9, 0, 0.2], shinL: [0.5, 0, 0], thighR: [-0.5, 0, -0.25], shinR: [0.8, 0, 0], y: 0 }]] },
  lying: { length: 9, rate: 14, keys: [[0, { armL: [-0.3, 0, 1.1], foreL: [-0.4, 0, 0], armR: [-0.2, 0, -0.9], foreR: [-0.7, 0, 0], thighL: [-0.12, 0, 0.18], shinL: [0.2, 0, 0], thighR: [-0.5, 0, -0.1], shinR: [0.9, 0, 0] }]] },
  drop: { length: 9, rate: 18, keys: [[0, { spine: [0.1, 0, 0], armL: [-0.5, 0, 0.9], foreL: [-0.6, 0, 0], armR: [-0.5, 0, -0.9], foreR: [-0.6, 0, 0], thighL: [-0.5, 0, 0.1], shinL: [0.7, 0, 0], thighR: [-0.1, 0, -0.1], shinR: [0.4, 0, 0] }]] },
  land: { length: 0.5, rate: 24, keys: [[0, { spine: [0.75, 0, 0], head: [-0.5, 0, 0], armL: [-0.4, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-0.9, 0, -0.1], foreR: [-0.1, 0, 0], thighL: [-1.7, 0, 0.2], shinL: [1.9, 0, 0], thighR: [-0.5, 0, -0.2], shinR: [1.9, 0, 0], y: -0.45 }], [0.3, GUARD]] },
} satisfies Record<string, Clip>;

export type ClipName = keyof typeof CLIPS;
let contactShadow: THREE.Texture | undefined;

export class Fighter {
  readonly root = new THREE.Group();
  /** Tips the whole body over for knockdowns, pivoting at the hips. */
  private readonly pivot = new THREE.Group();
  private readonly bones: Record<BoneName, THREE.Bone>;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly shadow: THREE.Mesh;
  private clip: Clip | null = null;
  private clipTime = 0;
  private phase = 0;
  private coat = 0;
  private coatV = 0;
  private time = Math.random() * 9;
  private hipY = 0;

  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Backwards lean of the whole body in radians; -PI/2 is flat on the back. */
  tip = 0;
  /** Extra visual spin on top of the heading. */
  spin = 0;
  /** 1 for combat stance, 0 for standing at ease. */
  stance = 1;
  flash = 0;

  constructor(readonly role: Role, readonly scale: number) {
    let geometry = geometryCache.get(role);
    if (!geometry) geometryCache.set(role, (geometry = buildGeometry(role)));
    this.material = solidMaterial({ metalness: 0, side: role === "operative" ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 1.5 });
    const mesh = new THREE.SkinnedMesh(geometry, this.material);
    const bones = {} as Record<BoneName, THREE.Bone>;
    for (const name of NAMES) {
      const [x, y, z, parent] = BONES[name];
      const bone = (bones[name] = new THREE.Bone());
      bone.name = name;
      if (parent) {
        const [px, py, pz] = BONES[parent];
        bone.position.set(x - px, y - py, z - pz);
        bones[parent].add(bone);
      } else {
        bone.position.set(x, y, z);
        mesh.add(bone);
      }
    }
    this.bones = bones;
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(NAMES.map((n) => bones[n])));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
    mesh.position.y = -0.95;
    this.pivot.position.y = 0.95;
    this.pivot.add(mesh);
    contactShadow ??= radialTexture([[0, "rgba(0,0,0,.75)"], [0.55, "rgba(0,0,0,.4)"], [1, "rgba(0,0,0,0)"]]);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: contactShadow, transparent: true, depthWrite: false }),
    );
    this.root.name = `PLACEHOLDER_CHARACTER_${role.toUpperCase()}`;
    this.root.scale.setScalar(scale);
    this.root.add(this.pivot, this.shadow);
  }

  play(name: ClipName | null) {
    this.clip = name ? CLIPS[name] : null;
    this.clipTime = 0;
  }

  /** World position of a bone, for effects. */
  bonePosition(name: BoneName, out: THREE.Vector3) {
    return this.bones[name].getWorldPosition(out);
  }

  /** `forward` and `side` are local ground speeds in m/s. */
  animate(dt: number, forward: number, side: number, gust: number) {
    this.time += dt;
    this.clipTime += dt;
    if (this.clip && this.clipTime >= this.clip.length) this.clip = null;

    let pose: Pose;
    let rate = 13;
    const speed = Math.hypot(forward, side);
    if (this.clip) {
      pose = this.clip.keys[0][1];
      for (const [t, p] of this.clip.keys) if (this.clipTime >= t) pose = p;
      rate = this.clip.rate ?? 20;
    } else if (speed > 0.5) {
      this.phase += (speed / 1.05) * dt * (speed > 3 ? 1.55 : 2.1);
      pose = this.runPose(forward, side, speed);
      rate = 22;
    } else {
      const breathe = Math.sin(this.time * 2.1) * 0.025;
      const base = this.stance > 0.5 ? GUARD : IDLE;
      const s = base.spine ?? [0, 0, 0];
      pose = { ...base, spine: [s[0] + breathe, s[1], s[2]] };
      rate = 9;
    }

    const k = damp(rate, dt);
    for (const name of NAMES) {
      if (name.startsWith("coat")) continue;
      const [x, y, z] = pose[name] ?? ZERO;
      const r = this.bones[name].rotation;
      r.x += (x - r.x) * k;
      r.y += (y - r.y) * k;
      r.z += (z - r.z) * k;
    }
    this.hipY += ((pose.y ?? 0) - this.hipY) * k;
    this.bones.hips.position.y = 0.97 + this.hipY;
    if (this.role === "operative") this.swingCoat(dt, forward, gust);

    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.yaw + this.spin;
    this.pivot.rotation.x = this.tip;
    /* Lying down, the body's own thickness rests on the roof. */
    this.pivot.position.y = 0.95 + this.y / this.scale - Math.abs(Math.sin(this.tip)) * 0.81;
    this.shadow.position.y = 0.02;
    this.shadow.visible = this.y > -0.1 && this.y < 5;
    this.shadow.scale.setScalar(1 + Math.max(0, this.y) * 0.3);

    this.flash = Math.max(0, this.flash - dt * 9);
    this.material.emissive.setRGB(this.flash * 0.2, this.flash * 0.17, this.flash * 0.13);
  }

  private runPose(forward: number, side: number, speed: number): Pose {
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const amp = Math.min(1, speed / 5.5);
    const dir = forward < -0.5 ? -1 : 1;
    const strafe = Math.max(-1, Math.min(1, side / 4)) * 0.35;
    const swing = 0.35 + amp * 0.6;
    const lift = 0.35 + amp * 0.95;
    const lean = forward > 0 ? 0.08 + amp * 0.22 : -0.02;
    return {
      hips: [0, s * 0.12 * dir, 0],
      spine: [lean, -s * 0.28 * dir, 0],
      head: [-lean * 0.8, s * 0.16 * dir, 0],
      thighL: [-s * swing * dir - 0.18 * amp, 0, 0.05 + strafe * s],
      shinL: [0.15 + Math.max(0, c * dir) * lift, 0, 0],
      thighR: [s * swing * dir - 0.18 * amp, 0, -0.05 - strafe * s],
      shinR: [0.15 + Math.max(0, -c * dir) * lift, 0, 0],
      armL: [s * swing * 0.85 * dir - 0.1, 0, 0.16],
      foreL: [-0.9 - amp * 0.6, 0, 0],
      armR: [-s * swing * 0.85 * dir - 0.1, 0, -0.16],
      foreR: [-0.9 - amp * 0.6, 0, 0],
      y: -0.05 - Math.abs(s) * 0.05 * amp,
    };
  }

  /** The skirt trails movement on a spring and is shoved aside by the legs. */
  private swingCoat(dt: number, forward: number, gust: number) {
    const flap = Math.sin(this.time * 7.3) * 0.05 + Math.sin(this.time * 4.1) * 0.05;
    const target = Math.max(-0.2, Math.min(1.05, forward * 0.115)) + Math.abs(this.spin) * 0.12 + flap * (0.5 + gust + forward * 0.12);
    this.coatV += ((target - this.coat) * 60 - this.coatV * 8) * dt;
    this.coat += this.coatV * dt;
    const { thighL, thighR, coatBL, coatBR, coatFL, coatFR } = this.bones;
    coatBL.rotation.x = Math.max(this.coat, thighL.rotation.x * 0.9) + flap * 0.4;
    coatBR.rotation.x = Math.max(this.coat, thighR.rotation.x * 0.9) - flap * 0.4;
    coatFL.rotation.x = Math.min(this.coat * 0.7, thighL.rotation.x * 0.95);
    coatFR.rotation.x = Math.min(this.coat * 0.7, thighR.rotation.x * 0.95);
    const flare = 0.05 + Math.abs(this.coat) * 0.16 + gust * 0.05;
    coatBL.rotation.z = coatFL.rotation.z = flare;
    coatBR.rotation.z = coatFR.rotation.z = -flare;
  }

  dispose() {
    this.material.dispose();
  }
}

const ZERO: V3 = [0, 0, 0];
