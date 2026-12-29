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
  striker: { name: "Striker", hp: 38, speed: 5, damage: 8, poise: 26, scale: 0.99, block: 0.5, dodge: 2, counter: 1 },
  elite: { name: "Elite warden", hp: 88, speed: 3.6, damage: 13, poise: 70, scale: 1.09, block: 1.7, dodge: 1.2, counter: 1.5 },
  boss: { name: BOSS_NAME, hp: 720, speed: 4.6, damage: 13, poise: 130, scale: 1.08, block: 1.8, dodge: 1.6, counter: 1.8 },
};

export interface Attack {
  clip: ClipName;
  /** Other captures of it, one drawn at random. */
  also?: ClipName[];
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
  shock?: number;
  /** What it lets loose as it lands. */
  cast?: "wave" | "great" | "arc";
  /** May follow straight on if you are still there. */
  then?: AttackName;
}

export const ATTACKS = {
  jab: { clip: "jab", also: ["straight", "chain"], hits: [0.13], windup: 0.75, damage: 0.7, reach: 2.1, lunge: 4, from: 0, to: 1.9, then: "cross" },
  cross: { clip: "cross", also: ["overhand", "reverse"], hits: [0.17], windup: 1, damage: 1, reach: 2.2, lunge: 5, from: 0, to: 1.9 },
  hook: { clip: "hookR", also: ["hookL", "gutUpper"], hits: [0.18], windup: 0.95, damage: 1.1, reach: 2.1, lunge: 4, from: 0, to: 1.9 },
  elbow: { clip: "elbow", also: ["liver"], hits: [0.17], windup: 0.85, damage: 1, reach: 2, lunge: 4, from: 0, to: 1.8, then: "kick" },
  bodyShots: { clip: "bodyShots", hits: [0.16, 0.3, 0.44], windup: 1, damage: 0.5, reach: 2, lunge: 4, from: 0, to: 1.9 },
  kick: { clip: "kick", also: ["frontKick", "backfist"], hits: [0.28], windup: 1.05, damage: 1.2, reach: 2.5, lunge: 3, from: 0, to: 2.3 },
  lowKick: { clip: "lowKick", hits: [0.22], windup: 0.8, damage: 0.8, reach: 2.2, lunge: 3, from: 0, to: 2.1, low: true, then: "kick" },
  crescent: { clip: "crescent", hits: [0.3], windup: 0.95, damage: 1.2, reach: 2.6, lunge: 4, from: 0, to: 2.6 },
  tornado: { clip: "tornado", hits: [0.4], windup: 1.05, damage: 1.5, reach: 2.6, lunge: 7, from: 1.6, to: 4.2, leap: 0.5 },
  sweep: { clip: "sweep", hits: [0.22], windup: 1.05, damage: 0.9, reach: 2.7, lunge: 2, from: 0, to: 2.4, spin: 1, low: true },
  hammer: { clip: "smash", also: ["heavy"], hits: [0.36], windup: 1.25, damage: 1.7, reach: 2.4, lunge: 3, from: 0, to: 2.1, heavy: true },
  dash: { clip: "dash", hits: [0.19], windup: 1, damage: 1.1, reach: 2.1, lunge: 17, from: 2.6, to: 5.5 },
  leap: { clip: "flyingKick", hits: [0.34], windup: 1.1, damage: 1.4, reach: 2.4, lunge: 13, from: 3.2, to: 7, leap: 1.1 },
  spin: { clip: "hurricane", also: ["butterfly"], hits: [0.3, 0.54], windup: 1.15, damage: 0.8, reach: 2.8, lunge: 5, from: 0, to: 2.6 },
  palms: { clip: "palms", hits: [0.26], windup: 1.1, damage: 1.5, reach: 2.4, lunge: 6, from: 0, to: 2.2, heavy: true },
  flurry: { clip: "flurry", also: ["threes"], hits: [0.14, 0.32, 0.5], windup: 0.75, damage: 0.45, reach: 2.2, lunge: 6, from: 0, to: 2.2, then: "elbow" },
  quake: { clip: "pound", hits: [0.6], windup: 1.2, damage: 1.5, reach: 6.2, lunge: 3, from: 0, to: 6, leap: 1.7, low: true, shock: 6.2, heavy: true },
  fissure: { clip: "scoop", hits: [0.3], windup: 0.95, damage: 1, reach: 0, lunge: 0, from: 3, to: 17, cast: "wave" },
  crownfire: { clip: "uplift", hits: [0.5], windup: 1.35, damage: 2, reach: 0, lunge: 0, from: 4.5, to: 22, cast: "great" },
  eclipse: { clip: "highKick", hits: [0.24, 0.42], windup: 0.95, damage: 1, reach: 2.8, lunge: 5, from: 0, to: 2.8, leap: 1.5, spin: -1, heavy: true, cast: "arc" },
} satisfies Record<string, Attack>;
export type AttackName = "jab" | "cross" | "hook" | "elbow" | "bodyShots" | "kick" | "lowKick" | "crescent" | "tornado" | "sweep" | "hammer" | "dash" | "leap" | "spin" | "palms" | "flurry" | "quake" | "fissure" | "crownfire" | "eclipse";

