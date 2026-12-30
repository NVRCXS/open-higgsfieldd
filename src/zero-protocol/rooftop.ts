import * as THREE from "three";

import { createPanels, GLASS_HEIGHT, ROOF_HALF, STATICS } from "./arena";
import type { GlassPanel, StaticBox } from "./arena";
import type { Weather } from "./city";
import { box, cyl, glowSprite, merge, part, radialTexture, solidMaterial } from "./parts";

const EDGE = 0xdfe6ea;
const AMBER = 0xffa040;
const RED = 0xff4a1c;
const STEEL = 0x3a444a;
const DARK = 0x161b1f;

/** Fixtures: drawn as geometry, and baked into the floor's light map. */
const FIXTURES: { x: number; z: number; r: number; color: string }[] = [
  { x: 0, z: 20.5, r: 9, color: "255,170,90" },
  { x: -18, z: -11.5, r: 7, color: "196,212,224" },
  { x: 17, z: -13.5, r: 7, color: "255,150,84" },
  { x: 18, z: 14, r: 6, color: "196,212,224" },
  { x: 13, z: 18, r: 5, color: "255,170,90" },
  { x: -14, z: 14, r: 6, color: "255,176,96" },
  { x: 22, z: 1, r: 6, color: "255,176,96" },
];

function canvas2d(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
}

function texture(canvas: HTMLCanvasElement, srgb: boolean, anisotropy: number) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Concrete, markings and baked contact shadows. */
function floorAlbedo(size: number) {
  const { canvas, ctx } = canvas2d(size);
  const s = size / (ROOF_HALF * 2);
  const at = (v: number) => (v + ROOF_HALF) * s;
  ctx.fillStyle = "#323436";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const r = (0.2 + Math.random() * 2.4) * s;
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(20,26,28,.05)" : "rgba(150,165,165,.028)";
    ctx.beginPath();
    ctx.ellipse(Math.random() * size, Math.random() * size, r, r * 0.6, Math.random() * 3, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(8,11,12,.75)";
  ctx.lineWidth = 0.05 * s;
  for (let v = -ROOF_HALF; v <= ROOF_HALF; v += 5) {
    ctx.beginPath();
    ctx.moveTo(at(v), 0);
    ctx.lineTo(at(v), size);
    ctx.moveTo(0, at(v));
    ctx.lineTo(size, at(v));
    ctx.stroke();
  }
  /* Hazard stripes in front of the access door. */
  ctx.save();
  ctx.beginPath();
  ctx.rect(at(-3), at(20.6), 6 * s, 0.7 * s);
  ctx.clip();
  for (let i = -2; i < 14; i++) {
    ctx.fillStyle = i % 2 ? "#15191a" : "#c98a2c";
    ctx.beginPath();
    ctx.moveTo(at(-3 + i * 0.5), at(21.3));
    ctx.lineTo(at(-2.5 + i * 0.5), at(21.3));
    ctx.lineTo(at(-2 + i * 0.5), at(20.6));
    ctx.lineTo(at(-2.5 + i * 0.5), at(20.6));
    ctx.fill();
  }
  ctx.restore();
  /* Wear over the paint. */
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = `rgba(40,47,49,${Math.random() * 0.4})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, Math.random() * 0.8 * s, 0.05 * s);
  }
  /* Baked ambient occlusion around every static footprint. */
  ctx.shadowColor = "rgba(0,0,0,.95)";
  ctx.shadowBlur = 0.9 * s;
  ctx.fillStyle = "#060809";
  for (const b of STATICS) for (let k = 0; k < 2; k++) ctx.fillRect(at(b.x - b.hx), at(b.z - b.hz), b.hx * 2 * s, b.hz * 2 * s);
  return canvas;
}

/** Green channel is roughness: puddles near mirror, concrete merely damp. */
function floorRoughness(size: number) {
  const { canvas, ctx } = canvas2d(size);
  const s = size / (ROOF_HALF * 2);
  ctx.fillStyle = "rgb(0,88,0)";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(0,${45 + Math.random() * 100},0,.16)`;
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, Math.random() * 1.6 * s, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = "rgb(0,9,0)";
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = (0.5 + Math.random() * 1.7) * s;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const px = x + (Math.random() - 0.5) * r * 2.4;
      const py = y + (Math.random() - 0.5) * r * 1.6;
      const pr = r * (0.4 + Math.random() * 0.5);
      ctx.moveTo(px + pr, py);
      ctx.ellipse(px, py, pr, pr * 0.7, 0, 0, 7);
    }
    ctx.fill();
  }
  /* One blur over the lot: a filter left on while drawing blurs every shape on its own. */
  ctx.filter = `blur(${0.12 * s}px)`;
  ctx.drawImage(canvas, 0, 0);
  return canvas;
}

