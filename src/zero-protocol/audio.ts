import type { Vector3 } from "three";

/* Fully synthesised: no audio files to download. Rotors are positioned with
   panner nodes; everything passes one filter so bullet time can muffle it. */

export class Sound {
  muted = false;
  private readonly ctx = new AudioContext();
  private readonly master: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly noise: AudioBuffer;
  private readonly rotors: { panner: PannerNode; rate: AudioParam; pitch: AudioParam; base: number }[] = [];
  private readonly rain: GainNode;
  private nextBeat = 0;
  private step = 0;

  constructor(rotorRates: number[]) {
    const c = this.ctx;
    const limiter = c.createDynamicsCompressor();
    this.master = c.createGain();
    this.master.gain.value = 0.75;
    this.filter = c.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 18000;
    this.filter.connect(this.master).connect(limiter).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.rain = this.loop("bandpass", 5200, 0.4, 0.05);
    for (const rate of rotorRates) this.rotors.push(this.rotor(rate));
  }

  private loop(type: BiquadFilterType, frequency: number, q: number, gain: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.filter);
    src.start();
    return g;
  }

  /** Blade slap is noise chopped at the blade-pass rate; the turbine whines on top. */
  private rotor(base: number) {
    const c = this.ctx;
    const panner = new PannerNode(c, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 16, rolloffFactor: 1.5 });
    panner.connect(this.filter);
    const slap = c.createGain();
    slap.gain.value = 0.35;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const low = c.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 230;
    src.connect(low).connect(slap).connect(panner);
    const lfo = c.createOscillator();
    lfo.type = "sawtooth";
    lfo.frequency.value = base;
    const depth = c.createGain();
    depth.gain.value = -0.7;
    lfo.connect(depth).connect(slap.gain);
    const whine = c.createOscillator();
    whine.type = "sawtooth";
    whine.frequency.value = base * 34;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = base * 68;
    band.Q.value = 5;
    const wg = c.createGain();
    wg.gain.value = 0.05;
    whine.connect(band).connect(wg).connect(panner);
    src.start();
    lfo.start();
    whine.start();
    return { panner, rate: lfo.frequency, pitch: whine.frequency, base };
  }

  resume() {
    void this.ctx.resume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.05);
  }

  /** `intensity` 0..1 brings in the combat pulse. */
  update(position: Vector3, forward: Vector3, craft: { x: number; y: number; z: number }[], timeScale: number, intensity: number, fighting: boolean) {
    const c = this.ctx;
    if (c.state !== "running") return;
    const now = c.currentTime;
    const l = c.listener;
    if (l.positionX) {
      l.positionX.value = position.x;
      l.positionY.value = position.y;
      l.positionZ.value = position.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
    } else {
      l.setPosition(position.x, position.y, position.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
    const slow = 0.45 + 0.55 * timeScale;
    this.rotors.forEach((r, i) => {
      r.panner.positionX.value = craft[i].x;
      r.panner.positionY.value = craft[i].y;
      r.panner.positionZ.value = craft[i].z;
      r.rate.setTargetAtTime(r.base * slow, now, 0.08);
      r.pitch.setTargetAtTime(r.base * 34 * slow, now, 0.08);
    });
    this.filter.frequency.setTargetAtTime(500 + 17500 * timeScale ** 2, now, 0.06);
    this.rain.gain.setTargetAtTime(0.05 * slow, now, 0.1);

    if (!fighting) return void (this.nextBeat = now + 0.2);
    while (this.nextBeat < now + 0.1) {
      const t = Math.max(now, this.nextBeat);
      const s = this.step++ % 16;
      if (s % 4 === 0) this.tone(t, 105, 38, 0.24, 0.3 + intensity * 0.12);
      if (s % 2 === 0 || intensity > 0.4) this.tone(t, [41, 41, 49, 41, 55, 41, 49, 37][(s >> 1) % 8] * 2, 0, 0.13, 0.05 + intensity * 0.05, "sawtooth", 260 + intensity * 900);
      if (intensity > 0.25 && s % 4 === 2) this.hiss(t, 8000, 0.05, 0.05 + intensity * 0.04);
      this.nextBeat += 0.125 / slow;
    }
  }

  private tone(t: number, from: number, to: number, length: number, gain: number, type: OscillatorType = "sine", cutoff = 9000) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + length);
    const f = this.ctx.createBiquadFilter();
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(f).connect(g).connect(this.filter);
    o.start(t);
    o.stop(t + length);
  }

  private hiss(t: number, frequency: number, length: number, gain: number, type: BiquadFilterType = "bandpass", to = frequency) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(frequency, t);
    f.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    s.connect(f).connect(g).connect(this.filter);
    s.start(t, Math.random());
    s.stop(t + length);
  }

  play(name: "swing" | "hit" | "heavy" | "clang" | "glass" | "shot" | "dodge" | "slow" | "land" | "hurt" | "finisher") {
    if (this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;
    switch (name) {
      case "swing": return this.hiss(t, 900, 0.13, 0.16, "bandpass", 2600);
      case "hit": this.hiss(t, 1900, 0.07, 0.5); return this.tone(t, 190, 60, 0.12, 0.5);
      case "heavy": this.hiss(t, 1100, 0.16, 0.7, "lowpass", 200); return this.tone(t, 150, 32, 0.32, 0.8);
      case "clang": this.tone(t, 420, 380, 0.4, 0.14, "square", 2400); this.tone(t, 677, 640, 0.3, 0.08, "square", 4000); return this.hiss(t, 700, 0.2, 0.5, "lowpass");
      case "glass": for (let i = 0; i < 7; i++) this.tone(t + i * 0.035 * Math.random() * 3, 2400 + Math.random() * 4200, 0, 0.12 + Math.random() * 0.25, 0.06, "triangle", 14000); return this.hiss(t, 5200, 0.4, 0.5, "highpass");
      case "shot": this.hiss(t, 3200, 0.16, 0.7, "lowpass", 300); return this.tone(t, 260, 50, 0.1, 0.4);
      case "dodge": this.hiss(t, 260, 0.5, 0.5, "bandpass", 1900); return this.hiss(t + 0.05, 2600, 0.34, 0.14, "bandpass", 700);
      case "slow": return this.tone(t, 320, 40, 0.8, 0.35);
      case "land": return this.tone(t, 110, 34, 0.25, 0.7);
      case "hurt": this.tone(t, 120, 50, 0.2, 0.6); return this.hiss(t, 500, 0.12, 0.5, "lowpass");
      case "finisher": this.tone(t, 80, 26, 1.1, 0.9); return this.hiss(t, 2600, 0.9, 0.5, "lowpass", 80);
    }
  }

  thunder(delay: number) {
    if (this.ctx.state !== "running") return;
    this.hiss(this.ctx.currentTime + delay, 420, 2, 0.6, "lowpass", 45);
  }

  dispose() {
    void this.ctx.close();
  }
}
