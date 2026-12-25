import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { configureSafeGltfTextures } from './safeGltfLoader';

/**
 * Giza plateau: the user's photogrammetry scan (public/models/giza-plateau.glb) with the real
 * Khufu and Khafre pyramids, placed in the clear desert west of the pyramids avenue
 * so no road crosses it. 1 model unit = 10 m, so Khufu stands ~130 m tall.
 * Model credit: "Giza Plateau - drone video" by gabriele.l (CC-BY-4.0), see public/models/CREDITS.md.
 */
export const GIZA_CENTER = { x: -2410, z: 680 };
export const GIZA_SCALE = 10;
const MODEL_CENTER = { x: 8.35, z: -78.3 }; // centre of the scan in model units
const GROUND_LEVEL = -14.0; // model-space height that sits on the game ground (y = 0)
const TILT = -0.0819; // the scan is rotated ~4.7° about the vertical axis

export const GIZA_PLATEAU_HALF = { x: 470, z: 620 };

export interface GizaPyramid {
  x: number;
  z: number;
  half: number;
  heading: number;
}

function modelToWorld(mx: number, mz: number): [number, number] {
  return [GIZA_CENTER.x + (mx - MODEL_CENTER.x) * GIZA_SCALE, GIZA_CENTER.z + (mz - MODEL_CENTER.z) * GIZA_SCALE];
}

/** Solid footprints of the two big pyramids (for collisions). */
export function getGizaPyramids(): GizaPyramid[] {
  const [kx, kz] = modelToWorld(28, -59);
  const [fx, fz] = modelToWorld(-4, -95);
  return [
    { x: kx, z: kz, half: 108, heading: TILT },
    { x: fx, z: fz, half: 100, heading: TILT },
  ];
}

export function isInsideGizaPlateau(x: number, z: number): boolean {
  return (
    Math.abs(x - GIZA_CENTER.x) <= GIZA_PLATEAU_HALF.x && Math.abs(z - GIZA_CENTER.z) <= GIZA_PLATEAU_HALF.z
  );
}

export interface GizaPlateauWorld {
  ready: Promise<void>;
  setNight: (nightGlow: number) => void;
  dispose: () => void;
}

export function buildGizaPlateau(scene: THREE.Scene, anisotropy: number): GizaPlateauWorld {
  const group = new THREE.Group();
  group.name = 'GizaPlateau';
  group.position.set(
    GIZA_CENTER.x - MODEL_CENTER.x * GIZA_SCALE,
    -GROUND_LEVEL * GIZA_SCALE,
    GIZA_CENTER.z - MODEL_CENTER.z * GIZA_SCALE
  );
  group.scale.setScalar(GIZA_SCALE);
  scene.add(group);

  const mats: THREE.MeshBasicMaterial[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const texs: THREE.Texture[] = [];
  let disposed = false;
  const aniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

  const ready = configureSafeGltfTextures(new GLTFLoader())
    .loadAsync(`${import.meta.env.BASE_URL}models/giza-plateau.glb`)
    .then((gltf) => {
      if (disposed) return;
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        geos.push(mesh.geometry);
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of list) {
          const mat = m as THREE.MeshBasicMaterial;
          mats.push(mat);
          if (mat.map) {
            mat.map.anisotropy = aniso;
            mat.map.needsUpdate = true;
            texs.push(mat.map);
          }
          // Scan photos are dark and flat: lift them to daylight, and win the depth fight with the ground
          mat.color?.setScalar(1.3);
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -2;
          mat.polygonOffsetUnits = -4;
        }
        mesh.frustumCulled = true;
        mesh.matrixAutoUpdate = true;
      });
      group.add(gltf.scene);
    })
    .catch((err) => console.warn('Giza plateau model skipped:', err));

  return {
    ready,
    setNight: (nightGlow: number) => {
      const v = 1.3 * (1 - 0.78 * Math.min(1, Math.max(0, nightGlow)));
      for (const m of mats) m.color?.setScalar(v);
    },
    dispose: () => {
      disposed = true;
      scene.remove(group);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
