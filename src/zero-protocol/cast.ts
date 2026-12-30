import * as THREE from "three";

import { Motion } from "./motion";
import { glowLevel } from "./parts";
import type { EnemyRole } from "./rounds";
import { open } from "./squeeze";

/* The people: skinned human models built by scripts/zero-protocol-cast from
   MakeHuman's CC0 data. One packed file each, holding the mesh at three levels
   of detail, its skeleton and its two textures. */

export type Role = "hero" | EnemyRole;
/** In the order the rounds call for them. */
export const FOES: EnemyRole[] = ["warden", "striker", "elite", "boss"];

export type BoneName =
  | "hips" | "spine" | "chest" | "neck" | "head"
  | "clavL" | "armL" | "foreL" | "handL" | "fingL" | "tipL" | "thumbL" | "clavR" | "armR" | "foreR" | "handR" | "fingR" | "tipR" | "thumbR"
  | "thighL" | "shinL" | "footL" | "toeL" | "thighR" | "shinR" | "footR" | "toeR"
  | "coatBL" | "coatBR" | "coatFL" | "coatFR";

type Span = [offset: number, length: number];
interface Header {
  count: number;
  lo: number[];
  hi: number[];
  bones: BoneName[];
  parent: Record<BoneName, BoneName | null>;
  at: Record<BoneName, [number, number, number]>;
  fingertip: Record<"L" | "R", [number, number, number]>;
  position: Span;
  normal: Span;
  uv: Span;
  skin: Span;
  weight: Span;
  extra: Span;
  levels: Span[];
  albedo: Span;
  relief: Span;
}

export class Model {
  readonly bones: BoneName[];
  readonly parent: Header["parent"];
  readonly at = {} as Record<BoneName, THREE.Vector3>;
  /** Orientation of each bone as modelled. The person stands with arms out;
      turning every bone to zero lets the arms hang and the legs close, which
      is the pose all the clips are written from. */
  readonly rest = {} as Record<BoneName, THREE.Quaternion>;
  private readonly levels: THREE.BufferGeometry[];

  constructor(header: Header, data: ArrayBuffer, readonly albedo: THREE.Texture, readonly relief: THREE.Texture) {
    this.bones = header.bones;
    this.parent = header.parent;
    for (const b of header.bones) this.at[b] = new THREE.Vector3(...header.at[b]);
    this.orient();

    const view = <T extends ArrayBufferView>(T: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }, [o, n]: Span) => new T(data, o, n / T.BYTES_PER_ELEMENT);
    const packed = view(Uint16Array, header.position);
    const position = new Float32Array(header.count * 3);
    for (let i = 0; i < header.count; i++) {
      for (let a = 0; a < 3; a++) position[i * 3 + a] = header.lo[a] + (packed[i * 4 + a] / 65535) * (header.hi[a] - header.lo[a]);
    }
    const shared = {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(view(Int8Array, header.normal), 4, true),
      uv: new THREE.BufferAttribute(view(Uint16Array, header.uv), 2, true),
      skinIndex: new THREE.BufferAttribute(view(Uint8Array, header.skin), 4),
      skinWeight: new THREE.BufferAttribute(view(Uint8Array, header.weight), 4, true),
      extra: new THREE.BufferAttribute(view(Uint8Array, header.extra), 4, true),
    };
    this.levels = header.levels.map((span) => {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(shared)) g.setAttribute(name, a);
      return g.setIndex(new THREE.BufferAttribute(view(Uint16Array, span), 1));
    });
  }

  /** 0 is the richest. */
  geometry(level: number) {
    return this.levels[Math.min(level, this.levels.length - 1)];
  }

  private orient() {
    const down = new THREE.Vector3(0, -1, 0);
    const dir = (a: BoneName, b: BoneName) => this.at[b].clone().sub(this.at[a]).normalize();
    for (const b of this.bones) this.rest[b] = new THREE.Quaternion();
    for (const s of ["L", "R"] as const) {
      const bone = (n: string) => `${n}${s}` as BoneName;
      const turn = (from: THREE.Vector3, to: THREE.Vector3, on: THREE.Quaternion) => new THREE.Quaternion().setFromUnitVectors(from, to).multiply(on);
      const upper = dir(bone("arm"), bone("fore"));
      const lower = dir(bone("fore"), bone("hand"));
      const palm = dir(bone("hand"), bone("fing"));
      const arm = turn(down, upper, new THREE.Quaternion());
      const fore = turn(upper, lower, arm);
      const hand = turn(lower, palm, fore);
      /* Thumbs forward when the arms hang: half the roll sits in the forearm. */
      const thumb = this.at[bone("thumb")].clone().sub(this.at[bone("hand")]).applyQuaternion(hand.clone().invert());
      const roll = Math.atan2(thumb.x, thumb.z);
      const twist = (k: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll * k);
      this.rest[bone("arm")] = arm;
      this.rest[bone("fore")] = fore.multiply(twist(0.5));
      this.rest[bone("hand")] = hand.multiply(twist(1));
      for (const f of ["fing", "tip", "thumb"]) this.rest[bone(f)] = this.rest[bone("hand")].clone();
      const thigh = dir(bone("thigh"), bone("shin"));
      const shin = dir(bone("shin"), bone("foot"));
      this.rest[bone("thigh")] = turn(down, thigh, new THREE.Quaternion());
      this.rest[bone("shin")] = turn(thigh, shin, this.rest[bone("thigh")]);
      for (const f of ["foot", "toe"]) this.rest[bone(f)] = this.rest[bone("shin")].clone();
    }
  }
}

