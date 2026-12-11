import * as THREE from 'three';
import { createSkidMarkTexture } from './textures';

const MAX_MARKS = 720;

export class SkidMarkSystem {
  private mesh: THREE.InstancedMesh;
  private skidTex: THREE.CanvasTexture;
  private idx = 0;
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private lastPos: ({ x: number; z: number } | null)[] = [null, null];

  constructor(scene: THREE.Scene, anisotropy = 4) {
    this.skidTex = createSkidMarkTexture(anisotropy);
    const geo = new THREE.PlaneGeometry(0.28, 1.0);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.skidTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_MARKS);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < MAX_MARKS; i++) {
      this.mesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  emit(wheelIdx: 0 | 1, x: number, z: number, heading: number, intensity: number) {
    const prev = this.lastPos[wheelIdx];
    if (!prev) {
      this.lastPos[wheelIdx] = { x, z };
      return;
    }

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) return;
    if (dist > 6) {
      prev.x = x;
      prev.z = z;
      return;
    }

    const midX = (prev.x + x) * 0.5;
    const midZ = (prev.z + z) * 0.5;
    const angle = Math.atan2(dx, dz);

    this.dummy.position.set(midX, 0.095, midZ);
    this.dummy.rotation.set(0, angle || heading, 0);
    this.dummy.scale.set(0.85 + intensity * 0.35, 1, dist + 0.14);
    this.dummy.updateMatrix();

    this.mesh.setMatrixAt(this.idx, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.idx = (this.idx + 1) % MAX_MARKS;
    prev.x = x;
    prev.z = z;
  }

  resetTrail(wheelIdx: 0 | 1) {
    this.lastPos[wheelIdx] = null;
  }

  clearAll() {
    for (let i = 0; i < MAX_MARKS; i++) {
      this.mesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.lastPos = [null, null];
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.skidTex.dispose();
  }
}
