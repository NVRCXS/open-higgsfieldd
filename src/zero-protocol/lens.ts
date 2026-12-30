import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/* The picture's last mile. The scene is drawn in high dynamic range, so only
   what truly shines passes white and glows; then glow, sharpness and tone go
   on in a single pass at the screen's own resolution. */

const FULL = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** A quarter of the size in four taps. The first one keeps only what shines. */
const DOWN = /* glsl */ `
  uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFirst;
  varying vec2 vUv;
  vec4 tap(vec2 o) {
    vec3 c = min(texture2D(uMap, vUv + o * uTexel).rgb, vec3(24.0));
    float top = max(c.r, max(c.g, c.b));
    /* Lit surfaces are rolled off below one, so this picks lights and power. */
    float over = clamp(top - 0.72, 0.0, 0.56);
    float keep = max(top - 1.0, over * over / 1.12) / max(top, 1e-4);
    c *= mix(1.0, keep, uFirst);
    /* Weighed down when bright: one hot pixel must not make the glow flicker. */
    float w = mix(1.0, 1.0 / (1.0 + max(c.r, max(c.g, c.b))), uFirst);
    return vec4(c, 1.0) * w;
  }
  void main() {
    float o = uFirst > 0.5 ? 1.0 : 0.5;
    vec4 s = tap(vec2(-o, -o)) + tap(vec2(o, -o)) + tap(vec2(-o, o)) + tap(vec2(o, o));
    gl_FragColor = vec4(s.rgb / s.a, 1.0);
  }`;

const UP = /* glsl */ `
  uniform sampler2D uMap; uniform vec2 uTexel; uniform float uGain;
  varying vec2 vUv;
  void main() {
    vec4 d = uTexel.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
    vec3 s = texture2D(uMap, vUv).rgb * 4.0;
    s += (texture2D(uMap, vUv + d.xw).rgb + texture2D(uMap, vUv + d.zw).rgb + texture2D(uMap, vUv + d.wy).rgb + texture2D(uMap, vUv - d.wy).rgb) * 2.0;
    s += texture2D(uMap, vUv + d.xy).rgb + texture2D(uMap, vUv - d.xy).rgb + texture2D(uMap, vUv + d.zy).rgb + texture2D(uMap, vUv - d.zy).rgb;
    gl_FragColor = vec4(s / 16.0 * uGain, 1.0);
  }`;

/** Metres from the lens, read back from the depth the scene left behind. */
const DEPTH = /* glsl */ `
  uniform sampler2D uDepth; uniform vec2 uRange;
  float far(vec2 uv) { return uRange.x * uRange.y / (uRange.y - texture2D(uDepth, uv).r * (uRange.y - uRange.x)); }`;

/** How shut in each point is by what stands near it, at half size. */
const SHADE = /* glsl */ `
  uniform vec2 uTexel; uniform vec2 uSlope;
  varying vec2 vUv;
  ${DEPTH}
  /* By whole depth pixels: the middle of a half-size one falls between four. */
  vec3 at(vec2 pixel) { vec2 uv = (pixel + 0.5) * uTexel; float z = far(uv); return vec3((uv * 2.0 - 1.0) * uSlope * z, -z); }
  void main() {
    vec2 here = floor(gl_FragCoord.xy) * 2.0;
    vec3 p = at(here);
    float z = -p.z;
    gl_FragColor = vec4(1.0);
    if (z > 32.0) return;
    vec3 l = p - at(here - vec2(1.0, 0.0)), r = at(here + vec2(1.0, 0.0)) - p;
    vec3 d = p - at(here - vec2(0.0, 1.0)), u = at(here + vec2(0.0, 1.0)) - p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
    vec2 reach = min(vec2(0.42 / z) / uSlope * 0.5, vec2(0.1)) / uTexel;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
    float shut = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = turn + float(i) * 2.39996, k = sqrt((float(i) + 0.6) / 8.0);
      vec3 v = at(floor(here + vec2(cos(a), sin(a)) * k * reach)) - p;
      float len = dot(v, v);
      shut += max(0.0, dot(v, n) - 0.015 - 0.0025 * z) / (len + 0.012) * max(0.0, 1.0 - len / 0.18);
    }
    gl_FragColor = vec4(mix(clamp(1.0 - shut * 0.2, 0.25, 1.0), 1.0, smoothstep(18.0, 32.0, z)));
  }`;

