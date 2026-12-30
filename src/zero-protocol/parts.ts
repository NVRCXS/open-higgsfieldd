import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { spill, wear } from "./detail";

/* Everything solid is built from primitives merged into one draw call. Colour
   and self-illumination live in vertex attributes, so one material covers it. */

export interface PartOptions {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
  /** Emissive strength; 0 is a normally lit surface. */
  glow?: number;
  /** Surface roughness: wet leather is low, wool is high. */
  rough?: number;
  /** What it is made of: painted metal unless told otherwise. */
  concrete?: boolean;
  /** Repaints a vertex, for skin tone, brows and stubble. */
  paint?: (x: number, y: number, z: number, color: THREE.Color) => void;
  /** Bone weights for a bind-pose vertex, up to four [bone, weight] pairs. */
  skin?: (x: number, y: number, z: number) => [number, number][];
}

export function part(geometry: THREE.BufferGeometry, color: number, o: PartOptions = {}): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  const [sx, sy, sz] = o.scale ?? [1, 1, 1];
  const [rx, ry, rz] = o.rot ?? [0, 0, 0];
  const [px, py, pz] = o.pos ?? [0, 0, 0];
  g.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(px, py, pz),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    ),
  );
  const n = g.attributes.position.count;
  /* Shifted by where it stands, so no two pieces wear alike. */
  const uv = g.attributes.uv;
  for (let i = 0; i < n; i++) uv.setXY(i, uv.getX(i) + px * 0.37 + pz * 0.71, uv.getY(i) + py * 0.53 + px * 0.19);
  /* Twice the substance, plus one on a bevelled edge. */
  const finish = new Float32Array(n).fill(o.concrete ? 2 : 0);
  const edge = g.getAttribute("edge");
  if (edge) for (let i = 0; i < n; i++) finish[i] += edge.getX(i);
  g.deleteAttribute("edge");
  g.setAttribute("finish", new THREE.BufferAttribute(finish, 1));
  const c = new THREE.Color(color);
  const colors = new Float32Array(n * 3);
  const at = g.attributes.position;
  const own = new THREE.Color();
  for (let i = 0; i < n; i++) {
    own.copy(c);
    o.paint?.(at.getX(i), at.getY(i), at.getZ(i), own);
    own.toArray(colors, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(n).fill(o.glow ?? 0), 1));
  g.setAttribute("rough", new THREE.BufferAttribute(new Float32Array(n).fill(o.rough ?? 0.42), 1));
  if (o.skin) {
    const p = g.attributes.position;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      o.skin(p.getX(i), p.getY(i), p.getZ(i)).forEach(([b, w], k) => {
        index[i * 4 + k] = b;
        weight[i * 4 + k] = w;
      });
    }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  }
  return g;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error("Zero Protocol: parts have mismatched attributes");
  for (const p of parts) p.dispose();
  return merged;
}

/** A box in metres. Anything big enough to notice has its edges taken off,
    which is what catches the light on a real one. */
export function box(x: number, y: number, z: number): THREE.BufferGeometry {
  const half = [x / 2, y / 2, z / 2];
  const small = Math.min(x, y, z);
  const cut = small < 0.11 ? 0 : Math.min(0.035, small * 0.14);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const edge: number[] = [];
  type Corner = [axis: number, signs: number[]];
  /* A corner of the face on `axis`, drawn in from the neighbouring faces. */
  const point = ([axis, signs]: Corner) => signs.map((s, i) => s * (half[i] - (i === axis ? 0 : cut)));
  const push = (corners: Corner[], worn: number) => {
    const p = corners.map(point);
    const out = [0, 1, 2].map((i) => p.reduce((sum, q) => sum + q[i] / half[i], 0));
    const a = p[1].map((v, i) => v - p[0][i]);
    const b = p[2].map((v, i) => v - p[0][i]);
    const facing = (a[1] * b[2] - a[2] * b[1]) * out[0] + (a[2] * b[0] - a[0] * b[2]) * out[1] + (a[0] * b[1] - a[1] * b[0]) * out[2];
    const order = corners.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    if (facing < 0) order.reverse();
    for (const k of order) {
      const [axis, signs] = corners[k];
      position.push(...p[k]);
      normal.push(...[0, 1, 2].map((i) => (i === axis ? signs[i] : 0)));
      uv.push(axis === 0 ? p[k][2] : p[k][0], axis === 1 ? p[k][2] : p[k][1]);
      edge.push(worn);
    }
  };
  const pair = [-1, 1];
  for (let a = 0; a < 3; a++) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3];
    const at = (sa: number, sb: number, sc: number) => {
      const signs = [0, 0, 0];
      [signs[a], signs[b], signs[c]] = [sa, sb, sc];
      return signs;
    };
    for (const s of pair) push([[a, at(s, -1, -1)], [a, at(s, 1, -1)], [a, at(s, 1, 1)], [a, at(s, -1, 1)]], 0);
    if (!cut) continue;
    for (const s of pair) for (const t of pair) push([[a, at(s, t, -1)], [a, at(s, t, 1)], [b, at(s, t, 1)], [b, at(s, t, -1)]], 1);
  }
  if (cut) for (const i of pair) for (const j of pair) for (const k of pair) push([[0, [i, j, k]], [1, [i, j, k]], [2, [i, j, k]]], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("edge", new THREE.Float32BufferAttribute(edge, 1));
  return g;
}

