import type { Action } from "./input";
import { COMBO_LIST, COST, POWER_LIST, POWER_SINCE, ROUTES, unlocked } from "./moves";
import { LADDER, MOVE_SINCE } from "./rounds";
import { DEFAULT_KEYS } from "./settings";
import type { Settings } from "./settings";

import "./zero-protocol.css";

/* The interface is plain DOM over the canvas, owned by the game so the page
   that hosts it only has to provide an empty element. */

/** Button, label, and its icon on a 24-unit grid. */
const PAD: [Action, string, string][] = [
  ["attack", "Strike", "M5 11V7h3.5v3M8.5 7V5H12v5M12 6h3.5v4M15.5 7.5H19V14l-3 5H9l-4-4.5V11z"],
  ["heavy", "Heavy", "M12 3v10M6.5 8.5 12 14l5.5-5.5M4 20h4l1.5-2.5M20 20h-4l-1.5-2.5"],
  ["dodge", "Dodge", "M12 5l-7 7 7 7M20 5l-7 7 7 7"],
  ["jump", "Jump", "M5 12l7-7 7 7M5 19l7-7 7 7"],
  ["power", "Power", "M12 2c1 4-4 5-4 9 0 1 .5 2 1.2 2.5C9 11 11 10 12 7.5c1 3.5 4.5 5 4.5 9A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-4.5-4.5"],
  ["grab", "Grab", "M6 13V7M9.5 11V4.5M13 11V4.5M16.5 12V6.5M6 13c0 5 2 7.5 6 7.5s6.5-2 6.5-7l2-4"],
  ["block", "Block", "M12 3l8 3v6.5L12 21l-8-8.5V6z"],
  ["focus", "Slow", "M5 3h14M5 21h14M7 3v4l10 10v4M17 3v4L7 17v4"],
  ["finisher", "Finish", "M8 4h8l3 4v8l-3 4H8l-3-4V8zM19 3 5 21"],
];
const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

const TEMPLATE = `
<canvas class="zp-canvas" tabindex="0" aria-label="Zero Protocol, a third-person rooftop combat game"></canvas>
<div class="zp-rush" aria-hidden="true"></div>
<div class="zp-tint" aria-hidden="true"></div>
<div class="zp-bars" aria-hidden="true"></div>
<div class="zp-hud">
  <div class="zp-target" aria-hidden="true"></div>
  ${"<div class=\"zp-threat\" aria-hidden=\"true\"></div>".repeat(4)}
  <div class="zp-vitals">
    <div class="zp-meter zp-health" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <div class="zp-meter zp-focus" role="meter" aria-label="Focus" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <div class="zp-wave"><b></b><span></span></div>
  </div>
  <div class="zp-foe"><span></span><div class="zp-meter" role="meter" aria-label="Enemy health" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>
  <div class="zp-combo" aria-hidden="true"><b></b><span></span></div>
  <div class="zp-move" aria-hidden="true"></div>
  <div class="zp-stick" aria-hidden="true"><i></i></div>
  <div class="zp-pad">${PAD.map(([a, label, path]) => `<button type="button" data-act="${a}">${icon(path)}<span>${label}</span></button>`).join("")}</div>
</div>
<div class="zp-tools"><button type="button" data-ui="pause" aria-label="Pause">${icon("M5 4h5v16H5zM14 4h5v16h-5z")}</button></div>
<div class="zp-card" role="status"><small></small><b></b><p></p></div>
<p class="zp-line" role="status"></p>
<div class="zp-panel" role="dialog" aria-label="Menu">
  <h1></h1>
  <p class="zp-copy"></p>
  <nav class="zp-menu"></nav>
  <div class="zp-page"></div>
</div>
<div class="zp-arrange"><p>Drag the buttons where your thumbs want them.</p><button type="button" data-ui="arranged">Done</button><button type="button" data-ui="unarrange">Put them back</button></div>
<div class="zp-rotate"><b>Turn your phone sideways</b><p>Zero Protocol is played in landscape.</p></div>`;

export type HudState = "menu" | "play" | "scene" | "over";
export interface MenuItem {
  ui: string;
  label: string;
}

