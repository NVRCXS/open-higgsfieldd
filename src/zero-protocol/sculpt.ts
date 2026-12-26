import * as THREE from "three";

/* Surface builders for the characters: a sculpted head and swept body forms. */

export type Profile = [number, number][];

/** Scales every segment count below. Set it before building a character. */
export const detail = { value: 1 };
const seg = (n: number) => Math.max(4, Math.round(n * detail.value));

/** Radius at a height: a smooth curve through the profile's [radius, y] keys. */
export function radiusAt(profile: Profile, y: number) {
  const n = profile.length;
  if (y <= profile[0][1]) return profile[0][0];
  for (let i = 1; i < n; i++) {
    const [r1, y1] = profile[i - 1];
    const [r2, y2] = profile[i];
    if (y > y2) continue;
    const [r0, y0] = profile[Math.max(0, i - 2)];
    const [r3, y3] = profile[Math.min(n - 1, i + 1)];
    const h = y2 - y1;
    const m1 = ((r2 - r0) / (y2 - y0)) * h;
    const m2 = ((r3 - r1) / (y3 - y1)) * h;
    const u = (y - y1) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return Math.max(0, (2 * u3 - 3 * u2 + 1) * r1 + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * r2 + (u3 - u2) * m2);
  }
  return profile[n - 1][0];
}

export const grow = (profile: Profile, by: number): Profile => profile.map(([r, y]) => [r + by, y]);

/** Sweeps a profile round the y axis. `shape` adds to the radius; angle 0 is
    the front (+Z) and positive angles turn to the character's left (+X). `move`
    displaces the finished points. */
export function tube(profile: Profile, rows: number, around: number, shape?: (angle: number, y: number) => number, from = Math.PI, length = Math.PI * 2, move?: (p: THREE.Vector3) => void) {
  if (rows > 2) rows = seg(rows);
  const y0 = profile[0][1];
  const y1 = profile[profile.length - 1][1];
  const points = Array.from({ length: rows + 1 }, (_, i) => {
    const y = y0 + ((y1 - y0) * i) / rows;
    return new THREE.Vector2(Math.max(1e-4, radiusAt(profile, y)), y);
  });
  const g = new THREE.LatheGeometry(points, seg(around), from, length);
  if (shape || move) {
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const r = Math.hypot(x, z);
      const a = Math.atan2(x, z);
      const k = shape ? (r + shape(a, p.getY(i))) / Math.max(r, 1e-5) : 1;
      v.set(x * k, p.getY(i), z * k);
      move?.(v);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
  }
  return g;
}

/* ---------- head ---------- */

const bump = (x: number, y: number, x0: number, y0: number, sx: number, sy: number) =>
  Math.exp(-(((x - x0) / sx) ** 2) - ((y - y0) / sy) ** 2);
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Point on the head for a direction, relative to the head centre, in metres. */
function headPoint(sinT: number, cosT: number, angle: number, out: THREE.Vector3) {
  const sx = Math.sin(angle) * sinT;
  const sz = Math.cos(angle) * sinT;
  let y = cosT * 0.116;
  const low = Math.max(0, -cosT);
  /* Narrow toward the jaw, square it at the corners, flatten the temples. */
  let x = sx * 0.0765 * (1 - low * low * 0.3) * (1 + 0.1 * bump(low, 0, 0.55, 0, 0.2, 1)) * (1 - 0.05 * step(0.1, 0.5, cosT));
  let z = sz * (sz > 0 ? 0.092 : 0.1);
  if (sz > 0) {
    const ax = Math.abs(x);
    const f = step(0, 0.45, sz);
    z += f * low * 0.017;
    z += f * 0.0055 * bump(ax, y, 0.022, 0.027, 0.026, 0.009);
    z -= f * 0.0095 * bump(ax, y, 0.032, 0.008, 0.017, 0.013);
    z += f * 0.0058 * bump(ax, y, 0.047, -0.015, 0.016, 0.013);
    z -= f * 0.0055 * bump(ax, y, 0.045, -0.05, 0.015, 0.018);
    /* Nose: a ridge that rises and widens to the tip, then undercuts. */
    const t = step(0.022, -0.026, y) * step(-0.041, -0.03, y);
    const width = 0.0062 + 0.0045 * step(0.005, -0.03, y);
    z += f * (0.006 + 0.0165 * step(0.02, -0.027, y)) * t * Math.exp(-((x / width) ** 2));
    z += f * 0.007 * bump(ax, y, 0.0115, -0.03, 0.0055, 0.006);
    /* Lips, philtrum and chin. */
    z += f * 0.0045 * bump(x, y, 0, -0.0505, 0.019, 0.0042);
    z += f * 0.0056 * bump(x, y, 0, -0.0605, 0.017, 0.0048);
    z -= f * 0.0034 * bump(x, y, 0, -0.0552, 0.024, 0.0018);
    z -= f * 0.003 * bump(x, y, 0, -0.072, 0.02, 0.006);
    z += f * 0.0085 * bump(x, y, 0, -0.092, 0.019, 0.014);
  }
  if (low > 0.86) y += (low - 0.86) * 0.05;
  return out.set(x, y, z);
}

