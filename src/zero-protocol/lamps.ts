import * as THREE from "three";

import { reflected } from "./mirror";
import { box, cyl, damp, glowSprite, merge, part, radialTexture, solidMaterial } from "./parts";

/* Two motorised floodlights on towers at opposite corners of the roof. They
   sweep on their own, then swing onto the fight as it heats up. */

const CONE_ANGLE = 0.16;

const CONE_VERTEX = /* glsl */ `
  varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main() {
    vAlong = position.z;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * vec3(position.xy, 0.0));
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const CONE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor; uniform float uPower; uniform float uTime;
  varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main() {
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
    float fall = pow(1.0 - vAlong, 1.3) * 0.85 + 0.1;
    float haze = 0.8 + 0.2 * sin(vW.y * 0.55 + uTime * 1.3) * sin(vW.x * 0.4 - uTime * 0.9 + vW.z * 0.3);
    /* Thin out near the lens, or standing in the beam whites out the view. */
    float lens = smoothstep(2.0, 26.0, distance(vW, cameraPosition)) * 0.92 + 0.08;
    gl_FragColor = vec4(uColor * edge * fall * haze * lens * uPower, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Floodlight {
  readonly spot: THREE.SpotLight;
  private readonly head: THREE.Mesh;
  private readonly cone: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly glare: THREE.Sprite;
  private readonly lamp: THREE.Vector3;
  private readonly aim = new THREE.Vector3();
  private time: number;

  constructor(scene: THREE.Scene, x: number, z: number, height: number, color: number, private readonly phase: number) {
    this.time = phase;
    this.lamp = new THREE.Vector3(x, height, z);
    const material = solidMaterial({ metalness: 0.5 });
    const steel = 0x2b343a;
    const tower = [part(box(1.3, 0.3, 1.3), 0x15191d, { pos: [0, 0.15, 0] })];
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) tower.push(part(cyl(0.05, 0.07, height), steel, { pos: [sx * 0.42, height / 2, sz * 0.42] }));
    for (let y = 1; y < height; y += 1.5) for (const r of [0, Math.PI / 2]) tower.push(part(box(0.9, 0.05, 0.05), steel, { pos: [0, y, 0], rot: [0, r, 0.5] }));
    tower.push(part(box(1.1, 0.12, 1.1), steel, { pos: [0, height - 0.55, 0] }));
    const mast = new THREE.Mesh(merge(tower), material);
    mast.position.set(x, 0, z);
    mast.castShadow = true;
    this.head = new THREE.Mesh(
      merge([
        part(cyl(0.52, 0.34, 0.6, 20), steel, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, -0.25] }),
        part(cyl(0.46, 0.46, 0.05, 20), color, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 0.06], glow: 3 }),
        part(box(1.2, 0.08, 0.14), steel, { pos: [0, 0, -0.3] }),
      ]),
      material,
    );
    this.head.position.copy(this.lamp);
    const halo = radialTexture([[0, "#fff"], [0.18, "rgba(255,255,255,.55)"], [0.5, "rgba(255,255,255,.1)"], [1, "transparent"]]);
    this.glare = glowSprite(halo, color, 1);
    this.glare.position.copy(this.lamp);

    this.spot = new THREE.SpotLight(color, 5, 0, CONE_ANGLE * 1.25, 0.6, 0);
    this.spot.position.copy(this.lamp);
    this.spot.castShadow = true;
    this.spot.shadow.camera.near = 3;
    this.spot.shadow.camera.far = 75;
    this.spot.shadow.bias = -0.0008;
    this.spot.shadow.normalBias = 0.035;
    this.spot.shadow.radius = 1.9;
    this.spot.shadow.autoUpdate = false;

    this.cone = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 0.05, 1, 32, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.ShaderMaterial({
        vertexShader: CONE_VERTEX,
        fragmentShader: CONE_FRAGMENT,
        uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: 0.2 }, uTime: { value: 0 } },
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
      }),
    );
    this.cone.frustumCulled = false;
    this.cone.position.copy(this.lamp);
    scene.add(reflected(mast), reflected(this.head), this.glare, reflected(this.spot), this.spot.target, this.cone);
  }

  shadows(size: number) {
    this.spot.castShadow = size > 0;
    if (!size) return;
    this.spot.shadow.mapSize.setScalar(size);
    this.spot.shadow.map?.dispose();
    this.spot.shadow.map = null;
    this.spot.shadow.needsUpdate = true;
  }

  /** How far the beam is from a place on the roof. */
  gap(at: THREE.Vector3) {
    return Math.hypot(this.aim.x - at.x, this.aim.z - at.z);
  }

  /** `attention` 0..1 pulls the lamp from its own sweep onto the focus point. */
  update(dt: number, realDt: number, focus: THREE.Vector3, attention: number, camera: THREE.Vector3) {
    this.time += dt;
    const t = this.time;
    const gx = THREE.MathUtils.lerp(Math.sin(t * 0.31 + this.phase) * 17, focus.x, attention);
    const gz = THREE.MathUtils.lerp(Math.sin(t * 0.23 + this.phase * 2) * 16, focus.z, attention);
    /* Partly real time: lamps keep finding the action during bullet time. */
    const k = damp(2.2, realDt * 0.4 + dt * 0.6);
    this.aim.x += (gx - this.aim.x) * k;
    this.aim.z += (gz - this.aim.z) * k;
    this.spot.target.position.copy(this.aim);
    this.spot.target.updateMatrixWorld();
    this.head.lookAt(this.aim);
    const reach = this.lamp.distanceTo(this.aim) * 1.1;
    const radius = Math.tan(CONE_ANGLE) * reach;
    this.cone.lookAt(this.aim);
    this.cone.scale.set(radius, radius, reach);
    this.cone.material.uniforms.uTime.value = t;
    this.cone.material.uniforms.uPower.value = 0.13 + attention * 0.08;
    this.spot.intensity = 3 + attention * 1.6;
    toCamera.copy(camera).sub(this.lamp).normalize();
    toAim.copy(this.aim).sub(this.lamp).normalize();
    this.glare.scale.setScalar(1.6 + Math.pow(Math.max(0, toCamera.dot(toAim)), 60) * 9);
  }
}

const toCamera = new THREE.Vector3();
const toAim = new THREE.Vector3();
