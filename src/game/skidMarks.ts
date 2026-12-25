import * as THREE from 'three';
import { createSandTrackTexture, createSkidMarkTexture } from './textures';

const MAX_MARKS = 1200;
const MAX_SAND_MARKS = 1600;

export class SkidMarkSystem {
  private mesh: THREE.InstancedMesh;
  private mat: THREE.MeshStandardMaterial;
  private sandMesh: THREE.InstancedMesh;
  private skidTex: THREE.CanvasTexture;
  private sandTex: THREE.CanvasTexture;
  private idx = 0;
  private sandIdx = 0;
  private activeMarks = 0;
  private activeSandMarks = 0;
  private wetness = 0;
  private tmpColor = new THREE.Color();
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private lastPos: ({ x: number; y: number; z: number } | null)[] = [null, null, null, null];
  private sandLastPos: ({ x: number; y: number; z: number } | null)[] = [null, null, null, null];

  constructor(scene: THREE.Scene, anisotropy = 4) {
    this.skidTex = createSkidMarkTexture(anisotropy);
    const geo = new THREE.PlaneGeometry(0.3, 1.0);
    geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({
      map: this.skidTex,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.65,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX_MARKS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;

    this.sandTex = createSandTrackTexture(anisotropy);
    const sandGeo = new THREE.PlaneGeometry(0.42, 1.0);
    sandGeo.rotateX(-Math.PI / 2);
    const sandMat = new THREE.MeshStandardMaterial({
      map: this.sandTex,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.sandMesh = new THREE.InstancedMesh(sandGeo, sandMat, MAX_SAND_MARKS);
    this.sandMesh.frustumCulled = false;
    this.sandMesh.count = 0;
    this.sandMesh.visible = false;

    this.tmpColor.setRGB(0.14, 0.14, 0.16);
    for (let i = 0; i < MAX_MARKS; i++) {
      this.mesh.setMatrixAt(i, this.zeroMatrix);
      this.mesh.setColorAt(i, this.tmpColor);
    }
    for (let i = 0; i < MAX_SAND_MARKS; i++) {
      this.sandMesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.sandMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh, this.sandMesh);
  }

  /** Sync road wetness so tire marks glisten realistically under headlights and neon in rain. */
  setWetness(wetness: number) {
    const w = Math.max(0, Math.min(1, wetness));
    if (Math.abs(w - this.wetness) < 0.02) return;
    this.wetness = w;
    this.mat.roughness = 0.78 - w * 0.66;
    this.mat.metalness = 0.08 + w * 0.28;
    this.mat.envMapIntensity = 0.75 + w * 1.35;
    this.mat.opacity = 0.88 - w * 0.10;
  }

  emit(
    wheelIdx: 0 | 1 | 2 | 3,
    x: number,
    z: number,
    heading: number,
    intensity: number,
    y = 0.095,
    _pitch = 0,
    roll = 0,
    tireHeat = 0.35
  ) {
    const prev = this.lastPos[wheelIdx];
    if (!prev) {
      this.lastPos[wheelIdx] = { x, y, z };
      return;
    }

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.28) return;
    if (dist > 6) {
      prev.x = x;
      prev.y = y;
      prev.z = z;
      return;
    }

    const midX = (prev.x + x) * 0.5;
    const midY = (prev.y + y) * 0.5;
    const midZ = (prev.z + z) * 0.5;
    const angle = Math.atan2(dx, dz);
    const segLen = Math.hypot(dist, y - prev.y);
    const segPitch = -Math.atan2(y - prev.y, Math.max(0.1, dist));
    const segAngle = angle || heading;
    const segRoll = Math.cos(segAngle - heading) * roll * 0.9;

    const inten = Math.max(0, Math.min(1, intensity));
    const heat = Math.max(0, Math.min(1, tireHeat));
    this.dummy.position.set(midX, midY, midZ);
    this.dummy.rotation.order = 'YXZ';
    this.dummy.rotation.set(segPitch, segAngle, segRoll);
    this.dummy.scale.set(0.84 + inten * 0.48, 1, segLen + 0.18);
    this.dummy.updateMatrix();

    // Rubber darkness shifts from light dusty scrub -> deep burnt vulcanized carbon black under heavy slip/heat
    const shade = Math.max(0.028, 0.26 - inten * 0.165 - heat * 0.09 - this.wetness * 0.055);
    this.tmpColor.setRGB(shade, shade * 0.97, shade + this.wetness * 0.032);

    const slot = this.idx;
    this.mesh.setMatrixAt(slot, this.dummy.matrix);
    this.mesh.setColorAt(slot, this.tmpColor);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.activeMarks < MAX_MARKS) {
      this.activeMarks++;
      this.mesh.count = this.activeMarks;
      if (!this.mesh.visible) this.mesh.visible = true;
    }
    this.idx = (slot + 1) % MAX_MARKS;
    prev.x = x;
    prev.y = y;
    prev.z = z;
  }

  /** Carves sloped 3D desert tire tracks flush onto curved dune and sand surfaces */
  emitSand(
    wheelIdx: 0 | 1 | 2 | 3,
    x: number,
    y: number,
    z: number,
    roll: number,
    heading: number,
    intensity: number
  ) {
    const prev = this.sandLastPos[wheelIdx];
    if (!prev) {
      this.sandLastPos[wheelIdx] = { x, y, z };
      return;
    }

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.34) return;
    if (dist > 6.5) {
      prev.x = x;
      prev.y = y;
      prev.z = z;
      return;
    }

    const midX = (prev.x + x) * 0.5;
    const midY = (prev.y + y) * 0.5 + 0.058;
    const midZ = (prev.z + z) * 0.5;
    const angle = Math.atan2(dx, dz);
    const slopePitch = -Math.atan2(y - prev.y, dist);

    this.dummy.position.set(midX, midY, midZ);
    this.dummy.rotation.order = 'YXZ';
    this.dummy.rotation.set(slopePitch, angle || heading, roll * 0.85);
    this.dummy.scale.set(0.95 + intensity * 0.35, 1, dist + 0.18);
    this.dummy.updateMatrix();

    const slot = this.sandIdx;
    this.sandMesh.setMatrixAt(slot, this.dummy.matrix);
    this.sandMesh.instanceMatrix.needsUpdate = true;
    if (this.activeSandMarks < MAX_SAND_MARKS) {
      this.activeSandMarks++;
      this.sandMesh.count = this.activeSandMarks;
      if (!this.sandMesh.visible) this.sandMesh.visible = true;
    }
    this.sandIdx = (slot + 1) % MAX_SAND_MARKS;
    prev.x = x;
    prev.y = y;
    prev.z = z;
  }

  resetTrail(wheelIdx: 0 | 1 | 2 | 3) {
    this.lastPos[wheelIdx] = null;
  }

  resetSandTrail(wheelIdx: 0 | 1 | 2 | 3) {
    this.sandLastPos[wheelIdx] = null;
  }

  clearAll() {
    this.idx = 0;
    this.sandIdx = 0;
    if (this.activeMarks > 0) {
      for (let i = 0; i < this.activeMarks; i++) {
        this.mesh.setMatrixAt(i, this.zeroMatrix);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
      this.activeMarks = 0;
      this.mesh.count = 0;
      this.mesh.visible = false;
    }
    if (this.activeSandMarks > 0) {
      for (let i = 0; i < this.activeSandMarks; i++) {
        this.sandMesh.setMatrixAt(i, this.zeroMatrix);
      }
      this.sandMesh.instanceMatrix.needsUpdate = true;
      this.activeSandMarks = 0;
      this.sandMesh.count = 0;
      this.sandMesh.visible = false;
    }
    this.lastPos = [null, null, null, null];
    this.sandLastPos = [null, null, null, null];
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.skidTex.dispose();
    this.sandMesh.geometry.dispose();
    (this.sandMesh.material as THREE.Material).dispose();
    this.sandTex.dispose();
  }
}
