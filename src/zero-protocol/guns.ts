import { can } from "./rounds.ts";

/* Weapons and ammunition. Pure state, stepped on the player's own clock so
   bullet time slows bullets far more than it slows your trigger. */

export type WeaponName = "sidearm" | "breaker" | "twin";

export interface Weapon {
  label: string;
  magazine: number;
  reserve: number;
  damage: number;
  /** Seconds between shots. */
  interval: number;
  reload: number;
  pellets: number;
  /** Radians. */
  spread: number;
  range: number;
  knock: number;
  recoil: number;
}

export const WEAPONS: Record<WeaponName, Weapon> = {
  sidearm: { label: "Sidearm", magazine: 12, reserve: 48, damage: 13, interval: 0.24, reload: 1.05, pellets: 1, spread: 0.006, range: 40, knock: 2, recoil: 0.35 },
  breaker: { label: "Breaker", magazine: 5, reserve: 15, damage: 9, interval: 0.72, reload: 1.5, pellets: 6, spread: 0.1, range: 13, knock: 9, recoil: 0.8 },
  twin: { label: "Twin pistols", magazine: 24, reserve: 72, damage: 11, interval: 0.12, reload: 1.35, pellets: 1, spread: 0.02, range: 40, knock: 1.6, recoil: 0.3 },
};

export class Arsenal {
  current: WeaponName = "sidearm";
  private readonly rounds = new Map<WeaponName, { magazine: number; reserve: number }>();
  private wait = 0;
  reloading = 0;

  constructor() {
    this.refill(1);
  }

  get weapon() {
    return WEAPONS[this.current];
  }
  get magazine() {
    return this.rounds.get(this.current)!.magazine;
  }
  get reserve() {
    return this.rounds.get(this.current)!.reserve;
  }

  available(round: number): WeaponName[] {
    return (["sidearm", "breaker", "twin"] as const).filter((n) => n === "sidearm" || can(n, round));
  }

  /** Tops every weapon up by a share of its full load. */
  refill(share: number) {
    for (const [name, w] of Object.entries(WEAPONS) as [WeaponName, Weapon][]) {
      const r = this.rounds.get(name) ?? { magazine: 0, reserve: 0 };
      this.rounds.set(name, {
        magazine: Math.min(w.magazine, r.magazine + Math.ceil(w.magazine * share)),
        reserve: Math.min(w.reserve, r.reserve + Math.ceil(w.reserve * share)),
      });
    }
    this.reloading = 0;
  }

  select(name: WeaponName, round: number) {
    if (name === this.current || !this.available(round).includes(name)) return false;
    this.current = name;
    this.reloading = 0;
    this.wait = 0.25;
    return true;
  }

  cycle(round: number) {
    const list = this.available(round);
    return this.select(list[(list.indexOf(this.current) + 1) % list.length], round);
  }

  startReload() {
    if (this.reloading > 0 || this.reserve === 0 || this.magazine === this.weapon.magazine) return false;
    this.reloading = this.weapon.reload;
    return true;
  }

  /** Spends one round if the weapon is ready. */
  fire(): "shot" | "wait" | "empty" {
    if (this.wait > 0 || this.reloading > 0) return "wait";
    const r = this.rounds.get(this.current)!;
    if (r.magazine === 0) return "empty";
    r.magazine--;
    this.wait = this.weapon.interval;
    return "shot";
  }

  /** For scripted shots: spends what is there, ignoring the fire rate. */
  spend(count: number) {
    const r = this.rounds.get(this.current)!;
    r.magazine = Math.max(0, r.magazine - count);
  }

  /** Returns true on the step that a reload completes. */
  step(dt: number) {
    this.wait = Math.max(0, this.wait - dt);
    if (this.reloading <= 0) return false;
    this.reloading -= dt;
    if (this.reloading > 0) return false;
    this.reloading = 0;
    const r = this.rounds.get(this.current)!;
    const take = Math.min(this.weapon.magazine - r.magazine, r.reserve);
    r.magazine += take;
    r.reserve -= take;
    return true;
  }
}
