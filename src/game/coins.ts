import * as THREE from 'three';
import { EGYPT_ROADS, getRoadElevationAt, isWaterAt } from './egyptData';

const COUNT = 30;
export const COIN_VALUE_EGP = 250;

/** Gold coins laid in short trails on the roads around the player. */
export function createCoinTrail(scene: THREE.Scene) {
  const geo = new THREE.CylinderGeometry(0.62, 0.62, 0.14, 24);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffc928,
    metalness: 0.85,
    roughness: 0.22,
    emissive: 0x8a5a00,
    emissiveIntensity: 0.7,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const coins = Array.from({ length: COUNT }, () => ({ x: 0, y: -50, z: 0, live: false }));
  const dummy = new THREE.Object3D();
  let spin = 0;
  let wait = 0;

  /** Refills a trail of five coins along one lane, a little way from the player. */
  const layTrail = (px: number, pz: number, first: number) => {
    const near = EGYPT_ROADS.map((r) => {
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz) || 1;
      const s = Math.max(0, Math.min(len, ((px - r.x1) * dx + (pz - r.z1) * dz) / len));
      return { r, len, s, d: Math.hypot(r.x1 + (dx / len) * s - px, r.z1 + (dz / len) * s - pz) };
    }).filter((c) => c.d < 120);
    if (!near.length) return;
    const { r, len, s } = near[Math.floor(Math.random() * near.length)];
    const ux = (r.x2 - r.x1) / len;
    const uz = (r.z2 - r.z1) / len;
    const start = s + (Math.random() < 0.5 ? -1 : 1) * (60 + Math.random() * 220);
    const lane = (Math.random() < 0.5 ? -1 : 1) * r.width * (Math.random() < 0.5 ? 0.17 : 0.32);
    for (let k = 0; k < 5; k++) {
      const c = coins[first + k];
      const at = start + k * 9;
      const x = r.x1 + ux * at - uz * lane;
      const z = r.z1 + uz * at + ux * lane;
      c.live = at > 4 && at < len - 4 && !isWaterAt(x, z);
      c.x = x;
      c.z = z;
      c.y = c.live ? getRoadElevationAt(x, z, 0, r.id) + 1.15 : -50;
    }
  };

  return {
    /** Returns how many coins were picked up this frame. */
    update(dt: number, px: number, py: number, pz: number) {
      spin += dt * 3.2;
      wait -= dt;
      let got = 0;
      for (const c of coins) {
        if (!c.live) continue;
        if (Math.abs(c.x - px) < 2.6 && Math.abs(c.z - pz) < 2.6 && Math.abs(c.y - py - 1) < 2.5) {
          c.live = false;
          c.y = -50;
          got++;
        }
      }
      // Replace one finished or left-behind trail at a time
      if (wait <= 0) {
        wait = 0.6;
        for (let t = 0; t < COUNT; t += 5) {
          const trail = coins.slice(t, t + 5);
          if (trail.every((c) => !c.live || Math.hypot(c.x - px, c.z - pz) > 380)) {
            trail.forEach((c) => {
              c.live = false;
              c.y = -50;
            });
            layTrail(px, pz, t);
            break;
          }
        }
      }
      coins.forEach((c, i) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, spin + i * 0.4, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      return got;
    },
    dispose() {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}
