import * as THREE from "three";

import { angleTo, box, characterMaterial, cyl, damp, FABRIC, merge, part, radialTexture, smooth, solidMaterial } from "./parts";
import type { PartOptions } from "./parts";
import type { EnemyRole } from "./rounds";
import { detail, footGeometry, grow, hairGeometry, handParts, headGeometry, radiusAt, tube } from "./sculpt";
import type { Profile } from "./sculpt";

/* Skinned characters modelled in code, each described by a Look. A GLB with the
   same bone names can replace any of them without touching combat or animation. */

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

export type Role = "hero" | EnemyRole;

/** One character's wardrobe. */
interface Look {
  skin: number;
  hair?: { color: number; streak?: number };
  helmet?: number;
  /** A lit band across the eyes, or one implanted eye. */
  eyes: { kind: "band" | "implant"; color: number };
  /** Open coat over a fitted top. Without one, an armoured tunic. */
  coat?: { color: number; lapel: number; collar: number; hem: number; trim: number; buttons: number };
  cloth: number;
  plate: number;
  trim: number;
  /** Size of the shoulder armour. */
  pads: number;
  trousers: number;
  boots: number;
  hands: number;
}

const LOOKS: Record<Role, Look> = {
  /* Kade Arden: oxblood road coat, lit seams, silver forelock. */
  hero: {
    skin: 0x9a6a50, hair: { color: 0x1c1210, streak: 0x9c958c }, eyes: { kind: "band", color: 0xffe6c4 },
    coat: { color: 0x47100f, lapel: 0x571716, collar: 0x300b0c, hem: 0.56, trim: 0xffe6c4, buttons: 0 },
    cloth: 0x4a4845, plate: 0x24292d, trim: 0xffe6c4, pads: 0, trousers: 0x1c1b1b, boots: 0x2a201c, hands: 0x9a6a50,
  },
  warden: {
    skin: 0xa9785f, helmet: 0x33373b, eyes: { kind: "band", color: 0xff4a1c },
    cloth: 0x24272a, plate: 0x4b5055, trim: 0xff4a1c, pads: 1, trousers: 0x1d1f22, boots: 0x131415, hands: 0x151618,
  },
  gunner: {
    skin: 0xa9785f, helmet: 0x6a5b45, eyes: { kind: "band", color: 0xff4a1c },
    cloth: 0x35302a, plate: 0x7a6a52, trim: 0xff4a1c, pads: 0.8, trousers: 0x272320, boots: 0x141210, hands: 0x151311,
  },
  elite: {
    skin: 0xa9785f, helmet: 0x0d0e10, eyes: { kind: "band", color: 0xff4a1c },
    cloth: 0x101113, plate: 0x17191c, trim: 0xff4a1c, pads: 1.45, trousers: 0x0f1012, boots: 0x0b0c0d, hands: 0x0b0c0d,
  },
  /* Director Voss: shaved head, bone greatcoat, implant eye. */
  boss: {
    skin: 0xb58a74, eyes: { kind: "implant", color: 0xff4a1c },
    coat: { color: 0xa39c8d, lapel: 0x8f1322, collar: 0x8f1322, hem: 0.3, trim: 0xd8a640, buttons: 0xd8a640 },
    cloth: 0x7d0f1c, plate: 0x7d0f1c, trim: 0xd8a640, pads: 0, trousers: 0x3a3733, boots: 0x3b1014, hands: 0x4a0c14,
  },
};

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

