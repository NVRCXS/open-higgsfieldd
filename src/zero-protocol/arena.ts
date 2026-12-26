/* Rooftop layout and collision. Metres; the roof surface is y = 0. */

export const ROOF_HALF = 30;
export const PANEL_LENGTH = 6;
export const GLASS_HEIGHT = 1.7;
/** A body has to be moving at least this fast to go through a glass panel. */
export const GLASS_BREAK_SPEED = 6.5;

export interface Box {
  x: number;
  z: number;
  hx: number;
  hz: number;
  h: number;
}

export type StaticKind = "access" | "ac" | "vent" | "duct" | "tank" | "generator" | "mast" | "tower";
export interface StaticBox extends Box {
  kind: StaticKind;
}

export const STATICS: StaticBox[] = [
  { kind: "access", x: 0, z: 25, hx: 5, hz: 3.2, h: 4.2 },
  { kind: "ac", x: -18, z: -15, hx: 2.6, hz: 1.7, h: 2.3 },
  { kind: "ac", x: -18, z: -8, hx: 2.6, hz: 1.7, h: 2.3 },
  { kind: "ac", x: 18, z: 11, hx: 2.6, hz: 1.7, h: 2.3 },
  { kind: "vent", x: 17, z: -17, hx: 3, hz: 2.4, h: 2.9 },
  { kind: "vent", x: -14, z: 17, hx: 2.2, hz: 2.2, h: 2.6 },
  { kind: "duct", x: -22, z: 5, hx: 1, hz: 5, h: 1.5 },
  { kind: "duct", x: 6, z: -23, hx: 6, hz: 1, h: 1.5 },
  { kind: "tank", x: 22, z: -3, hx: 2.4, hz: 2.4, h: 5 },
  { kind: "generator", x: 13, z: 21, hx: 2.4, hz: 1.4, h: 1.9 },
  { kind: "mast", x: -23, z: 23, hx: 0.9, hz: 0.9, h: 11 },
  { kind: "tower", x: -26, z: -26, hx: 0.75, hz: 0.75, h: 9 },
  { kind: "tower", x: 26, z: 26, hx: 0.75, hz: 0.75, h: 9 },
];

export interface GlassPanel extends Box {
  broken: boolean;
}

/** Four edges of ten panels, then four free-standing wind breaks. */
export function createPanels(): GlassPanel[] {
  const panels: GlassPanel[] = [];
  const count = (ROOF_HALF * 2) / PANEL_LENGTH;
  const edge = ROOF_HALF - 0.35;
  const half = PANEL_LENGTH / 2;
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const along = -ROOF_HALF + half + i * PANEL_LENGTH;
      panels.push({ x: side * edge, z: along, hx: 0.05, hz: half - 0.08, h: GLASS_HEIGHT, broken: false });
      panels.push({ x: along, z: side * edge, hx: half - 0.08, hz: 0.05, h: GLASS_HEIGHT, broken: false });
    }
  }
  for (const [x, z] of [[-11.5, -4], [11.5, -4], [-9, 7], [9, 7]]) {
    panels.push({ x, z, hx: 0.05, hz: 2, h: GLASS_HEIGHT, broken: false });
  }
  return panels;
}

export interface Contact {
  nx: number;
  nz: number;
  depth: number;
}

/** Overlap of a circle with a box, as the push that separates them. */
export function circleBox(x: number, z: number, r: number, b: Box): Contact | null {
  const dx = x - b.x;
  const dz = z - b.z;
  const qx = Math.max(-b.hx, Math.min(b.hx, dx));
  const qz = Math.max(-b.hz, Math.min(b.hz, dz));
  const ex = dx - qx;
  const ez = dz - qz;
  const d2 = ex * ex + ez * ez;
  if (d2 >= r * r) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return { nx: ex / d, nz: ez / d, depth: r - d };
  }
  /* Centre is inside: leave through the nearest face. */
  const px = b.hx - Math.abs(dx);
  const pz = b.hz - Math.abs(dz);
  return px < pz
    ? { nx: Math.sign(dx) || 1, nz: 0, depth: px + r }
    : { nx: 0, nz: Math.sign(dz) || 1, depth: pz + r };
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/* Slab test state. Module-level so the hot path allocates nothing. */
let enter = 0;
let leave = 1;
function slab(o: number, d: number, lo: number, hi: number) {
  if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
  const p = (lo - o) / d;
  const q = (hi - o) / d;
  enter = Math.max(enter, Math.min(p, q));
  leave = Math.min(leave, Math.max(p, q));
  return enter <= leave;
}

/** Fraction along a→b at which the segment enters the box, or null. */
export function segmentBox(a: Point3, b: Point3, box: Box): number | null {
  enter = 0;
  leave = 1;
  return slab(a.x, b.x - a.x, box.x - box.hx, box.x + box.hx) &&
    slab(a.y, b.y - a.y, 0, box.h) &&
    slab(a.z, b.z - a.z, box.z - box.hz, box.z + box.hz)
    ? enter
    : null;
}

export function firstHit(a: Point3, b: Point3, boxes: readonly Box[]): number | null {
  let best: number | null = null;
  for (const box of boxes) {
    const t = segmentBox(a, b, box);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}
