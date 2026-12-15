import * as THREE from 'three';

export const COIN_VALUE_EGP = 150;

export interface CoinTrailSystem {
  update: (dt: number, px: number, py: number, pz: number) => number;
  dispose: () => void;
}

interface CoinSpot {
  x: number;
  y: number;
  z: number;
  cooldown: number;
  phase: number;
}

export function createCoinTrail(
  scene: THREE.Scene,
  getGroundY?: (x: number, z: number, curY: number) => number
): CoinTrailSystem {
  const spots: CoinSpot[] = [];

  // Scatter golden collectibles along neutral open-arena test loops centered around (0, 0)
  const ringCount = 24;
  for (let i = 0; i < ringCount; i++) {
    const ang = (i / ringCount) * Math.PI * 2;
    const radius = 140;
    const x = Math.cos(ang) * radius;
    const z = Math.sin(ang) * radius;
    const y = getGroundY ? getGroundY(x, z, 0) : 0;
    spots.push({
      x,
      y,
      z,
      cooldown: 0,
      phase: (i * 0.65) % (Math.PI * 2),
    });
  }

  const geo = new THREE.CylinderGeometry(0.68, 0.68, 0.16, 14);
  geo.rotateZ(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.75,
    metalness: 0.85,
    roughness: 0.18,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  let tAcc = 0;

  return {
    update(dt: number, px: number, py: number, pz: number): number {
      tAcc += dt;
      let collected = 0;

      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        if (s.cooldown > 0) {
          s.cooldown = Math.max(0, s.cooldown - dt);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        const dx = px - s.x;
        const dz = pz - s.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < 11.5 && Math.abs(py - s.y) < 4.5) {
          s.cooldown = 35;
          collected++;
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        if (distSq > 420 * 420) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        dummy.position.set(s.x, s.y + 1.05 + Math.sin(tAcc * 3.1 + s.phase) * 0.18, s.z);
        dummy.rotation.set(0, tAcc * 2.4 + s.phase, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      return collected;
    },
    dispose() {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}
