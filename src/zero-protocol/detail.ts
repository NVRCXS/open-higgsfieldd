import * as THREE from "three";

/* One small tile of wear, worked out at start-up and laid over every hard
   surface: red and green tilt the light, blue is grime, alpha is cracks. */

const SIZE = 512;

/** Smooth noise that repeats every `cells`, so the tile has no seam. */
function field(cells: number, octaves: number, seed: number) {
  const out = new Float32Array(SIZE * SIZE);
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const amp = 0.5 ** o;
    total += amp;
    const grid = new Float32Array(n * n);
    let s = seed + o * 101;
    for (let i = 0; i < grid.length; i++) grid[i] = (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    /* The weights repeat along a row, so they are worked out once. */
    const cell = new Int32Array(SIZE);
    const next = new Int32Array(SIZE);
    const ease = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) {
      const p = (i / SIZE) * n;
      const f = p - Math.floor(p);
      cell[i] = Math.floor(p);
      next[i] = (cell[i] + 1) % n;
      ease[i] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < SIZE; y++) {
      const a = cell[y] * n;
      const b = next[y] * n;
      const v = ease[y];
      for (let x = 0; x < SIZE; x++) {
        const l = grid[a + cell[x]] * (1 - v) + grid[b + cell[x]] * v;
        const r = grid[a + next[x]] * (1 - v) + grid[b + next[x]] * v;
        out[y * SIZE + x] += (l + (r - l) * ease[x]) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function make() {
  const high = field(16, 4, 7);
  const grime = field(4, 5, 31);
  const vein = field(3, 4, 77);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const wrap = SIZE - 1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const crack = Math.max(0, 1 - Math.abs(vein[i] - 0.5) * 90) * Math.min(1, Math.max(0, grime[i] * 5 - 2.2));
      data[i * 4] = byte(0.5 + (high[i] - high[y * SIZE + ((x + 1) & wrap)]) * 4);
      data[i * 4 + 1] = byte(0.5 + (high[i] - high[((y + 1) & wrap) * SIZE + x]) * 4);
      data[i * 4 + 2] = byte((grime[i] - 0.5) * 1.9 + (high[i] - 0.5) * 0.7 + 0.5);
      data[i * 4 + 3] = byte(crack);
    }
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Shared by every material that wears. Filled in by the first to ask. */
const tile: { value: THREE.Texture | null } = { value: null };
export function wear() {
  tile.value ??= make();
  return tile;
}

/** Where the roof's lamps fall, painted by the roof itself. */
export const spill: { value: THREE.Texture | null } = { value: null };
