import * as THREE from "three";

import { box, clamp01, glowSprite, merge, part, radialTexture, solidMaterial } from "./parts";

/* Everything beyond the roof edge. Towers are instanced boxes whose windows
   are computed in the shader, split into sectors so frustum culling can drop
   the ones behind the camera. */

export const STREET = -260;
const FOG = new THREE.Color(0x0d1524);

/** Uniform objects shared by every custom material; writing one updates all. */
export interface Weather {
  uTime: { value: number };
  uFlash: { value: number };
  uFog: { value: THREE.Color };
}

export function createWeather(): Weather {
  return { uTime: { value: 0 }, uFlash: { value: 0 }, uFog: { value: FOG } };
}

/* Three only expands an include that starts its own line. */
const OUTPUT = "\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n";

/** The air at the skyline, by direction. Sky and far towers share it, so the
    city melts into the night instead of stopping. */
const AIR = /* glsl */ `
  vec3 zpAir(vec3 d) {
    return mix(vec3(0.045, 0.085, 0.165), vec3(0.15, 0.09, 0.062), smoothstep(0.35, 1.0, sin(atan(d.x, d.z) * 2.0 + 0.8))) * 1.1;
  }`;

const TOWER_VERTEX = /* glsl */ `
  attribute vec4 tint; attribute vec2 cut;
  varying vec3 vLocal; varying vec3 vN; varying vec3 vW;
  flat varying vec3 vSize; flat varying vec4 vTint;
  void main() {
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    /* Some towers have their corners taken off, by up to six metres. */
    float corner = vSize.x < 12.0 ? 0.0 : max(0.0, fract(tint.a * 17.3) - 0.45) * 11.0;
    vLocal = position * vSize - vec3(cut.x, 0.0, cut.y) * corner;
    vN = normal;
    vTint = tint;
    vec4 w = modelMatrix * instanceMatrix * vec4(vLocal / vSize, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const TOWER_FRAGMENT = /* glsl */ `
  uniform float uTime; uniform float uFlash; uniform vec3 uFog;
  varying vec3 vLocal; varying vec3 vN; varying vec3 vW;
  flat varying vec3 vSize; flat varying vec4 vTint;
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.31); }
  ${AIR}
  void main() {
    vec3 n = normalize(vN);
    vec3 look = vW - cameraPosition;
    float d = length(look);
    look /= d;
    float down = vSize.y * 0.5 - vLocal.y;
    /* Moonlight picks one side of every block out from the next. */
    vec3 col = vec3(0.007, 0.011, 0.017) + vec3(0.012, 0.021, 0.04) * max(0.0, dot(n, vec3(-0.55, 0.5, -0.67)));
    if (vSize.x < 1.4) {
      /* A mast, with a warning light that breathes. */
      col += vec3(1.0, 0.07, 0.03) * 3.2 * smoothstep(1.7, 1.2, down) * pow(0.5 + 0.5 * sin(uTime * 2.1 + vTint.a * 40.0), 6.0);
    } else if (vSize.x < 12.0) {
      /* Plant on the roof: louvres, and now and then a work lamp. */
      col *= 0.75 + 0.5 * step(0.5, fract(vLocal.y * 1.3));
      col += vec3(1.0, 0.72, 0.4) * 0.5 * step(0.7, vTint.a) * smoothstep(0.35, 0.1, abs(down - 1.0)) * step(abs(n.y), 0.5);
    } else if (abs(n.y) < 0.5) {
      float u = dot(vLocal.xz, vec2(-n.z, n.x));
      float width = abs(n.x) > 0.5 ? vSize.z : vSize.x;
      /* Whole steps only: the hash turns the least wobble in a varying into static. */
      float seed = vTint.a * 91.7 + floor(n.x * 2.0 + 0.5) * 13.0 + floor(n.z * 2.0 + 0.5) * 5.0;
      /* Four ways to build a wall: punched holes, ribbons of glass, fins, and curtain wall. */
      float style = floor(vTint.a * 3.999);
      vec2 pitch = style < 0.5 ? vec2(1.9, 3.2) : style < 1.5 ? vec2(5.2, 3.5) : style < 2.5 ? vec2(1.35, 3.8) : vec2(3.2, 3.4);
      vec2 gap = style < 0.5 ? vec2(0.2, 0.26) : style < 1.5 ? vec2(0.025, 0.3) : style < 2.5 ? vec2(0.24, 0.07) : vec2(0.06, 0.08);
      vec2 uv = vec2(u, vLocal.y) / pitch;
      vec2 cell = floor(uv); vec2 f = fract(uv);
      vec2 aa = fwidth(uv) * 1.2;
      vec2 pane2 = smoothstep(gap - aa, gap + aa, f) * smoothstep(gap - aa, gap + aa, 1.0 - f);
      float far = clamp(max(aa.x, aa.y) - 0.25, 0.0, 1.0);
      float win = mix(pane2.x * pane2.y, (1.0 - 2.0 * gap.x) * (1.0 - 2.0 * gap.y), far);
      /* The top storeys are machinery: no windows. */
      float roomy = smoothstep(4.6, 5.0, down);
      win *= roomy;
      float h = hash(cell + seed);
      float floorLit = step(0.88, hash(vec2(cell.y, seed + 4.0)));
      /* Most of the city is asleep, whole floors at a time. */
      float awake = step(0.42, hash(vec2(floor(cell.y / 5.0), seed + 9.0)));
      float lit = max(step(0.76, h) * (0.25 + 0.75 * awake), floorLit * 0.8);
      lit *= 0.3 + 0.7 * hash(cell * 1.7 + seed + 2.0);
      /* Lamps hang from the ceiling, so a lit room is brighter at the top. */
      lit *= mix(0.62 + 0.6 * f.y, 0.92, far);
      vec3 warm = vec3(1.0, 0.72, 0.4); vec3 cool = vec3(0.62, 0.78, 0.9);
      vec3 pane = mix(warm, cool, step(0.66, hash(cell.yy * 0.37 + seed)));
      pane = mix(pane, vTint.rgb, step(0.985, h));
      col += pane * win * lit * 0.66;
      /* Dark glass gives back the sky, more so at a glance. */
      float glance = pow(1.0 - abs(dot(n, look)), 3.0);
      col += zpAir(reflect(look, n)) * win * (1.0 - min(lit * 2.0, 1.0)) * (0.1 + 0.75 * glance);
      /* Floor slabs and piers stand proud and catch a little of it too. */
      col += vec3(0.006, 0.009, 0.015) * (1.0 - win);
      float edge = width * 0.5 - abs(u);
      float strip = smoothstep(0.7 + aa.x * pitch.x, 0.3, edge) * step(0.93, fract(vTint.a * 7.3)) * step(0.9, max(abs(n.x), abs(n.z)));
      col += vTint.rgb * strip * (0.9 + 0.25 * sin(uTime * 1.5 + vTint.a * 40.0 + vLocal.y * 0.05));
      col += vTint.rgb * smoothstep(1.6, 0.0, down) * step(0.88, fract(vTint.a * 13.7)) * 0.6;
      /* Uplights wash the blank storeys of a few. */
      col += vTint.rgb * 0.13 * (1.0 - roomy) * step(0.78, fract(vTint.a * 29.1)) * pow(clamp(down / 4.8, 0.0, 1.0), 2.0);
    } else {
      col += vTint.rgb * 0.02;
    }
    col += vec3(0.25, 0.34, 0.38) * uFlash * (0.2 + 0.3 * abs(n.x));
    /* Haze thickens with distance and pools between the towers in slow banks. */
    float bank = 0.8 + 0.2 * sin(vW.x * 0.013 + uTime * 0.05) * sin(vW.z * 0.011 - uTime * 0.04 + vW.y * 0.02);
    float haze = 1.0 - exp(-max(0.0, d - 90.0) * 0.0023 * bank * exp(-max(vW.y + 30.0, -60.0) * 0.0075));
    float low = smoothstep(20.0, -240.0, vW.y);
    vec3 fog = (uFog + zpAir(look) * 0.62) * (1.0 + uFlash * 5.0) + vec3(0.088, 0.066, 0.046) * low;
    gl_FragColor = vec4(mix(col, fog, clamp(haze + low * 0.32, 0.0, 0.95)), 1.0);
    ${OUTPUT}
  }`;

/** A block with eight sides: four broad, and four that open when its corners
    are cut. `cut` says which way each point gives. */
function towerGeometry() {
  const position: number[] = [];
  const normal: number[] = [];
  const cut: number[] = [];
  const index: number[] = [];
  const r = Math.SQRT1_2;
  /* Each corner twice, once for either face it borders. */
  const ring = [[1, 1, 1, 0], [1, 1, 0, 1], [-1, 1, 0, 1], [-1, 1, 1, 0], [-1, -1, 1, 0], [-1, -1, 0, 1], [1, -1, 0, 1], [1, -1, 1, 0]];
  const face = (a: number[], b: number[], nx: number, nz: number) => {
    const at = position.length / 3;
    for (const y of [-0.5, 0.5]) for (const [x, z, gz, gx] of [a, b]) {
      position.push(x / 2, y, z / 2);
      normal.push(nx, 0, nz);
      cut.push(x * gx, z * gz);
    }
    index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % 8];
    const [x, z] = [a[0] + b[0], a[1] + b[1]];
    const same = x !== 0 && z !== 0;
    face(a, b, same ? Math.sign(x) * r : Math.sign(x), same ? Math.sign(z) * r : Math.sign(z));
  });
  const top = position.length / 3;
  for (const [x, z, gz, gx] of ring) {
    position.push(x / 2, 0.5, z / 2);
    normal.push(0, 1, 0);
    cut.push(x * gx, z * gz);
  }
  for (let i = 1; i < 7; i++) index.push(top, top + i + 1, top + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("cut", new THREE.Float32BufferAttribute(cut, 2));
  return g.setIndex(index);
}

const SKY_FRAGMENT = /* glsl */ `
  uniform float uTime; uniform float uFlash; uniform vec3 uFog;
  varying vec3 vDir;
  ${AIR}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec3 d = normalize(vDir);
    float up = max(d.y, 0.0);
    vec2 uv = d.xz / (up + 0.22) * 1.6 + uTime * vec2(0.012, 0.006);
    float c = noise(uv) * 0.55 + noise(uv * 2.3 + 7.0) * 0.3 + noise(uv * 5.1) * 0.15;
    vec3 col = mix(uFog, vec3(0.008, 0.013, 0.018), smoothstep(0.0, 0.6, up));
    col += zpAir(d) * exp(-up * 7.0);
    col += vec3(0.017, 0.026, 0.028) * smoothstep(0.35, 0.85, c);
    col += vec3(0.5, 0.62, 0.7) * uFlash * smoothstep(0.3, 0.9, c) * (0.35 + 0.65 * exp(-up * 2.0));
    gl_FragColor = vec4(col, 1.0);
    ${OUTPUT}
  }`;

const STREET_FRAGMENT = /* glsl */ `
  uniform float uTime; uniform vec3 uFog;
  varying vec2 vP;
  float lane(float across, float along, float dir, float seed) {
    float road = smoothstep(9.0, 4.0, abs(across));
    float cars = step(0.62, fract(sin(floor(along / 9.0 - dir * uTime * 2.2 + seed) * 78.2) * 4375.3));
    return road * (0.12 + cars * 0.9);
  }
  void main() {
    vec2 g = mod(vP + 26.0, 52.0) - 26.0;
    vec2 id = floor((vP + 26.0) / 52.0);
    float a = lane(g.x, vP.y, sign(g.x), id.x);
    float b = lane(g.y, vP.x, sign(g.y), id.y + 9.0);
    vec3 col = vec3(0.012, 0.02, 0.02);
    col += mix(vec3(1.0, 0.72, 0.4), vec3(1.0, 0.16, 0.1), step(0.0, g.x)) * a;
    col += mix(vec3(1.0, 0.72, 0.4), vec3(1.0, 0.16, 0.1), step(0.0, g.y)) * b;
    gl_FragColor = vec4(mix(col, uFog + vec3(0.07, 0.05, 0.035), 0.35 + smoothstep(200.0, 800.0, length(vP)) * 0.6), 1.0);
    ${OUTPUT}
  }`;

const SIGNS = ["KAIROS", "零", "NOVA 9", "HELIX", "夜市", "ORBITAL", "SABLE", "電脳"];
/** Signs and lit edges: sodium, tungsten, moonlight, and one red. */
const SIGNAGE = [0xffb466, 0xf3e6d0, 0xffb466, 0xc4d6e2, 0xff4a1c, 0xf3e6d0];

function signMesh(random: () => number) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const draw = () => SIGNS.forEach((text, i) => {
    const color = `#${SIGNAGE[i % SIGNAGE.length].toString(16).padStart(6, "0")}`;
    const y = i * 128 + 64;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 5;
    if (i % 2) ctx.fillRect(18, y + 48, 988, 6);
    ctx.font = "800 96px 'Big Shoulders','Arial Narrow',Arial,sans-serif";
    ctx.fillText(text, 512, y + 6, 940);
  });
  draw();
  const map = new THREE.CanvasTexture(canvas);
  /* The sign face arrives a moment after the first frame. */
  void document.fonts.load("800 96px 'Big Shoulders'").then(() => {
    ctx.clearRect(0, 0, 1024, 1024);
    draw();
    map.needsUpdate = true;
  }, () => {});
  map.colorSpace = THREE.SRGBColorSpace;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + random() * 0.2;
    const r = 118 + random() * 90;
    const w = 26 + random() * 22;
    const h = w / 8;
    /* Vertical signs read as signage from the roof; every third lies flat. */
    const upright = i % 3 !== 0;
    const c = new THREE.Vector3(Math.cos(a) * r, -12 + random() * 46, Math.sin(a) * r);
    const right = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const up = new THREE.Vector3(0, 1, 0);
    const [ax, ay] = upright ? [up.clone().negate(), right.clone()] : [right, up];
    const row = i % SIGNS.length;
    const v1 = 1 - row / 8;
    const v0 = v1 - 1 / 8;
    const base = position.length / 3;
    for (const [sx, sy, u, v] of [[-1, -1, 0, v0], [1, -1, 1, v0], [1, 1, 1, v1], [-1, 1, 0, v1]]) {
      const p = c.clone().addScaledVector(ax, (sx * w) / 2).addScaledVector(ay, (sy * h) / 2);
      position.push(p.x, p.y, p.z);
      uv.push(u, v);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return new THREE.Mesh(
    g,
    new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  );
}

