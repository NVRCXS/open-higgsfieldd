import * as THREE from "three";

import { createFlight, stepFlight } from "./flight";
import type { FlightConfig, FlightState } from "./flight";
import { box, cyl, damp, glowSprite, merge, part, radialTexture, solidMaterial } from "./parts";

/* PLACEHOLDER ASSET: a real 3D gunship built from primitives. Swap the two
   geometries for a modelled GLB; flight, rotors, lamp and LOD stay as they are.
   The nose points along +Z. */

const LAMP = new THREE.Vector3(0, -1.35, 2.7);
const CONE_ANGLE = 0.105;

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

function fuselage(accent: number) {
  const hull = 0x2c3640;
  const dark = 0x0c0f14;
  const parts = [
    part(new THREE.SphereGeometry(1, 20, 14), hull, { scale: [1.15, 1.2, 3.1], pos: [0, 0, 0.6] }),
    part(new THREE.SphereGeometry(1, 16, 12), 0x16313d, { scale: [0.98, 0.85, 1.5], pos: [0, 0.32, 2.35], glow: 0.25 }),
    part(box(1.5, 0.9, 3), hull, { pos: [0, 1.05, -0.2] }),
    part(cyl(0.42, 0.42, 2.6), dark, { rot: [Math.PI / 2, 0, 0], pos: [0.85, 1.05, -0.5] }),
    part(cyl(0.42, 0.42, 2.6), dark, { rot: [Math.PI / 2, 0, 0], pos: [-0.85, 1.05, -0.5] }),
    part(cyl(0.3, 0.3, 0.1), 0xff7a2a, { rot: [Math.PI / 2, 0, 0], pos: [0.85, 1.05, -1.82], glow: 2.5 }),
    part(cyl(0.3, 0.3, 0.1), 0xff7a2a, { rot: [Math.PI / 2, 0, 0], pos: [-0.85, 1.05, -1.82], glow: 2.5 }),
    part(cyl(0.62, 0.24, 5.4), hull, { rot: [Math.PI / 2, 0, 0], pos: [0, 0.35, -4.5] }),
    part(box(0.14, 1.9, 1.1), hull, { pos: [0, 1.15, -7.1], rot: [-0.35, 0, 0] }),
    part(box(2.6, 0.1, 0.7), hull, { pos: [0, 0.5, -6.3] }),
    part(cyl(0.16, 0.2, 0.7), dark, { pos: [0, 1.8, 0] }),
    part(cyl(0.36, 0.36, 0.22), dark, { pos: [0, 2.12, 0] }),
    part(box(3.9, 0.12, 0.8), hull, { pos: [0, -0.2, 0.2] }),
    part(cyl(0.26, 0.26, 1.7), dark, { rot: [Math.PI / 2, 0, 0], pos: [1.8, -0.42, 0.3] }),
    part(cyl(0.26, 0.26, 1.7), dark, { rot: [Math.PI / 2, 0, 0], pos: [-1.8, -0.42, 0.3] }),
    part(box(0.05, 0.1, 3.6), accent, { pos: [1.13, 0.1, 0.2], glow: 3 }),
    part(box(0.05, 0.1, 3.6), accent, { pos: [-1.13, 0.1, 0.2], glow: 3 }),
    part(box(0.06, 0.08, 4.2), accent, { pos: [0, 0.86, -4.4], glow: 2 }),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(cyl(0.07, 0.07, 4), dark, { rot: [Math.PI / 2, 0, 0], pos: [s * 1.15, -1.65, 0.4] }));
    for (const z of [-0.6, 1.4]) parts.push(part(cyl(0.05, 0.05, 1), dark, { pos: [s * 0.95, -1.25, z], rot: [0, 0, s * 0.4] }));
  }
  return merge(parts);
}

