import type { Hud } from "./hud";

export type Action = "attack" | "heavy" | "dodge" | "focus";

const KEYS: Record<string, Action> = { KeyJ: "attack", KeyK: "heavy", Space: "dodge", KeyF: "focus", ShiftLeft: "focus", ShiftRight: "focus" };
const STICK_RADIUS = 48;

/** Keyboard, mouse and touch reduced to one move vector, a look delta and a queue. */
export class Input {
  /** x is right, y is forward; length at most 1. */
  readonly move = { x: 0, y: 0 };
  readonly look = { x: 0, y: 0 };
  private readonly keys = new Set<string>();
  private readonly queue: Action[] = [];
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private lookId: number | null = null;

  constructor(private readonly hud: Hud, signal: AbortSignal, onPause: () => void, playing: () => boolean) {
    const { canvas } = hud;
    addEventListener("keydown", (e) => {
      if (e.code === "Escape" || e.code === "KeyP") return void (e.repeat || onPause());
      if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
      /* Leave Space to a focused button so the interface stays operable. */
      if (e.target instanceof HTMLButtonElement && (e.code === "Space" || e.code === "Enter")) return;
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if (!e.repeat && KEYS[e.code]) this.queue.push(KEYS[e.code]);
      this.keys.add(e.code);
    }, { signal });
    addEventListener("keyup", (e) => this.keys.delete(e.code), { signal });
    addEventListener("blur", () => this.reset(), { signal });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });

    canvas.addEventListener("pointerdown", (e) => {
      if (!playing()) return;
      if (e.pointerType === "mouse") {
        this.lock();
        if (e.button === 0) this.queue.push("attack");
        if (e.button === 2) this.queue.push("heavy");
        return;
      }
      e.preventDefault();
      hud.touch();
      canvas.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth * 0.45 && !this.stick) {
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        hud.stick.style.left = `${e.clientX}px`;
        hud.stick.style.top = `${e.clientY}px`;
        hud.stick.classList.add("on");
      } else if (this.lookId === null) {
        this.lookId = e.pointerId;
        lastX = e.clientX;
        lastY = e.clientY;
      }
    }, { signal });
    let lastX = 0;
    let lastY = 0;
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse") {
        if (document.pointerLockElement === canvas || e.buttons) {
          this.look.x += e.movementX * 0.0026;
          this.look.y += e.movementY * 0.0022;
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
      } else if (this.lookId === e.pointerId) {
        this.look.x += (e.clientX - lastX) * 0.0062;
        this.look.y += (e.clientY - lastY) * 0.005;
        lastX = e.clientX;
        lastY = e.clientY;
      }
    }, { signal });
    const release = (e: PointerEvent) => {
      if (this.stick?.id === e.pointerId) this.dropStick();
      if (this.lookId === e.pointerId) this.lookId = null;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });

    hud.on("[data-act]", "pointerdown", (e) => {
      e.preventDefault();
      const b = e.currentTarget as HTMLElement;
      b.classList.add("down");
      this.queue.push(b.dataset.act as Action);
    }, signal);
    /* detail is 0 for keyboard and assistive-technology activation. */
    hud.on("[data-act]", "click", (e) => {
      if ((e as MouseEvent).detail === 0) this.queue.push((e.currentTarget as HTMLElement).dataset.act as Action);
    }, signal);
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
      hud.on("[data-act]", type, (e) => (e.currentTarget as HTMLElement).classList.remove("down"), signal);
    }
  }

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
    this.queue.length = 0;
    this.look.x = this.look.y = 0;
    this.lookId = null;
    this.dropStick();
  }

  next() {
    return this.queue.shift();
  }

  sample(dt: number) {
    const k = this.keys;
    let x = Number(k.has("KeyD")) - Number(k.has("KeyA"));
    let y = Number(k.has("KeyW")) - Number(k.has("KeyS"));
    if (this.stick) {
      x = this.stick.dx;
      y = -this.stick.dy;
    }
    const d = Math.hypot(x, y);
    const n = d > 1 ? d : 1;
    this.move.x = d < 0.12 ? 0 : x / n;
    this.move.y = d < 0.12 ? 0 : y / n;
    this.look.x += (Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft"))) * dt * 2.4;
    this.look.y += (Number(k.has("ArrowDown")) - Number(k.has("ArrowUp"))) * dt * 1.5;
  }
}