/** Light map: pools under the fixtures and spill from the edge neon. */
function floorLight(size: number) {
  const { canvas, ctx } = canvas2d(size);
  const s = size / (ROOF_HALF * 2);
  ctx.fillStyle = "#0b1012";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";
  const pool = (x: number, z: number, r: number, color: string, a: number) => {
    const px = (x + ROOF_HALF) * s;
    const pz = (z + ROOF_HALF) * s;
    const g = ctx.createRadialGradient(px, pz, 0, px, pz, r * s);
    g.addColorStop(0, `rgba(${color},${a})`);
    g.addColorStop(0.4, `rgba(${color},${a * 0.35})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  };
  for (const f of FIXTURES) pool(f.x, f.z, f.r, f.color, 0.75);
  for (let a = 0; a < 12; a++) pool(Math.cos((a / 12) * 6.283) * 9.6, -4 + Math.sin((a / 12) * 6.283) * 9.6, 2.4, "255,160,64", 0.6);
  for (const v of [-1, 1]) {
    for (let i = -5; i <= 5; i++) {
      pool(v * 30, i * 6, 5, "196,212,224", 0.14);
      pool(i * 6, v * 30, 5, "196,212,224", 0.14);
    }
  }
  return canvas;
}

const RIPPLES = /* glsl */ `
  float zpHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 zpRipple(vec2 p, float t) {
    vec2 id = floor(p); vec2 f = fract(p) - 0.5;
    float h = zpHash(id); float age = fract(t + h);
    f -= (vec2(zpHash(id + 3.1), zpHash(id + 7.7)) - 0.5) * 0.4;
    float d = length(f);
    float ring = sin((d - age * 0.5) * 42.0) * smoothstep(0.09, 0.0, abs(d - age * 0.42)) * (1.0 - age);
    return f / max(d, 0.001) * ring;
  }`;

/* Kairos Tower's emblem: a ring, a slashed zero and a dashed walkway. Measured
   out in the shader, so its edges stay clean however close the lens comes. */
const EMBLEM = /* glsl */ `
  float zpInk(float d) { float w = max(fwidth(d), 0.004); return 1.0 - smoothstep(-w, w, d); }
  vec3 zpEmblem(vec3 ground, vec2 p, float wear) {
    float r = length(p);
    if (r > 10.0) return ground;
    vec3 c = mix(ground, vec3(0.006, 0.0104, 0.011), 0.6 * zpInk(r - 9.4));
    vec2 ab = vec2(2.0, 3.0);
    float k = length(p / ab);
    float zero = abs(k * (k - 1.0) / max(length(p / (ab * ab)), 0.02)) - 0.45;
    vec2 along = vec2(0.6402, -0.7682);
    float slash = max(abs(dot(p, vec2(-along.y, along.x))) - 0.45, abs(dot(p, along)) - 4.686);
    float white = max(zpInk(abs(r - 8.8) - 0.21), zpInk(min(zero, slash)));
    /* Twenty-two dashes, near enough 1.2 m on and 0.7 m off. */
    float dash = abs(fract(atan(p.y, p.x) * 3.50141) - 0.5) * 1.885 - 0.6;
    float amber = zpInk(max(abs(r - 6.6) - 0.11, dash));
    c = mix(c, vec3(0.584, 0.252, 0.025), amber * (0.72 + 0.28 * wear));
    return mix(c, vec3(0.323, 0.361, 0.323), white * (0.74 + 0.26 * wear));
  }`;

function floorMaterial(weather: Weather, anisotropy: number) {
  const m = new THREE.MeshStandardMaterial({
    map: texture(floorAlbedo(2048), true, anisotropy),
    roughnessMap: texture(floorRoughness(1024), false, anisotropy),
    lightMap: texture(floorLight(512), true, 1),
    lightMapIntensity: 4.2,
    metalness: 0.05,
    envMapIntensity: 1.7,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = weather.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFloor;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nvarying vec2 vFloor;\n${RIPPLES}${EMBLEM}`)
      .replace(
        "#include <normal_fragment_maps>",
        `float wet = smoothstep(0.32, 0.05, roughnessFactor);
        float near = smoothstep(26.0, 8.0, length(vViewPosition));
        vec2 rp = (zpRipple(vFloor * 2.3, uTime * 1.5) + zpRipple(vFloor * 3.7 + 5.0, uTime * 1.9)) * 0.16 * wet * near;
        rp += vec2(sin(vFloor.y * 5.0 + uTime * 2.6), sin(vFloor.x * 4.0 - uTime * 2.1)) * 0.006 * wet;
        normal = normalize((viewMatrix * vec4(rp.x, 1.0, rp.y, 0.0)).xyz);
        diffuseColor.rgb = zpEmblem(diffuseColor.rgb, vFloor - vec2(0.0, -4.0), smoothstep(0.1, 0.4, roughnessFactor)) * mix(1.0, 0.45, wet);`,
      )
      /* Rolled off: raw lamp glare off a near-mirror would flood the bloom pass. */
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular /= 1.0 + reflectedLight.directSpecular / mix(0.08, 0.55, wet * wet * wet);");
  };
  return m;
}

