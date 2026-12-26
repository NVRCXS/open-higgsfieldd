import type { ClipName } from "./fighter";
import { BOSS_NAME, HERO_NAME } from "./rounds";
import type { EnemyRole, FinisherKind } from "./rounds";

/* What enemies are made of and what they can do. Behaviour lives in game.ts. */

export interface Stats {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  /** Punishment absorbed before the guard breaks. */
  poise: number;
  scale: number;
  /** Multipliers on the round's block, dodge and counter chances. */
  block: number;
  dodge: number;
  counter: number;
}

export const STATS: Record<EnemyRole, Stats> = {
  warden: { name: "Warden", hp: 44, speed: 3.9, damage: 9, poise: 34, scale: 1, block: 1, dodge: 0.8, counter: 0.6 },
  gunner: { name: "Gunner", hp: 34, speed: 3.3, damage: 11, poise: 24, scale: 0.99, block: 0.4, dodge: 1.5, counter: 0 },
  elite: { name: "Elite warden", hp: 88, speed: 3.6, damage: 13, poise: 70, scale: 1.09, block: 1.7, dodge: 1.2, counter: 1.5 },
  boss: { name: BOSS_NAME, hp: 720, speed: 4.6, damage: 13, poise: 130, scale: 1.08, block: 1.8, dodge: 1.6, counter: 1.8 },
};

export interface Attack {
  clip: ClipName;
  /** Seconds into the clip at which it connects. */
  hits: number[];
  /** Times the round's warning. */
  windup: number;
  damage: number;
  reach: number;
  /** Metres per second forward as it lands. */
  lunge: number;
  /** Distances it may start from. */
  from: number;
  to: number;
  /** Sweeps and shockwaves go under a jump. */
  low?: boolean;
  /** Goes through a held block, though not a well-timed one. */
  heavy?: boolean;
  spin?: number;
  leap?: number;
  gun?: boolean;
  shock?: number;
  /** May follow straight on if you are still there. */
  then?: AttackName;
}

export const ATTACKS = {
  jab: { clip: "jab", hits: [0.09], windup: 0.75, damage: 0.7, reach: 2.1, lunge: 4, from: 0, to: 1.9, then: "cross" },
  cross: { clip: "cross", hits: [0.12], windup: 1, damage: 1, reach: 2.2, lunge: 5, from: 0, to: 1.9 },
  elbow: { clip: "elbow", hits: [0.13], windup: 0.85, damage: 1, reach: 2, lunge: 4, from: 0, to: 1.8, then: "kick" },
  kick: { clip: "kick", hits: [0.18], windup: 1.05, damage: 1.2, reach: 2.5, lunge: 3, from: 0, to: 2.3, spin: -1 },
  sweep: { clip: "sweep", hits: [0.22], windup: 1.05, damage: 0.9, reach: 2.7, lunge: 2, from: 0, to: 2.4, spin: 1, low: true },
  hammer: { clip: "heavy", hits: [0.33], windup: 1.25, damage: 1.7, reach: 2.4, lunge: 3, from: 0, to: 2.1, heavy: true },
  dash: { clip: "dash", hits: [0.16], windup: 1, damage: 1.1, reach: 2.1, lunge: 17, from: 2.6, to: 5.5 },
  leap: { clip: "flyingKick", hits: [0.34], windup: 1.1, damage: 1.4, reach: 2.4, lunge: 13, from: 3.2, to: 7, leap: 1.1 },
  spin: { clip: "hurricane", hits: [0.18, 0.4], windup: 1.15, damage: 0.8, reach: 2.8, lunge: 5, from: 0, to: 2.6, spin: 2 },
  palms: { clip: "palms", hits: [0.24], windup: 1.1, damage: 1.5, reach: 2.4, lunge: 6, from: 0, to: 2.2, heavy: true },
  shot: { clip: "shoot", hits: [0.02], windup: 1.5, damage: 1, reach: 0, lunge: 0, from: 3, to: 19, gun: true },
  burst: { clip: "shoot", hits: [0.02, 0.14, 0.26], windup: 1.1, damage: 0.7, reach: 0, lunge: 0, from: 5, to: 22, gun: true },
  flurry: { clip: "jab", hits: [0.09], windup: 0.6, damage: 0.6, reach: 2.2, lunge: 6, from: 0, to: 2.2, then: "elbow" },
  quake: { clip: "slam", hits: [0.42], windup: 1.2, damage: 1.5, reach: 6.2, lunge: 3, from: 0, to: 6, leap: 2.2, low: true, shock: 6.2, heavy: true },
} satisfies Record<string, Attack>;
export type AttackName = "jab" | "cross" | "elbow" | "kick" | "sweep" | "hammer" | "dash" | "leap" | "spin" | "palms" | "shot" | "burst" | "flurry" | "quake";

