import { gunzipSync } from "three/examples/jsm/libs/fflate.module.js";

/* The packed files' compression. Neighbouring vertices, triangles and frames
   are nearly alike, so each number is stored as its difference from the one
   before, low bytes apart from high ones, and the whole is gzipped. */

/** Where a run of numbers sits in the open file, how wide one is in bytes, and
    how many make a row. */
export type Section = [offset: number, length: number, size: 1 | 2, width: number];

export interface Squeezed {
  sections: Section[];
  /** The gzipped block, from the end of the header. */
  squeezed: [offset: number, length: number];
}

const numbers = (b: Uint8Array, [at, length, size]: Section) => (size === 2 ? new Uint16Array(b.buffer, b.byteOffset + at, length / 2) : new Uint8Array(b.buffer, b.byteOffset + at, length));

export function squeeze(plain: Uint8Array, sections: Section[]) {
  const out = new Uint8Array(plain.length);
  for (const s of sections) {
    const [at, , size, width] = s;
    const a = numbers(plain, s);
    const shift = 32 - size * 8;
    let k = 0;
    for (let c = 0; c < width; c++) {
      for (let i = c, last = 0; i < a.length; last = a[i], i += width) {
        const d = ((a[i] - last) << shift) >> shift;
        const z = (d << 1) ^ (d >> 31);
        out[at + k] = z;
        if (size === 2) out[at + a.length + k] = z >> 8;
        k++;
      }
    }
  }
  return out;
}

export function expand(packed: Uint8Array, sections: Section[]) {
  const out = new Uint8Array(packed.length);
  for (const s of sections) {
    const [at, , size, width] = s;
    const a = numbers(out, s);
    let k = 0;
    for (let c = 0; c < width; c++) {
      for (let i = c, last = 0; i < a.length; i += width) {
        const z = packed[at + k] | (size === 2 ? packed[at + a.length + k] << 8 : 0);
        last = a[i] = last + ((z >>> 1) ^ -(z & 1));
        k++;
      }
    }
  }
  return out;
}

/** Reads a packed file: its header, where the rest begins, and the open numbers. */
export function open<T>(bytes: ArrayBuffer) {
  const size = new DataView(bytes).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, size))) as T & Squeezed;
  const base = 4 + size;
  const [at, length] = header.squeezed;
  const data = expand(gunzipSync(new Uint8Array(bytes, base + at, length)), header.sections);
  return { header, base, data: data.buffer as ArrayBuffer };
}
