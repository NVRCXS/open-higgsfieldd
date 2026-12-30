import * as THREE from "three";

import { mulberry } from "./city";
import type { Weather } from "./city";

/* Pools allocated once. Rain, splashes, sparks and glass are all animated in
   vertex shaders from a clock, so bullet time slows them for free and the CPU
   only writes when something is spawned. */

/* Three only expands an include that starts its own line. */
const OUTPUT = "\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n";
const RAIN_BOX = new THREE.Vector3(34, 22, 34);

function rain(count: number, uniforms: Record<string, THREE.IUniform>) {
  const seed = new Float32Array(count * 9);
  const corner = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 3; k++) {
      seed.set(s, i * 9 + k * 3);
      corner[i * 3 + k] = k;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(seed, 3));
  g.setAttribute("corner", new THREE.BufferAttribute(corner, 1));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uBox: { value: RAIN_BOX } },
      vertexShader: /* glsl */ `
        attribute float corner; uniform vec3 uDrift; uniform vec3 uFall; uniform vec3 uBox; uniform float uStretch; uniform vec4 uPush;
        varying float vA;
        void main() {
          vec3 p = position * uBox + uDrift * (0.85 + 0.3 * fract(position.x * 91.0));
          p = mod(p - cameraPosition, uBox) - uBox * 0.5 + cameraPosition;
          /* A fast dodge punches a hole in the rain. */
          vec3 away = p - uPush.xyz; float near = length(away);
          p += away / max(near, 0.05) * uPush.w * smoothstep(3.2, 0.2, near) * 1.7;
          vec3 dir = normalize(uFall);
          vec3 view = p - cameraPosition;
          vec3 side = normalize(cross(dir, view));
          float d = length(view);
          p += corner > 1.5 ? -dir * uStretch : side * (corner - 0.5) * (0.010 + d * 0.0011);
          vA = (corner > 1.5 ? 0.0 : 1.0) * smoothstep(0.6, 3.0, d) * smoothstep(17.0, 9.0, d);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFlash; varying float vA;
        void main() { gl_FragColor = vec4(vec3(0.42, 0.55, 0.56) * (1.0 + uFlash * 2.0), vA * 0.36); ${OUTPUT} }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

function splashes(count: number, uniforms: Record<string, THREE.IUniform>) {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  g.index = quad.index;
  g.setAttribute("position", quad.attributes.position);
  const seed = new Float32Array(count * 2).map(() => Math.random());
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 2));
  g.instanceCount = count;
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec2 seed; uniform float uTime; uniform vec3 uFocus; varying vec2 vP; varying float vAge;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float t = uTime * 3.2 + seed.x * 17.0; float cycle = floor(t); vAge = fract(t);
          vec2 at = vec2(h(cycle * 1.3 + seed.y * 77.0), h(cycle * 2.1 + seed.x * 53.0)) * 26.0;
          at = mod(at - uFocus.xz, 26.0) - 13.0 + uFocus.xz;
          float size = 0.05 + vAge * 0.2;
          if (abs(at.x) > 29.4 || abs(at.y) > 29.4) size = 0.0;
          vP = position.xz * 2.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(at.x + position.x * size, 0.015, at.y + position.z * size, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying float vAge;
        void main() {
          float ring = smoothstep(0.3, 0.0, abs(length(vP) - 0.7));
          gl_FragColor = vec4(vec3(0.5, 0.64, 0.64), ring * (1.0 - vAge) * 0.4); ${OUTPUT} }`,
      transparent: true, depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

const SPARKS = 420;
const SHARDS = 260;
const RINGS = 8;
const STREAKS = 150;
const CRACKS = 6;
const PUFFS = 56;
/** Smoke rolls its own dice. The fight's are counted: one draw more here and
    every enemy would choose differently. */
const chance = mulberry(77);