function buildStatic(b: StaticBox, fans: THREE.Matrix4[]): THREE.BufferGeometry[] {
  const { x, z, hx, hz, h } = b;
  const out: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: number, px: number, py: number, pz: number, glow = 0, rot?: [number, number, number]) =>
    out.push(part(g, color, { pos: [x + px, py, z + pz], glow, rot, rough: 0.34 }));
  const fan = (px: number, py: number, pz: number, r: number, wall: boolean) => {
    const m = new THREE.Matrix4().makeRotationX(wall ? Math.PI / 2 : 0);
    m.scale(new THREE.Vector3(r, 1, r)).setPosition(x + px, py, z + pz);
    fans.push(m);
  };
  /** Louvres: horizontal slats on both long faces. */
  const slats = (from: number, to: number, w: number) => {
    for (let y = from; y < to; y += 0.2) for (const s of [-1, 1]) add(box(w, 0.05, 0.08), DARK, 0, y, s * (hz + 0.03), 0, [s * 0.5, 0, 0]);
  };
  switch (b.kind) {
    case "ac":
      add(box(hx * 2, h - 0.25, hz * 2), STEEL, 0, (h - 0.25) / 2 + 0.2, 0);
      add(box(hx * 2 + 0.1, 0.12, hz * 2 + 0.1), DARK, 0, h, 0);
      slats(0.6, h - 0.4, hx * 1.7);
      for (const s of [-1, 1]) {
        add(cyl(1.05, 1.05, 0.25, 20), DARK, s * 1.25, h + 0.12, 0);
        fan(s * 1.25, h + 0.26, 0, 0.95, false);
      }
      add(box(0.5, 0.07, 0.04), EDGE, hx - 0.5, h - 0.3, hz + 0.06, 3);
      add(box(0.5, 0.07, 0.04), EDGE, hx - 0.5, h - 0.3, -hz - 0.06, 3);
      break;
    case "vent":
      add(box(hx * 2, h * 0.72, hz * 2), STEEL, 0, h * 0.36, 0);
      slats(0.4, h * 0.65, hx * 1.6);
      add(cyl(0.8, 0.95, h * 0.28, 16), DARK, -hx * 0.4, h * 0.86, 0);
      add(cyl(0.5, 0.5, h * 0.5, 12), STEEL, hx * 0.5, h * 0.95, 0);
      add(cyl(0.68, 0.5, 0.2, 12), DARK, hx * 0.5, h * 1.2, 0);
      fan(-hx * 0.4, h + 0.02, 0, 0.72, false);
      add(box(hx * 1.4, 0.08, 0.05), x > 0 ? RED : 0xffc07a, 0, h * 0.68, hz + 0.05, 3);
      add(box(hx * 1.4, 0.08, 0.05), x > 0 ? RED : 0xffc07a, 0, h * 0.68, -hz - 0.05, 3);
      break;
    case "duct": {
      const long = hx > hz;
      const n = Math.round((long ? hx : hz) * 2);
      add(box(hx * 2, h * 0.72, hz * 2), STEEL, 0, h * 0.64, 0);
      for (let i = 0; i <= n; i += 2) {
        const o = i - n / 2;
        add(long ? box(0.12, h * 0.8, hz * 2 + 0.12) : box(hx * 2 + 0.12, h * 0.8, 0.12), DARK, long ? o : 0, h * 0.62, long ? 0 : o);
        add(box(0.16, h * 0.3, 0.16), DARK, long ? o : 0, h * 0.14, long ? 0 : o);
      }
      break;
    }
    case "tank":
      add(cyl(hx, hx, h - 1.4, 24), STEEL, 0, 1 + (h - 1.4) / 2, 0);
      add(cyl(0.3, hx, 0.6, 24), DARK, 0, h - 0.1, 0);
      for (const y of [1.6, 2.7, 3.8]) add(cyl(hx + 0.05, hx + 0.05, 0.1, 24), DARK, 0, y, 0);
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(box(0.2, 1.1, 0.2), DARK, sx * 1.5, 0.55, sz * 1.5);
      add(box(0.1, 2.2, 0.5), 0xffc07a, -hx - 0.02, 2.6, 0, 2);
      break;
    case "generator":
      add(box(hx * 2, h - 0.3, hz * 2), 0x6a4a1c, 0, h / 2, 0);
      slats(0.5, h - 0.4, hx * 1.2);
      add(cyl(0.12, 0.12, 1), DARK, 1.6, h + 0.3, 0);
      add(box(0.7, 0.4, 0.05), AMBER, -1.4, h - 0.6, -hz - 0.05, 2);
      break;
    case "mast":
      add(box(1.6, 0.5, 1.6), DARK, 0, 0.25, 0);
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(cyl(0.04, 0.06, h), STEEL, sx * 0.3, h / 2, sz * 0.3);
      for (let y = 1; y < h; y += 1.1) {
        add(box(0.7, 0.05, 0.05), STEEL, 0, y, 0.3, 0, [0, 0, 0.6]);
        add(box(0.05, 0.05, 0.7), STEEL, 0.3, y, 0, 0, [0.6, 0, 0]);
      }
      add(cyl(0.9, 0.2, 0.35, 18), 0x9aa4a4, 0.6, h * 0.7, 0.2, 0, [1.2, 0, -0.5]);
      add(new THREE.SphereGeometry(0.16, 10, 8), RED, 0, h + 0.1, 0, 5);
      break;
    case "access":
      add(box(hx * 2, h, hz * 2), 0x2a3135, 0, h / 2, 0);
      add(box(hx * 2 + 0.7, 0.25, hz * 2 + 0.7), DARK, 0, h, 0);
      add(box(2.4, 2.7, 0.14), DARK, 0, 1.35, -hz - 0.02);
      add(box(1.02, 2.45, 0.1), STEEL, -0.55, 1.26, -hz - 0.1);
      add(box(1.02, 2.45, 0.1), STEEL, 0.55, 1.26, -hz - 0.1);
      add(box(2.6, 0.14, 0.12), AMBER, 0, 2.95, -hz - 0.12, 4);
      add(box(3.2, 0.1, 1.2), DARK, 0, 3.15, -hz - 0.6);
      for (const s of [-1, 1]) {
        add(box(0.07, 3.2, 0.07), EDGE, s * (hx + 0.02), 2, -hz - 0.02, 3);
        add(box(1.2, 0.8, 0.08), 0x0b1512, s * 3.3, 2.2, -hz - 0.03);
        for (let i = 0; i < 4; i++) add(box(0.7 - i * 0.12, 0.05, 0.04), EDGE, s * 3.3 - 0.1, 2.45 - i * 0.15, -hz - 0.1, 2);
      }
      add(cyl(0.09, 0.09, 5), DARK, 3.6, h + 2.4, 1);
      add(box(2, 0.9, 1.4), STEEL, -2.6, h + 0.55, 0.6);
      break;
  }
  return out;
}