function head(look: Look, lead: boolean) {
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
    const stubble = smooth(-0.028, -0.05, y) * smooth(0.1, 0.05, ax) * (look.hair ? 0.4 : 0.12);
    c.lerp(beard, stubble);
    c.lerp(flush, 0.35 * Math.exp(-(((ax - 0.045) / 0.02) ** 2) - ((y + 0.016) / 0.018) ** 2) + 0.3 * Math.exp(-((x / 0.014) ** 2) - ((y + 0.028) / 0.012) ** 2));
    c.lerp(lip, 0.95 * Math.exp(-((x / 0.021) ** 4) - ((y + 0.0555) / 0.0092) ** 4));
    c.multiplyScalar(1 - 0.75 * Math.exp(-((x / 0.022) ** 4) - ((y + 0.0552) / 0.0016) ** 2));
    const by = 0.0285 + ax * 0.05 - Math.max(0, ax - 0.038) * 0.45;
    c.lerp(brow, 0.92 * smooth(0.009, 0.015, ax) * smooth(0.058, 0.05, ax) * Math.exp(-(((y - by) / 0.0048) ** 4)));
    c.multiplyScalar(1 - 0.3 * Math.exp(-(((ax - 0.032) / 0.018) ** 2) - ((y - 0.008) / 0.012) ** 2));
  };
  const out = [
    on(headGeometry(lead ? 64 : 52, lead ? 60 : 48), look.skin, { pos: centre, kind: FABRIC.skin, paint }),
    /* Neck, with the two muscles that run from the ears to the collar bones. */
    on(tube([[0.066, 1.46], [0.056, 1.52], [0.052, 1.57], [0.056, 1.64]], 8, 26, (a) => 0.0045 * Math.exp(-(((Math.abs(a) - 0.62) / 0.24) ** 2))), look.skin, {
      pos: [0, 0, -0.012], kind: FABRIC.skin, skin: joint("spine", "head", 1.55, 0.05),
    }),
  ];
  const lensY = 1.7125;
  for (const s of look.helmet === undefined ? [-1, 1] : []) {
    out.push(on(new THREE.TorusGeometry(0.0135, 0.0042, 7, 16), look.skin, { pos: [s * 0.079, 1.697, -0.008], scale: [1, 1.65, 1], rot: [0, s * 1.25, s * -0.1], kind: FABRIC.skin }));
    out.push(on(ball(10), 0x96634f, { pos: [s * 0.0765, 1.695, -0.008], scale: [0.005, 0.02, 0.012], kind: FABRIC.skin }));
  }
  const band = (profile: Profile, half: number, color: number, depth: number, o: PartOptions = {}) =>
    on(tube(profile, 2, 30, undefined, -half, half * 2), color, { scale: [1, 1, depth], ...o });
  const { eyes } = look;
  if (eyes.kind === "band") {
    out.push(
      band([[0.0815, lensY - 0.017], [0.0835, lensY], [0.0815, lensY + 0.015]], 1.25, 0x050708, 1.31, { rough: 0.05 }),
      band([[0.0835, lensY - 0.004], [0.0842, lensY], [0.0835, lensY + 0.004]], 1.05, eyes.color, 1.32, { glow: 2.4 }),
    );
    for (const s of [-1, 1]) out.push(on(box(0.004, 0.016, 0.07), 0x101417, { pos: [s * 0.079, lensY, 0.012], rot: [0, s * -0.08, 0], rough: 0.25 }));
  } else {
    /* One natural eye under a heavy lid, one lens set in a brass socket. */
    out.push(
      on(ball(14), 0xc9c4bb, { pos: [-0.031, lensY - 0.004, 0.0775], scale: [0.0125, 0.0125, 0.0125], rough: 0.15 }),
      on(ball(10), 0x2b3a40, { pos: [-0.031, lensY - 0.004, 0.0868], scale: [0.0052, 0.0052, 0.0035], rough: 0.08 }),
      on(ball(12), look.skin, { pos: [-0.031, lensY + 0.0045, 0.077], scale: [0.0155, 0.0085, 0.0135], kind: FABRIC.skin }),
      on(cyl(0.0175, 0.0195, 0.016, 20), 0x6d5426, { pos: [0.032, lensY - 0.003, 0.085], rot: [Math.PI / 2, 0, -0.25], rough: 0.25 }),
      on(ball(16), eyes.color, { pos: [0.032, lensY - 0.003, 0.093], scale: [0.0125, 0.0125, 0.005], glow: 3.2 }),
      on(new THREE.CapsuleGeometry(0.0022, 0.05, 2, 6), 0x6d5426, { pos: [0.059, lensY + 0.006, 0.05], rot: [1.45, 0.45, 0], rough: 0.25 }),
    );
  }
  if (look.hair) {
    const { color, streak } = look.hair;
    const silver = new THREE.Color(streak ?? color);
    out.push(on(hairGeometry(64, 36, 0.016, true), color, {
      pos: centre, kind: FABRIC.hair,
      paint: (x, y, z, c) => void c.lerp(silver, 0.8 * Math.exp(-(((x - 0.016) / 0.0055) ** 2)) * smooth(0.03, 0.07, z) * smooth(1.75, 1.77, y)),
    }));
  }
  if (look.helmet !== undefined) {
    out.push(
      on(new THREE.SphereGeometry(1, Math.round(30 * detail.value) + 6, Math.round(16 * detail.value) + 5, 0, Math.PI * 2, 0, 1.62), look.helmet, { pos: [0, 1.716, -0.006], scale: [0.0925, 0.122, 0.114], rot: [-0.2, 0, 0], rough: 0.32 }),
      on(box(0.012, 0.02, 0.17), look.trim, { pos: [0, 1.828, -0.012], rot: [-0.1, 0, 0], rough: 0.4, glow: 0.35 }),
      /* Lower mask with a breather. */
      band([[0.05, 1.594], [0.066, 1.618], [0.0725, 1.655], [0.0735, 1.682]], 1.5, 0x15191d, 1.42, { rough: 0.45 }),
      on(cyl(0.02, 0.024, 0.02, 14), look.helmet, { pos: [0, 1.632, 0.099], rot: [Math.PI / 2, 0, 0], rough: 0.4 }),
    );
  }
  for (const g of out) g.translate(0, -0.024, 0);
  return out;
}