/** Broken concrete seen from above: a crushed heart and jagged arms. */
function crackTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const x = c.getContext("2d")!;
  const heart = x.createRadialGradient(256, 256, 0, 256, 256, 120);
  heart.addColorStop(0, "rgba(4,4,5,.9)");
  heart.addColorStop(1, "rgba(4,4,5,0)");
  x.fillStyle = heart;
  x.fillRect(0, 0, 512, 512);
  const arm = (px: number, py: number, a: number, width: number, left: number) => {
    while (left > 0 && width > 0.5) {
      const step = 9 + Math.random() * 20;
      const nx = px + Math.cos(a) * step;
      const ny = py + Math.sin(a) * step;
      /* A pale lip beside each dark split gives it depth. */
      for (const [shift, style, w] of [[1.4, "rgba(74,71,66,.5)", width], [0, "rgba(3,3,4,.95)", width]] as const) {
        x.strokeStyle = style;
        x.lineWidth = w;
        x.beginPath();
        x.moveTo(px + shift, py + shift);
        x.lineTo(nx + shift, ny + shift);
        x.stroke();
      }
      if (Math.random() < 0.13) arm(nx, ny, a + (Math.random() < 0.5 ? 0.8 : -0.8), width * 0.6, left * 0.5);
      [px, py] = [nx, ny];
      a += (Math.random() - 0.5) * 0.55;
      width *= 0.9;
      left -= step;
    }
  };
  for (let i = 0; i < 14; i++) arm(256, 256, (i / 14) * Math.PI * 2 + Math.random() * 0.3, 5 + Math.random() * 4, 130 + Math.random() * 110);
  /* Slabs snap off between the arms, so it reads as broken plate, not roots. */
  for (const r of [46, 88, 142]) {
    for (let i = 0; i < 14; i++) {
      if (Math.random() < r / 330) continue;
      const at = (k: number, d: number) => [256 + Math.cos((k / 14) * Math.PI * 2) * d, 256 + Math.sin((k / 14) * Math.PI * 2) * d] as const;
      const near = r * (0.85 + Math.random() * 0.3);
      const corners = [at(i, near), at(i + 0.5, near * 1.12), at(i + 1, r * (0.85 + Math.random() * 0.3))];
      x.fillStyle = `rgba(3,3,4,${0.15 + Math.random() * 0.4})`;
      x.strokeStyle = "rgba(3,3,4,.95)";
      x.lineWidth = 1.5 + Math.random() * 2.5;
      x.beginPath();
      for (const p of corners) x.lineTo(...p);
      x.stroke();
      x.lineTo(...at(i + 1, r * 0.55));
      x.lineTo(...at(i, r * 0.55));
      x.fill();
    }
  }
  return new THREE.CanvasTexture(c);
}

