import * as THREE from 'three';
import { loadGlbModel } from './carModel';

export interface SkyPlaneSystem {
  update: (dt: number, now: number, nightBlend: number) => void;
  dispose: () => void;
}

/**
 * Loads `cars/airplane_jet_lowpoly.glb` strictly for aerial sky flight (never placed in car store or traffic).
 * Flies smoothly along a wide banked figure-8 flight path high over Cairo, the Nile, and the Giza Pyramids
 * with wingtip navigation lights, flashing anti-collision beacons, and soft engine contrail streams.
 */
export function createSkyPlaneSystem(scene: THREE.Scene, anisotropy = 4): SkyPlaneSystem {
  const root = new THREE.Group();
  const bankPivot = new THREE.Group();
  root.add(bankPivot);
  root.visible = false;
  scene.add(root);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  let disposed = false;

  // Aviation navigation & strobe lights (zero GC updates)
  const portRedMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
  const starGreenMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
  const tailStrobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bellyBeaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
  const contrailMat = new THREE.MeshBasicMaterial({
    color: 0xf4f8ff,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposableMats.push(portRedMat, starGreenMat, tailStrobeMat, bellyBeaconMat, contrailMat);

  const strobeGeo = new THREE.SphereGeometry(0.62, 10, 10);
  const trailGeo = new THREE.ConeGeometry(1.05, 86, 12, 1, true);
  trailGeo.rotateX(Math.PI / 2); // Tip forward toward plane, flared tail backward (-Z)
  disposableGeos.push(strobeGeo, trailGeo);

  const portLight = new THREE.Mesh(strobeGeo, portRedMat);
  const starLight = new THREE.Mesh(strobeGeo, starGreenMat);
  const tailStrobe = new THREE.Mesh(strobeGeo, tailStrobeMat);
  const bellyBeacon = new THREE.Mesh(strobeGeo, bellyBeaconMat);
  tailStrobe.scale.setScalar(1.2);
  bellyBeacon.scale.setScalar(1.1);
  bankPivot.add(portLight, starLight, tailStrobe, bellyBeacon);

  const trails: THREE.Mesh[] = [];
  for (const offset of [-16.5, -9.2, 9.2, 16.5]) {
    const tr = new THREE.Mesh(trailGeo, contrailMat);
    tr.position.set(offset, -1.2, -52);
    bankPivot.add(tr);
    trails.push(tr);
  }

  loadGlbModel('cars/airplane_jet_lowpoly.glb')
    .then((gltf) => {
      if (disposed) return;
      const planeScene = gltf.scene.clone(true);
      const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

      // Model nose natively faces -Z and tail fin rises at +Z; rotate PI so +Z points cleanly out the NOSE
      planeScene.rotation.set(0, Math.PI, 0);
      planeScene.position.set(0, 0, 0);
      planeScene.scale.setScalar(1);
      planeScene.updateMatrixWorld(true);

      const rawBox = new THREE.Box3().setFromObject(planeScene);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);

      const desiredWingspan = 64;
      const scale = desiredWingspan / Math.max(1, rawSize.x);
      planeScene.scale.setScalar(scale);
      planeScene.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(planeScene);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);
      planeScene.position.set(-center.x, -center.y, -center.z);
      planeScene.updateMatrixWorld(true);

      const halfSpan = (scaledBox.max.x - scaledBox.min.x) * 0.49;
      const halfLen = (scaledBox.max.z - scaledBox.min.z) * 0.48;
      const finTopY = (scaledBox.max.y - center.y) * 0.94;
      const bellyY = (scaledBox.min.y - center.y) * 0.72;

      portLight.position.set(halfSpan, 0.5, -halfLen * 0.16);
      starLight.position.set(-halfSpan, 0.5, -halfLen * 0.16);
      tailStrobe.position.set(0, finTopY, -halfLen * 0.88);
      bellyBeacon.position.set(0, bellyY, 0);

      for (let i = 0; i < trails.length; i++) {
        const sX = [-0.52, -0.28, 0.28, 0.52][i] * halfSpan;
        trails[i].position.set(sX, bellyY * 0.35, -halfLen * 0.45 - 43);
      }

      planeScene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry && !mesh.geometry.boundingSphere) {
          mesh.geometry.computeBoundingSphere();
        }
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const nextMats = mats.map((src) => {
          if (!src) return src;
          const m = src.clone();
          disposableMats.push(m);
          if (m instanceof THREE.MeshStandardMaterial) {
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
              const tex = m[key] as THREE.Texture | null | undefined;
              if (tex && tex.anisotropy !== targetAniso) {
                tex.anisotropy = targetAniso;
              }
            }
            m.side = THREE.DoubleSide;
            m.transparent = false;
            m.opacity = 1;
            m.depthWrite = true;
            m.metalness = Math.min(m.metalness, 0.58);
            m.roughness = Math.max(m.roughness, 0.28);
            m.envMapIntensity = 1.45;
          }
          return m;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      });

      bankPivot.add(planeScene);
      root.visible = true;
    })
    .catch((err) => console.warn('Sky airplane failed to load:', err));

  // Reusable zero-GC flight math state
  const pos = new THREE.Vector3();
  const prevPos = new THREE.Vector3();
  const nextPos = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const nextTangent = new THREE.Vector3();
  let flightParam = 0.42;
  let smoothRoll = 0;

  const sampleFlightPath = (u: number, out: THREE.Vector3) => {
    // Wide figure-8 sky route sweeping smoothly over Cairo Downtown, the Nile & Giza Pyramids
    const cx = -160;
    const cz = -920;
    const rx = 1280;
    const rz = 880;
    const x = cx + Math.sin(u) * rx;
    const z = cz + Math.sin(u * 2) * (rz * 0.54) + Math.cos(u) * (rz * 0.36);
    const y = 215 + Math.sin(u * 2 + 0.6) * 24 + Math.cos(u * 3) * 10;
    out.set(x, y, z);
  };

  return {
    update: (dt: number, now: number, nightBlend: number) => {
      if (!root.visible) return;
      const stepDt = Math.min(dt, 0.05);
      // Angular speed chosen for realistic ~88-105 m/s cruise velocity
      flightParam = (flightParam + stepDt * 0.072) % (Math.PI * 2);

      sampleFlightPath(flightParam - 0.015, prevPos);
      sampleFlightPath(flightParam, pos);
      sampleFlightPath(flightParam + 0.015, nextPos);

      root.position.copy(pos);
      root.lookAt(nextPos);

      // Compute turn curvature for natural aerodynamic bank roll
      tangent.subVectors(pos, prevPos).normalize();
      nextTangent.subVectors(nextPos, pos).normalize();
      const yawNow = Math.atan2(tangent.x, tangent.z);
      const yawNext = Math.atan2(nextTangent.x, nextTangent.z);
      let dYaw = yawNext - yawNow;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const targetBank = THREE.MathUtils.clamp(-dYaw * 16.5, -0.46, 0.46);
      smoothRoll = THREE.MathUtils.damp(smoothRoll, targetBank, 4.5, stepDt);
      bankPivot.rotation.z = smoothRoll;

      // Dual aviation strobes (double-flash white tail + rhythmic belly red beacon)
      const strobeCycle = now % 1.35;
      const whitePulse = strobeCycle < 0.07 || (strobeCycle > 0.16 && strobeCycle < 0.23);
      tailStrobe.visible = whitePulse;
      bellyBeacon.visible = Math.sin(now * 4.4) > 0.45;
      const navScale = 0.8 + nightBlend * 0.7;
      portLight.scale.setScalar(navScale);
      starLight.scale.setScalar(navScale);

      // Soft high-altitude jet contrails fade naturally at night
      contrailMat.opacity = (1 - nightBlend * 0.65) * 0.22;
    },
    dispose: () => {
      disposed = true;
      scene.remove(root);
      for (const g of disposableGeos) g.dispose();
      disposableGeos.length = 0;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
    },
  };
}
