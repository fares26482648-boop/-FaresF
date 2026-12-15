import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { BuiltCar, SharedCarAssets } from './carBuilder';

export type ModelName = 'hiace';

export const MODEL_EXTENT: Record<ModelName, [number, number, number]> = {
  hiace: [0.447, 0.42, 1],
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
    p = getWorldLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry && !mesh.geometry.boundingSphere) {
          mesh.geometry.computeBoundingSphere();
        }
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.map) {
          if (mat.map.anisotropy !== 16) {
            mat.map.anisotropy = 16;
            mat.map.needsUpdate = true;
          }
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

const MICROBUS_TINTS = [0xffffff, 0xf4f7fb, 0xd8e6ff, 0xfff1c9];

/** ميكروباص (تويوتا هايس) */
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