const MOVEMENT: [string, string][] = [
  ["Power slide", "Dodge while sprinting"],
  ["Somersault", "Jump again in the air"],
  ["Vault", "Run at anything waist high"],
  ["Wall run", "Jump beside a tall wall, keep pushing"],
  ["Wall kick", "Jump during a wall run"],
  ["Spring", "Land on top of a machine"],
  ["Rolling landing", "Fall far with speed"],
  ["Lock on", "Tap an enemy, or press X"],
  ["Circle", "Lock on, then move"],
];

const KEY_LABELS: [Action, string][] = [
  ["attack", "Strike"], ["heavy", "Heavy"], ["grab", "Grab and throw"], ["power", "Power"], ["block", "Block and counter"], ["dodge", "Dodge"], ["jump", "Jump"],
  ["sprint", "Sprint"], ["lock", "Lock on, next target"], ["focus", "Bullet time"], ["finisher", "Finisher"],
];
const keyName = (code: string) =>
  ({ Mouse0: "Left mouse", Mouse1: "Middle mouse", Mouse2: "Right mouse", ShiftLeft: "Shift" })[code] ?? code.replace(/^(Key|Digit)/, "");

export class Hud {
  readonly canvas: HTMLCanvasElement;
  readonly stick: HTMLElement;
  /** True while the touch buttons are being dragged about. */
  arranging = false;
  private readonly root: HTMLElement;
  private readonly el: Record<"combo" | "health" | "focus" | "rush" | "wave" | "foe" | "target" | "move" | "page" | "card", HTMLElement>;
  private readonly foeBar: HTMLElement;
  private readonly threats: HTMLElement[];
  private readonly last = new Map<Element | string, string>();
  private lineTimer = 0;
  private cardTimer = 0;

  constructor(host: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "zp";
    this.root.innerHTML = TEMPLATE;
    host.append(this.root);
    this.canvas = this.root.querySelector("canvas")!;
    this.stick = this.find(".zp-stick");
    const f = (n: string) => this.find(`.zp-${n}`);
    this.el = { combo: f("combo"), health: f("health"), focus: f("focus"), rush: f("rush"), wave: f("wave"), foe: f("foe"), target: f("target"), move: f("move"), page: f("page"), card: f("card") };
    this.foeBar = this.find(".zp-foe .zp-meter");
    this.threats = [...this.root.querySelectorAll<HTMLElement>(".zp-threat")];
  }

  private find(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }

  /** True when the value differs from the last one written there. */
  private changed(key: Element | string, value: string) {
    if (this.last.get(key) === value) return false;
    this.last.set(key, value);
    return true;
  }

  on(selector: string, type: string, handler: (event: Event) => void, signal: AbortSignal) {
    for (const el of this.root.querySelectorAll(selector)) el.addEventListener(type, handler, { signal });
  }

  /** Menus are rebuilt as they change, so their clicks are caught here. */
  onMenu(handler: (ui: string) => void, signal: AbortSignal) {
    this.root.addEventListener("click", (e) => {
      const ui = (e.target as Element).closest<HTMLElement>("[data-ui]")?.dataset.ui;
      if (ui) handler(ui);
    }, { signal });
  }

  state(state: HudState) {
    this.root.dataset.state = state;
  }

  /** Clears the controls away while a finisher plays. */
  finishing(on: boolean) {
    if (this.changed("finishing", String(on))) this.root.toggleAttribute("data-finishing", on);
  }

  touch() {
    this.root.dataset.touch = "";
  }

  /* ---------- menus ---------- */

  menu(title: string, copy: string, items: MenuItem[]) {
    this.find("h1").textContent = title;
    this.find(".zp-copy").textContent = copy;
    this.el.page.replaceChildren();
    this.items(items);
    this.find(".zp-panel").scrollTop = 0;
  }

