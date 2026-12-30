import * as THREE from "three";

import { circleBox, firstHit, GLASS_BREAK_SPEED, ROOF_HALF, STATICS } from "./arena";
import type { Box, Contact } from "./arena";
import { Sound } from "./audio";
import { FOES, loadCast, unpack } from "./cast";
import type { Cast, Source } from "./cast";
import { City, createWeather } from "./city";
import { Contacts } from "./contact";
import { Effects, Ribbon } from "./effects";
import { CLIPS, Fighter } from "./fighter";
import type { ClipName } from "./fighter";
import { ATTACKS, FINISHERS, PHASE_LINES, repertoire, SCENES, STATS, THROWS } from "./foes";
import type { Attack, AttackName, Beat, FinisherScript } from "./foes";
import "./grade";
import { Hud } from "./hud";
import { Input } from "./input";
import type { Action } from "./input";
import { Floodlight } from "./lamps";
import { Lens } from "./lens";
import { COST, MOVES, nextMove, nextPower, POWERS } from "./moves";
import type { Context, Move, MoveName } from "./moves";
import { angleTo, clamp01, damp, glowLevel, glowSprite, radialTexture, smooth } from "./parts";
import { Mirror, reflected } from "./mirror";
import { Pace } from "./pace";
import { Powers } from "./power";
import type { Hue } from "./power";
import { Rooftop } from "./rooftop";
import type { Prop } from "./rooftop";
import { BOSS_NAME, bossPhase, can, chooseFinisher, difficulty, GUARDS, LADDER, ROUNDS, together } from "./rounds";
import type { EnemyRole, FinisherKind } from "./rounds";
import { DEFAULTS, loadProgress, loadRung, loadSettings, PRESETS, RUNGS, saveProgress, saveRung, saveSettings, sceneRatio } from "./settings";
import type { Preset } from "./settings";

type EnemyState =
  | "idle" | "drop" | "move" | "windup" | "attack" | "block" | "dodge" | "recover" | "stagger" | "dazed"
  | "knocked" | "down" | "getup" | "held" | "broken" | "dead" | "gone";

interface Enemy {
  body: Fighter;
  role: EnemyRole;
  state: EnemyState;
  t: number;
  hp: number;
  maxHp: number;
  vx: number;
  vy: number;
  vz: number;
  cooldown: number;
  orbit: number;
  /** Seconds of lightened gravity left, so juggles hang. */
  float: number;
  /** Obstacles already bounced off during this knockdown. */
  bounced: boolean;
  lastX: number;
  lastZ: number;
  /** Guard left before it breaks. */
  poise: number;
  /** Seconds for which a finisher will take. */
  open: number;
  /** Blows taken without an answer. */
  streak: number;
  /** Seconds until it may react again. */
  alert: number;
  attack: Attack;
  /** Hits of the attack already thrown. */
  thrown: number;
  /** Already credited as beaten. */
  counted: boolean;
  phase: number;
  mark: THREE.Sprite;
  bar: THREE.Sprite;
}

/** Escapes. Which one plays depends on the push relative to your opponent. */
interface Dodge {
  clip: ClipName;
  length: number;
  speed: number;
  hop: number;
  flip: number;
  mirrored?: boolean;
}
const DODGES: Record<"back" | "left" | "right" | "flipLeft" | "flipRight" | "forward" | "wall" | "air" | "slide" | "land", Dodge> = {
  back: { clip: "backflip", length: 0.72, speed: 6.5, hop: 0, flip: 0 },
  left: { clip: "aerial", length: 0.44, speed: 7.5, hop: 0, flip: 0 },
  right: { clip: "aerial", length: 0.44, speed: 7.5, hop: 0, flip: 0, mirrored: true },
  forward: { clip: "roll", length: 0.6, speed: 8.5, hop: 0, flip: 0 },
  flipLeft: { clip: "sideFlip", length: 0.6, speed: 6.4, hop: 0, flip: 0 },
  flipRight: { clip: "sideFlip", length: 0.6, speed: 6.4, hop: 0, flip: 0, mirrored: true },
  wall: { clip: "backflip", length: 0.8, speed: 9.5, hop: 1.9, flip: 0 },
  air: { clip: "tuck", length: 0.44, speed: 12, hop: 0.3, flip: 1 },
  /** Out of a sprint: feet first, under the swing, through their legs. */
  slide: { clip: "powerSlide", length: 0.72, speed: 12.5, hop: 0, flip: 0 },
  /** A long fall turned into speed. */
  land: { clip: "roll", length: 0.54, speed: 8, hop: 0, flip: 0 },
};

const LIMBS = ["foreL", "foreR", "shinL", "shinR"] as const;

/** Enough bodies for the busiest round. */
const POOL: EnemyRole[] = [...Array<EnemyRole>(8).fill("warden"), ...Array<EnemyRole>(5).fill("elite"), ...Array<EnemyRole>(4).fill("striker"), "boss"];

const COMBO_WINDOW = 3.2;
const PLAYER_START = { x: 0, z: 13, yaw: Math.PI };

/** What a slide does to a pair of legs. */
const TRIP: Move = { clip: "slide", hits: [0], cancel: 0, damage: 9, knock: 5, lift: 3, reach: 1, heavy: true };

const SPRAY = 0xb7c4ca;
const HIT = 0xffe2b0;
const SPARK = 0xffa648;
const PULSE = 0xffe9cf;

/** A wave on its way across the roof. */
interface Blast {
  fx: ReturnType<Powers["wave"]>;
  hue: Hue;
  great: boolean;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  left: number;
  damage: number;
  /** Yours, or thrown at you. */
  mine: boolean;
  /** Everyone it has already been through, and whether you have met it. */
  through: Set<Enemy>;
  met: boolean;
  trail: number;
}

/** A finisher or a throw in progress. */
interface Execution {
  script: FinisherScript;
  kind: FinisherKind;
  foe: Enemy;
  t: number;
  beat: number;
  gap: number;
  yaw: number;
  /** Where it began, and for a swing how far round it goes. */
  from: number;
  turn: number;
  /** Everyone a running finisher has still to reach, nearest first. */
  queue: Enemy[];
}

export class Game {
  /** Set false to drive frames by hand through `frame`, as the tests do. */
  auto = true;