/** Far LOD: silhouette and light strips only. */
function fuselageFar(accent: number) {
  return merge([
    part(new THREE.SphereGeometry(1, 8, 6), 0x1b2028, { scale: [1.2, 1.3, 3.1], pos: [0, 0.2, 0.6] }),
    part(cyl(0.55, 0.22, 5.4, 5), 0x1b2028, { rot: [Math.PI / 2, 0, 0], pos: [0, 0.35, -4.5] }),
    part(box(0.14, 1.9, 1.1), 0x1b2028, { pos: [0, 1.15, -7.1] }),
    part(box(2.4, 0.14, 3.6), accent, { pos: [0, 0.1, 0.2], glow: 2 }),
  ]);
}

function rotorBlades(count: number, length: number, chord: number) {
  const blades = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    blades.push(
      part(box(length, 0.05, chord), 0x090b0f, { pos: [(Math.cos(a) * length) / 2, 0, (-Math.sin(a) * length) / 2], rot: [0, a, 0] }),
    );
  }
  return merge(blades);
}

/** Streaked disc: what spinning blades look like to a camera shutter. */
function blurTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(size / 2, size / 2);
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 26; k++) {
      ctx.rotate(0.03);
      ctx.fillStyle = `rgba(150,175,200,${0.13 * (k / 26)})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, size / 2 - 2, 0, 0.034);
      ctx.fill();
    }
    ctx.rotate(Math.PI / 2 - 26 * 0.03);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface HelicopterOptions {
  name: "ALPHA" | "BRAVO";
  flight: FlightConfig;
  startAngle: number;
  accent: number;
  lightColor: number;
  rotorSpeed: number;
  /** Seconds offset and rates keep the two sweeps from ever syncing up. */
  sweep: { phase: number; rx: number; rz: number };
  shadowSize: number;
}

export class Helicopter {
  readonly name: string;
  /** Live-tunable: change radius, altitude or speed and the aircraft eases over. */
  readonly flight: FlightConfig;
  readonly state: FlightState;
  readonly root = new THREE.Group();
  readonly spot: THREE.SpotLight;
  readonly aim = new THREE.Vector3();
  readonly lamp = new THREE.Vector3();

  private readonly o: HelicopterOptions;
  private readonly rotor = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly cone: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly glare: THREE.Sprite;
  private readonly strobe: THREE.Sprite;
  private time = 0;

  constructor(scene: THREE.Scene, o: HelicopterOptions) {
    this.o = o;
    this.name = o.name;
    this.flight = { ...o.flight };
    this.state = createFlight(this.flight, o.startAngle);
    this.root.name = `PLACEHOLDER_HELICOPTER_${o.name}`;
    this.root.rotation.order = "YXZ";
    this.root.scale.setScalar(1.25);

    const material = solidMaterial({ metalness: 0.6 });
    const lod = new THREE.LOD();
    lod.addLevel(new THREE.Mesh(fuselage(o.accent), material), 0);
    lod.addLevel(new THREE.Mesh(fuselageFar(o.accent), material), 130);
    this.root.add(lod);

    const blur = new THREE.MeshBasicMaterial({ map: blurTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const disc = (r: number) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), blur);
      m.rotation.x = -Math.PI / 2;
      return m;
    };
    this.rotor.add(new THREE.Mesh(rotorBlades(4, 6.4, 0.34), material), disc(6.4));
    this.rotor.position.y = 2.25;
    this.tail.add(new THREE.Mesh(rotorBlades(4, 1.05, 0.16), material), disc(1.05));
    this.tail.position.set(0.22, 1.35, -7.2);
    this.tail.rotation.z = Math.PI / 2;
    this.root.add(this.rotor, this.tail);

    const halo = radialTexture([[0, "#fff"], [0.18, "rgba(255,255,255,.55)"], [0.5, "rgba(255,255,255,.1)"], [1, "transparent"]]);
    const red = glowSprite(halo, 0xff2a2a, 1.3);
    red.position.set(1.95, -0.2, 0.2);
    const green = glowSprite(halo, 0x2aff7a, 1.3);
    green.position.set(-1.95, -0.2, 0.2);
    this.strobe = glowSprite(halo, 0xffffff, 3.5);
    this.strobe.position.set(0, 2, -7.4);
    this.glare = glowSprite(halo, o.lightColor, 1);
    this.glare.position.copy(LAMP);
    this.root.add(red, green, this.strobe, this.glare);

    this.spot = new THREE.SpotLight(o.lightColor, 9, 0, CONE_ANGLE, 0.45, 0);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.setScalar(o.shadowSize);
    this.spot.shadow.camera.near = 12;
    this.spot.shadow.camera.far = 130;
    this.spot.shadow.bias = -0.0008;
    this.spot.shadow.normalBias = 0.04;
    this.spot.shadow.autoUpdate = false;
    scene.add(this.spot, this.spot.target);

    /* Unit cone along +Z; scaled each frame to reach the roof. */
    const coneGeometry = new THREE.CylinderGeometry(1, 0.03, 1, 40, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.cone = new THREE.Mesh(
      coneGeometry,
      new THREE.ShaderMaterial({
        vertexShader: CONE_VERTEX,
        fragmentShader: CONE_FRAGMENT,
        uniforms: { uColor: { value: new THREE.Color(o.lightColor) }, uPower: { value: 0.3 }, uTime: { value: 0 } },
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
      }),
    );
    this.cone.frustumCulled = false;
    scene.add(this.root, this.cone);
    this.update(0, 0, new THREE.Vector3(), 0, new THREE.Vector3());
  }

  /** Puts the aircraft back at its starting phase, for a repeatable opening. */
  rewind() {
    Object.assign(this.state, createFlight(this.flight, this.o.startAngle));
  }

  /** `attention` 0..1 pulls the lamp from its own sweep onto the focus point. */
  update(dt: number, realDt: number, focus: THREE.Vector3, attention: number, camera: THREE.Vector3) {
    this.time += dt;
    stepFlight(this.state, this.flight, dt);
    const s = this.state;
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.set(s.pitch, s.yaw, s.roll);
    this.rotor.rotation.y += this.o.rotorSpeed * dt;
    this.tail.children[0].rotation.y += this.o.rotorSpeed * 3.1 * dt;
    this.strobe.visible = this.time % 1.1 < 0.09;

    const { phase, rx, rz } = this.o.sweep;
    const t = this.time + phase;
    const gx = THREE.MathUtils.lerp(Math.sin(t * rx) * 19 + Math.sin(t * 0.9) * 2, focus.x, attention);
    const gz = THREE.MathUtils.lerp(Math.sin(t * rz + 1.3) * 18, focus.z, attention);
    /* Real time here: lamps keep finding the action during bullet time. */
    const k = damp(2.2, realDt * 0.4 + dt * 0.6);
    this.aim.x += (gx - this.aim.x) * k;
    this.aim.z += (gz - this.aim.z) * k;

    this.root.updateMatrixWorld();
    this.lamp.copy(LAMP).applyMatrix4(this.root.matrixWorld);
    this.spot.position.copy(this.lamp);
    this.spot.target.position.copy(this.aim);
    this.spot.target.updateMatrixWorld();
    const reach = this.lamp.distanceTo(this.aim) * 1.12;
    const radius = Math.tan(CONE_ANGLE) * reach;
    this.cone.position.copy(this.lamp);
    this.cone.lookAt(this.aim);
    this.cone.scale.set(radius, radius, reach);
    this.cone.material.uniforms.uTime.value = this.time;
    this.cone.material.uniforms.uPower.value = 0.2 + attention * 0.1;
    this.spot.intensity = 3 + attention * 1.6;

    /* The lamp flares as the beam swings across the lens. */
    toCamera.copy(camera).sub(this.lamp).normalize();
    toAim.copy(this.aim).sub(this.lamp).normalize();
    const facing = Math.max(0, toCamera.dot(toAim));
    this.glare.scale.setScalar(2.2 + Math.pow(facing, 60) * 16);
  }
}

const toCamera = new THREE.Vector3();
const toAim = new THREE.Vector3();