/** Reads one packed character. No network or blob URLs: only bytes in hand. */
export async function unpack(bytes: ArrayBuffer): Promise<Model> {
  const { header, base, data } = open<Header>(bytes);
  const picture = async ([o, n]: Span, color: boolean) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes, base + o, n)], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const t = new THREE.Texture(image);
    t.flipY = false;
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const [albedo, relief] = await Promise.all([picture(header.albedo, true), picture(header.relief, false)]);
  return new Model(header, data, albedo, relief);
}

/** Kade and how everyone moves come first; the rest join as they arrive. */
export type Cast = Partial<Record<Role, Model>> & { hero: Model; motion: Motion };

/** Says where a packed file's bytes come from: a server or the page. */
export type Source = (name: Role | "motion") => Promise<ArrayBuffer>;

export async function loadCast(source: Source): Promise<Cast> {
  const [motion, hero] = await Promise.all([source("motion").then((b) => new Motion(b)), source("hero").then(unpack)]);
  return { motion, hero };
}

/* A film crew's lights, carried along with whoever is in shot. They are set to
   the lens: a warm key over its left shoulder, moonlight and sodium lamps from
   behind on either side. Only people feel them, so the roof keeps its dark and
   they stand out from it wherever they go. */
const STUDIO = /* glsl */ `
  {
    vec3 eye = normalize(vViewPosition);
    bool skin = vExtra.z > 2.5 && vExtra.z < 3.5;
    bool leather = vExtra.z > 0.5 && vExtra.z < 1.5;
    /* Less reaches what points at the floor. */
    float open = 0.62 + 0.38 * smoothstep(-0.7, 0.5, (vec4(normal, 0.0) * viewMatrix).y);

    vec3 key = vec3(-0.46, 0.55, 0.697);
    const vec3 seen = vec3(0.2126, 0.7152, 0.0722);
    float pale = dot(diffuseColor.rgb, seen);
    /* The key makes up for light that is missing, and eases off pale cloth. */
    float had = dot(reflectedLight.directDiffuse, seen) / max(pale, 0.01);
    float want = (1.0 - 0.72 * smoothstep(0.12, 0.85, had)) * (1.0 - 0.5 * smoothstep(0.25, 0.75, pale));
    float k = dot(normal, key);
    float lit = mix(smoothstep(-0.3, 0.95, k), smoothstep(0.06, 0.42, k), 0.5) * open * want;
    vec3 warm = vec3(1.0, 0.93, 0.85);
    reflectedLight.directDiffuse += diffuseColor.rgb * warm * lit * uStudio.x;
    /* Blood shows where light runs out across skin. */
    if (skin) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.5, 0.11, 0.05) * smoothstep(-0.35, 0.05, k) * smoothstep(0.5, 0.05, k) * uStudio.x * 0.5 * want;
    /* Fill: enough blue to read a shape by, never enough to flatten it. */
    reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.55, 0.74, 1.0) * open * uStudio.y;

    float sheen = pow(saturate(dot(normal, normalize(key + eye))), mix(70.0, 9.0, roughnessFactor));
    reflectedLight.directSpecular += warm * sheen * (leather ? 0.2 : skin ? 0.07 : 0.05) * (1.15 - roughnessFactor) * open * uStudio.x;

    /* Rims follow the body, not the weave, or they break up into sparkle. */
    vec3 body = normalize(nonPerturbedNormal * 1.6 + normal);
    float edge = pow(1.0 - saturate(dot(body, eye)), 2.3);
    vec3 cloth = mix(vec3(0.3), diffuseColor.rgb, 0.45);
    float left = edge * smoothstep(-0.05, 0.75, dot(body, vec3(-0.86, 0.34, -0.38)));
    float right = edge * smoothstep(-0.05, 0.75, dot(body, vec3(0.88, 0.26, -0.4)));
    reflectedLight.directSpecular += cloth * (vec3(0.2, 0.5, 1.0) * left * 1.45 + vec3(1.0, 0.43, 0.11) * right * 1.6) * uStudio.z;
  }`;
/** Key, fill and rim strength. */
export const studio = { value: new THREE.Vector3(0.62, 0.1, 1) };

/** Photographic skin, cloth and gear under the game's lighting. */
export function personMaterial(model: Model) {
  const m = new THREE.MeshStandardMaterial({
    map: model.albedo, normalMap: model.relief, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.36, alphaToCoverage: true, envMapIntensity: 1.75,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glowLevel;
    shader.uniforms.uStudio = studio;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 extra;\nvarying vec3 vExtra;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvExtra = vec3(extra.x, extra.y * 4.0, extra.z * 255.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vExtra;\nuniform float uGlow;\nuniform vec3 uStudio;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vExtra.x;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vExtra.y * (0.45 + 0.55 * uGlow);
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
        /* Light bleeds through skin at its edges; cloth catches it on its nap. */
        if (vExtra.z > 2.5 && vExtra.z < 3.5) totalEmissiveRadiance += diffuseColor.rgb * vec3(0.55, 0.16, 0.09) * rim * 0.35;
        else if (vExtra.z > 1.5 && vExtra.z < 2.5) totalEmissiveRadiance += diffuseColor.rgb * rim * 0.25;`,
      )
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular /= 1.0 + reflectedLight.directSpecular / 1.1;\n" + STUDIO);
  };
  m.customProgramCacheKey = () => "zp-person";
  return m;
}