/** Later rounds and boss phases draw from longer lists. */
export function repertoire(role: EnemyRole, round: number, phase: number): AttackName[] {
  if (role === "boss") {
    if (phase === 1) return ["flurry", "cross", "hook", "kick", "palms", "dash", "fissure", "fissure"];
    if (phase === 2) return ["fissure", "eclipse", "flurry", "elbow", "crescent", "spin", "dash", "leap", "palms", "bodyShots"];
    return ["crownfire", "fissure", "eclipse", "flurry", "spin", "tornado", "dash", "leap", "quake", "sweep", "palms"];
  }
  if (role === "striker") {
    const feet: AttackName[] = ["lowKick", "kick", "jab"];
    if (round >= 3) feet.push("crescent", "dash");
    if (round >= 5) feet.push("tornado", "leap");
    return feet;
  }
  const list: AttackName[] = ["jab", "cross"];
  if (round >= 2) list.push("hook", "kick");
  if (round >= 3) list.push("elbow", "dash");
  if (round >= 4) list.push("sweep", "bodyShots");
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
  /** Moves on to the next of them, for finishers that run through a crowd. */
  next?: boolean;
  /** Metres per second along your facing, and up. Ends their part. */
  launch?: [number, number];
  /** Light let loose on this beat. */
  power?: "arc" | "pillar" | "burst";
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
  /** Runs from one to the next of everybody in reach. */
  everyone?: boolean;
  /** A throw: quick, in the ordinary view, and they may get up again. Its damage. */
  grab?: number;
  /** Filmed like a finisher though they may survive it. */
  grand?: boolean;
  /** Runs them backwards between these times, or until something solid is in the way. */
  drive?: [from: number, to: number];
  /** Hauled round in a circle between these times, then let go. */
  swing?: [from: number, to: number];
  /** Carried over the top between these times: -1 to behind, 1 to in front once you have turned your back. */
  over?: [from: number, to: number, way: 1 | -1];
  reach: number;
}

