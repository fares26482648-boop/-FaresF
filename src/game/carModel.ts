import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarSpec } from './types';
import type { SharedCarAssets, WheelAssembly } from './carBuilder';

THREE.Cache.enabled = true;

const cache = new Map<string, Promise<GLTF>>();
const resolvedGltfCache = new Map<string, GLTF>();
const failedUrls = new Set<string>();
const templateCache = new Map<string, PreprocessedCarTemplate>();
const sharedTrafficMatCache = new Map<string, THREE.Material>();
const sharedWheelGeoCache = new Map<string, CachedWheelGeoBundle>();
const wheelMatCacheByAssets = new WeakMap<SharedCarAssets, Map<string, THREE.Material>>();
interface FallbackSharedMatsBundle {
  tireMat: THREE.MeshStandardMaterial;
  rimSilver: THREE.MeshPhysicalMaterial;
  rimBlack: THREE.MeshPhysicalMaterial;
  rimGold: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  matteBlackMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  cyanLedMat: THREE.MeshStandardMaterial;
  tailBaseMat: THREE.MeshStandardMaterial;
}

let fallbackWheelGeoCache: {
  tireGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
} | null = null;
const fallbackSharedMatsByAssets = new WeakMap<SharedCarAssets, FallbackSharedMatsBundle>();
let defaultFallbackSharedMats: FallbackSharedMatsBundle | null = null;
let cachedMetroSignTex: THREE.CanvasTexture | null = null;
let cachedTaxiSignTex: THREE.CanvasTexture | null = null;
let cachedTaxiCheckerTex: THREE.CanvasTexture | null = null;

let sharedLoader: GLTFLoader | null = null;
const preloadQueue: string[] = [];
const preloadQueuedSet = new Set<string>();
let activePreloadCount = 0;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    sharedLoader.setDRACOLoader(draco);
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

export function loadGlbModel(url: string): Promise<GLTF> {
  if (failedUrls.has(url)) {
    return Promise.reject(new Error(`Model previously failed to load: ${url}`));
  }
  let p = cache.get(url);
  if (!p) {
    p = getLoader()
      .loadAsync(`${import.meta.env.BASE_URL}${url}`)
      .then((gltf) => {
        resolvedGltfCache.set(url, gltf);
        // Compute bounding spheres once on the canonical asset so clones inherit them
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.geometry && !m.geometry.boundingSphere) {
            m.geometry.computeBoundingSphere();
          }
        });
        return gltf;
      })
      .catch((err) => {
        failedUrls.add(url);
        cache.delete(url);
        throw err;
      });
    cache.set(url, p);
  }
  return p;
}

export function isCarModelReady(url: string): boolean {
  return Boolean(url && resolvedGltfCache.has(url));
}

export function waitForCarModelReady(url: string, timeoutMs = 4500): Promise<boolean> {
  if (!url) return Promise.resolve(true);
  if (resolvedGltfCache.has(url)) return Promise.resolve(true);
  if (failedUrls.has(url)) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);
    loadGlbModel(url)
      .then(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(true);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      });
  });
}

/** Immediately bumps a car model URL to load now (e.g. when user opens Garage/Lobby preview). */
export function prioritizeCarModel(url: string): void {
  if (!url || resolvedGltfCache.has(url)) return;
  failedUrls.delete(url);
  void loadGlbModel(url).catch(() => undefined);
}

function scheduleIdleStep(fn: () => void, delayMs = 120) {
  if (typeof window === 'undefined') return;
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ric === 'function') {
    window.setTimeout(() => ric(fn, { timeout: 450 }), delayMs);
  } else {
    window.setTimeout(fn, delayMs);
  }
}

function drainPreloadQueue() {
  while (activePreloadCount < 2 && preloadQueue.length > 0) {
    const next = preloadQueue.shift()!;
    preloadQueuedSet.delete(next);
    if (!next || resolvedGltfCache.has(next)) continue;
    failedUrls.delete(next);
    activePreloadCount++;
    loadGlbModel(next)
      .catch(() => undefined)
      .finally(() => {
        activePreloadCount = Math.max(0, activePreloadCount - 1);
        if (preloadQueue.length > 0) {
          scheduleIdleStep(drainPreloadQueue, 80);
        }
      });
  }
}

/** Preloads essential URLs now and drains remaining optional car GLBs sequentially in idle frames. */
export function preloadCarModels(urls: string[], deferredUrls: string[] = []): void {
  for (const url of urls) {
    if (url) {
      failedUrls.delete(url);
      void loadGlbModel(url).catch(() => undefined);
    }
  }
  for (const url of deferredUrls) {
    if (!url || resolvedGltfCache.has(url) || preloadQueuedSet.has(url)) continue;
    preloadQueuedSet.add(url);
    preloadQueue.push(url);
  }
  if (preloadQueue.length > 0 && activePreloadCount < 2) {
    scheduleIdleStep(drainPreloadQueue, 240);
  }
}

export function getCarTargetLength(spec: CarSpec): number {
  return spec.targetLengthM ?? Math.abs(spec.wheelBaseRear - spec.wheelBaseFront) + 1.8;
}

function getModelRotationY(url: string): number {
  if (url.includes('2009_renault_megane_grand_tour')) return Math.PI;
  if (url.includes('2003_ford_e-450_ambulance')) return Math.PI;
  if (url.includes('2017_lotus_exige_cup_380')) return Math.PI;
  if (url.includes('2018_aston_martin_vantage_gte')) return Math.PI;
  if (url.includes('2020_jeep_gladiator')) return Math.PI;
  if (url.includes('low_poly_autorickshaw_aka_tuktuk')) return Math.PI;
  if (url.includes('auto_rickshawtuk-tuk_model_lookdepth')) return Math.PI / 2;
  if (url.includes('brisbane_metro_lhd')) return Math.PI / 2;
  return 0; // camaro and hiace natively face -Z
}

function findModelWheels(carScene: THREE.Object3D): {
  fl?: THREE.Object3D;
  fr?: THREE.Object3D;
  rl?: THREE.Object3D;
  rr?: THREE.Object3D;
} {
  let fl = carScene.getObjectByName('wheel_fl');
  let fr = carScene.getObjectByName('wheel_fr');
  let rl = carScene.getObjectByName('wheel_rl');
  let rr = carScene.getObjectByName('wheel_rr');

  if (!fl) {
    fl = carScene.getObjectByName('wheel_0');
    fr = carScene.getObjectByName('wheel_2');
    rl = carScene.getObjectByName('wheel_1');
    rr = carScene.getObjectByName('wheel_3');
  }

  return { fl: fl || undefined, fr: fr || undefined, rl: rl || undefined, rr: rr || undefined };
}

interface WheelRigPlan {
  wheel: WheelAssembly;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  parts: THREE.Object3D[];
  caliperParts: THREE.Object3D[];
  steerOnlyParts?: THREE.Object3D[];
}

interface ExtractedWheelSlot {
  side: -1 | 1;
  isFront: boolean;
  hub: THREE.Vector3;
  radius: number;
  width: number;
}

interface CachedWheelPlanTemplate {
  side: -1 | 1;
  isFront: boolean;
  isFrontCenter?: boolean;
  isExtraAxle?: boolean;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  partIds: string[];
  caliperPartIds: string[];
  steerOnlyPartIds: string[];
}

interface PreprocessedCarTemplate {
  scene: THREE.Group;
  isCamaro: boolean;
  isLowPolyTukTuk: boolean;
  isTripoTukTuk: boolean;
  isBrisbaneBus: boolean;
  isThreeWheeler: boolean;
  wheelPlans: CachedWheelPlanTemplate[];
  extractedSlots: ExtractedWheelSlot[];
}

function createExtraWheelAssembly(
  bodyTiltGroup: THREE.Group,
  isFront: boolean,
  side: -1 | 1,
  radius: number,
  assets: SharedCarAssets | undefined,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[]
): WheelAssembly {
  const steerPivot = new THREE.Group();
  const suspPivot = new THREE.Group();
  const spinGroup = new THREE.Group();

  const blurGeo = new THREE.RingGeometry(radius * 0.16, radius * 0.88, 24);
  blurGeo.rotateY((side * Math.PI) / 2);
  disposableGeos.push(blurGeo);

  const blurMat = new THREE.MeshBasicMaterial({
    map: assets?.wheelBlurTex ?? null,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposableMats.push(blurMat);

  const blurDisc = new THREE.Mesh(blurGeo, blurMat);
  blurDisc.visible = false;
  spinGroup.add(blurDisc);

  suspPivot.add(spinGroup);
  steerPivot.add(suspPivot);
  bodyTiltGroup.add(steerPivot);

  return {
    steerPivot,
    suspPivot,
    spinGroup,
    blurDisc,
    blurMat,
    baseY: radius,
    xLocal: 0,
    zLocal: 0,
    actualRadius: radius,
    isFront,
    side,
  };
}

function splitMeshByTriangleRegion(
  mesh: THREE.Mesh,
  carScene: THREE.Object3D,
  classifyCentroid: (cx: number, cy: number, cz: number) => string | null
): Map<string, THREE.Mesh> {
  const result = new Map<string, THREE.Mesh>();
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr || !mesh.parent) return result;

  carScene.updateMatrixWorld(true);
  mesh.updateWorldMatrix(true, false);
  const toScene = mesh.matrixWorld;
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const idxAttr = geo.getIndex();
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount === 0) return result;

  const getIndex = (ti: number) => (idxAttr ? idxAttr.getX(ti) : ti);
  const buckets = new Map<string, number[]>();
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = getIndex(t * 3);
    const i1 = getIndex(t * 3 + 1);
    const i2 = getIndex(t * 3 + 2);
    va.fromBufferAttribute(posAttr, i0).applyMatrix4(toScene);
    vb.fromBufferAttribute(posAttr, i1).applyMatrix4(toScene);
    vc.fromBufferAttribute(posAttr, i2).applyMatrix4(toScene);
    const cx = (va.x + vb.x + vc.x) / 3;
    const cy = (va.y + vb.y + vc.y) / 3;
    const cz = (va.z + vb.z + vc.z) / 3;
    const key = classifyCentroid(cx, cy, cz);
    if (!key) continue;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(t);
  }

  if (buckets.size === 0) return result;

  for (const [key, tris] of buckets.entries()) {
    const newCount = tris.length * 3;
    const newPos = new Float32Array(newCount * 3);
    const newNorm = normAttr ? new Float32Array(newCount * 3) : null;
    const newUv = uvAttr ? new Float32Array(newCount * 2) : null;

    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let k = 0; k < 3; k++) {
        const srcIdx = getIndex(t * 3 + k);
        const dstIdx = i * 3 + k;
        newPos[dstIdx * 3] = posAttr.getX(srcIdx);
        newPos[dstIdx * 3 + 1] = posAttr.getY(srcIdx);
        newPos[dstIdx * 3 + 2] = posAttr.getZ(srcIdx);
        if (newNorm && normAttr) {
          newNorm[dstIdx * 3] = normAttr.getX(srcIdx);
          newNorm[dstIdx * 3 + 1] = normAttr.getY(srcIdx);
          newNorm[dstIdx * 3 + 2] = normAttr.getZ(srcIdx);
        }
        if (newUv && uvAttr) {
          newUv[dstIdx * 2] = uvAttr.getX(srcIdx);
          newUv[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
        }
      }
    }

    const subGeo = new THREE.BufferGeometry();
    subGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    if (newNorm) subGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
    else subGeo.computeVertexNormals();
    if (newUv) subGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    subGeo.computeBoundingBox();
    subGeo.computeBoundingSphere();

    const subMesh = new THREE.Mesh(subGeo, mesh.material);
    subMesh.name = `${mesh.name}__${key}`;
    subMesh.position.copy(mesh.position);
    subMesh.quaternion.copy(mesh.quaternion);
    subMesh.scale.copy(mesh.scale);
    subMesh.castShadow = mesh.castShadow;
    subMesh.receiveShadow = mesh.receiveShadow;
    mesh.parent.add(subMesh);
    result.set(key, subMesh);
  }

  mesh.visible = false;
  return result;
}

function planMultiPartWheelPartsByQuadrant(
  carScene: THREE.Object3D,
  wheelMatcher: (node: THREE.Object3D) => boolean,
  hubBoundsMatcher?: (node: THREE.Object3D) => boolean,
  caliperMatcher?: (node: THREE.Object3D) => boolean
): {
  side: -1 | 1;
  isFront: boolean;
  hub: THREE.Vector3;
  actualRadius: number;
  wheelWidth: number;
  parts: THREE.Object3D[];
  caliperParts: THREE.Object3D[];
}[] {
  const wheelParts: THREE.Object3D[] = [];
  const caliperAll: THREE.Object3D[] = [];
  carScene.traverse((child) => {
    if (wheelMatcher(child)) wheelParts.push(child);
    else if (caliperMatcher?.(child)) caliperAll.push(child);
  });
  if (wheelParts.length < 4) return [];

  const buckets = new Map<string, THREE.Object3D[]>();
  const box = new THREE.Box3();
  const center = new THREE.Vector3();

  for (const part of wheelParts) {
    box.setFromObject(part);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = buckets.get(key) || [];
    list.push(part);
    buckets.set(key, list);
  }

  if (buckets.size < 4) return [];

  const caliperBuckets = new Map<string, THREE.Object3D[]>();
  for (const cNode of caliperAll) {
    box.setFromObject(cNode);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    const side = center.x < 0 ? -1 : 1;
    const isFront = center.z < 0;
    const key = `${side}_${isFront ? 'F' : 'R'}`;
    const list = caliperBuckets.get(key) || [];
    list.push(cNode);
    caliperBuckets.set(key, list);
  }

  const plans: {
    side: -1 | 1;
    isFront: boolean;
    hub: THREE.Vector3;
    actualRadius: number;
    wheelWidth: number;
    parts: THREE.Object3D[];
    caliperParts: THREE.Object3D[];
  }[] = [];
  const size = new THREE.Vector3();
  for (const [key, list] of buckets.entries()) {
    const side: -1 | 1 = key.startsWith('-1_') ? -1 : 1;
    const isFront = key.endsWith('_F');

    const hubSources = hubBoundsMatcher ? list.filter(hubBoundsMatcher) : list;
    const boundsList = hubSources.length > 0 ? hubSources : list;

    const combined = new THREE.Box3();
    for (const part of boundsList) {
      combined.expandByObject(part);
    }
    const hub = new THREE.Vector3();
    combined.getCenter(hub);
    combined.getSize(size);
    const actualRadius = Math.max(0.22, Math.max(size.y, size.z) * 0.5);
    const wheelWidth = Math.max(0.18, size.x);

    plans.push({
      side,
      isFront,
      hub,
      actualRadius,
      wheelWidth,
      parts: list,
      caliperParts: caliperBuckets.get(key) || [],
    });
  }
  return plans;
}

