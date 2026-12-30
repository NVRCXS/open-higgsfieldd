import * as THREE from "three";

/* The look: blue in the dark, amber in the light, black that keeps its detail.
   It takes the place of Three's custom tone curve, so everything drawn passes
   through it once and it costs no pass of its own. */

THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
    /* Worked in roughly the steps the eye sees. */
    vec3 c = sqrt(ACESFilmicToneMapping(color));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float dark = 1.0 - smoothstep(0.0, 0.5, l);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.16 * (1.0 - dark * 0.7));
    /* Tinted by weight, so true black stays black. */
    c *= mix(vec3(1.0), vec3(0.78, 1.0, 1.2), dark * 0.9);
    c *= mix(vec3(1.0), vec3(1.035, 1.0, 0.94), smoothstep(0.45, 0.95, l));
    /* Greyer colours gain the most. Skin sits between red and yellow, and is left be. */
    float hi = max(c.r, max(c.g, c.b)), spread = hi - min(c.r, min(c.g, c.b));
    float skin = smoothstep(0.02, 0.1, c.r - c.g) * smoothstep(0.0, 0.06, c.g - c.b);
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.0 + 0.2 * (1.0 - spread / max(hi, 1e-3)) * (1.0 - skin));
    return saturate(c * c);
  }`,
);