export const FINISHERS: Record<FinisherKind, FinisherScript[]> = {
  martial: [
    { name: "Last word", length: 2.35, gap: 1.05, reach: 3, beats: [
      { t: 0, clip: "elbow" }, { t: 0.16, hit: 1, foe: "staggerA" }, { t: 0.4, clip: "cross" }, { t: 0.57, hit: 1, foe: "staggerB" },
      { t: 0.84, clip: "kick" }, { t: 1.12, hit: 1, foe: "staggerA" }, { t: 1.46, clip: "backfist" }, { t: 1.76, hit: 2, launch: [15, 4] },
    ] },
    { name: "Weather warning", length: 2, gap: 1.05, reach: 3.2, beats: [
      { t: 0, clip: "hookL" }, { t: 0.16, hit: 1, foe: "staggerA" }, { t: 0.38, clip: "uppercut" }, { t: 0.58, hit: 1, foe: "staggerA" },
      { t: 0.86, clip: "tornado" }, { t: 1.26, hit: 2, launch: [13, 5] },
    ] },
    { name: "Full stop", length: 2.2, gap: 1.05, reach: 3.1, beats: [
      { t: 0, clip: "jab" }, { t: 0.13, hit: 1, foe: "staggerA" }, { t: 0.34, clip: "launcher" }, { t: 0.62, hit: 1, foe: "staggerB" },
      { t: 1.02, clip: "axe" }, { t: 1.42, hit: 2, launch: [9, 5] },
    ] },
    { name: "Broken record", length: 2, gap: 1, reach: 3, beats: [
      { t: 0, clip: "chain" }, { t: 0.12, hit: 1, foe: "staggerA" }, { t: 0.28, hit: 1, foe: "staggerB" }, { t: 0.44, hit: 1, foe: "staggerA" }, { t: 0.6, hit: 1, foe: "staggerB" },
      { t: 0.94, clip: "highKick" }, { t: 1.22, hit: 2, launch: [5, 9] },
    ] },
    { name: "Hard reset", length: 2.35, gap: 1.05, reach: 3.3, beats: [
      { t: 0, clip: "lowKick" }, { t: 0.2, hit: 1, foe: "staggerB" }, { t: 0.42, clip: "hookR" }, { t: 0.6, hit: 1, foe: "staggerA" },
      { t: 0.92, clip: "kickflip" }, { t: 1.1, hit: 1, foe: "staggerA" }, { t: 1.42, hit: 2, launch: [8, 8] },
    ] },
    { name: "Ten count", length: 2.15, gap: 1, reach: 3.1, beats: [
      { t: 0, clip: "bodyShots" }, { t: 0.14, hit: 1, foe: "staggerB" }, { t: 0.28, hit: 1 }, { t: 0.42, hit: 1, foe: "staggerB" },
      { t: 0.7, clip: "gutUpper" }, { t: 0.9, hit: 1, foe: "staggerA" }, { t: 1.18, clip: "crescent" }, { t: 1.48, hit: 2, launch: [15, 3.6] },
    ] },
    { name: "Good night", length: 2, gap: 0.8, reach: 2.9, beats: [
      { t: 0, clip: "kneeStrike" }, { t: 0.26, hit: 1, foe: "staggerB" }, { t: 0.5, clip: "kneeStrike" }, { t: 0.76, hit: 1, foe: "staggerB" },
      { t: 1.02, clip: "smash" }, { t: 1.34, hit: 2, launch: [3, 2.6] },
    ] },
  ],
  aerial: [{ name: "Zenith", length: 2.75, gap: 0.95, reach: 3.7, rise: [0, 1.86, 2.7], beats: [
    { t: 0, clip: "airOne", foe: "airborne" }, { t: 0.12, hit: 1 }, { t: 0.36, clip: "airTwo" }, { t: 0.5, hit: 1 }, { t: 0.72, clip: "airThree" }, { t: 0.92, hit: 1 }, { t: 1.12, hit: 1 },
    { t: 1.34, clip: "slam" }, { t: 1.64, hit: 1, launch: [1.5, -19] }, { t: 1.98, hit: 2, blast: 3 },
  ] }, { name: "Blackout", length: 2.4, gap: 0.95, reach: 3.7, rise: [0, 1.62, 2.6], beats: [
    { t: 0, clip: "hookL", foe: "airborne" }, { t: 0.15, hit: 1 }, { t: 0.36, clip: "hookR" }, { t: 0.54, hit: 1 }, { t: 0.76, clip: "butterfly" }, { t: 0.98, hit: 1 }, { t: 1.12, hit: 1, launch: [3, -18] },
    { t: 1.2, clip: "pound" }, { t: 1.62, hit: 2, blast: 3.4 },
  ] }],
  wall: [{ name: "Hard stop", length: 1.6, gap: 1.05, reach: 3.6, beats: [
    { t: 0.16, clip: "cross" }, { t: 0.32, hit: 1, foe: "staggerA" }, { t: 0.62, clip: "backfist" }, { t: 0.92, hit: 2, launch: [21, 3.4] },
  ] }, { name: "Load bearing", length: 2, gap: 1.05, reach: 3.6, beats: [
    { t: 0.12, clip: "liver" }, { t: 0.3, hit: 1, foe: "staggerB" }, { t: 0.54, clip: "straight" }, { t: 0.7, hit: 1, foe: "staggerA" }, { t: 0.98, clip: "flyingKick" }, { t: 1.32, hit: 2, launch: [23, 3.4] },
  ] }],
  crowd: [{ name: "Eye of the storm", length: 2.5, gap: 1.2, reach: 4.6, beats: [
    { t: 0, clip: "hurricane" }, { t: 0.28, hit: 1, blast: 2.6, foe: "staggerA" }, { t: 0.5, hit: 1, foe: "staggerB" }, { t: 0.68, hit: 1, foe: "staggerA" },
    { t: 1.08, clip: "pound" }, { t: 1.52, hit: 2, launch: [12, 5], blast: 5.2 },
  ] }, { name: "Revolving door", length: 2.4, gap: 1.2, reach: 4.6, beats: [
    { t: 0, clip: "crescent" }, { t: 0.28, hit: 1, blast: 3, foe: "staggerA" }, { t: 0.62, clip: "butterfly" }, { t: 0.92, hit: 1, blast: 3, foe: "staggerB" }, { t: 1.1, hit: 1, foe: "staggerA" },
    { t: 1.36, clip: "tornado" }, { t: 1.74, hit: 2, launch: [14, 5], blast: 5 },
  ] }],
  deadTime: [{ name: "Dead time", length: 2.5, gap: 1.05, reach: 4.4, everyone: true, beats: [
    { t: 0, clip: "straight" }, { t: 0.26, hit: 2 }, { t: 0.42, next: true, clip: "crescent" }, { t: 0.74, hit: 2 }, { t: 0.9, next: true, clip: "hookR" }, { t: 1.14, hit: 2 },
    { t: 1.3, next: true, clip: "frontKick" }, { t: 1.6, hit: 2 }, { t: 1.76, next: true, clip: "tornado" }, { t: 2.14, hit: 2 },
  ] }],
  ultimate: [{ name: "Zero Protocol", length: 6, gap: 1.05, reach: 3.7, rise: [1.92, 4.3, 3.2], beats: [
    { t: 0, clip: "jab" }, { t: 0.13, hit: 1, foe: "staggerA" }, { t: 0.32, clip: "cross" }, { t: 0.48, hit: 1, foe: "staggerB" }, { t: 0.7, clip: "elbow" }, { t: 0.86, hit: 1, foe: "staggerA" },
    { t: 1.08, clip: "kick" }, { t: 1.36, hit: 1, foe: "staggerB" }, { t: 1.64, clip: "launcher" }, { t: 1.92, hit: 2, foe: "airborne" },
    { t: 2.22, clip: "airOne" }, { t: 2.34, hit: 1 }, { t: 2.52, clip: "airTwo" }, { t: 2.66, hit: 1 }, { t: 2.82, clip: "airThree" }, { t: 3.02, hit: 1 },
    { t: 3.16, clip: "chain" }, { t: 3.27, hit: 1 }, { t: 3.41, hit: 1 }, { t: 3.55, hit: 1 },
    { t: 3.7, clip: "slam" }, { t: 4.01, hit: 2, launch: [1, -21] }, { t: 4.36, hit: 2, blast: 8 },
  ] }],
};