  private items(items: MenuItem[]) {
    const nav = this.find(".zp-menu");
    nav.replaceChildren(...items.map((item, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.ui = item.ui;
      b.textContent = item.label;
      b.classList.toggle("zp-go", i === 0);
      return b;
    }));
    (nav.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  }

  combos(round: number) {
    this.menu("Combo guide", "L is Strike, H is Heavy, P is Power.", [{ ui: "back", label: "Back" }]);
    const list = document.createElement("dl");
    list.className = "zp-list";
    const add = (to: HTMLElement, name: string, how: string, since: number) => {
      const row = document.createElement("div");
      row.classList.toggle("locked", since > round);
      row.append(Object.assign(document.createElement("dt"), { textContent: name }), Object.assign(document.createElement("dd"), { textContent: since > round ? `Round ${since}` : how }));
      to.append(row);
    };
    for (const [name, how, move] of COMBO_LIST) add(list, name, how, unlocked(move, round) ? 0 : MOVE_SINCE[move]!);
    const powers = document.createElement("dl");
    powers.className = "zp-list";
    for (const [name, how, power] of POWER_LIST) add(powers, name, `${how}. ${COST[power]} focus`, POWER_SINCE[power]);
    const routes = document.createElement("dl");
    routes.className = "zp-list";
    for (const [name, how, power] of ROUTES) add(routes, name, how, POWER_SINCE[power]);
    const more = document.createElement("p");
    more.textContent = "Finish appears when an enemy is stunned or nearly beaten, and after every ten hits in a row. Which finisher you get depends on what is behind them, whether they are in the air and how many are around you.";
    const moves = document.createElement("dl");
    moves.className = "zp-list";
    for (const [name, how] of MOVEMENT) {
      const row = document.createElement("div");
      row.append(Object.assign(document.createElement("dt"), { textContent: name }), Object.assign(document.createElement("dd"), { textContent: how }));
      moves.append(row);
    }
    const head = (text: string) => Object.assign(document.createElement("h2"), { textContent: text });
    this.el.page.replaceChildren(head("Powers"), powers, head("Routes"), routes, head("Strings"), list, head("Throws"), Object.assign(document.createElement("p"), { textContent: "Grab someone close. Push forward for Hammer throw, which lets go the way you push. Pull back for a throw over the top. Leave the stick alone and they take turns. Elites have to be worn down first." }), head("Movement"), moves, head("Finishers"), more);
  }

  /** Rebinding: choose an action, then press the key it should use. */
  controls(settings: Settings, changed: () => void) {
    this.menu("Controls", "Touch: left thumb moves, push fully to sprint. Drag the right side to look, tap an enemy to target them. Gamepads work too.", [
      { ui: "back", label: "Back" }, { ui: "arrange", label: "Move touch buttons" }, { ui: "defaultKeys", label: "Reset keys" },
    ]);
    const list = document.createElement("div");
    list.className = "zp-list";
    for (const [action, label] of KEY_LABELS) {
      const b = document.createElement("button");
      b.type = "button";
      const show = () => {
        const codes = Object.keys(settings.keys).filter((c) => settings.keys[c] === action);
        b.replaceChildren(label, Object.assign(document.createElement("span"), { textContent: codes.map(keyName).join(", ") || "Not set" }));
      };
      show();
      b.addEventListener("click", () => {
        b.lastElementChild!.textContent = "Press a key";
        addEventListener("keydown", (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.code !== "Escape" && !/^Key[WASDP]$|^Arrow|^Tab$/.test(e.code)) {
            const keys = Object.fromEntries(Object.entries(settings.keys).filter(([c, a]) => c !== e.code && (a !== action || c.startsWith("Mouse"))));
            settings.keys = { ...keys, [e.code]: action };
            changed();
          }
          this.controls(settings, changed);
        }, { capture: true, once: true });
      });
      list.append(b);
    }
    this.el.page.replaceChildren(list);
  }

  resetKeys(settings: Settings) {
    settings.keys = { ...DEFAULT_KEYS };
  }

