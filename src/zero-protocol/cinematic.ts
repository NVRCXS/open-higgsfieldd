import * as THREE from "three";

import { smooth } from "./parts";

/* The opening is one unbroken camera move, sampled from keys. */

type V3 = [number, number, number];
const KEYS: { t: number; pos: V3; look: V3; fov: number }[] = [
  { t: 0, pos: [-300, 165, 520], look: [170, -90, 60], fov: 50 },
  { t: 3.5, pos: [-150, 130, 390], look: [70, -70, -30], fov: 50 },
  { t: 7, pos: [18, 58, 225], look: [0, -12, 0], fov: 46 },
  { t: 10.5, pos: [54, 30, 82], look: [6, 17, 20], fov: 52 },
  { t: 13.5, pos: [30, 21, 47], look: [0, 4, 6], fov: 52 },
  { t: 16, pos: [9, 4.2, 14], look: [0, 1.2, 14], fov: 46 },
  { t: 17.8, pos: [1.5, 1.15, 10.9], look: [0, 1.45, 14], fov: 40 },
  { t: 19.8, pos: [-1.5, 1.6, 11.2], look: [0, 1.5, 14], fov: 38 },
  { t: 21.4, pos: [-4.4, 1.5, 6], look: [-0.4, 1.35, -6], fov: 42 },
  { t: 23.6, pos: [-1.8, 1.3, 1.6], look: [0.4, 1.45, -6], fov: 44 },
  { t: 24.6, pos: [-1.2, 1.7, 3], look: [0, 1.4, -6], fov: 50 },
];

export const LINES: [number, string][] = [
  [1, "Meridian City. 02:14."],
  [6.4, "Kairos Tower. Roof access only."],
  [9.8, "Two gunships on station: Alpha and Bravo."],
  [16.6, "Zero Protocol is in effect."],
  [21, "They were expecting you."],
];

export const INTRO_LENGTH = 24.6;
/** Last stretch, blended onto the live gameplay camera while you have control. */
export const HANDOVER = 1.6;

const at = (i: number) => KEYS[Math.max(0, Math.min(KEYS.length - 1, i))];

/** Cubic Hermite with finite-difference tangents: smooth across uneven timing. */
function hermite(i: number, u: number, span: number, field: "pos" | "look", out: THREE.Vector3) {
  const [k0, k1, k2, k3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const v = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    const m1 = ((k2[field][a] - k0[field][a]) / Math.max(0.01, k2.t - k0.t)) * span;
    const m2 = ((k3[field][a] - k1[field][a]) / Math.max(0.01, k3.t - k1.t)) * span;
    const u2 = u * u;
    const u3 = u2 * u;
    v[a] = (2 * u3 - 3 * u2 + 1) * k1[field][a] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * k2[field][a] + (u3 - u2) * m2;
  }
  out.set(v[0], v[1], v[2]);
}

export function sampleIntro(time: number, pos: THREE.Vector3, look: THREE.Vector3) {
  const t = Math.min(INTRO_LENGTH - 1e-4, Math.max(0, time));
  let i = 0;
  while (KEYS[i + 1].t <= t) i++;
  const span = KEYS[i + 1].t - KEYS[i].t;
  const u = (t - KEYS[i].t) / span;
  hermite(i, u, span, "pos", pos);
  hermite(i, u, span, "look", look);
  return KEYS[i].fov + (KEYS[i + 1].fov - KEYS[i].fov) * smooth(0, 1, u);
}
