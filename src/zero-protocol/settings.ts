import type { Action } from "./input";

export type Quality = "performance" | "balanced" | "mobile" | "medium" | "high" | "ultra";

export interface Preset {
  name: string;
  /** Scene pixels per CSS pixel, and the most of them in millions. */
  ratio: number;
  budget: number;
  /** Canvas pixels per CSS pixel. The scene is scaled up to these, sharpened. */
  output: number;
  /** Edge smoothing samples. */
  samples: number;
  /** Shadow map size; 0 turns shadows off. */
  shadow: number;
  rain: number;
  /** How many sizes of glow to add up; 0 is none. */
  bloom: number;
  /** Reflections in the wet, shade in corners, and focus in finishers. */
  deep: boolean;
  /** Level of detail for the lead characters and for the rest; 0 is richest. */
  lead: number;
  crowd: number;
}

export const PRESETS: Record<Quality, Preset> = {
  performance: { name: "Performance", ratio: 1.1, budget: 0.7, output: 1.6, samples: 4, shadow: 0, rain: 0.35, bloom: 0, deep: false, lead: 1, crowd: 2 },
  balanced: { name: "Balanced", ratio: 1.6, budget: 1.3, output: 2, samples: 4, shadow: 512, rain: 0.6, bloom: 3, deep: false, lead: 0, crowd: 1 },
  mobile: { name: "Mobile High", ratio: 2, budget: 1.9, output: 3, samples: 4, shadow: 1024, rain: 0.85, bloom: 5, deep: true, lead: 0, crowd: 1 },
  medium: { name: "Medium", ratio: 1.3, budget: 2, output: 2, samples: 4, shadow: 512, rain: 0.6, bloom: 3, deep: false, lead: 1, crowd: 1 },
  high: { name: "High", ratio: 1.75, budget: 3.7, output: 2, samples: 4, shadow: 1024, rain: 0.85, bloom: 5, deep: true, lead: 0, crowd: 1 },
  ultra: { name: "Ultra", ratio: 2.4, budget: 6, output: 3, samples: 4, shadow: 1024, rain: 1, bloom: 5, deep: true, lead: 0, crowd: 0 },
};

/** What Automatic moves along, richest first: a preset, a share of its
    resolution, and whether it goes without `deep`. That goes first: it is the
    costliest thing a phone can do without. */
export type Rung = [quality: Quality, scale: number, plain?: boolean];
export const RUNGS: Record<"touch" | "desk", { start: number; rungs: Rung[] }> = {
  touch: { start: 0, rungs: [["mobile", 1], ["mobile", 1, true], ["mobile", 0.88, true], ["balanced", 1], ["balanced", 0.85], ["performance", 1], ["performance", 0.8]] },
  desk: { start: 1, rungs: [["ultra", 1], ["high", 1], ["high", 1, true], ["high", 0.85, true], ["medium", 1], ["medium", 0.8], ["performance", 1], ["performance", 0.8]] },
};

/** Scene pixels per CSS pixel for a screen of this size. */
export const sceneRatio = (p: Preset, scale: number, w: number, h: number, dpr: number) =>
  Math.max(0.7, Math.min(dpr, p.ratio, Math.sqrt((p.budget * 1e6) / Math.max(1, w * h))) * scale);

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
  if ((s.quality as string) === "low") s.quality = "performance";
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

/** The rung that kept time last visit. A guide to start from, not a verdict. */
export const loadRung = (kind: string) => read("zero-protocol-pace", {} as Record<string, number>)[kind];
export const saveRung = (kind: string, rung: number) => write("zero-protocol-pace", { [kind]: rung });