/** Later rounds and boss phases draw from longer lists. */
export function repertoire(role: EnemyRole, round: number, phase: number): AttackName[] {
  if (role === "gunner") return ["shot"];
  if (role === "boss") {
    if (phase === 1) return ["flurry", "cross", "kick", "palms", "dash"];
    if (phase === 2) return ["flurry", "elbow", "spin", "dash", "leap", "burst", "palms"];
    return ["flurry", "spin", "dash", "leap", "quake", "burst", "sweep", "palms"];
  }
  const list: AttackName[] = ["jab", "cross"];
  if (round >= 2) list.push("kick");
  if (round >= 3) list.push("elbow", "dash");
  if (round >= 4) list.push("sweep");
  if (role === "elite") list.push("spin", "hammer", "leap");
  return list;
}

/* ---------- finishers ---------- */

export interface Beat {
  t: number;
  clip?: ClipName;
  /** What the other one does. */
  foe?: ClipName;
  /** 1 for a clean hit, 2 for a crushing one. */
  hit?: 1 | 2;
  shot?: boolean;
  /** Metres per second along your facing, and up. Ends their part. */
  launch?: [number, number];
  /** Throws back everyone within this distance. */
  blast?: number;
}

export interface FinisherScript {
  name: string;
  length: number;
  /** Distance kept between the two; 0 leaves it as it was. */
  gap: number;
  beats: Beat[];
  /** Full turns between two times. */
  spin?: [from: number, to: number, turns: number];
  flip?: [from: number, to: number, turns: number];
  /** Both leave the ground, to this height. */
  rise?: [from: number, to: number, height: number];
  /** Shots walk round everyone in sight. */
  everyone?: boolean;
  reach: number;
}

