import { MOVE_SINCE } from "./rounds.ts";

/* The move list and the rules that chain it. Pure data, tested in Node. */

export interface Move {
  /** Shown on screen when the move ends a named combo. */
  name?: string;
  clip: string;
  /** Other captures of the same blow, dealt so none comes twice running. A
      leading "-" mirrors one. */
  also?: string[];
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
  /** For somebody already on the floor. */
  floor?: boolean;
  /** Fought from where you stand, not closed in for. */
  still?: boolean;
  /** What a power lets loose as it lands. */
  cast?: "wave" | "great" | "arc" | "burst" | "star" | "ward";
}

export const MOVES = {
  /* hands */
  jab: { clip: "jab", also: ["-straight", "-cross"], hits: [0.12], cancel: 0.21, damage: 9, knock: 2.2, lift: 0, reach: 1.9 },
  cross: { clip: "cross", also: ["straight", "reverse", "overhand"], hits: [0.15], cancel: 0.26, damage: 11, knock: 2.6, lift: 0, reach: 1.9 },
  hook: { clip: "hookL", also: ["hookR", "-hookR", "-hookL"], hits: [0.16], cancel: 0.28, damage: 13, knock: 3, lift: 0, reach: 1.9 },
  elbow: { clip: "liver", also: ["elbow", "-gutUpper"], hits: [0.16], cancel: 0.3, damage: 15, knock: 2.4, lift: 0, reach: 1.8 },
  hammer: { clip: "heavy", also: ["overhand", "hookR", "gutUpper"], hits: [0.28], cancel: 0.46, damage: 26, knock: 5, lift: 0, reach: 2.4 },
  bodyShots: { name: "Three bells", clip: "bodyShots", also: ["-bodyShots"], hits: [0.14, 0.27, 0.4], cancel: 0.52, damage: 9, knock: 3, lift: 0, reach: 1.9 },
  threes: { name: "Triple time", clip: "threes", also: ["-threes"], hits: [0.14, 0.32, 0.54], cancel: 0.68, damage: 13, knock: 9, lift: 3, reach: 2, heavy: true },
  flurry: { name: "Stampede", clip: "flurry", also: ["-flurry"], hits: [0.12, 0.28, 0.44, 0.7], cancel: 0.84, damage: 11, knock: 12, lift: 3.4, reach: 2, heavy: true },
  chain: { name: "Hailstorm", clip: "chain", hits: [0.1, 0.25, 0.4, 0.56], cancel: 0.7, damage: 13, knock: 13, lift: 3.2, reach: 2, heavy: true },
  uppercut: { name: "Updraft", clip: "uppercut", also: ["gutUpper", "-uppercut"], hits: [0.2], cancel: 0.36, damage: 18, knock: 1.4, lift: 9, reach: 2, heavy: true, launch: true },
  smash: { name: "Gavel", clip: "smash", hits: [0.32], cancel: 0.54, damage: 34, knock: 3, lift: 3, reach: 2.3, heavy: true },
  palms: { name: "Verdict", clip: "palms", also: ["reverse"], hits: [0.24], cancel: 0.48, damage: 36, knock: 17, lift: 3.6, reach: 2.4, heavy: true },
  backdraft: { name: "Backdraft", clip: "backdraft", hits: [0.14, 0.36, 0.6], cancel: 0.76, damage: 16, knock: 14, lift: 3.6, reach: 2.5, heavy: true },
  /* feet */
  kick: { clip: "kick", also: ["-kick", "frontKick", "crescent"], hits: [0.26], cancel: 0.44, damage: 14, knock: 3.6, lift: 0, reach: 2.2 },
  lowKick: { clip: "lowKick", also: ["-lowKick"], hits: [0.2], cancel: 0.34, damage: 13, knock: 1.6, lift: 0, reach: 2.1 },
  frontKick: { name: "Doorbreaker", clip: "frontKick", also: ["-frontKick", "backfist"], hits: [0.26], cancel: 0.46, damage: 22, knock: 14, lift: 3, reach: 2.4, heavy: true },
  launcher: { name: "Skyhook", clip: "launcher", also: ["-launcher"], hits: [0.26], cancel: 0.44, damage: 16, knock: 1.4, lift: 9, reach: 2, heavy: true, launch: true },
  highKick: { name: "Clocktower", clip: "highKick", also: ["-highKick"], hits: [0.26], cancel: 0.46, damage: 20, knock: 1.6, lift: 9.4, reach: 2.1, heavy: true, launch: true },
  backfist: { name: "Static", clip: "backfist", also: ["-backfist"], hits: [0.26], cancel: 0.46, damage: 24, knock: 10, lift: 3, reach: 2.2, heavy: true },
  crescent: { name: "Half moon", clip: "crescent", also: ["-crescent"], hits: [0.28], cancel: 0.5, damage: 24, knock: 8, lift: 3.2, reach: 2.5, heavy: true, wide: true },
  sweep: { name: "Low tide", clip: "sweep", hits: [0.2], cancel: 0.4, damage: 18, knock: 6.5, lift: 3.4, reach: 2.7, heavy: true, wide: true, spin: 1 },
  axe: { name: "Guillotine", clip: "axe", hits: [0.36], cancel: 0.6, damage: 34, knock: 7, lift: 2.6, reach: 2.3, heavy: true, hop: 0.45 },
  hurricane: { name: "Cyclone", clip: "hurricane", hits: [0.28, 0.5, 0.66], cancel: 0.82, damage: 15, knock: 9, lift: 3.6, reach: 2.9, heavy: true, wide: true, hop: 0.35 },
  tornado: { name: "Tornado", clip: "tornado", also: ["-tornado"], hits: [0.38], cancel: 0.62, damage: 34, knock: 12, lift: 4, reach: 2.6, heavy: true, wide: true, hop: 0.5 },
  butterfly: { name: "Butterfly", clip: "butterfly", also: ["-butterfly"], hits: [0.32, 0.5], cancel: 0.72, damage: 22, knock: 10, lift: 4, reach: 2.9, heavy: true, wide: true, hop: 0.4 },
  wheel: { name: "Wheelhouse", clip: "wheel", also: ["-wheel"], hits: [0.44], cancel: 0.66, damage: 34, knock: 5, lift: 2.8, reach: 2.6, heavy: true, wide: true },
  kickflip: { name: "Overturn", clip: "kickflip", also: ["-kickflip"], hits: [0.18, 0.5], cancel: 0.92, damage: 18, knock: 2, lift: 8.6, reach: 2.3, heavy: true, launch: true },
  riser: { name: "Riser", clip: "knee", hits: [0.24], cancel: 0.46, damage: 22, knock: 1.6, lift: 8, reach: 2, heavy: true, launch: true, hop: 0.7 },
  /* on the move */
  dash: { name: "Slipstream", clip: "dash", also: ["reverse", "-hookR"], hits: [0.17], cancel: 0.3, damage: 18, knock: 7, lift: 2.6, reach: 2.1, heavy: true, range: 9 },
  slide: { name: "Undertow", clip: "slide", hits: [0.2], cancel: 0.42, damage: 18, knock: 1.4, lift: 8, reach: 2.2, heavy: true, launch: true, range: 9 },
  flyingKnee: { name: "Redline", clip: "flyingKnee", hits: [0.24], cancel: 0.42, damage: 24, knock: 9, lift: 3.6, reach: 2.2, heavy: true, hop: 0.8, range: 11 },
  flyingKick: { name: "Comet", clip: "flyingKick", also: ["-flyingKick"], hits: [0.32], cancel: 0.54, damage: 32, knock: 16, lift: 4, reach: 2.4, heavy: true, hop: 0.8, range: 12 },
  /* in the air */
  airOne: { clip: "airOne", also: ["hookL", "-straight"], hits: [0.12], cancel: 0.2, damage: 10, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airTwo: { clip: "airTwo", also: ["hookR", "uppercut"], hits: [0.14], cancel: 0.23, damage: 12, knock: 0.6, lift: 0, reach: 2.4, air: true },
  airThree: { name: "Zero gravity", clip: "airThree", hits: [0.2, 0.42], cancel: 0.54, damage: 11, knock: 0.8, lift: 0, reach: 2.6, air: true },
  airTwist: { name: "Crosswind", clip: "butterfly", also: ["-butterfly"], hits: [0.24, 0.4], cancel: 0.52, damage: 13, knock: 0.8, lift: 0, reach: 2.6, air: true },
  slam: { name: "Terminal velocity", clip: "slam", hits: [0.3, 0.64], cancel: 0.9, damage: 22, knock: 1.5, lift: -17, reach: 2.7, heavy: true, air: true },
  /** From a jump. `hop` 0 keeps whatever height you already have. */
  dropPunch: { clip: "pound", hits: [0.32], cancel: 0.56, damage: 16, knock: 4, lift: 0, reach: 2.4, hop: 0, lands: true },
  jumpKnee: { name: "High Redline", clip: "flyingKnee", hits: [0.2], cancel: 0.36, damage: 22, knock: 8, lift: 3.4, reach: 2.3, heavy: true, hop: 0.3, range: 9 },
  jumpKick: { name: "High Comet", clip: "flyingKick", also: ["tornado"], hits: [0.28], cancel: 0.48, damage: 30, knock: 15, lift: 3.6, reach: 2.5, heavy: true, hop: 0.4, range: 10 },
  faultLine: { name: "Fault line", clip: "pound", hits: [0.5], cancel: 0.8, damage: 38, knock: 9, lift: 4.2, reach: 4.2, heavy: true, wide: true, hop: 0.9, lands: true },
  /* by the situation */
  /** The answer to a well-timed block. */
  reversal: { name: "Reversal", clip: "palms", also: ["uppercut", "crescent", "smash"], hits: [0.22], cancel: 0.42, damage: 34, knock: 13, lift: 3.4, reach: 2.6, heavy: true },
  /** Pulling away from someone: a boot in the chest to make room. */
  standClear: { name: "Stand clear", clip: "backfist", also: ["-frontKick", "-backfist"], hits: [0.24], cancel: 0.42, damage: 16, knock: 16, lift: 3, reach: 2.4, heavy: true },
  stomp: { name: "Curtain", clip: "stomp", also: ["-stomp"], hits: [0.34], cancel: 0.5, damage: 26, knock: 0, lift: 0, reach: 1.9, floor: true },
  graves: { name: "Gravedigger", clip: "smash", hits: [0.36], cancel: 0.6, damage: 40, knock: 0, lift: 0, reach: 2, heavy: true, floor: true },
} satisfies Record<string, Move>;

export type MoveName = keyof typeof MOVES;
export type Button = "L" | "H";

/** Button history to move. A history with no entry starts over. */
const GROUND: Record<string, MoveName> = {
  L: "jab", LL: "cross", LLL: "hook", LLLL: "kick", LLLLL: "launcher", LLLLH: "smash",
  LLLH: "hurricane", LLLHL: "tornado", LLLHH: "butterfly",
  LLH: "sweep", LLHL: "backdraft", LLHLL: "chain", LLHLH: "kickflip", LLHH: "axe",
  LH: "elbow", LHL: "backfist", LHLL: "bodyShots", LHLLL: "uppercut", LHLH: "crescent",
  LHH: "palms", LHHL: "flurry", LHHH: "wheel",
  H: "hammer", HL: "lowKick", HLL: "frontKick", HLLL: "threes", HLLH: "highKick", HLH: "faultLine", HH: "riser",
};
const AIR: Record<string, MoveName> = { L: "airOne", LL: "airTwo", LLL: "airThree", LLLL: "slam", LH: "airTwist", LHL: "airThree", LHH: "slam", H: "slam", LLH: "slam", LLLH: "slam" };

export type Context = "ground" | "air" | "jump" | "dodge" | "sprint" | "counter" | "away" | "floor";

export const unlocked = (name: MoveName, round: number) => round >= (MOVE_SINCE[name] ?? 1);

/** What each situation offers, Strike then Heavy. A locked one falls through
    to the ordinary string, so a press is never swallowed. */
const SPECIAL: Partial<Record<Context, [MoveName, MoveName]>> = {
  dodge: ["dash", "slide"],
  sprint: ["flyingKnee", "flyingKick"],
  counter: ["reversal", "reversal"],
  jump: ["jumpKnee", "jumpKick"],
  away: ["standClear", "kickflip"],
  floor: ["stomp", "graves"],
};

/** Air strings are prefixed so they never read as ground history. */
export function nextMove(path: string, button: Button, context: Context, round = 10): { name: MoveName; path: string } {
  const special = SPECIAL[context]?.[button === "L" ? 0 : 1];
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
  ["Three bells", "L H L L", "bodyShots"],
  ["Doorbreaker", "H L L", "frontKick"],
  ["Slipstream", "Dodge, then L", "dash"],
  ["Stand clear, Overturn", "Pull away, then L or H", "standClear"],
  ["Static", "L H L", "backfist"],
  ["Half moon", "L H L H", "crescent"],
  ["Low tide", "L L H", "sweep"],
  ["Guillotine", "L L H H", "axe"],
  ["Cyclone", "L L L H", "hurricane"],
  ["Reversal", "Block just in time, then L or H", "reversal"],
  ["Curtain, Gravedigger", "Over a fallen enemy, L or H", "stomp"],
  ["Skyhook", "L L L L L", "launcher"],
  ["Updraft", "L H L L L", "uppercut"],
  ["Riser", "H H", "riser"],
  ["Undertow", "Dodge, then H", "slide"],
  ["Zero gravity", "Launch, then L L L", "airThree"],
  ["Crosswind", "Launch, then L H", "airTwist"],
  ["Terminal velocity", "Launch, then H", "slam"],
  ["High Redline, High Comet", "Jump, then L or H", "jumpKnee"],
  ["Gavel", "L L L L H", "smash"],
  ["Triple time", "H L L L", "threes"],
  ["Clocktower", "H L L H", "highKick"],
  ["Redline, Comet", "Sprint, then L or H", "flyingKnee"],
  ["Wheelhouse", "L H H H", "wheel"],
  ["Stampede", "L H H L", "flurry"],
  ["Tornado", "L L L H L", "tornado"],
  ["Verdict", "L H H", "palms"],
  ["Backdraft", "L L H L", "backdraft"],
  ["Hailstorm", "L L H L L", "chain"],
  ["Butterfly", "L L L H H", "butterfly"],
  ["Overturn", "L L H L H", "kickflip"],
  ["Fault line", "H L H", "faultLine"],
];

/* ---------- powers ---------- */

/** Paid for in focus. The first is a move; checkmate and dynasty are scenes, in foes.ts. */
export const POWERS = {
  fissure: { name: "Fissure", clip: "scoop", hits: [0.3], cancel: 0.52, damage: 12, knock: 5, lift: 3, reach: 1.7, heavy: true, still: true, cast: "wave" },
  crownfire: { name: "Crownfire", clip: "uplift", hits: [0.5], cancel: 0.92, damage: 20, knock: 10, lift: 4, reach: 2, heavy: true, still: true, cast: "great" },
  eclipse: { name: "Eclipse", clip: "highKick", hits: [0.2, 0.38], cancel: 0.72, damage: 21, knock: 1.4, lift: 10, reach: 2.7, heavy: true, wide: true, launch: true, spin: -1, hop: 1.7, cast: "arc" },
  detonate: { name: "Detonate", clip: "palms", also: ["straight", "reverse"], hits: [0.24], cancel: 0.5, damage: 38, knock: 20, lift: 4.4, reach: 2.8, heavy: true, wide: true, cast: "burst" },
  ward: { name: "Black glass", clip: "ward", hits: [0.12], cancel: 0.6, damage: 10, knock: 9, lift: 0, reach: 1.7, heavy: true, still: true, cast: "ward" },
  fallingStar: { name: "Falling star", clip: "slam", hits: [0.3, 0.64], cancel: 0.92, damage: 28, knock: 2, lift: -19, reach: 3.4, heavy: true, air: true, cast: "star" },
  dropfire: { name: "Dropfire", clip: "pound", hits: [0.34], cancel: 0.62, damage: 32, knock: 11, lift: 5, reach: 3.8, heavy: true, wide: true, hop: 0.3, lands: true, cast: "star" },
} satisfies Record<string, Move>;
export type PowerName = keyof typeof POWERS | "checkmate" | "dynasty";

export const COST: Record<PowerName, number> = { fissure: 15, ward: 15, fallingStar: 20, dropfire: 20, eclipse: 25, detonate: 25, checkmate: 30, crownfire: 45, dynasty: 100 };
export const POWER_SINCE: Record<PowerName, number> = { fissure: 1, eclipse: 2, detonate: 3, fallingStar: 4, dropfire: 4, ward: 4, checkmate: 5, crownfire: 6, dynasty: 7 };

export interface Stance {
  /** Who is up: somebody you launched, only you, or nobody. */
  air: "them" | "you" | null;
  push: "toward" | "away" | null;
  /** Somebody is close enough to rush. */
  near: boolean;
  focus: number;
}

/** One button, read by what came before it. In a string it finishes the string;
    on its own the stick decides. Falls back to the plain wave, then to nothing. */
export function nextPower(path: string, s: Stance, round: number): PowerName | null {
  const wish: PowerName[] =
    s.air === "them" ? ["fallingStar"]
      : s.air === "you" ? ["dropfire"]
        : path.startsWith("P:") ? (path === "P:detonate" ? ["checkmate"] : path === "P:dynasty" ? [] : ["crownfire"])
          : path.endsWith("L") ? ["eclipse"]
            : path.endsWith("H") ? ["detonate"]
              : s.push === "away" ? ["ward"]
                : s.near && s.focus >= COST.dynasty ? ["dynasty"]
                  : s.near && s.push === "toward" ? ["checkmate"] : [];
  if (!s.air) wish.push("fissure");
  return wish.find((n) => round >= POWER_SINCE[n] && s.focus >= COST[n] && (n !== "checkmate" || s.near)) ?? null;
}

/** The guide's page on powers. P is the Power button. */
export const POWER_LIST: [string, string, PowerName][] = [
  ["Fissure", "P", "fissure"],
  ["Eclipse", "Any string ending in L, then P", "eclipse"],
  ["Detonate", "Any string ending in H, then P", "detonate"],
  ["Falling star", "Launch, then P", "fallingStar"],
  ["Dropfire", "Jump, then P", "dropfire"],
  ["Black glass", "Pull away, then P. Turns attacks and waves back", "ward"],
  ["Checkmate", "Push in, then P, or P after Detonate", "checkmate"],
  ["Crownfire", "P after Fissure, Checkmate or Black glass", "crownfire"],
  ["Dynasty", "P up close with a full meter", "dynasty"],
];
/** Strings worth learning, long ones that run several powers together. */
export const ROUTES: [string, string, PowerName][] = [
  ["Sunrise", "L L P, then L L P in the air", "fallingStar"],
  ["Demolition", "L H P P P", "checkmate"],
  ["Night and day", "L H L L L, then P", "fallingStar"],
  ["Procession", "P P, then sprint and H", "crownfire"],
];
