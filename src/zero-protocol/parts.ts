import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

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
  g.deleteAttribute("uv");
  const n = g.attributes.position.count;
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

export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const cyl = (top: number, bottom: number, h: number, seg = 12) =>
  new THREE.CylinderGeometry(top, bottom, h, seg);

/** Lowered where there is no bloom pass, so neon keeps its colour. */
export const glowLevel = { value: 1 };

export function solidMaterial(options: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, ...options });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glowLevel;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float glow;\nattribute float rough;\nvarying float vGlow;\nvarying float vRough;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;\nvRough = rough;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGlow;\nvarying float vRough;\nuniform float uGlow;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * uGlow;",
      )
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular /= 1.0 + reflectedLight.directSpecular / 1.1;");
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