export const FINISHERS: Record<FinisherKind, FinisherScript[]> = {
  martial: [
    { name: "Last word", length: 1.6, gap: 1.05, reach: 3, spin: [0.92, 1.2, 1], beats: [
      { t: 0, clip: "elbow" }, { t: 0.12, hit: 1, foe: "staggerA" }, { t: 0.32, clip: "cross" }, { t: 0.43, hit: 1, foe: "staggerB" },
      { t: 0.62, clip: "kick" }, { t: 0.8, hit: 1, foe: "staggerA" }, { t: 0.94, clip: "backfist" }, { t: 1.1, hit: 2, launch: [15, 4] },
    ] },
    { name: "Full stop", length: 1.7, gap: 1.05, reach: 3.1, flip: [0.72, 1.08, 1], beats: [
      { t: 0, clip: "jab" }, { t: 0.09, hit: 1, foe: "staggerA" }, { t: 0.26, clip: "knee" }, { t: 0.42, hit: 1, foe: "staggerB" },
      { t: 0.78, clip: "axe" }, { t: 1.08, hit: 2, launch: [4, 6] },
    ] },
  ],
  gun: [{ name: "Closing argument", length: 1.5, gap: 0, reach: 2.6, beats: [
    { t: 0.24, shot: true, hit: 1, foe: "staggerA" }, { t: 0.46, shot: true, hit: 1, foe: "staggerB" }, { t: 0.95, shot: true, hit: 2, launch: [11, 4] },
  ] }],
  gunfu: [{ name: "Short conversation", length: 1.75, gap: 1.05, reach: 2.9, spin: [0.72, 1.1, 1], beats: [
    { t: 0, clip: "palms" }, { t: 0.22, hit: 1, foe: "staggerB" }, { t: 0.42, clip: "pointBlank" }, { t: 0.56, shot: true, hit: 1, foe: "staggerA" },
    { t: 0.72, clip: "backfist" }, { t: 0.98, hit: 1, foe: "staggerB" }, { t: 1.1, clip: "pointBlank" }, { t: 1.25, shot: true, hit: 2, launch: [14, 4] },
  ] }],
  aerial: [{ name: "Zenith", length: 1.7, gap: 0.95, reach: 3.7, rise: [0, 1.12, 2.7], flip: [0.9, 1.12, 1], beats: [
    { t: 0, clip: "airOne", foe: "airborne" }, { t: 0.1, hit: 1 }, { t: 0.32, clip: "airTwo" }, { t: 0.44, hit: 1 }, { t: 0.62, clip: "airThree" }, { t: 0.76, hit: 1 },
    { t: 0.92, clip: "slam" }, { t: 1.12, hit: 2, launch: [2, -17], blast: 3 },
  ] }],
  wall: [{ name: "Hard stop", length: 1.4, gap: 1.05, reach: 3.6, beats: [
    { t: 0.16, clip: "cross" }, { t: 0.27, hit: 1, foe: "staggerA" }, { t: 0.5, clip: "palms" }, { t: 0.72, hit: 2, launch: [21, 3.4] },
  ] }],
  crowd: [{ name: "Eye of the storm", length: 1.9, gap: 1.2, reach: 4.6, spin: [0.05, 0.75, 3], beats: [
    { t: 0, clip: "hurricane" }, { t: 0.18, hit: 1, blast: 2.6, foe: "staggerA" }, { t: 0.42, hit: 1, foe: "staggerB" }, { t: 0.66, hit: 1, foe: "staggerA" },
    { t: 0.92, clip: "slam" }, { t: 1.12, hit: 2, launch: [12, 5], blast: 5.2 },
  ] }],
  deadTime: [{ name: "Dead time", length: 1.9, gap: 0, reach: 3.2, everyone: true, beats: [
    { t: 0.24, shot: true, hit: 2 }, { t: 0.5, shot: true, hit: 2 }, { t: 0.76, shot: true, hit: 2 }, { t: 1.02, shot: true, hit: 2 }, { t: 1.28, shot: true, hit: 2 },
  ] }],
  ultimate: [{ name: "Zero Protocol", length: 5, gap: 1.05, reach: 3.7, rise: [1.42, 3.55, 3.2], spin: [0.86, 1.12, 1], flip: [3.2, 3.55, 1], beats: [
    { t: 0, clip: "jab" }, { t: 0.09, hit: 1, foe: "staggerA" }, { t: 0.24, clip: "cross" }, { t: 0.35, hit: 1, foe: "staggerB" }, { t: 0.52, clip: "elbow" }, { t: 0.64, hit: 1, foe: "staggerA" },
    { t: 0.84, clip: "kick" }, { t: 1.02, hit: 1, foe: "staggerB" }, { t: 1.24, clip: "launcher" }, { t: 1.42, hit: 2, foe: "airborne" },
    { t: 1.72, clip: "airOne" }, { t: 1.82, hit: 1 }, { t: 2, clip: "airTwo" }, { t: 2.12, hit: 1 }, { t: 2.3, clip: "airThree" }, { t: 2.44, hit: 1 },
    { t: 2.72, shot: true, hit: 1 }, { t: 2.86, shot: true, hit: 1 }, { t: 3, shot: true, hit: 1 },
    { t: 3.24, clip: "slam" }, { t: 3.55, hit: 2, launch: [1, -20], blast: 8 },
  ] }],
};

/** What the boss says as each phase opens. */
export const PHASE_LINES = [`${BOSS_NAME}: You have cost me nine squads, ${HERO_NAME}.`, `${BOSS_NAME}: Enough manners.`, `${BOSS_NAME}: Then we both stop pretending.`];