/** The background out of focus. Only what is behind the fight is gathered, so
    nobody's outline smears into it. */
const SOFT = /* glsl */ `
  uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFocus; uniform float uWide;
  varying vec2 vUv;
  ${DEPTH}
  void main() {
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 24; i++) {
      float a = turn + float(i) * 2.39996, k = sqrt((float(i) + 0.5) / 24.0) * 0.0095;
      vec2 uv = vUv + vec2(cos(a), sin(a) * uWide) * k;
      float w = clamp((far(uv) - uFocus) / uFocus, 0.0, 1.0) + 1e-4;
      sum += vec4(min(texture2D(uMap, uv).rgb, vec3(6.0)), 1.0) * w;
    }
    gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
  }`;

const LAST = /* glsl */ `
  uniform sampler2D uShade; uniform vec2 uShadeTexel; uniform float uDeep; uniform sampler2D uSoft; uniform float uBlur; uniform float uFocus;
  ${DEPTH}
  uniform sampler2D uMap; uniform sampler2D uGlow; uniform vec2 uTexel; uniform float uBloom; uniform float uSharp;
  varying vec2 vUv;
  /* Neighbours are compared as the eye will see them, not in raw light. */
  vec3 near(vec2 o) { vec3 c = texture2D(uMap, vUv + o * uTexel).rgb; return c / (1.0 + max(c.r, max(c.g, c.b))); }
  void main() {
    vec3 c = near(vec2(0.0));
    vec3 n = near(vec2(0.0, 1.0)), s = near(vec2(0.0, -1.0)), e = near(vec2(1.0, 0.0)), w = near(vec2(-1.0, 0.0));
    /* Held between its neighbours, sharpening cannot ring or crawl. */
    vec3 crisp = clamp(c + (c - (n + s + e + w) * 0.25) * uSharp, min(c, min(min(n, s), min(e, w))), max(c, max(max(n, s), max(e, w))));
    vec3 light = crisp / max(1.0 - max(crisp.r, max(crisp.g, crisp.b)), 1e-3);
    if (uDeep > 0.5) {
      vec2 o = uShadeTexel;
      float open = (texture2D(uShade, vUv + o).r + texture2D(uShade, vUv - o).r + texture2D(uShade, vUv + vec2(o.x, -o.y)).r + texture2D(uShade, vUv + vec2(-o.x, o.y)).r) * 0.25;
      /* Not over anything that shines: light is not something shade falls on. */
      light *= mix(open, 1.0, smoothstep(0.5, 1.1, max(light.r, max(light.g, light.b))));
      if (uBlur > 0.01) light = mix(light, (texture2D(uSoft, vUv + o).rgb + texture2D(uSoft, vUv - o).rgb + texture2D(uSoft, vUv + vec2(o.x, -o.y)).rgb + texture2D(uSoft, vUv + vec2(-o.x, o.y)).rgb) * 0.25, smoothstep(0.02, 0.4, (far(vUv) - uFocus) / uFocus) * uBlur);
    }
    light += texture2D(uGlow, vUv).rgb * uBloom;
    gl_FragColor = vec4(light, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    /* Half a step of noise: night skies band without it. */
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  }`;

const LEVELS = 5;
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, options: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms: { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, ...uniforms }, depthTest: false, depthWrite: false, ...options });

