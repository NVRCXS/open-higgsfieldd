import * as THREE from "three";

/* What the wet roof gives back: the people, the machines and their power, drawn
   once more from below. The skyline is in the environment map already. */

/** Anything on this layer is seen in the water. Lights must be on it too. */
const LAYER = 1;
export const reflected = <T extends THREE.Object3D>(o: T) => (o.traverse((c) => c.layers.enable(LAYER)), o);

/** Shared with the floor: the picture, how to find a point in it, and whether to look. */
export const water = { uMirror: { value: null as THREE.Texture | null }, uMirrorAt: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };

/** Puts `eye` where `camera` would stand under the floor, looking up. */
export function sink(camera: THREE.PerspectiveCamera, eye: THREE.PerspectiveCamera, out: THREE.Matrix4) {
  eye.position.setFromMatrixPosition(camera.matrixWorld);
  at.set(0, 0, -1).applyQuaternion(camera.quaternion).add(eye.position);
  eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  eye.position.y *= -1;
  at.y *= -1;
  /* Reflected, up points down; the picture then comes out turned left to right. */
  eye.up.y *= -1;
  eye.lookAt(at);
  eye.updateMatrixWorld();
  eye.projectionMatrix.copy(camera.projectionMatrix);
  eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  return out.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
}

export class Mirror {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly eye = new THREE.PerspectiveCamera();

  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.eye.layers.set(LAYER);
    water.uMirror.value = this.target.texture;
  }

  configure(on: boolean, width: number, height: number) {
    water.uMirrorOn.value = 0;
    this.target.setSize(on ? Math.round(width * 0.42) : 1, on ? Math.round(height * 0.42) : 1);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number) {
    sink(camera, this.eye, water.uMirrorAt.value);
    const { renderer } = this;
    /* Empty where nothing stands, so the sky can be put there. */
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.eye);
    renderer.setClearAlpha(1);
    water.uMirrorOn.value += (1 - water.uMirrorOn.value) * Math.min(1, dt * 5);
  }

  dispose() {
    this.target.dispose();
  }
}

const at = new THREE.Vector3();