function limbs(look: Look) {
  const { coat } = look;
  const sleeve = coat?.color ?? look.cloth;
  const sleeveKind = coat ? FABRIC.leather : FABRIC.wool;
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
    const w = coat ? 0.007 : 0;
    /* Creases bunch at the elbow and above the cuff. */
    const creases = (a: number, y: number) =>
      0.0034 * Math.sin(y * 150 + a * 2) * Math.exp(-(((y - 1.18) / 0.06) ** 2)) + 0.0026 * Math.sin(y * 190 - a * 1.5) * Math.exp(-(((y - 0.95) / 0.035) ** 2));
    /* Leans in to meet the chest so the shoulder is one line. */
    const set = (p: THREE.Vector3) => void (p.x -= s * 0.026 * smooth(1.22, 1.46, p.y));
    out.push(part(tube([[0.045 + w, 0.9], [0.049 + w, 0.95], [0.055 + w, 1.08], [0.056 + w, 1.18], [0.06 + w, 1.3], [0.066 + w, 1.39], [0.056 + w, 1.445], [0.03 + w, 1.474], [0, 1.48]], 34, 18, creases, undefined, undefined, set), sleeve, { pos: [s * 0.2, 0, 0], kind: sleeveKind, rough: coat ? 0.34 : 0.85, skin: arm }));
    for (const g of handParts(s)) out.push(part(g, look.hands, { pos: [s * 0.2, 0.872, 0.006], rough: 0.5, kind: FABRIC.skin, skin: fore }));

    const fold = (a: number, y: number) => 0.004 * Math.sin(y * 120 + a * 2) * (Math.exp(-(((y - 0.5) / 0.05) ** 2)) + Math.exp(-(((y - 0.35) / 0.045) ** 2)));
    out.push(part(tube([[0.07, 0.28], [0.078, 0.34], [0.073, 0.44], [0.076, 0.52], [0.088, 0.7], [0.101, 0.86], [0.096, 0.97], [0.05, 1.02]], 38, 22, fold), look.trousers, { pos: [s * 0.095, 0, 0], rough: 0.85, kind: FABRIC.cotton, skin: leg }));
    const boot = (g: THREE.BufferGeometry, color: number, o: PartOptions = {}) => out.push(part(g, color, { rough: 0.42, skin: shin, ...o, pos: [s * 0.095 + (o.pos?.[0] ?? 0), o.pos?.[1] ?? 0, o.pos?.[2] ?? 0] }));
    boot(tube([[0.055, 0.05], [0.057, 0.1], [0.064, 0.2], [0.074, 0.3], [0.076, 0.335]], 14, 20, (a, y) => 0.0025 * Math.sin(y * 170 + a) * Math.exp(-(((y - 0.12) / 0.04) ** 2))), look.boots, { kind: FABRIC.leather });
    boot(footGeometry(0.054, 0.098, 0.142), look.boots, { pos: [0, 0.03, 0.05], kind: FABRIC.leather });
    boot(footGeometry(0.058, 0.012, 0.148), RUBBER, { pos: [0, 0.026, 0.05], rough: 0.9 });
    boot(cyl(0.05, 0.052, 0.034, 16), RUBBER, { pos: [0, 0.017, -0.04], rough: 0.9 });
    /* Buckled straps at the ankle and calf. */
    for (const [y, r] of [[0.11, 0.0605], [0.185, 0.066], [0.265, 0.074]]) {
      boot(cyl(r + 0.002, r, 0.02, 18), 0x0c0d0e, { pos: [0, y, 0] });
      boot(box(0.006, 0.024, 0.022), 0x70777a, { pos: [s * (r + 0.002), y, 0.006], rough: 0.2 });
    }
    if (coat) {
      out.push(
        part(cyl(0.0605, 0.0605, 0.024, 18), coat.collar, { pos: [s * 0.2, 0.95, 0], rough: 0.3, kind: FABRIC.leather, skin: fore }),
        part(cyl(0.0635, 0.0635, 0.005, 18), coat.trim, { pos: [s * 0.2, 0.975, 0], rough: 0.3, glow: coat.buttons ? 0.1 : 1.6, skin: fore }),
        part(tube([[0.05, -0.022], [0.054, 0], [0.05, 0.022]], 4, 14), coat.lapel, { pos: [s * 0.165, 1.497, 0], rot: [0, 0, s * -0.52 - Math.PI / 2], scale: [0.16, 1, 0.5], rough: 0.3, kind: FABRIC.leather, skin: rigid("spine") }),
      );
    } else {
      const limb = (g: THREE.BufferGeometry, color: number, skin: Skin, o: PartOptions = {}) => out.push(part(g, color, { rough: 0.35, skin, ...o }));
      const upper = rigid(`arm${side}`);
      limb(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, 1.75), look.plate, upper, { pos: [s * 0.196, 1.425, 0], scale: [0.082 * look.pads, 0.085, 0.092], rot: [0, 0, s * -0.35] });
      limb(box(0.006, 0.05, 0.05), look.trim, upper, { pos: [s * (0.196 + 0.074 * look.pads), 1.43, 0], rot: [0, 0, s * 0.3], glow: 1.2 });
      limb(tube([[0.053, 0.93], [0.061, 0.99], [0.063, 1.1]], 6, 16), look.plate, fore, { pos: [s * 0.2, 0, 0] });
      limb(new THREE.SphereGeometry(1, 14, 10), look.plate, shin, { pos: [s * 0.095, 0.5, 0.048], scale: [0.056, 0.075, 0.042] });
    }
    for (const y of [0.68, 0.76]) out.push(part(tube([[0.092, y - 0.012], [0.093, y + 0.012]], 1, 20), RUBBER, { pos: [s * 0.095, 0, 0], rough: 0.7, skin: rigid(`thigh${side}`) }));
    /* Holsters. */
    if (coat) out.push(part(box(0.03, 0.16, 0.075), 0x14100e, { pos: [s * 0.196, 0.8, 0.01], rough: 0.5, kind: FABRIC.leather, skin: rigid(`thigh${side}`) }));
  }
  return out;
}

/** Rounds a collar's front corners down so it opens in a curve. */
const taper = (base: number, gap: number, soft: number) => (p: THREE.Vector3) => {
  p.y = base + (p.y - base) * (0.25 + 0.75 * smooth(gap, gap + soft, Math.abs(Math.atan2(p.x, p.z))));
};

