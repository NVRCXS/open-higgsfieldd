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
  /** Rises to and stays with an airborne target. */
  air?: boolean;
  /** Launchers open the air combo. */
  launch?: boolean;
  /** How far away a target may be and still be reached. */
  range?: number;
}

export const MOVES = {
  jab: { clip: "jab", hits: [0.09], cancel: 0.16, damage: 9, knock: 2.2, lift: 0, reach: 1.9 },
  cross: { clip: "cross", hits: [0.11], cancel: 0.2, damage: 11, knock: 2.6, lift: 0, reach: 1.9 },
  kick: { clip: "kick", hits: [0.18], cancel: 0.3, damage: 14, knock: 3.6, lift: 0, reach: 2.2, spin: -1 },
  launcher: { name: "Skyhook", clip: "launcher", hits: [0.2], cancel: 0.36, damage: 16, knock: 1.4, lift: 9, reach: 2, heavy: true, launch: true },
  elbow: { clip: "elbow", hits: [0.12], cancel: 0.24, damage: 15, knock: 3, lift: 0, reach: 1.8 },
  backfist: { name: "Static", clip: "backfist", hits: [0.16], cancel: 0.34, damage: 24, knock: 10, lift: 3, reach: 2.2, heavy: true, spin: 1 },
  sweep: { name: "Low tide", clip: "sweep", hits: [0.2], cancel: 0.4, damage: 18, knock: 6.5, lift: 3.4, reach: 2.7, heavy: true, wide: true, spin: 1 },
  axe: { name: "Guillotine", clip: "axe", hits: [0.3], cancel: 0.5, damage: 34, knock: 7, lift: 2.6, reach: 2.3, heavy: true, hop: 0.9, flip: 1 },
  hurricane: { name: "Cyclone", clip: "hurricane", hits: [0.16, 0.34, 0.52], cancel: 0.66, damage: 15, knock: 9, lift: 3.6, reach: 2.9, heavy: true, wide: true, spin: 3, hop: 0.6 },
  hammer: { clip: "heavy", hits: [0.31], cancel: 0.46, damage: 26, knock: 5, lift: 0, reach: 2.4 },
  riser: { name: "Riser", clip: "knee", hits: [0.18], cancel: 0.34, damage: 22, knock: 1.6, lift: 8, reach: 2, heavy: true, launch: true, hop: 1, flip: -1 },
  palms: { name: "Verdict", clip: "palms", hits: [0.22], cancel: 0.5, damage: 36, knock: 17, lift: 3.6, reach: 2.4, heavy: true },
  dash: { name: "Slipstream", clip: "dash", hits: [0.13], cancel: 0.26, damage: 18, knock: 7, lift: 2.6, reach: 2.1, heavy: true, range: 9 },
  slide: { name: "Undertow", clip: "slide", hits: [0.2], cancel: 0.42, damage: 18, knock: 1.4, lift: 8, reach: 2.2, heavy: true, launch: true, range: 9 },
  flyingKnee: { name: "Redline", clip: "flyingKnee", hits: [0.24], cancel: 0.42, damage: 24, knock: 9, lift: 3.6, reach: 2.2, heavy: true, hop: 0.8, range: 11 },
  flyingKick: { name: "Comet", clip: "flyingKick", hits: [0.3], cancel: 0.52, damage: 32, knock: 16, lift: 4, reach: 2.4, heavy: true, hop: 1.1, range: 12 },
  airOne: { clip: "airOne", hits: [0.1], cancel: 0.18, damage: 10, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airTwo: { clip: "airTwo", hits: [0.12], cancel: 0.2, damage: 12, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airThree: { name: "Zero gravity", clip: "airThree", hits: [0.12, 0.26], cancel: 0.36, damage: 11, knock: 0.8, lift: 0, reach: 2.6, air: true, spin: 1 },
  slam: { name: "Terminal velocity", clip: "slam", hits: [0.2], cancel: 0.4, damage: 40, knock: 4, lift: -15, reach: 2.7, heavy: true, air: true, flip: 1 },
  finisher: { name: "Zero protocol", clip: "finisher", hits: [0.36], cancel: 0.85, damage: 45, knock: 15, lift: 5, reach: 5.5, heavy: true, wide: true, spin: 2, hop: 1.1 },
} satisfies Record<string, Move>;

export type MoveName = keyof typeof MOVES;
export type Button = "L" | "H";

/** Button history to move. A history with no entry starts over. */
const GROUND: Record<string, MoveName> = {
  L: "jab", LL: "cross", LLL: "kick", LLLL: "launcher",
  LH: "elbow", LHL: "backfist", LHH: "palms",
  LLH: "sweep", LLHH: "axe",
  LLLH: "hurricane",
  H: "hammer", HL: "backfist", HH: "riser",
};
const AIR: Record<string, MoveName> = { L: "airOne", LL: "airTwo", LLL: "airThree", LLLL: "slam", H: "slam", LH: "slam", LLH: "slam", LLLH: "slam" };

export type Context = "ground" | "air" | "dodge" | "sprint";

/** Air strings are prefixed so they never read as ground history. */
export function nextMove(path: string, button: Button, context: Context): { name: MoveName; path: string } {
  if (context === "dodge") return { name: button === "L" ? "dash" : "slide", path: "" };
  if (context === "sprint") return { name: button === "L" ? "flyingKnee" : "flyingKick", path: "" };
  const air = context === "air";
  const table = air ? AIR : GROUND;
  const history = air === path.startsWith("^") ? path.replace("^", "") : "";
  const next = table[history + button] ? history + button : button;
  return { name: table[next], path: (air ? "^" : "") + next };
}

/** For the pause screen. L is Strike, H is Heavy. */
export const COMBO_LIST: [string, string][] = [
  ["Skyhook", "L L L L"],
  ["Cyclone", "L L L H"],
  ["Low tide, Guillotine", "L L H H"],
  ["Static", "L H L"],
  ["Verdict", "L H H"],
  ["Riser", "H H"],
  ["Zero gravity", "Launch, then L L L"],
  ["Terminal velocity", "Launch, then H"],
  ["Slipstream or Undertow", "Dodge, then L or H"],
  ["Wall flip", "Dodge into machinery"],
  ["Redline or Comet", "Sprint, then L or H"],
];