export interface Prop {
  kind: "crate" | "barrel" | "cone" | "cart";
  /** Where it starts each round. */
  home: [number, number, number];
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  spin: number;
  tilt: number;
  mass: number;
}

export class Rooftop {
  readonly group = new THREE.Group();
  readonly panels: GlassPanel[] = createPanels();
  readonly props: Prop[] = [];
  private readonly glass: THREE.InstancedMesh;
  private readonly fans: THREE.InstancedMesh;
  private readonly fanBase: THREE.Matrix4[] = [];
  private readonly mist: THREE.Sprite[] = [];

  constructor(weather: Weather, high: boolean, anisotropy: number) {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOF_HALF * 2, ROOF_HALF * 2).rotateX(-Math.PI / 2),
      floorMaterial(weather, anisotropy),
    );
    floor.receiveShadow = true;

    const parts = STATICS.flatMap((b) => buildStatic(b, this.fanBase));
    /* Parapet curb, neon coping and handrail posts around the edge. */
    for (const s of [-1, 1]) {
      parts.push(part(box(60, 0.3, 0.5), DARK, { pos: [0, 0.15, s * 29.75], rough: 0.3 }));
      parts.push(part(box(0.5, 0.3, 60), DARK, { pos: [s * 29.75, 0.15, 0], rough: 0.3 }));
      parts.push(part(box(59, 0.05, 0.06), EDGE, { pos: [0, 0.3, s * 29.48], glow: 0.9 }));
      parts.push(part(box(0.06, 0.05, 59), EDGE, { pos: [s * 29.48, 0.3, 0], glow: 0.9 }));
    }
    for (const p of this.panels) {
      const long = p.hx > p.hz;
      for (const s of [-1, 1]) {
        parts.push(part(box(0.09, GLASS_HEIGHT + 0.06, 0.09), STEEL, { pos: [p.x + (long ? s * p.hx : 0), GLASS_HEIGHT / 2, p.z + (long ? 0 : s * p.hz)], rough: 0.25 }));
      }
    }
    for (let a = 0; a < 12; a++) {
      const t = (a / 12) * Math.PI * 2;
      parts.push(part(cyl(0.12, 0.16, 0.08, 10), AMBER, { pos: [Math.cos(t) * 9.6, 0.04, -4 + Math.sin(t) * 9.6], glow: 4 }));
    }
    /* Cable runs and pipework. */
    parts.push(part(cyl(0.09, 0.09, 18, 8), STEEL, { pos: [-20.8, 0.12, -1], rot: [Math.PI / 2, 0, 0] }));
    parts.push(part(cyl(0.07, 0.07, 20, 8), DARK, { pos: [9, 0.09, 22.4], rot: [0, 0, Math.PI / 2] }));
    parts.push(part(cyl(0.09, 0.09, 12, 8), STEEL, { pos: [20.7, 0.12, -10], rot: [Math.PI / 2, 0, 0] }));
    const solid = solidMaterial();
    const fixed = new THREE.Mesh(merge(parts), solid);
    fixed.castShadow = fixed.receiveShadow = true;

    const blades = [0, 1, 2, 3, 4].map((i) =>
      part(box(0.9, 0.03, 0.26), 0x0a0d0f, { pos: [Math.cos(i * 1.2566) * 0.5, 0, -Math.sin(i * 1.2566) * 0.5], rot: [0.4, i * 1.2566, 0] }),
    );
    this.fans = new THREE.InstancedMesh(merge(blades), solid, this.fanBase.length);
    this.fans.frustumCulled = false;

    this.glass = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xb4c6d0, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.12, envMapIntensity: 1.1, depthWrite: false }),
      this.panels.length,
    );
    this.glass.frustumCulled = false;
    this.resetGlass();
    this.group.add(floor, fixed, this.fans, this.glass);

    /* Loose equipment that reacts to hits. */
    const crate = merge([
      part(box(1, 0.9, 1), 0x37443a, { rough: 0.6 }),
      part(box(1.06, 0.1, 1.06), DARK, { pos: [0, 0.36, 0] }),
      part(box(1.06, 0.1, 1.06), DARK, { pos: [0, -0.36, 0] }),
      part(box(0.3, 0.14, 0.02), AMBER, { pos: [0.2, 0.05, 0.52], glow: 1.5 }),
    ]);
    const barrel = merge([
      part(cyl(0.38, 0.38, 1.05, 16), 0x5c1d12, { rough: 0.38 }),
      /* Lit band: this one goes up when shot. */
      part(cyl(0.386, 0.386, 0.1, 16), 0xff7a2a, { glow: 1.4 }),
      part(cyl(0.41, 0.41, 0.06, 16), DARK, { pos: [0, 0.2, 0] }),
      part(cyl(0.41, 0.41, 0.06, 16), DARK, { pos: [0, -0.2, 0] }),
    ]);
    const cone = merge([
      part(cyl(0.04, 0.2, 0.62, 12), 0xd2571c, { rough: 0.4 }),
      part(box(0.48, 0.05, 0.48), DARK, { pos: [0, -0.31, 0] }),
      part(cyl(0.1, 0.14, 0.13, 12), 0xdfe6e0, { pos: [0, 0.06, 0], glow: 0.3 }),
    ]);
    const cart = merge([
      part(box(1.1, 0.75, 0.6), 0x8a2f22, { rough: 0.35, pos: [0, 0.05, 0] }),
      ...[-0.2, 0, 0.2].map((y) => part(box(1, 0.03, 0.02), 0xb8c0c0, { pos: [0, y + 0.05, 0.31] })),
      part(cyl(0.03, 0.03, 0.6), STEEL, { rot: [Math.PI / 2, 0, 0], pos: [0.62, 0.38, 0] }),
    ]);
    const place = (kind: Prop["kind"], g: THREE.BufferGeometry, x: number, z: number, y: number, r: number, mass: number) => {
      const mesh = new THREE.Mesh(g, solid);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.props.push({ kind, home: [x, y, z], mesh, x, y, z, vx: 0, vy: 0, vz: 0, r, spin: Math.random() * 3, tilt: 0, mass });
    };
    for (const [x, z] of [[-13.5, -14], [-13.2, -12.7], [9, 12], [20, -9], [-9, 21]]) place("crate", crate, x, z, 0.45, 0.6, 1.5);
    for (const [x, z] of [[12.2, -14], [12.9, -13], [-17, 12], [16, 6], [-8, 14]]) place("barrel", barrel, x, z, 0.53, 0.42, 1);
    for (const [x, z] of [[-3.6, 20], [3.6, 20], [8, -14], [-8, -15]]) place("cone", cone, x, z, 0.33, 0.28, 0.4);
    place("cart", cart, 9.5, 18.6, 0.38, 0.6, 1.4);

    const soft = radialTexture([[0, "rgba(255,255,255,.5)"], [0.5, "rgba(255,255,255,.14)"], [1, "transparent"]], 128);
    for (let i = 0; i < (high ? 14 : 8); i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: soft, color: i % 3 ? 0x6b747b : 0x7a6a5a, opacity: 0.09, transparent: true, depthWrite: false }),
      );
      s.scale.set(22 + Math.random() * 14, 5 + Math.random() * 3, 1);
      s.position.set((Math.random() - 0.5) * 70, 0.6 + Math.random() * 1.6, (Math.random() - 0.5) * 70);
      this.mist.push(s);
      this.group.add(s);
    }
    for (const f of FIXTURES) {
      const halo = glowSprite(soft, new THREE.Color(`rgb(${f.color})`).getHex(), 5, 0.35);
      halo.position.set(f.x, 1.7, f.z);
      this.group.add(halo);
    }
  }

  setPanel(index: number, broken: boolean) {
    const p = this.panels[index];
    p.broken = broken;
    scratch.makeScale(broken ? 0 : p.hx * 2, broken ? 0 : GLASS_HEIGHT - 0.1, broken ? 0 : p.hz * 2).setPosition(p.x, GLASS_HEIGHT / 2 + 0.05, p.z);
    this.glass.setMatrixAt(index, scratch);
    this.glass.instanceMatrix.needsUpdate = true;
  }

  resetGlass() {
    this.panels.forEach((_, i) => this.setPanel(i, false));
  }

  resetProps() {
    for (const p of this.props) {
      [p.x, p.y, p.z] = p.home;
      p.vx = p.vy = p.vz = p.tilt = 0;
      p.mesh.visible = true;
      p.mesh.position.set(p.x, p.y, p.z);
    }
  }

  update(dt: number, time: number) {
    spin.makeRotationY(time * 9);
    this.fanBase.forEach((m, i) => this.fans.setMatrixAt(i, scratch.multiplyMatrices(m, spin)));
    this.fans.instanceMatrix.needsUpdate = true;
    for (const s of this.mist) {
      s.position.x += dt * 1.6;
      s.position.z += dt * 0.5;
      if (s.position.x > 38) s.position.x = -38;
      if (s.position.z > 38) s.position.z = -38;
    }
  }
}

const scratch = new THREE.Matrix4();
const spin = new THREE.Matrix4();
