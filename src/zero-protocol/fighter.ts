import * as THREE from "three";

import { personMaterial } from "./cast";
import type { BoneName, Cast, Model, Role } from "./cast";
import { blend } from "./motion";
import type { Motion, MotionBone, Sample } from "./motion";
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
  /** Keys move only the upper body; the legs keep the captured stance. */
  standing?: boolean;
  /** Plays a capture instead of keys, its blows landing at `hits` seconds. */
  take?: string;
  hits?: number[];
}
const take = (name: string, length: number, hits: number[] = []): Clip => ({ length, keys: [], take: name, hits });

const GUARD: Pose = {
  spine: [0.1, -0.32, 0], head: [-0.02, 0.3, 0],
  armL: [-1.05, 0, 0.12], foreL: [-1.55, 0, -0.25], armR: [-0.65, 0, -0.22], foreR: [-1.95, 0, 0.3],
  thighL: [-0.38, 0, 0.1], shinL: [0.42, 0, 0], thighR: [0.2, 0, -0.14], shinR: [0.42, 0, 0], y: -0.06,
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
  jab: take("jab", 0.4, [0.12]),
  cross: take("cross", 0.46, [0.15]),
  kick: take("kick", 0.72, [0.26]),
  launcher: take("launcher", 0.7, [0.26]),
  heavy: take("heavy", 0.8, [0.3]),
  windup: { standing: true, length: 9, rate: 12, keys: [[0, WIND]] },
  elbow: take("elbow", 0.5, [0.15]),
  backfist: take("backfist", 0.7, [0.26]),
  sweep: { length: 0.6, rate: 26, keys: [[0, { spine: [0.7, 0.4, 0], head: [-0.4, 0, 0], armL: [-0.7, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-0.9, 0, -0.3], foreR: [-0.1, 0, 0], thighL: [-1.9, 0, 0.2], shinL: [2.2, 0, 0], thighR: [-1.35, 0, -0.75], shinR: [0.05, 0, 0], y: -0.56 }], [0.42, GUARD]] },
  axe: take("axe", 0.88, [0.36]),
  hurricane: take("hurricane", 1.1, [0.28, 0.5, 0.66]),
  knee: take("knee", 0.8, [0.24]),
  palms: take("palms", 0.72, [0.24]),
  dash: take("dash", 0.56, [0.17]),
  slide: { length: 0.62, rate: 30, keys: [[0, { hips: [-0.75, 0, 0], spine: [0.15, 0.3, 0], head: [0.4, 0, 0], armL: [0.6, 0, 0.9], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -0.9], foreR: [-0.8, 0, 0], thighR: [-0.85, 0, -0.1], shinR: [0.02, 0, 0], thighL: [-0.9, 0, 0.35], shinL: [2, 0, 0], y: -0.62 }], [0.42, GUARD]] },
  flyingKnee: { length: 0.62, rate: 26, keys: [[0, { spine: [0.35, -0.2, 0], armL: [-1.8, 0, 0.3], foreL: [-1.4, 0, 0], armR: [0.6, 0, -0.4], foreR: [-1.6, 0, 0], thighR: [-2, 0, -0.05], shinR: [2.2, 0, 0], thighL: [0.55, 0, 0.1], shinL: [0.6, 0, 0] }], [0.44, GUARD]] },
  flyingKick: take("flyingKick", 0.86, [0.32]),
  airOne: take("jab", 0.38, [0.12]),
  airTwo: take("cross", 0.42, [0.14]),
  airThree: { length: 0.52, rate: 28, keys: [[0, { spine: [-0.4, 0.4, 0.2], armL: [-0.5, 0, 1.1], foreL: [-0.6, 0, 0], armR: [0.3, 0, -1.1], foreR: [-0.6, 0, 0], thighR: [-1.6, 0, -0.4], shinR: [0.03, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [1.8, 0, 0] }]] },
  slam: { length: 0.56, rate: 28, keys: [[0, { spine: [-0.4, 0, 0], armL: [-2.9, 0, 0.1], foreL: [-0.7, 0, 0], armR: [-2.9, 0, -0.1], foreR: [-0.7, 0, 0], thighL: [-0.6, 0, 0.1], shinL: [1.6, 0, 0], thighR: [-0.6, 0, -0.1], shinR: [1.6, 0, 0] }], [0.17, { spine: [0.8, 0, 0], armL: [-0.8, 0, 0.05], foreL: [-0.1, 0, 0], armR: [-0.8, 0, -0.05], foreR: [-0.1, 0, 0], thighL: [-0.9, 0, 0.2], shinL: [1.3, 0, 0], thighR: [-0.5, 0, -0.2], shinR: [1.3, 0, 0] }], [0.44, GUARD]] },
  /* Acrobatics. The game turns the body; these only shape it. */
  backflip: take("backflip", 0.74),
  aerial: take("aerial", 0.5),
  roll: take("roll", 0.62),
  block: { standing: true, length: 9, rate: 34, keys: [[0, { ...GUARD, spine: [0.22, -0.15, 0], head: [0.15, 0.1, 0], armL: [-1.35, -0.45, 0.1], foreL: [-1.95, 0, -0.35], armR: [-1.2, 0.45, -0.1], foreR: [-2.05, 0, 0.35], y: -0.14 }]] },
  blockHit: { standing: true, length: 0.24, rate: 40, keys: [[0, { ...GUARD, spine: [-0.12, -0.2, 0], armL: [-1.15, -0.45, 0.2], foreL: [-2.2, 0, -0.35], armR: [-1, 0.45, -0.2], foreR: [-2.25, 0, 0.35], y: -0.16 }]] },
  jump: { length: 9, rate: 20, keys: [[0, { spine: [0.18, 0, 0], armL: [-0.9, 0, 0.7], foreL: [-0.8, 0, 0], armR: [-0.5, 0, -0.7], foreR: [-0.9, 0, 0], thighL: [-1.25, 0, 0.1], shinL: [1.35, 0, 0], thighR: [-0.25, 0, -0.1], shinR: [1.2, 0, 0] }], [0.3, { spine: [0.05, 0, 0], armL: [-0.6, 0, 1], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -1], foreR: [-0.4, 0, 0], thighL: [-0.7, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.1, 0, -0.1], shinR: [0.6, 0, 0] }]] },
  pointBlank: { standing: true, length: 0.66, rate: 36, keys: [[0, { ...GUARD, spine: [0.1, 0.5, 0], armL: [-1.4, 0.3, 0.3], foreL: [-1.7, 0, 0], armR: [-0.7, 0, -0.3], foreR: [-1.9, 0, 0] }], [0.1, { ...GUARD, spine: [0.14, 0.45, 0], armR: [-1.5, -0.1, 0], foreR: [-0.04, 0, 0], armL: [-1.1, 0.5, 0], foreL: [-1.7, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [0.7, 0, 0], thighR: [0.55, 0, -0.1], y: -0.13 }], [0.2, { ...GUARD, spine: [-0.1, 0.1, 0], armR: [-1.95, 0, -0.1], foreR: [-0.5, 0, 0] }], [0.27, { ...GUARD, spine: [0.16, 0.5, 0], armR: [-1.55, -0.1, 0], foreR: [-0.02, 0, 0], armL: [-0.3, 0, 0.6], foreL: [-1.2, 0, 0], y: -0.16 }], [0.5, GUARD]] },
  backdraft: take("backdraft", 1, [0.14, 0.36, 0.6]),
  dazed: { length: 9, rate: 9, keys: [[0, { spine: [0.42, 0.15, 0.1], head: [0.45, 0.2, 0.15], armL: [-0.25, 0, 0.12], foreL: [-0.3, 0, 0], armR: [-0.1, 0, -0.1], foreR: [-0.35, 0, 0], thighL: [-0.45, 0, 0.12], shinL: [0.75, 0, 0], thighR: [0.1, 0, -0.14], shinR: [0.55, 0, 0], y: -0.12 }]] },
  kneel: { length: 99, rate: 9, keys: [[0, { spine: [0.45, 0, 0], head: [-0.25, 0, 0], armL: [-0.55, 0, 0.2], foreL: [-0.6, 0, 0], armR: [0.1, 0, -0.35], foreR: [-0.3, 0, 0], thighL: [-1.55, 0, 0.12], shinL: [1.6, 0, 0], thighR: [0.05, 0, -0.1], shinR: [1.65, 0, 0], y: -0.45 }]] },
  powerSlide: { length: 0.74, rate: 26, keys: [[0, { hips: [-0.95, 0.25, 0], spine: [0.35, -0.3, 0.1], head: [0.5, 0.1, 0], armL: [0.75, 0, 0.75], foreL: [-0.35, 0, 0], armR: [-0.7, 0, -0.5], foreR: [-1.1, 0, 0], thighR: [-0.72, 0, -0.08], shinR: [0.05, 0, 0], thighL: [-1.05, 0, 0.5], shinL: [2.15, 0, 0], y: -0.66 }], [0.56, { ...GUARD, spine: [0.45, 0, 0], thighL: [-1.2, 0, 0.1], shinL: [1.4, 0, 0], y: -0.32 }]] },
  skid: { length: 0.26, rate: 30, keys: [[0, { hips: [0, 0.35, 0], spine: [-0.32, 0.3, 0], head: [0.2, -0.4, 0], armL: [-0.7, 0, 0.75], foreL: [-0.6, 0, 0], armR: [0.4, 0, -0.8], foreR: [-0.7, 0, 0], thighL: [-0.95, 0, 0.15], shinL: [0.35, 0, 0], thighR: [0.35, 0, -0.2], shinR: [1.05, 0, 0], y: -0.24 }]] },
  tuck: { length: 0.5, rate: 26, keys: [[0, { spine: [0.75, 0, 0], head: [0.4, 0, 0], armL: [-1.1, 0, 0.25], foreL: [-1.4, 0, 0], armR: [-1.1, 0, -0.25], foreR: [-1.4, 0, 0], thighL: [-1.9, 0, 0.1], shinL: [2, 0, 0], thighR: [-1.75, 0, -0.1], shinR: [2, 0, 0] }], [0.34, { spine: [0.15, 0, 0], armL: [-0.5, 0, 1], foreL: [-0.4, 0, 0], armR: [-0.4, 0, -1], foreR: [-0.4, 0, 0], thighL: [-0.8, 0, 0.1], shinL: [0.9, 0, 0], thighR: [-0.2, 0, -0.1], shinR: [0.7, 0, 0] }]] },
  /* One hand down on the obstacle, legs swung through together. */
  vault: { length: 0.9, rate: 26, keys: [[0, { hips: [0, 0, -0.25], spine: [0.55, 0.25, 0.2], head: [-0.4, -0.1, 0], armL: [-0.75, 0, 0.45], foreL: [-0.05, 0, 0], armR: [-0.3, 0, -1.1], foreR: [-0.5, 0, 0], thighL: [-1.45, 0, -0.35], shinL: [1.3, 0, 0], thighR: [-1.6, 0, -0.55], shinR: [0.9, 0, 0] }]] },
  aim: { standing: true, length: 9, rate: 12, keys: [[0, AIM]] },
  shoot: { standing: true, length: 0.35, rate: 40, keys: [[0, { ...AIM, armR: [-1.85, 0.42, 0], foreR: [-0.35, 0, 0], spine: [-0.08, -0.55, 0] }], [0.1, AIM]] },
  staggerA: { standing: true, length: 0.42, rate: 28, keys: [[0, { spine: [-0.45, 0.6, 0.1], head: [-0.3, 0.6, 0], armL: [-0.4, 0, 0.8], foreL: [-0.7, 0, 0], armR: [0.3, 0, -0.6], foreR: [-0.8, 0, 0], thighL: [-0.35, 0, 0.1], shinL: [0.6, 0, 0], thighR: [0.5, 0, -0.1], shinR: [0.3, 0, 0], y: -0.06 }], [0.26, GUARD]] },
  staggerB: { standing: true, length: 0.42, rate: 28, keys: [[0, { spine: [0.6, -0.5, -0.1], head: [0.4, -0.5, 0], armL: [-0.5, 0, 0.3], foreL: [-1.6, 0, 0], armR: [-0.5, 0, -0.3], foreR: [-1.6, 0, 0], thighL: [-0.55, 0, 0.1], shinL: [0.9, 0, 0], thighR: [0.2, 0, -0.1], shinR: [0.6, 0, 0], y: -0.12 }], [0.26, GUARD]] },
  airborne: { length: 9, rate: 14, keys: [[0, { spine: [0.35, 0, 0], head: [0.5, 0, 0], armL: [-1.7, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-1.5, 0, -0.7], foreR: [-0.5, 0, 0], thighL: [-0.9, 0, 0.2], shinL: [0.5, 0, 0], thighR: [-0.5, 0, -0.25], shinR: [0.8, 0, 0], y: 0 }]] },
  lying: { length: 9, rate: 14, keys: [[0, { armL: [-0.3, 0, 1.1], foreL: [-0.4, 0, 0], armR: [-0.2, 0, -0.9], foreR: [-0.7, 0, 0], thighL: [-0.12, 0, 0.18], shinL: [0.2, 0, 0], thighR: [-0.5, 0, -0.1], shinR: [0.9, 0, 0] }]] },
  getup: take("getup", 1.15),
  drop: { length: 9, rate: 18, keys: [[0, { spine: [0.1, 0, 0], armL: [-0.5, 0, 0.9], foreL: [-0.6, 0, 0], armR: [-0.5, 0, -0.9], foreR: [-0.6, 0, 0], thighL: [-0.5, 0, 0.1], shinL: [0.7, 0, 0], thighR: [-0.1, 0, -0.1], shinR: [0.4, 0, 0] }]] },
  land: { length: 0.5, rate: 24, keys: [[0, { spine: [0.75, 0, 0], head: [-0.5, 0, 0], armL: [-0.4, 0, 0.6], foreL: [-0.4, 0, 0], armR: [-0.9, 0, -0.1], foreR: [-0.1, 0, 0], thighL: [-1.7, 0, 0.2], shinL: [1.9, 0, 0], thighR: [-0.5, 0, -0.2], shinR: [1.9, 0, 0], y: -0.45 }], [0.3, GUARD]] },
} satisfies Record<string, Clip>;

