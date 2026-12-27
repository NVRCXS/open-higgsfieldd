import * as THREE from "three";

/* Real people moving: motion capture cut and fitted to this skeleton by
   scripts/zero-protocol-motion. */

export type MotionBone =
  | "hips" | "spine" | "chest" | "neck" | "head" | "clavL" | "armL" | "foreL" | "handL" | "clavR" | "armR" | "foreR" | "handR"
  | "thighL" | "shinL" | "footL" | "toeL" | "thighR" | "shinR" | "footR" | "toeR";

interface Take {
  start: number;
  frames: number;
  /** Frames on which a blow lands. */
  marks: number[];
  /** Ground one full cycle covers, for loops that travel. */
  stride: number;
}

/** One instant: joint turns, hip-joint height, and the lower foot's height. */
export interface Sample {
  q: THREE.Quaternion[];
  hips: number;
  toe: number;
}

const other = new THREE.Quaternion();

export class Motion {
  readonly bones: MotionBone[];
  readonly takes: Record<string, Take>;
  private readonly data: Int16Array;
  private readonly swap: number[];
  private readonly width: number;

  constructor(bytes: ArrayBuffer) {
    const size = new DataView(bytes).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, size))) as { bones: MotionBone[]; takes: Record<string, Take> };
    this.bones = header.bones;
    this.takes = header.takes;
    this.data = new Int16Array(bytes, 4 + size);
    this.width = this.bones.length * 4 + 2;
    this.swap = this.bones.map((b) => this.bones.indexOf((b.endsWith("L") ? b.slice(0, -1) + "R" : b.endsWith("R") ? b.slice(0, -1) + "L" : b) as MotionBone));
  }

  blank(): Sample {
    return { q: this.bones.map(() => new THREE.Quaternion()), hips: 0, toe: 0 };
  }

  /** Reads between frames. Loops wrap round; other takes hold their ends. */
  sample(name: string, frame: number, out: Sample, loop = false, mirror = false) {
    const { start, frames } = this.takes[name];
    const { data, width } = this;
    const at = loop ? ((frame % frames) + frames) % frames : Math.max(0, Math.min(frames - 1, frame));
    const i = Math.floor(at);
    const t = at - i;
    const a = start + i * width;
    const b = start + (loop ? (i + 1) % frames : Math.min(frames - 1, i + 1)) * width;
    for (let n = 0; n < this.bones.length; n++) {
      const q = out.q[mirror ? this.swap[n] : n].fromArray(data, a + n * 4).normalize();
      q.slerp(other.fromArray(data, b + n * 4).normalize(), t);
      if (mirror) q.set(q.x, -q.y, -q.z, q.w);
    }
    const value = (n: number) => (data[a + n] + (data[b + n] - data[a + n]) * t) / 10000;
    out.hips = value(width - 2);
    out.toe = value(width - 1);
    return out;
  }
}

/** Moves `a` toward `b`. */
export function blend(a: Sample, b: Sample, t: number) {
  a.q.forEach((q, i) => q.slerp(b.q[i], t));
  a.hips += (b.hips - a.hips) * t;
  a.toe += (b.toe - a.toe) * t;
}