export function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class City {
  readonly group = new THREE.Group();
  private readonly sky: THREE.Mesh;
  private readonly streets: THREE.Mesh;
  private readonly bolt: THREE.LineSegments;
  private readonly boltGlow: THREE.Sprite;

  constructor(weather: Weather) {
    const random = mulberry(9);
    const uniforms = { ...weather } as unknown as Record<string, THREE.IUniform>;

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1400, 32, 20),
      new THREE.ShaderMaterial({
        vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: SKY_FRAGMENT, uniforms, side: THREE.BackSide, depthWrite: false,
      }),
    );
    this.sky.renderOrder = -1;
    this.group.add(this.sky);

    const material = new THREE.ShaderMaterial({ vertexShader: TOWER_VERTEX, fragmentShader: TOWER_FRAGMENT, uniforms });
    const SECTORS = 12;
    const sectors: { matrix: THREE.Matrix4; tint: number[] }[][] = Array.from({ length: SECTORS }, () => []);
    const add = (x: number, z: number, w: number, d: number, top: number, foot = STREET) => {
      const h = top - foot;
      const c = new THREE.Color(SIGNAGE[Math.floor(roll() * SIGNAGE.length)]);
      const sector = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * SECTORS) % SECTORS;
      sectors[sector].push({
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, foot + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)),
        tint: [c.r, c.g, c.b, roll()],
      });
    };
    /* What stands on a roof. It has dice of its own, so the towers stay put. */
    const extra = mulberry(41);
    let roll = random;
    const furnish = (x: number, z: number, w: number, d: number, top: number) => {
      roll = extra;
      for (let i = Math.floor(extra() * 3); i >= 0; i--) {
        const size = 3.5 + extra() * 6;
        add(x + (extra() - 0.5) * (w - 12), z + (extra() - 0.5) * (d - 12), size, 3.5 + extra() * 5, top + 2 + extra() * 4, top);
      }
      if (extra() > 0.6) add(x + (extra() - 0.5) * w * 0.4, z + (extra() - 0.5) * d * 0.4, 0.7, 0.7, top + 9 + extra() * 24, top);
      roll = random;
    };
    for (let gx = -13; gx <= 13; gx++) {
      for (let gz = -13; gz <= 13; gz++) {
        const x = gx * 52;
        const z = gz * 52;
        const r = Math.hypot(x, z);
        if (r < 100 || r > 690) continue;
        let top = -150 + Math.pow(random(), 1.4) * 215 + smoothRise(r) * 70;
        /* Keep the opening camera's flight corridor clear. */
        if (z > 60 && x > -330 && x < 130) top = Math.min(top, 22);
        const w = 26 + random() * 14;
        const d = 26 + random() * 14;
        add(x, z, w, d, top);
        if (random() > 0.45) {
          const [ux, uz, high] = [x + (random() - 0.5) * 6, z + (random() - 0.5) * 6, top + 10 + random() * 26];
          add(ux, uz, w * 0.6, d * 0.6, high);
          furnish(ux, uz, w * 0.6, d * 0.6, high);
        } else furnish(x, z, w, d, top);
      }
    }
    const towerBox = towerGeometry();
    for (const sector of sectors) {
      const g = towerBox.clone();
      g.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(sector.flatMap((t) => t.tint)), 4));
      const mesh = new THREE.InstancedMesh(g, material, sector.length);
      sector.forEach((t, i) => mesh.setMatrixAt(i, t.matrix));
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }

    /* The skyscraper under the roof. */
    const hostBox = towerBox.clone();
    hostBox.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array([1, 0.9, 0.76, 0.78]), 4));
    const host = new THREE.InstancedMesh(hostBox, material, 1);
    const hostHeight = -1.2 - STREET;
    host.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(0, STREET + hostHeight / 2, 0), new THREE.Quaternion(), new THREE.Vector3(59, hostHeight, 59)));
    host.frustumCulled = false;
    const crown = new THREE.Mesh(
      merge([
        part(box(62, 1.1, 62), 0x11161a, { pos: [0, -0.62, 0] }),
        ...[-1, 1].flatMap((s) => [
          part(box(62.1, 0.16, 0.1), 0xdfe6ea, { pos: [0, -0.8, s * 31], glow: 1.4 }),
          part(box(0.1, 0.16, 62.1), 0xdfe6ea, { pos: [s * 31, -0.8, 0], glow: 1.4 }),
        ]),
      ]),
      solidMaterial(),
    );
    this.group.add(host, crown);

    this.streets = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2).translate(0, STREET, 0),
      new THREE.ShaderMaterial({
        vertexShader: "varying vec2 vP; void main() { vP = position.xz + 26.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: STREET_FRAGMENT, uniforms,
      }),
    );
    this.group.add(this.streets, signMesh(random));

    const halo = radialTexture([[0, "rgba(255,255,255,.9)"], [0.25, "rgba(255,255,255,.25)"], [1, "transparent"]]);
    this.bolt = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(48 * 3), 3)),
      new THREE.LineBasicMaterial({ color: 0xdff4ff, fog: false }),
    );
    this.bolt.frustumCulled = false;
    this.boltGlow = glowSprite(halo, 0x9fd4ff, 260, 0.5);
    this.bolt.visible = this.boltGlow.visible = false;
    this.group.add(this.bolt, this.boltGlow);
  }

  strike(angle: number) {
    const p = this.bolt.geometry.attributes.position as THREE.BufferAttribute;
    let x = Math.cos(angle) * 560;
    let z = Math.sin(angle) * 560;
    let y = 330;
    this.boltGlow.position.set(x, 170, z);
    for (let i = 0; i < p.count; i += 2) {
      p.setXYZ(i, x, y, z);
      x += (Math.random() - 0.5) * 34;
      z += (Math.random() - 0.5) * 34;
      y -= 14;
      p.setXYZ(i + 1, x, y, z);
    }
    p.needsUpdate = true;
  }

  update(camera: THREE.Camera, flash: number) {
    this.sky.position.copy(camera.position);
    /* Manual occlusion: from roof level the slab hides the streets entirely. */
    this.streets.visible = camera.position.y > 12 || Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z)) > 29;
    this.bolt.visible = this.boltGlow.visible = flash > 0.35;
  }
}

const smoothRise = (r: number) => clamp01((r - 130) / 350);
