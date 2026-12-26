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
  /** Procedural surface: see FABRIC. */
  kind?: number;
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
  g.setAttribute("kind", new THREE.BufferAttribute(new Float32Array(n).fill(o.kind ?? 0), 1));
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

/** Values for PartOptions.kind; the shader below gives each its own surface. */
export const FABRIC = { plain: 0, leather: 1, wool: 2, skin: 3, hair: 4, cotton: 5 };

/** Solid material plus grain, weave, pores and creases computed from the bind
    pose, so surfaces hold up in close shots without any texture downloads. */
export function characterMaterial(options: THREE.MeshStandardMaterialParameters) {
  const m = solidMaterial({ metalness: 0, ...options });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    base.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float kind;\nvarying float vKind;\nvarying vec3 vBind;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind = kind;\nvBind = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying float vKind; varying vec3 vBind;
        float zpH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float zpN(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(zpH(i), zpH(i + vec3(1,0,0)), f.x), mix(zpH(i + vec3(0,1,0)), zpH(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(zpH(i + vec3(0,0,1)), zpH(i + vec3(1,0,1)), f.x), mix(zpH(i + vec3(0,1,1)), zpH(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        /* Height in metres. Fine grain fades out before it can shimmer. */
        float zpHeight(vec3 p, float k, float fine) {
          if (k < 0.5) return 0.0;
          if (k < 1.5) {
            return zpN(p * vec3(14.0, 8.0, 14.0) + zpN(p * 9.0) * 1.5) * 0.009 + zpN(p * 34.0) * 0.0016 + zpN(p * 260.0) * 0.0007 * fine; }
          if (k < 2.5) return zpN(p * vec3(9.0, 4.0, 9.0)) * 0.0085 + (zpN(p * vec3(700.0, 240.0, 700.0)) + zpN(p * vec3(240.0, 700.0, 240.0))) * 0.00035 * fine;
          if (k < 3.5) return zpN(p * 380.0) * 0.00022 * fine + zpN(p * 60.0) * 0.0005;
          if (k < 4.5) return zpN(vec3(atan(p.x, p.y - 1.655) * 34.0, p.z * 14.0, p.y * 9.0)) * 0.0024 * fine;
          return zpN(p * vec3(12.0, 9.0, 12.0)) * 0.007 + zpN(p * 420.0) * 0.0003 * fine;
        }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        float zpFine = smoothstep(0.004, 0.0012, length(fwidth(vBind)));
        /* Sampled at the neighbours rather than dFdx(height), which is blocky. */
        float zpHt = zpHeight(vBind, vKind, zpFine);
        float zpHx = zpHeight(vBind + dFdx(vBind), vKind, zpFine) - zpHt, zpHy = zpHeight(vBind + dFdy(vBind), vKind, zpFine) - zpHt;
        vec3 zpX = dFdx(vViewPosition), zpY = dFdy(vViewPosition);
        vec3 zpR1 = cross(zpY, normal), zpR2 = cross(normal, zpX);
        float zpDet = dot(zpX, zpR1);
        if (abs(zpDet) > 1e-12) {
          vec3 zpG = sign(zpDet) * (zpHx * zpR1 + zpHy * zpR2);
          normal = normalize(abs(zpDet) * normal + zpG * 0.9);
        }
        float zpRim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
        if (vKind > 0.5 && vKind < 1.5) {
          float wear = zpN(vBind * 19.0);
          roughnessFactor = mix(0.24, 0.5, wear);
          diffuseColor.rgb *= 0.75 + wear * 0.6;
        } else if (vKind > 1.5 && vKind < 2.5) {
          diffuseColor.rgb *= 0.86 + 0.28 * zpN(vBind * vec3(420.0, 60.0, 420.0));
          totalEmissiveRadiance += diffuseColor.rgb * zpRim * 0.5;
        } else if (vKind > 2.5 && vKind < 3.5) {
          diffuseColor.rgb *= 0.92 + 0.16 * zpN(vBind * 45.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.32, 0.2) * zpRim * 0.12;
        } else if (vKind > 3.5 && vKind < 4.5) {
          roughnessFactor = 0.3 + 0.3 * zpN(vec3(atan(vBind.x, vBind.y - 1.655) * 28.0, vBind.z * 12.0, vBind.y * 8.0));
        }`,
      );
  };
  m.customProgramCacheKey = () => "zp-character";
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
