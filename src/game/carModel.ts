import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CarSpec } from './types';
import type { SharedCarAssets, WheelAssembly } from './carBuilder';

const cache = new Map<string, Promise<GLTF>>();
let sharedLoader: GLTFLoader | null = null;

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
  let p = cache.get(url);
  if (!p) {
    p = getLoader().loadAsync(`${import.meta.env.BASE_URL}${url}`);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/** Preloads catalog GLB models in parallel (staggering multi-MB optional models cleanly). */
export function preloadCarModels(urls: string[], deferredUrls: string[] = []): void {
  for (const url of urls) {
    if (url) void loadGlbModel(url).catch(() => undefined);
  }
  if (deferredUrls.length > 0) {
    let delay = 2200;
    for (const url of deferredUrls) {
      if (!url) continue;
      window.setTimeout(() => {
        void loadGlbModel(url).catch(() => undefined);
      }, delay);
      delay += 1100;
    }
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
  return 0; // camaro natively faces -Z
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

  const blurGeo = new THREE.RingGeometry(radius * 0.16, radius * 0.88, 32);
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

/**
 * Splits a multi-wheel merged mesh into separate meshes according to each triangle's
 * world-space bucket key in upright carScene space, hiding the original combined mesh.
 */
function splitMeshByTriangleRegion(
  mesh: THREE.Mesh,
  carScene: THREE.Object3D,
  classifyCentroid: (cx: number, cy: number, cz: number) => string | null,
  disposableGeos: THREE.BufferGeometry[]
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
    disposableGeos.push(subGeo);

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

/**
 * Computes wheel hub positions in detached upright carScene space (yaw=0, pitch=0, roll=0)
 * using primary wheel/tire geometry so calipers or parent tilt never cause eccentric wobble.
 */
function planMultiPartWheelsByQuadrant(
  carScene: THREE.Object3D,
  wheels: WheelAssembly[],
  wheelMatcher: (node: THREE.Object3D) => boolean,
  hubBoundsMatcher?: (node: THREE.Object3D) => boolean,
  caliperMatcher?: (node: THREE.Object3D) => boolean
): WheelRigPlan[] {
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

  const plans: WheelRigPlan[] = [];
  const size = new THREE.Vector3();
  for (const [key, list] of buckets.entries()) {
    const side: -1 | 1 = key.startsWith('-1_') ? -1 : 1;
    const isFront = key.endsWith('_F');
    const targetWheel = wheels.find((w) => w.side === side && w.isFront === isFront);
    if (!targetWheel) continue;

    // Prefer circular tire/rim parts to locate exact axle center (avoids rotor/caliper offset wobble)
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
      wheel: targetWheel,
      hub,
      actualRadius,
      wheelWidth,
      parts: list,
      caliperParts: caliperBuckets.get(key) || [],
    });
  }
  return plans;
}

interface ExtractedWheelSlot {
  side: -1 | 1;
  isFront: boolean;
  hub: THREE.Vector3;
  radius: number;
  width: number;
}

/**
 * Extracts baked wheel triangle clusters from single-mesh Sketchfab GLBs (Renault Megane & Ford E-450 Ambulance)
 * by finding disjoint connected triangle components sitting near ground level along the wheel arches.
 * Leaves body/chassis geometry intact while returning exact wheel well coordinates.
 */
function extractBakedWheelSlotsFromMesh(
  mesh: THREE.Mesh,
  carScene: THREE.Object3D,
  disposableGeos: THREE.BufferGeometry[]
): ExtractedWheelSlot[] {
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

  // Transform unique vertices into upright carScene space so spatial component checks are exact
  const vCount = posAttr.count;
  const sceneX = new Float32Array(vCount);
  const sceneY = new Float32Array(vCount);
  const sceneZ = new Float32Array(vCount);
  const tmpV = new THREE.Vector3();

  const parent = Array.from({ length: vCount }, (_, i) => i);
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

  // Group triangles by connected component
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

    // A tire/wheel component touches near ground (minY < 0.14), is ~circular in YZ, and sits outboard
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

  // Rebuild remaining body geometry excluding the 4 extracted wheel components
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
    disposableGeos.push(strippedGeo);
    mesh.geometry = strippedGeo;
  }

  return Array.from(extractedByQuadrant.values());
}

/**
 * Finds the 3 wheel-well slots on the photogrammetry Tuk-Tuk Taxi GLB (1 front center wheel, 2 rear wheels),
 * strips the static baked tire triangles from inside those cylindrical wells, and returns the exact 3 wheel slots
 * so crisp 3D PBR tires + alloy rims can spin and steer smoothly inside clean wheel arches.
 */
function extractTripoTukTukWheels(
  carScene: THREE.Object3D,
  disposableGeos: THREE.BufferGeometry[]
): ExtractedWheelSlot[] {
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

  // Carve static tire triangles out of the Tripo hull so replacement wheels don't double-render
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
      disposableGeos.push(nextGeo);
      m.geometry = nextGeo;
    }
  }

  return [frontSlot, rearLSlot, rearRSlot];
}