function extractBakedWheelSlotsFromMesh(mesh: THREE.Mesh, carScene: THREE.Object3D): ExtractedWheelSlot[] {
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  if (!posAttr) return [];

  carScene.updateMatrixWorld(true);
  mesh.updateWorldMatrix(true, false);
  const toScene = mesh.matrixWorld;
  const normAttr = geo.getAttribute('normal');
  const uvAttr = geo.getAttribute('uv');
  const idxAttr = geo.getIndex();

  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount < 16) return [];

  const getIndex = (ti: number) => (idxAttr ? idxAttr.getX(ti) : ti);

  const vCount = posAttr.count;
  const sceneX = new Float32Array(vCount);
  const sceneY = new Float32Array(vCount);
  const sceneZ = new Float32Array(vCount);
  const tmpV = new THREE.Vector3();

  const parent = new Int32Array(vCount);
  for (let i = 0; i < vCount; i++) parent[i] = i;
  const find = (x: number) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const spatialMap = new Map<string, number>();
  for (let i = 0; i < vCount; i++) {
    tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(toScene);
    sceneX[i] = tmpV.x;
    sceneY[i] = tmpV.y;
    sceneZ[i] = tmpV.z;
    const key = `${Math.round(tmpV.x * 500)}_${Math.round(tmpV.y * 500)}_${Math.round(tmpV.z * 500)}`;
    const prev = spatialMap.get(key);
    if (prev !== undefined) unite(i, prev);
    else spatialMap.set(key, i);
  }

  for (let t = 0; t < triCount; t++) {
    const a = getIndex(t * 3);
    const b = getIndex(t * 3 + 1);
    const c = getIndex(t * 3 + 2);
    unite(a, b);
    unite(b, c);
  }

  const compTris = new Map<number, number[]>();
  const compStats = new Map<
    number,
    { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
  >();

  for (let t = 0; t < triCount; t++) {
    const a = getIndex(t * 3);
    const b = getIndex(t * 3 + 1);
    const c = getIndex(t * 3 + 2);
    const root = find(a);
    let list = compTris.get(root);
    if (!list) {
      list = [];
      compTris.set(root, list);
      compStats.set(root, {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
      });
    }
    list.push(t);
    const st = compStats.get(root)!;
    for (const vi of [a, b, c]) {
      const vx = sceneX[vi];
      const vy = sceneY[vi];
      const vz = sceneZ[vi];
      if (vx < st.minX) st.minX = vx;
      if (vx > st.maxX) st.maxX = vx;
      if (vy < st.minY) st.minY = vy;
      if (vy > st.maxY) st.maxY = vy;
      if (vz < st.minZ) st.minZ = vz;
      if (vz > st.maxZ) st.maxZ = vz;
    }
  }

  const wheelRoots = new Set<number>();
  const extractedByQuadrant = new Map<string, ExtractedWheelSlot>();

  for (const [root, st] of compStats.entries()) {
    const dx = st.maxX - st.minX;
    const dy = st.maxY - st.minY;
    const dz = st.maxZ - st.minZ;
    const cx = (st.minX + st.maxX) * 0.5;
    const cy = (st.minY + st.maxY) * 0.5;
    const cz = (st.minZ + st.maxZ) * 0.5;

    const isWheelShape =
      st.minY < 0.14 &&
      dy >= 0.42 &&
      dy <= 1.05 &&
      dz >= 0.42 &&
      dz <= 1.05 &&
      Math.abs(dy - dz) < 0.16 &&
      dx >= 0.12 &&
      dx <= 0.65 &&
      Math.abs(cx) > 0.4 &&
      Math.abs(cz) > 0.6;

    if (isWheelShape) {
      wheelRoots.add(root);
      const side: -1 | 1 = cx < 0 ? -1 : 1;
      const isFront = cz < 0;
      const key = `${side}_${isFront ? 'F' : 'R'}`;
      if (!extractedByQuadrant.has(key)) {
        extractedByQuadrant.set(key, {
          side,
          isFront,
          hub: new THREE.Vector3(cx, cy, cz),
          radius: Math.max(dy, dz) * 0.5,
          width: dx,
        });
      }
    }
  }

  if (extractedByQuadrant.size < 4) return [];

  const keptTris: number[] = [];
  for (const [root, tris] of compTris.entries()) {
    if (!wheelRoots.has(root)) {
      for (const ti of tris) keptTris.push(ti);
    }
  }

  if (keptTris.length === 0) {
    mesh.visible = false;
  } else {
    const newCount = keptTris.length * 3;
    const newPos = new Float32Array(newCount * 3);
    const newNorm = normAttr ? new Float32Array(newCount * 3) : null;
    const newUv = uvAttr ? new Float32Array(newCount * 2) : null;

    for (let i = 0; i < keptTris.length; i++) {
      const t = keptTris[i];
      for (let k = 0; k < 3; k++) {
        const srcIdx = getIndex(t * 3 + k);
        const dstIdx = i * 3 + k;
        newPos[dstIdx * 3] = posAttr.getX(srcIdx);
        newPos[dstIdx * 3 + 1] = posAttr.getY(srcIdx);
        newPos[dstIdx * 3 + 2] = posAttr.getZ(srcIdx);
        if (newNorm && normAttr) {
          newNorm[dstIdx * 3] = normAttr.getX(srcIdx);
          newNorm[dstIdx * 3 + 1] = normAttr.getY(srcIdx);
          newNorm[dstIdx * 3 + 2] = normAttr.getZ(srcIdx);
        }
        if (newUv && uvAttr) {
          newUv[dstIdx * 2] = uvAttr.getX(srcIdx);
          newUv[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
        }
      }
    }

    const strippedGeo = new THREE.BufferGeometry();
    strippedGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    if (newNorm) strippedGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
    else strippedGeo.computeVertexNormals();
    if (newUv) strippedGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    strippedGeo.computeBoundingBox();
    strippedGeo.computeBoundingSphere();
    mesh.geometry = strippedGeo;
  }

  return Array.from(extractedByQuadrant.values());
}

function extractTripoTukTukWheels(carScene: THREE.Object3D): ExtractedWheelSlot[] {
  const bFront = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const bRearL = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const bRearR = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };

  const tmpV = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  carScene.updateMatrixWorld(true);

  carScene.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.visible || !/tripo_node/i.test(m.name)) return;
    meshes.push(m);
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    const mat = m.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(mat);
      if (tmpV.y > 0.44) continue;
      if (tmpV.z < -0.62 && Math.abs(tmpV.x) < 0.24) {
        if (tmpV.x < bFront.minX) bFront.minX = tmpV.x;
        if (tmpV.x > bFront.maxX) bFront.maxX = tmpV.x;
        if (tmpV.y < bFront.minY) bFront.minY = tmpV.y;
        if (tmpV.y > bFront.maxY) bFront.maxY = tmpV.y;
        if (tmpV.z < bFront.minZ) bFront.minZ = tmpV.z;
        if (tmpV.z > bFront.maxZ) bFront.maxZ = tmpV.z;
      } else if (tmpV.z > 0.62 && tmpV.x < -0.24) {
        if (tmpV.x < bRearL.minX) bRearL.minX = tmpV.x;
        if (tmpV.x > bRearL.maxX) bRearL.maxX = tmpV.x;
        if (tmpV.y < bRearL.minY) bRearL.minY = tmpV.y;
        if (tmpV.y > bRearL.maxY) bRearL.maxY = tmpV.y;
        if (tmpV.z < bRearL.minZ) bRearL.minZ = tmpV.z;
        if (tmpV.z > bRearL.maxZ) bRearL.maxZ = tmpV.z;
      } else if (tmpV.z > 0.62 && tmpV.x > 0.24) {
        if (tmpV.x < bRearR.minX) bRearR.minX = tmpV.x;
        if (tmpV.x > bRearR.maxX) bRearR.maxX = tmpV.x;
        if (tmpV.y < bRearR.minY) bRearR.minY = tmpV.y;
        if (tmpV.y > bRearR.maxY) bRearR.maxY = tmpV.y;
        if (tmpV.z < bRearR.minZ) bRearR.minZ = tmpV.z;
        if (tmpV.z > bRearR.maxZ) bRearR.maxZ = tmpV.z;
      }
    }
  });

  if (!Number.isFinite(bFront.minX) || !Number.isFinite(bRearL.minX) || !Number.isFinite(bRearR.minX)) {
    return [];
  }

  const frontSlot: ExtractedWheelSlot = {
    side: -1,
    isFront: true,
    hub: new THREE.Vector3(0, 0.25, (bFront.minZ + bFront.maxZ) * 0.5 + 0.04),
    radius: 0.25,
    width: 0.17,
  };
  const rearLSlot: ExtractedWheelSlot = {
    side: -1,
    isFront: false,
    hub: new THREE.Vector3((bRearL.minX + bRearL.maxX) * 0.5 - 0.02, 0.25, (bRearL.minZ + bRearL.maxZ) * 0.5),
    radius: 0.25,
    width: 0.18,
  };
  const rearRSlot: ExtractedWheelSlot = {
    side: 1,
    isFront: false,
    hub: new THREE.Vector3((bRearR.minX + bRearR.maxX) * 0.5 + 0.02, 0.25, (bRearR.minZ + bRearR.maxZ) * 0.5),
    radius: 0.25,
    width: 0.18,
  };

  const wells = [
    { hub: frontSlot.hub, rSq: 0.29 * 0.29, halfW: 0.14 },
    { hub: rearLSlot.hub, rSq: 0.29 * 0.29, halfW: 0.15 },
    { hub: rearRSlot.hub, rSq: 0.29 * 0.29, halfW: 0.15 },
  ];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  for (const m of meshes) {
    const geo = m.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    const norm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const idx = geo.getIndex();
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const getI = (ti: number) => (idx ? idx.getX(ti) : ti);
    const toScene = m.matrixWorld;

    const kept: number[] = [];
    for (let t = 0; t < triCount; t++) {
      va.fromBufferAttribute(pos, getI(t * 3)).applyMatrix4(toScene);
      vb.fromBufferAttribute(pos, getI(t * 3 + 1)).applyMatrix4(toScene);
      vc.fromBufferAttribute(pos, getI(t * 3 + 2)).applyMatrix4(toScene);
      const cx = (va.x + vb.x + vc.x) / 3;
      const cy = (va.y + vb.y + vc.y) / 3;
      const cz = (va.z + vb.z + vc.z) / 3;

      let insideWell = false;
      if (cy < 0.44) {
        for (const w of wells) {
          if (Math.abs(cx - w.hub.x) <= w.halfW) {
            const dy = cy - w.hub.y;
            const dz = cz - w.hub.z;
            if (dy * dy + dz * dz <= w.rSq) {
              insideWell = true;
              break;
            }
          }
        }
      }
      if (!insideWell) kept.push(t);
    }

    if (kept.length < triCount && kept.length > 0) {
      const newCount = kept.length * 3;
      const newPos = new Float32Array(newCount * 3);
      const newNorm = norm ? new Float32Array(newCount * 3) : null;
      const newUv = uv ? new Float32Array(newCount * 2) : null;
      for (let i = 0; i < kept.length; i++) {
        const t = kept[i];
        for (let k = 0; k < 3; k++) {
          const sIdx = getI(t * 3 + k);
          const dIdx = i * 3 + k;
          newPos[dIdx * 3] = pos.getX(sIdx);
          newPos[dIdx * 3 + 1] = pos.getY(sIdx);
          newPos[dIdx * 3 + 2] = pos.getZ(sIdx);
          if (newNorm && norm) {
            newNorm[dIdx * 3] = norm.getX(sIdx);
            newNorm[dIdx * 3 + 1] = norm.getY(sIdx);
            newNorm[dIdx * 3 + 2] = norm.getZ(sIdx);
          }
          if (newUv && uv) {
            newUv[dIdx * 2] = uv.getX(sIdx);
            newUv[dIdx * 2 + 1] = uv.getY(sIdx);
          }
        }
      }
      const nextGeo = new THREE.BufferGeometry();
      nextGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      if (newNorm) nextGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      else nextGeo.computeVertexNormals();
      if (newUv) nextGeo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
      nextGeo.computeBoundingBox();
      nextGeo.computeBoundingSphere();
      m.geometry = nextGeo;
    }
  }

  return [frontSlot, rearLSlot, rearRSlot];
}

/**
 * Repairs only missing or invalid imported normals. Vertex positions and model hierarchy
 * are deliberately left untouched so vehicle silhouettes and original body panels remain intact.
 */
function ensureCarGeometryIntegrity(carScene: THREE.Object3D): void {
  carScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    if (!position || position.count < 3) return;

    const normal = geometry.getAttribute('normal');
    let invalidNormals = !normal || normal.count !== position.count;
    if (!invalidNormals && normal) {
      // Sample the complete normal buffer: malformed normals cause noisy/patchy lighting.
      for (let i = 0; i < normal.count; i++) {
        const x = normal.getX(i);
        const y = normal.getY(i);
        const z = normal.getZ(i);
        const lenSq = x * x + y * y + z * z;
        if (!Number.isFinite(lenSq) || lenSq < 0.25 || lenSq > 2.25) {
          invalidNormals = true;
          break;
        }
      }
    }

    if (invalidNormals) geometry.computeVertexNormals();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  });
}

