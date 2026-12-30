import * as THREE from "three";

import type { Fighter } from "./fighter";
import type { Weather } from "./city";

/* What power looks like: waves, crescents, pillars, barriers, flares and the
   images left behind. All pooled, all lit from one clock, all additive. */

export type Hue = "gold" | "crimson";
const HUES: Record<Hue, [hot: number, edge: number]> = { gold: [0xfff1cc, 0xff8f24], crimson: [0xffd6dc, 0xff1738] };

const HEAD = /* glsl */ `
  uniform float uTime; uniform float uK; uniform float uA; uniform float uSeed; uniform vec3 uHot; uniform vec3 uEdge;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vLayer;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.6 + noise(p * 2.3 + 7.0) * 0.3 + noise(p * 5.1) * 0.1; }
  void paint(float light, float heat) {
    gl_FragColor = vec4(mix(uEdge, uHot, clamp(heat, 0.0, 1.0)) * max(0.0, light) * uA, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const VERTEX = /* glsl */ `
  attribute float layer; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vLayer;
  void main() {
    vUv = uv; vLayer = layer; vN = normalMatrix * normal;
    vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

/** A crescent drawn by a kick: the head races along it and the tail burns out. */
const ARC = /* glsl */ `
  void main() {
    float head = uK * 1.9, s = vUv.x;
    float lit = smoothstep(head - 0.95, head - 0.05, s) * smoothstep(head + 0.02, head - 0.03, s);
    float streak = 0.45 + 0.75 * fbm(vec2(s * 5.0 - uTime * 3.0, vUv.y * 9.0 + uSeed));
    float edge = pow(vUv.y, 3.0) + 0.35 * exp(-abs(vUv.y - 0.72) * 18.0);
    float ends = smoothstep(0.0, 0.12, s) * smoothstep(1.0, 0.9, s);
    paint(lit * ends * streak * (0.2 * vUv.y + edge * 1.25), edge * 0.75);
  }`;
/** Fire that leans the way it travels. */
const WAVE = /* glsl */ `
  void main() {
    float u = vUv.x * 2.0 - 1.0, v = vUv.y, e = 1.0 - abs(u);
    float n = fbm(vec2(u * 3.6 + vLayer * 9.0 + uSeed, v * 1.9 - uTime * 4.6));
    float tongue = smoothstep(0.0, 0.34, (n * 1.45 - 0.14) * (0.4 + e) - v * 0.66);
    float root = exp(-v * 5.5) * e;
    float light = (tongue * (0.3 + 0.55 * n) + root * 0.5) * smoothstep(0.0, 0.3, e) * (1.0 - vLayer * 0.27);
    paint(light, tongue * (0.62 - v * 1.1) + root * 0.35);
  }`;
const PILLAR = /* glsl */ `
  void main() {
    float n = fbm(vec2(floor(vUv.x * 26.0) * 0.7 + uSeed, vUv.y * 1.6 - uTime * 7.0));
    float beam = pow(n, 4.0) * 3.0 * pow(1.0 - vUv.y, 0.8) + exp(-vUv.y * 11.0) * 0.35;
    float face = abs(dot(normalize(vN), normalize(vV)));
    paint(beam * (0.25 + 0.55 * face) * pow(1.0 - uK, 1.4), n * n * face * 0.9);
  }`;
const SHIELD = /* glsl */ `
  float cell(vec2 p) {
    p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(fract(p) - 0.5);
    return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
  }
  void main() {
    vec2 c = abs(vUv - 0.5) * 2.0;
    float rim = pow(max(c.x, c.y), 9.0);
    float web = smoothstep(0.1, 0.0, cell(vec2(vUv.x * 11.0, vUv.y * 7.0)));
    float sheen = exp(-abs(vUv.y - fract(uTime * 0.9)) * 12.0);
    float open = smoothstep(0.0, 0.14, uK) * smoothstep(1.0, 0.82, uK);
    paint((rim * 0.5 + web * (0.14 + sheen * 0.6) + 0.02 + sheen * 0.06) * open * smoothstep(1.0, 0.93, max(c.x, c.y)), sheen * 0.6 + rim * 0.4);
  }`;
const FLARE_VERTEX = /* glsl */ `
  uniform float uSeed; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vLayer;
  void main() {
    vUv = uv; vN = vV = vec3(0.0); vLayer = 0.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float c = cos(uSeed), s = sin(uSeed), size = length(modelMatrix[0].xyz);
    mv.xy += mat2(c, s, -s, c) * position.xy * size;
    mv.z += 0.35;
    gl_Position = projectionMatrix * mv;
  }`;
/** The star a clean hit leaves on the eye. */
const FLARE = /* glsl */ `
  void main() {
    vec2 p = vUv * 2.0 - 1.0; float d = length(p);
    vec2 q = abs(p), r = abs(vec2(p.x + p.y, p.x - p.y)) * 0.7071;
    float rays = exp(-q.x * 26.0 - q.y * 2.4) + exp(-q.y * 26.0 - q.x * 2.4) + 0.5 * (exp(-r.x * 34.0 - r.y * 4.2) + exp(-r.y * 34.0 - r.x * 4.2));
    float ring = exp(-abs(d - uK * 0.95) * 26.0) * (1.0 - uK);
    float core = exp(-d * d * 34.0);
    paint((rays * 0.8 + core * 0.95 + ring * 0.4) * pow(1.0 - uK, 1.8) * smoothstep(1.0, 0.8, d), core * 0.8 + rays * 0.35);
  }`;
const GHOST_VERTEX = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vLayer;
  void main() {
    vec3 transformed = position; vec3 objectNormal = normal;
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    vUv = vec2(0.0); vLayer = 0.0; vN = normalMatrix * objectNormal;
    vec4 mv = modelViewMatrix * vec4(transformed, 1.0); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const GHOST = /* glsl */ `
  void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.7);
    paint((0.04 + f * 0.62) * pow(1.0 - uK, 1.3), f * 0.35);
  }`;

function arcGeometry() {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const a = -1.15 + s * 3.7;
    const inner = 1 - 0.46 * Math.sin(Math.PI * s) ** 0.7;
    for (const [r, v] of [[inner, 0], [(inner + 1) / 2, 0.5], [1, 1]]) {
      position.push(0, Math.sin(a) * r, Math.cos(a) * r);
      uv.push(s, v);
    }
    if (i === N) break;
    for (const k of [0, 1]) {
      const q = i * 3 + k;
      index.push(q, q + 3, q + 1, q + 1, q + 3, q + 4);
    }
  }
  return build(position, uv, index);
}

function waveGeometry() {
  const position: number[] = [];
  const uv: number[] = [];
  const layer: number[] = [];
  const index: number[] = [];
  const [U, V] = [18, 7];
  for (let l = 0; l < 3; l++) {
    const base = position.length / 3;
    for (let i = 0; i <= U; i++) {
      for (let j = 0; j <= V; j++) {
        const u = (i / U) * 2 - 1;
        const v = j / V;
        /* Swept back like a bow wave, and curling over at the crest. */
        position.push(u * (1 + l * 0.12), v * (1 - u * u * 0.62) * (1 - l * 0.17), -u * u * 0.75 - l * 0.34 + Math.sin(v * 1.9) * 0.3);
        uv.push(i / U, v);
        layer.push(l);
        if (i < U && j < V) {
          const q = base + i * (V + 1) + j;
          index.push(q, q + V + 1, q + 1, q + 1, q + V + 1, q + V + 2);
        }
      }
    }
  }
  return build(position, uv, index, layer);
}

function build(position: number[], uv: number[], index: number[], layer?: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("layer", new THREE.Float32BufferAttribute(layer ?? uv.filter((_, i) => i % 2).fill(0), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const flat = (g: THREE.BufferGeometry) => g.setAttribute("layer", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));

interface Glow {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  age: number;
  /** Infinite for things that are ended by hand. */
  life: number;
  grow?: (k: number, mesh: THREE.Mesh) => void;
}

export class Powers {
  readonly group = new THREE.Group();
  /** One lamp that whatever burns brightest carries, so the wet roof answers. */
  readonly lamp = new THREE.PointLight(0xffa040, 0, 15, 1.7);
  private readonly pools: Record<"arc" | "wave" | "pillar" | "shield" | "flare" | "ghost", Glow[]>;
  private lampFade = 6;

  constructor(weather: Weather, bones: number) {
    const material = (fragment: string, vertex = VERTEX) =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: weather.uTime, uK: { value: 0 }, uA: { value: 1 }, uSeed: { value: 0 }, uHot: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() } },
        vertexShader: vertex, fragmentShader: `${HEAD}${fragment}`,
        /* Adds light but claims no cover, so a reflection of it lets the sky through. */
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
    const pool = (n: number, geometry: THREE.BufferGeometry, fragment: string, vertex?: string): Glow[] =>
      Array.from({ length: n }, () => ({ mesh: new THREE.Mesh(geometry, material(fragment, vertex)), age: 1, life: 0 }));
    const ghosts: Glow[] = Array.from({ length: 6 }, () => {
      const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material(GHOST, GHOST_VERTEX));
      const skeleton = new THREE.Skeleton(Array.from({ length: bones }, () => new THREE.Bone()));
      skeleton.computeBoneTexture();
      /* The pose is copied in once and must not be recomputed. */
      skeleton.update = () => {};
      mesh.skeleton = skeleton;
      mesh.updateMatrixWorld = () => {};
      mesh.material.side = THREE.FrontSide;
      return { mesh, age: 1, life: 0 };
    });
    this.pools = {
      arc: pool(6, arcGeometry(), ARC), wave: pool(6, waveGeometry(), WAVE),
      pillar: pool(4, flat(new THREE.CylinderGeometry(1, 0.82, 1, 30, 1, true).translate(0, 0.5, 0)), PILLAR),
      shield: pool(2, flat(new THREE.CylinderGeometry(1.2, 1.2, 2.3, 26, 1, true, -1.15, 2.3).translate(0, 1.15, 0)), SHIELD),
      flare: pool(12, flat(new THREE.PlaneGeometry(2, 2)), FLARE, FLARE_VERTEX), ghost: ghosts,
    };
    for (const g of Object.values(this.pools).flat()) {
      g.mesh.visible = false;
      g.mesh.frustumCulled = false;
      this.group.add(g.mesh);
    }
    this.group.add(this.lamp);
  }

  private take(kind: keyof Powers["pools"], hue: Hue, life: number, alpha = 1) {
    const list = this.pools[kind];
    const g = list.find((o) => !o.mesh.visible) ?? list.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
    const u = g.mesh.material.uniforms;
    u.uHot.value.set(HUES[hue][0]);
    u.uEdge.value.set(HUES[hue][1]);
    u.uK.value = 0;
    u.uA.value = alpha;
    u.uSeed.value = Math.random() * 40;
    g.age = 0;
    g.life = life;
    g.grow = undefined;
    g.mesh.visible = true;
    return g;
  }

  /** `tilt` 0 stands the crescent up along the way you face; PI/2 lays it flat. */
  arc(x: number, y: number, z: number, yaw: number, size: number, hue: Hue, tilt = 0, alpha = 1) {
    const { mesh } = this.take("arc", hue, 0.42, alpha);
    mesh.position.set(x, y, z);
    mesh.rotation.set(0, yaw, tilt, "YXZ");
    mesh.scale.setScalar(size);
  }

  /** Runs until `end` is called on it. */
  wave(hue: Hue, width: number, height: number) {
    /* Three sheets of fire stack up when seen from behind, all the more when tall. */
    const g = this.take("wave", hue, Infinity, height > 2 ? 0.42 : 0.85);
    const seed = g.mesh.material.uniforms.uSeed.value;
    g.mesh.scale.set(width, height, width);
    return {
      mesh: g.mesh,
      recolour: (to: Hue) => {
        g.mesh.material.uniforms.uHot.value.set(HUES[to][0]);
        g.mesh.material.uniforms.uEdge.value.set(HUES[to][1]);
      },
      /* Unless the pool has since given it to somebody else. */
      end: () => void (g.mesh.material.uniforms.uSeed.value === seed && (g.mesh.visible = false)),
    };
  }

  pillar(x: number, z: number, size: number, hue: Hue) {
    const g = this.take("pillar", hue, 0.7);
    g.mesh.position.set(x, 0, z);
    g.grow = (k, m) => m.scale.set(size * (0.35 + 0.75 * k ** 0.4), size * 4.6 * Math.min(1, k * 6), size * (0.35 + 0.75 * k ** 0.4));
    g.grow(0, g.mesh);
    this.light(x, 1.2, z, hue, 60 * size);
  }

  shield(life: number, hue: Hue) {
    return this.take("shield", hue, life).mesh;
  }

  flare(at: THREE.Vector3, size: number, hue: Hue, life = 0.26) {
    const g = this.take("flare", hue, life);
    g.mesh.position.copy(at);
    g.mesh.scale.setScalar(size);
  }

  ghost(body: Fighter, hue: Hue) {
    const g = this.take("ghost", hue, 0.36, 0.7);
    body.imprint(g.mesh as unknown as THREE.SkinnedMesh);
  }

  light(x: number, y: number, z: number, hue: Hue, power: number, fade = 6) {
    if (power < this.lamp.intensity) return;
    this.lamp.position.set(x, y, z);
    this.lamp.color.set(HUES[hue][1]);
    this.lamp.intensity = power;
    this.lampFade = fade;
  }

  clear() {
    for (const g of Object.values(this.pools).flat()) g.mesh.visible = false;
    this.lamp.intensity = 0;
  }

  step(dt: number) {
    this.lamp.intensity *= Math.exp(-this.lampFade * dt);
    for (const g of Object.values(this.pools).flat()) {
      if (!g.mesh.visible) continue;
      g.age += dt;
      const k = g.age / g.life;
      g.mesh.material.uniforms.uK.value = Math.min(1, k);
      if (k >= 1) g.mesh.visible = false;
      else g.grow?.(k, g.mesh);
    }
  }
}