/** What Grab leads to. Without a push on the stick they take turns. */
export const THROWS: Record<"knees" | "hammer" | "shoulder" | "suplex", FinisherScript> = {
  knees: { name: "Manners", length: 1.6, gap: 0.78, reach: 3, grab: 18, beats: [
    { t: 0, clip: "kneeStrike", foe: "staggerB" }, { t: 0.26, hit: 1, foe: "staggerB" }, { t: 0.48, clip: "kneeStrike" }, { t: 0.72, hit: 1, foe: "staggerB" }, { t: 0.92, clip: "hookR" }, { t: 1.12, hit: 2, launch: [10, 4] },
  ] },
  hammer: { name: "Hammer throw", length: 1.5, gap: 1, reach: 3, grab: 26, swing: [0.12, 1.02], beats: [
    { t: 0, clip: "heave", foe: "airborne" }, { t: 1.02, clip: "straight", launch: [17, 3.4] },
  ] },
  shoulder: { name: "Over the shoulder", length: 1.35, gap: 0.7, reach: 3, grab: 34, over: [0.22, 0.66, 1], beats: [
    { t: 0.06, clip: "smash" }, { t: 0.2, foe: "airborne" }, { t: 0.62, launch: [2.5, -13] },
  ] },
  suplex: { name: "Skyline drop", length: 1.4, gap: 0.6, reach: 3, grab: 36, over: [0.26, 0.74, -1], beats: [
    { t: 0.04, clip: "backflip", foe: "airborne" }, { t: 0.72, launch: [-2.5, -14] },
  ] },
};

