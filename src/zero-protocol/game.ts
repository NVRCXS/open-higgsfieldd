import * as THREE from "three";
import type { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";

import { circleBox, firstHit, GLASS_BREAK_SPEED, ROOF_HALF, segmentBox, STATICS } from "./arena";
import type { Contact } from "./arena";
import { Sound } from "./audio";
import { HANDOVER, INTRO_LENGTH, LINES, sampleIntro } from "./cinematic";
import { City, createWeather } from "./city";
import { Effects } from "./effects";
import { CLIPS, Fighter } from "./fighter";
import type { ClipName, Role } from "./fighter";
import { ALPHA_FLIGHT, BRAVO_FLIGHT } from "./flight";
import { Helicopter } from "./helicopter";
import { Hud } from "./hud";
import { Input } from "./input";
import type { Action } from "./input";
import { angleTo, box, clamp01, damp, glowLevel, glowSprite, radialTexture, smooth } from "./parts";
import { Rooftop } from "./rooftop";
import type { Prop } from "./rooftop";

type EnemyRole = Exclude<Role, "operative">;
type EnemyState = "idle" | "drop" | "move" | "windup" | "recover" | "stagger" | "knocked" | "down" | "getup" | "dead" | "gone";

interface Enemy {
  body: Fighter;
  role: EnemyRole;
  state: EnemyState;
  t: number;
  hp: number;
  vx: number;
  vy: number;
  vz: number;
  cooldown: number;
  orbit: number;
  /** Obstacles already bounced off during this knockdown. */
  bounced: boolean;
  lastX: number;
  lastZ: number;
  mark: THREE.Sprite;
  laser: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

interface Move {
  clip: ClipName;
  hitAt: number;
  /** Fraction of the clip after which the next input may take over. */
  cancel: number;
  damage: number;
  knock: number;
  lift: number;
  reach: number;
  heavy?: boolean;
}

const CHAIN: Move[] = [
  { clip: "jab", hitAt: 0.09, cancel: 0.16, damage: 9, knock: 2.2, lift: 0, reach: 1.9 },
  { clip: "cross", hitAt: 0.11, cancel: 0.2, damage: 11, knock: 2.6, lift: 0, reach: 1.9 },
  { clip: "kick", hitAt: 0.18, cancel: 0.3, damage: 14, knock: 3.6, lift: 0, reach: 2.2 },
  { clip: "launcher", hitAt: 0.2, cancel: 0.4, damage: 20, knock: 8.5, lift: 5, reach: 2, heavy: true },
];
const HEAVY: Move = { clip: "heavy", hitAt: 0.31, cancel: 0.55, damage: 30, knock: 13, lift: 3.4, reach: 2.4, heavy: true };
const FINISHER: Move = { clip: "finisher", hitAt: 0.36, cancel: 0.85, damage: 45, knock: 15, lift: 5, reach: 5.5, heavy: true };

const STATS: Record<EnemyRole, { hp: number; speed: number; damage: number; windup: number; scale: number }> = {
  agent: { hp: 48, speed: 3.9, damage: 9, windup: 0.55, scale: 1 },
  gunman: { hp: 36, speed: 3.1, damage: 12, windup: 1.05, scale: 0.99 },
  enforcer: { hp: 110, speed: 3, damage: 18, windup: 0.8, scale: 1.16 },
};

const WAVES: EnemyRole[][] = [
  ["agent", "agent", "agent", "agent", "gunman"],
  ["agent", "agent", "agent", "enforcer", "gunman", "gunman"],
  ["agent", "agent", "agent", "agent", "enforcer", "enforcer", "gunman", "gunman"],
];
const POOL: EnemyRole[] = WAVES[2];
/** Where wave one stands for its introduction. */
const LINEUP: [number, number][] = [[0, -5], [-2.2, -6], [2.2, -6], [-4.3, -7.6], [4.3, -7.6]];

const COMBO_WINDOW = 3;
const BULLETS = 12;
const PLAYER_START = { x: 0, z: 14, yaw: Math.PI };

const HIT = 0xffe2b0;
const SPARK = 0xffa648;
const MINT = 0x6dffd0;

export class Game {
  readonly helicopters: [Helicopter, Helicopter];
  /** Set false to drive frames by hand through `frame`, as the tests do. */
  auto = true;

  private readonly hud: Hud;
  private readonly input: Input;
  private sound: Sound | null = null;
  private readonly abort = new AbortController();
  private readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.15, 1700);
  private readonly weather = createWeather();
  private readonly city: City;
  private readonly roof: Rooftop;
  private readonly fx: Effects;
  private readonly storm = new THREE.DirectionalLight(0xbfdcff, 0);
  private readonly player = new Fighter("operative", 1.02);
  private readonly enemies: Enemy[] = [];
  private readonly bullets: { mesh: THREE.Mesh; vx: number; vz: number; life: number; near: boolean }[] = [];
  private readonly mobile = matchMedia("(pointer: coarse)").matches;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  private state: "title" | "intro" | "play" | "paused" | "won" | "lost" = "title";
  private resumeTo: "intro" | "play" = "play";
  private raf = 0;
  private last = 0;
  private frameCount = 0;
  private slowFrames = 0;
  private pixelRatio = 1;
  private introTime = 0;
  private introLine = 0;
  private wave = 0;
  private waveGap = 0;

  /* player */
  private hp = 100;
  private focus = 50;
  private bulletTime = false;
  private pvx = 0;
  private pvz = 0;
  private move: Move | null = null;
  private moveTime = 0;
  private struck = false;
  private target: Enemy | null = null;
  private chain = 0;
  private chainTimer = 0;
  private buffered: Action | null = null;
  private bufferTime = 0;
  private dodge = 0;
  private dodgeX = 0;
  private dodgeZ = 0;
  private hurtLock = 0;
  private combo = 0;
  private comboTimer = 0;
  /** Tens of the current combo already cashed in as finishers. */
  private spent = 0;
  private best = 0;
  private hurt = 0;

  /* time and camera */
  private timeScale = 1;
  private slowFor = 0;
  private slowTo = 1;
  private hitStop = 0;
  private camYaw = Math.PI;
  private camPitch = 0.2;
  private lookIdle = 9;
  private drama = 0;
  private cine = 0;
  private cineSide = 1;
  private shake = 0;
  private boom = 5;
  private readonly focusPoint = new THREE.Vector3(0, 1.4, 14);
  private flash = 0;
  private nextBolt = 7;
  private gust = 0.3;

  constructor(host: HTMLElement) {
    this.hud = new Hud(host);
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.hud.canvas, antialias: true, powerPreference: "high-performance" });
    } catch (error) {
      this.hud.dispose();
      throw error;
    }
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.pixelRatio = Math.min(devicePixelRatio, this.mobile ? 1.75 : 2);

    glowLevel.value = this.mobile ? 0.4 : 1;
    this.city = new City(this.weather);
    this.roof = new Rooftop(this.weather, !this.mobile, Math.min(8, r.capabilities.getMaxAnisotropy()));
    this.fx = new Effects(this.weather, this.mobile ? 1300 : 3000);
    this.scene.fog = new THREE.FogExp2(this.weather.uFog.value, 0.0075);

    /* Bake the skyline once into the environment map that every wet surface
       reflects: no planar mirror pass is needed at run time. */
    const bake = new THREE.Scene();
    bake.add(this.city.group);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(bake, 0, 1, 1600, { size: 256, position: new THREE.Vector3(0, 3, 0) }).texture;
    this.scene.environmentIntensity = 1.6;
    pmrem.dispose();

    /* Cheap unshadowed fill and rims; only the two lamps cast shadows. */
    const rimGreen = new THREE.DirectionalLight(0x7dffc9, 1.5);
    rimGreen.position.set(-8, 5, -6);
    const rimWarm = new THREE.DirectionalLight(0xffb070, 0.75);
    rimWarm.position.set(9, 4, 5);
    this.storm.position.set(-20, 60, -40);
    this.scene.add(new THREE.HemisphereLight(0x7f9fa6, 0x141a18, 0.9), rimGreen, rimWarm, this.storm);
    this.scene.add(this.city.group, this.roof.group, this.fx.group, this.player.root);

    const shadowSize = this.mobile ? 512 : 1024;
    this.helicopters = [
      new Helicopter(this.scene, {
        name: "ALPHA", flight: ALPHA_FLIGHT, startAngle: -1.9, accent: 0x35ffc0, lightColor: 0xdff2ff, rotorSpeed: 27,
        sweep: { phase: 0, rx: 0.31, rz: 0.23 }, shadowSize,
      }),
      new Helicopter(this.scene, {
        name: "BRAVO", flight: BRAVO_FLIGHT, startAngle: 2.4, accent: 0xff4a32, lightColor: 0xffe3bd, rotorSpeed: 23,
        sweep: { phase: 40, rx: 0.19, rz: 0.37 }, shadowSize,
      }),
    ];

    const dot = radialTexture([[0, "#fff"], [0.3, "rgba(255,255,255,.7)"], [1, "transparent"]]);
    const laserGeometry = new THREE.BoxGeometry(0.018, 0.018, 1).translate(0, 0, 0.5);
    for (const role of POOL) {
      const body = new Fighter(role, STATS[role].scale);
      const mark = glowSprite(dot, 0xff3a20, 0.55);
      mark.material.depthTest = false;
      const laser = new THREE.Mesh(
        laserGeometry,
        new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      );
      mark.visible = laser.visible = false;
      this.scene.add(body.root, mark, laser);
      this.enemies.push({ body, role, state: "gone", t: 0, hp: 0, vx: 0, vy: 0, vz: 0, cooldown: 0, orbit: 1, bounced: false, lastX: 0, lastZ: 0, mark, laser });
    }
    const tracer = new THREE.MeshBasicMaterial({ color: 0xffd9a0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    for (let i = 0; i < BULLETS; i++) {
      const mesh = new THREE.Mesh(box(0.05, 0.05, 1.1), tracer);
      mesh.visible = false;
      this.scene.add(mesh);
      this.bullets.push({ mesh, vx: 0, vz: 0, life: 0, near: false });
    }

    const { signal } = this.abort;
    this.input = new Input(this.hud, signal, () => this.togglePause(), () => this.state === "play" || this.state === "intro");
    this.hud.on("[data-ui]", "click", (e) => this.ui((e.currentTarget as HTMLElement).dataset.ui!), signal);
    addEventListener("resize", () => this.resize(), { signal });
    document.addEventListener("visibilitychange", () => document.hidden && this.pause(), { signal });
    document.addEventListener("pointerlockchange", () => {
      if (!document.pointerLockElement && this.state === "play") this.pause();
    }, { signal });
    this.hud.canvas.addEventListener("webglcontextlost", () => this.pause(), { signal });

    if (this.mobile) this.hud.touch();
    this.reset();
    this.hud.state("title");
    this.hud.panel("Zero Protocol", "Three waves of agents hold the roof of Kairos Tower. Land ten hits without a break to unleash a finisher.", "Start mission");
    this.resize();
    if (!this.mobile) void this.enableBloom();
    this.raf = requestAnimationFrame(this.loop);
  }

  /* ---------- lifecycle ---------- */

  private async enableBloom() {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import("three/examples/jsm/postprocessing/EffectComposer.js"),
      import("three/examples/jsm/postprocessing/RenderPass.js"),
      import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
      import("three/examples/jsm/postprocessing/OutputPass.js"),
    ]);
    if (this.abort.signal.aborted) return;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.4, 0.85));
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  private resize() {
    const w = this.hud.canvas.clientWidth || innerWidth;
    const h = this.hud.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.pixelRatio);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private ui(name: string) {
    if (name === "mute") {
      this.sound?.setMuted(!this.sound.muted);
      this.hud.muted(this.sound?.muted ?? false);
    } else if (name === "pause") this.pause();
    else if (name === "skip") this.introTime = Math.max(this.introTime, INTRO_LENGTH - HANDOVER);
    else if (name === "go") {
      this.sound ??= new Sound([11.5, 9.2]);
      this.sound.resume();
      if (this.state === "title") {
        this.state = "intro";
        this.hud.state("intro");
        for (const h of this.helicopters) h.rewind();
      } else if (this.state === "paused") {
        this.state = this.resumeTo;
        this.hud.state(this.state);
      } else {
        this.reset();
        this.beginPlay();
      }
      this.input.reset();
      this.hud.canvas.focus({ preventScroll: true });
      if (this.state === "play") this.input.lock();
    }
  }

  private togglePause() {
    if (this.state === "paused") this.ui("go");
    else this.pause();
  }

  private pause() {
    if (this.state !== "play" && this.state !== "intro") return;
    this.resumeTo = this.state;
    this.state = "paused";
    this.input.reset();
    this.hud.state("paused");
    this.hud.panel("Paused", "The helicopters are holding their orbit.", "Resume");
    document.exitPointerLock?.();
  }

  private reset() {
    Object.assign(this, {
      hp: 100, focus: 50, bulletTime: false, pvx: 0, pvz: 0, move: null, chain: 0, chainTimer: 0, buffered: null, dodge: 0, hurtLock: 0,
      combo: 0, comboTimer: 0, best: 0, hurt: 0, slowFor: 0, hitStop: 0, cine: 0, drama: 0, wave: 0, waveGap: 0,
      camYaw: Math.PI, camPitch: 0.2, target: null,
    });
    Object.assign(this.player, { x: PLAYER_START.x, y: 0, z: PLAYER_START.z, yaw: PLAYER_START.yaw, tip: 0, spin: 0, stance: 0 });
    this.player.play(null);
    this.roof.resetGlass();
    for (const b of this.bullets) b.life = 0;
    for (const e of this.enemies) this.retire(e);
    WAVES[0].forEach((role, i) => {
      const e = this.enemies.find((n) => n.role === role && n.state === "gone")!;
      this.spawn(e, LINEUP[i][0], LINEUP[i][1], 0);
      e.state = "idle";
      e.body.stance = 0;
    });
  }

  private retire(e: Enemy) {
    e.state = "gone";
    e.body.root.visible = e.mark.visible = e.laser.visible = false;
  }

  private spawn(e: Enemy, x: number, z: number, y: number) {
    Object.assign(e.body, { x, y, z, tip: 0, spin: 0, stance: 1, flash: 0, yaw: Math.atan2(this.player.x - x, this.player.z - z) });
    Object.assign(e, { hp: STATS[e.role].hp, t: 0, vx: 0, vy: 0, vz: 0, lastX: x, lastZ: z, bounced: false, cooldown: 0.6 + Math.random() * 1.6, orbit: Math.random() > 0.5 ? 1 : -1 });
    e.state = y > 0 ? "drop" : "move";
    e.body.root.visible = true;
    e.body.play(y > 0 ? "drop" : null);
  }

  private beginPlay() {
    this.state = "play";
    this.hud.state("play");
    this.player.stance = 1;
    for (const e of this.enemies) {
      if (e.state !== "idle") continue;
      e.state = "move";
      e.body.stance = 1;
    }
    this.hud.line(this.mobile ? "Left thumb moves. Right thumb looks." : "Break the line.");
  }

  private nextWave() {
    this.wave++;
    this.hp = Math.min(100, this.hp + 40);
    for (const e of this.enemies) if (e.state === "dead") this.retire(e);
    const used = new Set<Enemy>();
    WAVES[this.wave].forEach((role, i) => {
      const e = this.enemies.find((n) => n.role === role && !used.has(n));
      if (!e) return;
      used.add(e);
      const a = (i / WAVES[this.wave].length) * Math.PI * 2 + 0.4;
      this.spawn(e, Math.cos(a) * 7.5, -4 + Math.sin(a) * 7.5, 16 + i * 5);
    });
    this.hud.line(this.wave === 2 ? "Final wave. Enforcers inbound." : "Reinforcements dropping in.");
  }

  private finish(won: boolean) {
    this.state = won ? "won" : "lost";
    this.bulletTime = false;
    document.exitPointerLock?.();
    this.hud.state("over");
    this.hud.panel(won ? "Roof secured" : "Protocol failed", won ? `All three waves are down. Best combo: ${this.best} hits.` : `You fell in wave ${this.wave + 1}. Best combo: ${this.best} hits.`, "Run it again");
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.sound?.dispose();
    this.player.dispose();
    for (const e of this.enemies) e.body.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.hud.dispose();
  }

  /* ---------- frame ---------- */

  private readonly loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    if (!this.auto) return;
    this.adapt(elapsed);
    this.frame(Math.min(0.05, Math.max(0, elapsed)));
  };

  /** Trades resolution for frame rate when the device cannot hold 45 fps. */
  private adapt(elapsed: number) {
    if (this.state !== "play" || elapsed > 0.25) return;
    this.slowFrames = Math.max(0, this.slowFrames + (elapsed > 1 / 45 ? 1 : -0.5));
    if (this.slowFrames > 40 && this.pixelRatio > 0.85) {
      this.pixelRatio = Math.max(0.85, this.pixelRatio * 0.85);
      this.slowFrames = 0;
      this.resize();
    }
  }

  frame(realDt: number) {
    if (this.state === "paused") return;
    this.frameCount++;
    this.stepTime(realDt);
    const dt = realDt * this.timeScale;
    this.weather.uTime.value += dt;
    this.stepWeather(dt);

    if (this.state === "intro") {
      this.introTime += realDt;
      while (this.introLine < LINES.length && LINES[this.introLine][0] <= this.introTime) {
        if (LINES[this.introLine][0] > this.introTime - 1) this.hud.line(LINES[this.introLine][1], 3);
        this.introLine++;
      }
      /* Control returns before the camera has finished settling. */
      if (this.introTime >= INTRO_LENGTH - HANDOVER) this.beginPlay();
    } else if (this.introTime < INTRO_LENGTH && this.state === "play") this.introTime += realDt;

    this.input.sample(realDt);
    this.stepPlayer(dt, realDt);
    for (const e of this.enemies) if (e.state !== "gone") this.stepEnemy(e, dt);
    this.stepBullets(dt);
    this.stepProps(dt);
    if (this.state === "play") this.stepWave(dt);

    this.stepCamera(realDt);
    const spot = tmp.set(this.player.x, 0, this.player.z);
    this.helicopters.forEach((h, i) => {
      const interest = this.state === "title" || this.state === "intro" ? smooth(12, 17, this.introTime) * 0.8 : 0.45 + 0.3 * Math.sin(this.weather.uTime.value * 0.21 + i * 2.6);
      h.update(dt, realDt, spot, clamp01(Math.max(interest, this.drama)), this.camera.position);
      /* Phones refresh one shadow map per frame, alternating between lamps. */
      h.spot.shadow.needsUpdate = !this.mobile || (this.frameCount + i) % 2 === 0;
    });
    this.roof.update(dt, this.weather.uTime.value);
    this.fx.update(dt, spot, this.gust, this.timeScale);
    this.city.update(this.camera, this.flash);

    this.camera.getWorldDirection(tmp2);
    const fighting = this.state === "play";
    this.sound?.update(this.camera.position, tmp2, this.helicopters.map((h) => h.root.position), this.timeScale, clamp01(this.combo / 25), fighting);
    const left = this.enemies.filter((e) => e.state !== "gone" && e.state !== "dead").length;
    this.hud.update(this.hp, this.focus, this.combo, this.finisherReady(), clamp01(this.comboTimer / COMBO_WINDOW), `Wave ${this.wave + 1} of 3, ${left} left`, clamp01((1 - this.timeScale) * 1.3), this.hurt);

    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private stepTime(realDt: number) {
    this.slowFor = Math.max(0, this.slowFor - realDt);
    this.hitStop = Math.max(0, this.hitStop - realDt);
    let goal = this.slowFor > 0 ? this.slowTo : 1;
    if (this.bulletTime) {
      this.focus = Math.max(0, this.focus - realDt * 20);
      if (this.focus <= 0) this.bulletTime = false;
      goal = Math.min(goal, 0.24);
    }
    if (this.state === "lost") goal = 0.35;
    this.timeScale += (goal - this.timeScale) * damp(goal < this.timeScale ? 16 : 4.5, realDt);
    if (this.hitStop > 0) this.timeScale = 0.04;
    this.hurt = Math.max(this.hp < 30 && this.state === "play" ? 0.3 : 0, this.hurt - realDt * 1.8);
  }

  private slow(to: number, seconds: number) {
    this.slowTo = to;
    this.slowFor = seconds;
  }

  private stepWeather(dt: number) {
    const t = this.weather.uTime.value;
    this.gust = 0.35 + 0.35 * Math.sin(t * 0.4) + 0.3 * Math.sin(t * 1.13);
    this.nextBolt -= dt * (1 + this.drama * 1.5);
    if (this.nextBolt <= 0) {
      this.nextBolt = 8 + Math.random() * 11;
      this.city.strike(this.camYaw * -1 + Math.PI / 2 + (Math.random() - 0.5) * 1.6);
      this.flash = 1;
      this.sound?.thunder(0.7 + Math.random() * 1.2);
    }
    this.flash = Math.max(0, this.flash - dt * 2.4);
    /* Reduced motion gets a single soft swell instead of a flicker. */
    const flicker = this.calm ? this.flash * 0.25 : this.flash * (0.75 + 0.25 * Math.sin(this.flash * 26));
    this.weather.uFlash.value = flicker;
    this.storm.intensity = flicker * 3.2;
  }

  private stepWave(dt: number) {
    if (this.enemies.some((e) => e.state !== "gone" && e.state !== "dead")) return;
    this.waveGap += dt;
    if (this.waveGap < 2.2) return;
    this.waveGap = 0;
    if (this.wave < WAVES.length - 1) this.nextWave();
    else this.finish(true);
  }

  /* ---------- player ---------- */

  private stepPlayer(gameDt: number, realDt: number) {
    const p = this.player;
    /* You move faster than the world while focused, but not at full speed. */
    const dt = this.bulletTime && this.hitStop <= 0 ? Math.max(gameDt, realDt * 0.62) : gameDt;
    if (this.state === "lost") {
      p.tip += (-Math.PI / 2 - p.tip) * damp(7, dt);
      return p.animate(dt, 0, 0, this.gust);
    }
    const playing = this.state === "play";
    let action = this.input.next();
    while (action === "focus") {
      if (playing) this.toggleFocus();
      action = this.input.next();
    }
    if (playing && action) {
      this.buffered = action;
      this.bufferTime = 0.35;
    }
    this.bufferTime -= realDt;
    if (this.bufferTime <= 0) this.buffered = null;
    this.chainTimer -= dt;
    this.hurtLock = Math.max(0, this.hurtLock - dt);
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;
    if (this.combo === 0) this.spent = 0;

    const m = this.input.move;
    const sin = Math.sin(this.camYaw);
    const cos = Math.cos(this.camYaw);
    const wx = playing ? sin * m.y - cos * m.x : 0;
    const wz = playing ? cos * m.y + sin * m.x : 0;
    const wish = Math.hypot(wx, wz);

    if (this.move) {
      this.moveTime += dt;
      if (this.moveTime > this.move.cancel && this.buffered) this.act(this.buffered, wx, wz, wish);
      else if (this.moveTime >= CLIPS[this.move.clip].length) this.move = null;
    } else if (this.buffered && this.dodge <= 0 && this.hurtLock <= 0) this.act(this.buffered, wx, wz, wish);

    if (this.dodge > 0) {
      this.dodge -= dt;
      const v = 11.5 * smooth(0, 0.25, this.dodge) + 2;
      this.pvx = this.dodgeX * v;
      this.pvz = this.dodgeZ * v;
    } else if (this.move) {
      this.stepMove(this.move, dt);
    } else {
      const speed = this.hurtLock > 0 ? 0 : 6.4;
      const k = damp(11, dt);
      this.pvx += (wx * speed - this.pvx) * k;
      this.pvz += (wz * speed - this.pvz) * k;
      if (wish > 0.1 && this.hurtLock <= 0) p.yaw += angleTo(p.yaw, Math.atan2(wx, wz)) * damp(13, dt);
      else if (playing) {
        const near = this.pick(0, 0, 7);
        if (near) p.yaw += angleTo(p.yaw, Math.atan2(near.body.x - p.x, near.body.z - p.z)) * damp(5, dt);
      }
      p.spin += angleTo(p.spin, 0) * damp(16, dt);
    }

    p.x += this.pvx * dt;
    p.z += this.pvz * dt;
    this.collide(p, 0.36);
    const edge = ROOF_HALF - 0.85;
    p.x = Math.max(-edge, Math.min(edge, p.x));
    p.z = Math.max(-edge, Math.min(edge, p.z));

    const fs = Math.sin(p.yaw);
    const fc = Math.cos(p.yaw);
    p.animate(dt, this.pvx * fs + this.pvz * fc, this.pvx * fc - this.pvz * fs, this.gust);
  }

  private toggleFocus() {
    if (this.bulletTime) this.bulletTime = false;
    else if (this.focus > 12) {
      this.bulletTime = true;
      this.sound?.play("slow");
    }
  }

  /** Best enemy to engage: close, and in the direction being pushed. */
  private pick(wx: number, wz: number, range: number) {
    const p = this.player;
    let best: Enemy | null = null;
    let score = Infinity;
    for (const e of this.enemies) {
      if (!this.hittable(e) || e.state === "drop") continue;
      const dx = e.body.x - p.x;
      const dz = e.body.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      const along = d > 0.01 ? (dx * wx + dz * wz) / d : 0;
      const s = d - along * 5;
      if (s < score) {
        score = s;
        best = e;
      }
    }
    return best;
  }

  private hittable(e: Enemy) {
    return e.state !== "gone" && e.state !== "dead" && e.state !== "down" && e.state !== "idle" && e.body.y < 2.2;
  }

  private act(action: Action, wx: number, wz: number, wish: number) {
    const p = this.player;
    this.buffered = null;
    if (action === "dodge") {
      this.move = null;
      p.spin = 0;
      this.dodge = 0.42;
      const a = wish > 0.1 ? Math.atan2(wx, wz) : p.yaw + Math.PI;
      this.dodgeX = Math.sin(a);
      this.dodgeZ = Math.cos(a);
      if (wish > 0.1) p.yaw = a;
      p.play("dodge");
      this.sound?.play("dodge");
      return;
    }
    let move = HEAVY;
    /* A cleave can jump past ten, so count tens rather than match a number. */
    if (this.finisherReady() && this.pick(wx, wz, 8)) {
      this.spent = this.tens();
      move = FINISHER;
      this.cine = 1.5;
      this.cineSide = Math.random() > 0.5 ? 1 : -1;
      this.slow(0.32, 0.95);
      this.sound?.play("slow");
    } else if (action === "attack") {
      this.chain = this.chainTimer > 0 ? (this.chain + 1) % CHAIN.length : 0;
      move = CHAIN[this.chain];
    }
    this.move = move;
    this.moveTime = 0;
    this.struck = false;
    this.chainTimer = 0.95;
    p.spin = 0;
    this.target = this.pick(wx, wz, move === HEAVY ? 6 : 8);
    if (this.target) p.yaw = Math.atan2(this.target.body.x - p.x, this.target.body.z - p.z);
    else if (wish > 0.1) p.yaw = Math.atan2(wx, wz);
    p.play(move.clip);
    this.sound?.play("swing");
  }

  private tens() {
    return Math.floor((this.combo + 1) / 10);
  }

  private finisherReady() {
    return this.tens() > this.spent;
  }

  private stepMove(move: Move, dt: number) {
    const p = this.player;
    const before = this.moveTime < move.hitAt;
    let v = 0;
    if (before) {
      /* Close the gap so the blow lands exactly at reach. */
      if (this.target) {
        const dx = this.target.body.x - p.x;
        const dz = this.target.body.z - p.z;
        const gap = Math.hypot(dx, dz) - 1.15;
        p.yaw = Math.atan2(dx, dz);
        v = Math.max(0, Math.min(26, gap / Math.max(0.03, move.hitAt - this.moveTime)));
      } else v = 3.5;
    }
    this.pvx = Math.sin(p.yaw) * v;
    this.pvz = Math.cos(p.yaw) * v;
    if (move === FINISHER) p.spin = smooth(0.12, 0.7, this.moveTime) * Math.PI * 4;
    else if (move.clip === "kick") p.spin = smooth(0, 0.34, this.moveTime) * -Math.PI * 2;
    if (move === FINISHER) p.y = Math.sin(clamp01((this.moveTime - 0.1) / 0.6) * Math.PI) * 1.1;
    if (!this.struck && this.moveTime >= move.hitAt) {
      this.struck = true;
      this.strike(move);
    }
    if (this.moveTime + dt >= CLIPS[move.clip].length) p.y = 0;
  }

  private strike(move: Move) {
    const p = this.player;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const wide = move === FINISHER;
    const inArc = (x: number, z: number, extra = 0) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      return d < move.reach + extra && (wide || d < 0.5 || (dx * fx + dz * fz) / d > 0.35);
    };
    let landed = 0;
    for (const e of this.enemies) {
      if (!this.hittable(e) || !inArc(e.body.x, e.body.z)) continue;
      /* Light blows are single-target; heavies cleave. */
      if (!move.heavy && this.target && e !== this.target) continue;
      landed++;
      this.hitEnemy(e, move);
    }
    for (const prop of this.roof.props) {
      if (!inArc(prop.x, prop.z, prop.r)) continue;
      const d = Math.hypot(prop.x - p.x, prop.z - p.z) || 1;
      const k = (move.heavy ? 8 : 4) / prop.mass;
      this.shove(prop, wide ? ((prop.x - p.x) / d) * k : fx * k, wide ? ((prop.z - p.z) / d) * k : fz * k);
      this.impact(tmp.set(prop.x, prop.y + 0.3, prop.z), SPARK, 8);
      this.sound?.play("clang");
    }
    this.roof.panels.forEach((g, i) => {
      if (g.broken || !(move.heavy || wide)) return;
      if (circleBox(p.x + (wide ? 0 : fx * 1.1), p.z + (wide ? 0 : fz * 1.1), wide ? 4 : 0.9, g)) this.breakGlass(i, fx * 5, fz * 5);
    });
    if (wide) {
      this.fx.ring(tmp.set(p.x, 0.06, p.z), 6.5, MINT, 0.6);
      this.fx.ring(tmp.set(p.x, 0.5, p.z), 4.5, 0xffffff, 0.4);
      this.shake = 0.5;
      this.sound?.play("finisher");
    } else if (!landed && move.heavy) {
      const solid = STATICS.some((b) => circleBox(p.x + fx * 1.2, p.z + fz * 1.2, 0.5, b));
      if (solid) {
        this.impact(tmp.set(p.x + fx * 0.9, 1.1, p.z + fz * 0.9), SPARK, 16);
        this.sound?.play("clang");
        this.shake = 0.2;
      }
    }
  }

  private hitEnemy(e: Enemy, move: Move) {
    const p = this.player;
    const b = e.body;
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.combo++;
    this.comboTimer = COMBO_WINDOW;
    this.best = Math.max(this.best, this.combo);
    this.focus = Math.min(100, this.focus + 5);
    e.hp -= move.damage * (1 + Math.min(0.5, this.combo * 0.015));
    b.flash = 1;
    b.yaw = Math.atan2(-dx, -dz);

    const at = tmp.set(b.x - (dx / d) * 0.25, b.y + 1.25 * b.scale, b.z - (dz / d) * 0.25);
    this.impact(at, move.heavy ? SPARK : HIT, move.heavy ? 22 : 11);
    this.fx.ring(at, move.heavy ? 0.85 : 0.5, move.heavy ? 0xffd09a : 0xe8fff6, 0.22, this.camera);
    this.sound?.play(move.heavy ? "heavy" : "hit");
    this.hitStop = Math.max(this.hitStop, move.heavy ? 0.075 : 0.035);
    this.shake = Math.max(this.shake, move.heavy ? 0.28 : 0.1);

    const last = e.hp <= 0 && !this.enemies.some((o) => o !== e && o.hp > 0 && o.state !== "gone" && o.state !== "dead");
    if (last) this.slow(0.2, 1.3);
    else if (this.combo > 10 && move.heavy && move !== FINISHER) this.slow(0.35, 0.35);
    const heavyset = e.role === "enforcer" && e.hp > 0 && !move.heavy;
    if (e.hp <= 0 || move.lift > 0) this.knock(e, (dx / d) * Math.max(6, move.knock), Math.max(2.6, move.lift), (dz / d) * Math.max(6, move.knock));
    else if (!heavyset) {
      e.state = "stagger";
      e.t = 0;
      e.vx = (dx / d) * move.knock;
      e.vz = (dz / d) * move.knock;
      b.play(this.combo % 2 ? "staggerA" : "staggerB");
    }
  }

  private knock(e: Enemy, vx: number, vy: number, vz: number) {
    e.state = "knocked";
    e.t = 0;
    e.bounced = false;
    e.vx = vx;
    e.vy = vy;
    e.vz = vz;
    e.body.play("airborne");
  }

  private impact(at: THREE.Vector3, color: number, count: number) {
    this.fx.burst(at, count, 6, color, 0.11);
    this.fx.burst(at, Math.ceil(count * 0.7), 3.5, 0x8fb5ae, 0.07);
  }

  private damagePlayer(amount: number, fromX: number, fromZ: number) {
    if (this.state !== "play") return;
    const p = this.player;
    if (this.dodge > 0.06) {
      this.focus = Math.min(100, this.focus + 25);
      this.slow(0.22, 0.75);
      this.sound?.play("slow");
      this.hud.line("Perfect dodge", 1);
      return;
    }
    if (this.move === FINISHER) return;
    this.hp = Math.max(0, this.hp - amount);
    this.combo = 0;
    this.hurt = 1;
    this.shake = 0.35;
    this.sound?.play("hurt");
    this.impact(tmp.set(p.x, 1.3, p.z), 0xff5a3a, 8);
    const d = Math.hypot(p.x - fromX, p.z - fromZ) || 1;
    this.pvx = ((p.x - fromX) / d) * 4;
    this.pvz = ((p.z - fromZ) / d) * 4;
    if (this.hp <= 0) return this.finish(false);
    if (!this.move?.heavy) {
      this.move = null;
      p.y = p.spin = 0;
      this.hurtLock = 0.3;
      p.play(Math.random() > 0.5 ? "staggerA" : "staggerB");
    }
  }

  /* ---------- enemies ---------- */

  private stepEnemy(e: Enemy, dt: number) {
    const b = e.body;
    const p = this.player;
    const stats = STATS[e.role];
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const dist = Math.hypot(dx, dz) || 1;
    const intensity = Math.min(3, Math.floor(this.combo / 10));
    e.t += dt;
    e.mark.visible = e.laser.visible = false;
    const face = (rate: number) => (b.yaw += angleTo(b.yaw, Math.atan2(dx, dz)) * damp(rate, dt));
    const friction = (rate: number) => {
      const k = Math.exp(-rate * dt);
      e.vx *= k;
      e.vz *= k;
    };

    switch (e.state) {
      case "idle":
        face(3);
        break;
      case "drop":
        e.vy -= 20 * dt;
        b.y += e.vy * dt;
        if (b.y <= 0) {
          b.y = 0;
          e.vy = 0;
          e.state = "recover";
          e.t = -0.1;
          b.play("land");
          this.fx.ring(tmp.set(b.x, 0.05, b.z), 1.8, 0x9fc9c0, 0.4);
          this.impact(tmp.set(b.x, 0.1, b.z), 0x8fb5ae, 10);
          this.shake = Math.max(this.shake, 0.12);
          this.sound?.play("land");
        }
        break;
      case "move":
        this.steer(e, dt, dx, dz, dist, stats.speed * (1 + intensity * 0.12), intensity);
        break;
      case "windup": {
        const gun = e.role === "gunman";
        face(gun ? (e.t < stats.windup - 0.2 ? 9 : 0) : 7);
        friction(9);
        e.mark.visible = true;
        e.mark.position.set(b.x, b.y + 2.15 * b.scale, b.z);
        e.mark.scale.setScalar(0.35 + clamp01(e.t / stats.windup) * 0.4);
        if (gun) this.aimLaser(e, clamp01(e.t / stats.windup));
        if (e.t >= stats.windup) this.release(e, dist, dx, dz);
        break;
      }
      case "recover":
        friction(8);
        if (e.t > 0.5) e.state = "move";
        break;
      case "stagger":
        friction(6);
        if (e.t > 0.42) {
          e.state = "move";
          e.cooldown = Math.max(e.cooldown, 0.45);
        }
        break;
      case "knocked": {
        e.vy -= 15 * dt;
        b.y += e.vy * dt;
        b.tip += (-Math.PI / 2 - b.tip) * damp(6, dt);
        const over = Math.max(Math.abs(b.x), Math.abs(b.z)) > ROOF_HALF + 0.3;
        if (b.y <= 0 && !over) {
          b.y = 0;
          if (e.vy < -4) {
            e.vy *= -0.25;
            this.impact(tmp.set(b.x, 0.1, b.z), 0x8fb5ae, 10);
            this.sound?.play("land");
          } else e.vy = 0;
          friction(5);
          if (e.t > 0.6 && Math.hypot(e.vx, e.vz) < 1.2) {
            e.state = e.hp > 0 ? "down" : "dead";
            e.t = 0;
            e.vx = e.vz = 0;
            b.play("lying");
          }
        } else if (over) {
          e.hp = 0;
          if (b.y < -45) this.retire(e);
        }
        break;
      }
      case "down":
        if (e.t > 0.9) {
          e.state = "getup";
          e.t = 0;
          b.play("land");
        }
        break;
      case "getup":
        b.tip += (0 - b.tip) * damp(9, dt);
        if (e.t > 0.55) {
          b.tip = 0;
          e.state = "move";
          e.cooldown = 0.8;
        }
        break;
    }
    if (e.state === "gone") return;

    b.x += e.vx * dt;
    b.z += e.vz * dt;
    if (e.state === "knocked") this.crash(e);
    else if (e.state !== "dead" && e.state !== "drop") {
      this.collide(b, 0.38);
      const edge = ROOF_HALF - 0.85;
      b.x = Math.max(-edge, Math.min(edge, b.x));
      b.z = Math.max(-edge, Math.min(edge, b.z));
    }

    /* Animate from ground actually covered, so feet stop when blocked. */
    const vx = dt > 0 ? (b.x - e.lastX) / dt : 0;
    const vz = dt > 0 ? (b.z - e.lastZ) / dt : 0;
    e.lastX = b.x;
    e.lastZ = b.z;
    const fs = Math.sin(b.yaw);
    const fc = Math.cos(b.yaw);
    const walking = e.state === "move";
    b.animate(dt, walking ? vx * fs + vz * fc : 0, walking ? vx * fc - vz * fs : 0, this.gust);
  }

  /** Approach, hold a ring, sidestep, keep apart, and ask to attack. */
  private steer(e: Enemy, dt: number, dx: number, dz: number, dist: number, speed: number, intensity: number) {
    const b = e.body;
    const gun = e.role === "gunman";
    const attacking = this.enemies.filter((o) => o.state === "windup" && (o.role === "gunman") === gun).length;
    e.cooldown -= dt * (1 + intensity * 0.35);
    const ready = e.cooldown <= 0 && this.state === "play" && attacking < (gun ? 1 : 1 + Math.min(2, intensity + (this.wave > 0 ? 1 : 0)));
    const nx = dx / dist;
    const nz = dz / dist;
    const want = gun ? 10 : ready ? 1.35 : 3.7;
    const clear = !gun || firstHit({ x: b.x, y: 1.3, z: b.z }, { x: this.player.x, y: 1.2, z: this.player.z }, STATICS) === null;

    let gx = nx * Math.max(-1, Math.min(1, (dist - want) * 0.9));
    let gz = nz * Math.max(-1, Math.min(1, (dist - want) * 0.9));
    if (!ready || !clear) {
      const side = clear ? 0.45 : 1;
      gx += -nz * e.orbit * side;
      gz += nx * e.orbit * side;
    }
    for (const o of this.enemies) {
      if (o === e || o.state === "gone" || o.state === "dead") continue;
      const ox = b.x - o.body.x;
      const oz = b.z - o.body.z;
      const d = Math.hypot(ox, oz);
      if (d < 1.7 && d > 0.01) {
        gx += (ox / d) * (1.7 - d) * 1.3;
        gz += (oz / d) * (1.7 - d) * 1.3;
      }
    }
    /* Slide around machinery ahead rather than running on the spot. */
    for (const s of STATICS) {
      const c = circleBox(b.x + gx * 1.2, b.z + gz * 1.2, 0.7, s);
      if (!c) continue;
      gx += c.nx * 0.9 - c.nz * e.orbit * 0.9;
      gz += c.nz * 0.9 + c.nx * e.orbit * 0.9;
    }
    if (Math.random() < dt * 0.25) e.orbit *= -1;
    const g = Math.hypot(gx, gz);
    const v = g < 0.15 ? 0 : speed * Math.min(1, g) * (ready || dist > want + 2 ? 1 : 0.55);
    const k = damp(8, dt);
    e.vx += ((g ? gx / g : 0) * v - e.vx) * k;
    e.vz += ((g ? gz / g : 0) * v - e.vz) * k;
    b.yaw += angleTo(b.yaw, Math.atan2(dx, dz)) * damp(8, dt);

    if (ready && clear && (gun ? dist < 19 : dist < 1.75)) {
      e.state = "windup";
      e.t = 0;
      b.play(gun ? "aim" : "windup");
    }
  }

  private aimLaser(e: Enemy, k: number) {
    const b = e.body;
    const from = this.muzzle(e);
    const to = tmp2.set(from.x + Math.sin(b.yaw) * 40, from.y, from.z + Math.cos(b.yaw) * 40);
    const hit = firstHit(from, to, STATICS);
    e.laser.visible = true;
    e.laser.position.copy(from);
    e.laser.rotation.y = b.yaw;
    e.laser.scale.set(1, 1, 40 * (hit ?? 1));
    e.laser.material.opacity = 0.12 + k * k * 0.6;
  }

  private muzzle(e: Enemy) {
    const b = e.body;
    const s = Math.sin(b.yaw);
    const c = Math.cos(b.yaw);
    return tmp.set(b.x + s * 0.85 - c * 0.1, 1.38, b.z + c * 0.85 + s * 0.1);
  }

  private release(e: Enemy, dist: number, dx: number, dz: number) {
    const b = e.body;
    e.state = "recover";
    e.t = 0;
    e.cooldown = (e.role === "gunman" ? 2.6 : 1.5) + Math.random() * 1.6;
    if (e.role === "gunman") {
      b.play("shoot");
      const shot = this.bullets.find((s) => s.life <= 0);
      const from = this.muzzle(e);
      this.fx.burst(from, 10, 5, SPARK, 0.13);
      this.sound?.play("shot");
      if (!shot) return;
      shot.vx = Math.sin(b.yaw) * 34;
      shot.vz = Math.cos(b.yaw) * 34;
      shot.life = 2;
      shot.near = false;
      shot.mesh.position.copy(from);
      shot.mesh.rotation.y = b.yaw;
      return;
    }
    b.play(e.role === "enforcer" ? "heavy" : "cross");
    this.sound?.play("swing");
    e.vx = (dx / dist) * 4;
    e.vz = (dz / dist) * 4;
    if (dist < 2.3 * b.scale) this.damagePlayer(STATS[e.role].damage, b.x, b.z);
  }

  /** A thrown body against the world: machinery, loose props, glass, people. */
  private crash(e: Enemy) {
    const b = e.body;
    const speed = Math.hypot(e.vx, e.vz);
    const bounce = (c: Contact) => {
      b.x += c.nx * c.depth;
      b.z += c.nz * c.depth;
      const into = e.vx * c.nx + e.vz * c.nz;
      if (into >= 0) return;
      e.vx -= c.nx * into * 1.35;
      e.vz -= c.nz * into * 1.35;
      if (into > -3 || e.bounced) return;
      e.bounced = true;
      e.hp -= 16;
      b.flash = 1;
      this.impact(tmp.set(b.x - c.nx * 0.3, b.y + 0.8, b.z - c.nz * 0.3), SPARK, 18);
      this.shake = Math.max(this.shake, 0.25);
      this.sound?.play("clang");
    };
    for (const s of STATICS) {
      if (b.y > s.h) continue;
      const c = circleBox(b.x, b.z, 0.42, s);
      if (c) bounce(c);
    }
    this.roof.panels.forEach((g, i) => {
      if (g.broken || b.y > g.h) return;
      const c = circleBox(b.x, b.z, 0.42, g);
      if (!c) return;
      if (speed > GLASS_BREAK_SPEED) {
        this.breakGlass(i, e.vx, e.vz);
        e.hp -= 12;
      } else bounce(c);
    });
    for (const prop of this.roof.props) {
      const d = Math.hypot(prop.x - b.x, prop.z - b.z);
      if (d > prop.r + 0.4 || b.y > 1.2 || speed < 2) continue;
      this.shove(prop, (e.vx * 0.8) / prop.mass, (e.vz * 0.8) / prop.mass);
      e.vx *= 0.6;
      e.vz *= 0.6;
      this.impact(tmp.set(prop.x, prop.y + 0.3, prop.z), SPARK, 8);
      this.sound?.play("clang");
    }
    if (speed > 6) {
      for (const o of this.enemies) {
        if (o === e || !this.hittable(o) || o.state === "knocked" || o.state === "drop") continue;
        if (Math.hypot(o.body.x - b.x, o.body.z - b.z) > 0.9) continue;
        o.hp -= 10;
        o.body.flash = 1;
        this.knock(o, e.vx * 0.6, 2.5, e.vz * 0.6);
        this.sound?.play("hit");
      }
    }
  }

  /* ---------- world ---------- */

  private collide(b: { x: number; z: number }, r: number) {
    const push = (c: Contact | null) => {
      if (!c) return;
      b.x += c.nx * c.depth;
      b.z += c.nz * c.depth;
    };
    for (const s of STATICS) push(circleBox(b.x, b.z, r, s));
    for (const g of this.roof.panels) if (!g.broken) push(circleBox(b.x, b.z, r, g));
    for (const prop of this.roof.props) {
      const dx = prop.x - b.x;
      const dz = prop.z - b.z;
      const d = Math.hypot(dx, dz) || 0.01;
      const overlap = prop.r + r - d;
      if (overlap <= 0 || prop.y > 1.5 || prop.y < 0) continue;
      /* Walking into something light nudges it; the rest pushes back. */
      const give = 0.6 / prop.mass;
      prop.vx += (dx / d) * overlap * 14 * give;
      prop.vz += (dz / d) * overlap * 14 * give;
      b.x -= (dx / d) * overlap * 0.5;
      b.z -= (dz / d) * overlap * 0.5;
    }
  }

  private breakGlass(i: number, vx: number, vz: number) {
    const g = this.roof.panels[i];
    this.roof.setPanel(i, true);
    this.fx.shatter(g.x, g.z, g.hx, g.hz, g.h, vx * 0.7, vz * 0.7);
    this.sound?.play("glass");
    this.shake = Math.max(this.shake, 0.2);
  }

  private shove(prop: Prop, vx: number, vz: number) {
    prop.vx += vx;
    prop.vz += vz;
    prop.vy += 2.2 / prop.mass;
  }

  private stepProps(dt: number) {
    for (const p of this.roof.props) {
      const rest = p.mesh.userData.rest ?? (p.mesh.userData.rest = p.y);
      if (p.y < -90) continue;
      const v = Math.hypot(p.vx, p.vz);
      const over = Math.max(Math.abs(p.x), Math.abs(p.z)) > ROOF_HALF;
      const grounded = p.y <= rest && !over;
      if (v > 0.02 || !grounded) {
        p.vy -= 18 * dt;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += p.vy * dt;
        if (grounded || (p.y < rest && !over)) {
          p.y = rest;
          p.vy = Math.max(0, -p.vy * 0.3);
          const k = Math.exp(-3.2 * dt);
          p.vx *= k;
          p.vz *= k;
        }
        const wall = (c: Contact | null) => {
          if (!c) return;
          p.x += c.nx * c.depth;
          p.z += c.nz * c.depth;
          const into = p.vx * c.nx + p.vz * c.nz;
          if (into < 0) {
            p.vx -= c.nx * into * 1.5;
            p.vz -= c.nz * into * 1.5;
          }
        };
        if (p.y > -0.5) {
          for (const s of STATICS) wall(circleBox(p.x, p.z, p.r, s));
          this.roof.panels.forEach((g, i) => {
            if (g.broken) return;
            const c = circleBox(p.x, p.z, p.r, g);
            if (c && v > GLASS_BREAK_SPEED) this.breakGlass(i, p.vx, p.vz);
            else wall(c);
          });
        }
        p.spin += v * dt * 0.8;
        p.tilt = Math.min(0.5, v * 0.05);
      } else p.tilt = 0;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.set(p.tilt, p.spin, p.tilt * 0.6);
    }
  }

  private stepBullets(dt: number) {
    const p = this.player;
    for (const s of this.bullets) {
      s.mesh.visible = s.life > 0;
      if (s.life <= 0) continue;
      s.life -= dt;
      const from = tmp.copy(s.mesh.position);
      const to = tmp2.set(from.x + s.vx * dt, from.y, from.z + s.vz * dt);
      const wall = firstHit(from, to, STATICS);
      if (wall !== null) {
        s.life = 0;
        this.impact(from.lerp(to, wall), SPARK, 12);
        this.sound?.play("clang");
        continue;
      }
      const pane = this.roof.panels.findIndex((g) => !g.broken && segmentBox(from, to, g) !== null);
      if (pane >= 0) this.breakGlass(pane, s.vx * 0.15, s.vz * 0.15);
      s.mesh.position.copy(to);
      /* Closest approach of this step's path to the player. */
      const l2 = (to.x - from.x) ** 2 + (to.z - from.z) ** 2 || 1;
      const u = clamp01(((p.x - from.x) * (to.x - from.x) + (p.z - from.z) * (to.z - from.z)) / l2);
      const miss = Math.hypot(from.x + (to.x - from.x) * u - p.x, from.z + (to.z - from.z) * u - p.z);
      if (miss < 0.42 && !s.near) {
        s.near = true;
        const dodged = this.dodge > 0.06;
        this.damagePlayer(STATS.gunman.damage, from.x, from.z);
        if (!dodged) s.life = 0;
      }
    }
  }

  /* ---------- camera ---------- */

  private stepCamera(realDt: number) {
    const p = this.player;
    const look = this.input.look;
    this.lookIdle = look.x || look.y ? 0 : this.lookIdle + realDt;
    this.camYaw -= look.x;
    this.camPitch = Math.max(-0.22, Math.min(1.05, this.camPitch + look.y));
    look.x = look.y = 0;

    this.drama += ((this.state === "play" ? clamp01((this.combo - 6) / 12) : 0) - this.drama) * damp(1.6, realDt);
    this.cine = Math.max(0, this.cine - realDt);
    const cine = smooth(0, 0.45, this.cine) * smooth(1.5, 1.2, this.cine);
    this.shake = Math.max(0, this.shake - realDt * 1.4);

    if (this.lookIdle > 1.1 && this.state === "play") {
      const near = this.pick(0, 0, 14);
      if (near) {
        let goal = Math.atan2(near.body.x - p.x, near.body.z - p.z);
        /* At high combo, lean toward whichever helicopter is nearest to frame. */
        for (const h of this.helicopters) {
          const off = angleTo(goal, Math.atan2(h.root.position.x - p.x, h.root.position.z - p.z));
          if (Math.abs(off) < 0.9) goal += off * 0.6 * this.drama;
        }
        const off = angleTo(this.camYaw, goal);
        /* A dead zone keeps the framing still while the target is on screen. */
        if (Math.abs(off) > 0.5 - this.drama * 0.35) this.camYaw += off * damp(1.1 + this.drama, realDt);
      }
      this.camPitch += ((0.2 - this.drama * 0.2) - this.camPitch) * damp(0.9, realDt);
    }

    const goal = tmp.set(p.x, 1.45 + p.y * 0.5, p.z);
    if (this.target && this.move && this.hittable(this.target)) goal.lerp(tmp2.set(this.target.body.x, 1.35, this.target.body.z), 0.35);
    this.focusPoint.lerp(goal, damp(9, realDt));

    const portrait = this.camera.aspect < 1 ? 1.35 : 1;
    const yaw = this.camYaw + cine * this.cineSide * 1.15;
    const pitch = this.camPitch * (1 - cine) - cine * 0.05;
    const reach = (4.5 - this.drama * 0.8 - cine * 0.7) * portrait;
    const cp = Math.cos(pitch);
    const dirX = -Math.sin(yaw) * cp;
    const dirZ = -Math.cos(yaw) * cp;
    const shoulder = 0.45 * (1 - cine);
    const ox = this.focusPoint.x - Math.cos(yaw) * shoulder;
    const oz = this.focusPoint.z + Math.sin(yaw) * shoulder;
    const oy = this.focusPoint.y + 0.3;
    const wall = firstHit({ x: ox, y: oy, z: oz }, tmp2.set(ox + dirX * (reach + 0.3), oy + Math.sin(pitch) * reach, oz + dirZ * (reach + 0.3)), STATICS);
    const free = wall === null ? reach : Math.max(1.1, wall * (reach + 0.3) - 0.3);
    this.boom += (free - this.boom) * damp(free < this.boom ? 30 : 4, realDt);

    const c = this.camera;
    c.position.set(ox + dirX * this.boom, Math.max(0.35, oy + Math.sin(pitch) * this.boom), oz + dirZ * this.boom);
    lookAt.set(ox, oy - 0.1 + this.drama * 0.35, oz);
    let fov = 58 + this.drama * 9 - cine * 12 + (this.bulletTime ? 5 : 0);

    if (this.introTime < INTRO_LENGTH) {
      const k = smooth(INTRO_LENGTH - HANDOVER, INTRO_LENGTH, this.introTime);
      const drift = this.state === "title" ? this.weather.uTime.value * 0.02 : 0;
      const shot = sampleIntro(this.introTime + Math.min(1.5, drift), introPos, introLook);
      /* The helicopter shot tracks Alpha itself, wherever tuning puts it. */
      introLook.lerp(this.helicopters[0].root.position, smooth(8, 9.8, this.introTime) * smooth(13, 11.2, this.introTime) * 0.7);
      if (this.camera.aspect < 1) introPos.lerp(introLook, -0.35);
      c.position.lerpVectors(introPos, tmp.copy(c.position), k);
      lookAt.lerpVectors(introLook, tmp.copy(lookAt), k);
      fov = shot + (fov - shot) * k;
    }
    c.lookAt(lookAt);
    if (this.shake > 0 && !this.calm) {
      const s = this.shake ** 2 * 0.5;
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
      c.rotateZ((Math.random() - 0.5) * s * 0.2);
    }
    c.fov += (fov - c.fov) * (this.introTime < INTRO_LENGTH ? 1 : damp(6, realDt));
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const introPos = new THREE.Vector3();
const introLook = new THREE.Vector3();
