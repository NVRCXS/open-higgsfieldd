/* Picks how richly to draw by timing real frames. What a browser says about
   its processor is no guide: every iPhone gives the same made-up answer. */

const WINDOW = 1.5;
/** Frames right after a change pay for the change itself. */
const SETTLE = 0.5;
/** Good windows in a row before trying the next rung up. */
const PATIENCE = 5;

/** Rung 0 is the richest. Allocates nothing once built. */
export class Pace {
  rung: number;
  /** The best rung known to keep time, worth remembering for next time. */
  good: number;
  /** Seconds per frame lately. */
  mean: number;
  /** Held by the system, not by us: Low Power Mode allows 30 whatever we cut. */
  capped = false;
  private readonly bins = new Uint32Array(100);
  private readonly failed: Uint8Array;
  private binned = 0;
  private wait = 1;
  private time = 0;
  private frames = 0;
  private missed = 0;
  private wobble = 0;
  private last = 0;
  private steady = 0;
  private doubt = 0;
  private stalls = 0;
  private useless = 0;
  private climbing = false;
  /** How slow it was when we last cut something. */
  private before = 0;

  private readonly rungs: number;
  private readonly target: number;

  constructor(rungs: number, start: number, target: number) {
    this.rungs = rungs;
    this.target = target;
    this.rung = this.good = Math.max(0, Math.min(rungs - 1, start));
    this.mean = target;
    this.failed = new Uint8Array(rungs);
  }

  /** Whether any frames have been timed yet. */
  get known() {
    return this.binned > 0;
  }

  /** The slowest frame in a hundred, in milliseconds. */
  get slowest() {
    let left = this.binned * 0.01;
    for (let i = this.bins.length - 1; i > 0; i--) if ((left -= this.bins[i]) < 0) return i;
    return Math.round(this.mean * 1000);
  }

  /** Takes one frame's length. `calm` is a moment when a change will not be
      felt. True when `rung` has moved. With `fixed`, it only measures. */
  feed(dt: number, calm: boolean, fixed = false): boolean {
    /* One is a hidden tab or a dialog. Several running are a very slow device. */
    this.stalls = dt > 0.25 ? this.stalls + 1 : 0;
    if (this.stalls === 1 || this.stalls === 2) return false;
    dt = Math.min(dt, 0.25);
    if (this.wait > 0) {
      this.wait -= dt;
      this.last = dt;
      return false;
    }
    this.bins[Math.min(99, Math.round(dt * 1000))]++;
    if (++this.binned > 1200) {
      this.binned = 0;
      for (let i = 0; i < 100; i++) this.binned += this.bins[i] >>= 1;
    }
    this.time += dt;
    this.frames++;
    this.wobble += Math.abs(dt - this.last);
    this.last = dt;
    if (dt > this.target * 1.5) this.missed++;
    if (this.time < WINDOW) return false;

    const mean = this.time / this.frames;
    const late = this.missed / this.frames;
    const wobble = this.wobble / this.frames;
    this.mean = mean;
    this.time = this.frames = this.missed = this.wobble = 0;
    if (fixed) return false;
    return this.judge(mean, late, wobble, calm);
  }

  private judge(mean: number, late: number, wobble: number, calm: boolean) {
    const { target } = this;
    if (this.capped) {
      /* Frames came faster again: the cap is off, so start judging anew. */
      if (mean < this.before * 0.8) this.capped = false;
      return false;
    }
    const slow = mean > target * 1.08 || late > 0.1 || wobble > target * 0.4;
    if (!slow) {
      this.doubt = 0;
      this.good = this.rung;
      this.useless = 0;
      this.climbing = false;
      if (++this.steady < PATIENCE || !calm || !this.rung || this.failed[this.rung - 1] > 1) return false;
      this.climbing = true;
      return this.move(this.rung - 1);
    }
    this.steady = 0;
    /* One bad moment is a hitch. Two running, or one dreadful, is the device. */
    if (mean < target * 1.7 && ++this.doubt < 2) return false;
    this.doubt = 0;
    if (this.climbing) {
      this.climbing = false;
      this.failed[this.rung]++;
      return this.move(this.good);
    }
    if (this.rung > this.good) {
      this.useless = mean > this.before * 0.95 ? this.useless + 1 : 0;
      if (this.useless > 1) {
        /* Two cuts bought nothing, so quality is not what holds it back. */
        this.capped = true;
        this.useless = 0;
        this.before = mean;
        return this.move(this.good);
      }
    }
    if (this.rung === this.rungs - 1) {
      this.good = this.rung;
      return false;
    }
    this.before = mean;
    return this.move(this.rung + (mean > target * 1.7 ? 2 : 1));
  }

  private move(to: number) {
    this.rung = Math.max(0, Math.min(this.rungs - 1, to));
    this.wait = SETTLE;
    return true;
  }
}