function coatBody(look: Look) {
  const { color, lapel, collar, hem, trim, buttons } = look.coat!;
  const flat: [number, number, number] = [1, 1, FLAT];
  const chest = rigid("spine");
  const shell = grow(TORSO.slice(2), 0.022);
  /* Chest and stomach under the tee. */
  const build = (a: number, y: number) =>
    0.009 * Math.exp(-(((Math.abs(a) - 0.5) / 0.35) ** 2) - ((y - 1.36) / 0.055) ** 2) - 0.004 * Math.exp(-((a / 0.12) ** 2)) * smooth(1.1, 1.3, y);
  const drape = (a: number, y: number) => 0.004 * Math.sin(y * 60 + a * 3) * Math.exp(-(((y - 1.12) / 0.06) ** 2)) + 0.003 * Math.sin(a * 9);
  const out = [
    part(tube(grow(TORSO.slice(1), -0.004), 30, 40, build), look.cloth, { scale: flat, rough: 0.85, kind: FABRIC.cotton, skin: SPINE }),
    part(new THREE.TorusGeometry(0.066, 0.0055, 6, 26), look.cloth, { pos: [0, 1.532, 0], rot: [Math.PI / 2 + 0.16, 0, 0], scale: [1, 0.86, 1], rough: 0.85, skin: chest }),
    part(tube(shell, 26, 44, drape, 0.42, Math.PI * 2 - 0.84), color, { scale: flat, rough: 0.3, kind: FABRIC.leather, skin: SPINE }),
    /* Yoke seam and waist seam across the back. */
    part(tube(grow([[0.224, 1.39], [0.2255, 1.4]], 0.0275), 1, 36, undefined, 1.9, Math.PI * 2 - 3.8), collar, { scale: flat, rough: 0.35, skin: chest }),
    part(tube(grow([[0.183, 1.058], [0.1795, 1.092]], 0.026), 2, 44, undefined, 0.5, Math.PI * 2 - 1), collar, { scale: [1, 1, FLAT + 0.02], rough: 0.32, kind: FABRIC.leather, skin: SPINE }),
    part(tube([[0.188, 0.976], [0.188, 1.022]], 1, 36), RUBBER, { scale: [1, 1, FLAT + 0.015], rough: 0.55, skin: rigid("hips") }),
    part(box(0.058, 0.046, 0.014), 0x2d3336, { pos: [0, 1, 0.121], rough: 0.25, skin: rigid("hips") }),
    part(box(0.03, 0.026, 0.018), 0x0c0e0f, { pos: [0, 1, 0.122], rough: 0.3, skin: rigid("hips") }),
    /* Collar: stands, then folds over. */
    part(tube([[0.112, 1.478], [0.096, 1.515], [0.086, 1.55], [0.09, 1.572]], 8, 44, undefined, 0.5, Math.PI * 2 - 1, taper(1.478, 0.5, 0.75)), collar, { scale: [1, 1, 0.9], pos: [0, 0, -0.012], rough: 0.3, kind: FABRIC.leather, skin: chest }),
    part(tube([[0.142, 1.496], [0.124, 1.52], [0.107, 1.552], [0.092, 1.574]], 8, 44, undefined, 0.6, Math.PI * 2 - 1.2, taper(1.496, 0.6, 0.6)), collar, { scale: [1, 1, 0.86], pos: [0, 0, -0.012], rough: 0.28, kind: FABRIC.leather, skin: chest }),
  ];
  for (const s of [-1, 1]) {
    const inner = (y: number) => s * (0.054 + (1.5 - y) * 0.09);
    const outer = (y: number) => s * (0.075 + Math.sin(smooth(1.14, 1.5, y) * Math.PI * 0.82) * 0.062);
    const open = (a: (y: number) => number, b: (y: number) => number): [(y: number) => number, (y: number) => number] => (s > 0 ? [a, b] : [b, a]);
    out.push(part(decal(grow(TORSO, 0.022), 1.14, 1.505, ...open(inner, outer), 0.012), lapel, { rough: 0.26, kind: FABRIC.leather, skin: chest }));
    /* A lit or gilded edge down the opening, and buttons where it has them. */
    out.push(part(decal(grow(TORSO, 0.022), 1.12, 1.5, ...open((y) => inner(y) - s * 0.004, (y) => inner(y) + s * 0.004), 0.016), trim, { rough: 0.3, glow: buttons ? 0.15 : 2, skin: chest }));
    if (buttons) for (const y of [1.1, 1.17, 1.24, 1.31]) out.push(part(cyl(0.012, 0.012, 0.008, 14), buttons, { pos: [s * 0.125, y, 0.122 + (y - 1.1) * 0.05], rot: [Math.PI / 2, 0, 0], rough: 0.2, skin: chest }));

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
    const g = tube([[0.238 + (0.8 - hem) * 0.145, hem], [0.238, 0.8], [0.206, 1.0], [0.202, 1.09]], 26, 30, folds, L ? 0.4 : Math.PI + 0.02, Math.PI - 0.42);
    out.push(part(g, color, {
      paint: (_x, y, _z, c) => void (y < hem + 0.02 && c.set(buttons ? trim : collar)),
      scale: [1, 1, 0.74], rough: 0.3, kind: FABRIC.leather, skin: skirt }));
    out.push(part(box(0.085, 0.016, 0.01), 0x0d0f10, { pos: [s * 0.192, 0.94, 0.066], rot: [0, s * 1.05, s * 0.5], rough: 0.3, skin: rigid("hips") }));
  }
  return out;
}

