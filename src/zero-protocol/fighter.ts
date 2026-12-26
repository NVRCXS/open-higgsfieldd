import * as THREE from "three";

import { box, characterMaterial, cyl, damp, FABRIC, merge, part, radialTexture, smooth } from "./parts";
import type { PartOptions } from "./parts";
import { detail, footGeometry, grow, hairGeometry, handParts, headGeometry, radiusAt, tube } from "./sculpt";
import type { Profile } from "./sculpt";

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

const SKIN = 0xb5836a;
const HAIR = 0x0d0b0b;
const LEATHER = 0x16191b;
const WOOL = 0x262a30;
const CLOTH = 0x0e1012;
const RUBBER = 0x070808;
const FLAT = 0.62;

const TORSO: Profile = [[0.208, 0.8], [0.2, 0.93], [0.179, 1.08], [0.202, 1.22], [0.226, 1.34], [0.227, 1.415], [0.2, 1.465], [0.13, 1.508], [0.06, 1.545]];
const SPINE = (() => joint("hips", "spine", 1.08, 0.07))();

/** A strip that hugs the chest between two edges: shirt front, tie, lapels. */
function decal(profile: Profile, y0: number, y1: number, left: (y: number) => number, right: (y: number) => number, lift: number) {
  const rows = Math.round(18 * detail.value);
  const cols = detail.value < 0.7 ? 4 : 6;
  const g = new THREE.PlaneGeometry(1, 1, cols, rows);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = y0 + (p.getY(i) + 0.5) * (y1 - y0);
    const x = left(y) + (p.getX(i) + 0.5) * (right(y) - left(y));
    const r = radiusAt(profile, y);
    /* Edges dip to the cloth beneath so a strip reads as having thickness. */
    const edge = Math.abs(p.getX(i)) > 0.49 ? 0.35 : 1;
    p.setXYZ(i, x, y, Math.sqrt(Math.max(0, r * r - x * x)) * FLAT + lift * edge);
  }
  g.computeVertexNormals();
  return g;
}