  settings(settings: Settings, frameRate: string, changed: () => void) {
    this.menu("Settings", frameRate, [{ ui: "back", label: "Back" }, { ui: "arrange", label: "Move touch buttons" }]);
    const form = document.createElement("div");
    form.className = "zp-form";
    const row = (label: string, field: HTMLElement) => {
      const l = document.createElement("label");
      l.append(label, field);
      form.append(l);
    };
    const choice = <K extends "quality" | "fps" | "finisherCamera">(label: string, key: K, options: [Settings[K], string][]) => {
      const select = document.createElement("select");
      for (const [value, text] of options) select.add(new Option(text, String(value), false, settings[key] === value));
      select.addEventListener("change", () => {
        settings[key] = options[select.selectedIndex][0];
        changed();
      });
      row(label, select);
    };
    const slider = (label: string, key: "effects" | "music" | "look" | "scale" | "opacity", min: number, max: number) => {
      const input = Object.assign(document.createElement("input"), { type: "range", min: String(min), max: String(max), step: "0.05" });
      input.value = String(settings[key]);
      input.addEventListener("input", () => {
        settings[key] = input.valueAsNumber;
        changed();
      });
      row(label, input);
    };
    const toggle = (label: string, key: "vibration" | "autoCamera" | "assist") => {
      const input = Object.assign(document.createElement("input"), { type: "checkbox", checked: settings[key] });
      input.addEventListener("change", () => {
        settings[key] = input.checked;
        changed();
      });
      row(label, input);
    };
    choice("Graphics", "quality", [["auto", "Automatic, by speed"], ["performance", "Performance"], ["balanced", "Balanced"], ["mobile", "Mobile High"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]]);
    choice("Frame rate", "fps", [[60, "60, smoothest"], [30, "30, saves battery"]]);
    choice("Finisher camera", "finisherCamera", [["cinematic", "Cinematic"], ["still", "Stay behind me"]]);
    slider("Sound effects", "effects", 0, 1);
    slider("Music", "music", 0, 1);
    slider("Look speed", "look", 0.4, 2);
    slider("Button size", "scale", 0.8, 1.3);
    slider("Button visibility", "opacity", 0.3, 1);
    toggle("Vibration (Android only)", "vibration");
    toggle("Camera follows the fight", "autoCamera");
    toggle("Aim assist for attacks", "assist");
    this.el.page.replaceChildren(form);
  }

  /** Applies size, visibility and any custom button positions. */
  layout(settings: Settings) {
    this.root.style.setProperty("--pad", String(settings.scale));
    this.root.style.setProperty("--pad-alpha", String(settings.opacity));
    for (const b of this.root.querySelectorAll<HTMLElement>("[data-act]")) {
      const [x, y] = settings.layout[b.dataset.act!] ?? [0, 0];
      b.style.translate = `${x}px ${y}px`;
    }
  }