/**
 * Builds a flagship 40-segment PBR tire + sculpted rim + sidewall lettering + drilled brake rotor
 * and steering brake caliper for GLBs whose original baked wheel meshes were low-poly or photogrammetry.
 */
function buildHighDetailWheelUpgrade(
  slot: ExtractedWheelSlot,
  wheel: WheelAssembly,
  spec: CarSpec,
  assets: SharedCarAssets | undefined,
  rimFinish: 'silver' | 'black' | 'gold',
  lightweight: boolean,
  disposableGeos: THREE.BufferGeometry[],
  disposableMats: THREE.Material[],
  tireMaterials: THREE.MeshStandardMaterial[],
  singleCenterFront = false
) {
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  const R = slot.radius;
  const W = singleCenterFront
    ? THREE.MathUtils.clamp(slot.width, 0.14, 0.2)
    : THREE.MathUtils.clamp(slot.width, 0.18, 0.44);
  const rimR = R * (spec.id.includes('ambulance') ? 0.56 : 0.65);
  const side = slot.side;
  const isCommercial = spec.id.includes('ambulance');

  // 1. Contoured 40-segment Lathe tire carcass with rounded tread shoulders and rim-protector lip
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

  const tireGeo = trackG(new THREE.LatheGeometry(tireProfile, 40));
  tireGeo.rotateZ(Math.PI / 2); // Align lathe axle along X axis
  tireGeo.computeVertexNormals();

  const tireMat = trackM(
    new THREE.MeshStandardMaterial({
      map: assets?.tireTex ?? null,
      normalMap: assets?.tireNormal ?? null,
      normalScale: new THREE.Vector2(1.9, 1.9),
      roughnessMap: assets?.tireRoughness ?? null,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.58,
    })
  );
  tireMaterials.push(tireMat);

  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = !lightweight;
  tireMesh.receiveShadow = true;
  wheel.spinGroup.add(tireMesh);

  // 2. Crisp vulcanized sidewall ring with PILOT SPORT / radial spec lettering
  if (assets?.sidewallTex) {
    const swRingGeo = trackG(new THREE.RingGeometry(rimR * 1.01, R * 0.96, 40));
    const swMat = trackM(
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
    );
    tireMaterials.push(swMat);
    const sides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
    for (const s of sides) {
      const swMesh = new THREE.Mesh(swRingGeo, swMat);
      swMesh.rotation.y = s * (Math.PI / 2);
      swMesh.position.x = s * (halfW * 1.012);
      wheel.spinGroup.add(swMesh);
    }
  }

  // 3. Forged alloy / heavy-duty wheel barrel, spokes, lug nuts & center cap
  const rimTint = isCommercial
    ? 0xd6dce4
    : rimFinish === 'black'
      ? 0x1d2129
      : rimFinish === 'gold'
        ? 0xd9a84e
        : 0xdbe2ec;
  const rimMat = trackM(
    new THREE.MeshPhysicalMaterial({
      color: rimTint,
      metalness: isCommercial ? 0.86 : 0.92,
      roughness: rimFinish === 'black' ? 0.24 : 0.15,
      clearcoat: 0.88,
      clearcoatRoughness: 0.07,
      envMapIntensity: 2.15,
    })
  );
  const darkHubMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x151820,
      metalness: 0.72,
      roughness: 0.28,
      envMapIntensity: 1.5,
    })
  );

  // Outer machined rim barrel + lip
  const barrelGeo = trackG(new THREE.CylinderGeometry(rimR * 1.01, rimR * 1.01, W * 0.86, 36, 1, true));
  barrelGeo.rotateZ(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrelGeo, rimMat);
  barrelMesh.material.side = THREE.DoubleSide;
  wheel.spinGroup.add(barrelMesh);

  const lipGeo = trackG(new THREE.TorusGeometry(rimR * 0.99, 0.014, 12, 36));
  lipGeo.rotateY(Math.PI / 2);
  const lipSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
  for (const s of lipSides) {
    const lipMesh = new THREE.Mesh(lipGeo, rimMat);
    lipMesh.position.x = s * (halfW * 0.82);
    wheel.spinGroup.add(lipMesh);
  }

  // Inner dark rim backing drum (prevents seeing straight through wheel well)
  const drumGeo = trackG(new THREE.CylinderGeometry(rimR * 0.95, rimR * 0.95, W * 0.56, 28));
  drumGeo.rotateZ(Math.PI / 2);
  const drumMesh = new THREE.Mesh(drumGeo, darkHubMat);
  if (!singleCenterFront) drumMesh.position.x = -side * (halfW * 0.12);
  wheel.spinGroup.add(drumMesh);

  const faceX = side * (halfW * (isCommercial ? 0.48 : 0.62));
  if (isCommercial) {
    const dishGeo = trackG(new THREE.CylinderGeometry(rimR * 0.94, rimR * 0.52, halfW * 0.44, 32));
    dishGeo.rotateZ(side * (Math.PI / 2));
    const dishMesh = new THREE.Mesh(dishGeo, rimMat);
    dishMesh.position.x = faceX;
    wheel.spinGroup.add(dishMesh);

    const hubDomeGeo = trackG(new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.3, 0.06, 20));
    hubDomeGeo.rotateZ(Math.PI / 2);
    const hubDome = new THREE.Mesh(hubDomeGeo, rimMat);
    hubDome.position.x = faceX + side * 0.05;
    wheel.spinGroup.add(hubDome);

    const lugGeo = trackG(new THREE.CylinderGeometry(0.011, 0.011, 0.025, 8));
    lugGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, darkHubMat);
      lug.position.set(faceX + side * 0.035, Math.cos(a) * rimR * 0.42, Math.sin(a) * rimR * 0.42);
      wheel.spinGroup.add(lug);
    }
  } else {
    const spokeLen = rimR * 0.86;
    const spokeGeo = trackG(new THREE.BoxGeometry(0.022, spokeLen, 0.02));
    const centerCapGeo = trackG(new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.24, 0.032, 20));
    centerCapGeo.rotateZ(Math.PI / 2);
    const lugGeo = trackG(new THREE.CylinderGeometry(0.008, 0.008, 0.022, 8));
    lugGeo.rotateZ(Math.PI / 2);

    const spokeSides = singleCenterFront ? ([-1, 1] as const) : ([side] as const);
    for (const s of spokeSides) {
      const sx = s * (halfW * 0.6);
      for (let sp = 0; sp < 5; sp++) {
        const baseAngle = (sp / 5) * Math.PI * 2;
        for (const offset of [-0.14, 0.14]) {
          const a = baseAngle + offset;
          const spoke = new THREE.Mesh(spokeGeo, rimMat);
          const midR = rimR * 0.54;
          spoke.position.set(sx + s * 0.016, Math.cos(a) * midR, Math.sin(a) * midR);
          spoke.rotation.x = a;
          spoke.rotation.z = s * -0.12;
          wheel.spinGroup.add(spoke);
        }
      }
      const centerCap = new THREE.Mesh(centerCapGeo, darkHubMat);
      centerCap.position.x = sx + s * 0.012;
      wheel.spinGroup.add(centerCap);

      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const lug = new THREE.Mesh(lugGeo, rimMat);
        lug.position.set(sx + s * 0.02, Math.cos(a) * rimR * 0.15, Math.sin(a) * rimR * 0.15);
        wheel.spinGroup.add(lug);
      }
    }
  }

  // 4. Cross-drilled spinning brake rotor + steering brake caliper on suspPivot
  if (assets) {
    const rotorR = rimR * 0.78;
    const rotorGeo = trackG(new THREE.CylinderGeometry(rotorR, rotorR, 0.022, 32));
    rotorGeo.rotateZ(Math.PI / 2);
    const rotorMat = trackM(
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
    const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
    rotorMesh.position.x = singleCenterFront ? 0 : faceX - side * 0.045;
    wheel.spinGroup.add(rotorMesh);

    const calGeo = trackG(new THREE.BoxGeometry(0.042, rotorR * 0.54, rotorR * 0.34));
    const calMat = trackM(
      new THREE.MeshPhysicalMaterial({
        color: spec.caliperColor || '#e11d48',
        metalness: 0.35,
        roughness: 0.2,
        clearcoat: 1.0,
      })
    );
    const calMesh = new THREE.Mesh(calGeo, calMat);
    calMesh.position.set(
      singleCenterFront ? 0.02 : faceX - side * 0.04,
      rotorR * 0.32,
      slot.isFront ? rotorR * 0.54 : -rotorR * 0.54
    );
    wheel.suspPivot.add(calMesh);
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
  isTukTukTrim = false
): { mat: THREE.Material; isTransparentOverlay: boolean } {
  const cacheKey = `${srcMat.uuid}_${isWheelMesh ? 'w' : isTukTukTrim ? 't' : 'b'}`;
  const existing = clonedMap.get(cacheKey);
  if (existing) {
    const nm = (existing.name || '').toLowerCase();
    const isOverlay =
      existing.transparent ||
      /glass|windshield|window|badge|grill|alpha|add|glow|break|nozwrite/i.test(nm);
    return { mat: existing, isTransparentOverlay: isOverlay };
  }

  const mat = srcMat.clone();
  clonedMap.set(cacheKey, mat);
  disposableMats.push(mat);

  if (!(mat instanceof THREE.MeshStandardMaterial)) {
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

  // Draw both sides so thin panels & fenders never vanish at grazing angles
  mat.side = THREE.DoubleSide;

  // Disable KHR_materials_transmission (causes extra pass / invisible body artifacts with HDR bloom)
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

  if (isGlassLike && !isDecalOrAdditive) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.opacity = Math.min(Math.max(mat.opacity || 0.36, 0.24), 0.52);
    mat.roughness = Math.min(mat.roughness, 0.08);
    if ('clearcoat' in phys) phys.clearcoat = 1.0;
    phys.envMapIntensity = 1.85;
    if (/red_glass/i.test(name)) {
      tailMaterials.push(mat);
    }
    mat.needsUpdate = true;
    return { mat, isTransparentOverlay: true };
  }

  if (isDecalOrAdditive && mat.transparent) {
    mat.depthWrite = false;
    if (/taillight|breaks/i.test(name)) {
      tailMaterials.push(mat);
    }
    mat.needsUpdate = true;
    return { mat, isTransparentOverlay: true };
  }

  // Guarantee solid opaque visibility on body, chassis, rims, tires, interior
  mat.transparent = false;
  mat.opacity = 1.0;
  mat.depthWrite = true;
  mat.alphaTest = 0;

  const isTailLight =
    /taillight|light_red|redlight|rear_light|breaks|phong2|phong3|aistandardsurface5|aistandardsurface6/i.test(name) ||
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

  // Dedicated high-detail PBR upgrade for GLB tires, forged rims, brake rotors & calipers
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
    if (!isTukTukTrim) tireMaterials.push(mat);
  } else if (isMixedWheelMat) {
    // Mixed tire+rim atlas (e.g. Jeep Gladiator Wheel1A): balance rubber tread & alloy rim sheen
    mat.metalness = 0.24;
    mat.roughness = 0.62;
    mat.envMapIntensity = 1.05;
    if (!mat.normalMap && assets?.tireGrainNormal) {
      mat.normalMap = assets.tireGrainNormal;
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    tireMaterials.push(mat);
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
  } else if (isWheelMesh) {
    mat.normalScale = new THREE.Vector2(1.55, 1.55);
    mat.envMapIntensity = 1.45;
  }

  if (
    !preserveOriginalMaterials &&
    !isTireMat &&
    !isMixedWheelMat &&
    !isRimMat &&
    !isRotorMat &&
    /paint|carosserie|body_color|body|exterior|color|coat|main/i.test(name) &&
    !/interior|seat|carpet|dash|leather|coloured/i.test(name)
  ) {
    mat.color.copy(paint.value);
    mat.roughness = 0.14;
    mat.metalness = 0.62;
    if ('clearcoat' in phys) {
      phys.clearcoat = 1.0;
      phys.clearcoatRoughness = 0.04;
      phys.envMapIntensity = 2.0;
    }
    paintMaterials.push(mat);
  }

  mat.needsUpdate = true;
  return { mat, isTransparentOverlay: false };
}

/**
 * Loads and rigs a production GLB 3D ground vehicle model from public/cars/ directly onto the chassis root.
 * Supports 4-wheel cars/SUVs, 3-wheel Tuk-Tuks (single center front + 2 rear), and the 6/8-wheel articulated Metro Bus.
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
  rimFinish: 'silver' | 'black' | 'gold' = 'silver'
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

  if (!spec.modelUrl) {
    return {
      setPaintColor: (hex: string) => paint.value.set(hex),
      setTailGlow: (glow: number) => {
        tailGlow.value = glow;
      },
      setEnvMap: (enabled: boolean) => {
        envEnabled = enabled;
      },
      setSurfaceState: (w: number, d: number) => {
        wetness = w;
        dust = d;
      },
      setInteriorView: (_active: boolean) => {},
      dispose: () => {
        disposed = true;
      },
    };
  }

  loadGlbModel(spec.modelUrl)
    .then((gltf) => {
      if (disposed) return;
      const targetAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
      const clonedMatMap = new Map<string, THREE.Material>();
      const carScene = gltf.scene.clone(true);
      const url = spec.modelUrl || '';

      // Remove duplicate LOD or Maya/Tripo scene backdrop clutter before measuring extents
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

      // 1. Measure, orient, scale, center, and ground IN ISOLATION (parent === null)
      const rotY = getModelRotationY(url);
      carScene.position.set(0, 0, 0);
      carScene.rotation.set(0, rotY, 0);
      carScene.scale.setScalar(1);
      carScene.updateMatrixWorld(true);

      const orientedBox = new THREE.Box3().setFromObject(carScene);
      const orientedSize = new THREE.Vector3();
      orientedBox.getSize(orientedSize);

      const targetLen = getCarTargetLength(spec);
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
        url.includes('2009_renault_megane_grand_tour') || url.includes('2003_ford_e-450_ambulance');
      const isLowPolyTukTuk = url.includes('low_poly_autorickshaw_aka_tuktuk');
      const isTripoTukTuk = url.includes('auto_rickshawtuk-tuk_model_lookdepth');
      const isBrisbaneBus = url.includes('brisbane_metro_lhd');

      let wheelPlans: WheelRigPlan[] = [];
      let extractedSlots: ExtractedWheelSlot[] = [];

      if (isCamaro) {
        const bodyPart = carScene.getObjectByName('body') as THREE.Mesh | undefined;
        if (bodyPart && bodyPart.material) {
          const source = (Array.isArray(bodyPart.material)
            ? bodyPart.material[0]
            : bodyPart.material) as THREE.MeshStandardMaterial | undefined;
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

            bodyPart.material = bodyMat;
            bodyPart.castShadow = !lightweight;
            bodyPart.receiveShadow = true;
            bodyPart.visible = true;
            if (bodyPart.geometry && !bodyPart.geometry.boundingSphere) {
              bodyPart.geometry.computeBoundingSphere();
            }
            paintMaterials.push(bodyMat as unknown as THREE.MeshStandardMaterial);
          }
        }

        const wSize = new THREE.Vector3();
        for (let i = 0; i < 4; i++) {
          const wNode = carScene.getObjectByName(`wheel_${i}`);
          if (!wNode) continue;
          wNode.traverse((child) => {
            const wm = child as THREE.Mesh;
            if (!wm.isMesh) return;
            wm.castShadow = !lightweight;
            wm.receiveShadow = true;
            wm.visible = true;
            if (wm.geometry && !wm.geometry.boundingSphere) {
              wm.geometry.computeBoundingSphere();
            }
            const mats = Array.isArray(wm.material) ? wm.material : [wm.material];
            const nextMats = mats.map((mm) => {
              if (!mm) return mm;
              return hardenAndCloneGlbMaterial(
                mm,
                clonedMatMap,
                disposableMats,
                true,
                targetAniso,
                paint,
                paintMaterials,
                tailMaterials,
                tireMaterials,
                assets,
                rimFinish,
                true
              ).mat;
            });
            wm.material = Array.isArray(wm.material) ? nextMats : nextMats[0];
          });

          const hub = new THREE.Vector3();
          wNode.getWorldPosition(hub);
          const wBox = new THREE.Box3().setFromObject(wNode);
          wBox.getSize(wSize);
          const actualRadius = Math.max(0.26, wSize.z * 0.5);
          const wheelWidth = Math.max(0.2, wSize.x);
          const side = hub.x < 0 ? -1 : 1;
          const isFront = hub.z < 0;
          const wheel = wheels.find((w) => w.side === side && w.isFront === isFront);
          if (wheel) {
            wheelPlans.push({
              wheel,
              hub,
              actualRadius,
              wheelWidth,
              parts: [wNode],
              caliperParts: [],
            });
          }
        }
      } else {
        // Multi-part GLBs, 3-wheel Tuk-Tuks, 6-wheel Articulated Bus, & baked wheel extraction
        if (url.includes('2017_lotus_exige_cup_380')) {
          wheelPlans = planMultiPartWheelsByQuadrant(
            carScene,
            wheels,
            (node) =>
              (node as THREE.Mesh).isMesh &&
              (/^(?:wheel_(?:FL|FR|RL|RR)_.+_0)$/i.test(node.name) ||
                /^mesh_rotor_front_left_a_lod00(?:\.\d+)?_brake_rotor/i.test(node.name)),
            (node) => /^wheel_(FL|FR|RL|RR)_.+_0$/i.test(node.name),
            (node) =>
              (node as THREE.Mesh).isMesh &&
              (/^mesh_caliper_front_left_a_lod00(?:\.\d+)?_brake_caliper/i.test(node.name) ||
                /^mesh_brake_logo_/i.test(node.name))
          );
        } else if (url.includes('2018_aston_martin_vantage_gte')) {
          wheelPlans = planMultiPartWheelsByQuadrant(
            carScene,
            wheels,
            (node) =>
              /^(?:vantage_gte:)?LOD_A_(TYRE|WHEEL|ROTOR)_mm_(?:tyre|wheel|rotor)\d*$/i.test(node.name),
            (node) => /LOD_A_(TYRE|WHEEL)/i.test(node.name),
            (node) => /LOD_A_BRAKE_CALIPER_.*_mm_misc$/i.test(node.name)
          );
        } else if (url.includes('2020_jeep_gladiator')) {
          wheelPlans = planMultiPartWheelsByQuadrant(
            carScene,
            wheels,
            (node) =>
              (node as THREE.Mesh).isMesh &&
              /^polySurface(?:1|4102|4103|6152)_.*Wheel1A/i.test(node.name),
            (node) => /^polySurface(?:1|4102|4103|6152)_/i.test(node.name),
            (node) =>
              (node as THREE.Mesh).isMesh && /CallipersCalliperA_Zone/i.test(node.name)
          );
        } else if (isLowPolyTukTuk) {
          // Split Object_12 (3 merged tires) & Object_13 (3 merged rims) into front, rearL, rearR
          const tireMesh = carScene.getObjectByName('Object_12') as THREE.Mesh | undefined;
          const rimMesh = carScene.getObjectByName('Object_13') as THREE.Mesh | undefined;
          const fender15 = carScene.getObjectByName('Object_15');
          const fork17 = carScene.getObjectByName('Object_17');
          const classify = (_cx: number, _cy: number, cz: number) =>
            cz < -0.45 ? 'front' : _cx < 0 ? 'rearL' : 'rearR';

          const tireParts = tireMesh
            ? splitMeshByTriangleRegion(tireMesh, carScene, classify, disposableGeos)
            : new Map<string, THREE.Mesh>();
          const rimParts = rimMesh
            ? splitMeshByTriangleRegion(rimMesh, carScene, classify, disposableGeos)
            : new Map<string, THREE.Mesh>();

          // 3-wheel configuration: keep wheels[0] (front center), remove wheels[1] (unused 2nd front), keep rl & rr
          if (wheels.length >= 4) {
            const removed = wheels.splice(1, 1)[0];
            removed.steerPivot.visible = false;
            removed.steerPivot.parent?.remove(removed.steerPivot);
          }

          const entries: { key: 'front' | 'rearL' | 'rearR'; wheel: WheelAssembly | undefined }[] = [
            { key: 'front', wheel: wheels[0] },
            { key: 'rearL', wheel: wheels.find((w) => !w.isFront && w.side === -1) },
            { key: 'rearR', wheel: wheels.find((w) => !w.isFront && w.side === 1) },
          ];
          const wBox = new THREE.Box3();
          const wSize = new THREE.Vector3();
          for (const { key, wheel } of entries) {
            if (!wheel) continue;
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

            wheelPlans.push({
              wheel,
              hub,
              actualRadius: Math.max(0.22, Math.max(wSize.y, wSize.z) * 0.5),
              wheelWidth: Math.max(0.14, wSize.x),
              parts: list,
              caliperParts: [],
              steerOnlyParts:
                key === 'front'
                  ? [fender15, fork17].filter((n): n is THREE.Object3D => Boolean(n))
                  : undefined,
            });
          }
        } else if (isTripoTukTuk) {
          extractedSlots = extractTripoTukTukWheels(carScene, disposableGeos);
          if (extractedSlots.length === 3 && wheels.length >= 4) {
            const removed = wheels.splice(1, 1)[0];
            removed.steerPivot.visible = false;
            removed.steerPivot.parent?.remove(removed.steerPivot);
          }
        } else if (isBrisbaneBus) {
          // Rig all 4 axles (8 wheel locations): Front L/R (steering), Mid1 L/R, Mid2 L/R, Rear3 L/R
          const flNode = carScene.getObjectByName('seg_1_wheel_front_left_exterior_seg1_0');
          const frNode = carScene.getObjectByName('seg_1_wheel_front_right_exterior_seg1_0');
          const rlNode = carScene.getObjectByName('seg_3_wheel_front_left_exterior_seg1_0');
          const rrNode = carScene.getObjectByName('seg_3_wheel_front_right_exterior_seg1_0');
          const mid1Node = carScene.getObjectByName('seg_1_wheel_rear_exterior_seg1_0') as THREE.Mesh | undefined;
          const mid2Node = carScene.getObjectByName('seg_2_wheel_exterior_seg1_0') as THREE.Mesh | undefined;

          const mid1Split = mid1Node
            ? splitMeshByTriangleRegion(mid1Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'), disposableGeos)
            : new Map<string, THREE.Mesh>();
          const mid2Split = mid2Node
            ? splitMeshByTriangleRegion(mid2Node, carScene, (cx) => (cx < 0 ? 'L' : 'R'), disposableGeos)
            : new Map<string, THREE.Mesh>();

          const addBusWheelPlan = (part: THREE.Object3D | undefined, targetWheel: WheelAssembly | undefined) => {
            if (!part || !targetWheel) return;
            const b = new THREE.Box3().setFromObject(part);
            if (b.isEmpty()) return;
            const hub = new THREE.Vector3();
            const sz = new THREE.Vector3();
            b.getCenter(hub);
            b.getSize(sz);
            wheelPlans.push({
              wheel: targetWheel,
              hub,
              actualRadius: Math.max(0.28, Math.max(sz.y, sz.z) * 0.5),
              wheelWidth: Math.max(0.2, sz.x),
              parts: [part],
              caliperParts: [],
            });
          };

          // Note: after rotY=+PI/2, GLB +Z (named "left") maps to +X (Right), GLB -Z ("right") maps to -X (Left)
          const assignBySide = (node: THREE.Object3D | undefined, isFront: boolean) => {
            if (!node) return;
            const b = new THREE.Box3().setFromObject(node);
            if (b.isEmpty()) return;
            const c = new THREE.Vector3();
            b.getCenter(c);
            const side: -1 | 1 = c.x < 0 ? -1 : 1;
            const w = wheels.find((wh) => wh.side === side && wh.isFront === isFront);
            addBusWheelPlan(node, w);
          };

          assignBySide(flNode, true);
          assignBySide(frNode, true);
          assignBySide(rlNode, false);
          assignBySide(rrNode, false);

          // Create dynamic extra rear non-steering WheelAssemblies for Mid-1 & Mid-2 axles
          for (const splitMap of [mid1Split, mid2Split]) {
            for (const [key, part] of splitMap.entries()) {
              const side: -1 | 1 = key === 'L' ? -1 : 1;
              const extraW = createExtraWheelAssembly(
                bodyTiltGroup,
                false,
                side,
                spec.wheelRadius,
                assets,
                disposableGeos,
                disposableMats
              );
              wheels.push(extraW);
              addBusWheelPlan(part, extraW);
            }
          }
        } else if (isSingleMeshBakedWheels) {
          carScene.traverse((child) => {
            const m = child as THREE.Mesh;
            if (!m.isMesh || extractedSlots.length >= 4) return;
            const slots = extractBakedWheelSlotsFromMesh(m, carScene, disposableGeos);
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
              const wheel = wheels.find((w) => w.side === side && w.isFront === isFront);
              if (!wheel) continue;
              const wBox = new THREE.Box3().setFromObject(node);
              const hub = new THREE.Vector3();
              wBox.getCenter(hub);
              wBox.getSize(wSize);
              wheelPlans.push({
                wheel,
                hub,
                actualRadius: Math.max(0.24, Math.max(wSize.y, wSize.z) * 0.5),
                wheelWidth: Math.max(0.18, wSize.x),
                parts: [node],
                caliperParts: [],
              });
            }
          }
        }

        // Track which nodes are actual tire/wheel parts (vs non-wheel body trim sharing a material name)
        const wheelNodeSet = new Set<THREE.Object3D>();
        for (const plan of wheelPlans) {
          for (const p of plan.parts) {
            p.traverse((sub) => wheelNodeSet.add(sub));
          }
        }

        // Harden & clone all materials across the GLB scene cleanly before attaching
        carScene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (!mesh.visible) return;
          if (mesh.geometry && !mesh.geometry.boundingSphere) {
            mesh.geometry.computeBoundingSphere();
          }

          const inWheel = wheelNodeSet.has(mesh);
          const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          let hasOverlay = false;
          const nextMats = rawMats.map((m) => {
            if (!m) return m;
            const res = hardenAndCloneGlbMaterial(
              m,
              clonedMatMap,
              disposableMats,
              Boolean(spec.preserveOriginalMaterials),
              targetAniso,
              paint,
              paintMaterials,
              tailMaterials,
              tireMaterials,
              assets,
              rimFinish,
              inWheel,
              isLowPolyTukTuk && !inWheel
            );
            if (res.isTransparentOverlay) hasOverlay = true;
            return res.mat;
          });
          mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
          mesh.castShadow = !lightweight && !hasOverlay;
          mesh.receiveShadow = true;
        });
      }

      // Attach oriented carScene to bodyTiltGroup with tilt momentarily zeroed so wheel re-parenting stays exact
      const savedRx = bodyTiltGroup.rotation.x;
      const savedRy = bodyTiltGroup.rotation.y;
      const savedRz = bodyTiltGroup.rotation.z;
      bodyTiltGroup.rotation.set(0, 0, 0);
      bodyTiltGroup.add(carScene);

      if (extractedSlots.length >= 3) {
        const isThreeWheeler = spec.wheelCount === 3 || extractedSlots.length === 3;
        for (const slot of extractedSlots) {
          const wheel = isThreeWheeler && slot.isFront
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
            disposableGeos,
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
      applySurfaceSheen();
      root.updateMatrixWorld(true);
    })
    .catch((error) => console.warn(`Car model failed to load (${spec.modelUrl}):`, error));

  return {
    setPaintColor: (hex: string) => {
      paint.value.set(hex);
      paintMaterials.forEach((m) => {
        if (!spec.preserveOriginalMaterials && m instanceof THREE.MeshStandardMaterial) {
          m.color.copy(paint.value);
          m.needsUpdate = true;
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
      for (const g of disposableGeos) g.dispose();
      disposableGeos.length = 0;
      for (const m of disposableMats) m.dispose();
      disposableMats.length = 0;
    },
  };
}