/** Visits a sphere grid whose rows and columns crowd toward the face. */
function headGrid(cols: number, rows: number, place: (sinT: number, cosT: number, angle: number, out: THREE.Vector3) => void) {
  const g = new THREE.SphereGeometry(1, seg(cols), seg(rows));
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const flat = (uv.getX(i) - 0.5) * Math.PI * 2;
    const angle = flat - Math.sin(flat) * 0.55;
    const down = 1 - uv.getY(i);
    const theta = Math.PI * down + 0.25 * Math.sin(Math.PI * 2 * down);
    place(Math.sin(theta), Math.cos(theta), angle, v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export const headGeometry = (cols: number, rows: number) => headGrid(cols, rows, headPoint);

/** Scalp shell. It dives under the skin outside the hairline, which leaves a
    natural edge, and is combed back in ridges. */
export function hairGeometry(cols: number, rows: number, volume: number, parted = false) {
  const n = new THREE.Vector3();
  return headGrid(cols, rows, (sinT, cosT, angle, out) => {
    headPoint(sinT, cosT, angle, out);
    const a = Math.abs(angle);
    /* High at the forehead with receding temples, sideburns, then the nape. */
    const line = a < 0.95 && parted ? 0.066 - 0.007 * step(0.1, 0.8, -angle) : a < 0.95 ? 0.07 - 0.004 * Math.cos(angle * 5) + 0.006 * bump(a, 0, 0.62, 0, 0.2, 1) : a < 1.62 ? 0.067 - 0.075 * step(0.95, 1.3, a) : -0.008 - 0.056 * step(1.75, 2.2, a);
    const inside = step(line - 0.004, line + 0.004, out.y);
    const body = step(line, line + 0.028, out.y);
    const top = step(0.04, 0.1, out.y);
    /* Strands run front to back, so ridges are constant angle about z. */
    const strand = parted ? out.z * 9 + out.x * 5 : Math.atan2(out.x, out.y + 0.03);
    const comb = Math.sin(strand * 21 + out.z * 14) * 0.0013 + Math.sin(strand * 47 - out.z * 22) * 0.0007;
    n.copy(out).normalize();
    const lift = -0.005 + inside * (0.0062 + body * (0.006 + comb * 1.5 + top * volume * (parted ? 1.15 - step(-0.05, 0.06, out.x) * 0.5 : 1)))
      /* The parting itself. */
      - (parted ? 0.007 * top * bump(out.x, 0, 0.034 + out.z * 0.05, 0, 0.0045, 1) : 0);
    out.addScaledVector(n, lift);
  });
}

/** Shoe or boot: rounded toe, flat sole, higher instep. Heel sits near z = 0. */
export function footGeometry(width: number, height: number, length: number) {
  const g = new THREE.SphereGeometry(1, seg(22), seg(16));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const y = p.getY(i);
    const toe = step(-0.2, 1, z);
    const rise = 1 - toe * 0.42;
    p.setXYZ(i, p.getX(i) * width * (1 - 0.12 * step(0.55, 1, z) + 0.12 * bump(z, 0, 0.4, 0, 0.3, 1)), y > 0 ? y * height * rise : y * 0.02, z * length);
  }
  g.computeVertexNormals();
  return g;
}

/** Palm, four curled fingers and a thumb. The palm faces -X at side = 1. */
export function handParts(side: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [new THREE.SphereGeometry(1, seg(12), seg(10)).scale(0.0165, 0.046, 0.04).translate(0, -0.004, 0)];
  const segment = (r: number, length: number, x: number, y: number, z: number, curl: number) =>
    new THREE.CapsuleGeometry(r, length, detail.value < 0.7 ? 1 : 2, seg(7)).rotateZ(-side * curl).translate(-side * x, y, z);
  for (let i = 0; i < 4; i++) {
    const z = 0.027 - i * 0.018;
    const s = [0.92, 1, 0.96, 0.82][i];
    out.push(segment(0.0092 * s, 0.026 * s, 0.003, -0.054, z, 0.35));
    out.push(segment(0.0084 * s, 0.02 * s, 0.02, -0.078, z, 1.25));
    out.push(segment(0.0076 * s, 0.012 * s, 0.035, -0.068, z, 2.6));
  }
  out.push(new THREE.CapsuleGeometry(0.0105, 0.034, 2, 7).rotateX(-0.6).rotateZ(-side * 0.4).translate(-side * 0.013, -0.022, 0.041));
  return out;
}