export class Lens {
  /** Where the scene is drawn. */
  readonly target: THREE.WebGLRenderTarget;
  private readonly mips: THREE.WebGLRenderTarget[];
  private readonly down = pass(DOWN, { uFirst: { value: 1 } }, { toneMapped: false });
  private readonly up = pass(UP, { uGain: { value: 1 } }, { toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  private readonly depth = { uDepth: { value: null as THREE.Texture | null }, uRange: { value: new THREE.Vector2() }, uFocus: { value: 1 } };
  private readonly shade = pass(SHADE, { ...this.depth, uSlope: { value: new THREE.Vector2() } }, { toneMapped: false });
  private readonly soft = pass(SOFT, { ...this.depth, uWide: { value: 1 } }, { toneMapped: false });
  private readonly last = pass(LAST, {
    ...this.depth, uGlow: { value: null }, uBloom: { value: 0 }, uSharp: { value: 0.5 },
    uDeep: { value: 0 }, uShade: { value: null }, uShadeTexel: { value: new THREE.Vector2() }, uSoft: { value: null }, uBlur: { value: 0 },
  }, { toneMapped: true });
  /** Half-size pictures: how shut in each point is, and the scene out of focus. */
  private readonly shaded = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly blurred: THREE.WebGLRenderTarget;
  private readonly quad = new FullScreenQuad();
  /** Glow sizes in use; 0 is no glow. */
  private levels = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { extensions } = renderer;
    const deep = extensions.has("EXT_color_buffer_float") || extensions.has("EXT_color_buffer_half_float");
    const type = deep ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type, samples: 4 });
    this.blurred = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    this.mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  }

  /** Pixels to draw the scene at, edge smoothing samples, glow sizes, and
      whether to keep the depth for shade in corners and focus in finishers. */
  configure(width: number, height: number, samples: number, levels: number, deep: boolean) {
    const { target } = this;
    samples = Math.min(samples, this.renderer.capabilities.maxSamples);
    if (target.samples !== samples || !!target.depthTexture !== deep) {
      target.dispose();
      target.samples = samples;
      target.depthTexture = deep ? new THREE.DepthTexture(width, height) : null;
      this.depth.uDepth.value = target.depthTexture;
      this.last.uniforms.uDeep.value = deep ? 1 : 0;
    }
    target.setSize(width, height);
    for (const t of [this.shaded, this.blurred]) t.setSize(deep ? Math.ceil(width / 2) : 1, deep ? Math.ceil(height / 2) : 1);
    this.last.uniforms.uShadeTexel.value.set(1 / this.shaded.width, 1 / this.shaded.height);
    this.mips.forEach((m, i) => m.setSize(Math.max(1, Math.round(width / (4 << i))), Math.max(1, Math.round(height / (4 << i)))));
    this.levels = Math.min(LEVELS, levels);
  }

  /** `blur` 0..1 softens whatever is well beyond `focus` metres. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, blur = 0, focus = 1) {
    const { renderer, target, mips, levels, down, up, last } = this;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (target.depthTexture) {
      this.depth.uRange.value.set(camera.near, camera.far);
      this.depth.uFocus.value = focus;
      const high = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      this.shade.uniforms.uSlope.value.set(high * camera.aspect, high);
      this.draw(this.shade, target, this.shaded);
      last.uniforms.uShade.value = this.shaded.texture;
      last.uniforms.uBlur.value = blur;
      if (blur > 0.01) {
        this.soft.uniforms.uWide.value = camera.aspect;
        this.draw(this.soft, target, this.blurred);
        last.uniforms.uSoft.value = this.blurred.texture;
      }
    }
    for (let i = 0; i < levels; i++) {
      down.uniforms.uFirst.value = i ? 0 : 1;
      this.draw(down, i ? mips[i - 1] : target, mips[i]);
    }
    /* Widest first, each laid over the next one in. */
    renderer.autoClear = false;
    for (let i = levels - 1; i > 0; i--) this.draw(up, mips[i], mips[i - 1]);
    renderer.autoClear = true;
    last.uniforms.uGlow.value = mips[0].texture;
    last.uniforms.uBloom.value = levels ? 0.42 / levels : 0;
    this.draw(last, target, null);
  }

  private draw(material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null) {
    material.uniforms.uMap.value = from.texture;
    material.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  dispose() {
    for (const t of [this.target, this.shaded, this.blurred, ...this.mips]) t.dispose();
    for (const m of [this.down, this.up, this.last, this.shade, this.soft]) m.dispose();
    this.quad.dispose();
  }
}
