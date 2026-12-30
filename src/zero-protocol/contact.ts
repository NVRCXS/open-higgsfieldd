import * as THREE from "three";

import type { Fighter } from "./fighter";

/* Where bodies meet the roof: a tight dark print under each foot and a wide
   soft one under the weight, for everyone in a single draw call. */

const EACH = 3;

export class Contacts {
  readonly mesh: THREE.InstancedMesh;
  private readonly depth: THREE.InstancedBufferAttribute;
  private used = 0;

  constructor(people: number) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.depth = new THREE.InstancedBufferAttribute(new Float32Array(people * EACH), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("depth", this.depth);
    const material = new THREE.ShaderMaterial({
      vertexShader: "attribute float depth; varying vec2 vP; varying float vD; void main() { vP = uv * 2.0 - 1.0; vD = depth; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vP; varying float vD; void main() { float k = max(0.0, 1.0 - dot(vP, vP)); gl_FragColor = vec4(0.0, 0.0, 0.004, k * k * vD); }",
      transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, material, people * EACH);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin() {
    this.used = 0;
  }

  /** Call once bones have found their places for the frame. */
  add(f: Fighter) {
    if (!f.root.visible || f.y < -0.7 || f.y > 5) return;
    const air = Math.max(0, f.y);
    f.bonePosition("hips", hips);
    /* Lying down spreads the print along the body and brings it in close. */
    const low = Math.max(0, Math.min(1, (0.8 - (hips.y - air)) / 0.5));
    const size = 1.35 + air * 0.35 + low * 0.35;
    this.print(hips.x, hips.z, size, size, 0, (0.5 + low * 0.2) / (1 + air * 1.1));
    for (let i = 0; i < 2; i++) {
      f.bonePosition(i ? "footR" : "footL", at);
      f.bonePosition(i ? "toeR" : "toeL", toe);
      const up = Math.min(at.y - 0.09, toe.y - 0.02);
      const near = Math.max(0, 1 - Math.max(0, up) * 3.2);
      if (near > 0.02) this.print((at.x + toe.x) / 2, (at.z + toe.z) / 2, 0.3 + (1 - near) * 0.2, 0.52 + (1 - near) * 0.2, Math.atan2(toe.x - at.x, toe.z - at.z), 0.86 * near * near);
    }
  }

  end() {
    this.mesh.count = this.used;
    this.mesh.instanceMatrix.needsUpdate = this.depth.needsUpdate = true;
  }

  private print(x: number, z: number, w: number, l: number, yaw: number, depth: number) {
    if (this.used >= this.depth.count) return;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    m.set(c * w, 0, s * l, x, 0, 1, 0, 0.012, -s * w, 0, c * l, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(this.used, m);
    this.depth.setX(this.used++, depth);
  }
}

const m = new THREE.Matrix4();
const hips = new THREE.Vector3();
const at = new THREE.Vector3();
const toe = new THREE.Vector3();