export type ClipName = keyof typeof CLIPS;

/** Takes where the body, not the feet, carries the weight. */
const TUMBLES = ["roll", "getup", "backflip", "knee"];
/** Travelling loops, with the pace in m/s each was performed at. */
const GAITS: [string, number][] = [["walk", 1.5], ["jog", 3.3], ["run", 4.6]];
const UPPER: MotionBone[] = ["clavL", "armL", "foreL", "clavR", "armR", "foreR"];
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v1 = new THREE.Vector3();
const euler = new THREE.Euler();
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
  private hits: number[] = [];
  private mirrored = false;
  /* Every change of motion fades from the pose it interrupted. */
  private source = "";
  private fade = 1;
  private fadeFor = 0.2;
  private readonly from: THREE.Quaternion[];
  private fromHips = 0;
  private readonly now: Sample;
  private readonly spare: Sample;
  private readonly model: Model;
  private readonly motion: Motion;
  /** Which way the hips point while the shoulders stay square. */
  private veer = 0;
  private backing = false;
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

  constructor(readonly role: Role, readonly scale: number, cast: Cast, level = 0) {
    const model = (this.model = cast[role]);
    this.motion = cast.motion;
    this.now = cast.motion.blank();
    this.spare = cast.motion.blank();
    this.from = cast.motion.blank().q;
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

  /** `hits` are the seconds at which blows must land, if not the usual ones. */
  play(name: ClipName | null, hits?: number[], mirrored = false) {
    const clip: Clip | null = name ? CLIPS[name] : null;
    this.clip = clip;
    this.clipTime = 0;
    this.hits = hits ?? clip?.hits ?? [];
    this.mirrored = mirrored;
    if (clip?.take) this.source = "";
    if (name === "getup") {
      /* The capture starts flat on its back, so the tilt moves into the hips. */
      const { hips } = this.bones;
      hips.quaternion.premultiply(q1.setFromAxisAngle(RIGHT, this.tip));
      hips.position.y = 0.16;
      this.tip = 0;
    }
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

    const speed = Math.hypot(forward, side);
    const { clip, now } = this;
    /* Captured motion runs the show unless a clip is made of keys. */
    const captured = !clip || !!clip.take || !!clip.standing;
    const overlay = this.aim !== "none" || !!clip?.standing;
    let pose: Pose = {};
    let rate = clip?.rate ?? 20;
    if (clip) for (const [t, p] of clip.keys) if (this.clipTime >= t) pose = p;
    if (captured) {
      if (clip?.take) this.motion.sample(clip.take, this.frame(clip), now, false, this.mirrored);
      else if (speed > 0.4) this.gait(dt, forward, side, speed);
      else {
        this.veer = 0;
        this.motion.sample(this.stance > 0.5 ? "stance" : "ease", this.time * 30, now, true);
      }
    }
    const source = !captured ? "keys" : `${clip?.take ?? (speed > 0.4 ? "gait" : this.stance > 0.5 ? "stance" : "ease")}${overlay}`;
    const fresh = source !== this.source;
    if (fresh) {
      this.motion.bones.forEach((b, i) => this.from[i].copy(this.bones[b].quaternion));
      this.fromHips = this.bones.hips.position.y;
      this.fade = 0;
      this.fadeFor = clip?.take ? 0.1 : captured && !overlay ? 0.24 : 0.12;
      this.source = source;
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

    /* A key pose fading in from a capture starts whole, not from stale angles. */
    const k = fresh ? 1 : damp(rate, dt);
    const { goal, bones } = this;
    for (const name of POSED) {
      const [x, y, z] = pose[name] ?? ZERO;
      const g = goal[name];
      const looking = loose && name === "head" ? this.look * 0.65 : loose && name === "spine" ? this.look * 0.2 : 0;
      g.x += (x - g.x) * k;
      g.y += (y + looking - g.y) * k;
      g.z += (z - g.z) * k;
    }
    const joint = (name: Posed, share = 1) => euler.set(goal[name].x * share, goal[name].y * share, goal[name].z * share);
    if (captured) {
      const at = (b: MotionBone) => now.q[this.motion.bones.indexOf(b)];
      if (overlay) {
        /* Shoulders square to the target whatever the hips are doing. */
        at("spine").setFromEuler(joint("spine", 0.5)).premultiply(q1.copy(at("hips")).invert());
        at("chest").setFromEuler(joint("spine", 0.5));
        at("neck").setFromEuler(joint("head", 0.4));
        at("head").setFromEuler(joint("head", 0.6));
        for (const b of ["armL", "foreL", "armR", "foreR"] as const) at(b).setFromEuler(joint(b));
        for (const b of ["clavL", "clavR"] as const) at(b).identity();
      } else if (loose) for (const b of ["neck", "head"] as const) at(b).premultiply(q1.setFromAxisAngle(UP, this.look * 0.35));
      /* These shoes are flat where the performers' toes were not. */
      at("toeL").identity();
      at("toeR").identity();
      this.motion.bones.forEach((b, i) => bones[b].quaternion.copy(now.q[i]));
    } else {
      for (const name of ["hips", "armL", "foreL", "armR", "foreR", "thighL", "shinL", "thighR", "shinR"] as const) bones[name].rotation.copy(joint(name));
      /* A back bends along its length, and a neck shares the turn of the head. */
      bones.spine.rotation.copy(joint("spine", 0.48));
      bones.chest.rotation.copy(joint("spine", 0.52));
      bones.neck.rotation.copy(joint("head", 0.4));
      bones.head.rotation.copy(joint("head", 0.6));
    }
    this.fingers(damp(rate, dt), captured && !overlay);
    if (!captured) this.stand(k, pose.y ?? 0);
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / this.fadeFor);
      const w = this.fade * this.fade * (3 - 2 * this.fade);
      this.motion.bones.forEach((b, i) => bones[b].quaternion.slerpQuaternions(this.from[i], q1.copy(bones[b].quaternion), w));
      if (captured) this.plant(TUMBLES.includes(clip?.take ?? ""));
      bones.hips.position.y = this.fromHips + (bones.hips.position.y - this.fromHips) * w;
    } else if (captured) this.plant(TUMBLES.includes(clip?.take ?? ""));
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

  /** Lines each recorded blow up with the moment it lands in play. */
  private frame(clip: Clip) {
    const { marks, frames } = this.motion.takes[clip.take!];
    const { hits, clipTime: t } = this;
    /* A short wind-up starts part way in rather than rushing the whole swing. */
    let t0 = 0;
    let f0 = hits.length ? Math.max(0, marks[0] - hits[0] * 55) : 0;
    for (let i = 0; i < Math.min(hits.length, marks.length); i++) {
      if (t < hits[i]) return f0 + ((marks[i] - f0) * (t - t0)) / (hits[i] - t0);
      t0 = hits[i];
      f0 = marks[i];
    }
    return f0 + ((frames - 1 - f0) * (t - t0)) / Math.max(0.1, clip.length - t0);
  }

  /** Walk, jog, run and backpedal, mixed by pace, with hips turned to the way
      you go and shoulders kept to the way you face. */
  private gait(dt: number, forward: number, side: number, speed: number) {
    const { motion, now, spare } = this;
    const heading = Math.atan2(side, forward);
    this.backing = Math.abs(heading) > (this.backing ? 1.5 : 1.9);
    const turn = this.backing ? heading - Math.sign(heading) * Math.PI : heading;
    this.veer += (turn - this.veer) * damp(11, dt);
    let stride = motion.takes.back.stride;
    let pace = 1.45;
    if (this.backing) motion.sample("back", this.phase * 32, now, true);
    else {
      const upper = Math.max(1, GAITS.findIndex(([, v]) => v >= speed));
      const n = speed >= GAITS[2][1] ? 2 : upper;
      const [slow, v0] = GAITS[n - 1];
      const [quick, v1] = GAITS[n];
      const w = Math.max(0, Math.min(1, (speed - v0) / (v1 - v0)));
      motion.sample(slow, this.phase * 32, now, true);
      blend(now, motion.sample(quick, this.phase * 32, spare, true), w);
      stride = motion.takes[slow].stride * (1 - w) + motion.takes[quick].stride * w;
      pace = v0 * (1 - w) + v1 * w;
    }
    /* Faster than it was performed: longer strides as well as quicker ones. */
    this.phase = (this.phase + (speed / (stride * Math.sqrt(speed / pace))) * dt) % 1;

    const q = (b: MotionBone) => now.q[motion.bones.indexOf(b)];
    const hips = q("hips");
    q2.copy(hips);
    hips.premultiply(q1.setFromAxisAngle(UP, this.veer));
    q("spine").premultiply(q2).premultiply(q1.setFromAxisAngle(UP, this.veer * 0.2)).premultiply(q1.copy(hips).invert());
    /* Moving slowly in a fight, the hands stay up. */
    const guard = this.stance * Math.max(0, Math.min(1, (5.4 - speed) / 1.4));
    if (guard > 0) {
      motion.sample("stance", this.time * 30, spare, true);
      for (const b of UPPER) q(b).slerp(spare.q[motion.bones.indexOf(b)], guard);
    }
  }

  /** Sets the hips so the lower foot is exactly as high as it was in life. */
  private plant(tumbling: boolean) {
    const { bones, now, model } = this;
    const { thighL, footL, toeL } = model.at;
    const body = this.hipsAt + now.hips - thighL.y;
    let low = 0;
    for (const s of ["L", "R"] as const) {
      const foot = bones[`foot${s}`];
      const toe = bones[`toe${s}`];
      for (const ball of [true, false]) {
        if (ball) v1.copy(toe.position);
        else v1.set(0, 0.03 - footL.y, -0.05);
        for (const b of [foot, bones[`shin${s}`], bones[`thigh${s}`]]) v1.applyQuaternion(b.quaternion).add(b.position);
        low = Math.min(low, v1.applyQuaternion(bones.hips.quaternion).y - (ball ? toeL.y - 0.02 : 0));
      }
    }
    const feet = now.toe - low;
    /* Off the ground the game's own arc does the lifting. */
    const air = Math.max(0, Math.min(1, this.y * 4));
    bones.hips.position.y = (tumbling ? body : feet) * (1 - air) + Math.min(this.hipsAt, body) * air;
    this.lift = bones.hips.position.y - this.hipsAt;
  }

  /** Hands: open, closed, or round a grip. Captures leave them out. */
  private fingers(k: number, captured: boolean) {
    const { goal, bones } = this;
    const fist = this.aim !== "none" || this.gunR.visible ? 0.82 : this.stance > 0.5 ? 1 : 0.28;
    this.grip += (fist - this.grip) * k;
    for (const s of ["L", "R"] as const) {
      const out = s === "L" ? 1 : -1;
      if (!captured) {
        const arm = goal[`arm${s}`];
        /* The shoulder girdle rises with a raised arm and rolls in with a punch. */
        const raised = Math.max(0, -arm.x - 0.7) * 0.13 + Math.max(0, arm.z * out) * 0.16;
        bones[`clav${s}`].rotation.set(0, out * -Math.max(0, -arm.x - 0.5) * 0.12, out * Math.min(0.42, raised));
      }
      bones[`hand${s}`].rotation.set(this.aim === "none" ? 0.06 : 0, 0, 0);
      bones[`fing${s}`].rotation.set(0, 0, out * -(0.12 + this.grip * 1.2));
      bones[`tip${s}`].rotation.set(0, 0, out * -(0.2 + this.grip * 1.55));
      bones[`thumb${s}`].rotation.set(this.grip * 0.55, 0, out * -this.grip * 0.5);
    }
  }

  /** Feet and hip height for clips made of keys. */
  private stand(k: number, poseY: number) {
    const { goal, bones } = this;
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

  /** The skirt trails movement on a spring and is shoved aside by the legs. */
  private swingCoat(dt: number, forward: number, gust: number) {
    const flap = Math.sin(this.time * 7.3) * 0.05 + Math.sin(this.time * 4.1) * 0.05;
    const target = Math.max(-0.2, Math.min(1.05, forward * 0.115)) + Math.abs(this.spin) * 0.12 + flap * (0.5 + gust + forward * 0.12);
    this.coatV += ((target - this.coat) * 60 - this.coatV * 8) * dt;
    this.coat += this.coatV * dt;
    const { coatBL, coatBR, coatFL, coatFR } = this.bones;
    /* How far each leg swings, read off the leg itself. */
    const swing = (b: THREE.Bone) => (v1.set(0, -1, 0).applyQuaternion(b.quaternion), Math.atan2(-v1.z, -v1.y));
    const legL = Math.max(-1.6, Math.min(1, swing(this.bones.thighL)));
    const legR = Math.max(-1.6, Math.min(1, swing(this.bones.thighR)));
    coatBL.rotation.x = Math.max(this.coat, legL * 0.9) + flap * 0.4;
    coatBR.rotation.x = Math.max(this.coat, legR * 0.9) - flap * 0.4;
    coatFL.rotation.x = Math.min(this.coat * 0.7, legL * 0.95);
    coatFR.rotation.x = Math.min(this.coat * 0.7, legR * 0.95);
    const flare = 0.05 + Math.abs(this.coat) * 0.16 + gust * 0.05;
    coatBL.rotation.z = coatFL.rotation.z = flare;
    coatBR.rotation.z = coatFR.rotation.z = -flare;
  }

  dispose() {
    this.material.dispose();
  }
}

const ZERO: V3 = [0, 0, 0];