function head(operative: boolean) {
  const skin = rigid("head");
  const centre: [number, number, number] = [0, 1.703, 0.002];
  const on = (g: THREE.BufferGeometry, color: number, o: PartOptions = {}) => part(g, color, { rough: 0.52, skin, ...o });
  const ball = (d: number) => new THREE.SphereGeometry(1, d, Math.round(d * 0.7));
  const lip = new THREE.Color(0x8d5548);
  const beard = new THREE.Color(0x5d4a42);
  const brow = new THREE.Color(0x15100e);
  const flush = new THREE.Color(0xb06a55);
  const paint: PartOptions["paint"] = (x, wy, z, c) => {
    const y = wy - centre[1];
    const ax = Math.abs(x);
    if (z < 0.02) return;
    const stubble = smooth(-0.028, -0.05, y) * smooth(0.1, 0.05, ax) * (operative ? 0.5 : 0.24);
    c.lerp(beard, stubble);
    c.lerp(flush, 0.35 * Math.exp(-(((ax - 0.045) / 0.02) ** 2) - ((y + 0.016) / 0.018) ** 2) + 0.3 * Math.exp(-((x / 0.014) ** 2) - ((y + 0.028) / 0.012) ** 2));
    c.lerp(lip, 0.95 * Math.exp(-((x / 0.021) ** 4) - ((y + 0.0555) / 0.0092) ** 4));
    c.multiplyScalar(1 - 0.75 * Math.exp(-((x / 0.022) ** 4) - ((y + 0.0552) / 0.0016) ** 2));
    const by = 0.0285 + ax * 0.05 - Math.max(0, ax - 0.038) * 0.45;
    c.lerp(brow, 0.92 * smooth(0.009, 0.015, ax) * smooth(0.058, 0.05, ax) * Math.exp(-(((y - by) / 0.0048) ** 4)));
    c.multiplyScalar(1 - 0.3 * Math.exp(-(((ax - 0.032) / 0.018) ** 2) - ((y - 0.008) / 0.012) ** 2));
  };
  const out = [
    on(headGeometry(operative ? 64 : 52, operative ? 60 : 48), operative ? 0xa3735c : SKIN, { pos: centre, kind: FABRIC.skin, paint }),
    on(hairGeometry(operative ? 64 : 48, 36, operative ? 0.0135 : 0.008), HAIR, { pos: centre, kind: FABRIC.hair }),
    /* Neck, with the two muscles that run from the ears to the collar bones. */
    on(tube([[0.066, 1.46], [0.056, 1.52], [0.052, 1.57], [0.056, 1.64]], 8, 26, (a) => 0.0045 * Math.exp(-(((Math.abs(a) - 0.62) / 0.24) ** 2))), SKIN, {
      pos: [0, 0, -0.012], kind: FABRIC.skin, skin: joint("spine", "head", 1.55, 0.05),
    }),
  ];
  const lensY = 1.7125;
  for (const s of [-1, 1]) {
    out.push(on(new THREE.TorusGeometry(0.0135, 0.0042, 7, 16), SKIN, { pos: [s * 0.079, 1.697, -0.008], scale: [1, 1.65, 1], rot: [0, s * 1.25, s * -0.1], kind: FABRIC.skin }));
    out.push(on(ball(10), 0x96634f, { pos: [s * 0.0765, 1.695, -0.008], scale: [0.005, 0.02, 0.012], kind: FABRIC.skin }));
    if (operative) {
      /* Wraparound oval lenses in a thin gunmetal rim. */
      out.push(on(ball(22), 0x020303, { pos: [s * 0.0335, lensY, 0.0905], scale: [0.0315, 0.0158, 0.0115], rot: [0, s * 0.42, s * 0.13], rough: 0.03 }));
      out.push(on(new THREE.TorusGeometry(1, 0.055, 6, 32), 0x15181a, { pos: [s * 0.0335, lensY, 0.0905], scale: [0.0318, 0.0161, 0.03], rot: [0, s * 0.42, s * 0.13], rough: 0.18 }));
    } else {
      /* Squared lenses with rounded ends, browline bar on top. */
      out.push(on(new THREE.CapsuleGeometry(0.0145, 0.022, 4, 16), 0x020303, { pos: [s * 0.0325, lensY - 0.001, 0.0935], scale: [1, 1, 0.3], rot: [0, s * 0.3, Math.PI / 2], rough: 0.03 }));
      out.push(on(new THREE.CapsuleGeometry(0.0022, 0.048, 2, 6), 0x0d0f10, { pos: [s * 0.033, lensY + 0.0142, 0.0945], rot: [0, s * 0.3, Math.PI / 2], rough: 0.2 }));
    }
    out.push(on(box(0.0035, 0.007, 0.092), 0x0d0f10, { pos: [s * 0.0715, 1.7155, 0.035], rot: [0.03, s * -0.13, 0], rough: 0.18 }));
  }
  out.push(on(new THREE.CapsuleGeometry(0.0022, 0.012, 2, 6), 0x0d0f10, { pos: [0, lensY + 0.003, 0.1065], rot: [0, 0, Math.PI / 2], rough: 0.18 }));
  if (!operative) {
    out.push(on(ball(8), 0x15181c, { pos: [0.083, 1.69, 0.001], scale: [0.007, 0.01, 0.008], rough: 0.2 }));
    out.push(on(ball(6), 0x5affc8, { pos: [0.09, 1.692, 0.004], scale: [0.0025, 0.0025, 0.0025], glow: 4 }));
    /* Clear wire from the earpiece down into the collar. */
    const wire = new THREE.CatmullRomCurve3([[0.086, 1.688, -0.004], [0.078, 1.655, -0.02], [0.061, 1.625, -0.034], [0.053, 1.59, -0.04], [0.06, 1.545, -0.046]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    out.push(on(new THREE.TubeGeometry(wire, 20, 0.0018, 5), 0x9a9f9c, { rough: 0.3 }));
  }
  for (const g of out) g.translate(0, -0.024, 0);
  return out;
}

function limbs(operative: boolean) {
  const sleeve = operative ? LEATHER : WOOL;
  const sleeveKind = operative ? FABRIC.leather : FABRIC.wool;
  const out: THREE.BufferGeometry[] = [];
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? 1 : -1;
    const fore = rigid(`fore${side}`);
    const shin = rigid(`shin${side}`);
    const elbow = joint(`fore${side}`, `arm${side}`, 1.18, 0.055);
    /* The sleeve head follows the chest a little, which keeps shoulders set. */
    const arm: Skin = (x, y, z) => {
      if (y < 1.38) return elbow(x, y, z);
      const w = smooth(1.38, 1.49, y) * 0.45;
      return [[id(`arm${side}`), 1 - w], [id("spine"), w]];
    };
    const leg: Skin = (x, y, z) => (y > 0.86 ? joint(`thigh${side}`, "hips", 0.93, 0.07)(x, y, z) : joint(`shin${side}`, `thigh${side}`, 0.5, 0.06)(x, y, z));
    const w = operative ? 0.007 : 0;
    /* Creases bunch at the elbow and above the cuff. */
    const creases = (a: number, y: number) =>
      0.0034 * Math.sin(y * 150 + a * 2) * Math.exp(-(((y - 1.18) / 0.06) ** 2)) + 0.0026 * Math.sin(y * 190 - a * 1.5) * Math.exp(-(((y - 0.95) / 0.035) ** 2));
    /* Leans in to meet the chest so the shoulder is one line. */
    const set = (p: THREE.Vector3) => void (p.x -= s * 0.026 * smooth(1.22, 1.46, p.y));
    out.push(part(tube([[0.045 + w, 0.9], [0.049 + w, 0.95], [0.055 + w, 1.08], [0.056 + w, 1.18], [0.06 + w, 1.3], [0.066 + w, 1.39], [0.056 + w, 1.445], [0.03 + w, 1.474], [0, 1.48]], 34, 18, creases, undefined, undefined, set), sleeve, { pos: [s * 0.2, 0, 0], kind: sleeveKind, rough: operative ? 0.3 : 0.85, skin: arm }));
    for (const g of handParts(s)) out.push(part(g, SKIN, { pos: [s * 0.2, 0.872, 0.006], rough: 0.5, kind: FABRIC.skin, skin: fore }));

    const trouser = (a: number, y: number) => {
      const front = Math.exp(-((a / 0.12) ** 2));
      const fold = 0.004 * Math.sin(y * 120 + a * 2) * (Math.exp(-(((y - 0.5) / 0.05) ** 2)) + Math.exp(-(((y - (operative ? 0.35 : 0.14)) / 0.045) ** 2)));
      return fold + (operative ? 0 : front * 0.004 * smooth(0.95, 0.8, y));
    };
    out.push(part(tube(operative
      ? [[0.07, 0.28], [0.078, 0.34], [0.073, 0.44], [0.076, 0.52], [0.088, 0.7], [0.101, 0.86], [0.096, 0.97], [0.05, 1.02]]
      : [[0.064, 0.075], [0.065, 0.28], [0.07, 0.44], [0.074, 0.52], [0.087, 0.7], [0.1, 0.86], [0.096, 0.97], [0.05, 1.02]], 38, 22, trouser),
      operative ? CLOTH : WOOL, { pos: [s * 0.095, 0, 0], rough: 0.85, kind: operative ? FABRIC.cotton : FABRIC.wool, skin: leg }));

    if (operative) {
      out.push(
        part(tube([[0.055, 0.05], [0.057, 0.1], [0.064, 0.2], [0.074, 0.3], [0.076, 0.335]], 14, 20, (a, y) => 0.0025 * Math.sin(y * 170 + a) * Math.exp(-(((y - 0.12) / 0.04) ** 2))), 0x141516, { pos: [s * 0.095, 0, 0], rough: 0.4, kind: FABRIC.leather, skin: shin }),
        part(footGeometry(0.054, 0.098, 0.142), 0x141516, { pos: [s * 0.095, 0.03, 0.05], rough: 0.38, kind: FABRIC.leather, skin: shin }),
        part(footGeometry(0.058, 0.012, 0.148), RUBBER, { pos: [s * 0.095, 0.026, 0.05], rough: 0.9, skin: shin }),
        part(cyl(0.05, 0.052, 0.034, 16), RUBBER, { pos: [s * 0.095, 0.017, -0.04], rough: 0.9, skin: shin }),
        part(cyl(0.079, 0.079, 0.016, 20), 0x0c0d0e, { pos: [s * 0.095, 0.332, 0], rough: 0.5, skin: shin }),
        /* Cuff strap and buckle. */
        part(cyl(0.0605, 0.0605, 0.024, 18), 0x0f1112, { pos: [s * 0.2, 0.95, 0], rough: 0.3, kind: FABRIC.leather, skin: fore }),
        part(box(0.006, 0.02, 0.02), 0x3b4144, { pos: [s * 0.262, 0.95, 0.008], rough: 0.2, skin: fore }),
        part(tube([[0.05, -0.022], [0.054, 0], [0.05, 0.022]], 4, 14), 0x121415, { pos: [s * 0.165, 1.497, 0], rot: [0, 0, s * -0.52 - Math.PI / 2], scale: [0.16, 1, 0.5], rough: 0.3, kind: FABRIC.leather, skin: rigid("spine") }),
      );
      for (const y of [0.68, 0.76]) out.push(part(tube([[0.092, y - 0.012], [0.093, y + 0.012]], 1, 20), RUBBER, { pos: [s * 0.095, 0, 0], rough: 0.7, skin: rigid(`thigh${side}`) }));
      for (let i = 0; i < 6; i++) for (const d of [-1, 1]) {
        const y = 0.115 + i * 0.034;
        out.push(part(new THREE.CapsuleGeometry(0.0028, 0.032, 2, 5), 0x060606, { pos: [s * 0.095, y, 0.0605 + i * 0.0022 + (i === 0 ? 0.012 : 0)], rot: [0, 0, Math.PI / 2 + d * 0.35], rough: 0.7, skin: shin }));
      }
    } else {
      out.push(
        part(tube([[0.05, 0.885], [0.05, 0.92]], 2, 18), 0xe2e6e8, { pos: [s * 0.2, 0, 0], rough: 0.7, kind: FABRIC.cotton, skin: fore }),
        part(footGeometry(0.046, 0.078, 0.146), 0x0a0b0c, { pos: [s * 0.095, 0.022, 0.052], rough: 0.13, skin: shin }),
        part(footGeometry(0.049, 0.008, 0.15), RUBBER, { pos: [s * 0.095, 0.02, 0.052], rough: 0.6, skin: shin }),
        part(cyl(0.042, 0.043, 0.024, 16), RUBBER, { pos: [s * 0.095, 0.012, -0.045], rough: 0.6, skin: shin }),
      );
      for (let i = 0; i < 4; i++) out.push(part(new THREE.CapsuleGeometry(0.0022, 0.022, 2, 5), 0x040404, { pos: [s * 0.095, 0.09 - i * 0.0075, 0.058 + i * 0.017], rot: [0, 0, Math.PI / 2], rough: 0.6, skin: shin }));
      for (let i = 0; i < 3; i++) out.push(part(cyl(0.005, 0.005, 0.004, 8), RUBBER, { pos: [s * 0.2 + s * 0.02, 0.925 + i * 0.016, -0.047], rot: [Math.PI / 2, 0, 0], rough: 0.3, skin: fore }));
    }
  }
  return out;
}

/** Rounds a collar's front corners down so it opens in a curve. */
const taper = (base: number, gap: number, soft: number) => (p: THREE.Vector3) => {
  p.y = base + (p.y - base) * (0.25 + 0.75 * smooth(gap, gap + soft, Math.abs(Math.atan2(p.x, p.z))));
};

function operativeBody() {
  const flat: [number, number, number] = [1, 1, FLAT];
  const chest = rigid("spine");
  const coat = grow(TORSO.slice(2), 0.022);
  /* Chest and stomach under the tee. */
  const build = (a: number, y: number) =>
    0.009 * Math.exp(-(((Math.abs(a) - 0.5) / 0.35) ** 2) - ((y - 1.36) / 0.055) ** 2) - 0.004 * Math.exp(-((a / 0.12) ** 2)) * smooth(1.1, 1.3, y);
  const drape = (a: number, y: number) => 0.004 * Math.sin(y * 60 + a * 3) * Math.exp(-(((y - 1.12) / 0.06) ** 2)) + 0.003 * Math.sin(a * 9);
  const out = [
    part(tube(grow(TORSO.slice(1), -0.004), 30, 40, build), CLOTH, { scale: flat, rough: 0.85, kind: FABRIC.cotton, skin: SPINE }),
    part(new THREE.TorusGeometry(0.066, 0.0055, 6, 26), 0x090a0b, { pos: [0, 1.532, 0], rot: [Math.PI / 2 + 0.16, 0, 0], scale: [1, 0.86, 1], rough: 0.85, skin: chest }),
    part(tube(coat, 26, 44, drape, 0.42, Math.PI * 2 - 0.84), LEATHER, { scale: flat, rough: 0.3, kind: FABRIC.leather, skin: SPINE }),
    /* Yoke seam and waist seam across the back. */
    part(tube(grow([[0.224, 1.39], [0.2255, 1.4]], 0.0275), 1, 36, undefined, 1.9, Math.PI * 2 - 3.8), 0x0c0e0f, { scale: flat, rough: 0.35, skin: chest }),
    part(tube(grow([[0.183, 1.058], [0.1795, 1.092]], 0.026), 2, 44, undefined, 0.5, Math.PI * 2 - 1), 0x121516, { scale: [1, 1, FLAT + 0.02], rough: 0.32, kind: FABRIC.leather, skin: SPINE }),
    part(tube([[0.188, 0.976], [0.188, 1.022]], 1, 36), RUBBER, { scale: [1, 1, FLAT + 0.015], rough: 0.55, skin: rigid("hips") }),
    part(box(0.058, 0.046, 0.014), 0x2d3336, { pos: [0, 1, 0.121], rough: 0.25, skin: rigid("hips") }),
    part(box(0.03, 0.026, 0.018), 0x0c0e0f, { pos: [0, 1, 0.122], rough: 0.3, skin: rigid("hips") }),
    /* Collar: stands, then folds over. */
    part(tube([[0.112, 1.478], [0.096, 1.515], [0.086, 1.55], [0.09, 1.572]], 8, 44, undefined, 0.5, Math.PI * 2 - 1, taper(1.478, 0.5, 0.75)), LEATHER, { scale: [1, 1, 0.9], pos: [0, 0, -0.012], rough: 0.3, kind: FABRIC.leather, skin: chest }),
    part(tube([[0.142, 1.496], [0.124, 1.52], [0.107, 1.552], [0.092, 1.574]], 8, 44, undefined, 0.6, Math.PI * 2 - 1.2, taper(1.496, 0.6, 0.6)), 0x1a1e20, { scale: [1, 1, 0.86], pos: [0, 0, -0.012], rough: 0.28, kind: FABRIC.leather, skin: chest }),
  ];
  for (const s of [-1, 1]) {
    const inner = (y: number) => s * (0.054 + (1.5 - y) * 0.09);
    const outer = (y: number) => s * (0.075 + Math.sin(smooth(1.14, 1.5, y) * Math.PI * 0.82) * 0.062);
    const open = (a: (y: number) => number, b: (y: number) => number): [(y: number) => number, (y: number) => number] => (s > 0 ? [a, b] : [b, a]);
    out.push(part(decal(grow(TORSO, 0.022), 1.14, 1.505, ...open(inner, outer), 0.012), 0x1c2022, { rough: 0.26, kind: FABRIC.leather, skin: chest }));
    for (const y of [1.12, 1.2]) out.push(part(cyl(0.0095, 0.0095, 0.006, 12), 0x07080a, { pos: [s * 0.1, y, 0.128], rot: [Math.PI / 2, 0, 0], rough: 0.2, skin: chest }));

    /* Skirt half, split at the back, falling in folds toward the hem. */
    const L = s > 0;
    const back = id(L ? "coatBL" : "coatBR");
    const front = id(L ? "coatFL" : "coatFR");
    const skirt: Skin = (x, y, z) => {
      const hang = smooth(1.04, 0.78, y);
      const f = smooth(-0.1, 0.12, z / Math.max(0.6, Math.hypot(x, z) / 0.2));
      return [[id("hips"), 1 - hang], [front, hang * f], [back, hang * (1 - f)]];
    };
    const folds = (a: number, y: number) => smooth(1.0, 0.45, y) * (0.013 * Math.sin(a * 7 + 0.6) + 0.006 * Math.sin(a * 13 + y * 4));
    const g = tube([[0.306, 0.335], [0.276, 0.55], [0.238, 0.8], [0.206, 1.0], [0.202, 1.09]], 26, 30, folds, L ? 0.4 : Math.PI + 0.02, Math.PI - 0.42);
    out.push(part(g, LEATHER, { scale: [1, 1, 0.74], rough: 0.3, kind: FABRIC.leather, skin: skirt }));
    out.push(part(box(0.085, 0.016, 0.01), 0x0d0f10, { pos: [s * 0.192, 0.94, 0.066], rot: [0, s * 1.05, s * 0.5], rough: 0.3, skin: rigid("hips") }));
  }
  return out;
}

function agentBody() {
  const flat: [number, number, number] = [1, 1, FLAT];
  const chest = rigid("spine");
  const v = (y: number) => Math.max(0, (y - 1.17) / 0.335) * 0.066;
  const tie = (y: number) => Math.min(v(y) * 0.9, 0.024 - Math.max(0, y - 1.2) * 0.035);
  /* A closed jacket pulls into creases at its one fastened button. */
  const pull = (a: number, y: number) =>
    0.0035 * Math.sin((y - 1.13) * 95 * Math.sign(a || 1) + Math.abs(a) * 7) * Math.exp(-(((y - 1.13) / 0.07) ** 2) - ((Math.abs(a) - 0.45) / 0.35) ** 2) + smooth(1.05, 0.82, y) * 0.004 * Math.sin(a * 5);
  const out = [
    part(tube(TORSO, 40, 44, pull), WOOL, {
      /* The top of the form shows inside the open collar, so it is shirt. */
      paint: (_x, y, _z, c) => void (y > 1.535 && c.set(0xdfe4e6)),
      scale: flat, rough: 0.85, kind: FABRIC.wool, skin: SPINE }),
    part(decal(TORSO, 1.17, 1.515, (y) => -v(y), v, 0.007), 0xdfe4e6, { rough: 0.7, kind: FABRIC.cotton, skin: chest }),
    part(decal(TORSO, 1.18, 1.497, (y) => -tie(y), tie, 0.015), 0x0a0b0e, { rough: 0.42, kind: FABRIC.cotton, skin: chest }),
    part(new THREE.CylinderGeometry(0.0175, 0.0115, 0.032, 12), 0x0b0c0f, { pos: [0, 1.505, 0.0935], scale: [1, 1, 0.7], rot: [-0.35, 0, 0], rough: 0.42, kind: FABRIC.cotton, skin: chest }),
    part(cyl(0.0085, 0.0085, 0.006, 14), 0x08090a, { rot: [Math.PI / 2, 0, 0], pos: [0, 1.12, 0.119], rough: 0.2, skin: chest }),
    part(box(0.055, 0.008, 0.006), 0x1d2126, { pos: [0.108, 1.335, 0.126], rot: [0, 0.4, 0.06], rough: 0.8, skin: chest }),
    /* Jacket collar and centre back seam. */
    part(tube([[0.125, 1.492], [0.098, 1.52], [0.079, 1.545]], 5, 40, undefined, 0.6, Math.PI * 2 - 1.2, taper(1.492, 0.6, 0.6)), WOOL, { scale: [1, 1, 0.84], pos: [0, 0, -0.008], rough: 0.85, kind: FABRIC.wool, skin: chest }),
    part(tube([[0.073, 1.49], [0.067, 1.535], [0.064, 1.562]], 5, 40, undefined, 0.16, Math.PI * 2 - 0.32, taper(1.49, 0.1, 0.45)), 0xe4e8ea, { pos: [0, 0, -0.008], rough: 0.7, kind: FABRIC.cotton, skin: chest }),
  ];
  for (const s of [-1, 1]) {
    const inner = (y: number) => s * v(y);
    const outer = (y: number) => s * (v(y) + 0.05 * smooth(1.17, 1.4, y) * (1 - smooth(1.43, 1.5, y) * 0.75));
    out.push(part(decal(TORSO, 1.17, 1.503, s > 0 ? inner : outer, s > 0 ? outer : inner, 0.0125), 0x2d3238, { rough: 0.8, kind: FABRIC.wool, skin: chest }));
    /* Shirt collar point. */
    out.push(part(new THREE.ConeGeometry(0.021, 0.05, 4), 0xe4e8ea, { pos: [s * 0.034, 1.512, 0.086], scale: [1, 1, 0.22], rot: [-0.45, s * 0.5, Math.PI + s * 0.5], rough: 0.7, kind: FABRIC.cotton, skin: chest }));
    out.push(part(box(0.082, 0.026, 0.008), 0x22262b, { pos: [s * 0.128, 0.945, 0.0985], rot: [0, s * 0.5, s * 0.03], rough: 0.85, kind: FABRIC.wool, skin: rigid("hips") }));
  }
  return out;
}

function buildGeometry(role: Role) {
  const operative = role === "operative";
  const parts = [...head(operative), ...limbs(operative), ...(operative ? operativeBody() : agentBody())];
  if (role === "gunman") {
    const grip = rigid("foreR");
    parts.push(
      part(box(0.024, 0.17, 0.03), 0x1a1d20, { pos: [-0.192, 0.755, 0.05], rough: 0.22, skin: grip }),
      part(box(0.022, 0.15, 0.022), 0x0a0c0e, { pos: [-0.192, 0.765, 0.026], rough: 0.35, skin: grip }),
      part(cyl(0.007, 0.007, 0.02, 10), 0x050607, { pos: [-0.192, 0.665, 0.052], rough: 0.2, skin: grip }),
      part(box(0.022, 0.036, 0.085), 0x0a0c0e, { pos: [-0.192, 0.835, -0.005], rough: 0.5, skin: grip }),
    );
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
  windup: { length: 9, rate: 12, keys: [[0, WIND]] },
  elbow: { length: 0.4, rate: 32, keys: [[0, { ...GUARD, spine: [0.1, 0.7, 0], armR: [-0.9, 0, -1.2], foreR: [-2.3, 0, 0] }], [0.07, { ...GUARD, spine: [0.22, -0.85, 0], head: [0, 0.6, 0], armL: [-1.45, 0.9, 0.6], foreL: [-2.35, 0, 0], armR: [0.4, 0, -0.4], foreR: [-1.8, 0, 0], thighL: [-0.85, 0, 0.1], shinL: [0.75, 0, 0], thighR: [0.55, 0, -0.1], y: -0.13 }], [0.28, GUARD]] },
  backfist: { length: 0.5, rate: 28, keys: [[0, { ...GUARD, spine: [0.1, 0.8, 0], armR: [-1.2, 0.9, 0], foreR: [-1.8, 0, 0] }], [0.1, { spine: [-0.05, -0.7, 0], head: [0, 0.4, 0], armR: [-0.35, 0, -1.55], foreR: [-0.1, 0, 0], armL: [-0.5, 0, 0.5], foreL: [-1.9, 0, 0], thighL: [-0.35, 0, 0.25], shinL: [0.4, 0, 0], thighR: [0.3, 0, -0.3], shinR: [0.3, 0, 0], y: -0.08 }], [0.36, GUARD]] },
  sweep: { length: 0.6, rate: 26, keys: [[0, { spine: [0.7, 0.4, 0], head: [-0.4, 0, 0], armL: [-0.7, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-0.9, 0, -0.3], foreR: [-0.1, 0, 0], thighL: [-1.9, 0, 0.2], shinL: [2.2, 0, 0], thighR: [-1.35, 0, -0.75], shinR: [0.05, 0, 0], y: -0.56 }], [0.42, GUARD]] },
  axe: { length: 0.72, rate: 26, keys: [[0, { spine: [0.9, 0, 0], head: [0.3, 0, 0], armL: [-1, 0, 0.4], foreL: [-1.6, 0, 0], armR: [-1, 0, -0.4], foreR: [-1.6, 0, 0], thighL: [-1.8, 0, 0.1], shinL: [2, 0, 0], thighR: [-1.8, 0, -0.1], shinR: [2, 0, 0] }], [0.2, { spine: [-0.1, 0.3, 0], armL: [-0.4, 0, 1.2], foreL: [-0.4, 0, 0], armR: [0.4, 0, -1.2], foreR: [-0.4, 0, 0], thighR: [-2.3, 0, -0.1], shinR: [0.05, 0, 0], thighL: [0.15, 0, 0.1], shinL: [0.5, 0, 0] }], [0.29, { spine: [0.45, 0.2, 0], armL: [0.5, 0, 0.7], foreL: [-0.6, 0, 0], armR: [0.6, 0, -0.7], foreR: [-0.6, 0, 0], thighR: [-0.75, 0, -0.1], shinR: [0.02, 0, 0], thighL: [0.35, 0, 0.1], shinL: [0.9, 0, 0], y: -0.2 }], [0.52, GUARD]] },
  hurricane: { length: 0.86, rate: 24, keys: [[0, { ...WIND, y: -0.2 }], [0.1, { spine: [-0.3, 0.2, 0.25], head: [0, -0.2, 0], armL: [-0.3, 0, 1.45], foreL: [-0.2, 0, 0], armR: [-0.3, 0, -1.45], foreR: [-0.2, 0, 0], thighR: [-1.55, 0, -0.45], shinR: [0.03, 0, 0], thighL: [-0.9, 0, 0.1], shinL: [1.9, 0, 0] }], [0.62, { ...GUARD, y: -0.3 }]] },
  knee: { length: 0.68, rate: 26, keys: [[0, { ...GUARD, spine: [0.5, 0, 0], thighL: [-0.9, 0, 0.1], shinL: [1.4, 0, 0], thighR: [-0.4, 0, -0.1], shinR: [1.2, 0, 0], y: -0.24 }], [0.08, { spine: [-0.45, 0, 0], head: [-0.3, 0, 0], armL: [0.7, 0, 0.8], foreL: [-0.2, 0, 0], armR: [0.7, 0, -0.8], foreR: [-0.2, 0, 0], thighR: [-1.9, 0, -0.1], shinR: [0.05, 0, 0], thighL: [-0.5, 0, 0.1], shinL: [1.1, 0, 0] }], [0.3, { spine: [0.6, 0, 0], armL: [-0.8, 0, 0.4], foreL: [-1, 0, 0], armR: [-0.8, 0, -0.4], foreR: [-1, 0, 0], thighL: [-1.4, 0, 0.1], shinL: [1.7, 0, 0], thighR: [-1.4, 0, -0.1], shinR: [1.7, 0, 0] }], [0.48, GUARD]] },
  palms: { length: 0.72, rate: 32, keys: [[0, { ...WIND, spine: [0.2, -0.5, 0], armL: [0.4, 0, 0.3], foreL: [-2.1, 0, 0], armR: [0.4, 0, -0.3], foreR: [-2.1, 0, 0], y: -0.2 }], [0.16, { spine: [0.35, 0, 0], head: [-0.3, 0, 0], armL: [-1.6, -0.12, 0.05], foreL: [-0.03, 0, 0], armR: [-1.6, 0.12, -0.05], foreR: [-0.03, 0, 0], thighL: [-1.1, 0, 0.1], shinL: [1.05, 0, 0], thighR: [0.75, 0, -0.1], shinR: [0.2, 0, 0], y: -0.24 }], [0.52, GUARD]] },
  dash: { length: 0.42, rate: 38, keys: [[0, { ...GUARD, spine: [0.45, 0.8, 0], head: [-0.3, -0.7, 0], armR: [-1.55, 0.1, 0], foreR: [-0.02, 0, 0], armL: [0.7, 0, 0.4], foreL: [-0.9, 0, 0], thighL: [-1.25, 0, 0.1], shinL: [0.9, 0, 0], thighR: [0.95, 0, -0.1], shinR: [0.25, 0, 0], y: -0.22 }], [0.28, GUARD]] },
  slide: { length: 0.62, rate: 30, keys: [[0, { hips: [-0.75, 0, 0], spine: [0.15, 0.3, 0], head: [0.4, 0, 0], armL: [0.6, 0, 0.9], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -0.9], foreR: [-0.8, 0, 0], thighR: [-0.85, 0, -0.1], shinR: [0.02, 0, 0], thighL: [-0.9, 0, 0.35], shinL: [2, 0, 0], y: -0.62 }], [0.42, GUARD]] },
  flyingKnee: { length: 0.62, rate: 26, keys: [[0, { spine: [0.35, -0.2, 0], armL: [-1.8, 0, 0.3], foreL: [-1.4, 0, 0], armR: [0.6, 0, -0.4], foreR: [-1.6, 0, 0], thighR: [-2, 0, -0.05], shinR: [2.2, 0, 0], thighL: [0.55, 0, 0.1], shinL: [0.6, 0, 0] }], [0.44, GUARD]] },
  flyingKick: { length: 0.74, rate: 26, keys: [[0, { ...GUARD, thighL: [-1.4, 0, 0.1], shinL: [1.6, 0, 0], thighR: [0.4, 0, -0.1], shinR: [1.1, 0, 0] }], [0.14, { hips: [-0.5, 0.5, 0], spine: [-0.1, 0.3, 0.1], head: [0.4, -0.7, 0], armL: [-0.7, 0, 0.7], foreL: [-1.5, 0, 0], armR: [0.7, 0, -0.9], foreR: [-0.5, 0, 0], thighR: [-1.15, 0, -0.15], shinR: [0.02, 0, 0], thighL: [-1.3, 0, 0.3], shinL: [2.2, 0, 0] }], [0.54, GUARD]] },
  airOne: { length: 0.34, rate: 34, keys: [[0, { ...GUARD, spine: [0.2, 0.6, 0], armR: [-1.7, 0.1, 0], foreR: [-0.05, 0, 0], thighL: [-1.1, 0, 0.1], shinL: [1.5, 0, 0], thighR: [0.2, 0, -0.1], shinR: [1.2, 0, 0] }]] },
  airTwo: { length: 0.36, rate: 34, keys: [[0, { ...GUARD, spine: [0.15, -0.6, 0], armL: [-1.7, -0.1, 0], foreL: [-0.05, 0, 0], thighL: [0.2, 0, 0.1], shinL: [1.2, 0, 0], thighR: [-1.1, 0, -0.1], shinR: [1.5, 0, 0] }]] },
  airThree: { length: 0.52, rate: 28, keys: [[0, { spine: [-0.4, 0.4, 0.2], armL: [-0.5, 0, 1.1], foreL: [-0.6, 0, 0], armR: [0.3, 0, -1.1], foreR: [-0.6, 0, 0], thighR: [-1.6, 0, -0.4], shinR: [0.03, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [1.8, 0, 0] }]] },
  slam: { length: 0.56, rate: 28, keys: [[0, { spine: [-0.4, 0, 0], armL: [-2.9, 0, 0.1], foreL: [-0.7, 0, 0], armR: [-2.9, 0, -0.1], foreR: [-0.7, 0, 0], thighL: [-0.6, 0, 0.1], shinL: [1.6, 0, 0], thighR: [-0.6, 0, -0.1], shinR: [1.6, 0, 0] }], [0.17, { spine: [0.8, 0, 0], armL: [-0.8, 0, 0.05], foreL: [-0.1, 0, 0], armR: [-0.8, 0, -0.05], foreR: [-0.1, 0, 0], thighL: [-0.9, 0, 0.2], shinL: [1.3, 0, 0], thighR: [-0.5, 0, -0.2], shinR: [1.3, 0, 0] }], [0.44, GUARD]] },
  /* Acrobatics. The game turns the body; these only shape it. */
  backflip: { length: 0.62, rate: 24, keys: [[0, { spine: [-0.5, 0, 0], head: [-0.4, 0, 0], armL: [-2.9, 0, 0.2], foreL: [-0.1, 0, 0], armR: [-2.9, 0, -0.2], foreR: [-0.1, 0, 0], thighL: [-0.2, 0, 0.05], shinL: [0.5, 0, 0], thighR: [0.2, 0, -0.05], shinR: [0.6, 0, 0], y: -0.1 }], [0.14, { spine: [0.45, 0, 0], head: [0.2, 0, 0], armL: [-0.9, 0, 0.3], foreL: [-1.3, 0, 0], armR: [-0.9, 0, -0.3], foreR: [-1.3, 0, 0], thighL: [-1.7, 0, 0.08], shinL: [1.7, 0, 0], thighR: [-1.5, 0, -0.08], shinR: [1.6, 0, 0] }], [0.4, { spine: [0.35, 0, 0], armL: [-0.3, 0, 0.8], foreL: [-0.5, 0, 0], armR: [-0.3, 0, -0.8], foreR: [-0.5, 0, 0], thighL: [-0.7, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.4, 0, -0.1], shinR: [0.9, 0, 0], y: -0.2 }]] },
  aerial: { length: 0.56, rate: 24, keys: [[0, { spine: [0.2, 0, 0], head: [-0.1, 0, 0], armL: [-0.4, 0, 1.5], foreL: [-0.3, 0, 0], armR: [-0.4, 0, -1.5], foreR: [-0.3, 0, 0], thighL: [-0.3, 0, 0.75], shinL: [0.15, 0, 0], thighR: [-0.1, 0, -0.75], shinR: [0.15, 0, 0] }], [0.42, { ...GUARD, y: -0.2 }]] },
  roll: { length: 0.52, rate: 30, keys: [[0, { spine: [1.15, 0, 0], head: [0.75, 0, 0], armL: [-1.4, 0, 0.3], foreL: [-1.2, 0, 0], armR: [-1.4, 0, -0.3], foreR: [-1.2, 0, 0], thighL: [-2, 0, 0.12], shinL: [2.1, 0, 0], thighR: [-1.8, 0, -0.12], shinR: [2.1, 0, 0] }], [0.4, { ...GUARD, y: -0.25 }]] },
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
  /** Somersault and cartwheel angles, which turn about the hips in place. */
  flip = 0;
  roll = 0;

  constructor(readonly role: Role, readonly scale: number, level = 1) {
    let geometry = geometryCache.get(role);
    detail.value = level;
    if (!geometry) geometryCache.set(role, (geometry = buildGeometry(role)));
    this.material = characterMaterial({ side: role === "operative" ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 1.5 });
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

  /** World ends of a forearm or shin, for motion trails. */
  limb(name: "foreL" | "foreR" | "shinL" | "shinR", inner: THREE.Vector3, outer: THREE.Vector3) {
    const m = this.bones[name].matrixWorld;
    inner.set(0, name.startsWith("fore") ? -0.27 : -0.36, 0).applyMatrix4(m);
    outer.set(0, name.startsWith("fore") ? -0.36 : -0.48, 0).applyMatrix4(m);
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
    this.pivot.rotation.set(this.tip + this.flip, 0, this.roll);
    /* Lying down, the body's own thickness rests on the roof. */
    this.pivot.position.y = 0.95 + this.y / this.scale - Math.abs(Math.sin(this.tip)) * 0.81;
    this.shadow.position.y = 0.02;
    this.shadow.visible = this.y > -0.7 && this.y < 5;
    this.shadow.scale.setScalar(1 + Math.max(0, this.y) * 0.3);

    this.flash = Math.max(0, this.flash - dt * 9);
    this.material.emissive.setRGB(this.flash * 0.022, this.flash * 0.018, this.flash * 0.012);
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
