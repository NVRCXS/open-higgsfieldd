import "./zero-protocol.css";

/* The interface is plain DOM over the canvas, owned by the game so the page
   that hosts it only has to provide an empty element. */

const TEMPLATE = `
<canvas class="zp-canvas" tabindex="0" aria-label="Zero Protocol, a third-person rooftop combat game"></canvas>
<div class="zp-tint" aria-hidden="true"></div>
<div class="zp-bars" aria-hidden="true"></div>
<div class="zp-hud">
  <div class="zp-vitals">
    <div class="zp-meter zp-health" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <div class="zp-meter zp-focus" role="meter" aria-label="Bullet time" aria-valuemin="0" aria-valuemax="100"><i></i></div>
  </div>
  <div class="zp-wave"></div>
  <div class="zp-combo" aria-hidden="true"><b></b><span></span></div>
  <div class="zp-stick" aria-hidden="true"><i></i></div>
  <div class="zp-pad">
    <button type="button" data-act="focus">Focus</button>
    <button type="button" data-act="heavy">Heavy</button>
    <button type="button" data-act="dodge">Dodge</button>
    <button type="button" data-act="attack">Strike</button>
  </div>
</div>
<div class="zp-tools">
  <button type="button" data-ui="mute" aria-pressed="false">Sound</button>
  <button type="button" data-ui="pause">Pause</button>
</div>
<p class="zp-line" role="status"></p>
<button type="button" class="zp-skip" data-ui="skip">Skip intro</button>
<div class="zp-panel">
  <h1></h1>
  <p class="zp-copy"></p>
  <button type="button" class="zp-go" data-ui="go"></button>
  <dl class="zp-keys">
    <div><dt>Move</dt><dd>WASD or left thumb</dd></div>
    <div><dt>Look</dt><dd>Mouse, arrow keys or right thumb</dd></div>
    <div><dt>Strike</dt><dd>Left click or J</dd></div>
    <div><dt>Heavy</dt><dd>Right click or K</dd></div>
    <div><dt>Dodge</dt><dd>Space</dd></div>
    <div><dt>Focus (bullet time)</dt><dd>Shift or F</dd></div>
  </dl>
</div>`;

export type HudState = "title" | "intro" | "play" | "paused" | "over";

export class Hud {
  readonly canvas: HTMLCanvasElement;
  readonly stick: HTMLElement;
  private readonly root: HTMLElement;
  private readonly combo: HTMLElement;
  private readonly health: HTMLElement;
  private readonly focus: HTMLElement;
  private readonly last = new Map<HTMLElement, string>();
  private lineTimer = 0;

  constructor(host: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "zp";
    this.root.innerHTML = TEMPLATE;
    host.append(this.root);
    this.canvas = this.root.querySelector("canvas")!;
    this.stick = this.find(".zp-stick");
    this.combo = this.find(".zp-combo");
    this.health = this.find(".zp-health");
    this.focus = this.find(".zp-focus");
  }

  private find(selector: string) {
    return this.root.querySelector<HTMLElement>(selector)!;
  }

  on(selector: string, type: string, handler: (event: Event) => void, signal: AbortSignal) {
    for (const el of this.root.querySelectorAll(selector)) el.addEventListener(type, handler, { signal });
  }

  state(state: HudState) {
    this.root.dataset.state = state;
  }

  touch() {
    this.root.dataset.touch = "";
  }

  panel(title: string, copy: string, action: string) {
    this.find("h1").textContent = title;
    this.find(".zp-copy").textContent = copy;
    const go = this.find(".zp-go");
    go.textContent = action;
    go.focus({ preventScroll: true });
  }

  line(text: string, seconds = 2.6) {
    const el = this.find(".zp-line");
    el.textContent = text;
    el.classList.toggle("on", text !== "");
    clearTimeout(this.lineTimer);
    if (text) this.lineTimer = window.setTimeout(() => el.classList.remove("on"), seconds * 1000);
  }

  private meter(el: HTMLElement, value: number) {
    const v = String(Math.round(value));
    if (this.last.get(el) === v) return;
    this.last.set(el, v);
    el.setAttribute("aria-valuenow", v);
    (el.firstElementChild as HTMLElement).style.transform = `scaleX(${value / 100})`;
    el.classList.toggle("low", value < 30);
  }

  update(health: number, focus: number, combo: number, ready: boolean, comboLeft: number, wave: string, slow: number, hurt: number) {
    this.meter(this.health, health);
    this.meter(this.focus, focus);
    const count = this.combo.firstElementChild!;
    const key = `${combo}${ready}`;
    if (this.last.get(this.combo) !== key) {
      this.last.set(this.combo, key);
      this.combo.classList.toggle("on", combo > 1);
      if (combo > 1) {
        count.textContent = String(combo);
        this.combo.lastElementChild!.textContent = ready ? "Finisher ready" : "hits";
        this.combo.classList.toggle("ready", ready);
        count.getAnimations().forEach((a) => a.cancel());
        count.animate([{ transform: "scale(1.5)" }, { transform: "none" }], { duration: 160, easing: "ease-out" });
      }
    }
    this.combo.style.setProperty("--left", comboLeft.toFixed(2));
    const waveEl = this.find(".zp-wave");
    if (this.last.get(waveEl) !== wave) {
      this.last.set(waveEl, wave);
      waveEl.textContent = wave;
    }
    this.root.style.setProperty("--slow", slow.toFixed(2));
    this.root.style.setProperty("--hurt", hurt.toFixed(2));
  }

  muted(muted: boolean) {
    const b = this.find("[data-ui=mute]");
    b.setAttribute("aria-pressed", String(muted));
    b.textContent = muted ? "Muted" : "Sound";
  }

  dispose() {
    clearTimeout(this.lineTimer);
    this.root.remove();
  }
}
