import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { BuiltCar, SharedCarAssets } from './carBuilder';

export type ModelName =
  | 'hiace'
  | 'mosque-nabawi'
  | 'mosque-city'
  | 'mosque-grand'
  | 'brick-building'
  | 'brooklyn_street_building_low_poly'
  | 'building_apartment_13'
  | 'panelka'
  | 'realistic_building'
  | 'chicago_buildings'
  | 'realistic_chicago_buildings'
  | 'street-light-pole'
  | 'street-light-cctv'
  | 'traffic-light';

export const MODEL_EXTENT: Record<ModelName, [number, number, number]> = {
  hiace: [0.447, 0.42, 1],
  'mosque-nabawi': [1, 0.42, 0.92],
  'mosque-city': [1, 0.56, 0.92],
  'mosque-grand': [1, 0.48, 0.95],
  'brick-building': [0.85, 1, 0.85],
  brooklyn_street_building_low_poly: [0.9, 1, 0.85],
  building_apartment_13: [0.82, 1, 0.82],
  panelka: [1, 0.95, 0.55],
  realistic_building: [0.85, 1, 0.85],
  chicago_buildings: [1, 1, 1],
  realistic_chicago_buildings: [1, 1, 1],
  'street-light-pole': [0.12, 1, 0.12],
  'street-light-cctv': [0.16, 1, 0.16],
  'traffic-light': [0.35, 1, 0.35],
};

const MODEL_PATHS: Record<ModelName, string> = {
  hiace: 'models/hiace.glb',
  'mosque-nabawi': 'models/mosque-nabawi.glb',
  'mosque-city': 'models/mosque-city.glb',
  'mosque-grand': 'models/mosque-grand.glb',
  'brick-building': 'models/brick-building.glb',
  brooklyn_street_building_low_poly: 'assets/brooklyn_street_building_low_poly.glb',
  building_apartment_13: 'assets/building_apartment_13.glb',
  panelka: 'assets/panelka.glb',
  realistic_building: 'assets/realistic_building.glb',
  chicago_buildings: 'assets/chicago_buildings.glb',
  realistic_chicago_buildings: 'assets/realistic_chicago_buildings%20(1).glb',
  'street-light-pole': 'assets/street_light_pole__low_poly__game_ready__free.glb',
  'street-light-cctv': 'assets/lamppost_with_cctv_cameras.glb',
  'traffic-light': 'assets/worned_out_traffic_light.glb',
};

/** Pole-base position (unscaled model XZ). Models listed here stand on this point instead of being centred. */
const MODEL_ANCHOR: Partial<Record<ModelName, [number, number]>> = {
  'street-light-pole': [-0.05, -0.16],
  'street-light-cctv': [0, 0.01],
  'traffic-light': [1.53, -0.16],
};

export interface ModelSpot {
  name: ModelName;
  holder: THREE.Group;
  x: number;
  z: number;
  size: number;
  stretch: [number, number, number];
  tint: number;
  range: number;
  loaded: boolean;
  loading: boolean;
  inScene: boolean;
}

const cache = new Map<ModelName, Promise<GLTF>>();

// Shared lightweight fallback geometry guarantees roadside lamps are visible even
// if a remote GLB request is delayed or fails; the detailed GLB replaces it on load.
const fallbackLampPoleGeo = new THREE.CylinderGeometry(0.095, 0.15, 7.6, 10);
const fallbackLampBaseGeo = new THREE.CylinderGeometry(0.2, 0.24, 0.22, 10);
const fallbackLampArmGeo = new THREE.BoxGeometry(0.14, 0.12, 1.55);
const fallbackLampHeadGeo = new THREE.BoxGeometry(0.38, 0.18, 0.62);
const fallbackLampMetal = new THREE.MeshStandardMaterial({ color: 0x59636b, metalness: 0.72, roughness: 0.42 });
const fallbackLampLight = new THREE.MeshStandardMaterial({ color: 0xffe6a1, emissive: 0xffc45a, emissiveIntensity: 1.1, roughness: 0.3 });
function addFallbackStreetLamp(holder: THREE.Group): void {
  const fallback = new THREE.Group();
  fallback.name = '__streetLampFallback';
  const pole = new THREE.Mesh(fallbackLampPoleGeo, fallbackLampMetal);
  pole.position.y = 3.8;
  const base = new THREE.Mesh(fallbackLampBaseGeo, fallbackLampMetal);
  base.position.y = 0.11;
  const arm = new THREE.Mesh(fallbackLampArmGeo, fallbackLampMetal);
  arm.position.set(0, 7.48, 0.78);
  const head = new THREE.Mesh(fallbackLampHeadGeo, fallbackLampLight);
  head.position.set(0, 7.4, 1.48);
  fallback.add(pole, base, arm, head);
  fallback.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  holder.add(fallback);
}
function addFallbackTrafficSignal(holder: THREE.Group): void {
  const fallback = new THREE.Group();
  fallback.name = '__streetLampFallback';
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 6.2, 8), fallbackLampMetal);
  pole.position.y = 3.1;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 4.4, 8), fallbackLampMetal);
  arm.rotation.z = Math.PI / 2;
  arm.position.set(-2, 5.95, 0);
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 1.62, 0.52),
    new THREE.MeshStandardMaterial({ color: 0x171c24, metalness: 0.35, roughness: 0.62 })
  );
  housing.position.set(-3.4, 5.42, 0);
  const lenses = [0xff2929, 0xffc52b, 0x24d66b].map((color, index) => {
    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 10, 8),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.16, roughness: 0.25 })
    );
    lens.position.set(-3.4, 5.84 - index * 0.42, 0.29);
    return lens;
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.2, 8), fallbackLampMetal);
  base.position.y = 0.1;
  fallback.add(pole, arm, housing, base, ...lenses);
  fallback.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
  });
  holder.add(fallback);
}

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
    const url = `${import.meta.env.BASE_URL}${MODEL_PATHS[name]}`;
    p = getWorldLoader().loadAsync(url).then((gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry && !mesh.geometry.boundingSphere) {
          mesh.geometry.computeBoundingSphere();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const mat = m as THREE.MeshStandardMaterial;
          if (!mat) continue;
          if (mat.map) {
            if (mat.map.anisotropy !== 16) {
              mat.map.anisotropy = 16;
              mat.map.minFilter = THREE.LinearMipmapLinearFilter;
              mat.map.magFilter = THREE.LinearFilter;
              mat.map.needsUpdate = true;
            }
            mat.emissiveMap = mat.map;
            mat.emissive.set(0xffffff);
            mat.emissiveIntensity = 0.07;
          }
        }
      });
      return gltf;
    });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

