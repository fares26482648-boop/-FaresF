import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { BuiltCar, SharedCarAssets } from './carBuilder';

/**
 * Downloaded 3D models (see public/models/CREDITS.md).
 * Every file is normalised: centred on X/Z, base at y=0, longest horizontal side = 1.
 */
export type ModelName = 'mosque-grand' | 'mosque-city' | 'mosque-nabawi' | 'brick-building' | 'hiace' | 'brooklyn_street_building_low_poly' | 'building_apartment_13' | 'panelka' | 'realistic_building';

/** Width (x), height (y) and depth (z) of each model at size 1. */
export const MODEL_EXTENT: Record<ModelName, [number, number, number]> = {
  'mosque-grand': [0.972, 0.524, 1],
  'mosque-city': [0.881, 0.908, 1],
  'mosque-nabawi': [1, 0.654, 0.729],
  'brick-building': [1, 0.437, 0.761],
  hiace: [0.447, 0.42, 1],
  // User-uploaded building models; approximate normalized footprint for placement/collision.
  brooklyn_street_building_low_poly: [1, 1.15, 1],
  building_apartment_13: [0.82, 1.35, 1],
  panelka: [0.88, 1.2, 1],
  realistic_building: [1, 1.25, 1],
};

const cache = new Map<ModelName, Promise<GLTF>>();
let sharedWorldLoader: GLTFLoader | null = null;
const microbusMatCache = new Map<string, THREE.MeshStandardMaterial>();
let microbusSharedTailMat: THREE.MeshStandardMaterial | null = null;
let microbusSharedLampGeo: THREE.BoxGeometry | null = null;
let microbusSharedShadowGeo: THREE.PlaneGeometry | null = null;

function getWorldLoader(): GLTFLoader {
  if (!sharedWorldLoader) {
    sharedWorldLoader = new GLTFLoader();
  }
  return sharedWorldLoader;
}

export function loadModel(name: ModelName): Promise<GLTF> {
  let p = cache.get(name);
  if (!p) {
    const folder = ['brooklyn_street_building_low_poly', 'building_apartment_13', 'panelka', 'realistic_building'].includes(name) ? 'assets' : 'models';
    p = getWorldLoader().loadAsync(`${import.meta.env.BASE_URL}${folder}/${name}.glb`).then((gltf) => {
      // Normalize user-uploaded GLBs so their origin sits at the ground and their largest dimension is 1 unit.
      if (folder === 'assets') {
        const bounds = new THREE.Box3().setFromObject(gltf.scene);
        const dimensions = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const largest = Math.max(dimensions.x, dimensions.y, dimensions.z, 0.001);
        const factor = 1 / largest;
        gltf.scene.scale.multiplyScalar(factor);
        gltf.scene.position.x -= center.x * factor;
        gltf.scene.position.y -= bounds.min.y * factor;
        gltf.scene.position.z -= center.z * factor;
        gltf.scene.updateMatrixWorld(true);
      }
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry && !mesh.geometry.boundingSphere) {
          mesh.geometry.computeBoundingSphere();
        }
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.map) {
          if (mat.map.anisotropy !== 16) {
            // Push imported building textures to the renderer's supported anisotropy ceiling.
            mat.map.anisotropy = 16;
            mat.map.needsUpdate = true;
          }
          // A little self-light so walls stay readable at dusk and at night.
          mat.emissiveMap = mat.map;
          mat.emissive.set(0xffffff);
          mat.emissiveIntensity = 0.07;
        }
      });
      return gltf;
    });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

/** A model placed in the world. It is only downloaded once the camera comes near it. */
export interface ModelSpot {
  holder: THREE.Group;
  x: number;
  z: number;
  name: ModelName;
  range: number;
  requested: boolean;
}

export function createModelSpot(
  name: ModelName,
  x: number,
  y: number,
  z: number,
  yaw: number,
  size: number,
  range: number
): ModelSpot {
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = yaw;
  holder.scale.setScalar(size);
  holder.updateMatrixWorld(true);
  holder.visible = false;
  return { holder, x, z, name, range, requested: false };
}

