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

const LAST = /* glsl */ `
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
  private readonly last = pass(LAST, { uGlow: { value: null }, uBloom: { value: 0 }, uSharp: { value: 0.5 } }, { toneMapped: true });
  private readonly quad = new FullScreenQuad();
  /** Glow sizes in use; 0 is no glow. */
  private levels = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { extensions } = renderer;
    const deep = extensions.has("EXT_color_buffer_float") || extensions.has("EXT_color_buffer_half_float");
    const type = deep ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type, samples: 4 });
    this.mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  }

  /** Pixels to draw the scene at, edge smoothing samples, and glow sizes. */
  configure(width: number, height: number, samples: number, levels: number) {
    const { target } = this;
    samples = Math.min(samples, this.renderer.capabilities.maxSamples);
    if (target.samples !== samples) {
      target.dispose();
      target.samples = samples;
    }
    target.setSize(width, height);
    this.mips.forEach((m, i) => m.setSize(Math.max(1, Math.round(width / (4 << i))), Math.max(1, Math.round(height / (4 << i)))));
    this.levels = Math.min(LEVELS, levels);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer, target, mips, levels, down, up, last } = this;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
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
    this.target.dispose();
    for (const m of this.mips) m.dispose();
    for (const m of [this.down, this.up, this.last]) m.dispose();
    this.quad.dispose();
  }
}
