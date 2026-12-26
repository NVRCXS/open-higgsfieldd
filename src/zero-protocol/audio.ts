/* Fully synthesised: no audio files to download. Everything passes one filter
   so bullet time can muffle it. */

export class Sound {
  muted = false;
  private readonly ctx = new AudioContext();
  private readonly master: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly noise: AudioBuffer;
  private readonly music: GainNode;
  private volume = 0.75;
  private readonly rain: GainNode;
  private nextBeat = 0;
  private step = 0;

  constructor() {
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
    this.music = c.createGain();
    this.music.connect(this.filter);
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

  resume() {
    void this.ctx.resume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** Both 0..1. */
  setVolumes(effects: number, music: number) {
    this.volume = effects;
    this.music.gain.value = music / Math.max(0.05, effects);
    this.setMuted(this.muted);
  }

  /** `intensity` 0..1 brings in the combat pulse. */
  update(timeScale: number, intensity: number, fighting: boolean) {
    const c = this.ctx;
    if (c.state !== "running") return;
    const now = c.currentTime;
    const slow = 0.45 + 0.55 * timeScale;
    this.filter.frequency.setTargetAtTime(500 + 17500 * timeScale ** 2, now, 0.06);
    this.rain.gain.setTargetAtTime(0.05 * slow, now, 0.1);

    if (!fighting) return void (this.nextBeat = now + 0.2);
    while (this.nextBeat < now + 0.1) {
      const t = Math.max(now, this.nextBeat);
      const s = this.step++ % 16;
      if (s % 4 === 0) this.tone(t, 105, 38, 0.24, 0.3 + intensity * 0.12, "sine", 9000, this.music);
      if (s % 2 === 0 || intensity > 0.4) this.tone(t, [41, 41, 49, 41, 55, 41, 49, 37][(s >> 1) % 8] * 2, 0, 0.13, 0.05 + intensity * 0.05, "sawtooth", 260 + intensity * 900, this.music);
      if (intensity > 0.25 && s % 4 === 2) this.hiss(t, 8000, 0.05, 0.05 + intensity * 0.04);
      this.nextBeat += 0.125 / slow;
    }
  }

  private tone(t: number, from: number, to: number, length: number, gain: number, type: OscillatorType = "sine", cutoff = 9000, out: AudioNode = this.filter) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + length);
    const f = this.ctx.createBiquadFilter();
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(f).connect(g).connect(out);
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

  play(name: "swing" | "hit" | "heavy" | "clang" | "glass" | "shot" | "dodge" | "slow" | "land" | "hurt" | "finisher" | "boom" | "block" | "counter" | "reload" | "ready" | "empty" | "jump" | "unlock") {
    if (this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;
    switch (name) {
      case "swing": return this.hiss(t, 900, 0.13, 0.16, "bandpass", 2600);
      case "hit": this.hiss(t, 1900, 0.07, 0.5); return this.tone(t, 190, 60, 0.12, 0.5);
      case "heavy": this.hiss(t, 1100, 0.16, 0.7, "lowpass", 200); return this.tone(t, 150, 32, 0.32, 0.8);
      case "clang": this.tone(t, 420, 380, 0.4, 0.14, "square", 2400); this.tone(t, 677, 640, 0.3, 0.08, "square", 4000); return this.hiss(t, 700, 0.2, 0.5, "lowpass");
      case "glass": for (let i = 0; i < 7; i++) this.tone(t + i * 0.035 * Math.random() * 3, 2400 + Math.random() * 4200, 0, 0.12 + Math.random() * 0.25, 0.06, "triangle", 14000); return this.hiss(t, 5200, 0.4, 0.5, "highpass");
      case "shot": this.hiss(t, 3200, 0.16, 0.7, "lowpass", 300); return this.tone(t, 260, 50, 0.1, 0.4);
      case "boom": this.hiss(t, 1800, 0.3, 0.9, "lowpass", 140); return this.tone(t, 170, 30, 0.26, 0.7);
      case "block": this.hiss(t, 2600, 0.06, 0.35); return this.tone(t, 300, 170, 0.1, 0.35, "triangle", 1800);
      case "counter": this.tone(t, 1250, 640, 0.35, 0.16, "triangle"); return this.tone(t, 190, 50, 0.3, 0.6);
      case "reload": this.hiss(t, 2400, 0.04, 0.3); return this.hiss(t + 0.22, 1500, 0.05, 0.3);
      case "ready": this.hiss(t, 3000, 0.05, 0.35); return this.tone(t, 900, 500, 0.05, 0.1, "square", 3000);
      case "empty": return this.tone(t, 1400, 900, 0.03, 0.12, "square", 4000);
      case "jump": return this.hiss(t, 420, 0.2, 0.25, "bandpass", 1300);
      case "unlock": for (const [i, f] of [196, 294, 440].entries()) this.tone(t + i * 0.09, f, 0, 0.5, 0.14, "triangle"); return;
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
