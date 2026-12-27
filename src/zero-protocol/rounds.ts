import type { MoveName } from "./moves.ts";

/* The ten-round ladder: who arrives, how hard they fight, what you gain.
   Pure data and rules, tested in Node. */

export type EnemyRole = "warden" | "gunner" | "elite" | "boss";

export const BOSS_NAME = "Director Voss";
export const HERO_NAME = "Kade Arden";
export const ROUNDS = 10;

const W: EnemyRole = "warden";
const G: EnemyRole = "gunner";
const E: EnemyRole = "elite";

/** Deals the roles out evenly, so elites and gunners keep turning up all
    through a round instead of arriving in one lump. */
function squad(wardens: number, elites: number, gunners: number): EnemyRole[] {
  const deal = (role: EnemyRole, n: number, shift: number) => Array.from({ length: n }, (_, i) => ({ role, at: (i + shift) / n }));
  return [...deal(W, wardens, 0.2), ...deal(E, elites, 0.6), ...deal(G, gunners, 0.5)].sort((a, b) => a.at - b.at).map((d) => d.role);
}

export interface Round {
  /** Everyone who comes, in order of arrival. */
  enemies: EnemyRole[];
  /** What the unlock card says. Every line is backed by a rule in moves.ts, guns.ts or `can`. */
  title: string;
  gains: string;
}

export const LADDER: Round[] = [
  { enemies: squad(4, 0, 0), title: "Hands and sidearm", gains: "Strike and Heavy strings, block, dodge, jump and a pistol." },
  { enemies: squad(5, 0, 1), title: "Crossfire", gains: "Shooting keeps a combo alive. Dodge, then Strike, for Slipstream." },
  { enemies: squad(6, 0, 2), title: "Counters and signature kicks", gains: "Block just before a hit lands to counter. Cyclone, Low tide, Guillotine and Static." },
  { enemies: squad(7, 0, 3), title: "Launchers and air combat", gains: "Skyhook, Riser and Undertow throw them up. Jump and follow." },
  { enemies: squad(8, 1, 3), title: "Close quarters", gains: "The Breaker shotgun, Point blank, and gun and wall finishers." },
  { enemies: squad(9, 2, 3), title: "Wall flips and sprint attacks", gains: "Dodge into machinery to flip off it. Sprint for Redline and Comet. Dodge in mid-air." },
  { enemies: squad(9, 4, 3), title: "Twin pistols", gains: "Two guns, two targets. Verdict and the crowd finisher." },
  { enemies: squad(10, 5, 3), title: "Dead time", gains: "Bullet time lasts longer and marks three targets. Finishers can be chained." },
  { enemies: squad(9, 7, 4), title: "Overdrive", gains: "Backdraft and Fault line. Long combos hit harder and recover faster." },
  { enemies: ["boss"], title: "Zero Protocol", gains: `The last finisher. It only opens on ${BOSS_NAME}.` },
];

/** How many share the roof at once; the rest leap in as places open. */
export const together = (round: number) => Math.min(6, 2 + Math.ceil(round / 2));

/** Who answers when the boss calls, as his second and third phases begin. */
export const GUARDS: Record<2 | 3, EnemyRole[]> = { 2: [W, W, W, G], 3: [E, W, E, W, G] };

/** Abilities that are not single moves, by the round that grants them. */
const GRANTS = { gunCombo: 2, counter: 3, airCombo: 4, breaker: 5, wallFlip: 6, sprintAttack: 6, airDodge: 6, twin: 7, deadTime: 8, overdrive: 9, ultimate: 10 } as const;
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
    shooters: round < 5 ? 1 : 2,
    block: 0.06 + k * 0.3,
    dodge: 0.03 + k * 0.25,
    counter: round < 4 ? 0 : 0.1 + k * 0.3,
    cooldown: 1.7 - k * 0.8,
  };
}

/** Three phases by health; the last one holds until the final finisher. */
export const bossPhase = (health: number) => (health > 0.66 ? 1 : health > 0.33 ? 2 : 3);

/* ---------- finishers ---------- */

export type FinisherKind = "martial" | "gun" | "gunfu" | "aerial" | "wall" | "crowd" | "deadTime" | "ultimate";

export interface FinisherScene {
  round: number;
  distance: number;
  airborne: boolean;
  /** Rounds in the magazine. */
  ammo: number;
  /** Shot within the last moments, or holding the trigger. */
  armed: boolean;
  /** Something solid, or the roof edge, close behind the target. */
  wall: boolean;
  /** Enemies within sweeping distance, the target included. */
  crowd: number;
  bulletTime: boolean;
  bossOpen: boolean;
  last: FinisherKind | null;
}

const SINCE: Record<FinisherKind, number> = { martial: 1, gun: 5, gunfu: 5, aerial: 4, wall: 5, crowd: 7, deadTime: 8, ultimate: 10 };

/** Most specific to the moment first, and never the same one twice running if
    anything else fits. Null means nothing reaches from here. */
export function chooseFinisher(s: FinisherScene): FinisherKind | null {
  if (s.bossOpen) return s.distance < 14 ? "ultimate" : null;
  const near = s.distance < 4.5;
  const fits: [FinisherKind, boolean][] = [
    ["aerial", s.airborne && s.distance < 6],
    ["deadTime", s.bulletTime && s.ammo >= 3 && s.distance < 14],
    ["crowd", !s.airborne && s.crowd >= 3 && near],
    ["wall", !s.airborne && s.wall && near],
    ["gun", !s.airborne && s.ammo >= 3 && s.distance >= 3.2 && s.distance < 13],
    ["gunfu", !s.airborne && s.ammo >= 2 && s.armed && near],
    ["martial", !s.airborne && near],
    /* Second tier: legal, but only to avoid a repeat. */
    ["gunfu", !s.airborne && s.ammo >= 2 && near],
  ];
  const open = fits.filter(([kind, ok]) => ok && s.round >= SINCE[kind]).map(([kind]) => kind);
  return open.find((kind) => kind !== s.last) ?? open[0] ?? null;
}

/** The round each move arrives in. Anything unlisted is there from the start. */
export const MOVE_SINCE: Partial<Record<MoveName, number>> = {
  dash: 2,
  backfist: 3, sweep: 3, axe: 3, hurricane: 3, reversal: 3,
  launcher: 4, riser: 4, slide: 4, airOne: 4, airTwo: 4, airThree: 4, slam: 4, jumpKnee: 4, jumpKick: 4,
  pointBlank: 5,
  flyingKnee: 6, flyingKick: 6,
  palms: 7,
  backdraft: 9, faultLine: 9,
};
