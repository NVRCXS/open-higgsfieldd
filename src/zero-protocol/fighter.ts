import * as THREE from "three";

import { personMaterial } from "./cast";
import type { BoneName, Model, Role } from "./cast";
import { angleTo, box, cyl, damp, merge, part, radialTexture, solidMaterial } from "./parts";

/** Bones the clips speak of. The rest follow from these. */
type Posed = "hips" | "spine" | "head" | "armL" | "foreL" | "armR" | "foreR" | "thighL" | "shinL" | "thighR" | "shinR";
const POSED: Posed[] = ["hips", "spine", "head", "armL", "foreL", "armR", "foreR", "thighL", "shinL", "thighR", "shinR"];
/** Bodies with a coat to swing. */
const COATED: Role[] = ["hero", "boss"];

/** A gun in the hand's own space: the barrel runs down -Y and its top faces +Z. */
function gunGeometry(long: boolean) {
  const barrel = long ? 0.34 : 0.17;
  const y = -0.345 - barrel / 2;
  const g = merge([
    part(box(long ? 0.034 : 0.024, barrel, 0.032), 0x2b3034, { pos: [0, y, 0.052], rough: 0.24 }),
    part(box(0.022, barrel * 0.85, 0.022), 0x101315, { pos: [0, y + 0.01, 0.027], rough: 0.4 }),
    part(cyl(long ? 0.012 : 0.007, long ? 0.012 : 0.007, 0.02, 10), 0x050607, { pos: [0, y - barrel / 2, 0.054], rough: 0.2 }),
    part(box(0.022, 0.036, 0.09), 0x101315, { pos: [0, -0.345, -0.004], rough: 0.5 }),
    part(box(0.026, 0.05, 0.004), 0xffe6c4, { pos: [0, y, 0.069], glow: 1.2 }),
  ]);
  return g.translate(0, 0.262, 0.004);
}

let guns: { short: THREE.BufferGeometry; long: THREE.BufferGeometry; material: THREE.Material } | undefined;

/* ---------- poses and clips ---------- */

