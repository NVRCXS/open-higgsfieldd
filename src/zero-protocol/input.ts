import type { Hud } from "./hud";
import type { Settings } from "./settings";

export type Action =
  | "attack" | "heavy" | "jump" | "dodge" | "block" | "shoot" | "lock" | "focus" | "finisher"
  | "reload" | "interact" | "swap" | "weapon1" | "weapon2" | "weapon3" | "sprint" | "next" | "previous";

/** Actions that matter for as long as they are down. */
const HELD = new Set<Action>(["block", "shoot", "sprint"]);
const STICK_RADIUS = 52;
/** Standard gamepad mapping, by button index. */
const PAD: (Action | null)[] = ["jump", "dodge", "attack", "heavy", "block", "finisher", "lock", "shoot", "swap", null, "sprint", "focus", "reload", "interact", "previous", "next"];

/** Keyboard, mouse, touch and gamepad reduced to one move vector, a look delta,
    a queue of presses and a set of held actions. */
export class Input {
  /** x is right, y is forward; length at most 1. */
  readonly move = { x: 0, y: 0 };
  readonly look = { x: 0, y: 0 };
  /** Last short tap on the open screen, for choosing a target. */
  tap: { x: number; y: number } | null = null;
  private readonly keys = new Set<string>();
  private readonly touches = new Map<number, Action>();
  private readonly queue: Action[] = [];
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private lookAt: { id: number; x: number; y: number; travel: number; at: number } | null = null;
  private readonly pad: boolean[] = [];
  private readonly padHeld = new Set<Action>();
  private wheelAt = 0;