  private readonly hud: Hud;
  private readonly input: Input;
  private readonly settings = loadSettings();
  private readonly progress = loadProgress();
  private sound: Sound | null = null;
  private readonly abort = new AbortController();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly lens: Lens;
  private readonly mirror: Mirror;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.12, 1700);
  private readonly weather = createWeather();
  private readonly city: City;
  private readonly roof: Rooftop;
  private readonly fx: Effects;
  private readonly powers: Powers;
  private readonly blasts: Blast[] = [];
  /** Seconds of barrier left, of afterimages left, and until the next image. */
  private warding = 0;
  private wardShown: THREE.Mesh | null = null;
  private trailing = 0;
  private nextGhost = 0;
  /** How far the world has gone dark behind a great power. */
  private dim = 0;
  private dimFor = 0;
  private readonly contacts = new Contacts(POOL.length + 1);
  private readonly lamps: Floodlight[];
  private readonly storm = new THREE.DirectionalLight(0xbfdcff, 0);
  private readonly mobile = matchMedia("(pointer: coarse)").matches;
  private readonly player: Fighter;
  private readonly enemies: Enemy[] = [];
  private readonly dot = radialTexture([[0, "#fff"], [0.3, "rgba(255,255,255,.7)"], [1, "transparent"]]);
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  private state: "menu" | "play" | "paused" | "won" | "lost" = "menu";
  private menu: "top" | "combos" | "controls" | "settings" = "top";
  private raf = 0;
  private last = 0;
  private frameCount = 0;
  private preset: Preset = PRESETS.high;
  /** Share of the preset's resolution in use. */
  private scale = 1;
  private deep = false;
  private pace!: Pace;
  private dressed = false;
  private round = 1;
  private hard = difficulty(1);
  private roundGap = 0;
  /** Still to come this round, in order. */
  private waiting: EnemyRole[] = [];
  private nextIn = 0;
  private arrivals = 0;
  /** Seconds left of an entrance, during which nobody fights. */
  private entrance = 0;
  /** 0 on the menu's orbiting camera, 1 on the gameplay camera. */
  private settle = 0;

  /* player */
  private hp = 100;
  private focus = 50;
  private bulletTime = false;
  private bulletTimeFor = 0;
  private pvx = 0;
  private pvz = 0;
  private move: Move | null = null;
  private moveTime = 0;
  private moveBase = 0;
  /** How many of the current move's blows have landed. */
  private struck = 0;
  private target: Enemy | null = null;
  private locked: Enemy | null = null;
  private path = "";
  private recent: MoveName[] = [];
  private pvy = 0;
  private falling = false;
  /** Jumps used since the ground; the second one is a somersault. */
  private jumps = 0;
  private airFlip = 0;
  private skid = 0;
  /** Already knocked over by the slide in progress. */
  private tripped = new Set<Enemy>();
  private vault: { t: number; length: number; x: number; z: number; tx: number; tz: number; h: number } | null = null;
  private wall: { box: Box; nx: number; nz: number; dir: number; t: number } | null = null;
  /** The last wall run along, spent until you touch down or take another. */
  private wallSpent: Box | null = null;
  private sinceDodge = 9;
  private run = 0;
  private rush = 0;
  private dodgeKind: Dodge = DODGES.back;
  private dodgeBase = 0;
  private ribbons: Ribbon[] = [];
  private chainTimer = 0;
  private buffered: Action | null = null;
  private bufferTime = 0;
  private dodge = 0;
  private dodgeX = 0;
  private dodgeZ = 0;
  private hurtLock = 0;
  private blocking = false;
  private blockTime = 0;
  /** Seconds left to answer a well-timed block. */
  private counterFor = 0;
  private combo = 0;
  private comboTimer = 0;
  /** Tens of the current combo already cashed in as finishers. */
  private spent = 0;
  private best = 0;
  private hurt = 0;
  private exec: Execution | null = null;
  private lastFinisher: FinisherKind | null = null;
  /** What came last, so that nothing comes twice running. */
  private lastClip = "";
  private lastScript = "";
  private throws = 0;
  /** After a finisher, weakened enemies nearby stay open for another. */
  private chainFinish = 0;
  private offer: { kind: FinisherKind; foe: Enemy } | null = null;

  /* time and camera */
  private timeScale = 1;
  private slowFor = 0;
  private slowTo = 1;
  private hitStop = 0;
  private camYaw = Math.PI;
  private camPitch = 0.2;
  private lookIdle = 9;
  private drama = 0;
  /** 0 in play, 1 when a finisher owns the framing; eased both ways. */
  private cine = 0;
  private cineReach = 4;
  /** The one bearing a finisher is filmed from. */
  private shot = 0;
  /** Turning speed of the camera, so it starts and stops softly. */
  private camTurn = 0;
  private shake = 0;
  private boom = 5;
  /** How far the view has dropped to follow a slam. */
  private dive = 0;
  private readonly focusPoint = new THREE.Vector3(0, 1.4, 13);
  private flash = 0;
  private nextBolt = 7;
  private gust = 0.3;

  /** Opens on Kade as soon as he is here. Everyone else arrives behind the menu. */
  static async load(host: HTMLElement, source: Source) {
    const game = new Game(host, await loadCast(source));
    void game.recruit(source);
    return game;
  }

  private constructor(host: HTMLElement, private readonly cast: Cast) {
    this.player = new Fighter("hero", 1.02, cast);
    this.hud = new Hud(host);
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.hud.canvas, antialias: false, depth: false, powerPreference: "high-performance" });
    } catch (error) {
      this.hud.dispose();
      throw error;
    }
    const r = this.renderer;
    r.toneMapping = THREE.CustomToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;

    glowLevel.value = 0.4;
    this.city = new City(this.weather);
    this.roof = new Rooftop(this.weather, !this.mobile, Math.min(8, r.capabilities.getMaxAnisotropy()));
    this.fx = new Effects(this.weather, this.mobile ? 1700 : 3000);
    this.powers = new Powers(this.weather, cast.hero.bones.length);
    this.scene.fog = new THREE.FogExp2(this.weather.uFog.value, 0.0075);

    /* Bake the skyline once into the environment map that every wet surface
       reflects: no planar mirror pass is needed at run time. */
    const bake = new THREE.Scene();
    bake.add(this.city.group);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(bake, 0, 1, 1600, { size: 256, position: new THREE.Vector3(0, 3, 0) }).texture;
    this.scene.environmentIntensity = 1.6;
    pmrem.dispose();

    /* Cheap unshadowed fill and rims; only the two floodlights cast shadows. */
    const rimCold = new THREE.DirectionalLight(0xa8c4dc, 1.45);
    rimCold.position.set(-8, 5, -6);
    const rimWarm = new THREE.DirectionalLight(0xffb070, 0.95);
    rimWarm.position.set(9, 4, 5);
    this.storm.position.set(-20, 60, -40);
    for (const light of [new THREE.HemisphereLight(0x7089b0, 0x16141a, 0.95), rimCold, rimWarm, this.storm]) this.scene.add(reflected(light));
    this.scene.add(this.city.group, this.roof.group, this.fx.group, reflected(this.powers.group), this.player.root);
    const ribbon = Ribbon.material();
    this.ribbons = LIMBS.map(() => new Ribbon(ribbon));
    this.scene.add(this.contacts.mesh, ...this.ribbons.map((n) => n.mesh));
    /* Bones are settled once a frame, in ground(), for prints and picture both. */
    this.scene.matrixWorldAutoUpdate = false;
    this.lens = new Lens(r);
    this.mirror = new Mirror(r);
    this.lamps = [new Floodlight(this.scene, -26, -26, 9.7, 0xdff2ff, 0), new Floodlight(this.scene, 26, 26, 9.7, 0xffe3bd, 40)];

    const { signal } = this.abort;
    this.input = new Input(this.hud, this.settings, signal, () => this.togglePause(), () => this.state === "play");
    this.hud.onMenu((ui) => this.ui(ui), signal);
    addEventListener("resize", () => this.resize(), { signal });
    document.addEventListener("visibilitychange", () => document.hidden && this.pause(), { signal });
    document.addEventListener("pointerlockchange", () => {
      if (!document.pointerLockElement) this.pause();
    }, { signal });
    this.hud.canvas.addEventListener("webglcontextlost", () => this.pause(), { signal });

    if (this.mobile) this.hud.touch();
    this.hud.layout(this.settings);
    this.reset(1);
    this.applyQuality();
    this.showMenu();
    /* Build every shader now, hidden effects included, so no first punch,
       shard or bullet ever stalls a frame. */
    r.setRenderTarget(this.lens.target);
    const ready = r.compileAsync(this.scene, this.camera);
    r.setRenderTarget(null);
    void ready.then(() => {
      if (!this.abort.signal.aborted) this.raf = requestAnimationFrame(this.loop);
    });
  }

  /** Brings the others in, soonest needed first. A round simply waits for whoever is late. */
  private async recruit(source: Source) {
    const { signal } = this.abort;
    for (const role of FOES) {
      while (!this.cast[role]) {
        try {
          this.cast[role] = await unpack(await source(role));
        } catch (error) {
          console.warn(error);
          await new Promise((done) => setTimeout(done, 2000));
        }
        if (signal.aborted) return;
      }
      this.renderer.initTexture(this.cast[role]!.albedo);
      this.renderer.initTexture(this.cast[role]!.relief);
      for (const r of POOL) if (r === role) this.enlist(role);
      if (this.entrance > 0) this.reinforce();
    }
  }

  private enlist(role: EnemyRole) {
    const body = new Fighter(role, STATS[role].scale, this.cast, role === "boss" ? this.preset.lead : this.preset.crowd);
    body.root.visible = false;
    const mark = glowSprite(this.dot, 0xff3a20, 0.55);
    mark.material.depthTest = false;
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe9e3d8, depthTest: false, transparent: true, opacity: 0.9, fog: false }));
    mark.visible = bar.visible = false;
    this.scene.add(body.root, mark, bar);
    this.enemies.push({
      body, role, state: "gone", t: 0, hp: 0, maxHp: 1, vx: 0, vy: 0, vz: 0, cooldown: 0, orbit: 1, float: 0, bounced: false, lastX: 0, lastZ: 0,
      poise: 0, open: 0, streak: 0, alert: 0, attack: ATTACKS.jab, thrown: 0, counted: false, phase: 1, mark, bar,
    });
  }

  /* ---------- lifecycle ---------- */

  private get kind() {
    return this.mobile ? "touch" as const : "desk" as const;
  }

  /** Settings were changed, or the game has just begun. */
  private applyQuality() {
    const { start, rungs } = RUNGS[this.kind];
    this.pace = new Pace(rungs.length, loadRung(this.kind) ?? start, 1 / this.settings.fps);
    this.dress();
  }

  /** Puts the chosen quality, or Automatic's present rung, into effect. */
  private dress() {
    const { quality } = this.settings;
    const [name, scale, plain] = quality === "auto" ? RUNGS[this.kind].rungs[this.pace.rung] : [quality, 1];
    this.deep = PRESETS[name].deep && !plain;
    const next = PRESETS[name];
    this.scale = scale;
    if (next !== this.preset || !this.dressed) {
      this.preset = next;
      this.dressed = true;
      for (const l of this.lamps) l.shadows(next.shadow);
      this.detail(next.lead, next.crowd);
      this.fx.thin(next.rain);
      glowLevel.value = next.bloom ? 1 : 0.4;
    }
    this.resize();
  }

  private detail(lead: number, crowd: number) {
    this.player.setLevel(lead);
    for (const e of this.enemies) e.body.setLevel(e.role === "boss" ? lead : crowd);
  }

  private resize() {
    const w = this.hud.canvas.clientWidth || innerWidth;
    const h = this.hud.canvas.clientHeight || innerHeight;
    const { preset } = this;
    const ratio = sceneRatio(preset, this.scale, w, h, devicePixelRatio);
    this.lens.configure(Math.round(w * ratio), Math.round(h * ratio), preset.samples, preset.bloom, this.deep);
    this.mirror.configure(this.deep, w * ratio, h * ratio);
    const output = Math.min(devicePixelRatio, Math.max(ratio, preset.output));
    if (this.renderer.getPixelRatio() !== output) this.renderer.setPixelRatio(output);
    if (Math.floor(w * output) !== this.hud.canvas.width || Math.floor(h * output) !== this.hud.canvas.height) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    /* The rotate prompt covers the screen; do not let the fight run behind it. */
    if (this.mobile && h > w) this.pause();
  }

  private showMenu() {
    this.state = "menu";
    this.menu = "top";
    this.settle = 0;
    this.hud.state("menu");
    const { round, best, won } = this.progress;
    this.hud.menu(
      "Zero Protocol",
      `Ten rounds on the roof of Kairos Tower. ${BOSS_NAME} is waiting in the last one.${best ? ` Best combo: ${best} hits.` : ""}${won ? " You have beaten the tower." : ""}`,
      [
        ...(round > 1 ? [{ ui: "continue", label: `Continue, round ${round}` }] : []),
        { ui: "new", label: round > 1 ? "New game" : "Start game" },
        { ui: "combos", label: "Combo guide" }, { ui: "controls", label: "Controls" }, { ui: "settings", label: "Settings" },
      ],
    );
  }

  private showPause() {
    this.menu = "top";
    this.hud.menu("Paused", `Round ${this.round} of ${ROUNDS}. ${this.speedReport()}`, [
      { ui: "resume", label: "Resume" }, { ui: "restart", label: "Restart round" }, { ui: "combos", label: "Combo guide" },
      { ui: "controls", label: "Controls" }, { ui: "settings", label: "Settings" }, { ui: "quit", label: "Main menu" },
    ]);
  }

  private speedReport() {
    const { pace, lens: { target } } = this;
    return `${this.preset.name} graphics${this.settings.quality === "auto" ? ", chosen by speed" : ""}: ${pace.known ? `${Math.round(1 / pace.mean)} frames per second, slowest 1 in 100 took ${pace.slowest} ms, ` : "still timing, "}picture ${target.width} by ${target.height}.${pace.capped ? " Your device is limiting the frame rate, as Low Power Mode does." : ""}`;
  }

  private ui(name: string) {
    const changed = () => {
      saveSettings(this.settings);
      this.hud.layout(this.settings);
      this.sound?.setVolumes(this.settings.effects, this.settings.music);
    };
    switch (name) {
      case "pause": return this.pause();
      case "continue": return this.begin(this.progress.round);
      case "new": return this.begin(1);
      case "restart": return this.begin(this.round);
      case "resume": return this.resume();
      case "quit": return this.showMenu();
      case "back":
        if (this.menu === "settings") this.applyQuality();
        return this.state === "paused" ? this.showPause() : this.showMenu();
      case "combos":
        this.menu = "combos";
        return this.hud.combos(this.state === "menu" ? this.progress.round : this.round);
      case "controls":
        this.menu = "controls";
        return this.hud.controls(this.settings, changed);
      case "settings":
        this.menu = "settings";
        return this.hud.settings(this.settings, this.speedReport(), changed);
      case "defaultKeys":
        this.hud.resetKeys(this.settings);
        changed();
        return this.hud.controls(this.settings, changed);
      case "arrange":
        this.hud.touch();
        return this.hud.arrange(true, this.settings, changed, this.abort.signal);
      case "unarrange":
        this.settings.layout = { ...DEFAULTS.layout };
        return changed();
      case "arranged": return this.hud.arrange(false, this.settings, changed, this.abort.signal);
    }
  }

  private begin(round: number) {
    this.reset(round);
    this.resume();
    this.startRound(round);
  }

  /** Must run inside a tap: sound, full screen and rotation all require one. */
  private resume() {
    this.sound ??= new Sound();
    this.sound.setVolumes(this.settings.effects, this.settings.music);
    this.sound.resume();
    this.state = "play";
    this.hud.state(this.entrance > 0 ? "scene" : "play");
    this.input.reset();
    this.hud.canvas.focus({ preventScroll: true });
    if (!this.mobile) return this.input.lock();
    /* iPhones have no element full screen, and embedded pages may refuse both. */
    void (async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
        await (screen.orientation as { lock?: (o: string) => Promise<void> } | undefined)?.lock?.("landscape");
      } catch {
        /* The rotate prompt still asks for landscape. */
      }
    })();
  }

  private togglePause() {
    if (this.hud.arranging) return;
    if (this.state === "paused") this.resume();
    else this.pause();
  }

  private pause() {
    if (this.state !== "play") return;
    this.state = "paused";
    this.input.reset();
    this.hud.state("menu");
    this.showPause();
    document.exitPointerLock?.();
  }

  private reset(round: number) {
    Object.assign(this, {
      hp: 100, focus: 50, bulletTime: false, pvx: 0, pvz: 0, move: null, path: "", pvy: 0, run: 0, rush: 0, sinceDodge: 9, chainTimer: 0, buffered: null, dodge: 0, hurtLock: 0,
      combo: 0, comboTimer: 0, best: 0, hurt: 0, slowFor: 0, hitStop: 0, cine: 0, camTurn: 0, drama: 0, roundGap: 0, waiting: [], nextIn: 0, arrivals: 0, entrance: 0, camYaw: Math.PI, camPitch: 0.2, target: null, locked: null,
      exec: null, lastFinisher: null, warding: 0, trailing: 0, dim: 0, dimFor: 0, chainFinish: 0, counterFor: 0, blocking: false, falling: false, jumps: 0, airFlip: 0, skid: 0, vault: null, wall: null, wallSpent: null, round,
    });
    Object.assign(this.player, { x: PLAYER_START.x, y: 0, z: PLAYER_START.z, yaw: PLAYER_START.yaw, spin: 0, flip: 0, roll: 0, stance: 0 });
    this.player.play(null);
    this.roof.resetGlass();
    this.blasts.length = 0;
    this.powers.clear();
    for (const e of this.enemies) this.retire(e);
  }

  private retire(e: Enemy) {
    e.state = "gone";
    e.body.root.visible = e.mark.visible = e.bar.visible = false;
    if (this.locked === e) this.locked = null;
  }

  /** A `y` above 0 has them leap in from there, toward the middle. */
  private spawn(e: Enemy, x: number, z: number, y: number) {
    const s = STATS[e.role];
    const hp = s.hp * (e.role === "boss" ? 1 : this.hard.hp);
    Object.assign(e.body, { x, y, z, spin: 0, flip: 0, roll: 0, stance: 1, flash: 0, yaw: Math.atan2(this.player.x - x, this.player.z - z) });
    Object.assign(e, {
      hp, maxHp: hp, t: 0, vx: 0, vy: 0, vz: 0, lastX: x, lastZ: z, float: 0, bounced: false, cooldown: 0.5 + Math.random() * this.hard.cooldown, orbit: Math.random() > 0.5 ? 1 : -1,
      poise: s.poise, open: 0, streak: 0, alert: 0, thrown: 0, counted: false, phase: 1, state: y > 0 ? "drop" : "move",
    });
    if (y > 0) Object.assign(e, { vx: -x * 0.62, vz: -z * 0.62, vy: 3 });
    e.body.root.visible = true;
    e.body.play(y > 0 ? "drop" : null);
  }

  private room() {
    return together(this.round);
  }

  /** Brings the next one in, if a body is free for them. */
  private reinforce() {
    const { waiting } = this;
    for (let i = 0; i < waiting.length; i++) {
      const spare = this.enemies.filter((e) => e.role === waiting[i] && (e.state === "gone" || (e.state === "dead" && e.t > 1.2)));
      /* The longest dead go first, so nobody vanishes as they land. */
      const e = spare.find((o) => o.state === "gone") ?? spare.sort((a, b) => b.t - a.t)[0];
      if (!e) continue;
      waiting.splice(i, 1);
      /* Golden angle: each comes from well away from the last. */
      const a = this.arrivals++ * 2.4 + this.round * 1.3;
      if (e.role === "boss") this.spawn(e, 0, -24, 9);
      else this.spawn(e, Math.cos(a) * 25, Math.sin(a) * 25, 5 + (this.arrivals % 4) * 2.4);
      return true;
    }
    return false;
  }

  private startRound(round: number) {
    this.round = round;
    this.hard = difficulty(round);
    this.roundGap = 0;
    this.player.stance = 1;
    this.progress.round = Math.max(this.progress.round, round);
    saveProgress(this.progress);
    this.roof.resetProps();
    for (const e of this.enemies) if (e.state === "dead") this.retire(e);
    this.waiting = [...LADDER[round - 1].enemies];
    while (this.enemies.filter((e) => this.alive(e)).length < this.room() && this.reinforce());
    this.hud.roundCard(round);
    this.sound?.play("unlock");
    if (round === ROUNDS) {
      this.entrance = 3.4;
      this.hud.state("scene");
      this.input.reset();
      this.hud.line(PHASE_LINES[0], 3.4);
    }
  }

  private finish(won: boolean) {
    this.state = won ? "won" : "lost";
    if (!won) this.player.play("trip");
    this.bulletTime = false;
    this.exec = null;
    this.progress.best = Math.max(this.progress.best, this.best);
    this.progress.won ||= won;
    saveProgress(this.progress);
    document.exitPointerLock?.();
    this.hud.state("over");
    this.hud.menu(
      won ? "Tower taken" : "Protocol failed",
      won ? `${BOSS_NAME} is down and the roof is yours. Best combo: ${this.best} hits.` : `You fell in round ${this.round}. Best combo: ${this.best} hits.`,
      won ? [{ ui: "new", label: "Play again" }, { ui: "quit", label: "Main menu" }]
        : [{ ui: "restart", label: `Retry round ${this.round}` }, { ui: "combos", label: "Combo guide" }, { ui: "quit", label: "Main menu" }],
    );
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.sound?.dispose();
    this.player.dispose();
    for (const e of this.enemies) e.body.dispose();
    this.lens.dispose();
    this.mirror.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.hud.dispose();
  }

  private buzz(ms: number) {
    if (this.settings.vibration && this.mobile) navigator.vibrate?.(ms);
  }

  /* ---------- frame ---------- */

  private readonly loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const elapsed = (now - this.last) / 1000;
    if (this.settings.fps === 30 && elapsed < 0.03) return;
    this.last = now;
    if (!this.auto) return;
    this.adapt(elapsed);
    this.frame(Math.min(0.05, Math.max(0, elapsed)));
  };

  /** Between fights a richer picture can be tried without anyone feeling it. */
  private get lull() {
    return this.state !== "play" || this.entrance > 0 || !this.enemies.some((e) => this.alive(e));
  }

  private adapt(elapsed: number) {
    /* People arriving cost frames that say nothing about the device. */
    if (this.state === "paused" || this.enemies.length < POOL.length) return;
    const { pace } = this;
    const was = pace.good;
    if (pace.feed(elapsed, this.lull, this.settings.quality !== "auto")) this.dress();
    if (pace.good !== was) saveRung(this.kind, pace.good);
  }

  frame(realDt: number) {
    if (this.state === "paused") return;
    this.frameCount++;
    this.stepTime(realDt);
    const dt = realDt * this.timeScale;
    this.weather.uTime.value += dt;
    this.stepWeather(dt);
    /* His entrance holds for him if he is still on the way. */
    if (this.entrance > 0 && this.cast.boss) {
      this.entrance -= realDt;
      if (this.entrance <= 0) this.hud.state("play");
    }
    this.input.sample(realDt);
    this.stepPlayer(dt, realDt);
    for (const e of this.enemies) {
      if (e.state === "gone") continue;
      /* In the last phase the boss half shrugs off bullet time. */
      const own = e.role === "boss" && e.phase === 3 && this.bulletTime && this.hitStop <= 0 ? Math.max(dt, realDt * 0.55) : dt;
      this.stepEnemy(e, own);
    }
    this.stepBlasts(dt);
    this.stepProps(dt);
    this.stepWind(dt, realDt);
    this.stepPowers(dt, realDt);
    if (this.state === "play") this.stepRound(dt, realDt);

    this.stepCamera(realDt);
    const spot = tmp.set(this.player.x, 0, this.player.z);
    this.lamps.forEach((l, i) => {
      const interest = this.state === "menu" ? 0.9 : 0.45 + 0.3 * Math.sin(this.weather.uTime.value * 0.21 + i * 2.6);
      l.update(dt, realDt, spot, clamp01(Math.max(interest, this.drama)), this.camera.position);
      /* The lamp on the fight redraws its shadows every frame, or they trail
         behind the blows. On phones the other one can wait its turn. */
      l.spot.shadow.needsUpdate = !this.mobile || l.gap(spot) <= this.lamps[1 - i].gap(spot) || this.frameCount % 2 === 0;
    });
    this.roof.update(dt, this.weather.uTime.value);
    this.fx.update(dt, spot, this.gust, this.timeScale);
    this.city.update(this.camera, this.flash);
    this.sound?.update(this.timeScale, clamp01(this.combo / 25), this.state === "play");
    if (this.state === "play") this.stepHud();

    this.ground();
    if (this.deep) {
      /* Broken up by ripples, so the lightest bodies do. */
      this.detail(2, 2);
      this.mirror.render(this.scene, this.camera, realDt);
      this.detail(this.preset.lead, this.preset.crowd);
    }
    /* A finisher is filmed: the fight stays sharp and the city goes soft. */
    this.lens.render(this.scene, this.camera, this.cine, this.camera.position.distanceTo(this.focusPoint) + 2.2);
  }

  /** Everything has moved: settle the bones, then set feet on the roof. */
  private ground() {
    this.scene.updateMatrixWorld();
    this.contacts.begin();
    this.contacts.add(this.player);
    for (const e of this.enemies) if (e.state !== "gone") this.contacts.add(e.body);
    this.contacts.end();
  }

  private stepHud() {
    const { hud } = this;
    const left = this.enemies.filter((e) => this.alive(e)).length + this.waiting.length;
    hud.update(this.hp, this.focus, this.combo, clamp01(this.comboTimer / COMBO_WINDOW), `${left} left, round ${this.round} of ${ROUNDS}`, clamp01((1 - this.timeScale) * 1.3), this.hurt);
    hud.finishing(!!this.filming);
    this.offer = this.exec || this.entrance > 0 ? null : this.seekFinisher();
    hud.power(this.focus >= COST.dynasty ? 2 : this.focus >= COST.fissure ? 1 : 0);
    hud.offer({
      finisher: !!this.offer,
      focus: this.bulletTime || this.focus > 60,
    });

    const shown = this.locked ?? this.offer?.foe ?? (this.target && this.alive(this.target) ? this.target : null);
    hud.foe(shown ? STATS[shown.role].name + (shown.role === "boss" ? `, phase ${shown.phase} of 3` : "") : "", shown ? (Math.max(0, shown.hp) / shown.maxHp) * 100 : 0);
    let at = null;
    if (shown && !this.exec) {
      const b = shown.body;
      tmp.set(b.x, b.y + 1.15 * b.scale, b.z);
      const size = Math.min(1.5, 5 / tmp.distanceTo(this.camera.position));
      tmp.project(this.camera);
      if (tmp.z < 1) at = { x: ((tmp.x + 1) / 2) * hud.canvas.clientWidth, y: ((1 - tmp.y) / 2) * hud.canvas.clientHeight, size };
    }
    hud.target(at, shown === this.locked && !!shown, this.offer?.foe === shown && !!shown);
    let n = 0;
    for (const e of this.enemies) {
      if (n > 3 || (e.state !== "windup" && e.state !== "attack")) continue;
      const off = angleTo(this.camYaw, Math.atan2(e.body.x - this.camera.position.x, e.body.z - this.camera.position.z));
      if (Math.abs(off) > 0.75) hud.threat(n++, -off);
    }
    while (n < 4) hud.threat(n++, null);
  }

  private stepTime(realDt: number) {
    this.slowFor = Math.max(0, this.slowFor - realDt);
    this.hitStop = Math.max(0, this.hitStop - realDt);
    let goal = this.slowFor > 0 ? this.slowTo : 1;
    this.bulletTimeFor = this.bulletTime ? this.bulletTimeFor + realDt : 0;
    if (this.bulletTime) {
      this.focus = Math.max(0, this.focus - realDt * (can("deadTime", this.round) ? 12 : 20));
      if (this.focus <= 0) this.bulletTime = false;
      goal = Math.min(goal, 0.24);
    } else if (this.state === "play") this.focus = Math.min(100, this.focus + realDt * 1.6);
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

  private stepRound(dt: number, realDt: number) {
    for (const e of this.enemies) {
      if (e.counted || e.hp > 0 || e.state === "gone") continue;
      /* A little back for every one you drop, to carry you through a crowd. */
      e.counted = true;
      this.hp = Math.min(100, this.hp + 4);
      this.focus = Math.min(100, this.focus + 3);
      if (e.role !== "boss") continue;
      /* With him gone, so is their nerve. */
      this.waiting = [];
      for (const o of this.enemies) {
        if (o === e || !this.alive(o)) continue;
        o.hp = 0;
        const d = Math.hypot(o.body.x - e.body.x, o.body.z - e.body.z) || 1;
        this.knock(o, ((o.body.x - e.body.x) / d) * 8, 4, ((o.body.z - e.body.z) / d) * 8);
      }
    }
    if (this.exec) return;
    const standing = this.enemies.filter((e) => this.alive(e)).length;
    /* Mostly real time: chained hits and bullet time would hold them off for ages. */
    this.nextIn -= Math.max(dt, realDt * 0.6);
    if (this.waiting.length && this.entrance <= 0 && standing < this.room() && this.nextIn <= 0 && this.reinforce()) this.nextIn = 0.55;
    if (standing || this.waiting.length) return;
    this.roundGap += dt;
    if (this.roundGap < 2.4) return;
    if (this.round >= ROUNDS) return this.finish(true);
    /* Breath between rounds: health and focus. */
    this.hp = Math.min(100, this.hp + 45);
    this.focus = Math.min(100, this.focus + 30);
    this.startRound(this.round + 1);
  }

  private alive(e: Enemy) {
    return e.state !== "gone" && e.state !== "dead" && (e.hp > 0 || e.state === "broken" || e.state === "held");
  }

  /* ---------- player ---------- */

  private stepPlayer(gameDt: number, realDt: number) {
    const p = this.player;
    /* You move faster than the world while focused, but not at full speed. */
    const dt = this.bulletTime && this.hitStop <= 0 ? Math.max(gameDt, realDt * 0.62) : gameDt;
    if (this.state === "lost") {
      return p.animate(dt, 0, 0, this.gust);
    }
    const playing = this.state === "play" && this.entrance <= 0;
    this.takeInput(playing, realDt);
    this.chainTimer -= dt;
    this.sinceDodge += dt;
    this.counterFor = Math.max(0, this.counterFor - realDt);
    this.chainFinish = Math.max(0, this.chainFinish - dt);
    this.hurtLock = Math.max(0, this.hurtLock - dt);
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;
    if (this.combo === 0) this.spent = 0;
    if (this.locked && !this.alive(this.locked)) this.locked = this.nextTarget(1);

    p.gaze = null;
    if (this.exec) {
      this.vault = this.wall = null;
      this.stepExecution(this.exec, dt);
      return p.animate(dt, 0, 0, this.gust);
    }

    const m = this.input.move;
    const sin = Math.sin(this.camYaw);
    const cos = Math.cos(this.camYaw);
    const wx = playing ? sin * m.y - cos * m.x : 0;
    const wz = playing ? cos * m.y + sin * m.x : 0;
    const wish = Math.hypot(wx, wz);

    if (this.vault) return this.stepVault(this.vault, dt);
    if (this.wall) return this.stepWall(this.wall, wx, wz, wish, dt);
    const watch = this.locked ?? this.pick(0, 0, 8);
    if (watch) p.gaze = Math.atan2(watch.body.x - p.x, watch.body.z - p.z);

    const cancel = this.move ? this.move.cancel * (can("overdrive", this.round) && this.combo >= 15 ? 0.85 : 1) : 0;
    if (this.move) {
      this.moveTime += dt;
      if (this.moveTime > cancel && this.buffered) this.act(this.buffered, wx, wz, wish);
      else if (this.moveTime >= CLIPS[this.move.clip as ClipName].length) this.move = null;
    } else if (this.buffered && this.dodge < (this.buffered === "dodge" ? 0.08 : 0.2) && this.hurtLock <= 0) this.act(this.buffered, wx, wz, wish);

    const guard = playing && this.input.held("block") && p.y <= 0 && !this.move && this.dodge <= 0 && this.hurtLock <= 0;
    this.blockTime = guard ? (this.blocking ? this.blockTime + realDt : 0) : 0;
    if (guard && !p.playing("block") && !p.playing("blockHit")) p.play("block");
    if (this.blocking && !guard && p.playing("block")) p.play(null);
    this.blocking = guard;

    if (this.dodge > 0) {
      this.dodge = Math.max(0, this.dodge - dt);
      this.sinceDodge = 0;
      const d = this.dodgeKind;
      const u = 1 - this.dodge / d.length;
      const v = d.speed * smooth(1.05, 0.55, u) + 1.5;
      this.pvx = this.dodgeX * v;
      this.pvz = this.dodgeZ * v;
      const turn = smooth(0.04, 0.92, u) * Math.PI * 2;
      p.flip = this.dodge > 0 ? d.flip * turn : 0;
      p.y = this.dodgeBase * (1 - u * u) + Math.sin(u * Math.PI) * d.hop;
      this.pvy = 0;
      if (d === DODGES.slide) this.slideThrough();
      if (this.dodge === 0) {
        p.y = 0;
        this.jumps = 0;
        this.wallSpent = null;
        this.fx.burst(tmp.set(p.x, 0.08, p.z), 12, 3.4, SPRAY, 0.045);
      }
    } else if (this.move) {
      this.stepMove(this.move, dt);
    } else {
      const lock = this.locked;
      const toLock = lock ? Math.atan2(lock.body.x - p.x, lock.body.z - p.z) : 0;
      /* Locked on you circle, eyes front, unless you are clearly leaving or closing a gap. */
      const circling = lock && wish > 0.1 && !this.input.held("sprint") && Math.abs(angleTo(toLock, Math.atan2(wx, wz))) < 2.2 && Math.hypot(lock.body.x - p.x, lock.body.z - p.z) < 7;
      const sprinting = wish > 0.85 && this.hurtLock <= 0 && !guard && !circling;
      this.run = sprinting ? this.run + dt * (this.input.held("sprint") ? 3 : 1) : 0;
      const fast = smooth(0.5, 1.1, this.run);
      const speed = this.hurtLock > 0 ? 0 : guard ? 2 : circling ? 3.6 : 5.4 + fast * 2.8;
      const going = Math.hypot(this.pvx, this.pvz);
      const heading = Math.atan2(wx, wz);
      /* Reversing at speed plants a foot and skids before it drives off. */
      if (this.skid <= 0 && p.y <= 0 && going > 7.4 && wish > 0.5 && Math.abs(angleTo(Math.atan2(this.pvx, this.pvz), heading)) > 2) {
        this.skid = 0.24;
        this.run = 0;
        p.play("skid");
        this.sound?.play("land");
        this.fx.burst(tmp.set(p.x, 0.06, p.z), 22, 4.6, SPRAY, 0.05, tmp2.set(this.pvx / going, 0.3, this.pvz / going));
      }
      this.skid -= dt;
      /* Weight: quick off the mark, wide in a sprint, a step to stop. */
      const k = damp(p.y > 0 ? 3.5 : this.skid > 0 ? 9 : wish > 0.1 ? 12 - fast * 5.5 : 9, dt);
      const drive = this.skid > 0 ? 0 : speed;
      this.pvx += (wx * drive - this.pvx) * k;
      this.pvz += (wz * drive - this.pvz) * k;
      if (guard) {
        const near = lock ?? this.pick(0, 0, 7);
        if (near) p.yaw += angleTo(p.yaw, Math.atan2(near.body.x - p.x, near.body.z - p.z)) * damp(14, dt);
      } else if (circling) p.yaw += angleTo(p.yaw, toLock) * damp(12, dt);
      else if (wish > 0.1 && this.hurtLock <= 0) p.yaw += angleTo(p.yaw, heading) * damp(13 - fast * 5, dt);
      else if (playing) {
        const near = lock ?? this.pick(0, 0, 7);
        if (near) p.yaw += angleTo(p.yaw, Math.atan2(near.body.x - p.x, near.body.z - p.z)) * damp(5, dt);
      }
      if (this.airFlip > 0) {
        this.airFlip = Math.max(0, this.airFlip - dt);
        p.flip = this.airFlip > 0 ? smooth(0.46, 0.04, this.airFlip) * Math.PI * 2 : 0;
      }
      if (p.y <= 0 && wish > 0.6 && going > 4.6 && this.skid <= 0 && !guard) this.tryVault(going);
      else if (p.y > 0.25 && wish > 0.5 && going > 3.2) this.tryWallRun(wx, wz);
      p.spin += angleTo(p.spin, 0) * damp(16, dt);
    }

    if (this.dodge <= 0 && !this.move?.air && !this.move?.hop) this.fall(dt);

    p.x += this.pvx * dt;
    p.z += this.pvz * dt;
    this.collide(p, 0.36, p.y);
    this.contain(p);

    const fs = Math.sin(p.yaw);
    const fc = Math.cos(p.yaw);
    p.animate(dt, this.pvx * fs + this.pvz * fc, this.pvx * fc - this.pvz * fs, this.gust);
  }

  private contain(b: { x: number; z: number }) {
    const edge = ROOF_HALF - 0.85;
    b.x = Math.max(-edge, Math.min(edge, b.x));
    b.z = Math.max(-edge, Math.min(edge, b.z));
  }

  /** Presses that act at once are handled here; blows wait their turn. */
  private takeInput(playing: boolean, realDt: number) {
    for (let action = this.input.next(); action; action = this.input.next()) {
      if (!playing) continue;
      switch (action) {
        case "attack": case "heavy": case "dodge": case "jump": case "grab": case "power":
          this.buffered = action;
          this.bufferTime = 0.35;
          break;
        case "focus": this.toggleFocus(); break;
        case "finisher": this.startFinisher(); break;
        case "lock": this.cycleLock(); break;
        case "next": case "previous":
          if (this.locked) this.locked = this.nextTarget(action === "next" ? 1 : -1);
          break;
      }
    }
    this.bufferTime -= realDt;
    if (this.bufferTime <= 0) this.buffered = null;
    const { tap } = this.input;
    this.input.tap = null;
    if (tap && playing) this.tapTarget(tap.x, tap.y);
  }

  private toggleFocus() {
    if (this.bulletTime) this.bulletTime = false;
    else if (this.focus > 12) {
      this.bulletTime = true;
      this.sound?.play("slow");
      this.fx.ring(tmp.set(this.player.x, 0.06, this.player.z), 7, 0xdfe8ee, 0.7);
    }
  }

  /* ---------- targeting ---------- */

  /** Enemies in order round the camera, left to right. */
  private nextTarget(step: number): Enemy | null {
    const bearing = (e: Enemy) => -angleTo(this.camYaw, Math.atan2(e.body.x - this.player.x, e.body.z - this.player.z));
    const list = this.enemies.filter((e) => this.alive(e) && e.state !== "drop").sort((a, b) => bearing(a) - bearing(b));
    if (!list.length) return null;
    const i = this.locked ? list.indexOf(this.locked) : -1;
    if (i < 0) return this.pick(0, 0, 30) ?? list[0];
    return list[(i + step + list.length) % list.length];
  }

  /** Lock on, step through the others, and let go after the last. */
  private lockCount = 0;
  private cycleLock() {
    const count = this.enemies.filter((e) => this.alive(e)).length;
    if (this.locked && ++this.lockCount >= count) {
      this.locked = null;
      return;
    }
    if (!this.locked) this.lockCount = 0;
    this.locked = this.nextTarget(1);
  }

  private tapTarget(x: number, y: number) {
    const w = this.hud.canvas.clientWidth;
    const h = this.hud.canvas.clientHeight;
    let best: Enemy | null = null;
    let near = 70;
    for (const e of this.enemies) {
      if (!this.alive(e)) continue;
      tmp.set(e.body.x, e.body.y + 1.1, e.body.z).project(this.camera);
      if (tmp.z > 1) continue;
      const d = Math.hypot(((tmp.x + 1) / 2) * w - x, ((1 - tmp.y) / 2) * h - y);
      if (d < near) {
        near = d;
        best = e;
      }
    }
    if (best) {
      this.locked = best;
      this.lockCount = 0;
    }
  }

  /** Best enemy to engage: close, in the direction being pushed, and the
      locked one unless the push clearly means somebody else. */
  private pick(wx: number, wz: number, range: number) {
    const p = this.player;
    const { assist } = this.settings;
    let best: Enemy | null = null;
    let score = Infinity;
    for (const e of this.enemies) {
      if (!this.hittable(e) || e.state === "drop") continue;
      const dx = e.body.x - p.x;
      const dz = e.body.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > (assist ? range : Math.min(range, 2.8))) continue;
      const along = d > 0.01 ? (dx * wx + dz * wz) / d : 0;
      const s = d - along * 5 - (e === this.locked ? 4 : 0);
      if (s < score) {
        score = s;
        best = e;
      }
    }
    return best;
  }

  private hittable(e: Enemy) {
    return e.state !== "gone" && e.state !== "dead" && e.state !== "down" && e.state !== "idle" && e.state !== "held" && e.body.y < 2.2;
  }

  /* ---------- movement ---------- */

  private jump() {
    const p = this.player;
    const second = p.y > 0.05;
    if (second && this.jumps >= 2) return;
    this.jumps = second ? 2 : 1;
    this.move = null;
    p.spin = p.flip = p.roll = 0;
    p.y = Math.max(p.y, 0.02);
    this.pvy = second ? 8 : 8.6;
    this.falling = true;
    if (second) this.somersault();
    else p.play("jump");
    this.sound?.play("jump");
    this.fx.burst(tmp.set(p.x, p.y + 0.06, p.z), 10, 2.8, SPRAY, 0.045);
    if (second) this.fx.ring(tmp.set(p.x, p.y, p.z), 1.3, SPRAY, 0.3);
  }

  private somersault() {
    this.airFlip = 0.46;
    this.player.play("tuck");
    this.fx.wind(tmp.set(this.player.x, this.player.y + 1, this.player.z), Math.sin(this.player.yaw), Math.cos(this.player.yaw), 10, 2.6);
  }

  /** Low machinery and glass in your path: a hand down and over, at full speed. */
  private tryVault(going: number) {
    const p = this.player;
    const dx = this.pvx / going;
    const dz = this.pvz / going;
    const inside = Math.max(Math.abs(p.x + dx * 3), Math.abs(p.z + dz * 3)) < ROOF_HALF - 1;
    if (!inside) return;
    const low = [...STATICS.filter((b) => b.h < 2), ...this.roof.panels.filter((g) => !g.broken)];
    const box = low.find((b) => circleBox(p.x + dx * 0.75, p.z + dz * 0.75, 0.4, b));
    if (!box) return;
    let d = 0.9;
    while (d < 4.6 && circleBox(p.x + dx * d, p.z + dz * d, 0.42, box)) d += 0.15;
    const tx = p.x + dx * d;
    const tz = p.z + dz * d;
    /* Too long to clear, or something solid on the far side. */
    if (d >= 4.6 || STATICS.some((b) => circleBox(tx, tz, 0.4, b))) return;
    this.vault = { t: 0, length: Math.max(0.36, d / (going + 1)), x: p.x, z: p.z, tx, tz, h: box.h };
    p.yaw = Math.atan2(dx, dz);
    p.play("vault");
    this.sound?.play("swing");
    this.fx.wind(tmp.set(p.x, 1, p.z), dx, dz, 10, 3);
  }

  private stepVault(v: NonNullable<Game["vault"]>, dt: number) {
    const p = this.player;
    v.t += dt;
    const u = clamp01(v.t / v.length);
    p.x = v.x + (v.tx - v.x) * u;
    p.z = v.z + (v.tz - v.z) * u;
    p.y = Math.sin(u * Math.PI) * Math.max(0.55, v.h - 0.55);
    p.roll = Math.sin(u * Math.PI) * -0.42;
    if (u >= 1) {
      this.vault = null;
      p.y = p.roll = 0;
      p.play(null);
      this.fx.burst(tmp.set(p.x, 0.06, p.z), 12, 3, SPRAY, 0.045);
      this.sound?.play("land");
    }
    p.animate(dt, 0, 0, this.gust);
  }

  /** In the air beside something tall: keep going, along it. */
  private tryWallRun(wx: number, wz: number) {
    const p = this.player;
    for (const box of STATICS) {
      if (box.h < 2.1 || box === this.wallSpent || p.y > box.h - 0.5) continue;
      const c = circleBox(p.x, p.z, 0.66, box);
      if (!c) continue;
      /* Tangent to the face, whichever way you are already headed. */
      const along = wx * -c.nz + wz * c.nx;
      if (Math.abs(along) < 0.45) continue;
      this.wall = { box, nx: c.nx, nz: c.nz, dir: Math.sign(along), t: 0 };
      this.wallSpent = box;
      this.jumps = 1;
      this.airFlip = p.flip = 0;
      p.play(null);
      this.sound?.play("land");
      this.rush = 0.7;
      return;
    }
  }

  private stepWall(w: NonNullable<Game["wall"]>, wx: number, wz: number, wish: number, dt: number) {
    const p = this.player;
    w.t += dt;
    const c = circleBox(p.x, p.z, 0.95, w.box);
    const tx = -w.nz * w.dir;
    const tz = w.nx * w.dir;
    const leave = (vx: number, vz: number, vy: number) => {
      this.wall = null;
      this.pvx = vx;
      this.pvz = vz;
      this.pvy = vy;
      p.roll = 0;
      this.falling = true;
    };
    if (this.buffered === "jump") {
      /* Kick off: out, up and over. */
      this.buffered = null;
      leave(w.nx * 7.5 + tx * 4.5, w.nz * 7.5 + tz * 4.5, 8.4);
      this.jumps = 1;
      p.yaw = Math.atan2(this.pvx, this.pvz);
      this.somersault();
      this.sound?.play("jump");
      this.fx.burst(tmp.set(p.x - w.nx * 0.4, p.y + 0.4, p.z - w.nz * 0.4), 14, 4, SPARK, 0.07);
    } else if (!c || w.t > 1 || wish < 0.2 || wx * tx + wz * tz < -0.3) leave(tx * 6.5 + w.nx * 1.5, tz * 6.5 + w.nz * 1.5, 1.5);
    else {
      w.nx = c.nx;
      w.nz = c.nz;
      /* Rises, levels, then gravity starts to win. */
      p.y = Math.max(0.3, Math.min(w.box.h - 0.45, p.y + (3.4 - w.t * 6.2) * dt));
      this.pvx = tx * 8.8;
      this.pvz = tz * 8.8;
      p.x += this.pvx * dt + c.nx * (c.depth - 0.53) * damp(20, dt);
      p.z += this.pvz * dt + c.nz * (c.depth - 0.53) * damp(20, dt);
      this.contain(p);
      const yaw = Math.atan2(tx, tz);
      p.yaw += angleTo(p.yaw, yaw) * damp(22, dt);
      /* Feet to the wall, head away. Left of the heading is +X in body space. */
      const lean = c.nx * Math.cos(yaw) - c.nz * Math.sin(yaw) > 0 ? -0.5 : 0.5;
      p.roll += (lean - p.roll) * damp(16, dt);
      if (Math.random() < dt * 22) this.fx.burst(tmp.set(p.x - c.nx * 0.4, p.y + 0.1, p.z - c.nz * 0.4), 3, 2.4, SPRAY, 0.04);
    }
    p.animate(dt, this.wall ? 8.8 : 0, 0, this.gust);
  }

  /** Anyone the slide reaches goes over it. */
  private slideThrough() {
    const p = this.player;
    for (const e of this.enemies) {
      if (this.tripped.has(e) || !this.hittable(e) || Math.hypot(e.body.x - p.x, e.body.z - p.z) > 1.05) continue;
      this.tripped.add(e);
      this.hitEnemy(e, TRIP);
    }
    if (Math.random() < 0.5) this.fx.burst(tmp.set(p.x, 0.05, p.z), 3, 3, SPRAY, 0.05);
  }

  /** Whatever left you in the air, gravity brings you down on your feet. */
  private fall(dt: number) {
    const p = this.player;
    if (p.y <= 0) {
      p.y = 0;
      this.pvy = 0;
      return;
    }
    const before = p.y;
    this.pvy -= 24 * dt;
    p.y += this.pvy * dt;
    if (this.pvy < 0) {
      /* Coming down on top of a machine: spring off it, never sink into it. */
      const top = STATICS.find((b) => before >= b.h - 0.05 && p.y < b.h && circleBox(p.x, p.z, 0.3, b));
      if (top) {
        const v = Math.hypot(this.pvx, this.pvz);
        const [dx, dz] = v > 1 ? [this.pvx / v, this.pvz / v] : [Math.sin(p.yaw), Math.cos(p.yaw)];
        p.y = top.h;
        this.pvy = 6.8;
        this.pvx = dx * 9;
        this.pvz = dz * 9;
        this.jumps = 1;
        this.somersault();
        this.sound?.play("land");
        this.fx.burst(tmp.set(p.x, p.y, p.z), 12, 3, SPARK, 0.06);
      }
    }
    if (!this.falling && !this.move && p.y > 0.5) {
      this.falling = true;
      p.play("drop");
    }
    if (p.y > 0) return;
    const drop = -this.pvy;
    const going = Math.hypot(this.pvx, this.pvz);
    p.y = this.pvy = 0;
    p.flip = p.roll = this.airFlip = 0;
    this.jumps = 0;
    this.wallSpent = null;
    this.fx.ring(tmp.set(p.x, 0.05, p.z), 1.4, SPRAY, 0.35);
    this.fx.burst(tmp, 14, 3.5, SPRAY, 0.045);
    this.sound?.play("land");
    const roll = this.falling && !this.move && drop > 9.6 && going > 4;
    if (this.falling && !this.move) p.play(roll ? "roll" : going > 3 ? null : "land");
    this.falling = false;
    if (!roll) return;
    this.dodgeKind = DODGES.land;
    this.dodge = DODGES.land.length;
    this.dodgeBase = 0;
    this.dodgeX = this.pvx / going;
    this.dodgeZ = this.pvz / going;
  }

  /** Launched enemy close enough to follow up. */
  private aloft() {
    const p = this.player;
    let best: Enemy | null = null;
    let near = 5.5;
    for (const e of this.enemies) {
      if (e.state !== "knocked" || e.body.y < 0.6 || e.body.y > 6 || Math.max(Math.abs(e.body.x), Math.abs(e.body.z)) > ROOF_HALF - 1) continue;
      const d = Math.hypot(e.body.x - p.x, e.body.z - p.z);
      if (d < near) {
        near = d;
        best = e;
      }
    }
    return best;
  }

  private evade(wx: number, wz: number, wish: number) {
    const p = this.player;
    const airborne = p.y > 0.4;
    if (airborne && !can("airDodge", this.round)) return;
    this.move = null;
    this.falling = false;
    p.spin = p.flip = p.roll = 0;
    const sliding = !airborne && this.run > 0.6 && wish > 0.5;
    const foe = sliding ? null : (this.locked ?? this.pick(0, 0, 9));
    if (foe) p.yaw = Math.atan2(foe.body.x - p.x, foe.body.z - p.z);
    let a = wish > 0.1 ? Math.atan2(wx, wz) : p.yaw + Math.PI;
    let kind: Dodge = airborne ? DODGES.air : sliding ? DODGES.slide : DODGES.forward;
    if (!airborne && (foe || wish <= 0.1)) {
      const off = angleTo(p.yaw, a);
      if (Math.abs(off) > 2.2) kind = DODGES.back;
      /* Positive yaw turns to the character's left. */
      else if (Math.abs(off) > 0.8) kind = Math.random() < 0.4 ? (off > 0 ? DODGES.flipLeft : DODGES.flipRight) : off > 0 ? DODGES.left : DODGES.right;
    } else p.yaw = a;
    /* Into machinery: run up it and flip off over whoever is behind. */
    const wall = can("wallFlip", this.round) && STATICS.find((b) => b.h > 1.4 && circleBox(p.x + Math.sin(a) * 0.9, p.z + Math.cos(a) * 0.9, 0.45, b));
    if (wall) {
      kind = DODGES.wall;
      p.yaw = a;
      a += Math.PI;
      this.fx.burst(tmp.set(p.x - Math.sin(a) * 0.5, 0.9, p.z - Math.cos(a) * 0.5), 14, 4, SPARK, 0.09);
      this.sound?.play("land");
    } else if (kind === DODGES.forward) p.yaw = a;
    this.tripped.clear();
    this.airFlip = 0;
    this.dodgeKind = kind;
    this.dodge = kind.length;
    this.dodgeBase = Math.max(0, p.y);
    this.dodgeX = Math.sin(a);
    this.dodgeZ = Math.cos(a);
    this.run = 0;
    this.rush = 1;
    p.play(kind.clip, undefined, kind.mirrored);
    this.sound?.play("dodge");
    this.fx.wind(tmp.set(p.x, p.y + 1, p.z), this.dodgeX, this.dodgeZ, 8, 5.2);
    this.fx.burst(tmp.set(p.x, 0.1, p.z), 9, 4.2, SPRAY, 0.03, tmp2.set(-this.dodgeX, 0.35, -this.dodgeZ));
  }

  /* ---------- melee ---------- */

  private act(action: Action, wx: number, wz: number, wish: number) {
    const p = this.player;
    this.buffered = null;
    if (action === "dodge") return this.evade(wx, wz, wish);
    if (action === "jump") return this.jump();
    if (action === "grab") return this.grab(wx, wz, wish);
    if (this.chainTimer <= 0) this.path = "";
    if (action === "power") return this.unloose(wx, wz, wish);
    const aloft = can("airCombo", this.round) ? this.aloft() : null;
    const near = this.pick(0, 0, 3);
    const fallen = near && Math.hypot(near.body.x - p.x, near.body.z - p.z) < 2.2 ? null : this.fallen();
    const away = near && !this.path && wish > 0.5 && Math.abs(angleTo(Math.atan2(near.body.x - p.x, near.body.z - p.z), Math.atan2(wx, wz))) > 2.2;
    const context: Context =
      this.counterFor > 0 ? "counter"
        : this.sinceDodge < 0.3 && p.y < 0.4 ? "dodge"
          : aloft && this.chainTimer > 0 ? "air"
            : p.y > 0.35 ? "jump"
              : fallen ? "floor"
                : this.run > 0.7 ? "sprint"
                  : away ? "away" : "ground";
    const step = nextMove(this.path, action === "attack" ? "L" : "H", context, this.round);
    this.path = step.path;
    this.recent = [...this.recent.slice(-5), step.name];
    this.counterFor = 0;
    const found: Move = MOVES[step.name];
    this.swing(found, context === "air" ? aloft : found.floor ? fallen : context === "away" ? near : this.pick(wx, wz, found.range ?? 7), wx, wz, wish);
    if (this.target) this.provoke(this.target, found, step.name);
  }

  /** Starts a blow at somebody, or at nobody. */
  private swing(found: Move, target: Enemy | null, wx: number, wz: number, wish: number) {
    const p = this.player;
    /* Deal a different capture from last time. */
    const deck = [found.clip, ...(found.also ?? [])];
    const fresh = deck.filter((c) => c.replace("-", "") !== this.lastClip);
    const dealt = (fresh.length ? fresh : deck)[Math.floor(Math.random() * (fresh.length || deck.length))];
    const clip = (this.lastClip = dealt.replace("-", "")) as ClipName;
    const move: Move = { ...found, clip };
    this.move = move;
    this.moveTime = 0;
    this.moveBase = Math.max(0, p.y);
    this.struck = 0;
    this.chainTimer = Math.max(0.95, move.cancel + 0.5);
    this.dodge = 0;
    this.falling = false;
    p.spin = p.flip = p.roll = 0;
    if (p.y < 0) p.y = 0;
    this.target = target;
    if (target) p.yaw = Math.atan2(target.body.x - p.x, target.body.z - p.z);
    else if (wish > 0.1) p.yaw = Math.atan2(wx, wz);
    if (move.range) {
      this.rush = 1;
      this.trailing = 0.3;
      this.fx.wind(tmp.set(p.x, p.y + 1, p.z), Math.sin(p.yaw), Math.cos(p.yaw), 7, 6);
    }
    this.run = 0;
    p.play(clip, move.hits, dealt !== clip);
    this.sound?.play(move.range || move.flip ? "dodge" : "swing");
  }

  /* ---------- powers ---------- */

  /** The one button: what came before it and where the stick points decide which. */
  private unloose(wx: number, wz: number, wish: number) {
    const p = this.player;
    const aloft = this.aloft();
    const foe = this.pick(wx, wz, 9);
    const off = foe && wish > 0.5 ? Math.abs(angleTo(Math.atan2(foe.body.x - p.x, foe.body.z - p.z), Math.atan2(wx, wz))) : null;
    const rushable = !!foe && foe.body.y < 0.3 && foe.state !== "knocked" && foe.state !== "broken" && foe.state !== "getup";
    const name = nextPower(this.path, {
      air: aloft && this.chainTimer > 0 ? "them" : p.y > 0.35 ? "you" : null,
      push: off === null ? null : off > 2.1 ? "away" : off < 1 ? "toward" : null,
      near: rushable, focus: this.focus,
    }, this.round);
    if (!name) return this.hud.line("Not enough focus", 0.8);
    this.focus -= COST[name];
    this.path = `P:${name}`;
    this.bulletTime = false;
    this.trailing = 0.7;
    const at = tmp3.set(p.x, p.y + 1.25, p.z);
    this.powers.flare(at, name === "dynasty" || name === "crownfire" ? 2.6 : 1, "gold", 0.26);
    if (name === "checkmate" || name === "dynasty") {
      if (name === "dynasty") this.blackout();
      this.perform(SCENES[name], "martial", foe!, null);
      if (name === "dynasty") this.shot = this.frameShot(this.exec!);
      this.sound?.play("dodge");
      return;
    }
    if (name === "crownfire") this.blackout();
    this.swing(POWERS[name], name === "fallingStar" ? aloft : foe, wx, wz, wish);
    this.hud.move(POWERS[name].name);
  }

  /** The instant before a great power: everything stops and goes dark but you. */
  private blackout() {
    this.dimFor = 0.6;
    this.slow(0.06, 0.42);
    this.sound?.play("charge");
    this.shake = Math.max(this.shake, 0.25);
    this.buzz(60);
  }

  /** What a power lets loose as it lands, whoever threw it. */
  private unleash(cast: NonNullable<Move["cast"]>, body: Fighter, by: Enemy | null, last: boolean) {
    const hue: Hue = by ? "crimson" : "gold";
    const { x, y, z, yaw } = body;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (cast === "wave" || cast === "great") {
      const great = cast === "great";
      const wave = this.powers.wave(hue, great ? 1.7 : 1.05, great ? 3.1 : 1.35);
      this.blasts.push({
        fx: wave, hue, great, x: x + fx * 0.9, z: z + fz * 0.9, dx: fx, dz: fz, speed: great ? 17 : 14.5, left: great ? 30 : 17,
        damage: by ? STATS[by.role].damage * this.hard.damage * by.attack.damage : great ? 62 : 24, mine: !by, through: new Set(), met: false, trail: 0,
      });
      this.powers.flare(tmp3.set(x + fx * 0.8, great ? 1.9 : 0.5, z + fz * 0.8), great ? 3 : 1.6, hue, 0.3);
      this.powers.light(x + fx, 1, z + fz, hue, great ? 32 : 24);
      this.fx.crack(x + fx * 0.8, z + fz * 0.8, great ? 2.6 : 1.3);
      this.shake = Math.max(this.shake, great ? 0.6 : 0.25);
      this.sound?.play(great ? "blast" : "wave");
      this.buzz(great ? 70 : 25);
    } else if (cast === "arc") {
      this.powers.arc(x + fx * 0.35, y + 1, z + fz * 0.35, yaw, last ? 2.15 : 1.75, hue, last ? 0.32 : -0.22);
      this.powers.light(x + fx, y + 1.2, z + fz, hue, 40);
      this.sound?.play("wave");
    } else if (cast === "burst") {
      const at = tmp3.set(x + fx * 1.1, 1.25, z + fz * 1.1);
      this.powers.flare(at, 3.2, hue, 0.34);
      this.powers.pillar(at.x, at.z, 0.75, hue);
      this.crater(at.x, at.z, 0.6);
      this.sound?.play("blast");
    } else if (cast === "star" && last) {
      this.powers.pillar(x + fx * 0.5, z + fz * 0.5, 1.5, hue);
      this.powers.flare(tmp3.set(x + fx * 0.5, 0.6, z + fz * 0.5), 3.4, hue, 0.36);
      this.sound?.play("blast");
    } else if (cast === "ward") {
      this.warding = 1.15;
      this.wardShown = this.powers.shield(1.15, hue);
      this.powers.light(x + fx, 1.2, z + fz, hue, 26, 2.4);
      this.sound?.play("counter");
    }
  }

  private stepPowers(dt: number, realDt: number) {
    const p = this.player;
    this.warding = Math.max(0, this.warding - dt);
    if (this.wardShown && this.warding > 0) {
      this.wardShown.position.set(p.x, p.y, p.z);
      this.wardShown.rotation.y = p.yaw;
    } else this.wardShown = null;
    this.trailing = Math.max(0, this.trailing - dt);
    this.nextGhost -= dt;
    if (this.trailing > 0 && this.nextGhost <= 0 && !this.calm) {
      this.nextGhost = 0.055;
      this.powers.ghost(p, "gold");
    }
    this.dimFor = Math.max(0, this.dimFor - realDt);
    this.dim += ((this.dimFor > 0 ? 1 : 0) - this.dim) * damp(this.dimFor > 0 ? 16 : 5, realDt);
    this.renderer.toneMappingExposure = 1.15 * (1 - this.dim * 0.62);
    this.powers.step(dt);
  }

  private stepBlasts(dt: number) {
    const p = this.player;
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      const step = Math.min(b.left, b.speed * dt);
      b.x += b.dx * step;
      b.z += b.dz * step;
      b.left -= step;
      const { mesh } = b.fx;
      mesh.position.set(b.x, 0, b.z);
      mesh.rotation.y = Math.atan2(b.dx, b.dz);
      this.powers.light(b.x, b.great ? 1.6 : 0.6, b.z, b.hue, b.great ? 26 : 18, 9);
      b.trail -= step;
      if (b.trail <= 0) {
        b.trail = b.great ? 1.6 : 1.9;
        this.fx.crack(b.x, b.z, b.great ? 2.4 : 1.2);
        this.fx.debris(b.x, b.z, b.great ? 9 : 4, b.great ? 3.6 : 2.4);
        this.fx.burst(tmp.set(b.x, 0.1, b.z), b.great ? 12 : 6, 3.6, SPRAY, 0.03);
      }
      const r = b.great ? 1.75 : 1.1;
      const solid = Math.max(Math.abs(b.x), Math.abs(b.z)) > ROOF_HALF - 0.4 || STATICS.some((o) => o.h > 0.7 && circleBox(b.x, b.z, 0.25, o));
      if (solid || b.left <= 0) {
        if (solid) {
          this.powers.pillar(b.x, b.z, b.great ? 1.3 : 0.6, b.hue);
          this.crater(b.x, b.z, b.great ? 1 : 0.3);
        }
        b.fx.end();
        this.blasts.splice(i, 1);
        continue;
      }
      this.roof.panels.forEach((g, n) => {
        if (!g.broken && circleBox(b.x, b.z, r * 0.7, g)) this.breakGlass(n, b.dx * 9, b.dz * 9);
      });
      for (const prop of this.roof.props) {
        if (prop.y < -1 || Math.hypot(prop.x - b.x, prop.z - b.z) > r * 0.8 + prop.r) continue;
        if (prop.kind === "barrel") this.explode(prop);
        else this.shove(prop, (b.dx * 9) / prop.mass, (b.dz * 9) / prop.mass);
      }
      if (b.mine) this.blastFoes(b, r);
      else if (!b.met && Math.hypot(p.x - b.x, p.z - b.z) < r + 0.3) {
        b.met = true;
        if (this.warding > 0 && Math.abs(angleTo(p.yaw, Math.atan2(-b.dx, -b.dz))) < 1.5) {
          this.turn(b);
          this.slow(0.2, 0.35);
          this.focus = Math.min(100, this.focus + 25);
          this.hud.line("Turned back", 1);
        } else this.damagePlayer(b.damage, p.x - b.dx, p.z - b.dz, { low: !b.great, heavy: true });
      }
    }
  }

  private blastFoes(b: Blast, r: number) {
    for (const e of this.enemies) {
      if (b.through.has(e) || !this.hittable(e) || e.state === "drop") continue;
      const d = Math.hypot(e.body.x - b.x, e.body.z - b.z);
      if (e.role === "boss" && d < 3.6 && !b.met) {
        /* He has a barrier of his own, and likes to use it. */
        b.met = true;
        if ((e.state === "move" || e.state === "recover") && Math.random() < 0.3 + e.phase * 0.12) {
          b.through.add(e);
          e.state = "recover";
          e.t = -0.4;
          e.body.yaw = Math.atan2(-b.dx, -b.dz);
          e.body.play("ward");
          const shown = this.powers.shield(0.8, "crimson");
          shown.position.set(e.body.x, 0, e.body.z);
          shown.rotation.y = e.body.yaw;
          this.turn(b);
          return;
        }
      }
      if (d > r + 0.35) continue;
      b.through.add(e);
      /* Nobody blocks the great one. */
      if (b.great && e.state === "block") e.state = "stagger";
      this.hitEnemy(e, { clip: "scoop", hits: [0], cancel: 0, damage: b.damage, knock: b.great ? 15 : 7, lift: b.great ? 5.4 : 3.6, reach: r, heavy: true });
    }
  }

  /** Sends a wave back where it came from, faster and in new colours. */
  private turn(b: Blast) {
    b.dx = -b.dx;
    b.dz = -b.dz;
    b.speed = Math.min(30, b.speed * 1.2);
    b.damage *= 1.25;
    b.left = b.great ? 30 : 20;
    b.mine = !b.mine;
    b.met = false;
    b.through.clear();
    b.hue = b.mine ? "gold" : "crimson";
    b.fx.recolour(b.hue);
    this.powers.flare(tmp3.set(b.x, 1.2, b.z), 2.8, b.hue, 0.34);
    this.sound?.play("counter");
    this.hitStop = Math.max(this.hitStop, 0.08);
    this.shake = Math.max(this.shake, 0.35);
  }

  private stepMove(move: Move, dt: number) {
    const p = this.player;
    const t = this.moveTime;
    let v = 0;
    if (move.still) {
      const foe = this.target;
      if (foe && t < move.hits[0]) p.yaw += angleTo(p.yaw, Math.atan2(foe.body.x - p.x, foe.body.z - p.z)) * damp(18, dt);
    } else if (t < move.hits[0]) {
      /* Close the gap so the blow lands exactly at reach. */
      if (this.target) {
        const dx = this.target.body.x - p.x;
        const dz = this.target.body.z - p.z;
        const gap = Math.hypot(dx, dz) - (move.air ? 0.85 : 1.15);
        p.yaw = Math.atan2(dx, dz);
        v = Math.max(0, Math.min(move.range ? 38 : 26, gap / Math.max(0.03, move.hits[0] - t)));
      } else v = move.range ? 11 : 3.5;
    } else if (move.range) v = 5 * smooth(move.cancel, move.hits[0], t);
    this.pvx = Math.sin(p.yaw) * v;
    this.pvz = Math.cos(p.yaw) * v;
    if (move.spin) p.spin = smooth(0.02, move.cancel * 0.95, t) * Math.PI * 2 * move.spin;
    /* Forward flips land the blow upright; back flips carry through it. */
    if (move.flip) p.flip = smooth(0.02, move.flip > 0 ? move.hits[0] : move.cancel + 0.08, t) * Math.PI * 2 * move.flip;
    if (move.air) {
      const goal = move.lift < 0 && this.struck ? 0 : Math.max(0.35, (this.target?.body.y ?? p.y) + (move.lift < 0 ? 0.45 : -0.15));
      if (goal) p.y += (goal - p.y) * damp(22, dt);
      else p.y = this.moveBase * Math.max(0, 1 - ((t - move.hits[0]) / ((move.hits[1] - move.hits[0]) * 0.6)) ** 2);
      this.pvy = 0;
    } else if (move.hop || move.lands) {
      const u = clamp01(t / (move.lands ? move.hits[0] : move.cancel + 0.08));
      p.y = this.moveBase * (1 - u * u) + Math.sin(u * Math.PI) * (move.hop ?? 0);
      this.pvy = 0;
    }
    while (this.struck < move.hits.length && t >= move.hits[this.struck]) {
      if (!this.struck) this.moveBase = p.y;
      this.struck++;
      this.strike(move, this.struck === move.hits.length);
    }
    if (t + dt >= CLIPS[move.clip as ClipName].length) {
      p.spin = p.flip = 0;
      if (move.hop) p.y = 0;
    }
  }

  private strike(move: Move, last: boolean) {
    const p = this.player;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const wide = !!move.wide;
    /* Early blows of a flurry hold people in place for the last one. */
    const blow: Move = last || move.lift < 0 ? move : { ...move, heavy: false, lift: 0, knock: 1.2 };
    const inArc = (x: number, z: number, extra = 0) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      return d < move.reach + extra && (wide || d < 0.5 || (dx * fx + dz * fz) / d > 0.35);
    };
    if (move.cast && (last || move.cast === "arc")) this.unleash(move.cast, p, null, last);
    else if (move.wide && move.heavy) this.powers.arc(p.x, p.y + 0.95, p.z, p.yaw, move.reach * 0.62, "gold", Math.PI / 2 + (Math.random() - 0.5) * 0.5, 0.5);
    let landed = 0;
    for (const e of this.enemies) {
      if (move.floor && e.state === "down" && inArc(e.body.x, e.body.z, 0.4)) {
        landed++;
        this.stampOn(e, move);
        continue;
      }
      if (move.air ? e.state !== "knocked" && !(move.lift < 0 && this.hittable(e)) : !this.hittable(e)) continue;
      if (!inArc(e.body.x, e.body.z)) continue;
      /* Light blows are single-target; heavies cleave. */
      if (!move.heavy && !wide && this.target && e !== this.target) continue;
      if (this.hitEnemy(e, blow)) landed++;
    }
    if (landed && last && move.name) this.hud.move(move.name);
    if (move.heavy) this.fx.wind(tmp.set(p.x, p.y + 1.1, p.z), fx, fz, wide ? 6 : 3, wide ? 2.4 : 3.2);
    for (const prop of this.roof.props) {
      if (p.y > 1.2 || prop.y < -1 || !inArc(prop.x, prop.z, prop.r)) continue;
      const d = Math.hypot(prop.x - p.x, prop.z - p.z) || 1;
      const k = (move.heavy ? 8 : 4) / prop.mass;
      this.shove(prop, wide ? ((prop.x - p.x) / d) * k : fx * k, wide ? ((prop.z - p.z) / d) * k : fz * k);
      if (move.heavy && prop.kind === "barrel") this.fuses.push({ prop, t: 0.45 });
      this.impact(tmp.set(prop.x, prop.y + 0.3, prop.z), SPARK, 8);
      this.sound?.play("clang");
    }
    this.roof.panels.forEach((g, i) => {
      if (g.broken || !move.heavy || p.y > 1.5) return;
      if (circleBox(p.x + (wide ? 0 : fx * 1.1), p.z + (wide ? 0 : fz * 1.1), wide ? 1.8 : 0.9, g)) this.breakGlass(i, fx * 5, fz * 5);
    });
    if (move.lift < 0 && !last) this.slow(0.3, 0.22);
    else if (move.lift < 0 || move.lands) this.crater(p.x + fx * 0.45, p.z + fz * 0.45, move.heavy ? 1 : 0.55); else if (!landed && move.heavy) {
      const solid = STATICS.some((b) => circleBox(p.x + fx * 1.2, p.z + fz * 1.2, 0.5, b));
      if (solid) {
        this.impact(tmp.set(p.x + fx * 0.9, 1.1, p.z + fz * 0.9), SPARK, 16);
        this.sound?.play("clang");
        this.shake = 0.2;
      }
    }
  }

  /** Trails, slipstream and rush fade with real time so slow motion shows them off. */
  private stepWind(dt: number, realDt: number) {
    const p = this.player;
    this.rush = Math.max(0, this.rush - realDt * 1.7);
    const fast = Math.hypot(this.pvx, this.pvz);
    this.hud.rush(this.calm ? 0 : clamp01(Math.max(this.rush, smooth(7.2, 9, fast) * 0.45)));
    if ((this.dodge > 0.1 || (this.run > 0.8 && fast > 7)) && Math.random() < dt * 26) {
      this.fx.wind(tmp.set(p.x, p.y + 1, p.z), this.pvx / fast, this.pvz / fast, 1, 2.4);
    }
    const kicks: ClipName[] = ["kick", "knee", "sweep", "axe", "hurricane", "slide", "airThree", "flyingKick", "flyingKnee", "slam", "launcher", "backfist", "lowKick", "frontKick", "highKick", "crescent", "tornado", "kickflip", "butterfly", "wheel", "kneeStrike"];
    const kicking = kicks.some((c) => p.playing(c));
    const all = this.dodge > 0 || !!this.move?.flip;
    LIMBS.forEach((name, i) => {
      const strength = all ? 0.75 : (this.move || this.exec) && i > 1 === kicking ? 0.9 : 0;
      if (strength || this.ribbons[i].mesh.visible) p.limb(name, tmp, tmp2);
      this.ribbons[i].update(tmp, tmp2, strength, dt);
    });
  }

  private credit(hits: number, focus: number) {
    this.combo += hits;
    this.comboTimer = COMBO_WINDOW;
    this.best = Math.max(this.best, this.combo);
    this.focus = Math.min(100, this.focus + focus);
  }

  /** The enemy's chance to answer a blow you have just begun. */
  private provoke(e: Enemy, move: Move, name: MoveName) {
    if (e.alert > 0 || (e.state !== "move" && !(e.role === "boss" && e.state === "recover"))) return;
    const s = STATS[e.role];
    const slowed = this.bulletTime && !(e.role === "boss" && e.phase === 3) ? 0.4 : 1;
    /* Repeat yourself and they start to read it. He reads it best. */
    const habit = this.recent.filter((m) => m === name).length - 1;
    const evade = this.hard.dodge * s.dodge * slowed * (move.hits[0] > 0.17 ? 1.4 : 0.5);
    const block = Math.min(0.6, (this.hard.block + Math.max(0, habit) * 0.12) * s.block * slowed);
    const roll = Math.random();
    e.alert = 0.5;
    if (roll < evade) this.sidestep(e);
    else if (roll < evade + block) {
      e.state = "block";
      e.t = 0;
      e.body.play("block");
    }
  }

  private sidestep(e: Enemy) {
    const b = e.body;
    const dx = this.player.x - b.x;
    const dz = this.player.z - b.z;
    const d = Math.hypot(dx, dz) || 1;
    const side = Math.random() > 0.5 ? 1 : -1;
    const back = 0.8;
    const v = e.role === "boss" ? 11 : 8;
    e.vx = (-(dx / d) * back + (-dz / d) * side * (1 - back)) * v;
    e.vz = (-(dz / d) * back + (dx / d) * side * (1 - back)) * v;
    e.state = "dodge";
    e.t = 0;
    e.streak = 0;
    e.alert = 1.1;
    e.orbit = side;
    b.play(e.role === "striker" && Math.random() < 0.5 ? "sideFlip" : "aerial", undefined, side < 0);
    this.fx.wind(tmp.set(b.x, 1, b.z), e.vx / v, e.vz / v, e.role === "boss" ? 4 : 2, 3);
    this.sound?.play("dodge");
  }

  /** Returns whether it got through. */
  private hitEnemy(e: Enemy, move: Move) {
    const p = this.player;
    const b = e.body;
    if (e.state === "dodge" && e.t < 0.32) return false;
    if (e.state === "broken") return false;
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d;
    const nz = dz / d;
    const cap = can("overdrive", this.round) ? 0.9 : 0.5;
    const damage = move.damage * (1 + Math.min(cap, this.combo * 0.015)) * (e.open > 0 ? 1.35 : 1);
    const at = tmp.set(b.x - nx * 0.25, b.y + 1.25 * b.scale, b.z - nz * 0.25);
    b.yaw = Math.atan2(-dx, -dz);

    if (e.state === "block") {
      e.poise -= damage * (move.heavy ? 2 : 0.9);
      this.harm(e, damage * 0.1);
      this.impact(at, 0xbfe4ff, 9);
      this.sound?.play("block");
      this.hitStop = Math.max(this.hitStop, 0.03);
      e.vx = nx * 3;
      e.vz = nz * 3;
      if (e.poise <= 0) this.stun(e, 2.3);
      else {
        e.t = Math.min(e.t, 0.2);
        b.play("blockHit");
      }
      return false;
    }

    this.credit(1, 5);
    e.streak++;
    e.poise -= damage * (move.heavy ? 1.1 : 0.55);
    this.harm(e, damage);
    b.flash = 1;
    this.impact(at, move.heavy ? SPARK : HIT, move.heavy ? 22 : 11);
    this.powers.flare(at, move.heavy ? 1.15 : 0.62, "gold", move.heavy ? 0.26 : 0.18);
    this.sound?.play(move.heavy ? "heavy" : "hit");
    this.hitStop = Math.max(this.hitStop, move.heavy ? 0.075 : 0.035);
    this.shake = Math.max(this.shake, move.heavy ? 0.28 : 0.1);
    this.buzz(move.heavy ? 26 : 12);
    if (e.hp <= 0) this.felled(e);
    else if (this.combo > 10 && move.heavy) this.slow(0.35, 0.35);

    if (e.role === "boss") {
      if ((e.state as EnemyState) === "broken") return true;
      /* He only gives ground once his guard is gone. */
      if (e.poise <= 0 && e.open <= 0) this.stun(e, 2.8);
      else if (e.open <= 0) {
        if (move.heavy && e.state !== "windup" && e.state !== "attack") this.reel(e, nx * 4, nz * 4);
        if (e.streak > 5) this.sidestep(e);
        return true;
      }
    } else if (e.poise <= 0 && e.role === "elite" && e.open <= 0 && e.hp > 0) {
      this.stun(e, 1.8);
      if (!move.launch) return true;
    }
    if (move.air || move.launch) {
      /* Straight up and hanging, square in front of you for the next blow. */
      e.float = move.lift < 0 ? 0 : 0.9;
      /* Each air blow lifts less, so a juggle never climbs out of frame. */
      this.knock(e, nx * move.knock, move.lift || Math.max(0.8, 3.4 - e.body.y), nz * move.knock);
    } else if (e.hp <= 0 || (move.lift > 0 && move.heavy)) this.knock(e, nx * Math.max(6, move.knock), Math.max(2.6, move.lift), nz * Math.max(6, move.knock));
    else if (e.role === "elite" && !move.heavy && e.open <= 0) return true;
    else if (this.round >= 4 && e.streak > 6 && Math.random() < this.hard.dodge) this.sidestep(e);
    else if (e.state === "dazed") {
      e.vx = nx * 1.5;
      e.vz = nz * 1.5;
      b.play(this.combo % 2 ? "staggerA" : "staggerB");
    } else this.reel(e, nx * move.knock, nz * move.knock);
    return true;
  }

  private reel(e: Enemy, vx: number, vz: number) {
    e.state = "stagger";
    e.t = 0;
    e.vx = vx;
    e.vz = vz;
    e.body.play(this.combo % 2 ? "staggerA" : "staggerB");
  }

  /** Guard broken: helpless, and open to a finisher. */
  private stun(e: Enemy, seconds: number) {
    e.state = "dazed";
    e.t = 0;
    e.open = seconds;
    e.streak = 0;
    e.poise = STATS[e.role].poise;
    e.body.spin = 0;
    e.body.y = 0;
    e.body.play("dazed");
    this.fx.ring(tmp.set(e.body.x, 1.3, e.body.z), 1.5, 0xff4a1c, 0.4, this.camera);
    this.sound?.play("counter");
  }

  /** All damage goes through here, so the boss can never skip a phase or fall
      to anything but the last finisher. */
  private harm(e: Enemy, amount: number) {
    e.hp -= amount;
    if (e.role !== "boss") return;
    const floor = e.phase === 1 ? 0.66 : e.phase === 2 ? 0.33 : 0;
    if (e.hp > floor * e.maxHp) return;
    e.hp = Math.max(1, floor * e.maxHp);
    if (e.phase === 3) {
      if (e.state !== "broken" && e.state !== "held") this.breakBoss(e);
      return;
    }
    e.phase = bossPhase((e.hp - 1) / e.maxHp);
    this.turnPhase(e);
  }

  private turnPhase(e: Enemy) {
    const b = e.body;
    e.state = "recover";
    e.t = -0.9;
    e.open = 0;
    e.poise = STATS.boss.poise;
    e.cooldown = 0.2;
    e.alert = 1.2;
    b.y = b.spin = b.flip = 0;
    b.play("backdraft");
    this.hud.line(PHASE_LINES[e.phase - 1], 3);
    this.waiting.push(...GUARDS[e.phase as 2 | 3]);
    this.nextIn = 1.4;
    this.fx.ring(tmp.set(b.x, 0.06, b.z), 9, 0xff4a5a, 0.8);
    this.sound?.play("finisher");
    this.shake = 0.6;
    this.strikeLightning();
    const d = Math.hypot(this.player.x - b.x, this.player.z - b.z) || 1;
    this.pvx = ((this.player.x - b.x) / d) * 12;
    this.pvz = ((this.player.z - b.z) / d) * 12;
    this.move = null;
    this.hurtLock = 0.35;
  }

  private breakBoss(e: Enemy) {
    e.state = "broken";
    e.t = 0;
    e.open = Infinity;
    e.vx = e.vz = 0;
    Object.assign(e.body, { y: 0, spin: 0, flip: 0, roll: 0 });
    e.body.play("kneel");
    this.locked = e;
    this.slow(0.25, 1.2);
    this.hud.line(`${BOSS_NAME} is broken. Finish it.`, 5);
    this.sound?.play("counter");
  }

  private felled(e: Enemy) {
    if (!this.waiting.length && !this.enemies.some((o) => o !== e && this.alive(o))) this.slow(0.2, 1.1);
  }

  private knock(e: Enemy, vx: number, vy: number, vz: number) {
    e.state = "knocked";
    e.t = 0;
    e.bounced = false;
    e.vx = vx;
    e.vy = vy;
    e.vz = vz;
    /* Fly the arc ahead of time, to know when the floor arrives. */
    let y = Math.max(0.01, e.body.y);
    let t = 0;
    for (let v = vy, f = e.float; y > 0 && t < 3; t += 1 / 60) {
      f -= 1 / 60;
      v -= (f > 0 && v < 3 ? 6 : 17) / 60;
      y += v / 60;
    }
    e.body.fall(t, vy < 3.2 && e.body.y < 0.3);
  }

  /** Something came down hard enough to break the roof. `force` is about 0 to 1.5. */
  private crater(x: number, z: number, force: number) {
    this.fx.crack(x, z, 1.5 + force * 2);
    this.fx.debris(x, z, Math.round(16 + force * 34), 2.6 + force * 2.8);
    this.fx.ring(tmp.set(x, 0.06, z), 1.3 + force * 1.4, PULSE, 0.4);
    this.fx.burst(tmp.set(x, 0.12, z), Math.round(12 + force * 26), 4 + force * 4, SPRAY, 0.03, tmp2.set(0, 0.5, 0));
    /* Water beaten off the roof hangs as mist. */
    for (let i = 0; i < 6; i++) this.fx.burst(tmp.set(x + Math.cos(i * 1.05) * 0.8, 0.25, z + Math.sin(i * 1.05) * 0.8), 1, 1.6, 0x0b0c0d, 0.9);
    this.shake = Math.max(this.shake, 0.3 + force * 0.42);
    this.hitStop = Math.max(this.hitStop, 0.04 + force * 0.05);
    this.sound?.play(force > 0.7 ? "finisher" : "heavy");
    this.buzz(Math.round(20 + force * 45));
  }

  private impact(at: THREE.Vector3, color: number, count: number) {
    this.fx.burst(at, Math.ceil(count * 0.7), 7, color, 0.035);
    this.fx.burst(at, Math.ceil(count * 0.4), 3.5, SPRAY, 0.022);
  }

  private damagePlayer(amount: number, fromX: number, fromZ: number, how: { by?: Enemy; low?: boolean; heavy?: boolean } = {}) {
    if (this.state !== "play" || this.exec || this.entrance > 0 || this.vault) return;
    const p = this.player;
    if (this.warding > 0 && how.by && Math.abs(angleTo(p.yaw, Math.atan2(fromX - p.x, fromZ - p.z))) < 1.7) {
      const e = how.by;
      this.powers.flare(tmp3.set((p.x + e.body.x) / 2, 1.3, (p.z + e.body.z) / 2), 2.2, "gold", 0.3);
      this.focus = Math.min(100, this.focus + 12);
      this.sound?.play("counter");
      this.shake = Math.max(this.shake, 0.25);
      if (e.role === "boss") this.reel(e, (e.body.x - p.x) * 5, (e.body.z - p.z) * 5);
      else this.knock(e, (e.body.x - p.x) * 6, 4, (e.body.z - p.z) * 6);
      return;
    }
    /* A jump clears sweeps and shockwaves, and most fists. */
    if (this.dodge <= 0 && p.y > (how.low ? 0.25 : 0.9)) return;
    if (this.dodge > 0.06) {
      this.focus = Math.min(100, this.focus + 25);
      this.slow(0.22, 0.75);
      this.sound?.play("slow");
      this.hud.line("Perfect dodge", 1);
      return;
    }
    if (this.blocking && Math.abs(angleTo(p.yaw, Math.atan2(fromX - p.x, fromZ - p.z))) < 1.4) {
      const at = tmp.set(p.x + Math.sin(p.yaw) * 0.45, 1.3, p.z + Math.cos(p.yaw) * 0.45);
      if (this.blockTime < 0.24 && how.by && can("counter", this.round)) {
        this.counterFor = 0.9;
        this.focus = Math.min(100, this.focus + 20);
        this.slow(0.25, 0.6);
        this.impact(at, 0xbfe4ff, 20);
        this.fx.ring(at, 1.4, 0xffffff, 0.3, this.camera);
        how.by.poise -= STATS[how.by.role].poise * 0.6;
        if (how.by.poise <= 0 || how.by.role !== "boss") this.stun(how.by, 1.8);
        else this.reel(how.by, 0, 0);
        this.hud.line("Countered. Hit back.", 1);
        this.buzz(30);
        return;
      }
      this.impact(at, 0xbfe4ff, 8);
      this.sound?.play("block");
      this.pvx = -Math.sin(p.yaw) * 4;
      this.pvz = -Math.cos(p.yaw) * 4;
      amount *= how.heavy ? 0.5 : 0.12;
      if (!how.heavy) {
        p.play("blockHit");
        this.hp = Math.max(1, this.hp - amount);
        return;
      }
    }
    this.hp = Math.max(0, this.hp - amount);
    this.combo = 0;
    this.path = "";
    this.hurt = 1;
    this.wall = null;
    this.airFlip = 0;
    this.shake = 0.35;
    this.sound?.play("hurt");
    this.buzz(60);
    this.impact(tmp.set(p.x, 1.3 + p.y, p.z), 0xff5a3a, 8);
    const d = Math.hypot(p.x - fromX, p.z - fromZ) || 1;
    this.pvx = ((p.x - fromX) / d) * 4;
    this.pvz = ((p.z - fromZ) / d) * 4;
    if (this.hp <= 0) return this.finish(false);
    if (!this.move?.heavy) {
      this.move = null;
      p.spin = p.flip = p.roll = 0;
      this.hurtLock = 0.3;
      p.play(Math.random() > 0.5 ? "staggerA" : "staggerB");
    }
  }

  /** A barrel going up, and everything near it. */
  private explode(prop: Prop) {
    const at = new THREE.Vector3(prop.x, 0.7, prop.z);
    prop.y = -100;
    prop.mesh.visible = false;
    this.fx.smoke(at.x, at.y, at.z, 12, 1.5, 4, 1);
    this.fx.burst(at, 60, 11, 0xff8a2a, 0.24);
    this.fx.burst(at, 40, 6, 0xffe0a0, 0.16);
    this.fx.ring(tmp.set(at.x, 0.06, at.z), 5, 0xffa648, 0.5);
    this.fx.ring(at, 2.6, 0xffe0a0, 0.3, this.camera);
    this.sound?.play("finisher");
    this.shake = 0.7;
    this.buzz(80);
    for (const e of this.enemies) {
      const dx = e.body.x - at.x;
      const dz = e.body.z - at.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 4.6 || !this.hittable(e) || e.state === "broken") continue;
      this.credit(1, 2);
      this.harm(e, 45 * (1 - d / 7));
      if (e.hp <= 0) this.felled(e);
      if (e.role === "boss") e.poise -= 40;
      else this.knock(e, (dx / d) * 11, 6, (dz / d) * 11);
    }
    const p = this.player;
    const near = Math.hypot(p.x - at.x, p.z - at.z);
    if (near < 3.4) this.damagePlayer(16, at.x, at.z);
    this.roof.panels.forEach((g, i) => {
      if (!g.broken && Math.hypot(g.x - at.x, g.z - at.z) < 4.6) this.breakGlass(i, (g.x - at.x) * 2, (g.z - at.z) * 2);
    });
    for (const o of this.roof.props) {
      const dx = o.x - at.x;
      const dz = o.z - at.z;
      const d = Math.hypot(dx, dz);
      if (o === prop || o.y < -1 || d > 4 || d < 0.01) continue;
      /* A neighbour going up a moment later reads as a chain. */
      if (o.kind === "barrel") this.fuses.push({ prop: o, t: 0.18 });
      else this.shove(o, (dx / d) * 8, (dz / d) * 8);
    }
  }
  private fuses: { prop: Prop; t: number }[] = [];

  /* ---------- finishers ---------- */

  private tens() {
    return Math.floor((this.combo + 1) / 10);
  }

  private vulnerable(e: Enemy) {
    if (!this.alive(e) || e.state === "held" || e.state === "drop") return false;
    if (e.open > 0) return true;
    if (e.role === "boss") return false;
    const share = e.hp / e.maxHp;
    return share <= 0.28 || this.tens() > this.spent || (this.chainFinish > 0 && share <= 0.65);
  }

  /** Something solid or the roof's edge close behind them, and which way. */
  private backstop(e: Enemy): number | null {
    const { x, z } = e.body;
    let best: number | null = null;
    let near = 4.5;
    for (const s of STATICS) {
      const dx = Math.max(s.x - s.hx, Math.min(s.x + s.hx, x)) - x;
      const dz = Math.max(s.z - s.hz, Math.min(s.z + s.hz, z)) - z;
      const d = Math.hypot(dx, dz);
      if (d > 0.1 && d < near) {
        near = d;
        best = Math.atan2(dx, dz);
      }
    }
    const reach = ROOF_HALF - Math.max(Math.abs(x), Math.abs(z));
    if (reach < Math.min(near, 6)) best = Math.abs(x) > Math.abs(z) ? Math.atan2(Math.sign(x), 0) : Math.atan2(0, Math.sign(z));
    return best;
  }

  private seekFinisher() {
    const p = this.player;
    let best: { kind: FinisherKind; foe: Enemy } | null = null;
    let score = Infinity;
    for (const foe of this.enemies) {
      if (!this.vulnerable(foe)) continue;
      const distance = Math.hypot(foe.body.x - p.x, foe.body.z - p.z);
      const s = distance - (foe === this.locked ? 5 : 0) - (foe.open > 0 ? 2 : 0);
      if (s >= score) continue;
      const kind = chooseFinisher({
        round: this.round, distance, airborne: foe.state === "knocked" && foe.body.y > 0.7,
        wall: this.backstop(foe) !== null, crowd: this.enemies.filter((e) => this.alive(e) && Math.hypot(e.body.x - p.x, e.body.z - p.z) < 4.4).length,
        bulletTime: this.bulletTime, bossOpen: foe.state === "broken", last: this.lastFinisher,
      });
      /* Grounded bodies are neither standing nor in the air. */
      if (!kind || foe.state === "down" || foe.state === "getup" || (foe.state === "knocked" && kind !== "aerial")) continue;
      score = s;
      best = { kind, foe };
    }
    return best;
  }

  private startFinisher() {
    const offer = this.exec ? null : this.seekFinisher();
    if (!offer) return;
    const { kind, foe } = offer;
    const scripts = FINISHERS[kind];
    const fresh = scripts.filter((o) => o.name !== this.lastScript);
    const pool = fresh.length ? fresh : scripts;
    if (this.tens() > this.spent) this.spent = this.tens();
    this.lastFinisher = kind;
    this.perform(pool[Math.floor(Math.random() * pool.length)], kind, foe, (kind === "wall" && this.backstop(foe)) || null);
    this.shot = this.frameShot(this.exec!);
    this.sound?.play("slow");
    this.slow(0.55, 0.3);
    this.buzz(40);
    if (kind === "ultimate") this.strikeLightning();
  }

  /** Takes hold of somebody and starts the script. */
  private perform(script: FinisherScript, kind: FinisherKind, foe: Enemy, out: number | null, turn = 0) {
    const p = this.player;
    this.move = null;
    this.dodge = 0;
    this.blocking = this.falling = false;
    this.buffered = null;
    this.target = foe;
    p.spin = p.flip = p.roll = 0;
    const dx = foe.body.x - p.x;
    const dz = foe.body.z - p.z;
    const yaw = out ?? Math.atan2(dx, dz);
    this.hold(foe);
    if (kind !== "aerial" && !script.grab) foe.body.play("dazed");
    const queue = script.everyone
      ? this.enemies.filter((e) => e !== foe && this.hittable(e) && Math.hypot(e.body.x - p.x, e.body.z - p.z) < 15).sort((a, b) => Math.hypot(a.body.x - p.x, a.body.z - p.z) - Math.hypot(b.body.x - p.x, b.body.z - p.z))
      : [];
    this.exec = { script, kind, foe, t: 0, beat: 0, gap: script.gap || Math.hypot(dx, dz), yaw, from: yaw, turn, queue };
    this.lastScript = script.name;
    this.cineReach = script.reach;
    this.hud.move(script.name, !script.grab || script.grand);
  }

  private hold(foe: Enemy) {
    foe.state = "held";
    foe.t = 0;
    foe.vx = foe.vy = foe.vz = 0;
    Object.assign(foe.body, { spin: 0, flip: 0, roll: 0 });
  }

  /** Throws stay in the ordinary view; finishers take it over. */
  private get filming() {
    return this.exec && (!this.exec.script.grab || this.exec.script.grand) ? this.exec : null;
  }

  /** Whoever is lying close enough to stamp on. */
  private fallen() {
    const p = this.player;
    return this.enemies.find((e) => e.state === "down" && e.hp > 0 && Math.hypot(e.body.x - p.x, e.body.z - p.z) < 2) ?? null;
  }

  private stampOn(e: Enemy, move: Move) {
    const { x, z } = e.body;
    this.credit(1, 5);
    this.harm(e, move.damage * (1 + Math.min(0.5, this.combo * 0.015)));
    e.body.flash = 1;
    e.t = 0;
    this.impact(tmp.set(x, 0.3, z), SPARK, 14);
    if (move.heavy) this.crater(x, z, 0.7);
    this.sound?.play("heavy");
    this.hitStop = Math.max(this.hitStop, 0.05);
    this.shake = Math.max(this.shake, 0.22);
    if (e.hp > 0) return;
    e.state = "dead";
    this.felled(e);
  }

  /** Close hands on someone, then throw them where the stick points. */
  private grab(wx: number, wz: number, wish: number) {
    const p = this.player;
    if (p.y > 0.05) return;
    const foe = this.pick(wx, wz, 3.4);
    if (!foe || foe.body.y > 0.2 || foe.state === "knocked" || foe.state === "broken" || foe.state === "getup" || foe.state === "dodge") return this.hud.line("Get closer to grab", 0.8);
    const facing = Math.atan2(foe.body.x - p.x, foe.body.z - p.z);
    if ((foe.role === "elite" || foe.role === "boss") && foe.open <= 0 && foe.poise > STATS[foe.role].poise * 0.5) {
      p.yaw = facing;
      this.pvx = -Math.sin(facing) * 9;
      this.pvz = -Math.cos(facing) * 9;
      this.hurtLock = 0.3;
      p.play("staggerA");
      this.sound?.play("block");
      return this.hud.line("Too strong. Wear them down first.", 1.2);
    }
    const push = Math.atan2(wx, wz);
    const back = wish > 0.5 && Math.abs(angleTo(facing, push)) > 2;
    const over = can("throws", this.round);
    const turns = (over ? ["knees", "shoulder", "hammer", "suplex"] : ["knees", "hammer"]) as (keyof typeof THROWS)[];
    const name = wish <= 0.5 ? turns[this.throws++ % turns.length] : !back ? "hammer" : over ? (this.throws++ % 2 ? "suplex" : "shoulder") : "knees";
    this.chainTimer = 0;
    p.yaw = facing;
    /* Once right round and on to where you are pointing. */
    this.perform(THROWS[name], "martial", foe, null, Math.PI * 2 + (wish > 0.5 ? angleTo(facing, push) : 0));
    this.sound?.play("swing");
  }

  /** One steady three-quarter view, whichever is the shortest turn from where
      you already are and has a clear line. Often that is no turn at all. */
  private frameShot(x: Execution) {
    const off = angleTo(x.yaw, this.camYaw);
    const p = this.player;
    const cx = (p.x + x.foe.body.x) / 2;
    const cz = (p.z + x.foe.body.z) / 2;
    const blocked = (yaw: number) => {
      const at = { x: cx - Math.sin(yaw) * (this.cineReach + 0.4), y: 1.7, z: cz - Math.cos(yaw) * (this.cineReach + 0.4) };
      return firstHit({ x: cx, y: 1.7, z: cz }, at, STATICS) !== null;
    };
    if (this.calm || this.settings.finisherCamera === "still") return this.camYaw;
    if (Math.abs(off) > 0.4 && Math.abs(off) < 1.5 && !blocked(this.camYaw)) return this.camYaw;
    const views = [0.8, -0.8, 1.25, -1.25, 2.2, -2.2].map((v) => x.yaw + v);
    const cost = (yaw: number) => Math.abs(angleTo(this.camYaw, yaw)) + (blocked(yaw) ? 4 : 0);
    return views.sort((a, b) => cost(a) - cost(b))[0];
  }

  private strikeLightning() {
    this.city.strike(this.camYaw * -1 + Math.PI / 2 + (Math.random() - 0.5));
    this.flash = 1;
    this.sound?.thunder(0.1);
  }

  private stepExecution(x: Execution, dt: number) {
    const p = this.player;
    const { script, foe } = x;
    x.t += dt;
    const during = (span: [number, number, number] | undefined) => (span ? clamp01((x.t - span[0]) / (span[1] - span[0])) : 0);
    const { rise, swing, over, drive } = script;
    if (script.grab && !swing && !over) this.trailing = Math.max(this.trailing, 0.1);
    const swung = during(swing && [...swing, 1]);
    const carried = during(over && [over[0], over[1], 1]);
    if (swing && x.t > swing[0]) {
      /* Feet planted, they go round at arm's length and take others with them. */
      const u = swung * swung * (1.6 - 0.6 * swung);
      x.yaw = x.from + x.turn * u;
      p.yaw = x.yaw;
      if (foe.state === "held") {
        foe.body.x = p.x + Math.sin(x.yaw) * (x.gap + swung * 0.45);
        foe.body.z = p.z + Math.cos(x.yaw) * (x.gap + swung * 0.45);
        foe.body.y = Math.sin(Math.min(1, swung * 3) * Math.PI * 0.5) * 0.4;
        this.bowl(foe, x.yaw);
      }
    } else if (drive && x.t > drive[0] && x.t < drive[1] && foe.state === "held") {
      /* Palm to the chest and straight on, until something stops them. */
      const v = 21 * dt;
      const fx = Math.sin(x.yaw);
      const fz = Math.cos(x.yaw);
      p.x += fx * v;
      p.z += fz * v;
      foe.body.x = p.x + fx * x.gap;
      foe.body.z = p.z + fz * x.gap;
      foe.body.y = 0.12;
      this.rush = 1;
      this.bowl(foe, x.yaw);
      this.fx.burst(tmp.set(p.x, 0.08, p.z), 3, 3, SPRAY, 0.03);
      this.powers.light(foe.body.x, 1.2, foe.body.z, "gold", 30, 9);
      const pane = this.roof.panels.findIndex((g) => !g.broken && circleBox(foe.body.x, foe.body.z, 0.5, g));
      if (pane >= 0) this.breakGlass(pane, fx * 9, fz * 9);
      if (Math.max(Math.abs(foe.body.x), Math.abs(foe.body.z)) > ROOF_HALF - 1 || STATICS.some((o) => o.h > 0.7 && circleBox(foe.body.x, foe.body.z, 0.45, o))) {
        /* Stopped dead: they take the wall as well as the blow. */
        x.t = drive[1];
        this.harm(foe, 14);
        this.crater(foe.body.x, foe.body.z, 0.8);
      }
    } else if (over && x.t > over[0] - 0.2) {
      if (over[2] > 0) x.yaw = x.from + Math.PI;
      p.yaw += angleTo(p.yaw, x.yaw) * damp(24, dt);
      if (foe.state === "held") {
        /* An arc from in front, over the head, to behind. */
        const along = Math.cos(carried * Math.PI) * x.gap;
        foe.body.x = p.x + Math.sin(x.from) * along;
        foe.body.z = p.z + Math.cos(x.from) * along;
        foe.body.y = Math.sin(carried * Math.PI) * 1.25;
      }
    } else if (!script.everyone || foe.state === "held") {
      p.yaw += angleTo(p.yaw, x.yaw) * damp(20, dt);
      const k = damp(16, dt);
      p.x += (foe.body.x - Math.sin(x.yaw) * x.gap - p.x) * k;
      p.z += (foe.body.z - Math.cos(x.yaw) * x.gap - p.z) * k;
      this.contain(p);
    }
    p.spin = during(script.spin) * Math.PI * 2 * (script.spin?.[2] ?? 0);
    p.flip = during(script.flip) * Math.PI * 2 * (script.flip?.[2] ?? 0);
    if (rise) {
      /* Up fast, hang, then down with the last blow. */
      const u = during([rise[0], rise[1], 1]);
      const lift = smooth(0, 0.18, u) * smooth(1, 0.88, u) * rise[2];
      p.y = lift;
      if (foe.state === "held") foe.body.y = Math.max(0, lift + (u > 0 && u < 1 ? 0.12 : 0));
    } else p.y += (0 - p.y) * damp(14, dt);
    if (foe.state === "held") foe.body.yaw = (over ? x.from : x.yaw) + Math.PI;

    while (x.beat < script.beats.length && x.t >= script.beats[x.beat].t) this.playBeat(x, script.beats[x.beat++]);
    if (x.t < script.length) return;
    if (foe.state === "held") this.release(x, [6, 3]);
    for (const e of this.enemies) if (e.state === "held") this.reel(e, 0, 0);
    this.exec = null;
    p.y = p.spin = p.flip = 0;
    this.pvx = this.pvz = this.pvy = 0;
    if (script.grab) return;
    /* The next one is on offer straight away, for a while. */
    if (can("deadTime", this.round)) this.chainFinish = 2.6;
    this.comboTimer = COMBO_WINDOW;
  }

  private playBeat(x: Execution, beat: Beat) {
    const p = this.player;
    if (beat.next) {
      const next = x.queue.find((e) => this.hittable(e));
      if (!next) {
        /* Nobody left standing: hold the pose a moment and hand back control. */
        x.beat = x.script.beats.length;
        x.t = Math.max(x.t, x.script.length - 0.35);
        return;
      }
      x.queue = x.queue.filter((e) => e !== next);
      x.foe = next;
      this.hold(next);
      next.body.play("dazed");
      x.yaw = Math.atan2(next.body.x - p.x, next.body.z - p.z);
      this.fx.wind(tmp.set(p.x, 1, p.z), Math.sin(x.yaw), Math.cos(x.yaw), 7, 6);
      this.rush = 1;
    }
    const { foe } = x;
    const b = foe.body;
    if (beat.clip) {
      const rest = x.script.beats.slice(x.beat).filter((b) => b.clip || b.hit);
      const next = rest.findIndex((b) => b.clip);
      p.play(beat.clip, rest.slice(0, next < 0 ? undefined : next).map((b) => b.t - beat.t));
      this.sound?.play("swing");
    }
    if (beat.foe) {
      /* Held in the air they turn slowly, all the way to the blow that drops them. */
      const drop = (x.script.beats.find((o) => o.launch)?.t ?? x.script.length) - beat.t;
      b.play(beat.foe, beat.foe === "airborne" ? [drop * 1.35] : undefined);
    }
    if (beat.hit) {
      const big = beat.hit === 2;
      const at = tmp.set(b.x - Math.sin(p.yaw) * 0.25, b.y + 1.25 * b.scale, b.z - Math.cos(p.yaw) * 0.25);
      b.flash = 1;
      this.credit(1, 1);
      this.impact(at, big ? SPARK : HIT, big ? 30 : 13);
      this.powers.flare(at, big ? 2 : 0.8, "gold", big ? 0.34 : 0.2);
      this.sound?.play(big ? "heavy" : "hit");
      this.hitStop = big ? 0.1 : 0.045;
      this.shake = Math.max(this.shake, big ? 0.45 : 0.16);
      this.buzz(big ? 45 : 15);
      if (x.script.grab) this.harm(foe, 5);
      else if (big) this.slow(x.script.everyone ? 0.5 : 0.28, x.script.everyone ? 0.16 : 0.45);
      if (x.script.everyone) {
        this.harm(foe, 110);
        if (foe.role !== "boss" && foe.hp <= 0) this.knock(foe, Math.sin(p.yaw) * 9, 3.6, Math.cos(p.yaw) * 9);
        /* The boss too: whoever is passed over must be let go, or he hangs there for good. */
        else if (foe.state === "held") this.reel(foe, Math.sin(p.yaw) * 4, Math.cos(p.yaw) * 4);
      }
    }
    if (beat.power === "arc") this.unleash("arc", p, null, beat.hit === 2);
    else if (beat.power) {
      this.powers.pillar(b.x, b.z, x.script.grand ? 2 : 1.2, "gold");
      this.powers.flare(tmp3.set(b.x, 1.2, b.z), x.script.grand ? 4.4 : 3, "gold", 0.4);
      this.crater(b.x, b.z, x.script.grand ? 1.7 : 1);
      this.sound?.play("blast");
    }
    if (beat.blast && (p.playing("slam") || p.playing("pound"))) this.crater(p.x + Math.sin(p.yaw) * 0.45, p.z + Math.cos(p.yaw) * 0.45, beat.blast > 5 ? 1.6 : 1);
    if (beat.blast) this.blast(beat.blast, foe, !!beat.launch);
    if (beat.launch && foe.state === "held") this.release(x, beat.launch);
  }

  /** Lets go of them, for good unless it is a boss who still has fight left. */
  private release(x: Execution, launch: [number, number]) {
    const { foe } = x;
    if (x.script.grab) {
      foe.state = "stagger";
      this.credit(1, 6);
      this.harm(foe, x.script.grab);
      if (foe.hp <= 0) this.felled(foe);
      /* Hurting the boss may just have turned a phase, which shakes you off. */
      if ((foe.state as EnemyState) === "stagger") this.knock(foe, Math.sin(x.yaw) * launch[0], launch[1], Math.cos(x.yaw) * launch[0]);
      return;
    }
    if (foe.role === "boss" && x.kind !== "ultimate") {
      foe.open = 0;
      foe.state = "stagger";
      this.harm(foe, 85);
      if (foe.state === "stagger") this.knock(foe, Math.sin(x.yaw) * launch[0] * 0.6, Math.max(3, launch[1] * 0.6), Math.cos(x.yaw) * launch[0] * 0.6);
      return;
    }
    foe.hp = 0;
    foe.open = 0;
    this.knock(foe, Math.sin(x.yaw) * launch[0], launch[1], Math.cos(x.yaw) * launch[0]);
    this.felled(foe);
    if (x.kind === "ultimate") {
      this.strikeLightning();
      this.slow(0.2, 2);
      this.shake = 1;
    }
  }

  /** Anyone standing where a swung body passes goes down with it. */
  private bowl(foe: Enemy, yaw: number) {
    for (const e of this.enemies) {
      if (e === foe || !this.hittable(e) || e.state === "knocked" || e.state === "broken" || Math.hypot(e.body.x - foe.body.x, e.body.z - foe.body.z) > 1.05) continue;
      this.credit(1, 2);
      this.harm(e, 14);
      e.body.flash = 1;
      this.impact(tmp.set(e.body.x, 1.1, e.body.z), HIT, 12);
      this.sound?.play("hit");
      this.shake = Math.max(this.shake, 0.2);
      if (e.hp <= 0) this.felled(e);
      if (e.role === "boss") this.reel(e, Math.cos(yaw) * 5, -Math.sin(yaw) * 5);
      else this.knock(e, (Math.cos(yaw) + Math.sin(yaw)) * 6, 4, (Math.cos(yaw) - Math.sin(yaw)) * 6);
    }
  }

  private blast(radius: number, except: Enemy, throwing: boolean) {
    const p = this.player;
    this.fx.ring(tmp.set(p.x, 0.06, p.z), radius * 1.2, PULSE, 0.6);
    this.fx.wind(tmp.set(p.x, 1, p.z), Math.sin(p.yaw), Math.cos(p.yaw), 20, radius * 0.7);
    this.sound?.play("finisher");
    for (const e of this.enemies) {
      const dx = e.body.x - p.x;
      const dz = e.body.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      if (e === except || d > radius || !this.hittable(e) || e.state === "broken") continue;
      this.credit(1, 1);
      this.harm(e, throwing ? 62 : 16);
      if (e.role === "boss") continue;
      if (throwing || e.hp <= 0) this.knock(e, (dx / d) * 11, 4.4, (dz / d) * 11);
      else this.reel(e, (dx / d) * 2, (dz / d) * 2);
    }
    this.roof.panels.forEach((g, i) => {
      if (!g.broken && circleBox(p.x, p.z, radius * 0.7, g)) this.breakGlass(i, (g.x - p.x) * 2, (g.z - p.z) * 2);
    });
  }

  /* ---------- enemies ---------- */

  private stepEnemy(e: Enemy, dt: number) {
    const b = e.body;
    const p = this.player;
    const s = STATS[e.role];
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const dist = Math.hypot(dx, dz) || 1;
    e.t += dt;
    e.alert -= dt;
    if (e.state !== "broken") e.open = Math.max(0, e.open - dt);
    if (e.state === "move") {
      e.poise = Math.min(s.poise, e.poise + dt * s.poise * 0.16);
      e.streak = 0;
    }
    e.mark.visible = false;
    const windup = this.hard.windup * e.attack.windup * 0.62;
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
          e.vx = e.vy = e.vz = 0;
          e.state = "recover";
          e.t = e.role === "boss" ? -2.2 : -0.1;
          b.play("land");
          this.fx.ring(tmp.set(b.x, 0.05, b.z), e.role === "boss" ? 5 : 1.8, SPRAY, 0.4);
          this.impact(tmp.set(b.x, 0.1, b.z), SPRAY, 10);
          this.shake = Math.max(this.shake, e.role === "boss" ? 0.6 : 0.12);
          this.sound?.play(e.role === "boss" ? "finisher" : "land");
        }
        break;
      case "move":
        this.steer(e, dt, dx, dz, dist);
        break;
      case "windup": {
        face(8);
        friction(9);
        e.mark.visible = true;
        e.mark.position.set(b.x, b.y + 2.15 * b.scale, b.z);
        e.mark.scale.setScalar(0.35 + clamp01(e.t / windup) * 0.4);
        if (e.t >= windup) this.throwAttack(e);
        break;
      }
      case "attack":
        this.stepAttack(e, dt, dx, dz, dist);
        break;
      case "block":
        face(12);
        friction(7);
        if (e.t < 0.55) {
          if (!b.playing("block") && !b.playing("blockHit")) b.play("block");
          break;
        }
        /* A blocked string is an opening for them. */
        e.state = "move";
        b.play(null);
        if (dist < 2.4 && Math.random() < this.hard.counter * s.counter) this.begins(e, e.role === "boss" ? "palms" : "elbow", 0.45);
        break;
      case "dodge": {
        friction(2.2);
        if (e.t < 0.44) break;
        e.state = "move";
        b.play(null);
        if (e.role === "boss") e.cooldown = Math.min(e.cooldown, 0.15);
        break;
      }
      case "recover":
        friction(8);
        if (e.t > 0.45) e.state = "move";
        break;
      case "stagger":
        friction(6);
        if (e.t > 0.42) {
          e.state = "move";
          e.cooldown = Math.max(e.cooldown, 0.4);
        }
        break;
      case "dazed":
        friction(6);
        if (!b.playing("dazed") && !b.playing("staggerA") && !b.playing("staggerB")) b.play("dazed");
        if (e.open <= 0) {
          e.state = "move";
          e.cooldown = 0.5;
          b.play(null);
        }
        break;
      case "broken":
        friction(9);
        face(2);
        if (!b.playing("kneel")) b.play("kneel");
        break;
      case "knocked": {
        e.float = Math.max(0, e.float - dt);
        e.vy -= (e.float > 0 && e.vy < 3 ? 6 : 17) * dt;
        b.y += e.vy * dt;
        const over = e.role !== "boss" && Math.max(Math.abs(b.x), Math.abs(b.z)) > ROOF_HALF + 0.3;
        if (b.y <= 0 && !over) {
          b.y = 0;
          if (e.vy < -12) {
            this.crater(b.x, b.z, 1.2);
            this.slow(0.32, 0.3);
          }
          if (e.vy < -4) {
            e.vy *= -0.24;
            this.impact(tmp.set(b.x, 0.1, b.z), SPRAY, 10);
            this.sound?.play("land");
          } else e.vy = 0;
          friction(5);
          if (e.t > 0.6 && Math.hypot(e.vx, e.vz) < 1.2) {
            e.state = e.hp > 0 ? "down" : "dead";
            e.t = 0;
            e.vx = e.vz = 0;
          }
        } else if (over) {
          e.hp = 0;
          if (b.y < -45) this.retire(e);
        }
        break;
      }
      case "down":
        if (e.t > (e.role === "boss" ? 0.35 : 0.8)) {
          e.state = "getup";
          e.t = 0;
          b.play("getup");
        }
        break;
      case "getup":
        if (e.t > 1.05) {
          e.state = "move";
          e.streak = 0;
          e.cooldown = 0.6;
        }
        break;
    }
    if ((e.state as EnemyState) === "gone") return;

    b.x += e.vx * dt;
    b.z += e.vz * dt;
    if (e.state === "knocked") {
      this.crash(e);
      if (e.role === "boss") this.contain(b);
    } else if (e.state !== "dead" && e.state !== "drop" && e.state !== "held") {
      this.collide(b, 0.38);
      this.contain(b);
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

    const share = e.hp / e.maxHp;
    e.bar.visible = this.alive(e) && share < 1 && e.role !== "boss" && e.state !== "held" && this.state === "play";
    if (e.bar.visible) {
      e.bar.position.set(b.x, b.y + 2.02 * b.scale, b.z);
      e.bar.scale.set(0.62 * share, 0.045, 1);
      /* Keeps the left end still as it empties. */
      e.bar.center.set(0.5 / share, 0.5);
      e.bar.material.color.set(this.vulnerable(e) ? 0xff4a1c : 0xe9e3d8);
    }
  }

  private begins(e: Enemy, name: AttackName, warning = 1) {
    e.attack = ATTACKS[name];
    e.state = "windup";
    e.t = this.hard.windup * e.attack.windup * 0.62 * (1 - warning);
    e.body.spin = 0;
    e.body.play("windup");
  }

  /** Approach, hold a ring, spread round you, and ask to attack. */
  private steer(e: Enemy, dt: number, dx: number, dz: number, dist: number) {
    const b = e.body;
    const { hard } = this;
    const boss = e.role === "boss";
    const busy = (o: Enemy) => o.state === "windup" || o.state === "attack";
    const attacking = this.enemies.filter((o) => busy(o)).length;
    const heat = 1 + Math.min(0.6, this.combo * 0.012);
    e.cooldown -= dt * heat;
    const allowed = this.state === "play" && this.entrance <= 0 && !this.exec;
    const ready = e.cooldown <= 0 && allowed && attacking < hard.attackers;
    const nx = dx / dist;
    const nz = dz / dist;
    const clear = !boss || firstHit({ x: b.x, y: 1.3, z: b.z }, { x: this.player.x, y: 1.2, z: this.player.z }, STATICS) === null;

    if (ready && clear) {
      const options = repertoire(e.role, this.round, e.phase).filter((n) => dist >= ATTACKS[n].from && dist <= ATTACKS[n].to);
      if (options.length) return this.begins(e, options[Math.floor(Math.random() * options.length)]);
    }

    const want = ready ? 1.3 : boss ? 3.2 : e.role === "striker" ? 4 : 5;
    let gx = nx * Math.max(-1, Math.min(1, (dist - want) * 0.9));
    let gz = nz * Math.max(-1, Math.min(1, (dist - want) * 0.9));
    if (!ready || !clear) {
      /* Drift toward the emptier side, so they close in from all round. */
      const mine = Math.atan2(-dx, -dz);
      let left = Math.PI;
      let right = Math.PI;
      for (const o of this.enemies) {
        if (o === e || !this.alive(o)) continue;
        const gap = angleTo(mine, Math.atan2(o.body.x - this.player.x, o.body.z - this.player.z));
        if (gap > 0) left = Math.min(left, gap);
        else right = Math.min(right, -gap);
      }
      if (Math.abs(left - right) > 0.5) e.orbit = left > right ? 1 : -1;
      const side = clear ? 0.5 : 1;
      gx += -nz * e.orbit * side;
      gz += nx * e.orbit * side;
    }
    for (const o of this.enemies) {
      if (o === e || !this.alive(o)) continue;
      const ox = b.x - o.body.x;
      const oz = b.z - o.body.z;
      const d = Math.hypot(ox, oz);
      if (d < 2.4 && d > 0.01) {
        gx += (ox / d) * (2.4 - d) * 1.3;
        gz += (oz / d) * (2.4 - d) * 1.3;
      }
    }
    /* Slide around machinery ahead rather than running on the spot. */
    for (const s of STATICS) {
      const c = circleBox(b.x + gx * 1.2, b.z + gz * 1.2, 0.7, s);
      if (!c) continue;
      gx += c.nx * 0.9 - c.nz * e.orbit * 0.9;
      gz += c.nz * 0.9 + c.nx * e.orbit * 0.9;
    }
    const g = Math.hypot(gx, gz);
    const v = g < 0.15 ? 0 : STATS[e.role].speed * hard.speed * Math.min(1, g) * (ready || dist > want + 2 ? 1 : 0.55);
    const k = damp(8, dt);
    e.vx += ((g ? gx / g : 0) * v - e.vx) * k;
    e.vz += ((g ? gz / g : 0) * v - e.vz) * k;
    b.yaw += angleTo(b.yaw, Math.atan2(dx, dz)) * damp(8, dt);
  }

  private throwAttack(e: Enemy) {
    e.state = "attack";
    e.t = 0;
    e.thrown = 0;
    const clips = [e.attack.clip, ...((e.attack as Attack).also ?? [])];
    e.body.play(clips[Math.floor(Math.random() * clips.length)], e.attack.hits, Math.random() < 0.4);
    this.sound?.play("swing");
  }

  private stepAttack(e: Enemy, dt: number, dx: number, dz: number, dist: number) {
    const b = e.body;
    const a = e.attack;
    const first = a.hits[0];
    const end = CLIPS[a.clip].length;
    if (e.t < first) {
      /* Lunges stop at arm's length rather than running you through. */
      const v = dist > 1.25 ? a.lunge : 0;
      e.vx = (dx / dist) * v;
      e.vz = (dz / dist) * v;
      b.yaw += angleTo(b.yaw, Math.atan2(dx, dz)) * damp(6, dt);
    } else {
      const k = Math.exp(-9 * dt);
      e.vx *= k;
      e.vz *= k;
    }
    if (a.leap) b.y = Math.max(0, Math.sin(clamp01(e.t / (first * (a.shock ? 1 : 1.15))) * Math.PI)) * a.leap;
    if (a.spin) b.spin = smooth(0, end * 0.7, e.t) * Math.PI * 2 * a.spin;
    while (e.thrown < a.hits.length && e.t >= a.hits[e.thrown]) {
      e.thrown++;
      if (a.shock) {
        this.fx.ring(tmp.set(b.x, 0.06, b.z), a.shock * 1.15, 0xff4a5a, 0.5);
        this.crater(b.x + Math.sin(b.yaw) * 0.45, b.z + Math.cos(b.yaw) * 0.45, 1.4);
      }
      const damage = STATS[e.role].damage * this.hard.damage * a.damage;
      if (a.cast) this.unleash(a.cast, b, e, e.thrown === a.hits.length);
      if (dist < a.reach * b.scale) this.damagePlayer(damage, b.x, b.z, { by: e, low: a.low, heavy: a.heavy });
      /* A counter may just have ended this. */
      if (e.state !== "attack") return;
    }
    if (e.t < end * (a.then ? 0.75 : 1)) return;
    b.spin = b.y = 0;
    if (a.then && dist < 2.6 && this.round >= 2) {
      e.attack = ATTACKS[a.then];
      return this.throwAttack(e);
    }
    e.state = "recover";
    e.t = 0;
    e.cooldown = (e.role === "boss" ? 0.75 - e.phase * 0.17 : this.hard.cooldown * (0.8 + Math.random() * 0.9));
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
      this.harm(e, 16);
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
        this.harm(e, 12);
      } else bounce(c);
    });
    for (const prop of this.roof.props) {
      const d = Math.hypot(prop.x - b.x, prop.z - b.z);
      if (prop.y < -1 || d > prop.r + 0.4 || b.y > 1.2 || speed < 2) continue;
      if (prop.kind === "barrel" && speed > 6) {
        this.explode(prop);
        continue;
      }
      this.shove(prop, (e.vx * 0.8) / prop.mass, (e.vz * 0.8) / prop.mass);
      e.vx *= 0.6;
      e.vz *= 0.6;
      this.impact(tmp.set(prop.x, prop.y + 0.3, prop.z), SPARK, 8);
      this.sound?.play("clang");
    }
    if (speed > 6) {
      for (const o of this.enemies) {
        if (o === e || !this.hittable(o) || o.role === "boss" || o.state === "knocked" || o.state === "drop") continue;
        if (Math.hypot(o.body.x - b.x, o.body.z - b.z) > 0.9) continue;
        this.harm(o, 10);
        o.body.flash = 1;
        this.knock(o, e.vx * 0.6, 2.5, e.vz * 0.6);
        this.sound?.play("hit");
      }
    }
  }

  /* ---------- world ---------- */

  /** `y` is how high the feet are; whatever is lower than that is cleared. */
  private collide(b: { x: number; z: number }, r: number, y = 0) {
    const push = (c: Contact | null) => {
      if (!c) return;
      b.x += c.nx * c.depth;
      b.z += c.nz * c.depth;
    };
    for (const s of STATICS) if (y < s.h) push(circleBox(b.x, b.z, r, s));
    for (const g of this.roof.panels) if (!g.broken && y < g.h) push(circleBox(b.x, b.z, r, g));
    for (const prop of this.roof.props) {
      const dx = prop.x - b.x;
      const dz = prop.z - b.z;
      const d = Math.hypot(dx, dz) || 0.01;
      const overlap = prop.r + r - d;
      if (overlap <= 0 || prop.y > 1.5 || prop.y < 0 || y > 1) continue;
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
    this.fuses = this.fuses.filter((f) => {
      f.t -= dt;
      if (f.t <= 0 && f.prop.y > -1) this.explode(f.prop);
      return f.t > 0;
    });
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

  /* ---------- camera ---------- */

  private stepCamera(realDt: number) {
    const p = this.player;
    const look = this.input.look;
    this.lookIdle = look.x || look.y ? 0 : this.lookIdle + realDt;
    if (!this.filming) this.camYaw -= look.x;
    this.camPitch = Math.max(-0.22, Math.min(1.05, this.camPitch + look.y));

    const playing = this.state === "play" || this.state === "won" || this.state === "lost";
    this.drama += ((playing ? clamp01((this.combo - 6) / 12) : 0) - this.drama) * damp(1.6, realDt);
    this.cine += ((this.filming ? 1 : 0) - this.cine) * damp(this.filming ? 5 : 3.2, realDt);
    const { cine } = this;
    if (this.filming) {
      /* Glide to the shot and hold it. Your own drag still steers, and when it
         ends the view simply stays there: nothing swings back. */
      this.shot -= look.x;
      const off = angleTo(this.camYaw, this.shot);
      const want = Math.max(-1.6, Math.min(1.6, off * 4));
      this.camTurn += (want - this.camTurn) * damp(9, realDt);
      this.camYaw += this.camTurn * realDt;
      this.lookIdle = 0;
    } else this.camTurn = 0;
    look.x = look.y = 0;
    this.shake = Math.max(0, this.shake - realDt * 1.4);

    const boss = this.entrance > 0 ? this.enemies.find((e) => e.role === "boss" && e.state !== "gone") : undefined;
    const follow = this.locked ?? boss ?? (this.settings.autoCamera ? this.pick(0, 0, 14) : null);
    if (follow && playing && !this.filming && (this.lookIdle > (this.locked ? 0.3 : 1.1) || boss)) {
      const off = angleTo(this.camYaw, Math.atan2(follow.body.x - p.x, follow.body.z - p.z));
      /* A dead zone keeps the framing still while the target is on screen. */
      const dead = this.locked || boss ? 0.12 : 0.5 - this.drama * 0.35;
      if (Math.abs(off) > dead) this.camYaw += (off - Math.sign(off) * dead) * damp(this.locked || boss ? 5 : 1.4 + this.drama, realDt);
      const rise = follow.body.y > 1 ? -0.12 : 0;
      this.camPitch += (0.2 - this.drama * 0.16 + rise - this.camPitch) * damp(0.9, realDt);
    }

    const goal = tmp.set(p.x, 1.45 + Math.max(0, p.y) * 0.65, p.z);
    if (this.filming) goal.lerp(tmp2.set(this.filming.foe.body.x, 1.35 + Math.max(0, this.filming.foe.body.y) * 0.8, this.filming.foe.body.z), 0.45);
    else if (this.target && this.move && this.hittable(this.target)) goal.lerp(tmp2.set(this.target.body.x, 1.35, this.target.body.z), 0.35);
    if (boss) goal.lerp(tmp2.set(boss.body.x, 1.7 + boss.body.y * 0.7, boss.body.z), smooth(3.4, 2.9, this.entrance) * smooth(0, 0.6, this.entrance) * 0.75);
    /* A slam pulls the eye down to where the body will hit. */
    const diving = (this.move?.lift ?? 0) < 0 && this.struck > 0;
    this.dive += ((diving ? 1 : 0) - this.dive) * damp(diving ? 12 : 2.2, realDt);
    goal.y -= this.dive * 0.95;
    const high = this.focusPoint.y;
    this.focusPoint.lerp(goal, damp(9 - cine * 6, realDt) * (this.filming ? smooth(0, 0.35, this.filming.t) : 1));
    /* Glides sideways, but never loses a body on its way down. */
    if (this.filming || diving) this.focusPoint.y = high + (goal.y - high) * damp(goal.y < high ? 20 : 5, realDt);

    /* Step back to keep a crowd in frame. */
    let crowd = 0;
    for (const e of this.enemies) if (this.alive(e) && Math.hypot(e.body.x - p.x, e.body.z - p.z) < 7) crowd++;
    const wide = Math.min(1.3, Math.max(0, crowd - 1) * 0.28);
    const yaw = this.camYaw;
    const pitch = THREE.MathUtils.lerp(this.camPitch + this.dive * 0.1, 0.06, cine);
    const reach = THREE.MathUtils.lerp(4.5 + wide - this.drama * 0.6, this.cineReach, cine);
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
    let fov = 58 + this.drama * 7 - cine * 8 + (this.bulletTime ? 5 : 0) + (this.calm ? 0 : this.rush * 9);

    /* The menu circles the hero; starting a round glides in from there. */
    this.settle = this.state === "menu" ? 0 : Math.min(1, this.settle + realDt / 1.1);
    if (this.settle < 1) {
      const k = smooth(0, 1, this.settle);
      const a = Math.PI + 0.7 + (this.calm ? 0 : Math.sin(this.weather.uTime.value * 0.07) * 0.9);
      c.position.lerp(tmp.set(p.x + Math.sin(a) * 4.4, 1.05, p.z + Math.cos(a) * 4.4), 1 - k);
      /* Off centre, so the hero stands clear of the menu text. */
      lookAt.lerp(tmp.set(p.x - Math.cos(a) * 1.15, 1.3, p.z + Math.sin(a) * 1.15), 1 - k);
      fov = 46 + (fov - 46) * k;
    }
    c.lookAt(lookAt);
    if (this.shake > 0 && !this.calm) {
      const s = this.shake ** 2 * 0.5 * (1 - cine * 0.6);
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
      c.rotateZ((Math.random() - 0.5) * s * 0.2);
    }
    c.fov += (fov - c.fov) * (this.settle < 1 ? 1 : damp(6, realDt));
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.clearView();
  }

  /** Nobody stands between the lens and the fight. */
  private clearView() {
    const c = this.camera.position;
    const tx = this.focusPoint.x - c.x;
    const tz = this.focusPoint.z - c.z;
    const l2 = tx * tx + tz * tz || 1;
    for (const e of this.enemies) {
      if (e.state === "gone") continue;
      const u = ((e.body.x - c.x) * tx + (e.body.z - c.z) * tz) / l2;
      const aside = Math.hypot(c.x + tx * clamp01(u) - e.body.x, c.z + tz * clamp01(u) - e.body.z);
      /* In a finisher the whole line is kept clear; in play, just the lens. */
      const inWay = e !== this.filming?.foe && (this.filming ? u > -0.1 && u < 0.72 && aside < 0.75 : Math.hypot(e.body.x - c.x, e.body.z - c.z) < 0.95 && e.body.y < 1.5);
      e.body.root.visible = !inWay;
    }
  }
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tmp3 = new THREE.Vector3();
const lookAt = new THREE.Vector3();