/**
 * Builds & caches the preprocessed canonical CarTemplate ONCE per (url, targetLen).
 * All heavy Union-Find wheel extraction, triangle splitting, bounding-box normalization,
 * and node tagging run a single time on first load, so every subsequent clone is O(N) & < 1ms.
 */
function getPreprocessedCarTemplate(url: string, gltf: GLTF, spec: CarSpec): PreprocessedCarTemplate {
  const targetLen = getCarTargetLength(spec);
  const templateKey = `${url}__${targetLen.toFixed(3)}__${spec.id === 'chevrolet_camaro_1le' ? 'c' : 'g'}`;
  const cached = templateCache.get(templateKey);
  if (cached) return cached;

  const carScene = gltf.scene.clone(true) as THREE.Group;
  ensureCarGeometryIntegrity(carScene);

  if (url.includes('2003_ford_e-450_ambulance')) {
    const dupLod = carScene.getObjectByName('LOD');
    if (dupLod && dupLod.parent) dupLod.parent.remove(dupLod);
  } else if (url.includes('auto_rickshawtuk-tuk_model_lookdepth')) {
    const garbage: THREE.Object3D[] = [];
    carScene.traverse((child) => {
      if (
        /^(?:pPlane|pCylinder|pCube|directionalLight|areaLight|camera)/i.test(child.name) ||
        /polySurface(?:83|109|110|117|121)(?:_|$)/i.test(child.name) ||
        (child as THREE.Light).isLight ||
        (child as THREE.Camera).isCamera
      ) {
        garbage.push(child);
      }
    });
    for (const g of garbage) g.parent?.remove(g);
  }

  // Normalize orientation, length, centering, and grounding once
  const rotY = getModelRotationY(url);
  carScene.position.set(0, 0, 0);
  carScene.rotation.set(0, rotY, 0);
  carScene.scale.setScalar(1);
  carScene.updateMatrixWorld(true);

  const orientedBox = new THREE.Box3().setFromObject(carScene);
  const orientedSize = new THREE.Vector3();
  orientedBox.getSize(orientedSize);
  const currentLen = orientedSize.z > 0.001 ? orientedSize.z : 4.6;
  const scale = targetLen / currentLen;
  carScene.scale.setScalar(scale);
  carScene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(carScene);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  carScene.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
  carScene.matrixAutoUpdate = true;
  carScene.matrixWorldAutoUpdate = true;
  carScene.updateMatrixWorld(true);

  const isCamaro = spec.id === 'chevrolet_camaro_1le' && Boolean(carScene.getObjectByName('body'));
  const isSingleMeshBakedWheels =
    url.includes('2009_renault_megane_grand_tour') ||
    url.includes('2003_ford_e-450_ambulance') ||
    url.includes('hiace');
  const isLowPolyTukTuk = url.includes('low_poly_autorickshaw_aka_tuktuk');
  const isTripoTukTuk = url.includes('auto_rickshawtuk-tuk_model_lookdepth');
  const isBrisbaneBus = url.includes('brisbane_metro_lhd');

  const rawPlans: {
    side: -1 | 1;
    isFront: boolean;
    isFrontCenter?: boolean;
    isExtraAxle?: boolean;
    hub: THREE.Vector3;
    actualRadius: number;
    wheelWidth: number;
    parts: THREE.Object3D[];
    caliperParts: THREE.Object3D[];
    steerOnlyParts?: THREE.Object3D[];
  }[] = [];
  let extractedSlots: ExtractedWheelSlot[] = [];

  if (isCamaro) {
    const wSize = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const wNode = carScene.getObjectByName(`wheel_${i}`);
      if (!wNode) continue;
      const hub = new THREE.Vector3();
      wNode.getWorldPosition(hub);
      const wBox = new THREE.Box3().setFromObject(wNode);
      wBox.getSize(wSize);
      rawPlans.push({
        side: hub.x < 0 ? -1 : 1,
        isFront: hub.z < 0,
        hub,
        actualRadius: Math.max(0.26, wSize.z * 0.5),
        wheelWidth: Math.max(0.2, wSize.x),
        parts: [wNode],
        caliperParts: [],
      });
    }
  } else if (url.includes('2017_lotus_exige_cup_380')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) =>
          (node as THREE.Mesh).isMesh &&
          (/^(?:wheel_(?:FL|FR|RL|RR)_.+_0)$/i.test(node.name) ||
            /^mesh_rotor_front_left_a_lod00(?:\.\d+)?_brake_rotor/i.test(node.name)),
        (node) => /^wheel_(FL|FR|RL|RR)_.+_0$/i.test(node.name),
        (node) =>
          (node as THREE.Mesh).isMesh &&
          (/^mesh_caliper_front_left_a_lod00(?:\.\d+)?_brake_caliper/i.test(node.name) ||
            /^mesh_brake_logo_/i.test(node.name))
      )
    );
  } else if (url.includes('2018_aston_martin_vantage_gte')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) =>
          (node as THREE.Mesh).isMesh &&
          /^(?:vantage_gte:?)?LOD_A_(TYRE|WHEEL|ROTOR)_mm_(?:tyre|wheel|rotor)\d*_(?:tire|rim|rotor)_\d+$/i.test(
            node.name
          ),
        (node) => /LOD_A_(?:TYRE|WHEEL)/i.test(node.name),
        (node) =>
          (node as THREE.Mesh).isMesh &&
          /^(?:vantage_gte:?)?LOD_A_BRAKE_CALIPER_.*_mm_misc_Misc_\d+$/i.test(node.name)
      )
    );
  } else if (url.includes('2020_jeep_gladiator')) {
    rawPlans.push(
      ...planMultiPartWheelPartsByQuadrant(
        carScene,
        (node) => (node as THREE.Mesh).isMesh && /^polySurface(?:1|4102|4103|6152)_.*Wheel1A/i.test(node.name),
        (node) => /^polySurface(?:1|4102|4103|6152)_/i.test(node.name),
        (node) => (node as THREE.Mesh).isMesh && /CallipersCalliperA_Zone/i.test(node.name)
      )
    );
  } else if (isLowPolyTukTuk) {
    const tireMesh = carScene.getObjectByName('Object_12') as THREE.Mesh | undefined;
    const rimMesh = carScene.getObjectByName('Object_13') as THREE.Mesh | undefined;
    const fender15 = carScene.getObjectByName('Object_15');
    const fork17 = carScene.getObjectByName('Object_17');
    const classify = (cx: number, _cy: number, cz: number) =>
      cz < -0.45 ? 'front' : cx < 0 ? 'rearL' : 'rearR';

    const tireParts = tireMesh ? splitMeshByTriangleRegion(tireMesh, carScene, classify) : new Map<string, THREE.Mesh>();
    const rimParts = rimMesh ? splitMeshByTriangleRegion(rimMesh, carScene, classify) : new Map<string, THREE.Mesh>();

    const entries: { key: 'front' | 'rearL' | 'rearR'; side: -1 | 1; isFront: boolean }[] = [
      { key: 'front', side: -1, isFront: true },
      { key: 'rearL', side: -1, isFront: false },
      { key: 'rearR', side: 1, isFront: false },
    ];
    const wBox = new THREE.Box3();
    const wSize = new THREE.Vector3();
    for (const { key, side, isFront } of entries) {
      const tp = tireParts.get(key);
      const rp = rimParts.get(key);
      const list: THREE.Object3D[] = [];
      if (tp) list.push(tp);
      if (rp) list.push(rp);
      if (list.length === 0) continue;

      wBox.makeEmpty();
      for (const p of list) wBox.expandByObject(p);
      const hub = new THREE.Vector3();
      wBox.getCenter(hub);
      wBox.getSize(wSize);
      if (key === 'front') hub.x = 0;

      rawPlans.push({
        side,
        isFront,
        isFrontCenter: key === 'front',
        hub,
        actualRadius: Math.max(0.22, Math.max(wSize.y, wSize.z) * 0.5),
        wheelWidth: Math.max(0.14, wSize.x),
        parts: list,
        caliperParts: [],
        steerOnlyParts:
          key === 'front' ? [fender15, fork17].filter((n): n is THREE.Object3D => Boolean(n)) : undefined,
      });
    }
  } else if (isTripoTukTuk) {
    extractedSlots = extractTripoTukTukWheels(carScene);
  } else if (isBrisbaneBus) {
    const flNode = carScene.getObjectByName('seg_1_wheel_front_left_exterior_seg1_0');
    const frNode = carScene.getObjectByName('seg_1_wheel_front_right_exterior_seg1_0');
    const rlNode = carScene.getObjectByName('seg_3_wheel_front_left_exterior_seg1_0');
    const rrNode = carScene.getObjectByName('seg_3_wheel_front_right_exterior_seg1_0');
    const mid1Node = carScene.getObjectByName('seg_1_wheel_rear_exterior_seg1_0') as THREE.Mesh | undefined;
    const mid2Node = carScene.getObjectByName('seg_2_wheel_exterior_seg1_0') as THREE.Mesh | undefined;

    const mid1Split = mid1Node
      ? splitMeshByTriangleRegion(mid1Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'))
      : new Map<string, THREE.Mesh>();
    const mid2Split = mid2Node
      ? splitMeshByTriangleRegion(mid2Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'))
      : new Map<string, THREE.Mesh>();

    const addBusPlan = (part: THREE.Object3D | undefined, isFront: boolean, isExtraAxle: boolean, forcedSide?: -1 | 1) => {
      if (!part) return;
      const b = new THREE.Box3().setFromObject(part);
      if (b.isEmpty()) return;
      const hub = new THREE.Vector3();
      const sz = new THREE.Vector3();
      b.getCenter(hub);
      b.getSize(sz);
      const side: -1 | 1 = forcedSide ?? (hub.x < 0 ? -1 : 1);
      rawPlans.push({
        side,
        isFront,
        isExtraAxle,
        hub,
        actualRadius: Math.max(0.28, Math.max(sz.y, sz.z) * 0.5),
        wheelWidth: Math.max(0.2, sz.x),
        parts: [part],
        caliperParts: [],
      });
    };

    addBusPlan(flNode, true, false);
    addBusPlan(frNode, true, false);
    addBusPlan(rlNode, false, false);
    addBusPlan(rrNode, false, false);
    for (const splitMap of [mid1Split, mid2Split]) {
      for (const [key, part] of splitMap.entries()) {
        addBusPlan(part, false, true, key === 'L' ? -1 : 1);
      }
    }
  } else if (isSingleMeshBakedWheels) {
    carScene.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || extractedSlots.length >= 4) return;
      const slots = extractBakedWheelSlotsFromMesh(m, carScene);
      if (slots.length >= 4) extractedSlots = slots;
    });
  } else {
    const foundWheels = findModelWheels(carScene);
    if (foundWheels.fl && foundWheels.fr && foundWheels.rl && foundWheels.rr) {
      const pairs = [
        { node: foundWheels.fl, side: -1 as const, isFront: true },
        { node: foundWheels.fr, side: 1 as const, isFront: true },
        { node: foundWheels.rl, side: -1 as const, isFront: false },
        { node: foundWheels.rr, side: 1 as const, isFront: false },
      ];
      const wSize = new THREE.Vector3();
      for (const { node, side, isFront } of pairs) {
        const wBox = new THREE.Box3().setFromObject(node);
        const hub = new THREE.Vector3();
        wBox.getCenter(hub);
        wBox.getSize(wSize);
        rawPlans.push({
          side,
          isFront,
          hub,
          actualRadius: Math.max(0.24, Math.max(wSize.y, wSize.z) * 0.5),
          wheelWidth: Math.max(0.18, wSize.x),
          parts: [node],
          caliperParts: [],
        });
      }
    }
  }

  // Mark wheel nodes and assign deterministic part IDs across the canonical template
  for (const plan of rawPlans) {
    for (const p of plan.parts) {
      p.traverse((sub) => {
        sub.userData.__isWheelPart = true;
      });
    }
  }

  let nextId = 0;
  const ensurePartId = (obj: THREE.Object3D): string => {
    if (typeof obj.userData.__carPartId === 'string') return obj.userData.__carPartId;
    const id = `p${nextId++}`;
    obj.userData.__carPartId = id;
    return id;
  };

  carScene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && !m.geometry.boundingSphere) {
      m.geometry.computeBoundingSphere();
    }
  });

  const wheelPlans: CachedWheelPlanTemplate[] = rawPlans.map((plan) => ({
    side: plan.side,
    isFront: plan.isFront,
    isFrontCenter: plan.isFrontCenter,
    isExtraAxle: plan.isExtraAxle,
    hub: plan.hub.clone(),
    actualRadius: plan.actualRadius,
    wheelWidth: plan.wheelWidth,
    partIds: plan.parts.map(ensurePartId),
    caliperPartIds: plan.caliperParts.map(ensurePartId),
    steerOnlyPartIds: (plan.steerOnlyParts || []).map(ensurePartId),
  }));

  const isThreeWheeler = isLowPolyTukTuk || (isTripoTukTuk && extractedSlots.length === 3);
  const template: PreprocessedCarTemplate = {
    scene: carScene,
    isCamaro,
    isLowPolyTukTuk,
    isTripoTukTuk,
    isBrisbaneBus,
    isThreeWheeler,
    wheelPlans,
    extractedSlots,
  };
  templateCache.set(templateKey, template);
  return template;
}

interface CachedWheelGeoBundle {
  tireGeo: THREE.BufferGeometry;
  sidewallGeo: THREE.BufferGeometry | null;
  rimGeo: THREE.BufferGeometry;
  hubGeo: THREE.BufferGeometry;
  rotorGeo: THREE.BufferGeometry;
  caliperGeo: THREE.BufferGeometry;
}

function normalizeForMerge(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = g.index ? g.toNonIndexed() : g;
  if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
  if (!nonIdx.getAttribute('uv')) {
    const count = nonIdx.getAttribute('position').count;
    nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const attrName of Object.keys(nonIdx.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      nonIdx.deleteAttribute(attrName);
    }
  }
  return nonIdx;
}

function mergeNormalizedParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const p of parts) p.dispose();
  for (const n of normalized) {
    if (!parts.includes(n)) n.dispose();
  }
  if (!merged) {
    const fallback = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    fallback.computeBoundingSphere();
    return fallback;
  }
  merged.computeBoundingSphere();
  return merged;
}

function getCachedWheelUpgradeGeos(
  R: number,
  W: number,
  side: -1 | 1,
  isCommercial: boolean,
  singleCenterFront: boolean,
  isFront: boolean
): CachedWheelGeoBundle {
  const key = `${R.toFixed(3)}_${W.toFixed(3)}_${side}_${isCommercial ? 1 : 0}_${singleCenterFront ? 1 : 0}_${isFront ? 1 : 0}`;
  const existing = sharedWheelGeoCache.get(key);
  if (existing) return existing;

  const rimR = R * (isCommercial ? 0.56 : 0.65);
  const halfW = W * 0.5;
  const treadHalf = W * 0.41;
  const innerRimR = rimR * 0.96;
  const midShoulderR = R * 0.945;

  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(innerRimR, -halfW * 0.94),
    new THREE.Vector2(rimR * 1.03, -halfW),
    new THREE.Vector2(R * 0.85, -halfW * 1.02),
    new THREE.Vector2(midShoulderR, -treadHalf * 1.06),
    new THREE.Vector2(R, -treadHalf * 0.82),
    new THREE.Vector2(R * 1.003, 0),
    new THREE.Vector2(R, treadHalf * 0.82),
    new THREE.Vector2(midShoulderR, treadHalf * 1.06),
    new THREE.Vector2(R * 0.85, halfW * 1.02),
    new THREE.Vector2(rimR * 1.03, halfW),
    new THREE.Vector2(innerRimR, halfW * 0.94),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 48);
  tireGeo.rotateZ(Math.PI / 2);
  tireGeo.computeVertexNormals();
  tireGeo.computeBoundingSphere();

  const swSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  const swParts: THREE.BufferGeometry[] = [];
  for (const s of swSides) {
    const rg = new THREE.RingGeometry(rimR * 1.01, R * 0.96, 48);
    rg.rotateY(s * (Math.PI / 2));
    rg.translate(s * (halfW * 1.012), 0, 0);
    swParts.push(rg);
  }
  const sidewallGeo = mergeNormalizedParts(swParts);

  const rimParts: THREE.BufferGeometry[] = [];
  const hubParts: THREE.BufferGeometry[] = [];

  const barrelGeo = new THREE.CylinderGeometry(rimR * 1.01, rimR * 1.01, W * 0.86, 28, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  rimParts.push(barrelGeo);

  const lipSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  for (const s of lipSides) {
    const lipGeo = new THREE.TorusGeometry(rimR * 0.99, 0.014, 10, 28);
    lipGeo.rotateY(Math.PI / 2);
    lipGeo.translate(s * (halfW * 0.82), 0, 0);
    rimParts.push(lipGeo);
  }

  const drumGeo = new THREE.CylinderGeometry(rimR * 0.95, rimR * 0.95, W * 0.56, 24);
  drumGeo.rotateZ(Math.PI / 2);
  if (!singleCenterFront) drumGeo.translate(-side * (halfW * 0.12), 0, 0);
  hubParts.push(drumGeo);

  const faceX = side * (halfW * (isCommercial ? 0.48 : 0.62));
  if (isCommercial) {
    const dishGeo = new THREE.CylinderGeometry(rimR * 0.94, rimR * 0.52, halfW * 0.44, 24);
    dishGeo.rotateZ(side * (Math.PI / 2));
    dishGeo.translate(faceX, 0, 0);
    rimParts.push(dishGeo);

    const hubDomeGeo = new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.3, 0.06, 16);
    hubDomeGeo.rotateZ(Math.PI / 2);
    hubDomeGeo.translate(faceX + side * 0.05, 0, 0);
    rimParts.push(hubDomeGeo);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lugGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.025, 6);
      lugGeo.rotateZ(Math.PI / 2);
      lugGeo.translate(faceX + side * 0.035, Math.cos(a) * rimR * 0.42, Math.sin(a) * rimR * 0.42);
      hubParts.push(lugGeo);
    }
  } else {
    const spokeLen = rimR * 0.86;
    const midR = rimR * 0.54;
    const spokeSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
    for (const s of spokeSides) {
      const sx = s * (halfW * 0.6);
      for (let sp = 0; sp < 5; sp++) {
        const baseAngle = (sp / 5) * Math.PI * 2;
        for (const offset of [-0.14, 0.14]) {
          const a = baseAngle + offset;
          const spokeGeo = new THREE.BoxGeometry(0.022, spokeLen, 0.02);
          spokeGeo.rotateZ(s * -0.12);
          spokeGeo.rotateX(a);
          spokeGeo.translate(sx + s * 0.016, Math.cos(a) * midR, Math.sin(a) * midR);
          rimParts.push(spokeGeo);
        }
      }
      const centerCapGeo = new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.24, 0.032, 16);
      centerCapGeo.rotateZ(Math.PI / 2);
      centerCapGeo.translate(sx + s * 0.012, 0, 0);
      hubParts.push(centerCapGeo);

      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const lugGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.022, 6);
        lugGeo.rotateZ(Math.PI / 2);
        lugGeo.translate(sx + s * 0.02, Math.cos(a) * rimR * 0.15, Math.sin(a) * rimR * 0.15);
        rimParts.push(lugGeo);
      }
    }
  }

  const rotorR = rimR * 0.78;
  const rotorGeo = new THREE.CylinderGeometry(rotorR, rotorR, 0.022, 24);
  rotorGeo.rotateZ(Math.PI / 2);
  rotorGeo.translate(singleCenterFront ? 0 : faceX - side * 0.045, 0, 0);
  rotorGeo.computeBoundingSphere();

  const calGeo = new THREE.BoxGeometry(0.042, rotorR * 0.54, rotorR * 0.34);
  calGeo.translate(
    singleCenterFront ? 0.02 : faceX - side * 0.04,
    rotorR * 0.32,
    isFront ? rotorR * 0.54 : -rotorR * 0.54
  );
  calGeo.computeBoundingSphere();

  const bundle: CachedWheelGeoBundle = {
    tireGeo,
    sidewallGeo,
    rimGeo: mergeNormalizedParts(rimParts),
    hubGeo: mergeNormalizedParts(hubParts),
    rotorGeo,
    caliperGeo: calGeo,
  };
  sharedWheelGeoCache.set(key, bundle);
  return bundle;
}

function getSharedWheelMaterial(
  assets: SharedCarAssets,
  key: string,
  create: () => THREE.Material
): THREE.Material {
  let map = wheelMatCacheByAssets.get(assets);
  if (!map) {
    map = new Map();
    wheelMatCacheByAssets.set(assets, map);
  }
  let m = map.get(key);
  if (!m) {
    m = create();
    map.set(key, m);
  }
  return m;
}

function buildHighDetailWheelUpgrade(
  slot: ExtractedWheelSlot,
  wheel: WheelAssembly,
  spec: CarSpec,
  assets: SharedCarAssets | undefined,
  rimFinish: 'silver' | 'black' | 'gold',
  lightweight: boolean,
  disposableMats: THREE.Material[],
  tireMaterials: THREE.MeshStandardMaterial[],
  singleCenterFront = false
) {
  const R = slot.radius;
  const isCommercial = spec.id.includes('ambulance') || spec.id.includes('hiace');
  const W = singleCenterFront
    ? THREE.MathUtils.clamp(slot.width, 0.14, 0.2)
    : THREE.MathUtils.clamp(slot.width, 0.18, 0.44);

  const geos = getCachedWheelUpgradeGeos(R, W, slot.side, isCommercial, singleCenterFront, slot.isFront);

  let tireMat: THREE.MeshStandardMaterial;
  if (lightweight && assets) {
    tireMat = getSharedWheelMaterial(assets, 'tire_lw', () =>
      new THREE.MeshStandardMaterial({
        map: assets.tireTex,
        normalMap: assets.tireNormal,
        normalScale: new THREE.Vector2(2.05, 2.05),
        roughnessMap: assets.tireRoughness,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.01,
        envMapIntensity: 0.38,
      })
    ) as THREE.MeshStandardMaterial;
  } else {
    tireMat = new THREE.MeshStandardMaterial({
      map: assets?.tireTex ?? null,
      normalMap: assets?.tireNormal ?? null,
      normalScale: new THREE.Vector2(1.9, 1.9),
      roughnessMap: assets?.tireRoughness ?? null,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.01,
      envMapIntensity: 0.38,
    });
    disposableMats.push(tireMat);
    tireMaterials.push(tireMat);
  }

  const tireMesh = new THREE.Mesh(geos.tireGeo, tireMat);
  tireMesh.castShadow = !lightweight;
  tireMesh.receiveShadow = true;
  wheel.spinGroup.add(tireMesh);

  if (assets?.sidewallTex && geos.sidewallGeo) {
    let swMat: THREE.MeshStandardMaterial;
    if (lightweight) {
      swMat = getSharedWheelMaterial(assets, 'sw_lw', () =>
        new THREE.MeshStandardMaterial({
          map: assets.sidewallTex,
          normalMap: assets.tireGrainNormal,
          normalScale: new THREE.Vector2(0.75, 0.75),
          transparent: true,
          alphaTest: 0.06,
          roughness: 0.64,
          metalness: 0.03,
          envMapIntensity: 0.6,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          side: THREE.DoubleSide,
        })
      ) as THREE.MeshStandardMaterial;
    } else {
      swMat = new THREE.MeshStandardMaterial({
        map: assets.sidewallTex,
        normalMap: assets.tireGrainNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        transparent: true,
        alphaTest: 0.06,
        roughness: 0.64,
        metalness: 0.03,
        envMapIntensity: 0.6,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
      });
      disposableMats.push(swMat);
      tireMaterials.push(swMat);
    }
    const swMesh = new THREE.Mesh(geos.sidewallGeo, swMat);
    wheel.spinGroup.add(swMesh);
  }

  const rimTint = isCommercial
    ? 0xd6dce4
    : rimFinish === 'black'
      ? 0x1d2129
      : rimFinish === 'gold'
        ? 0xd9a84e
        : 0xdbe2ec;
  const rimMatKey = `rim_${isCommercial ? 'c' : rimFinish}`;
  const createRimMat = () =>
    new THREE.MeshPhysicalMaterial({
      color: rimTint,
      metalness: isCommercial ? 0.86 : 0.92,
      roughness: rimFinish === 'black' ? 0.24 : 0.15,
      clearcoat: 0.88,
      clearcoatRoughness: 0.07,
      envMapIntensity: 2.15,
      side: THREE.DoubleSide,
    });
  const rimMat = assets
    ? getSharedWheelMaterial(assets, rimMatKey, createRimMat)
    : (() => {
        const m = createRimMat();
        disposableMats.push(m);
        return m;
      })();

  const createHubMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0x151820,
      metalness: 0.72,
      roughness: 0.28,
      envMapIntensity: 1.5,
    });
  const darkHubMat = assets
    ? getSharedWheelMaterial(assets, 'dark_hub', createHubMat)
    : (() => {
        const m = createHubMat();
        disposableMats.push(m);
        return m;
      })();

  wheel.spinGroup.add(new THREE.Mesh(geos.rimGeo, rimMat));
  wheel.spinGroup.add(new THREE.Mesh(geos.hubGeo, darkHubMat));

  if (assets) {
    const rotorMat = getSharedWheelMaterial(assets, 'wheel_rotor', () =>
      new THREE.MeshStandardMaterial({
        map: assets.rotorTex,
        normalMap: assets.rotorNormal,
        normalScale: new THREE.Vector2(1.2, 1.2),
        color: 0xffffff,
        metalness: 0.94,
        roughness: 0.18,
        envMapIntensity: 2.25,
      })
    );
    wheel.spinGroup.add(new THREE.Mesh(geos.rotorGeo, rotorMat));

    const calColor = spec.caliperColor || '#e11d48';
    const calMat = getSharedWheelMaterial(assets, `cal_${calColor}`, () =>
      new THREE.MeshPhysicalMaterial({
        color: calColor,
        metalness: 0.35,
        roughness: 0.2,
        clearcoat: 1.0,
      })
    );
    wheel.suspPivot.add(new THREE.Mesh(geos.caliperGeo, calMat));
  }
}

