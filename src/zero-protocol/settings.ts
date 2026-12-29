import type { Action } from "./input";

export type Quality = "low" | "medium" | "high" | "ultra";

export interface Preset {
  ratio: number;
  /** Shadow map size; 0 turns shadows off. */
  shadow: number;
  rain: number;
  bloom: boolean;
  /** Level of detail for the lead characters and for the rest; 0 is richest. */
  lead: number;
  crowd: number;
}

export const PRESETS: Record<Quality, Preset> = {
  low: { ratio: 0.9, shadow: 0, rain: 0.35, bloom: false, lead: 2, crowd: 2 },
  medium: { ratio: 1.3, shadow: 512, rain: 0.6, bloom: false, lead: 1, crowd: 1 },
  high: { ratio: 1.75, shadow: 1024, rain: 0.85, bloom: false, lead: 0, crowd: 1 },
  ultra: { ratio: 2, shadow: 1024, rain: 1, bloom: true, lead: 0, crowd: 0 },
};

export interface Settings {
  quality: Quality | "auto";
  fps: 30 | 60;
  effects: number;
  music: number;
  vibration: boolean;
  look: number;
  /** Turns the camera toward the fight when you are not steering it. */
  autoCamera: boolean;
  /** Faces and closes on the enemy you most likely mean. */
  assist: boolean;
  /** Whether finishers may turn the view. */
  finisherCamera: "cinematic" | "still";
  scale: number;
  opacity: number;
  /** Touch button offsets from their default place, in CSS pixels. */
  layout: Record<string, [number, number]>;
  keys: Record<string, Action>;
}

export const DEFAULT_KEYS: Record<string, Action> = {
  Mouse0: "attack", KeyJ: "attack", Mouse2: "heavy", KeyK: "heavy", Space: "jump", KeyQ: "dodge", KeyG: "block",
  KeyF: "finisher", KeyC: "focus", KeyE: "grab", KeyV: "grab", Mouse1: "grab", KeyX: "lock", KeyR: "power", ShiftLeft: "sprint",
};

export const DEFAULTS: Settings = {
  quality: "auto", fps: 60, effects: 0.75, music: 0.6, vibration: true, look: 1, autoCamera: true, assist: true, finisherCamera: "cinematic",
  scale: 1, opacity: 0.85, layout: {}, keys: DEFAULT_KEYS,
};

export interface Progress {
  /** Furthest round reached, 1 to 10. */
  round: number;
  best: number;
  won: boolean;
}

function read<T extends object>(key: string, fallback: T): T {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return { ...fallback, ...(saved && typeof saved === "object" ? saved : {}) };
  } catch {
    /* Private mode, blocked storage or a damaged entry: play on defaults. */
    return { ...fallback };
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Nothing to do: the session still works, it just will not be remembered. */
  }
}

export const loadSettings = () => {
  const s = read("zero-protocol-settings", DEFAULTS);
  /* A stale or hand-edited preset name must not leave the renderer without one. */
  if (s.quality !== "auto" && !(s.quality in PRESETS)) s.quality = "auto";
  /* Keys saved by an older version may name actions that are gone, or miss new ones. */
  const known = new Set(Object.values(DEFAULT_KEYS));
  s.keys = Object.fromEntries(Object.entries(s.keys ?? {}).filter(([, a]) => known.has(a)));
  const bound = new Set(Object.values(s.keys));
  for (const [code, action] of Object.entries(DEFAULT_KEYS)) if (!bound.has(action)) s.keys[code] ??= action;
  return s;
};
export const saveSettings = (s: Settings) => write("zero-protocol-settings", s);
export const loadProgress = () => {
  const p = read<Progress>("zero-protocol-progress", { round: 1, best: 0, won: false });
  p.round = Math.min(10, Math.max(1, Math.floor(Number(p.round)) || 1));
  return p;
};
export const saveProgress = (p: Progress) => write("zero-protocol-progress", p);

/** A first guess from what the browser admits to; the frame timer corrects it. */
export function guessQuality(mobile: boolean): Quality {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 6;
  if (!mobile) return cores >= 6 ? "ultra" : "high";
  if (cores <= 4 && memory <= 3) return "low";
  return cores >= 6 && memory >= 6 ? "high" : "medium";
}