export function createModelSpot(
  name: ModelName,
  x: number,
  y: number,
  z: number,
  yaw: number,
  size: number,
  range: number,
  stretch: [number, number, number] = [1, 1, 1],
  tint = 0xffffff
): ModelSpot {
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = yaw;
  const isStreetLamp = name === 'street-light-pole' || name === 'street-light-cctv';
  const isTrafficSignal = name === 'traffic-light';
  if (isStreetLamp) addFallbackStreetLamp(holder);
  if (isTrafficSignal) addFallbackTrafficSignal(holder);
  holder.visible = isStreetLamp || isTrafficSignal;
  return {
    name,
    holder,
    x,
    z,
    size,
    stretch,
    tint,
    range,
    loaded: false,
    loading: false,
    inScene: false,
  };
}

interface SpotTemplate {
  scale: number;
  ox: number;
  oy: number;
  oz: number;
}
const spotTemplates = new Map<string, SpotTemplate>();

/** Scale and placement are worked out once per model and size, then reused by every spot. */
function getSpotTemplate(name: ModelName, size: number, gltf: GLTF): SpotTemplate {
  const key = `${name}|${size}`;
  let tpl = spotTemplates.get(key);
  if (tpl) return tpl;
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const dims = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(dims);
  box.getCenter(center);
  const scale = size / Math.max(dims.x, dims.y, dims.z, 0.001);
  const anchor = MODEL_ANCHOR[name];
  tpl = {
    scale,
    ox: -(anchor ? anchor[0] : center.x) * scale,
    oy: -box.min.y * scale,
    oz: -(anchor ? anchor[1] : center.z) * scale,
  };
  spotTemplates.set(key, tpl);
  return tpl;
}

/** Downloads and prepares models before play starts so nothing streams in while driving. */
export function preloadWorldModels(names: ModelName[]): Promise<unknown> {
  return Promise.all(names.map((n) => loadModel(n).catch(() => null)));
}

export function updateModelSpots(
  spots: ModelSpot[],
  camX: number,
  camZ: number,
  rangeScale = 1,
  parent?: THREE.Object3D
): void {
  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i];
    const r = spot.range * rangeScale;
    const dx = spot.x - camX;
    const dz = spot.z - camZ;
    const inRange = dx * dx + dz * dz <= r * r;
    if (!inRange) {
      // Far spots are taken out of the scene entirely so thousands of them cost nothing per frame
      if (spot.inScene) {
        if (parent) parent.remove(spot.holder);
        spot.inScene = false;
      }
      if (spot.holder.visible) spot.holder.visible = false;
      continue;
    }
    if (parent && !spot.inScene) {
      parent.add(spot.holder);
      spot.inScene = true;
    }
    if (!spot.loaded && (spot.name === 'street-light-pole' || spot.name === 'street-light-cctv' || spot.name === 'traffic-light')) {
      spot.holder.visible = true;
    }
    if (spot.loaded) {
      if (!spot.holder.visible) spot.holder.visible = true;
      continue;
    }
    if (spot.loading) continue;
    spot.loading = true;
    loadModel(spot.name)
      .then((gltf) => {
        const clone = gltf.scene.clone(true);
        const tpl = getSpotTemplate(spot.name, spot.size, gltf);
        clone.scale.set(tpl.scale * spot.stretch[0], tpl.scale * spot.stretch[1], tpl.scale * spot.stretch[2]);
        clone.position.set(
          tpl.ox * spot.stretch[0],
          tpl.oy * spot.stretch[1],
          tpl.oz * spot.stretch[2]
        );
        // Share cached GLB materials when untinted to avoid hundreds of duplicate GPU shaders/uniforms.
        if (spot.tint !== 0xffffff) {
          const tintColor = new THREE.Color(spot.tint);
          clone.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh || !mesh.material) return;
            const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const tintedMaterials = sourceMaterials.map((source) => {
              const material = source.clone();
              const colored = material as THREE.MeshStandardMaterial;
              if (colored.color) colored.color.lerp(tintColor, 0.22);
              return material;
            });
            mesh.material = Array.isArray(mesh.material) ? tintedMaterials : tintedMaterials[0];
          });
        }
        const fallback = spot.holder.getObjectByName('__streetLampFallback');
        if (fallback) spot.holder.remove(fallback);
        spot.holder.add(clone);
        spot.loaded = true;
        spot.loading = false;
      })
      .catch((error) => {
        spot.loading = false;
        console.warn(`World model failed to load: ${spot.name}`, error);
      });
  }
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