function hardenAndCloneGlbMaterial(
  srcMat: THREE.Material,
  clonedMap: Map<string, THREE.Material>,
  disposableMats: THREE.Material[],
  preserveOriginalMaterials: boolean,
  targetAniso: number,
  paint: { value: THREE.Color },
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[],
  tireMaterials: THREE.MeshStandardMaterial[],
  assets?: SharedCarAssets,
  rimFinish: 'silver' | 'black' | 'gold' = 'silver',
  isWheelMesh = false,
  isTukTukTrim = false,
  lightweight = false
): { mat: THREE.Material; isTransparentOverlay: boolean } {
  const localKey = `${srcMat.uuid}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`;
  const existing = clonedMap.get(localKey);
  if (existing) {
    const nm = (existing.name || '').toLowerCase();
    const isOverlay =
      existing.transparent ||
      /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(nm);
    return { mat: existing, isTransparentOverlay: isOverlay };
  }

  const rawName = (srcMat.name || '').toLowerCase();
  const isPotentialTailOrGlassTail =
    /taillight|light_red|redlight|rear_light|breaks|red_glass|phong2|phong3|aistandardsurface5|aistandardsurface6/i.test(
      rawName
    ) ||
    (/emiss/i.test(rawName) && !/int|sw_|dash|steer|cabin|lightemissive/i.test(rawName));

  // Share hardened non-tail materials across all lightweight traffic cars when preserveOriginalMaterials is true!
  if (lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
    const globalKey = `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`;
    const shared = sharedTrafficMatCache.get(globalKey);
    if (shared) {
      clonedMap.set(localKey, shared);
      const isOverlay =
        shared.transparent ||
        /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(rawName);
      return { mat: shared, isTransparentOverlay: isOverlay };
    }
  }

  const mat = srcMat.clone();
  clonedMap.set(localKey, mat);
  const trackDisposable = () => disposableMats.push(mat);

  if (!(mat instanceof THREE.MeshStandardMaterial)) {
    if (lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
      sharedTrafficMatCache.set(
        `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`,
        mat
      );
    } else {
      trackDisposable();
    }
    return { mat, isTransparentOverlay: Boolean(mat.transparent) };
  }

  const name = (mat.name || '').toLowerCase();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const tex = mat[key] as THREE.Texture | null | undefined;
    if (tex && tex.anisotropy !== targetAniso) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }
  }

  mat.side = THREE.DoubleSide;

  const phys = mat as THREE.MeshPhysicalMaterial;
  const hadTransmission = typeof phys.transmission === 'number' && phys.transmission > 0;
  if (hadTransmission) {
    phys.transmission = 0;
    if ('thickness' in phys) phys.thickness = 0;
    if ('ior' in phys) phys.ior = 1.45;
  }

  const isExplicitOpaque = /black_opaque|surr|opaque|lightemissive/i.test(name);
  const isDecalOrAdditive = /badge|grill|alphaadd|layer92|nozwrite|breaks/i.test(name);
  const isNamedGlass = /glass|windshield|window|light_glass|red_glass/i.test(name);
  const isAnonymousAlphaGlass =
    !isExplicitOpaque && !isDecalOrAdditive && mat.transparent && mat.opacity < 0.96;
  const isGlassLike = (hadTransmission || isNamedGlass || isAnonymousAlphaGlass) && !isExplicitOpaque;

  const saveSharedIfAllowed = (pushedToPerCarArray: boolean) => {
    if (!pushedToPerCarArray && lightweight && preserveOriginalMaterials && !isPotentialTailOrGlassTail) {
      sharedTrafficMatCache.set(
        `${srcMat.uuid}_${rimFinish}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`,
        mat
      );
    } else {
      trackDisposable();
    }
  };

  if (isGlassLike && !isDecalOrAdditive) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.opacity = Math.min(Math.max(mat.opacity || 0.36, 0.24), 0.52);
    mat.roughness = Math.min(mat.roughness, 0.08);
    if ('clearcoat' in phys) phys.clearcoat = 1.0;
    phys.envMapIntensity = 1.85;
    const isRedGlass = /red_glass/i.test(name);
    if (isRedGlass) tailMaterials.push(mat);
    mat.needsUpdate = true;
    saveSharedIfAllowed(isRedGlass);
    return { mat, isTransparentOverlay: true };
  }

  if (isDecalOrAdditive && mat.transparent) {
    mat.depthWrite = false;
    const isDecalTail = /taillight|breaks/i.test(name);
    if (isDecalTail) tailMaterials.push(mat);
    mat.needsUpdate = true;
    saveSharedIfAllowed(isDecalTail);
    return { mat, isTransparentOverlay: true };
  }

  mat.transparent = false;
  mat.opacity = 1.0;
  mat.depthWrite = true;
  mat.alphaTest = 0;

  const isTailLight =
    /taillight|light_red|redlight|rear_light|breaks|phong2|phong3|aistandardsurface5|aistandardsurface6/i.test(
      name
    ) ||
    (/emiss/i.test(name) && !/int|sw_|dash|steer|cabin|lightemissive/i.test(name));
  const isHeadLight = /headlight|e_light|lightemissive|phong1|aistandardsurface2/i.test(name);

  if (isTailLight) {
    tailMaterials.push(mat);
  } else if (isHeadLight) {
    mat.emissive.setRGB(0.85, 0.88, 0.92);
    mat.emissiveIntensity = 0.65;
  } else if (!/sw_emiss|emiss_int|seg1_lights|seg2_lights|interior_lights/i.test(name)) {
    mat.emissive.setRGB(0, 0, 0);
    mat.emissiveIntensity = 0;
  }

  const isTireMat = /wheel_tire|^tire$|_tyre/i.test(name) || (isWheelMesh && /tyre|tire/i.test(name));
  const isMixedWheelMat = /3dwheel/i.test(name);
  const isRimMat = /wheel_rim|rim_tint|rim_notint|^material_15$/i.test(name) || (isWheelMesh && /rim/i.test(name));
  const isRotorMat = /brake_rotor|^rotor$/i.test(name);
  const isCaliperMat = /brake_caliper|calliper/i.test(name);

  if (isTireMat) {
    mat.metalness = 0.04;
    mat.roughness = 0.72;
    mat.envMapIntensity = 0.6;
    if (!mat.normalMap && assets?.tireGrainNormal) {
      mat.normalMap = assets.tireGrainNormal;
      mat.normalScale = new THREE.Vector2(0.95, 0.95);
    } else if (mat.normalMap) {
      mat.normalScale = new THREE.Vector2(1.85, 1.85);
    }
    if ('clearcoat' in phys) phys.clearcoat = 0;
    if (!isTukTukTrim && !lightweight) tireMaterials.push(mat);
  } else if (isMixedWheelMat) {
    mat.metalness = 0.24;
    mat.roughness = 0.62;
    mat.envMapIntensity = 1.05;
    if (!mat.normalMap && assets?.tireGrainNormal) {
      mat.normalMap = assets.tireGrainNormal;
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    if (!lightweight) tireMaterials.push(mat);
  } else if (isRimMat) {
    mat.metalness = 0.92;
    mat.roughness = rimFinish === 'black' ? 0.22 : 0.15;
    if (!/notint/i.test(name)) {
      if (rimFinish === 'black') mat.color.setHex(0x1e222a);
      else if (rimFinish === 'gold') mat.color.setHex(0xd8a64a);
      else if (rimFinish === 'silver') mat.color.setHex(0xd8dfe8);
    }
    if ('clearcoat' in phys) {
      phys.clearcoat = 0.85;
      phys.clearcoatRoughness = 0.07;
      phys.envMapIntensity = 2.15;
    }
  } else if (isRotorMat) {
    mat.metalness = 0.95;
    mat.roughness = 0.16;
    if (!mat.normalMap && assets?.rotorNormal) {
      mat.normalMap = assets.rotorNormal;
      mat.normalScale = new THREE.Vector2(1.15, 1.15);
    }
    mat.envMapIntensity = 2.3;
  } else if (isCaliperMat) {
    mat.metalness = 0.36;
    mat.roughness = 0.18;
    if ('clearcoat' in phys) {
      phys.clearcoat = 1.0;
      phys.clearcoatRoughness = 0.06;
      phys.envMapIntensity = 1.85;
    }
  } else if (/jeep_gladiator.*paint_material|jeep_gladiator.*coloured_material/i.test(name)) {
    // Keep the Jeep's original livery and decals, but give painted panels a more convincing automotive clearcoat.
    mat.metalness = 0.38;
    mat.roughness = 0.27;
    if ('clearcoat' in phys) {
      phys.clearcoat = 0.82;
      phys.clearcoatRoughness = 0.12;
      phys.envMapIntensity = 1.35;
    } else {
      mat.envMapIntensity = 1.25;
    }
  } else if (/^exterior_seg[123]?(?:_|$)/i.test(name)) {
    // Brisbane bus exterior: satin painted metal with a controlled clear reflection, without tinting windows.
    mat.metalness = 0.24;
    mat.roughness = 0.34;
    if ('clearcoat' in phys) {
      phys.clearcoat = 0.62;
      phys.clearcoatRoughness = 0.18;
      phys.envMapIntensity = 1.25;
    } else {
      mat.envMapIntensity = 1.1;
    }
  } else if (isWheelMesh) {
    mat.normalScale = new THREE.Vector2(1.55, 1.55);
    mat.envMapIntensity = 1.45;
  }

  let isPaint = false;
  if (
    !preserveOriginalMaterials &&
    !isTireMat &&
    !isMixedWheelMat &&
    !isRimMat &&
    !isRotorMat &&
    /paint|carosserie|body_color|body|exterior|color|coat|main/i.test(name) &&
    !/interior|seat|carpet|dash|leather|coloured/i.test(name)
  ) {
    isPaint = true;
    if (isTukTukTrim && mat.map) {
      // Preserve dark plastic/chrome details in the tuk-tuk diffuse texture while recoloring painted body panels cleanly
      mat.color.setHex(0xffffff);
      mat.customProgramCacheKey = () => 'tuktuk-taxi-paint-v1';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uPaint = paint;
        shader.fragmentShader =
          'uniform vec3 uPaint;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
             float ttMaxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
             float ttMinC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
             float ttSat = ttMaxC - ttMinC;
             float ttLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             float ttPaintMask = smoothstep(0.06, 0.22, ttSat);
             diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(ttLum * 1.65 + 0.18, 0.48, 1.24), ttPaintMask);`
          );
      };
    } else {
      mat.color.copy(paint.value);
    }
    mat.roughness = 0.16;
    mat.metalness = isTukTukTrim ? 0.42 : 0.62;
    if ('clearcoat' in phys) {
      phys.clearcoat = 1.0;
      phys.clearcoatRoughness = 0.05;
      phys.envMapIntensity = 2.0;
    }
    if (!(isTukTukTrim && mat.map)) {
      paintMaterials.push(mat);
    }
  }

  mat.needsUpdate = true;
  saveSharedIfAllowed(isTailLight || isPaint || ((isTireMat || isMixedWheelMat) && !lightweight));
  return { mat, isTransparentOverlay: false };
}

function getMetroDestinationTexture(): THREE.CanvasTexture | null {
  if (cachedMetroSignTex) return cachedMetroSignTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#050b14';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(10, 10, 86, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M2', 53, 50);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('METRO · المعادي', 114, 50);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedMetroSignTex = tex;
  return tex;
}

function getCairoTaxiSignTexture(): THREE.CanvasTexture | null {
  if (cachedTaxiSignTex) return cachedTaxiSignTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAXI تاكسي', 128, 50);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedTaxiSignTex = tex;
  return tex;
}

function getTaxiCheckerTexture(): THREE.CanvasTexture | null {
  if (cachedTaxiCheckerTex) return cachedTaxiCheckerTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111827' : '#ffffff';
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedTaxiCheckerTex = tex;
  return tex;
}

function attachCairoTaxiAccessories(
  bodyTiltGroup: THREE.Group,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[]
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const signTex = getCairoTaxiSignTexture();
  const signMat = trackM(
    new THREE.MeshStandardMaterial({
      map: signTex,
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveMap: signTex,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      side: THREE.DoubleSide,
    })
  );
  const frameMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.45,
      metalness: 0.5,
      side: THREE.DoubleSide,
    })
  );

  const taxiBox = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.46, 0.14, 0.16)), signMat);
  taxiBox.position.set(0, 1.97, -0.18);
  const taxiCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.49, 0.03, 0.18)), frameMat);
  taxiCap.position.set(0, 1.89, -0.18);
  bodyTiltGroup.add(taxiBox, taxiCap);

  const checkerTex = getTaxiCheckerTexture();
  const checkerMat = trackM(
    new THREE.MeshStandardMaterial({
      map: checkerTex,
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    })
  );
  const stripeGeo = trackG(new THREE.PlaneGeometry(1.18, 0.11));
  for (const side of [-1, 1] as const) {
    const stripe = new THREE.Mesh(stripeGeo, checkerMat);
    stripe.rotation.y = side * (Math.PI / 2);
    stripe.position.set(side * 0.675, 0.68, 0.22);
    bodyTiltGroup.add(stripe);
  }
}

function attachHiaceLightsAndDetails(
  bodyTiltGroup: THREE.Group,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[],
  tailMaterials: THREE.MeshStandardMaterial[],
  assets?: SharedCarAssets
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const headMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8e6,
      emissiveIntensity: 0.95,
      roughness: 0.12,
      metalness: 0.1,
    })
  );
  const tailMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x6b0b0e,
      emissive: 0xff1818,
      emissiveIntensity: 0.28,
      roughness: 0.18,
      metalness: 0.12,
    })
  );
  tailMaterials.push(tailMat);

  const headGeo = trackG(new THREE.BoxGeometry(0.32, 0.16, 0.04));
  const tailGeo = trackG(new THREE.BoxGeometry(0.14, 0.42, 0.04));
  for (const s of [-1, 1] as const) {
    const hl = new THREE.Mesh(headGeo, headMat);
    hl.position.set(s * 0.72, 0.74, -2.535);
    hl.rotation.y = s * -0.06;
    const tl = new THREE.Mesh(tailGeo, tailMat);
    tl.position.set(s * 0.92, 0.92, 2.545);
    bodyTiltGroup.add(hl, tl);
  }

  if (assets?.plateTex) {
    const plateMat = trackM(
      new THREE.MeshStandardMaterial({
        map: assets.plateTex,
        color: 0xffffff,
        roughness: 0.35,
        metalness: 0.15,
      })
    );
    const plateGeo = trackG(new THREE.PlaneGeometry(0.42, 0.14));
    const frontPlate = new THREE.Mesh(plateGeo, plateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.44, -2.555);
    const rearPlate = new THREE.Mesh(plateGeo, plateMat);
    rearPlate.position.set(0, 0.56, 2.555);
    bodyTiltGroup.add(frontPlate, rearPlate);
  }
}

function getFallbackSharedResources(rimFinish: 'silver' | 'black' | 'gold', assets?: SharedCarAssets) {
  if (!fallbackWheelGeoCache) {
    const tireGeo = new THREE.CylinderGeometry(1, 1, 1, 24);
    tireGeo.rotateZ(Math.PI / 2);
    tireGeo.computeBoundingSphere();

    const rimGeo = new THREE.CylinderGeometry(0.66, 0.66, 1.02, 20);
    rimGeo.rotateZ(Math.PI / 2);
    rimGeo.computeBoundingSphere();

    const rotorGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.12, 16);
    rotorGeo.rotateZ(Math.PI / 2);
    rotorGeo.computeBoundingSphere();

    fallbackWheelGeoCache = { tireGeo, rimGeo, rotorGeo };
  }

  let mats = assets ? fallbackSharedMatsByAssets.get(assets) : defaultFallbackSharedMats;
  if (!mats) {
    mats = {
      tireMat: new THREE.MeshStandardMaterial({
        map: assets?.tireTex ?? null,
        normalMap: assets?.tireNormal ?? null,
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.06,
        side: THREE.DoubleSide,
      }),
      rimSilver: new THREE.MeshPhysicalMaterial({
        color: 0xd8dfe8,
        metalness: 0.9,
        roughness: 0.18,
        clearcoat: 0.8,
        side: THREE.DoubleSide,
      }),
      rimBlack: new THREE.MeshPhysicalMaterial({
        color: 0x1e222a,
        metalness: 0.88,
        roughness: 0.24,
        clearcoat: 0.8,
        side: THREE.DoubleSide,
      }),
      rimGold: new THREE.MeshPhysicalMaterial({
        color: 0xd9a84e,
        metalness: 0.9,
        roughness: 0.18,
        clearcoat: 0.8,
        side: THREE.DoubleSide,
      }),
      glassMat: new THREE.MeshPhysicalMaterial({
        color: 0x0f1b2a,
        metalness: 0.12,
        roughness: 0.06,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.62,
        envMapIntensity: 2.0,
        side: THREE.DoubleSide,
      }),
      darkTrimMat: new THREE.MeshStandardMaterial({
        color: 0x181c24,
        roughness: 0.48,
        metalness: 0.38,
        side: THREE.DoubleSide,
      }),
      matteBlackMat: new THREE.MeshStandardMaterial({
        color: 0x12151a,
        roughness: 0.78,
        metalness: 0.12,
        side: THREE.DoubleSide,
      }),
      chromeMat: new THREE.MeshPhysicalMaterial({
        color: 0xe5e9f0,
        metalness: 0.94,
        roughness: 0.14,
        clearcoat: 0.8,
        side: THREE.DoubleSide,
      }),
      headMat: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xeaf4ff,
        emissiveIntensity: 1.25,
        roughness: 0.14,
        side: THREE.DoubleSide,
      }),
      amberMat: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xff8c00,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        side: THREE.DoubleSide,
      }),
      cyanLedMat: new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.3,
        side: THREE.DoubleSide,
      }),
      tailBaseMat: new THREE.MeshStandardMaterial({
        color: 0x550808,
        emissive: 0xff1c1c,
        emissiveIntensity: 0.55,
        roughness: 0.2,
        side: THREE.DoubleSide,
      }),
    };
    if (assets) {
      fallbackSharedMatsByAssets.set(assets, mats);
    } else {
      defaultFallbackSharedMats = mats;
    }
  }
  const rimMat =
    rimFinish === 'black' ? mats.rimBlack : rimFinish === 'gold' ? mats.rimGold : mats.rimSilver;
  return { geos: fallbackWheelGeoCache, mats, rimMat };
}

function buildJeepGladiatorHull(
  hullGroup: THREE.Group,
  spec: CarSpec,
  paintMat: THREE.MeshPhysicalMaterial,
  tailMat: THREE.MeshStandardMaterial,
  mats: FallbackSharedMatsBundle,
  geos: { tireGeo: THREE.BufferGeometry; rimGeo: THREE.BufferGeometry; rotorGeo: THREE.BufferGeometry },
  rimMat: THREE.Material,
  lightweight: boolean,
  trackG: <T extends THREE.BufferGeometry>(g: T) => T
) {
  const w = spec.width * 0.94; // ~1.80m tub
  const cabW = spec.cabinWidth; // ~1.58m

  // Main chassis tub & engine hood
  const mainTub = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.94, 0.58, 4.92)), paintMat);
  mainTub.position.set(0, 0.78, 0.02);
  mainTub.castShadow = !lightweight;
  mainTub.receiveShadow = true;
  hullGroup.add(mainTub);

  // Underbody skid chassis rails
  const frameUnder = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.72, 0.22, 4.86)), mats.matteBlackMat);
  frameUnder.position.set(0, 0.44, 0.02);
  hullGroup.add(frameUnder);

  // Sculpted hood + Rubicon power bulge + hood vents
  const hood = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.92, 0.16, 1.56)), paintMat);
  hood.position.set(0, 1.12, -1.72);
  hood.rotation.x = 0.04;
  hood.castShadow = !lightweight;
  hullGroup.add(hood);

  const hoodBulge = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.68, 0.07, 1.05)), paintMat);
  hoodBulge.position.set(0, 1.22, -1.68);
  hullGroup.add(hoodBulge);
  for (const s of [-1, 1] as const) {
    const vent = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.18, 0.04, 0.34)), mats.matteBlackMat);
    vent.position.set(s * 0.24, 1.25, -1.52);
    hullGroup.add(vent);
  }

  // Iconic Jeep 7-slot front grille surround & 7 vertical slots
  const grilleFrame = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.94, 0.54, 0.14)), paintMat);
  grilleFrame.position.set(0, 0.86, -2.52);
  hullGroup.add(grilleFrame);
  const grilleBack = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.84, 0.44, 0.16)), mats.matteBlackMat);
  grilleBack.position.set(0, 0.86, -2.53);
  hullGroup.add(grilleBack);
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.06, 0.34, 0.06)), paintMat);
    slat.position.set(i * 0.115, 0.86, -2.59);
    hullGroup.add(slat);
  }

  // Round LED halo headlights flanking the 7-slot grille
  for (const s of [-1, 1] as const) {
    const hlBezel = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 18)), mats.chromeMat);
    hlBezel.rotation.x = Math.PI / 2;
    hlBezel.position.set(s * (cabW * 0.38), 0.9, -2.57);
    const hlLens = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 18)), mats.headMat);
    hlLens.rotation.x = Math.PI / 2;
    hlLens.position.set(s * (cabW * 0.38), 0.9, -2.58);
    hullGroup.add(hlBezel, hlLens);
  }

  // Heavy-duty off-road front & rear steel bumpers + bull bar + red tow hooks
  const bumperF = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.02, 0.24, 0.28)), mats.matteBlackMat);
  bumperF.position.set(0, 0.46, -2.58);
  const bullBar = new THREE.Mesh(trackG(new THREE.TorusGeometry(0.32, 0.032, 8, 18, Math.PI)), mats.matteBlackMat);
  bullBar.position.set(0, 0.6, -2.66);
  const bumperR = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 1.02, 0.24, 0.24)), mats.matteBlackMat);
  bumperR.position.set(0, 0.48, 2.54);
  hullGroup.add(bumperF, bullBar, bumperR);

  for (const s of [-1, 1] as const) {
    const hook = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.06, 0.07, 0.16)), tailMat);
    hook.position.set(s * 0.38, 0.5, -2.72);
    const fog = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12)), mats.headMat);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(s * 0.56, 0.47, -2.71);
    hullGroup.add(hook, fog);
  }

  // 4 high-clearance Rubicon trapezoidal wheel-arch fenders + rock sliders + amber DRL strips
  for (const axleZ of [spec.wheelBaseFront, spec.wheelBaseRear]) {
    for (const s of [-1, 1] as const) {
      const archTop = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.24, 0.1, 0.98)), mats.matteBlackMat);
      archTop.position.set(s * (w * 0.51), 1.04, axleZ);
      const archF = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.22, 0.09, 0.34)), mats.matteBlackMat);
      archF.position.set(s * (w * 0.5), 0.91, axleZ - 0.54);
      archF.rotation.x = 0.65;
      const archR = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.22, 0.09, 0.34)), mats.matteBlackMat);
      archR.position.set(s * (w * 0.5), 0.91, axleZ + 0.54);
      archR.rotation.x = -0.65;
      hullGroup.add(archTop, archF, archR);

      if (axleZ < 0) {
        const drl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.05, 0.05, 0.36)), mats.amberMat);
        drl.position.set(s * (w * 0.56), 1.02, axleZ - 0.32);
        hullGroup.add(drl);
      }
    }
  }
  for (const s of [-1, 1] as const) {
    const slider = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.14, 0.08, 2.05)), mats.matteBlackMat);
    slider.position.set(s * (w * 0.5), 0.42, -0.02);
    hullGroup.add(slider);
  }

  // Crew-cab 4-door greenhouse + sloped windshield + hardtop roof + side mirrors
  const cabCore = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.98, 0.64, 1.88)), paintMat);
  cabCore.position.set(0, 1.44, -0.08);
  cabCore.castShadow = !lightweight;
  hullGroup.add(cabCore);

  const roof = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.96, 0.08, 1.82)), mats.matteBlackMat);
  roof.position.set(0, 1.78, -0.06);
  hullGroup.add(roof);

  const sideWindows = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 1.01, 0.46, 1.56)), mats.glassMat);
  sideWindows.position.set(0, 1.46, -0.08);
  hullGroup.add(sideWindows);

  const windshield = new THREE.Mesh(trackG(new THREE.BoxGeometry(cabW * 0.88, 0.56, 0.08)), mats.glassMat);
  windshield.position.set(0, 1.43, -1.03);
  windshield.rotation.x = -0.42;
  hullGroup.add(windshield);

  for (const s of [-1, 1] as const) {
    const mirrorArm = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.16, 0.05, 0.07)), mats.matteBlackMat);
    mirrorArm.position.set(s * (cabW * 0.55), 1.24, -0.82);
    const mirrorCap = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.1, 0.14, 0.14)), mats.matteBlackMat);
    mirrorCap.position.set(s * (cabW * 0.62), 1.25, -0.8);
    hullGroup.add(mirrorArm, mirrorCap);
  }

  // Open pickup cargo bed with bedliner + sport roll bar + roof LED light pods
  const bedFloor = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.8, 0.08, 1.58)), mats.matteBlackMat);
  bedFloor.position.set(0, 1.08, 1.66);
  hullGroup.add(bedFloor);

  for (const s of [-1, 1] as const) {
    const bedRail = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.09, 0.06, 1.62)), mats.matteBlackMat);
    bedRail.position.set(s * (w * 0.44), 1.13, 1.66);
    const barUp = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.045, 0.045, 0.64, 10)), mats.matteBlackMat);
    barUp.position.set(s * (cabW * 0.42), 1.44, 0.96);
    const barBrace = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.036, 0.036, 0.72, 10)), mats.matteBlackMat);
    barBrace.position.set(s * (cabW * 0.42), 1.38, 1.28);
    barBrace.rotation.x = 0.72;
    hullGroup.add(bedRail, barUp, barBrace);
  }
  const barTop = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.045, 0.045, cabW * 0.88, 10)), mats.matteBlackMat);
  barTop.rotation.z = Math.PI / 2;
  barTop.position.set(0, 1.74, 0.96);
  hullGroup.add(barTop);

  for (let i = -1.5; i <= 1.5; i += 1) {
    const podHousing = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.16, 0.11, 0.1)), mats.matteBlackMat);
    podHousing.position.set(i * 0.28, 1.83, 0.94);
    const podLens = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.13, 0.08, 0.04)), mats.headMat);
    podLens.position.set(i * 0.28, 1.83, 0.88);
    hullGroup.add(podHousing, podLens);
  }

  // Tailgate Rubicon badge bar + vertical taillights + rear bed-mounted full spare wheel
  for (const s of [-1, 1] as const) {
    const tlHousing = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.14, 0.34, 0.1)), mats.matteBlackMat);
    tlHousing.position.set(s * (w * 0.43), 0.84, 2.48);
    const tlLens = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.1, 0.28, 0.06)), tailMat);
    tlLens.position.set(s * (w * 0.43), 0.84, 2.52);
    hullGroup.add(tlHousing, tlLens);
  }

  const spareCarrier = new THREE.Group();
  spareCarrier.position.set(0, 1.15, 2.26);
  spareCarrier.rotation.y = Math.PI / 2;
  spareCarrier.rotation.z = -0.35;
  const spareTire = new THREE.Mesh(geos.tireGeo, mats.tireMat);
  spareTire.scale.set(0.28, 0.38, 0.38);
  const spareRim = new THREE.Mesh(geos.rimGeo, rimMat);
  spareRim.scale.set(0.29, 0.38, 0.38);
  spareCarrier.add(spareTire, spareRim);
  hullGroup.add(spareCarrier);
}

function buildBrisbaneMetroBusHull(
  hullGroup: THREE.Group,
  spec: CarSpec,
  paintMat: THREE.MeshPhysicalMaterial,
  tailMat: THREE.MeshStandardMaterial,
  mats: FallbackSharedMatsBundle,
  lightweight: boolean,
  trackG: <T extends THREE.BufferGeometry>(g: T) => T,
  trackM: <T extends THREE.Material>(m: T) => T
) {
  const w = spec.width; // ~2.02m
  const h = 2.02;
  const baseY = 1.24;

  // Front module (-7.05 to +0.05) + Rear module (+1.25 to +7.05)
  const frontModule = new THREE.Mesh(trackG(new THREE.BoxGeometry(w, h, 7.1)), paintMat);
  frontModule.position.set(0, baseY, -3.5);
  frontModule.castShadow = !lightweight;
  frontModule.receiveShadow = true;

  const rearModule = new THREE.Mesh(trackG(new THREE.BoxGeometry(w, h, 5.8)), paintMat);
  rearModule.position.set(0, baseY, 4.15);
  rearModule.castShadow = !lightweight;
  rearModule.receiveShadow = true;
  hullGroup.add(frontModule, rearModule);

  // Dark lower chassis skirt & wrap-around bumpers
  for (const [len, cz] of [
    [7.14, -3.5],
    [5.84, 4.15],
  ] as const) {
    const skirt = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.03, 0.32, len)), mats.darkTrimMat);
    skirt.position.set(0, 0.4, cz);
    const cyanStripe = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.04, 0.14, len)), mats.cyanLedMat);
    cyanStripe.position.set(0, 0.92, cz);
    hullGroup.add(skirt, cyanStripe);
  }

  // Ribbed accordion articulation bellows linking the two bus sections
  for (let i = 0; i < 6; i++) {
    const ribZ = 0.18 + i * 0.18;
    const rib = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.94, h * 0.94, 0.12)), mats.matteBlackMat);
    rib.position.set(0, baseY + 0.01, ribZ);
    hullGroup.add(rib);
  }

  // Panoramic flush glass window bands along both sections
  const frontGlass = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.03, 0.86, 6.72)), mats.glassMat);
  frontGlass.position.set(0, 1.62, -3.52);
  const rearGlass = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.03, 0.86, 5.44)), mats.glassMat);
  rearGlass.position.set(0, 1.62, 4.15);
  hullGroup.add(frontGlass, rearGlass);

  // Vertical black structural mullions & 3 wide Metro sliding passenger doors
  for (const mz of [-6.0, -4.2, -2.4, -0.7, 1.8, 3.5, 5.2, 6.6]) {
    const mullion = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.045, 0.88, 0.11)), mats.matteBlackMat);
    mullion.position.set(0, 1.62, mz);
    hullGroup.add(mullion);
  }
  for (const dz of [-5.2, -1.6, 4.35]) {
    const doorFrame = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.055, 1.62, 1.04)), mats.cyanLedMat);
    doorFrame.position.set(0, 1.18, dz);
    const doorGlass = new THREE.Mesh(trackG(new THREE.BoxGeometry(w + 0.065, 1.48, 0.92)), mats.glassMat);
    doorGlass.position.set(0, 1.2, dz);
    hullGroup.add(doorFrame, doorGlass);
  }

  // Aerodynamic sloped tram front nose + panoramic windshield + LED destination header
  const frontSlope = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.96, 1.05, 0.42)), mats.glassMat);
  frontSlope.position.set(0, 1.56, -7.02);
  frontSlope.rotation.x = -0.18;
  const frontNose = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.98, 0.72, 0.34)), paintMat);
  frontNose.position.set(0, 0.68, -7.08);
  const frontCyanTrim = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.9, 0.09, 0.1)), mats.cyanLedMat);
  frontCyanTrim.position.set(0, 0.98, -7.24);
  hullGroup.add(frontSlope, frontNose, frontCyanTrim);

  const signTex = getMetroDestinationTexture();
  const signMat = trackM(mats.headMat.clone());
  signMat.map = signTex;
  signMat.emissiveMap = signTex;
  signMat.emissiveIntensity = 1.15;
  const destSign = new THREE.Mesh(trackG(new THREE.PlaneGeometry(w * 0.78, 0.24)), signMat);
  destSign.rotation.y = Math.PI;
  destSign.position.set(0, 2.06, -7.06);
  hullGroup.add(destSign);

  // Twin sleek LED blade headlights + side transit mirrors
  for (const s of [-1, 1] as const) {
    const blade = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.36, 0.09, 0.1)), mats.headMat);
    blade.position.set(s * (w * 0.34), 0.68, -7.22);
    const mirror = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.14, 0.26, 0.14)), mats.matteBlackMat);
    mirror.position.set(s * (w * 0.57), 1.48, -6.96);
    hullGroup.add(blade, mirror);
  }

  // Rooftop HVAC & high-capacity electric battery aerodynamic pods
  for (const [pz, plen] of [
    [-4.9, 2.8],
    [-1.4, 2.1],
    [4.1, 3.6],
  ] as const) {
    const pod = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.74, 0.22, plen)), mats.darkTrimMat);
    pod.position.set(0, 2.34, pz);
    const podTop = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.68, 0.08, plen * 0.92)), paintMat);
    podTop.position.set(0, 2.46, pz);
    hullGroup.add(pod, podTop);
  }

  // Full-width rear LED taillight strip + vertical metro brake blades
  const rearBar = new THREE.Mesh(trackG(new THREE.BoxGeometry(w * 0.88, 0.1, 0.08)), tailMat);
  rearBar.position.set(0, 1.04, 7.06);
  hullGroup.add(rearBar);
  for (const s of [-1, 1] as const) {
    const vTail = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.12, 0.56, 0.08)), tailMat);
    vTail.position.set(s * (w * 0.42), 0.82, 7.06);
    hullGroup.add(vTail);
  }
}

/**
 * Crisp procedural 3D vehicle builder used immediately for catalog entries without external GLBs
 * (Jeep Gladiator 4x4 pickup, Brisbane articulated Metro bus), as an instant visual proxy while GLBs stream,
 * or as a safety fallback if a GLB fails.
 */
function buildProceduralFallbackCar(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  paintColor: THREE.Color,
  lightweight: boolean,
  assets: SharedCarAssets | undefined,
  rimFinish: 'silver' | 'black' | 'gold',
  paintMaterials: THREE.MeshStandardMaterial[],
  tailMaterials: THREE.MeshStandardMaterial[],
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[],
  proxyTargetGroup?: THREE.Group
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const { geos, mats, rimMat } = getFallbackSharedResources(rimFinish, assets);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintColor.clone(),
    metalness: 0.56,
    roughness: 0.18,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.85,
    side: THREE.DoubleSide,
  });
  disposableMats.push(paintMat);
  paintMaterials.push(paintMat);

  const tailMat = mats.tailBaseMat.clone();
  disposableMats.push(tailMat);
  tailMaterials.push(tailMat);

  const xs = spec.bodyProfile.map((p) => p[0]);
  const ys = spec.bodyProfile.map((p) => p[1]);
  const minZ = Math.min(...xs);
  const maxZ = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bodyLen = Math.max(2.4, maxZ - minZ);
  const bodyH = Math.max(0.45, maxY - minY);
  const bodyW = spec.width * 0.96;

  const isPickup = spec.bedouinStyle === 'pickup' || spec.id.includes('jeep');
  const isBus = spec.id === 'brisbane_metro_bus_25' || (spec.wheelCount ?? 4) >= 6;
  const isThreeWheeler = spec.wheelCount === 3 || spec.id.includes('tuktuk');

  const hullGroup = new THREE.Group();

  if (isBus) {
    buildBrisbaneMetroBusHull(
      hullGroup,
      spec,
      paintMat,
      tailMat,
      mats,
      lightweight,
      trackG,
      (m) => {
        disposableMats.push(m);
        return m;
      }
    );
    if (!proxyTargetGroup) {
      while (wheels.length < 6) {
        const side: -1 | 1 = wheels.length % 2 === 0 ? -1 : 1;
        const extra = createExtraWheelAssembly(
          bodyTiltGroup,
          false,
          side,
          spec.wheelRadius,
          assets,
          disposableGeos,
          disposableMats
        );
        extra.zLocal = 0.9;
        extra.xLocal = side * (bodyW * 0.46);
        extra.steerPivot.position.set(extra.xLocal, spec.wheelRadius, extra.zLocal);
        wheels.push(extra);
      }
    }
  } else if (isPickup) {
    buildJeepGladiatorHull(hullGroup, spec, paintMat, tailMat, mats, geos, rimMat, lightweight, trackG);
  } else {
    // Sculpted lower body hull & greenhouse (including 3-wheeler tuk-tuk silhouette)
    const lowerGeo = trackG(new THREE.BoxGeometry(bodyW, bodyH * 0.78, bodyLen));
    const lowerMesh = new THREE.Mesh(lowerGeo, paintMat);
    lowerMesh.position.set(0, minY + bodyH * 0.39, (minZ + maxZ) * 0.5);
    lowerMesh.castShadow = !lightweight;
    lowerMesh.receiveShadow = true;
    hullGroup.add(lowerMesh);

    const bumperF = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(bodyW * 1.02, bodyH * 0.28, 0.22)),
      mats.darkTrimMat
    );
    bumperF.position.set(0, minY + bodyH * 0.2, minZ + 0.05);
    const bumperR = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(bodyW * 1.02, bodyH * 0.28, 0.22)),
      mats.darkTrimMat
    );
    bumperR.position.set(0, minY + bodyH * 0.2, maxZ - 0.05);
    hullGroup.add(bumperF, bumperR);

    const cZs = spec.cabinProfile.map((p) => p[0]);
    const cYs = spec.cabinProfile.map((p) => p[1]);
    const cMinZ = Math.min(...cZs);
    const cMaxZ = Math.max(...cZs);
    const cMinY = Math.min(...cYs);
    const cMaxY = Math.max(...cYs);
    const cLen = Math.max(1.2, cMaxZ - cMinZ);
    const cH = Math.max(0.38, cMaxY - cMinY);
    const cW = spec.cabinWidth * 0.96;

    const cabFrame = new THREE.Mesh(trackG(new THREE.BoxGeometry(cW, cH, cLen)), paintMat);
    cabFrame.position.set(0, cMinY + cH * 0.5, (cMinZ + cMaxZ) * 0.5);
    cabFrame.castShadow = !lightweight;
    hullGroup.add(cabFrame);

    const glassInset = new THREE.Mesh(
      trackG(new THREE.BoxGeometry(cW + 0.03, cH * 0.72, cLen * 0.88)),
      mats.glassMat
    );
    glassInset.position.set(0, cMinY + cH * 0.48, (cMinZ + cMaxZ) * 0.5);
    hullGroup.add(glassInset);

    for (const s of [-1, 1] as const) {
      const hl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.28, 0.14, 0.08)), mats.headMat);
      hl.position.set(s * (bodyW * 0.34), minY + bodyH * 0.55, minZ - 0.01);
      const tl = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.32, 0.14, 0.08)), tailMat);
      tl.position.set(s * (bodyW * 0.34), minY + bodyH * 0.58, maxZ + 0.01);
      hullGroup.add(hl, tl);
    }
  }

  const wheelTargetParent = proxyTargetGroup ?? bodyTiltGroup;
  wheelTargetParent.add(hullGroup);

  const wRadius = spec.wheelRadius;
  const wWidth = THREE.MathUtils.clamp(bodyW * 0.16, isThreeWheeler ? 0.16 : 0.22, 0.36);

  if (proxyTargetGroup) {
    // Non-destructive static proxy wheels while GLB downloads
    const proxyWheelCoords: { x: number; y: number; z: number }[] = isThreeWheeler
      ? [
          { x: 0, y: wRadius, z: spec.wheelBaseFront },
          { x: -bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
          { x: bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
        ]
      : isBus
        ? [
            { x: -bodyW * 0.46, y: wRadius, z: spec.wheelBaseFront },
            { x: bodyW * 0.46, y: wRadius, z: spec.wheelBaseFront },
            { x: -bodyW * 0.46, y: wRadius, z: 0.9 },
            { x: bodyW * 0.46, y: wRadius, z: 0.9 },
            { x: -bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
            { x: bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
          ]
        : [
            { x: -bodyW * 0.46, y: wRadius, z: spec.wheelBaseFront },
            { x: bodyW * 0.46, y: wRadius, z: spec.wheelBaseFront },
            { x: -bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
            { x: bodyW * 0.46, y: wRadius, z: spec.wheelBaseRear },
          ];
    for (const wc of proxyWheelCoords) {
      const wg = new THREE.Group();
      wg.position.set(wc.x, wc.y, wc.z);
      const tire = new THREE.Mesh(geos.tireGeo, mats.tireMat);
      tire.scale.set(wWidth, wRadius, wRadius);
      const rim = new THREE.Mesh(geos.rimGeo, rimMat);
      rim.scale.set(wWidth, wRadius, wRadius);
      wg.add(tire, rim);
      proxyTargetGroup.add(wg);
    }
  } else {
    for (const w of wheels) {
      w.actualRadius = wRadius;
      w.baseY = wRadius;
      w.xLocal = isThreeWheeler && w.isFront ? 0 : w.side * (bodyW * 0.46);
      w.steerPivot.position.set(w.xLocal, wRadius, w.zLocal);
      w.blurDisc.position.set(w.side * (wWidth * 0.52), 0, 0);
      w.blurDisc.scale.setScalar(wRadius * 0.72);

      const tire = new THREE.Mesh(geos.tireGeo, mats.tireMat);
      tire.scale.set(wWidth, wRadius, wRadius);
      tire.castShadow = !lightweight;
      const rim = new THREE.Mesh(geos.rimGeo, rimMat);
      rim.scale.set(wWidth, wRadius, wRadius);
      const rotor = new THREE.Mesh(geos.rotorGeo, assets?.sharedMats.rotorMat ?? mats.darkTrimMat);
      rotor.scale.set(wWidth, wRadius, wRadius);
      w.spinGroup.add(tire, rim, rotor);
    }
  }

  root.updateMatrixWorld(true);
}

/**
 * Loads and rigs a production GLB 3D ground vehicle model from public/cars/ directly onto the chassis root.
 * Uses a once-per-URL preprocessed template cache and merged wheel upgrade geometries for fast stutter-free spawns.
 */
export function attachCarModel(
  spec: CarSpec,
  bodyTiltGroup: THREE.Group,
  root: THREE.Group,
  wheels: WheelAssembly[],
  colorHex: string,
  anisotropy = 8,
  lightweight = false,
  assets?: SharedCarAssets,
  rimFinish: 'silver' | 'black' | 'gold' = 'silver',
  onReady?: (group: THREE.Group) => void
) {
  const paint = { value: new THREE.Color(colorHex) };
  const tailGlow = { value: 0.14 };
  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const tailMaterials: THREE.MeshStandardMaterial[] = [];
  const tireMaterials: THREE.MeshStandardMaterial[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  let wetness = 0;
  let dust = 0;
  let envEnabled = true;
  let disposed = false;

  const applySurfaceSheen = () => {
    const w = THREE.MathUtils.clamp(wetness, 0, 1);
    const d = THREE.MathUtils.clamp(dust, 0, 1) * (1 - w * 0.85);
    for (const m of paintMaterials) {
      m.roughness = THREE.MathUtils.clamp(0.14 - w * 0.05 + d * 0.3, 0.06, 0.55);
      if ('clearcoat' in m) {
        const phys = m as THREE.MeshPhysicalMaterial;
        phys.clearcoat = 1.0 - d * 0.58;
        phys.clearcoatRoughness = THREE.MathUtils.clamp(0.04 - w * 0.02 + d * 0.28, 0.02, 0.45);
        phys.envMapIntensity = envEnabled ? 1.95 : 0;
      }
    }
    for (const tMat of tireMaterials) {
      const baseR = tMat.roughnessMap ? 0.92 : 0.7;
      tMat.roughness = THREE.MathUtils.clamp(baseR - w * 0.26 + d * 0.12, 0.38, 0.96);
      tMat.envMapIntensity = envEnabled ? 0.58 + w * 0.45 : 0;
    }
  };

  const proxyGeos: THREE.BufferGeometry[] = [];
  const proxyMats: THREE.Material[] = [];
  const proxyPaintMats: THREE.MeshStandardMaterial[] = [];
  const proxyTailMats: THREE.MeshStandardMaterial[] = [];
  let proxyGroup: THREE.Group | null = null;

  const cleanupProxy = () => {
    if (proxyGroup) {
      proxyGroup.parent?.remove(proxyGroup);
      proxyGroup = null;
    }
    for (const g of proxyGeos) g.dispose();
    proxyGeos.length = 0;
    for (const m of proxyMats) m.dispose();
    proxyMats.length = 0;
    proxyPaintMats.length = 0;
    proxyTailMats.length = 0;
  };

  const attachFallback = () => {
    if (disposed) return;
    cleanupProxy();
    buildProceduralFallbackCar(
      spec,
      bodyTiltGroup,
      root,
      wheels,
      paint.value,
      lightweight,
      assets,
      rimFinish,
      paintMaterials,
      tailMaterials,
      disposableGeos,
      disposableMats
    );
    applySurfaceSheen();
    onReady?.(root);
  };

  if (!spec.modelUrl) {
    attachFallback();
  } else {
    const targetUrl = spec.modelUrl;
    if (!isCarModelReady(targetUrl)) {
      proxyGroup = new THREE.Group();
      proxyGroup.name = '__car_loading_proxy';
      buildProceduralFallbackCar(
        spec,
        bodyTiltGroup,
        root,
        wheels,
        paint.value,
        lightweight,
        assets,
        rimFinish,
        proxyPaintMats,
        proxyTailMats,
        proxyGeos,
        proxyMats,
        proxyGroup
      );
      bodyTiltGroup.add(proxyGroup);
      root.updateMatrixWorld(true);
    }

    loadGlbModel(targetUrl)
      .then((gltf) => {
        if (disposed) return;
        cleanupProxy();
        const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
        const template = getPreprocessedCarTemplate(targetUrl, gltf, spec);
        const carScene = template.scene.clone(true);
        const clonedMatMap = new Map<string, THREE.Material>();
        const partById = new Map<string, THREE.Object3D>();

        // Index parts by deterministic __carPartId and apply materials in a single traversal
        carScene.traverse((o) => {
          const id = o.userData.__carPartId;
          if (typeof id === 'string') {
            partById.set(id, o);
          }
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible) return;

          if (template.isCamaro && mesh.name === 'body') {
            const source = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            if (source) {
              for (const tex of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
                if (tex && tex.anisotropy !== targetAniso) {
                  tex.anisotropy = targetAniso;
                  tex.needsUpdate = true;
                }
              }

              const bodyMat = new THREE.MeshPhysicalMaterial({
                map: source.map,
                normalMap: source.normalMap,
                normalScale: source.normalScale ? source.normalScale.clone() : new THREE.Vector2(1, 1),
                roughnessMap: source.roughnessMap,
                metalnessMap: source.metalnessMap,
                roughness: 0.14,
                metalness: 0.64,
                clearcoat: 1.0,
                clearcoatRoughness: 0.04,
                envMapIntensity: envEnabled ? 1.95 : 0,
                side: THREE.DoubleSide,
                transparent: false,
                opacity: 1.0,
                depthWrite: true,
              });
              bodyMat.customProgramCacheKey = () => 'camaro-body-v1';
              disposableMats.push(bodyMat);

              bodyMat.onBeforeCompile = (shader) => {
                shader.uniforms.uPaint = paint;
                shader.uniforms.uTailGlow = tailGlow;
                shader.fragmentShader =
                  'uniform vec3 uPaint;\nuniform float uTailGlow;\n' +
                  shader.fragmentShader
                    .replace(
                      '#include <map_fragment>',
                      `#include <map_fragment>
                       float paintArea = smoothstep(0.12, 0.30, diffuseColor.b - max(diffuseColor.r, diffuseColor.g * 0.82));
                       diffuseColor.rgb = mix(diffuseColor.rgb, uPaint * clamp(diffuseColor.b * 1.44, 0.0, 1.3), paintArea);`
                    )
                    .replace(
                      '#include <emissivemap_fragment>',
                      `#include <emissivemap_fragment>
                       float maxGB = max(diffuseColor.g, diffuseColor.b);
                       float tailArea = smoothstep(0.28, 0.52, diffuseColor.r - maxGB * 1.45) * smoothstep(0.26, 0.52, diffuseColor.r);
                       totalEmissiveRadiance += vec3(1.0, 0.035, 0.025) * tailArea * uTailGlow;`
                    );
              };

              mesh.material = bodyMat;
              mesh.castShadow = !lightweight;
              mesh.receiveShadow = true;
              paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
            }
            return;
          }

          if (spec.id === 'toyota_hiace_microbus' || targetUrl.includes('hiace')) {
            const source = (Array.isArray(mesh.material)
              ? mesh.material[0]
              : mesh.material) as THREE.MeshStandardMaterial | undefined;
            if (source) {
              for (const tex of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap]) {
                if (tex && tex.anisotropy !== targetAniso) {
                  tex.anisotropy = targetAniso;
                  tex.needsUpdate = true;
                }
              }
              const hiaceMat = new THREE.MeshPhysicalMaterial({
                map: source.map,
                normalMap: source.normalMap,
                roughnessMap: source.roughnessMap,
                metalnessMap: source.metalnessMap,
                color: paint.value.clone(),
                roughness: 0.24,
                metalness: 0.14,
                clearcoat: 0.78,
                clearcoatRoughness: 0.08,
                envMapIntensity: envEnabled ? 1.85 : 0,
                side: THREE.DoubleSide,
              });
              disposableMats.push(hiaceMat);
              paintMaterials.push(hiaceMat as unknown as THREE.MeshStandardMaterial);
              mesh.material = hiaceMat;
              mesh.castShadow = !lightweight;
              mesh.receiveShadow = true;
            }
            return;
          }

          const inWheel = Boolean(mesh.userData.__isWheelPart);
          const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          let hasOverlay = false;
          const nextMats = rawMats.map((m) => {
            if (!m) return m;
            const res = hardenAndCloneGlbMaterial(
              m,
              clonedMatMap,
              disposableMats,
              template.isCamaro && inWheel ? true : Boolean(spec.preserveOriginalMaterials),
              targetAniso,
              paint,
              paintMaterials,
              tailMaterials,
              tireMaterials,
              assets,
              rimFinish,
              inWheel,
              template.isLowPolyTukTuk && !inWheel,
              lightweight
            );
            if (res.isTransparentOverlay) hasOverlay = true;
            return res.mat;
          });
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
          mesh.castShadow = !lightweight && !hasOverlay;
          mesh.receiveShadow = true;
        });

        // 3-wheel configuration: keep front wheel[0] + rearL + rearR, remove unused extra front wheel
        if (template.isThreeWheeler && wheels.length >= 4) {
          const extraFrontIdx = wheels.findIndex((w, idx) => idx > 0 && w.isFront);
          const rmIdx = extraFrontIdx >= 0 ? extraFrontIdx : 1;
          const removed = wheels.splice(rmIdx, 1)[0];
          removed.steerPivot.visible = false;
          removed.steerPivot.parent?.remove(removed.steerPivot);
        }

        // Resolve wheel plans for this cloned car instance
        const wheelPlans: WheelRigPlan[] = [];
        for (const pTpl of template.wheelPlans) {
          let targetWheel: WheelAssembly | undefined;
          if (pTpl.isExtraAxle) {
            targetWheel = createExtraWheelAssembly(
              bodyTiltGroup,
              false,
              pTpl.side,
              spec.wheelRadius,
              assets,
              disposableGeos,
              disposableMats
            );
            wheels.push(targetWheel);
          } else if (pTpl.isFrontCenter) {
            targetWheel = wheels[0];
          } else {
            targetWheel = wheels.find((w) => w.side === pTpl.side && w.isFront === pTpl.isFront);
          }
          if (!targetWheel) continue;

          wheelPlans.push({
            wheel: targetWheel,
            hub: pTpl.hub,
            actualRadius: pTpl.actualRadius,
            wheelWidth: pTpl.wheelWidth,
            parts: pTpl.partIds.map((id) => partById.get(id)).filter((n): n is THREE.Object3D => Boolean(n)),
            caliperParts: pTpl.caliperPartIds
              .map((id) => partById.get(id))
              .filter((n): n is THREE.Object3D => Boolean(n)),
            steerOnlyParts: pTpl.steerOnlyPartIds
              .map((id) => partById.get(id))
              .filter((n): n is THREE.Object3D => Boolean(n)),
          });
        }

        // Attach oriented carScene to bodyTiltGroup with tilt momentarily zeroed so wheel re-parenting stays exact
        const savedRx = bodyTiltGroup.rotation.x;
        const savedRy = bodyTiltGroup.rotation.y;
        const savedRz = bodyTiltGroup.rotation.z;
        // Wheel parts are re-parented below, so the body must also be at rest height while we do it
        const savedY = bodyTiltGroup.position.y;
        bodyTiltGroup.position.y = 0;
        bodyTiltGroup.rotation.set(0, 0, 0);
        bodyTiltGroup.add(carScene);

        if (spec.id === 'tuktuk_taxi') {
          attachCairoTaxiAccessories(bodyTiltGroup, disposableGeos, disposableMats);
        } else if (spec.id === 'toyota_hiace_microbus') {
          attachHiaceLightsAndDetails(bodyTiltGroup, disposableGeos, disposableMats, tailMaterials, assets);
        }

        if (template.extractedSlots.length >= 3) {
          const isThreeWheeler = spec.wheelCount === 3 || template.extractedSlots.length === 3;
          for (const slot of template.extractedSlots) {
            const wheel =
              isThreeWheeler && slot.isFront
                ? wheels[0]
                : wheels.find((w) => w.side === slot.side && w.isFront === slot.isFront);
            if (!wheel) continue;
            wheel.xLocal = slot.hub.x;
            wheel.zLocal = slot.hub.z;
            wheel.baseY = slot.hub.y;
            wheel.actualRadius = slot.radius;
            wheel.steerPivot.position.set(slot.hub.x, slot.hub.y, slot.hub.z);
            wheel.steerPivot.updateMatrix();
            wheel.blurDisc.position.set(slot.side * (slot.width * 0.44), 0, 0);
            wheel.blurDisc.scale.setScalar(slot.radius * 0.72);
            buildHighDetailWheelUpgrade(
              slot,
              wheel,
              spec,
              assets,
              rimFinish,
              lightweight,
              disposableMats,
              tireMaterials,
              isThreeWheeler && slot.isFront
            );
          }
          root.updateMatrixWorld(true);
        } else {
          for (const plan of wheelPlans) {
            plan.wheel.xLocal = plan.hub.x;
            plan.wheel.zLocal = plan.hub.z;
            plan.wheel.baseY = plan.hub.y;
            plan.wheel.actualRadius = plan.actualRadius;
            plan.wheel.steerPivot.position.set(plan.hub.x, plan.hub.y, plan.hub.z);
            plan.wheel.steerPivot.updateMatrix();
            plan.wheel.blurDisc.position.set(plan.wheel.side * (plan.wheelWidth * 0.42), 0, 0);
            plan.wheel.blurDisc.scale.setScalar(plan.actualRadius * 0.72);
          }
          root.updateMatrixWorld(true);

          for (const plan of wheelPlans) {
            for (const part of plan.parts) {
              plan.wheel.spinGroup.attach(part);
            }
            for (const cPart of plan.caliperParts) {
              plan.wheel.suspPivot.attach(cPart);
            }
            if (plan.steerOnlyParts) {
              for (const sPart of plan.steerOnlyParts) {
                plan.wheel.steerPivot.attach(sPart);
              }
            }
          }
        }

        bodyTiltGroup.rotation.set(savedRx, savedRy, savedRz);
        bodyTiltGroup.position.y = savedY;
        applySurfaceSheen();
        root.updateMatrixWorld(true);
        onReady?.(root);
      })
      .catch((error) => {
        console.warn(`Car model failed to load (${spec.modelUrl}), using fast fallback:`, error);
        attachFallback();
      });
  }

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      paintMaterials.forEach((m) => {
        if ((!spec.preserveOriginalMaterials || spec.id === 'toyota_hiace_microbus') && m instanceof THREE.MeshStandardMaterial) {
          m.color.copy(paint.value);
        }
      });
      proxyPaintMats.forEach((m) => {
        if (!spec.preserveOriginalMaterials || spec.id === 'toyota_hiace_microbus') {
          m.color.copy(paint.value);
        }
      });
    },
    setTailGlow: (glow: number) => {
      tailGlow.value = glow;
      tailMaterials.forEach((m) => {
        m.emissive.setHex(0xff1818);
        m.emissiveIntensity = 0.2 + glow * 2.5;
      });
    },
    setEnvMap: (enabled: boolean) => {
      envEnabled = enabled;
      applySurfaceSheen();
    },
    setSurfaceState: (w: number, d: number) => {
      wetness = w;
      dust = d;
      applySurfaceSheen();
    },
    setInteriorView: (_active: boolean) => {
      // Never hide the GLB car model; hood/cowl camera sits cleanly above the front deck.
    },
    dispose: () => {
      disposed = true;
      cleanupProxy();
      for (const g of disposableGeos) g.dispose();
      disposableGeos.length = 0;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
    },
  };
}