function tunicBody(look: Look) {
  const flat: [number, number, number] = [1, 1, FLAT];
  const chest = rigid("spine");
  const hem = (a: number, y: number) => smooth(1.05, 0.82, y) * 0.004 * Math.sin(a * 5);
  /* Curved armour plate over part of the torso, front or back. */
  const plate = (y0: number, y1: number, half: number, back: boolean, color: number, by = 0.017) => {
    const keys: Profile = [0, 0.35, 0.7, 1].map((k) => [radiusAt(TORSO, y0 + (y1 - y0) * k) + by - (k % 1 ? 0 : 0.012), y0 + (y1 - y0) * k]);
    return part(tube(keys, 8, 24, undefined, (back ? Math.PI : 0) - half, half * 2), color, { scale: [1, 1, FLAT + 0.03], rough: 0.32, skin: y0 < 1.1 ? SPINE : chest });
  };
  const out = [
    part(tube(TORSO, 40, 44, hem), look.cloth, { scale: flat, rough: 0.85, kind: FABRIC.wool, skin: SPINE }),
    plate(1.24, 1.44, 1.15, false, look.plate),
    plate(1.24, 1.44, 1.1, true, look.plate),
    plate(1.1, 1.2, 0.75, false, look.plate, 0.014),
    /* Lit rank bar, set off centre. */
    part(box(0.075, 0.012, 0.012), look.trim, { pos: [0.07, 1.385, 0.151], rot: [-0.1, 0.32, 0], glow: 2, skin: chest }),
    part(tube([[0.2, 0.985], [0.2, 1.03]], 1, 36), RUBBER, { scale: [1, 1, FLAT + 0.02], rough: 0.5, skin: rigid("hips") }),
    part(box(0.06, 0.05, 0.016), look.plate, { pos: [0, 1.007, 0.131], rough: 0.3, skin: rigid("hips") }),
    part(tube([[0.098, 1.49], [0.082, 1.535], [0.077, 1.575]], 5, 30), look.cloth, { scale: [1, 1, 0.92], pos: [0, 0, -0.008], rough: 0.8, kind: FABRIC.wool, skin: chest }),
  ];
  for (const s of [-1, 1]) out.push(part(box(0.05, 0.075, 0.035), look.cloth, { pos: [s * 0.13, 0.985, 0.108], rot: [0, s * 0.6, 0], rough: 0.8, kind: FABRIC.wool, skin: rigid("hips") }));
  return out;
}

function buildGeometry(role: Role) {
  const look = LOOKS[role];
  return merge([...head(look, !!look.coat), ...limbs(look), ...(look.coat ? coatBody(look) : tunicBody(look))]);
}

/** A gun in forearm space: the barrel runs down -Y and its top faces +Z. */
function gunGeometry(long: boolean) {
  const barrel = long ? 0.34 : 0.17;
  const y = -0.345 - barrel / 2;
  return merge([
    part(box(long ? 0.034 : 0.024, barrel, 0.032), 0x2b3034, { pos: [0, y, 0.052], rough: 0.24 }),
    part(box(0.022, barrel * 0.85, 0.022), 0x101315, { pos: [0, y + 0.01, 0.027], rough: 0.4 }),
    part(cyl(long ? 0.012 : 0.007, long ? 0.012 : 0.007, 0.02, 10), 0x050607, { pos: [0, y - barrel / 2, 0.054], rough: 0.2 }),
    part(box(0.022, 0.036, 0.09), 0x101315, { pos: [0, -0.345, -0.004], rough: 0.5 }),
    part(box(0.026, 0.05, 0.004), 0xffe6c4, { pos: [0, y, 0.069], glow: 1.2 }),
  ]);
}