export class Effects {
  readonly group = new THREE.Group();
  readonly drift = new THREE.Vector3();
  /** xyz is where the air was split, w how hard. */
  readonly push = new THREE.Vector4();
  readonly fall = new THREE.Vector3(3.2, -15, 1.1);
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly rainMesh: THREE.Mesh;
  private readonly clock: Weather["uTime"];
  private readonly sparks: { g: THREE.InstancedBufferGeometry; next: number };
  private readonly smokes: { g: THREE.InstancedBufferGeometry; next: number };
  /** Share of smoke and rain to draw. */
  private share = 1;
  private readonly shards: { g: THREE.InstancedBufferGeometry; next: number };
  private readonly streaks: { g: THREE.InstancedBufferGeometry; next: number };
  private readonly cracks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private nextCrack = 0;
  private readonly rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; size: number; life: number }[] = [];

  constructor(weather: Weather, drops: number) {
    this.clock = weather.uTime;
    this.uniforms = {
      ...(weather as unknown as Record<string, THREE.IUniform>),
      uDrift: { value: this.drift }, uFall: { value: this.fall }, uStretch: { value: 0.5 }, uPush: { value: this.push }, uFocus: { value: new THREE.Vector3() },
    };
    this.rainMesh = rain(drops, this.uniforms);
    this.group.add(this.rainMesh, splashes(drops > 2000 ? 260 : 140, this.uniforms));

    const pool = (g: THREE.BufferGeometry, n: number, sizes: Record<string, number>, instanced: boolean) => {
      for (const [name, size] of Object.entries(sizes)) {
        const a = instanced ? new THREE.InstancedBufferAttribute(new Float32Array(n * size), size) : new THREE.BufferAttribute(new Float32Array(n * size), size);
        a.setUsage(THREE.DynamicDrawUsage);
        if (name === "born") (a.array as Float32Array).fill(-100);
        g.setAttribute(name, a);
      }
    };
    const card = new THREE.PlaneGeometry(1, 1);
    const cards = () => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = card.index;
      g.setAttribute("position", card.attributes.position);
      return g;
    };
    const pg = cards();
    pool(pg, SPARKS, { origin: 3, vel: 3, tone: 3, born: 1, life: 1, size: 1 }, true);
    pg.instanceCount = SPARKS;
    const sparks = new THREE.Mesh(
      pg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        /* A spark is a short streak along its own path, and skips once off the roof. */
        vertexShader: /* glsl */ `
          attribute vec3 origin; attribute vec3 vel; attribute vec3 tone; attribute float born; attribute float life; attribute float size;
          uniform float uTime; varying vec3 vC; varying float vA; varying vec2 vP;
          vec3 path(float t) {
            vec3 p = origin + vel * (1.0 - exp(-t * 2.5)) / 2.5; p.y -= 4.2 * t * t;
            if (p.y < 0.03) p.y = 0.03 + (0.03 - p.y) * 0.32;
            return p;
          }
          void main() {
            float t = uTime - born; float k = t / max(life, 0.001);
            vP = position.xy * 2.0;
            vA = k >= 0.0 && k < 1.0 ? 1.0 - k * k : 0.0;
            /* Bright metal starts white and cools; water keeps its colour. */
            float hot = smoothstep(0.25, 0.7, tone.r - tone.b);
            vC = mix(tone, mix(vec3(2.6, 1.7, 0.8), tone * vec3(1.5, 0.75, 0.4), smoothstep(0.0, 0.4, k)), hot);
            vec4 a = viewMatrix * vec4(path(t), 1.0), b = viewMatrix * vec4(path(max(0.0, t - mix(0.012, 0.055, hot))), 1.0);
            vec2 along = a.xy - b.xy; float len = length(along); float wide = mix(size, min(size * 0.5, 0.035) + size * 0.06, hot) * (1.0 - k * 0.5);
            along = len > 1e-4 ? along / len : vec2(0.0, 1.0);
            vec4 mv = mix(b, a, position.y + 0.5);
            mv.xy += (along * position.y + vec2(-along.y, along.x) * position.x) * wide;
            gl_Position = vA > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC; varying float vA; varying vec2 vP;
          void main() {
            float d = length(vP * vec2(1.0, 0.92));
            gl_FragColor = vec4(vC * pow(max(0.0, 1.0 - d), 1.6) * vA * 2.2, 1.0); ${OUTPUT} }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    sparks.frustumCulled = false;
    this.sparks = { g: pg, next: 0 };

    const mg = cards();
    pool(mg, PUFFS, { origin: 3, vel: 3, born: 1, life: 1, size: 1, fire: 1 }, true);
    mg.instanceCount = PUFFS;
    const smoke = new THREE.Mesh(
      mg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec3 origin; attribute vec3 vel; attribute float born; attribute float life; attribute float size; attribute float fire;
          uniform float uTime; varying vec2 vP; varying float vK; varying float vSeed; varying float vFire; varying float vY;
          void main() {
            float t = uTime - born; vK = t / max(life, 0.001); vSeed = fract(born * 7.13 + size * 3.7) * 40.0; vFire = fire; vP = position.xy * 2.0;
            vec3 p = origin + vel * (1.0 - exp(-t * 2.8)) / 2.8 + vec3(0.5, 0.0, 0.18) * t * t * 0.35;
            p.y += t * 0.32;
            float wide = size * (0.35 + 1.0 * (1.0 - exp(-t * 2.6)));
            vec4 mv = viewMatrix * vec4(p, 1.0);
            mv.xy += position.xy * wide;
            vY = p.y + position.y * wide;
            gl_Position = vK >= 0.0 && vK < 1.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vP; varying float vK; varying float vSeed; varying float vFire; varying float vY;
          float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
          void main() {
            float d = dot(vP, vP);
            if (d > 1.0) discard;
            float n = noise(vP * 1.9 + vSeed + vK) * 0.62 + noise(vP * 4.3 - vSeed) * 0.38;
            /* Eaten away from the thin parts as it ages, not simply faded. */
            float body = smoothstep(0.12 + vK * 0.62, 0.5 + vK * 0.55, n + (1.0 - d) * 0.45);
            float a = body * min(1.0, (1.0 - d) * 1.7) * (1.0 - vK * vK) * mix(0.56, 0.85, vFire) * smoothstep(-0.05, 0.3, vY);
            vec3 c = mix(vec3(0.06, 0.075, 0.105), vec3(0.27, 0.29, 0.33), clamp(0.5 + vP.y * 0.4 + (n - 0.5), 0.0, 1.0));
            c *= mix(vec3(1.0), vec3(0.8, 0.42, 0.2), vFire * (1.0 - vK));
            c += vec3(1.0, 0.24, 0.03) * vFire * pow(max(0.0, 1.0 - vK * 1.9), 1.5) * n * n * 4.2;
            gl_FragColor = vec4(c, a); ${OUTPUT} }`,
        transparent: true, depthWrite: false,
      }),
    );
    smoke.frustumCulled = false;
    this.smokes = { g: mg, next: 0 };

    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.5, -0.3, 0, 0.05, 0.6, 0], 3));
    pool(sg, SHARDS, { origin: 3, vel: 3, spin: 3, born: 1, size: 1 }, true);
    sg.instanceCount = SHARDS;
    const shardMesh = new THREE.Mesh(
      sg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec3 origin; attribute vec3 vel; attribute vec3 spin; attribute float born; attribute float size;
          uniform float uTime; varying float vA; varying float vS; varying float vStone;
          void main() {
            float t = uTime - born;
            float land = (vel.y + sqrt(vel.y * vel.y + 19.6 * max(origin.y, 0.0))) / 9.8;
            float inside = step(max(abs(origin.x + vel.x * land), abs(origin.z + vel.z * land)), 30.0);
            float m = mix(t, min(t, land), inside);
            vec3 a = spin * m; vec3 c = cos(a), s = sin(a);
            vec3 q = position * size;
            q = vec3(q.x, c.x * q.y - s.x * q.z, s.x * q.y + c.x * q.z);
            q = vec3(c.y * q.x + s.y * q.z, q.y, -s.y * q.x + c.y * q.z);
            if (inside > 0.5 && t > land) q.y *= 0.08;
            vec3 p = origin + vel * m; p.y -= 4.9 * m * m;
            if (inside > 0.5) p.y = max(p.y, 0.02);
            vA = smoothstep(7.0, 5.0, t); vStone = spin.z;
            vS = 0.35 + 0.65 * abs(sin(a.x + a.y * 1.7));
            gl_Position = t < 7.0 ? projectionMatrix * viewMatrix * vec4(p + q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: `varying float vA; varying float vS; varying float vStone; void main() { gl_FragColor = vec4(mix(vec3(0.5, 0.86, 0.78), vec3(0.17, 0.165, 0.155), vStone) * vS, vA * mix(0.6, 1.0, vStone)); ${OUTPUT} }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    shardMesh.frustumCulled = false;
    this.shards = { g: sg, next: 0 };
    this.group.add(smoke, sparks, shardMesh);

    const wg = new THREE.InstancedBufferGeometry();
    const strip = new THREE.PlaneGeometry(1, 1, 14, 1).translate(0.5, 0, 0);
    wg.index = strip.index;
    wg.setAttribute("position", strip.attributes.position);
    pool(wg, STREAKS, { origin: 3, vel: 3, helix: 4, born: 1, life: 1 }, true);
    wg.instanceCount = STREAKS;
    const windMesh = new THREE.Mesh(
      wg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        /* Each streak runs along its velocity while winding round it. */
        vertexShader: /* glsl */ `
          attribute vec3 origin; attribute vec3 vel; attribute vec4 helix; attribute float born; attribute float life;
          uniform float uTime; varying float vA; varying float vX;
          vec3 path(float d, vec3 f, vec3 s, vec3 u) {
            float a = helix.y + d * helix.w; float r = helix.x * (0.8 + d * 0.07);
            return origin + f * d + (s * cos(a) + u * sin(a)) * r;
          }
          void main() {
            float t = (uTime - born) / max(life, 0.001);
            float reach = length(vel); vec3 f = vel / max(reach, 0.001);
            vec3 s = normalize(cross(vec3(0.0, 1.0, 0.0), f + vec3(0.001, 0.0, 0.0))); vec3 u = cross(f, s);
            float head = reach * (1.0 - pow(1.0 - clamp(t, 0.0, 1.0), 2.4));
            float d = max(0.0, head - position.x * helix.z * (0.3 + t));
            vec3 p = path(d, f, s, u); vec3 q = path(d + 0.05, f, s, u);
            vec3 side = normalize(cross(q - p, p - cameraPosition));
            p += side * position.y * 0.022 * sin(3.14159 * position.x); p.y = max(p.y, 0.03);
            vA = t >= 0.0 && t < 1.0 ? sin(3.14159 * pow(t, 0.6)) * (1.0 - position.x) : 0.0; vX = position.y;
            gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: `varying float vA; varying float vX; void main() { gl_FragColor = vec4(vec3(0.80, 0.84, 0.86) * vA * (1.0 - abs(vX) * 1.6) * 0.6, 1.0); ${OUTPUT} }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    windMesh.frustumCulled = false;
    this.streaks = { g: wg, next: 0 };
    this.group.add(windMesh);

    const slab = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const broken = crackTexture();
    for (let i = 0; i < CRACKS; i++) {
      const mesh = new THREE.Mesh(slab, new THREE.MeshBasicMaterial({ map: broken, transparent: true, depthWrite: false, opacity: 0 }));
      mesh.visible = false;
      this.cracks.push(mesh);
      this.group.add(mesh);
    }

    const ringGeometry = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < RINGS; i++) {
      const mesh = new THREE.Mesh(
        ringGeometry,
        new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      );
      mesh.visible = false;
      this.rings.push({ mesh, age: 1, size: 1, life: 1 });
      this.group.add(mesh);
    }
  }

  burst(at: THREE.Vector3, count: number, speed: number, color: number, size = 0.1, bias?: THREE.Vector3) {
    const a = this.sparks.g.attributes as Record<string, THREE.BufferAttribute>;
    tint.set(color);
    for (let k = 0; k < count; k++) {
      const i = this.sparks.next;
      this.sparks.next = (i + 1) % SPARKS;
      dir.set(Math.random() - 0.5, Math.random() - 0.15, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      if (bias) dir.addScaledVector(bias, speed * 0.8);
      a.origin.setXYZ(i, at.x, at.y, at.z);
      a.vel.setXYZ(i, dir.x, dir.y, dir.z);
      a.tone.setXYZ(i, tint.r, tint.g, tint.b);
      a.born.setX(i, this.clock.value);
      a.life.setX(i, 0.3 + Math.random() * 0.45);
      a.size.setX(i, size * (0.6 + Math.random() * 0.8));
    }
    for (const name of ["origin", "vel", "tone", "born", "life", "size"]) a[name].needsUpdate = true;
  }

  /** Dust or smoke rolling out along the roof; `fire` 0..1 lights it from within. */
  smoke(x: number, y: number, z: number, count: number, size: number, speed: number, fire = 0) {
    const a = this.smokes.g.attributes as Record<string, THREE.InstancedBufferAttribute>;
    count = Math.ceil(count * this.share);
    for (let k = 0; k < count; k++) {
      const i = this.smokes.next;
      this.smokes.next = (i + 1) % PUFFS;
      const turn = (k + chance()) * (6.283 / count);
      const out = speed * (0.6 + chance() * 0.7);
      a.origin.setXYZ(i, x + Math.cos(turn) * size * 0.2, y + size * 0.16, z + Math.sin(turn) * size * 0.2);
      a.vel.setXYZ(i, Math.cos(turn) * out, speed * (0.22 + fire * 0.7) * chance() + fire * 0.5, Math.sin(turn) * out);
      a.born.setX(i, this.clock.value);
      a.life.setX(i, 0.7 + chance() * 0.8);
      a.size.setX(i, size * (0.7 + chance() * 0.6));
      a.fire.setX(i, fire);
    }
    for (const name of ["origin", "vel", "born", "life", "size", "fire"]) a[name].needsUpdate = true;
  }

  shatter(x: number, z: number, hx: number, hz: number, height: number, vx: number, vz: number) {
    const a = this.shards.g.attributes as Record<string, THREE.InstancedBufferAttribute>;
    for (let k = 0; k < 65; k++) {
      const i = this.shards.next;
      this.shards.next = (i + 1) % SHARDS;
      a.origin.setXYZ(i, x + (Math.random() * 2 - 1) * hx, Math.random() * height, z + (Math.random() * 2 - 1) * hz);
      const f = 0.2 + Math.random() * 0.8;
      a.vel.setXYZ(i, vx * f + (Math.random() - 0.5) * 3, Math.random() * 3.5, vz * f + (Math.random() - 0.5) * 3);
      a.spin.setXYZ(i, Math.random() * 12, Math.random() * 12, 0);
      a.born.setX(i, this.clock.value);
      a.size.setX(i, 0.08 + Math.random() * 0.28);
    }
    for (const name of ["origin", "vel", "spin", "born", "size"]) a[name].needsUpdate = true;
  }

  /** Splits the roof. The oldest of a few gives way to the newest. */
  crack(x: number, z: number, size: number) {
    const m = this.cracks[this.nextCrack++ % CRACKS];
    m.position.set(x, 0.012 + (this.nextCrack % CRACKS) * 0.0015, z);
    m.rotation.y = Math.random() * 6.3;
    m.scale.setScalar(size);
    m.material.opacity = 1.6;
    m.visible = true;
    this.smoke(x, 0, z, Math.round(4 + size * 1.6), 0.6 + size * 0.28, 1.6 + size * 0.9);
  }

  /** Chips of concrete, thrown up and out. */
  debris(x: number, z: number, count: number, speed: number) {
    const a = this.shards.g.attributes as Record<string, THREE.InstancedBufferAttribute>;
    for (let k = 0; k < count; k++) {
      const i = this.shards.next;
      this.shards.next = (i + 1) % SHARDS;
      const turn = Math.random() * 6.3;
      const out = speed * (0.25 + Math.random() * 0.6);
      a.origin.setXYZ(i, x + Math.cos(turn) * 0.25, 0.05, z + Math.sin(turn) * 0.25);
      a.vel.setXYZ(i, Math.cos(turn) * out, speed * (0.4 + Math.random() * 0.7), Math.sin(turn) * out);
      a.spin.setXYZ(i, Math.random() * 14, Math.random() * 14, 1);
      a.born.setX(i, this.clock.value);
      a.size.setX(i, 0.03 + Math.random() ** 3 * 0.15);
    }
    for (const name of ["origin", "vel", "spin", "born", "size"]) a[name].needsUpdate = true;
  }

  /** Air torn along a direction: winding streaks, spray and displaced rain. */
  wind(at: THREE.Vector3, dx: number, dz: number, count: number, reach: number) {
    const a = this.streaks.g.attributes as Record<string, THREE.InstancedBufferAttribute>;
    for (let k = 0; k < count; k++) {
      const i = this.streaks.next;
      this.streaks.next = (i + 1) % STREAKS;
      const back = Math.random() * 0.7;
      a.origin.setXYZ(i, at.x - dx * back, at.y + (Math.random() - 0.5) * 0.7, at.z - dz * back);
      const r = reach * (0.55 + Math.random() * 0.7);
      a.vel.setXYZ(i, dx * r + (Math.random() - 0.5) * 0.5, (Math.random() - 0.3) * 0.5, dz * r + (Math.random() - 0.5) * 0.5);
      a.helix.setXYZW(i, 0.22 + Math.random() * 0.55, Math.random() * 6.3, 1.4 + Math.random() * 2, 0.25 + Math.random() * 0.45);
      a.born.setX(i, this.clock.value + Math.random() * 0.08);
      a.life.setX(i, 0.35 + Math.random() * 0.35);
    }
    for (const name of ["origin", "vel", "helix", "born", "life"]) a[name].needsUpdate = true;
    this.push.set(at.x, at.y, at.z, Math.max(this.push.w, Math.min(1, count / 20)));
  }

  ring(at: THREE.Vector3, size: number, color: number, life = 0.45, billboard?: THREE.Camera) {
    const r = this.rings.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
    r.age = 0;
    r.size = size;
    r.life = life;
    r.mesh.position.copy(at);
    r.mesh.rotation.set(0, 0, 0);
    if (billboard) {
      r.mesh.quaternion.copy(billboard.quaternion);
      r.mesh.rotateX(Math.PI / 2);
    }
    r.mesh.material.color.set(color);
    r.mesh.visible = true;
  }

  /** Share of the rain and smoke to draw, for devices that need the fill rate back. */
  thin(share: number) {
    this.share = share;
    const g = this.rainMesh.geometry;
    g.setDrawRange(0, Math.floor((g.attributes.position.count * share) / 3) * 3);
  }

  update(dt: number, focus: THREE.Vector3, gust: number, timeScale: number) {
    this.fall.set(3.2 + gust * 3, -15, 1.1 + gust);
    this.drift.addScaledVector(this.fall, dt);
    /* Streaks shorten into beads as time slows. */
    this.uniforms.uStretch.value = 0.09 + 0.46 * timeScale;
    (this.uniforms.uFocus.value as THREE.Vector3).copy(focus);
    this.push.w *= Math.exp(-3.2 * dt);
    for (const m of this.cracks) {
      m.material.opacity -= dt * 0.12;
      m.visible = m.material.opacity > 0;
    }
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / r.life;
      r.mesh.visible = k < 1;
      r.mesh.scale.setScalar(Math.max(0.01, r.size * (1 - (1 - k) ** 3)));
      r.mesh.material.opacity = (1 - k) ** 2 * 0.55;
    }
  }
}

/** A fading sheet swept by one limb. Newest sample first. */
const SAMPLES = 18;
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly p = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3);
  private readonly a = new THREE.BufferAttribute(new Float32Array(SAMPLES * 2), 1);
  private live = 0;

  constructor(material: THREE.Material) {
    const g = new THREE.BufferGeometry().setAttribute("position", this.p).setAttribute("alpha", this.a);
    const index: number[] = [];
    for (let i = 0; i < SAMPLES - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  static material() {
    return new THREE.ShaderMaterial({
      vertexShader: "attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying float vA; void main() { gl_FragColor = vec4(vec3(0.86, 0.78, 0.68) * vA * vA * 0.4, 1.0); ${OUTPUT} }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
  }

  update(inner: THREE.Vector3, outer: THREE.Vector3, strength: number, dt: number) {
    this.live = strength > 0.02 ? 0.5 : Math.max(0, this.live - dt);
    const wake = !this.mesh.visible;
    this.mesh.visible = this.live > 0;
    if (!this.mesh.visible || dt <= 0) return;
    const p = this.p.array as Float32Array;
    const a = this.a.array as Float32Array;
    p.copyWithin(6, 0, p.length - 6);
    a.copyWithin(2, 0, a.length - 2);
    const fade = Math.exp(-9 * dt);
    for (let i = 2; i < a.length; i++) a[i] *= fade;
    for (let i = 0; i < (wake ? SAMPLES : 1); i++) {
      inner.toArray(p, i * 6);
      outer.toArray(p, i * 6 + 3);
      a[i * 2] = i ? 0 : strength * 0.15;
      a[i * 2 + 1] = i ? 0 : strength;
    }
    this.p.needsUpdate = this.a.needsUpdate = true;
  }
}

const dir = new THREE.Vector3();
const tint = new THREE.Color();
