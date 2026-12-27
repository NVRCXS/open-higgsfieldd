import { MOVE_SINCE } from "./rounds.ts";

/* The move list and the rules that chain it. Pure data, tested in Node. */

export interface Move {
  /** Shown on screen when the move ends a named combo. */
  name?: string;
  clip: string;
  /** Seconds at which each blow lands. */
  hits: number[];
  /** From here the next input may take over. */
  cancel: number;
  damage: number;
  knock: number;
  lift: number;
  reach: number;
  /** Knocks down, breaks glass and hits everyone in the arc. */
  heavy?: boolean;
  /** Hits all around rather than in front. */
  wide?: boolean;
  /** Full turns of the body, over the first part of the clip. */
  spin?: number;
  /** Full somersaults: forward is positive, backward negative. */
  flip?: number;
  /** Peak height of a leap. */
  hop?: number;
  /** The blow is the landing: a leap comes down exactly as it connects. */
  lands?: boolean;
  /** Rises to and stays with an airborne target. */
  air?: boolean;
  /** Launchers open the air combo. */
  launch?: boolean;
  /** How far away a target may be and still be reached. */
  range?: number;
  /** Rounds spent per blow. */
  shots?: number;
}

export const MOVES = {
  jab: { clip: "jab", hits: [0.12], cancel: 0.21, damage: 9, knock: 2.2, lift: 0, reach: 1.9 },
  cross: { clip: "cross", hits: [0.15], cancel: 0.26, damage: 11, knock: 2.6, lift: 0, reach: 1.9 },
  kick: { clip: "kick", hits: [0.26], cancel: 0.44, damage: 14, knock: 3.6, lift: 0, reach: 2.2 },
  launcher: { name: "Skyhook", clip: "launcher", hits: [0.26], cancel: 0.44, damage: 16, knock: 1.4, lift: 9, reach: 2, heavy: true, launch: true },
  elbow: { clip: "elbow", hits: [0.15], cancel: 0.29, damage: 15, knock: 3, lift: 0, reach: 1.8 },
  backfist: { name: "Static", clip: "backfist", hits: [0.26], cancel: 0.46, damage: 24, knock: 10, lift: 3, reach: 2.2, heavy: true },
  sweep: { name: "Low tide", clip: "sweep", hits: [0.2], cancel: 0.4, damage: 18, knock: 6.5, lift: 3.4, reach: 2.7, heavy: true, wide: true, spin: 1 },
  axe: { name: "Guillotine", clip: "axe", hits: [0.36], cancel: 0.6, damage: 34, knock: 7, lift: 2.6, reach: 2.3, heavy: true, hop: 0.45 },
  hurricane: { name: "Cyclone", clip: "hurricane", hits: [0.28, 0.5, 0.66], cancel: 0.82, damage: 15, knock: 9, lift: 3.6, reach: 2.9, heavy: true, wide: true, hop: 0.35 },
  hammer: { clip: "heavy", hits: [0.3], cancel: 0.48, damage: 26, knock: 5, lift: 0, reach: 2.4 },
  riser: { name: "Riser", clip: "knee", hits: [0.24], cancel: 0.46, damage: 22, knock: 1.6, lift: 8, reach: 2, heavy: true, launch: true, hop: 0.7 },
  palms: { name: "Verdict", clip: "palms", hits: [0.24], cancel: 0.48, damage: 36, knock: 17, lift: 3.6, reach: 2.4, heavy: true },
  dash: { name: "Slipstream", clip: "dash", hits: [0.17], cancel: 0.3, damage: 18, knock: 7, lift: 2.6, reach: 2.1, heavy: true, range: 9 },
  slide: { name: "Undertow", clip: "slide", hits: [0.2], cancel: 0.42, damage: 18, knock: 1.4, lift: 8, reach: 2.2, heavy: true, launch: true, range: 9 },
  flyingKnee: { name: "Redline", clip: "flyingKnee", hits: [0.24], cancel: 0.42, damage: 24, knock: 9, lift: 3.6, reach: 2.2, heavy: true, hop: 0.8, range: 11 },
  flyingKick: { name: "Comet", clip: "flyingKick", hits: [0.32], cancel: 0.54, damage: 32, knock: 16, lift: 4, reach: 2.4, heavy: true, hop: 0.8, range: 12 },
  airOne: { clip: "airOne", hits: [0.12], cancel: 0.2, damage: 10, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airTwo: { clip: "airTwo", hits: [0.14], cancel: 0.23, damage: 12, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airThree: { name: "Zero gravity", clip: "airThree", hits: [0.2, 0.42], cancel: 0.54, damage: 11, knock: 0.8, lift: 0, reach: 2.6, air: true },
  slam: { name: "Terminal velocity", clip: "slam", hits: [0.3, 0.64], cancel: 0.9, damage: 22, knock: 1.5, lift: -17, reach: 2.7, heavy: true, air: true },
  /** From a jump. `hop` 0 keeps whatever height you already have. */
  dropPunch: { clip: "pound", hits: [0.32], cancel: 0.56, damage: 16, knock: 4, lift: 0, reach: 2.4, hop: 0, lands: true },
  jumpKnee: { name: "High Redline", clip: "flyingKnee", hits: [0.2], cancel: 0.36, damage: 22, knock: 8, lift: 3.4, reach: 2.3, heavy: true, hop: 0.3, range: 9 },
  jumpKick: { name: "High Comet", clip: "flyingKick", hits: [0.28], cancel: 0.48, damage: 30, knock: 15, lift: 3.6, reach: 2.5, heavy: true, hop: 0.4, range: 10 },
  /** The answer to a well-timed block. */
  reversal: { name: "Reversal", clip: "palms", hits: [0.2], cancel: 0.42, damage: 34, knock: 13, lift: 3.4, reach: 2.6, heavy: true },
  pointBlank: { name: "Point blank", clip: "pointBlank", hits: [0.14, 0.3], cancel: 0.46, damage: 20, knock: 12, lift: 3.2, reach: 2.6, heavy: true, shots: 1 },
  backdraft: { name: "Backdraft", clip: "backdraft", hits: [0.14, 0.36, 0.6], cancel: 0.76, damage: 16, knock: 14, lift: 3.6, reach: 2.5, heavy: true },
  faultLine: { name: "Fault line", clip: "pound", hits: [0.5], cancel: 0.8, damage: 38, knock: 9, lift: 4.2, reach: 4.2, heavy: true, wide: true, hop: 0.9, lands: true },
} satisfies Record<string, Move>;

export type MoveName = keyof typeof MOVES;
export type Button = "L" | "H";

/** Button history to move. A history with no entry starts over. */
const GROUND: Record<string, MoveName> = {
  L: "jab", LL: "cross", LLL: "kick", LLLL: "launcher",
  LH: "elbow", LHL: "backfist", LHH: "palms",
  LLH: "sweep", LLHH: "axe",
  LLLH: "hurricane", LLHL: "backdraft",
  H: "hammer", HL: "backfist", HH: "riser", HLH: "faultLine",
};
const AIR: Record<string, MoveName> = { L: "airOne", LL: "airTwo", LLL: "airThree", LLLL: "slam", H: "slam", LH: "slam", LLH: "slam", LLLH: "slam" };

export type Context = "ground" | "air" | "jump" | "dodge" | "sprint" | "counter" | "gun";

export const unlocked = (name: MoveName, round: number) => round >= (MOVE_SINCE[name] ?? 1);

/** What each situation offers, Strike then Heavy. A locked one falls through
    to the ordinary string, so a press is never swallowed. */
const SPECIAL: Partial<Record<Context, [MoveName, MoveName]>> = {
  dodge: ["dash", "slide"],
  sprint: ["flyingKnee", "flyingKick"],
  counter: ["reversal", "reversal"],
  jump: ["jumpKnee", "jumpKick"],
};

/** Air strings are prefixed so they never read as ground history. */
export function nextMove(path: string, button: Button, context: Context, round = 10): { name: MoveName; path: string } {
  const special = context === "gun" && button === "H" ? "pointBlank" : SPECIAL[context]?.[button === "L" ? 0 : 1];
  if (special && unlocked(special, round)) return { name: special, path: "" };
  if (context === "jump") return { name: "dropPunch", path: "" };
  const air = context === "air" && unlocked("airOne", round);
  const table = air ? AIR : GROUND;
  const history = air === path.startsWith("^") ? path.replace("^", "") : "";
  const known = table[history + button];
  const next = known && unlocked(known, round) ? history + button : button;
  return { name: table[next], path: (air ? "^" : "") + next };
}

/** The combo guide: name, how, and the move whose unlock round it follows. */
export const COMBO_LIST: [string, string, MoveName][] = [
  ["Slipstream", "Dodge, then L", "dash"],
  ["Static", "L H L", "backfist"],
  ["Low tide", "L L H", "sweep"],
  ["Guillotine", "L L H H", "axe"],
  ["Cyclone", "L L L H", "hurricane"],
  ["Reversal", "Block just in time, then L or H", "reversal"],
  ["Skyhook", "L L L L", "launcher"],
  ["Riser", "H H", "riser"],
  ["Undertow", "Dodge, then H", "slide"],
  ["Zero gravity", "Launch, then L L L", "airThree"],
  ["Terminal velocity", "Launch, then H", "slam"],
  ["High Redline, High Comet", "Jump, then L or H", "jumpKnee"],
  ["Point blank", "Shoot, then H up close", "pointBlank"],
  ["Redline, Comet", "Sprint, then L or H", "flyingKnee"],
  ["Verdict", "L H H", "palms"],
  ["Backdraft", "L L H L", "backdraft"],
  ["Fault line", "H L H", "faultLine"],
];