const geometryCache = new Map<string, THREE.BufferGeometry>();
function geometryFor(role: Role, level: number) {
  const key = `${role} ${level}`;
  let g = geometryCache.get(key);
  detail.value = level;
  if (!g) geometryCache.set(key, (g = buildGeometry(role)));
  return g;
}
let guns: { short: THREE.BufferGeometry; long: THREE.BufferGeometry; material: THREE.Material } | undefined;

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
  block: { length: 9, rate: 34, keys: [[0, { ...GUARD, spine: [0.22, -0.15, 0], head: [0.15, 0.1, 0], armL: [-1.35, -0.45, 0.1], foreL: [-1.95, 0, -0.35], armR: [-1.2, 0.45, -0.1], foreR: [-2.05, 0, 0.35], y: -0.14 }]] },
  blockHit: { length: 0.24, rate: 40, keys: [[0, { ...GUARD, spine: [-0.12, -0.2, 0], armL: [-1.15, -0.45, 0.2], foreL: [-2.2, 0, -0.35], armR: [-1, 0.45, -0.2], foreR: [-2.25, 0, 0.35], y: -0.16 }]] },
  jump: { length: 9, rate: 20, keys: [[0, { spine: [0.18, 0, 0], armL: [-0.9, 0, 0.7], foreL: [-0.8, 0, 0], armR: [-0.5, 0, -0.7], foreR: [-0.9, 0, 0], thighL: [-1.25, 0, 0.1], shinL: [1.35, 0, 0], thighR: [-0.25, 0, -0.1], shinR: [1.2, 0, 0] }], [0.3, { spine: [0.05, 0, 0], armL: [-0.6, 0, 1], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -1], foreR: [-0.4, 0, 0], thighL: [-0.7, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.1, 0, -0.1], shinR: [0.6, 0, 0] }]] },
  pointBlank: { length: 0.66, rate: 36, keys: [[0, { ...GUARD, spine: [0.1, 0.5, 0], armL: [-1.4, 0.3, 0.3], foreL: [-1.7, 0, 0], armR: [-0.7, 0, -0.3], foreR: [-1.9, 0, 0] }], [0.1, { ...GUARD, spine: [0.14, 0.45, 0], armR: [-1.5, -0.1, 0], foreR: [-0.04, 0, 0], armL: [-1.1, 0.5, 0], foreL: [-1.7, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [0.7, 0, 0], thighR: [0.55, 0, -0.1], y: -0.13 }], [0.2, { ...GUARD, spine: [-0.1, 0.1, 0], armR: [-1.95, 0, -0.1], foreR: [-0.5, 0, 0] }], [0.27, { ...GUARD, spine: [0.16, 0.5, 0], armR: [-1.55, -0.1, 0], foreR: [-0.02, 0, 0], armL: [-0.3, 0, 0.6], foreL: [-1.2, 0, 0], y: -0.16 }], [0.5, GUARD]] },
  backdraft: { length: 0.8, rate: 32, keys: [[0, WIND], [0.08, { ...GUARD, spine: [0.1, -0.6, 0], armR: [-1.5, 0, -0.9], foreR: [-0.2, 0, 0], armL: [-0.6, 0, 0.7], foreL: [-1.6, 0, 0], y: -0.12 }], [0.2, { ...GUARD, spine: [0.1, 0.6, 0], armL: [-1.5, 0, 0.9], foreL: [-0.2, 0, 0], armR: [-0.6, 0, -0.7], foreR: [-1.6, 0, 0], y: -0.12 }], [0.36, { spine: [0.35, 0, 0], head: [-0.3, 0, 0], armL: [-1.6, -0.12, 0.05], foreL: [-0.03, 0, 0], armR: [-1.6, 0.12, -0.05], foreR: [-0.03, 0, 0], thighL: [-1.1, 0, 0.1], shinL: [1.05, 0, 0], thighR: [0.75, 0, -0.1], shinR: [0.2, 0, 0], y: -0.24 }], [0.6, GUARD]] },
  dazed: { length: 9, rate: 9, keys: [[0, { spine: [0.42, 0.15, 0.1], head: [0.45, 0.2, 0.15], armL: [-0.25, 0, 0.12], foreL: [-0.3, 0, 0], armR: [-0.1, 0, -0.1], foreR: [-0.35, 0, 0], thighL: [-0.45, 0, 0.12], shinL: [0.75, 0, 0], thighR: [0.1, 0, -0.14], shinR: [0.55, 0, 0], y: -0.12 }]] },
  kneel: { length: 99, rate: 9, keys: [[0, { spine: [0.45, 0, 0], head: [-0.25, 0, 0], armL: [-0.55, 0, 0.2], foreL: [-0.6, 0, 0], armR: [0.1, 0, -0.35], foreR: [-0.3, 0, 0], thighL: [-1.55, 0, 0.12], shinL: [1.6, 0, 0], thighR: [0.05, 0, -0.1], shinR: [1.65, 0, 0], y: -0.45 }]] },
  powerSlide: { length: 0.74, rate: 26, keys: [[0, { hips: [-0.95, 0.25, 0], spine: [0.35, -0.3, 0.1], head: [0.5, 0.1, 0], armL: [0.75, 0, 0.75], foreL: [-0.35, 0, 0], armR: [-0.7, 0, -0.5], foreR: [-1.1, 0, 0], thighR: [-0.72, 0, -0.08], shinR: [0.05, 0, 0], thighL: [-1.05, 0, 0.5], shinL: [2.15, 0, 0], y: -0.66 }], [0.56, { ...GUARD, spine: [0.45, 0, 0], thighL: [-1.2, 0, 0.1], shinL: [1.4, 0, 0], y: -0.32 }]] },
  skid: { length: 0.26, rate: 30, keys: [[0, { hips: [0, 0.35, 0], spine: [-0.32, 0.3, 0], head: [0.2, -0.4, 0], armL: [-0.7, 0, 0.75], foreL: [-0.6, 0, 0], armR: [0.4, 0, -0.8], foreR: [-0.7, 0, 0], thighL: [-0.95, 0, 0.15], shinL: [0.35, 0, 0], thighR: [0.35, 0, -0.2], shinR: [1.05, 0, 0], y: -0.24 }]] },
  tuck: { length: 0.5, rate: 26, keys: [[0, { spine: [0.75, 0, 0], head: [0.4, 0, 0], armL: [-1.1, 0, 0.25], foreL: [-1.4, 0, 0], armR: [-1.1, 0, -0.25], foreR: [-1.4, 0, 0], thighL: [-1.9, 0, 0.1], shinL: [2, 0, 0], thighR: [-1.75, 0, -0.1], shinR: [2, 0, 0] }], [0.34, { spine: [0.15, 0, 0], armL: [-0.5, 0, 1], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -1], foreR: [-0.4, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.2, 0, -0.1], shinR: [0.7, 0, 0] }]] },
  /* One hand down on the obstacle, legs swung through together. */
  vault: { length: 0.9, rate: 26, keys: [[0, { hips: [0, 0, -0.25], spine: [0.55, 0.25, 0.2], head: [-0.4, -0.1, 0], armL: [-0.75, 0, 0.45], foreL: [-0.05, 0, 0], armR: [-0.3, 0, -1.1], foreR: [-0.5, 0, 0], thighL: [-1.45, 0, -0.35], shinL: [1.3, 0, 0], thighR: [-1.6, 0, -0.55], shinR: [0.9, 0, 0] }]] },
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
  private readonly mesh: THREE.SkinnedMesh;
  private readonly gunR: THREE.Mesh;
  private readonly gunL: THREE.Mesh;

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
  /** Which arms are levelled; laid over whatever the legs are doing. */
  aim: "none" | "one" | "two" | "reload" = "none";
  aimPitch = 0;
  recoil = 0;
  /** World bearing the eyes keep to, or null for straight ahead. */
  gaze: number | null = null;
  private bank = 0;
  private surge = 0;
  private look = 0;
  private lastYaw = 0;
  private lastForward = 0;

  constructor(readonly role: Role, readonly scale: number, level = 1) {
    this.material = characterMaterial({ side: LOOKS[role].coat ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 1.5 });
    const mesh = (this.mesh = new THREE.SkinnedMesh(geometryFor(role, level), this.material));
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
    guns ??= { short: gunGeometry(false), long: gunGeometry(true), material: solidMaterial() };
    this.gunR = new THREE.Mesh(guns.short, guns.material);
    this.gunL = new THREE.Mesh(guns.short, guns.material);
    bones.foreR.add(this.gunR);
    bones.foreL.add(this.gunL);
    this.arm("none");
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
    mesh.position.y = -0.95;
    this.pivot.position.y = 0.95;
    this.pivot.add(mesh);
    contactShadow ??= radialTexture([[0, "rgba(0,0,0,.75)"], [0.55, "rgba(0,0,0,.4)"], [1, "rgba(0,0,0,0)"]]);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: contactShadow, transparent: true, depthWrite: false }),
    );
    this.root.name = `character-${role}`;
    this.root.scale.setScalar(scale);
    this.root.add(this.pivot, this.shadow);
  }

  /** Swaps model detail live; skeleton and animation are untouched. */
  setLevel(level: number) {
    this.mesh.geometry = geometryFor(this.role, level);
  }

  /** Puts guns in hands, or back in their holsters. */
  arm(held: "none" | "pistol" | "long" | "pair") {
    this.gunR.visible = held !== "none";
    this.gunL.visible = held === "pair";
    this.gunR.geometry = held === "long" ? guns!.long : guns!.short;
  }

  muzzle(left: boolean, out: THREE.Vector3) {
    const gun = left ? this.gunL : this.gunR;
    /* This step's pose, not the last one drawn. */
    gun.updateWorldMatrix(true, false);
    return out.set(0, gun.geometry === guns!.long ? -0.7 : -0.53, 0.054).applyMatrix4(gun.matrixWorld);
  }

  playing(name: ClipName) {
    return this.clip === CLIPS[name];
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

    /* Lean into turns and against changes of pace, from the motion itself. */
    const turning = dt > 0 ? angleTo(this.lastYaw, this.yaw) / dt : 0;
    const pushing = dt > 0 ? (forward - this.lastForward) / dt : 0;
    this.lastYaw = this.yaw;
    this.lastForward = forward;
    const loose = !this.clip && this.aim === "none";
    this.bank += ((loose ? Math.max(-0.3, Math.min(0.3, turning * forward * 0.009)) : 0) - this.bank) * damp(8, dt);
    this.surge += ((loose ? Math.max(-0.2, Math.min(0.24, pushing * 0.011)) : 0) - this.surge) * damp(7, dt);
    const seen = this.gaze === null ? 0 : Math.max(-1.1, Math.min(1.1, angleTo(this.yaw, this.gaze)));
    this.look += (seen - this.look) * damp(8, dt);

    let pose: Pose;
    let rate = 13;
    const speed = Math.hypot(forward, side);
    if (this.clip) {
      pose = this.clip.keys[0][1];
      for (const [t, p] of this.clip.keys) if (this.clipTime >= t) pose = p;
      rate = this.clip.rate ?? 20;
    } else if (speed > 0.5) {
      /* Stride lengthens with pace, so the feet keep to the ground. */
      this.phase += (speed / (0.42 + Math.min(speed, 9.5) * 0.105)) * dt;
      pose = this.gait(forward, side, speed);
      rate = 22;
    } else {
      const breathe = Math.sin(this.time * 2.1) * 0.025;
      const base = this.stance > 0.5 ? GUARD : IDLE;
      const s = base.spine ?? [0, 0, 0];
      pose = { ...base, spine: [s[0] + breathe, s[1], s[2]] };
      rate = 9;
    }

    this.recoil = Math.max(0, this.recoil - dt * 3.2);
    if (this.aim !== "none") {
      const up = -1.53 - this.aimPitch - this.recoil * 0.9;
      const kick: V3 = [-this.recoil * 0.7 - 0.04, 0, 0];
      if (this.aim === "one") pose = { ...pose, spine: [0.04, -0.45, 0], head: [0, 0.43, 0], armR: [up, 0.4, 0], foreR: kick, armL: [-1.3, -0.35, 0], foreL: [-0.75, 0, -0.2] };
      else if (this.aim === "two") pose = { ...pose, spine: [0.05, 0, 0], head: [0, 0, 0], armR: [up, 0.04, 0], foreR: kick, armL: [up, -0.04, 0], foreL: kick };
      else pose = { ...pose, spine: [0.16, 0, 0], head: [0.3, 0, 0], armR: [-0.85, 0.3, 0], foreR: [-1.15, 0, 0.2], armL: [-0.75 + Math.sin(this.time * 14) * 0.2, -0.45, 0], foreL: [-1.35, 0, -0.3] };
      rate = Math.max(rate, 26);
    }

    const k = damp(rate, dt);
    for (const name of NAMES) {
      if (name.startsWith("coat")) continue;
      const [x, y, z] = pose[name] ?? ZERO;
      const r = this.bones[name].rotation;
      r.x += (x - r.x) * k;
      r.y += (y + (loose && name === "head" ? this.look * 0.65 : loose && name === "spine" ? this.look * 0.2 : 0) - r.y) * k;
      r.z += (z - r.z) * k;
    }
    this.hipY += ((pose.y ?? 0) - this.hipY) * k;
    this.bones.hips.position.y = 0.97 + this.hipY;
    if (LOOKS[this.role].coat) this.swingCoat(dt, forward, gust);

    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.yaw + this.spin;
    this.pivot.rotation.set(this.tip + this.flip + this.surge, 0, this.roll - this.bank);
    /* Lying down, the body's own thickness rests on the roof. */
    this.pivot.position.y = 0.95 + this.y / this.scale - Math.abs(Math.sin(this.tip)) * 0.81;
    this.shadow.position.y = 0.02;
    this.shadow.visible = this.y > -0.7 && this.y < 5;
    this.shadow.scale.setScalar(1 + Math.max(0, this.y) * 0.3);

    this.flash = Math.max(0, this.flash - dt * 9);
    this.material.emissive.setRGB(this.flash * 0.022, this.flash * 0.018, this.flash * 0.012);
  }

  /** One leg's cycle: drive back straight, fold, swing through high, reach. */
  private leg(phase: number, amp: number, sprint: number) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    /* More flexion in front than extension behind, as real hips allow. */
    const thigh = s > 0 ? -s * (0.5 + amp * 0.42 + sprint * 0.35) : -s * (0.38 + amp * 0.3);
    /* Heel folds up as the thigh comes forward, opens again for contact. */
    const fold = Math.max(0, c) ** 0.8 * (0.45 + amp * 0.85 + sprint * 0.45);
    return { thigh: thigh - 0.1 * amp, shin: 0.12 + fold + Math.max(0, -s) * 0.12 };
  }

  /** Walk, run, sprint, backpedal and side-step from one set of curves. */
  private gait(forward: number, side: number, speed: number): Pose {
    const amp = Math.min(1, speed / 5.5);
    const sprint = Math.max(0, Math.min(1, (speed - 6.6) / 2));
    const dir = forward < -0.5 ? -1 : 1;
    const across = Math.max(-1, Math.min(1, side / 4));
    const straight = 1 - Math.abs(across) * 0.55;
    const s = Math.sin(this.phase);
    const left = this.leg(this.phase * dir, amp, sprint);
    const right = this.leg(this.phase * dir + Math.PI, amp, sprint);
    const lean = forward > 0 ? 0.06 + amp * 0.14 + sprint * 0.2 : -0.04;
    /* Side steps open and cross under a body that stays square. */
    const cross = across * 0.34 * s;
    const arm = 0.45 + amp * 0.35 + sprint * 0.45;
    const bent = -1.05 - amp * 0.45 - sprint * 0.25;
    return {
      hips: [0, s * 0.16 * dir * straight, Math.cos(this.phase) * 0.05 * amp],
      spine: [lean, -s * 0.3 * dir * straight, -Math.cos(this.phase) * 0.05 * amp - across * 0.06],
      /* The head cancels the shoulders, so the eyes stay level. */
      head: [-lean * 0.75, s * 0.15 * dir * straight, across * 0.04],
      thighL: [left.thigh * straight, 0, 0.05 + cross + Math.max(0, across) * 0.1],
      shinL: [left.shin * (0.6 + straight * 0.4), 0, 0],
      thighR: [right.thigh * straight, 0, -0.05 + cross + Math.min(0, across) * 0.1],
      shinR: [right.shin * (0.6 + straight * 0.4), 0, 0],
      armL: [s * arm * dir * straight - 0.12, 0, 0.14 + (1 - sprint) * 0.06],
      foreL: [bent + s * 0.25, 0, -0.12 * sprint],
      armR: [-s * arm * dir * straight - 0.12, 0, -0.14 - (1 - sprint) * 0.06],
      foreR: [bent - s * 0.25, 0, 0.12 * sprint],
      /* Two bounces a stride: lowest at each contact, highest in flight. */
      y: -0.07 - 0.025 * sprint + Math.cos(this.phase * 2) * (0.018 + 0.022 * amp),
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