export function updateModelSpots(
  spots: ModelSpot[],
  camX: number,
  camZ: number,
  rangeScale: number,
  onSpotAttached?: (holder: THREE.Group) => void
) {
  let loadedThisTick = false;
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const dx = s.x - camX;
    const dz = s.z - camZ;
    const r = s.range * rangeScale;
    const near = dx * dx + dz * dz <= r * r;
    if (s.holder.visible !== near) s.holder.visible = near;
    if (near && !s.requested && !loadedThisTick) {
      s.requested = true;
      loadedThisTick = true;
      loadModel(s.name)
        .then((gltf) => {
          s.holder.add(gltf.scene.clone(true));
          s.holder.updateMatrixWorld(true);
          onSpotAttached?.(s.holder);
        })
        .catch((error) => {
          console.warn('Model failed to load', s.name, error);
          s.requested = false;
        });
    }
  }
}

const MICROBUS_TINTS = [0xffffff, 0xf4f7fb, 0xd8e6ff, 0xfff1c9];

/** ميكروباص مصري (تويوتا هايس) يمشي ضمن المرور */
export function buildMicrobus(assets: SharedCarAssets, idx: number): BuiltCar {
  const sm = assets.sharedMats;
  const tintHex = MICROBUS_TINTS[idx % MICROBUS_TINTS.length];
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const paintMaterial = new THREE.MeshStandardMaterial({ color: tintHex });
  if (!microbusSharedTailMat) {
    microbusSharedTailMat = new THREE.MeshStandardMaterial({
      color: 0x420000,
      emissive: 0xff181c,
      emissiveIntensity: 1.6,
    });
  }
  if (!microbusSharedLampGeo) {
    microbusSharedLampGeo = new THREE.BoxGeometry(0.16, 0.34, 0.04);
  }
  if (!microbusSharedShadowGeo) {
    microbusSharedShadowGeo = new THREE.PlaneGeometry(2.5, 5.6);
  }

  for (const sx of [-0.82, 0.82]) {
    const lamp = new THREE.Mesh(microbusSharedLampGeo, microbusSharedTailMat);
    lamp.position.set(sx, 0.95, 2.56);
    bodyTiltGroup.add(lamp);
  }

  const shadow = new THREE.Mesh(microbusSharedShadowGeo, sm.shadowPlaneMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.036;
  shadow.userData.contactShadow = true;
  root.add(shadow);

  let disposed = false;
  loadModel('hiace')
    .then((gltf) => {
      if (disposed) return;
      const model = gltf.scene.clone(true);
      model.scale.setScalar(5.1);
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const srcMat = mesh.material as THREE.MeshStandardMaterial;
        const matKey = `${srcMat.uuid}_${tintHex}`;
        let sharedMat = microbusMatCache.get(matKey);
        if (!sharedMat) {
          sharedMat = srcMat.clone();
          sharedMat.color.setHex(tintHex);
          sharedMat.roughness = 0.35;
          sharedMat.metalness = 0.2;
          sharedMat.needsUpdate = true;
          microbusMatCache.set(matKey, sharedMat);
        }
        mesh.material = sharedMat;
      });
      bodyTiltGroup.add(model);
    })
    .catch((error) => console.warn('Microbus model failed to load', error));

  const underglowGeo = new THREE.PlaneGeometry(0.1, 0.1);
  const underglowMat = new THREE.MeshBasicMaterial({ visible: false });
  const underglow = new THREE.Mesh(underglowGeo, underglowMat);

  return {
    group: root,
    bodyTiltGroup,
    paintMaterial,
    tailMaterial: microbusSharedTailMat,
    rotorMaterial: sm.rotorMat,
    activeWing: null,
    steeringWheel: new THREE.Group(),
    wheels: [],
    flames: [],
    backfireFlashes: [],
    headBeams: [],
    headGroundPools: [],
    headSpots: [],
    tailPointLight: null,
    tailGroundGlow: null,
    exhaustPointLight: null,
    underglow,
    cockpitAnchor: new THREE.Object3D(),
    setPaintColor: () => {},
    setEnvMap: () => {},
    setNightBeamIntensity: () => {},
    setInteriorView: () => {},
    setRainWetness: () => {},
    setDust: () => {},
    dispose: () => {
      disposed = true;
      paintMaterial.dispose();
      underglowGeo.dispose();
      underglowMat.dispose();
    },
  };
}