  constructor(private readonly hud: Hud, private readonly settings: Settings, signal: AbortSignal, onPause: () => void, playing: () => boolean) {
    const { canvas } = hud;
    const press = (code: string) => {
      const action = settings.keys[code];
      if (action) this.queue.push(action);
      this.keys.add(code);
    };
    this.playing = playing;
    this.onPause = onPause;
    addEventListener("keydown", (e) => {
      if (e.code === "Escape" || e.code === "KeyP" || (e.code === "Tab" && playing())) {
        if (e.code === "Tab") e.preventDefault();
        return void (e.repeat || onPause());
      }
      if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
      /* Leave Space to a focused button so the interface stays operable. */
      if (e.target instanceof HTMLButtonElement && (e.code === "Space" || e.code === "Enter")) return;
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if (!e.repeat) press(e.code);
    }, { signal });
    addEventListener("keyup", (e) => this.keys.delete(e.code), { signal });
    addEventListener("mouseup", (e) => this.keys.delete(`Mouse${e.button}`), { signal });
    addEventListener("blur", () => this.reset(), { signal });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    canvas.addEventListener("wheel", (e) => {
      if (!playing() || performance.now() - this.wheelAt < 160) return;
      this.wheelAt = performance.now();
      this.queue.push(e.deltaY > 0 ? "next" : "previous");
    }, { signal, passive: true });

    canvas.addEventListener("pointerdown", (e) => {
      if (!playing()) return;
      if (e.pointerType === "mouse") {
        e.preventDefault();
        this.lock();
        return press(`Mouse${e.button}`);
      }
      e.preventDefault();
      hud.touch();
      canvas.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth * 0.42 && !this.stick) {
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        hud.stick.style.left = `${e.clientX}px`;
        hud.stick.style.top = `${e.clientY}px`;
        hud.stick.classList.add("on");
      } else this.lookAt ??= { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0, at: performance.now() };
    }, { signal });
    const drag = (e: PointerEvent) => {
      const l = this.lookAt;
      if (l?.id !== e.pointerId) return;
      this.look.x += (e.clientX - l.x) * 0.0062 * settings.look;
      this.look.y += (e.clientY - l.y) * 0.005 * settings.look;
      l.travel += Math.abs(e.clientX - l.x) + Math.abs(e.clientY - l.y);
      l.x = e.clientX;
      l.y = e.clientY;
    };
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse") {
        if (document.pointerLockElement === canvas || e.buttons) {
          this.look.x += e.movementX * 0.0026 * settings.look;
          this.look.y += e.movementY * 0.0022 * settings.look;
        }
      } else if (this.stick?.id === e.pointerId) {
        let dx = e.clientX - this.stick.x;
        let dy = e.clientY - this.stick.y;
        const d = Math.hypot(dx, dy);
        if (d > STICK_RADIUS) {
          dx *= STICK_RADIUS / d;
          dy *= STICK_RADIUS / d;
        }
        this.stick.dx = dx / STICK_RADIUS;
        this.stick.dy = dy / STICK_RADIUS;
        (hud.stick.firstElementChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
      } else drag(e);
    }, { signal });
    const release = (e: PointerEvent) => {
      if (this.stick?.id === e.pointerId) this.dropStick();
      const l = this.lookAt;
      if (l?.id !== e.pointerId) return;
      if (e.type === "pointerup" && l.travel < 12 && performance.now() - l.at < 260) this.tap = { x: e.clientX, y: e.clientY };
      this.lookAt = null;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });

    /* Buttons keep their pointer, so a thumb may slide off one without letting
       go. Dragging on Shoot also turns the camera: aim and fire with one thumb. */
    hud.on("[data-act]", "pointerdown", (event) => {
      const e = event as PointerEvent;
      const b = e.currentTarget as HTMLElement;
      e.preventDefault();
      if (hud.arranging || !playing()) return;
      b.setPointerCapture(e.pointerId);
      b.classList.add("down");
      const action = b.dataset.act as Action;
      this.queue.push(action);
      if (HELD.has(action)) this.touches.set(e.pointerId, action);
      if (action === "shoot") this.lookAt ??= { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 99, at: 0 };
    }, signal);
    hud.on("[data-act]", "pointermove", (e) => drag(e as PointerEvent), signal);
    /* detail is 0 for keyboard and assistive-technology activation. */
    hud.on("[data-act]", "click", (e) => {
      if ((e as MouseEvent).detail === 0 && playing()) this.queue.push((e.currentTarget as HTMLElement).dataset.act as Action);
    }, signal);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      hud.on("[data-act]", type, (event) => {
        const e = event as PointerEvent;
        (e.currentTarget as HTMLElement).classList.remove("down");
        this.touches.delete(e.pointerId);
        if (this.lookAt?.id === e.pointerId) this.lookAt = null;
      }, signal);
    }
  }

  private readonly playing: () => boolean;
  private readonly onPause: () => void;

  lock() {
    const { canvas } = this.hud;
    if (matchMedia("(pointer: coarse)").matches || document.pointerLockElement === canvas) return;
    /* Embedded frames may refuse; dragging still turns the camera there. */
    void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
  }

  private dropStick() {
    this.stick = null;
    this.hud.stick.classList.remove("on");
    (this.hud.stick.firstElementChild as HTMLElement).style.transform = "";
  }

  reset() {
    this.keys.clear();
    this.touches.clear();
    this.padHeld.clear();
    this.queue.length = 0;
    this.look.x = this.look.y = 0;
    this.lookAt = this.tap = null;
    this.dropStick();
  }

  next() {
    return this.queue.shift();
  }

  held(action: Action) {
    for (const a of this.touches.values()) if (a === action) return true;
    for (const code of this.keys) if (this.settings.keys[code] === action) return true;
    return this.padHeld.has(action);
  }

  /** Gamepads are polled; browsers send no events for them. */
  poll() {
    const pad = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard");
    if (!pad) return void this.padHeld.clear();
    pad.buttons.forEach((b, i) => {
      if (b.pressed === !!this.pad[i]) return;
      this.pad[i] = b.pressed;
      if (i === 9) return void (b.pressed && this.onPause());
      const action = PAD[i];
      if (!action || !this.playing()) return;
      if (b.pressed) this.queue.push(action);
      if (HELD.has(action)) this.padHeld[b.pressed ? "add" : "delete"](action);
    });
    return pad;
  }

  sample(dt: number) {
    const k = this.keys;
    let x = Number(k.has("KeyD")) - Number(k.has("KeyA"));
    let y = Number(k.has("KeyW")) - Number(k.has("KeyS"));
    if (this.stick) {
      x = this.stick.dx;
      y = -this.stick.dy;
    }
    const pad = this.poll();
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
      x = x || dead(pad.axes[0]);
      y = y || -dead(pad.axes[1]);
      this.look.x += dead(pad.axes[2]) * dt * 2.8 * this.settings.look;
      this.look.y += dead(pad.axes[3]) * dt * 1.8 * this.settings.look;
    }
    const d = Math.hypot(x, y);
    const n = d > 1 ? d : 1;
    this.move.x = d < 0.12 ? 0 : x / n;
    this.move.y = d < 0.12 ? 0 : y / n;
    this.look.x += (Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft"))) * dt * 2.4;
    this.look.y += (Number(k.has("ArrowDown")) - Number(k.has("ArrowUp"))) * dt * 1.5;
  }
}