/** A cylinder whose texture is measured in metres round and up. */
export function cyl(top: number, bottom: number, h: number, seg = 12) {
  const g = new THREE.CylinderGeometry(top, bottom, h, seg);
  const round = Math.max(1, Math.round((top + bottom) * Math.PI));
  const { uv } = g.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, uv.getY(i) * Math.max(h, 0.2));
  return g;
}

/** Tilts a surface by the wear tile, whatever way its texture runs. */
export const TILT = /* glsl */ `
  vec3 zpTilt(vec3 n, vec2 st, vec2 lean) {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 s0 = dFdx(st), s1 = dFdy(st);
    vec3 a = cross(q1, n), b = cross(n, q0);
    vec3 t = a * s0.x + b * s1.x, u = a * s0.y + b * s1.y;
    float d = max(dot(t, t), dot(u, u));
    return d == 0.0 ? n : normalize(n + (t * lean.x + u * lean.y) * inversesqrt(d));
  }`;

/** Lowered where there is no bloom pass, so neon keeps its colour. */
export const glowLevel = { value: 1 };

export function solidMaterial(options: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, ...options });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uGlow: glowLevel, uWear: wear(), uSpill: spill });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", /* glsl */ `#include <common>
        attribute float glow; attribute float rough; attribute float finish;
        varying float vGlow; varying float vRough; varying vec2 vSt; varying vec3 vAt; flat varying float vFinish;`)
      .replace("#include <begin_vertex>", /* glsl */ `#include <begin_vertex>
        vGlow = glow; vRough = rough; vSt = uv; vFinish = finish;
        vec4 at = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          at = instanceMatrix * at;
        #endif
        vAt = (modelMatrix * at).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying float vGlow; varying float vRough; varying vec2 vSt; varying vec3 vAt; flat varying float vFinish;
        uniform float uGlow; uniform sampler2D uWear; uniform sampler2D uSpill;`)
      .replace("#include <normalmap_pars_fragment>", `#include <normalmap_pars_fragment>\n${TILT}`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        vec4 mark = texture2D(uWear, vSt * 0.52);
        /* Rain drags dirt down a wall in long thin runs. */
        float run = texture2D(uWear, vSt * vec2(1.15, 0.1) + 0.37).b;
        float stone = step(1.5, vFinish), edge = vFinish - stone * 2.0, real = 1.0 - min(vGlow * 4.0, 1.0);
        float dirt = smoothstep(0.42, 0.95, mark.b * 0.55 + run * 0.6) * real;
        float rust = smoothstep(0.66, 0.95, run * 0.72 + mark.b * 0.38 - 0.1 * smoothstep(0.2, 2.6, vAt.y)) * (1.0 - stone) * real;
        float bare = edge * (1.0 - stone) * smoothstep(0.3, 0.62, mark.b) * real;
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * mark.b, real) * (1.0 - dirt * 0.52) * (1.0 - mark.a * 0.6 * stone);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.036, 0.018), rust * 0.62);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.36, 0.38), bare * 0.8 + edge * stone * 0.25);
        /* Dark where it meets the roof. */
        diffuseColor.rgb *= vAt.y < -0.1 ? 1.0 : 0.45 + 0.55 * smoothstep(0.0, 0.5, vAt.y);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vRough + (mark.b - 0.5) * 0.34 * real + rust * 0.35 + stone * 0.38 - bare * 0.1, 0.08, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = mix(metalness * (1.0 - stone) * (1.0 - rust), 0.75, bare);")
      .replace("#include <normal_fragment_maps>", "normal = zpTilt(normal, vSt, (mark.rg - 0.5) * mix(0.34, 1.1, stone) * real);")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * uGlow;",
      )
      .replace("#include <lights_fragment_end>", /* glsl */ `#include <lights_fragment_end>
        reflectedLight.directSpecular /= 1.0 + reflectedLight.directSpecular / 1.1;
        /* Lamps near by, read from the pools they throw on the floor. */
        vec3 faces = (vec4(normal, 0.0) * viewMatrix).xyz;
        vec3 pool = texture2D(uSpill, vec2(vAt.x + faces.x * 1.5, -vAt.z - faces.z * 1.5) / 60.0 + 0.5).rgb;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * pool * step(-0.1, vAt.y) * (0.5 + 2.4 * exp(-vAt.y * 0.42)) * (1.0 - 0.6 * abs(faces.y));`);
  };
  m.customProgramCacheKey = () => "zp-solid";
  return m;
}

/** Soft round falloff used by halos, mist and particles. */
export function radialTexture(stops: [number, string][], size = 64) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowSprite(map: THREE.Texture, color: number, size: number, opacity = 1) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, color, opacity, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
  );
  s.scale.setScalar(size);
  return s;
}

/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Shortest signed turn from one heading to another. */
export const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
