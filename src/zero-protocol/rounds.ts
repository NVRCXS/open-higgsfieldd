import type { MoveName } from "./moves.ts";

/* The ten-round ladder: who arrives, how hard they fight, what you gain.
   Pure data and rules, tested in Node. */

export type EnemyRole = "warden" | "striker" | "elite" | "boss";

export const BOSS_NAME = "Director Voss";
export const HERO_NAME = "Kade Arden";
export const ROUNDS = 10;

const W: EnemyRole = "warden";
const S: EnemyRole = "striker";
const E: EnemyRole = "elite";

/** Deals the roles out evenly, so elites and strikers keep turning up all
    through a round instead of arriving in one lump. */
function squad(wardens: number, elites: number, strikers: number): EnemyRole[] {
  const deal = (role: EnemyRole, n: number, shift: number) => Array.from({ length: n }, (_, i) => ({ role, at: (i + shift) / n }));
  return [...deal(W, wardens, 0.2), ...deal(E, elites, 0.6), ...deal(S, strikers, 0.5)].sort((a, b) => a.at - b.at).map((d) => d.role);
}

export interface Round {
  /** Everyone who comes, in order of arrival. */
  enemies: EnemyRole[];
  /** What the unlock card says. Every line is backed by a rule in moves.ts or `can`. */
  title: string;
  gains: string;
}

export const LADDER: Round[] = [
  { enemies: squad(4, 0, 0), title: "Bare hands", gains: "Strike and Heavy strings, Grab, block, dodge and jump. Power sends Fissure along the ground." },
  { enemies: squad(5, 0, 1), title: "Strikers", gains: "End any string on Strike, then Power, for Eclipse. Dodge, then Strike, for Slipstream." },
  { enemies: squad(6, 0, 2), title: "Counters and signature kicks", gains: "Block just before a hit lands to counter. End a string on Heavy, then Power, to Detonate." },
  { enemies: squad(7, 0, 3), title: "Launchers and air combat", gains: "Skyhook, Updraft and Riser throw them up; Power brings a Falling star down. Pull away and Power for Black glass." },
  { enemies: squad(8, 1, 3), title: "Close quarters", gains: "Push in and Power for Checkmate. Over-the-top throws and wall finishers." },
  { enemies: squad(9, 2, 3), title: "Wall flips and sprint attacks", gains: "Power twice for Crownfire. Dodge into machinery to flip off it. Sprint for Redline and Comet." },
  { enemies: squad(9, 4, 3), title: "Dynasty", gains: "Fill the meter, get close, press Power. Verdict, Backdraft and Hailstorm." },
  { enemies: squad(10, 5, 3), title: "Dead time", gains: "Bullet time lasts longer, and a finisher in it runs through five of them. Butterfly and Overturn." },
  { enemies: squad(9, 7, 4), title: "Overdrive", gains: "Fault line. Long combos hit harder and recover faster." },
  { enemies: ["boss"], title: "Zero Protocol", gains: `The last finisher. It only opens on ${BOSS_NAME}.` },
];

/** How many share the roof at once; the rest leap in as places open. */
export const together = (round: number) => Math.min(6, 2 + Math.ceil(round / 2));

/** Who answers when the boss calls, as his second and third phases begin. */
export const GUARDS: Record<2 | 3, EnemyRole[]> = { 2: [W, W, W, S], 3: [E, W, E, W, S] };

/** Abilities that are not single moves, by the round that grants them. */
const GRANTS = { counter: 3, airCombo: 4, throws: 5, wallFlip: 6, airDodge: 6, deadTime: 8, overdrive: 9, ultimate: 10 } as const;
export type Ability = keyof typeof GRANTS;
export const can = (ability: Ability, round: number) => round >= GRANTS[ability];

/** Rounds are 1 to 10. Every curve only ever rises. */
export function difficulty(round: number) {
  const k = (round - 1) / (ROUNDS - 1);
  return {
    hp: 1 + k * 0.75,
    damage: 0.75 + k * 0.6,
    speed: 1 + k * 0.28,
    /** Seconds of warning shrink, but never below what a person can react to. */
    windup: 1.15 - k * 0.35,
    /** How many may be mid-attack at once. */
    attackers: 1 + Math.floor(k * 2.99),
    block: 0.06 + k * 0.3,
    dodge: 0.03 + k * 0.25,
    counter: round < 4 ? 0 : 0.1 + k * 0.3,
    cooldown: 1.7 - k * 0.8,
  };
}

/** Three phases by health; the last one holds until the final finisher. */
export const bossPhase = (health: number) => (health > 0.66 ? 1 : health > 0.33 ? 2 : 3);

/* ---------- finishers ---------- */

export type FinisherKind = "martial" | "aerial" | "wall" | "crowd" | "deadTime" | "ultimate";

export interface FinisherScene {
  round: number;
  distance: number;
  airborne: boolean;
  /** Something solid, or the roof edge, close behind the target. */
  wall: boolean;
  /** Enemies within sweeping distance, the target included. */
  crowd: number;
  bulletTime: boolean;
  bossOpen: boolean;
  last: FinisherKind | null;
}

const SINCE: Record<FinisherKind, number> = { martial: 1, aerial: 4, wall: 5, crowd: 7, deadTime: 8, ultimate: 10 };

/** Most specific to the moment first, and never the same one twice running if
    anything else fits. Null means nothing reaches from here. */
export function chooseFinisher(s: FinisherScene): FinisherKind | null {
  if (s.bossOpen) return s.distance < 14 ? "ultimate" : null;
  const near = s.distance < 4.5;
  const fits: [FinisherKind, boolean][] = [
    ["aerial", s.airborne && s.distance < 6],
    ["deadTime", s.bulletTime && s.distance < 14],
    ["crowd", !s.airborne && s.crowd >= 3 && near],
    ["wall", !s.airborne && s.wall && near],
    ["martial", !s.airborne && near],
  ];
  const open = fits.filter(([kind, ok]) => ok && s.round >= SINCE[kind]).map(([kind]) => kind);
  return open.find((kind) => kind !== s.last) ?? open[0] ?? null;
}

/** The round each move arrives in. Anything unlisted is there from the start. */
export const MOVE_SINCE: Partial<Record<MoveName, number>> = {
  dash: 2, bodyShots: 2, frontKick: 2, standClear: 2,
  backfist: 3, crescent: 3, sweep: 3, axe: 3, hurricane: 3, reversal: 3, stomp: 3, graves: 3,
  launcher: 4, uppercut: 4, riser: 4, slide: 4, airOne: 4, airTwo: 4, airThree: 4, airTwist: 4, slam: 4, jumpKnee: 4, jumpKick: 4,
  smash: 5, threes: 5, highKick: 5,
  flyingKnee: 6, flyingKick: 6, tornado: 6, wheel: 6, flurry: 6,
  palms: 7, backdraft: 7, chain: 7,
  butterfly: 8, kickflip: 8,
  faultLine: 9,
};