  arrange(on: boolean, settings: Settings, changed: () => void, signal: AbortSignal) {
    this.arranging = on;
    this.root.toggleAttribute("data-arranging", on);
    if (!on || this.last.has("arrange")) return;
    this.last.set("arrange", "1");
    let drag: { id: number; x: number; y: number; from: [number, number]; act: string } | null = null;
    this.on("[data-act]", "pointerdown", (event) => {
      const e = event as PointerEvent;
      const b = e.currentTarget as HTMLElement;
      if (!this.arranging) return;
      b.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: settings.layout[b.dataset.act!] ?? [0, 0], act: b.dataset.act! };
    }, signal);
    this.on("[data-act]", "pointermove", (event) => {
      const e = event as PointerEvent;
      if (!this.arranging || drag?.id !== e.pointerId) return;
      const b = e.currentTarget as HTMLElement;
      const box = b.getBoundingClientRect();
      const now = settings.layout[drag.act] ?? [0, 0];
      /* Never let a button leave the screen: it could not be dragged back. */
      const home = [box.left - now[0], box.top - now[1]];
      const x = Math.max(4, Math.min(innerWidth - box.width - 4, home[0] + drag.from[0] + e.clientX - drag.x)) - home[0];
      const y = Math.max(4, Math.min(innerHeight - box.height - 4, home[1] + drag.from[1] + e.clientY - drag.y)) - home[1];
      settings.layout = { ...settings.layout, [drag.act]: [Math.round(x), Math.round(y)] };
      this.layout(settings);
    }, signal);
    this.on("[data-act]", "pointerup", () => {
      if (drag) changed();
      drag = null;
    }, signal);
  }

  /* ---------- in play ---------- */

  line(text: string, seconds = 2.6) {
    const el = this.find(".zp-line");
    el.textContent = text;
    el.classList.toggle("on", text !== "");
    clearTimeout(this.lineTimer);
    if (text) this.lineTimer = window.setTimeout(() => el.classList.remove("on"), seconds * 1000);
  }

  /** Round introduction: what just arrived and what you can now do. */
  card(small: string, title: string, copy: string, seconds: number) {
    const { card } = this.el;
    card.children[0].textContent = small;
    card.children[1].textContent = title;
    card.children[2].textContent = copy;
    card.classList.add("on");
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => card.classList.remove("on"), seconds * 1000);
  }

  roundCard(round: number) {
    this.card(String(round), LADDER[round - 1].title, LADDER[round - 1].gains, 4.2);
  }

  /** Names the combo or finisher that just landed. */
  move(name: string, big = false) {
    const el = this.el.move;
    el.textContent = name;
    el.classList.toggle("big", big);
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      [{ opacity: 1, transform: "translateX(-40px)" }, { opacity: 1, transform: "none", offset: 0.08 }, { opacity: 1, offset: 0.82 }, { opacity: 0 }],
      { duration: big ? 2000 : 1100, easing: "ease-out" },
    );
  }

  rush(v: number) {
    const s = v.toFixed(2);
    if (this.changed(this.el.rush, s)) this.el.rush.style.opacity = s;
  }

  private meter(el: HTMLElement, value: number) {
    const v = String(Math.round(value));
    if (!this.changed(el, v)) return;
    el.setAttribute("aria-valuenow", v);
    (el.firstElementChild as HTMLElement).style.transform = `scaleX(${value / 100})`;
    el.classList.toggle("low", value < 30);
  }

  /** Screen position in CSS pixels, or null to hide. */
  target(at: { x: number; y: number; size: number } | null, locked: boolean, open: boolean) {
    const el = this.el.target;
    if (this.changed(el, `${!!at}${locked}${open}`)) {
      el.classList.toggle("on", !!at);
      el.classList.toggle("locked", locked);
      el.classList.toggle("open", open);
    }
    if (at) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${at.size.toFixed(2)})`;
  }

  /** Arrows round the screen toward attackers you cannot see. */
  threat(i: number, angle: number | null) {
    const el = this.threats[i];
    if (this.changed(el, angle === null ? "" : "on")) el.classList.toggle("on", angle !== null);
    if (angle !== null) el.style.transform = `rotate(${angle.toFixed(2)}rad)`;
  }

  foe(name: string, health: number) {
    if (this.changed(this.el.foe, name)) {
      this.el.foe.classList.toggle("on", name !== "");
      if (name) this.el.foe.firstElementChild!.textContent = name;
    }
    if (name) this.meter(this.foeBar, health);
  }

  /** Shows only the buttons that would do something now. */
  /** Lights the Power button: ready, or brimming with a full meter. */
  power(level: 0 | 1 | 2) {
    if (this.changed("power", String(level))) this.find(".zp-pad [data-act=power]").dataset.level = String(level);
  }

  offer(which: Partial<Record<"finisher" | "focus", boolean>>) {
    for (const [act, on] of Object.entries(which)) {
      if (this.changed(`offer-${act}`, String(on))) this.find(`.zp-pad [data-act=${act}]`).classList.toggle("on", on);
    }
  }

  update(health: number, focus: number, combo: number, comboLeft: number, wave: string, slow: number, hurt: number) {
    const el = this.el;
    this.meter(el.health, health);
    this.meter(el.focus, focus);
    if (this.changed(el.combo, String(combo))) {
      el.combo.classList.toggle("on", combo > 1);
      if (combo > 1) {
        const count = el.combo.firstElementChild!;
        count.textContent = String(combo);
        el.combo.lastElementChild!.textContent = "hits";
        count.getAnimations().forEach((a) => a.cancel());
        count.animate([{ transform: "scale(1.5)" }, { transform: "none" }], { duration: 160, easing: "ease-out" });
      }
    }
    if (combo > 1) el.combo.style.setProperty("--left", comboLeft.toFixed(2));
    if (this.changed(el.wave, wave)) {
      const cut = wave.indexOf(" ");
      el.wave.firstElementChild!.textContent = wave.slice(0, cut);
      el.wave.lastElementChild!.textContent = wave.slice(cut + 1);
    }
    /* Restyling a full-screen gradient is not free: only when it changed. */
    if (!this.changed("tint", `${slow.toFixed(1)} ${hurt.toFixed(1)}`)) return;
    this.root.style.setProperty("--slow", slow.toFixed(1));
    this.root.style.setProperty("--hurt", hurt.toFixed(1));
  }

  dispose() {
    clearTimeout(this.lineTimer);
    clearTimeout(this.cardTimer);
    this.root.remove();
  }
}
