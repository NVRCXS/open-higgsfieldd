import * as THREE from "three";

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
        attribute float corner; uniform vec3 uDrift; uniform vec3 uFall; uniform vec3 uBox; uniform float uStretch;
        varying float vA;
        void main() {
          vec3 p = position * uBox + uDrift * (0.85 + 0.3 * fract(position.x * 91.0));
          p = mod(p - cameraPosition, uBox) - uBox * 0.5 + cameraPosition;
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

export class Effects {
  readonly group = new THREE.Group();
  readonly drift = new THREE.Vector3();
  readonly fall = new THREE.Vector3(3.2, -15, 1.1);
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly clock: Weather["uTime"];
  private readonly sparks: { g: THREE.BufferGeometry; next: number };
  private readonly shards: { g: THREE.InstancedBufferGeometry; next: number };
  private readonly rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; size: number; life: number }[] = [];

  constructor(weather: Weather, drops: number) {
    this.clock = weather.uTime;
    this.uniforms = {
      ...(weather as unknown as Record<string, THREE.IUniform>),
      uDrift: { value: this.drift }, uFall: { value: this.fall }, uStretch: { value: 0.5 }, uFocus: { value: new THREE.Vector3() },
    };
    this.group.add(rain(drops, this.uniforms), splashes(drops > 2000 ? 260 : 140, this.uniforms));

    const pool = (g: THREE.BufferGeometry, n: number, sizes: Record<string, number>, instanced: boolean) => {
      for (const [name, size] of Object.entries(sizes)) {
        const a = instanced ? new THREE.InstancedBufferAttribute(new Float32Array(n * size), size) : new THREE.BufferAttribute(new Float32Array(n * size), size);
        a.setUsage(THREE.DynamicDrawUsage);
        if (name === "born") (a.array as Float32Array).fill(-100);
        g.setAttribute(name, a);
      }
    };
    const pg = new THREE.BufferGeometry();
    pool(pg, SPARKS, { position: 3, vel: 3, tone: 3, born: 1, life: 1, size: 1 }, false);
    const points = new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec3 vel; attribute vec3 tone; attribute float born; attribute float life; attribute float size;
          uniform float uTime; varying vec3 vC; varying float vA;
          void main() {
            float t = uTime - born; float k = t / max(life, 0.001);
            vec3 p = position + vel * (1.0 - exp(-t * 2.5)) / 2.5; p.y = max(0.03, p.y - 4.2 * t * t);
            vC = tone; vA = k >= 0.0 && k < 1.0 ? 1.0 - k * k : 0.0;
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_Position = vA > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = size * (1.0 - k * 0.5) * projectionMatrix[1][1] * 420.0 / max(0.5, -mv.z);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC; varying float vA;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            gl_FragColor = vec4(vC * pow(max(0.0, 1.0 - d), 1.6) * vA * 2.0, 1.0); ${OUTPUT} }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    this.sparks = { g: pg, next: 0 };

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
          uniform float uTime; varying float vA; varying float vS;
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
            vA = smoothstep(7.0, 5.0, t);
            vS = 0.35 + 0.65 * abs(sin(a.x + a.y * 1.7));
            gl_Position = t < 7.0 ? projectionMatrix * viewMatrix * vec4(p + q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: `varying float vA; varying float vS; void main() { gl_FragColor = vec4(vec3(0.5, 0.86, 0.78) * vS, vA * 0.6); ${OUTPUT} }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }),
    );
    shardMesh.frustumCulled = false;
    this.shards = { g: sg, next: 0 };
    this.group.add(points, shardMesh);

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
      a.position.setXYZ(i, at.x, at.y, at.z);
      a.vel.setXYZ(i, dir.x, dir.y, dir.z);
      a.tone.setXYZ(i, tint.r, tint.g, tint.b);
      a.born.setX(i, this.clock.value);
      a.life.setX(i, 0.3 + Math.random() * 0.45);
      a.size.setX(i, size * (0.6 + Math.random() * 0.8));
    }
    for (const name of ["position", "vel", "tone", "born", "life", "size"]) a[name].needsUpdate = true;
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

  update(dt: number, focus: THREE.Vector3, gust: number, timeScale: number) {
    this.fall.set(3.2 + gust * 3, -15, 1.1 + gust);
    this.drift.addScaledVector(this.fall, dt);
    /* Streaks shorten into beads as time slows. */
    this.uniforms.uStretch.value = 0.09 + 0.46 * timeScale;
    (this.uniforms.uFocus.value as THREE.Vector3).copy(focus);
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

const dir = new THREE.Vector3();
const tint = new THREE.Color();