type V3 = [number, number, number];
export type Pose = Partial<Record<Posed, V3>> & { y?: number };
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
  /** Eased joint angles, before they are shared out along the skeleton. */
  private readonly goal = Object.fromEntries(POSED.map((n) => [n, new THREE.Vector3()])) as Record<Posed, THREE.Vector3>;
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

  /** 0 open hand, 1 fist. */
  private grip = 0;
  private lift = 0;
  private readonly hipsAt: number;

  constructor(readonly role: Role, readonly scale: number, private readonly model: Model, level = 0) {
    this.material = personMaterial(model);
    const mesh = (this.mesh = new THREE.SkinnedMesh(model.geometry(level), this.material));
    const bones = {} as Record<BoneName, THREE.Bone>;
    for (const name of model.bones) {
      const parent = model.parent[name];
      const bone = (bones[name] = new THREE.Bone());
      bone.name = name;
      bone.position.copy(model.at[name]);
      bone.quaternion.copy(model.rest[name]);
      if (parent) {
        const back = model.rest[parent].clone().invert();
        bone.position.sub(model.at[parent]).applyQuaternion(back);
        bone.quaternion.premultiply(back);
        bones[parent].add(bone);
      } else mesh.add(bone);
    }
    this.bones = bones;
    this.hipsAt = model.at.hips.y;
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(model.bones.map((n) => bones[n])));
    /* From here on, zero means arms hanging and legs straight. */
    for (const name of model.bones) bones[name].rotation.set(0, 0, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
    mesh.position.y = -0.95;
    this.pivot.position.y = 0.95;
    this.pivot.add(mesh);
    guns ??= { short: gunGeometry(false), long: gunGeometry(true), material: solidMaterial() };
    this.gunR = new THREE.Mesh(guns.short, guns.material);
    this.gunL = new THREE.Mesh(guns.short, guns.material);
    bones.handR.add(this.gunR);
    bones.handL.add(this.gunL);
    this.gunR.position.x = 0.022;
    this.gunL.position.x = -0.022;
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
    this.mesh.geometry = this.model.geometry(level);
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
    return out.set(0, gun.geometry === guns!.long ? -0.44 : -0.27, 0.058).applyMatrix4(gun.matrixWorld);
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
    inner.set(0, name.startsWith("fore") ? -0.24 : -0.36, 0).applyMatrix4(m);
    outer.set(0, name.startsWith("fore") ? -0.4 : -0.5, 0).applyMatrix4(m);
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
    const { goal, bones } = this;
    for (const name of POSED) {
      const [x, y, z] = pose[name] ?? ZERO;
      const g = goal[name];
      const looking = loose && name === "head" ? this.look * 0.65 : loose && name === "spine" ? this.look * 0.2 : 0;
      g.x += (x - g.x) * k;
      g.y += (y + looking - g.y) * k;
      g.z += (z - g.z) * k;
    }
    for (const name of ["hips", "armL", "foreL", "armR", "foreR", "thighL", "shinL", "thighR", "shinR"] as const) bones[name].rotation.set(goal[name].x, goal[name].y, goal[name].z);
    /* A back bends along its length, and a neck shares the turn of the head. */
    const { spine, head } = goal;
    bones.spine.rotation.set(spine.x * 0.45, spine.y * 0.4, spine.z * 0.5);
    bones.chest.rotation.set(spine.x * 0.55, spine.y * 0.6, spine.z * 0.5);
    bones.neck.rotation.set(head.x * 0.4, head.y * 0.4, head.z * 0.4);
    bones.head.rotation.set(head.x * 0.6, head.y * 0.6, head.z * 0.6);
    this.finish(k, pose.y ?? 0);
    if (COATED.includes(this.role)) this.swingCoat(dt, forward, gust);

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

  /** Everything the clips leave out: shoulders, hands, and feet on the floor. */
  private finish(k: number, poseY: number) {
    const { goal, bones } = this;
    const fist = this.aim !== "none" || this.gunR.visible ? 0.82 : this.stance > 0.5 ? 1 : 0.28;
    this.grip += (fist - this.grip) * k;
    for (const s of ["L", "R"] as const) {
      const out = s === "L" ? 1 : -1;
      const arm = goal[`arm${s}`];
      /* The shoulder girdle rises with a raised arm and rolls in with a punch. */
      const raised = Math.max(0, -arm.x - 0.7) * 0.13 + Math.max(0, arm.z * out) * 0.16;
      bones[`clav${s}`].rotation.set(0, out * -Math.max(0, -arm.x - 0.5) * 0.12, out * Math.min(0.42, raised));
      bones[`hand${s}`].rotation.set(this.aim === "none" ? 0.06 : 0, 0, 0);
      bones[`fing${s}`].rotation.set(0, 0, out * -(0.12 + this.grip * 1.2));
      bones[`tip${s}`].rotation.set(0, 0, out * -(0.2 + this.grip * 1.55));
      bones[`thumb${s}`].rotation.set(this.grip * 0.55, 0, out * -this.grip * 0.5);
    }
    /* On the ground the soles stay flat and the lower foot carries the weight. */
    const grounded = this.y <= 0.02 && Math.abs(this.flip) < 0.05 && Math.abs(this.roll) < 0.05 && Math.abs(this.tip) < 0.3 && poseY > -0.42;
    let reach = 0;
    for (const s of ["L", "R"] as const) {
      const thigh = goal[`thigh${s}`];
      const pitch = goal.hips.x + thigh.x + goal[`shin${s}`].x;
      const foot = bones[`foot${s}`].rotation;
      const flat = Math.max(-0.75, Math.min(0.5, -pitch));
      foot.x += ((grounded ? flat : 0.45) - foot.x) * k;
      foot.z += ((grounded ? -thigh.z * 0.8 : 0) - foot.z) * k;
      bones[`toe${s}`].rotation.x = grounded ? -Math.max(0, pitch - 0.75) * 0.7 : 0;
      const { thighL, shinL, footL } = this.model.at;
      const upper = thighL.distanceTo(shinL);
      const lower = shinL.distanceTo(footL);
      reach = Math.max(reach, upper * Math.cos(goal.hips.x + thigh.x) * Math.cos(thigh.z) + lower * Math.cos(pitch));
    }
    const stand = this.hipsAt - 0.02 - this.model.at.footL.y;
    this.lift += ((grounded ? reach - stand : poseY) - this.lift) * k;
    /* Easing may leave a foot in the air for a moment, never under the floor. */
    if (grounded) this.lift = Math.max(this.lift, reach - stand);
    bones.hips.position.y = this.hipsAt + this.lift;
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
    const { coatBL, coatBR, coatFL, coatFR } = this.bones;
    const { thighL, thighR } = this.goal;
    coatBL.rotation.x = Math.max(this.coat, thighL.x * 0.9) + flap * 0.4;
    coatBR.rotation.x = Math.max(this.coat, thighR.x * 0.9) - flap * 0.4;
    coatFL.rotation.x = Math.min(this.coat * 0.7, thighL.x * 0.95);
    coatFR.rotation.x = Math.min(this.coat * 0.7, thighR.x * 0.95);
    const flare = 0.05 + Math.abs(this.coat) * 0.16 + gust * 0.05;
    coatBL.rotation.z = coatFL.rotation.z = flare;
    coatBR.rotation.z = coatFR.rotation.z = -flare;
  }

  dispose() {
    this.material.dispose();
  }
}

const ZERO: V3 = [0, 0, 0];
