import * as THREE from 'three';
import { LONDON_ROADS, isLondonWaterAt } from './londonData';

const COUNT = 30;
export const COIN_VALUE_EGP = 250;

/** Gold coins laid in short trails on London's roads and Westminster Bridge around the player. */
export function createCoinTrail(
  scene: THREE.Scene,
  getGroundY?: (x: number, z: number, curY: number) => number
) {
  const geo = new THREE.CylinderGeometry(0.62, 0.62, 0.14, 18);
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
  const nearRoadScratch: { idx: number; len: number; s: number }[] = [];
  let spin = 0;
  let wait = 0;
  let needsMatrixSync = true;

  const layTrail = (px: number, pz: number, first: number) => {
    nearRoadScratch.length = 0;
    for (let ri = 0; ri < LONDON_ROADS.length; ri++) {
      const r = LONDON_ROADS[ri];
      const dx = r.x2 - r.x1;
      const dz = r.z2 - r.z1;
      const len = Math.hypot(dx, dz) || 1;
      const s = Math.max(0, Math.min(len, ((px - r.x1) * dx + (pz - r.z1) * dz) / len));
      const d = Math.hypot(r.x1 + (dx / len) * s - px, r.z1 + (dz / len) * s - pz);
      if (d < 220) {
        nearRoadScratch.push({ idx: ri, len, s });
      }
    }
    if (nearRoadScratch.length === 0) return;
    const chosen = nearRoadScratch[Math.floor(Math.random() * nearRoadScratch.length)];
    const r = LONDON_ROADS[chosen.idx];
    const ux = (r.x2 - r.x1) / chosen.len;
    const uz = (r.z2 - r.z1) / chosen.len;
    const start = Math.max(8, Math.min(chosen.len - 45, chosen.s + (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 140)));
    const maxLaneHalf = Math.min(4.8, r.width * 0.28);
    const lane = (Math.random() < 0.5 ? -1 : 1) * (maxLaneHalf * (0.4 + Math.random() * 0.45));
    for (let k = 0; k < 5; k++) {
      const c = coins[first + k];
      const at = start + k * 8.5;
      const x = r.x1 + ux * at - uz * lane;
      const z = r.z1 + uz * at + ux * lane;
      c.live = at > 4 && at < chosen.len - 4 && !isLondonWaterAt(x, z);
      c.x = x;
      c.z = z;
      const approxY = z < -540 ? -10 : z > -340 ? 0 : -5;
      const gy = getGroundY ? getGroundY(x, z, approxY) : approxY;
      c.y = c.live ? gy + 1.12 : -50;
    }
    needsMatrixSync = true;
  };

  return {
    /** Returns how many coins were picked up this frame. */
    update(dt: number, px: number, py: number, pz: number) {
      spin = (spin + dt * 3.2) % (Math.PI * 2);
      wait -= dt;
      let got = 0;
      let anyLive = false;
      for (let i = 0; i < COUNT; i++) {
        const c = coins[i];
        if (!c.live) continue;
        if (Math.abs(c.x - px) < 2.8 && Math.abs(c.z - pz) < 2.8 && Math.abs(c.y - py - 1) < 3.0) {
          c.live = false;
          c.y = -50;
          got++;
          needsMatrixSync = true;
        } else {
          anyLive = true;
        }
      }
      if (wait <= 0) {
        wait = 0.6;
        for (let t = 0; t < COUNT; t += 5) {
          let trailActive = false;
          for (let k = 0; k < 5; k++) {
            const c = coins[t + k];
            if (c.live && Math.hypot(c.x - px, c.z - pz) <= 320) {
              trailActive = true;
              break;
            }
          }
          if (!trailActive) {
            for (let k = 0; k < 5; k++) {
              coins[t + k].live = false;
              coins[t + k].y = -50;
            }
            layTrail(px, pz, t);
            anyLive = true;
            break;
          }
        }
      }
      if (anyLive || needsMatrixSync) {
        for (let i = 0; i < COUNT; i++) {
          const c = coins[i];
          dummy.position.set(c.x, c.y, c.z);
          dummy.rotation.set(0, spin + i * 0.4, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        needsMatrixSync = false;
      }
      return got;
    },
    dispose() {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}