/** The two powers that are scenes rather than single blows. */
export const SCENES: Record<"checkmate" | "dynasty", FinisherScript> = {
  checkmate: { name: "Checkmate", length: 1.75, gap: 0.86, reach: 3.6, grab: 30, drive: [0.3, 1.1], beats: [
    { t: 0, clip: "dash" }, { t: 0.18, hit: 1, foe: "dazed" }, { t: 0.28, clip: "ward" }, { t: 1.1, clip: "palms" }, { t: 1.24, hit: 2, power: "pillar", launch: [-3, 7], blast: 2.6 },
  ] },
  dynasty: { name: "Dynasty", length: 4.3, gap: 0.95, reach: 3.7, grab: 115, grand: true, spin: [2.96, 3.42, -1], beats: [
    { t: 0, clip: "elbow", foe: "staggerA" }, { t: 0.16, hit: 1, foe: "staggerA" }, { t: 0.3, clip: "hookL" }, { t: 0.46, hit: 1, foe: "staggerB" }, { t: 0.58, clip: "hookR" }, { t: 0.74, hit: 1, foe: "staggerA" },
    { t: 0.86, clip: "liver" }, { t: 1.02, hit: 1, foe: "staggerB" }, { t: 1.14, clip: "crescent" }, { t: 1.4, hit: 1, foe: "staggerA", power: "arc" }, { t: 1.54, clip: "uppercut" }, { t: 1.72, hit: 1, foe: "staggerA" },
    { t: 1.86, clip: "chain" }, { t: 1.96, hit: 1, foe: "staggerB" }, { t: 2.08, hit: 1, foe: "staggerA" }, { t: 2.2, hit: 1, foe: "staggerB" }, { t: 2.32, hit: 1, foe: "staggerA" }, { t: 2.42, clip: "tornado" }, { t: 2.78, hit: 1, foe: "staggerB", power: "arc" },
    { t: 2.96, clip: "highKick" }, { t: 3.2, hit: 2, power: "arc" }, { t: 3.22, power: "pillar", launch: [2, 11], blast: 4.6 },
  ] },
};

/** What the boss says as each phase opens. */
export const PHASE_LINES = [`${BOSS_NAME}: You have cost me nine squads, ${HERO_NAME}.`, `${BOSS_NAME}: Enough manners.`, `${BOSS_NAME}: Then we both stop pretending.`];
