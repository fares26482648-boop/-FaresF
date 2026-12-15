import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type {
  BuildingCollider,
  ChallengeGateZone,
  CheckpointZone,
  CityWorld,
  FuelStationZone,
  SpeedBumpZone,
} from './cityBuilder';
import { createFuelStationTemplate, FUEL_ISLANDS } from './fuelStation';
import {
  LONDON_MAX_X,
  LONDON_MAX_Z,
  LONDON_MIN_X,
  LONDON_MIN_Z,
  LONDON_ROADS,
} from './londonData';

interface GroundTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

interface WallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minY: number;
  maxY: number;
}

export interface LondonCollisionResult {
  px: number;
  pz: number;
  vx: number;
  vz: number;
  hit: boolean;
  impactMag: number;
  slideSpeed: number;
  contactX: number;
  contactZ: number;
}

export interface LondonCityWorld extends CityWorld {
  isLondon: true;
  sampleGroundY: (x: number, z: number, curY: number, snapToLowestRoad?: boolean) => number;
  isOverRoadOrDeck: (x: number, z: number, curY: number) => boolean;
  getOverheadDeckY: (x: number, z: number, curY: number) => number;
  resolveCarCollision: (
    px: number,
    pz: number,
    y: number,
    halfW: number,
    halfL: number,
    heading: number,
    vx: number,
    vz: number
  ) => LondonCollisionResult;
}

const GROUND_CELL = 24;
const WALL_CELL = 20;

const STREET_COLOR_DRY = new THREE.Color(0xf4f6f8);
const STREET_COLOR_WET = new THREE.Color(0xa6b2be);

function mergeGeosSimple(items: [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry {
  let count = 0;
  const gs = items.map(([geo, mat]) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(mat);
    count += g.attributes.position.count;
    return g;
  });
  const P = new Float32Array(count * 3);
  const N = new Float32Array(count * 3);
  const U = new Float32Array(count * 2);
  let offset = 0;
  for (const g of gs) {
    P.set(g.attributes.position.array, offset * 3);
    if (g.attributes.normal) {
      N.set(g.attributes.normal.array, offset * 3);
    }
    if (g.attributes.uv) {
      U.set(g.attributes.uv.array, offset * 2);
    }
    offset += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.computeBoundingSphere();
  return out;
}

function isOutlierVertex(x: number, y: number, z: number): boolean {
  return Math.abs(x) > 480 || Math.abs(y) > 345 || z > 180 || z < -1230;
}

function pointInTriBaryY(px: number, pz: number, t: GroundTri): number | null {
  if (px < t.minX - 0.05 || px > t.maxX + 0.05 || pz < t.minZ - 0.05 || pz > t.maxZ + 0.05) {
    return null;
  }
  const v0x = t.cx - t.ax;
  const v0z = t.cz - t.az;
  const v1x = t.bx - t.ax;
  const v1z = t.bz - t.az;
  const v2x = px - t.ax;
  const v2z = pz - t.az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-7) return null;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  if (u >= -0.008 && v >= -0.008 && u + v <= 1.016) {
    const w = 1 - u - v;
    return w * t.ay + v * t.by + u * t.cy;
  }
  return null;
}

function closestPointOnSeg2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { cx: number; cz: number; distSq: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return { cx: ax, cz: az, distSq: dx * dx + dz * dz };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return { cx, cz, distSq: dx * dx + dz * dz };
}

function estimateFallbackGroundY(x: number, z: number): number {
  if (z >= -340) return -0.14;
  if (z <= -555) {
    if (z >= -675 && z <= -575 && x >= -24 && x <= 14) return -9.75;
    return -10.02;
  }
  const t = THREE.MathUtils.clamp((-340 - z) / (-340 - -555), 0, 1);
  return THREE.MathUtils.lerp(-0.14, -10.02, t);
}

export async function buildLondonCityWorld(
  scene: THREE.Scene,
  glowTexture: THREE.Texture,
  initialAnisotropy = 8,
  lightweight = false,
  onProgress?: (pct: number, stageAr: string) => void
): Promise<LondonCityWorld> {
  const trackedDisposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    trackedDisposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  root.name = 'LondonRealWorld';
  scene.add(root);

  const solids: Record<string, BuildingCollider[]> = {};
  const addSolidCollider = (b: BuildingCollider) => {
    const x0 = Math.floor((b.x - b.hw) / 80);
    const x1 = Math.floor((b.x + b.hw) / 80);
    const z0 = Math.floor((b.z - b.hd) / 80);
    const z1 = Math.floor((b.z + b.hd) / 80);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        if (!solids[key]) solids[key] = [];
        solids[key].push(b);
      }
    }
  };

  const managedTextures: THREE.Texture[] = [];
  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  const streetMaterials: THREE.MeshStandardMaterial[] = [];
  const advertMaterials: THREE.MeshStandardMaterial[] = [];

  const groundGrid = new Map<string, GroundTri[]>();
  const wallGrid = new Map<string, WallSeg[]>();

  const registerGroundTri = (t: GroundTri) => {
    const x0 = Math.floor(t.minX / GROUND_CELL);
    const x1 = Math.floor(t.maxX / GROUND_CELL);
    const z0 = Math.floor(t.minZ / GROUND_CELL);
    const z1 = Math.floor(t.maxZ / GROUND_CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const key = `${gx},${gz}`;
        let list = groundGrid.get(key);
        if (!list) groundGrid.set(key, (list = []));
        list.push(t);
      }
    }
  };

  const registerWallSeg = (seg: WallSeg) => {
    const minX = Math.min(seg.ax, seg.bx);
    const maxX = Math.max(seg.ax, seg.bx);
    const minZ = Math.min(seg.az, seg.bz);
    const maxZ = Math.max(seg.az, seg.bz);
    const x0 = Math.floor(minX / WALL_CELL);
    const x1 = Math.floor(maxX / WALL_CELL);
    const z0 = Math.floor(minZ / WALL_CELL);
    const z1 = Math.floor(maxZ / WALL_CELL);
    for (let wx = x0; wx <= x1; wx++) {
      for (let wz = z0; wz <= z1; wz++) {
        const key = `${wx},${wz}`;
        let list = wallGrid.get(key);
        if (!list) wallGrid.set(key, (list = []));
        list.push(seg);
      }
    }
  };

  onProgress?.(40, 'جاري تحميل مجسمات مدينة لندن الواقعية...');
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/london_city.glb`);
  onProgress?.(50, 'جاري تحسين الإضاءة والمجسمات والطرق في لندن...');

  gltf.scene.updateMatrixWorld(true);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const name = mesh.name || '';
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matNames = mats.map((m) => m?.name || '').join(' ');
    const fullTag = `${name} ${matNames}`;

    const isLightmap = /Lightmap/i.test(fullTag);
    const isInvisibleHelper = /CollisionTraffic|InvisibleWall/i.test(fullTag);
    const isStaticSea = /WorldCitySea/i.test(fullTag);
    const isStreet = /WorldCityStreet/i.test(fullTag);
    const isBridge = /BridgeAndTunnel/i.test(fullTag);
    const isBuilding = /WorldCityBuildings/i.test(fullTag);
    const isMisc = /WorldCityMisc/i.test(fullTag);
    const isAdvert = /Advertisements/i.test(fullTag);
    const isDecal = /Crosses|Parking|Transparent/i.test(fullTag);

    // Lightmap meshes inside london_city.glb ship with baseColor alpha=0; hide them cleanly.
    if (isLightmap || isInvisibleHelper || isStaticSea) {
      mesh.visible = false;
    }

    // Extract clean collision & drivable road geometry while stripping outlier calibration tris
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom?.attributes?.position;
    if (posAttr && (isStreet || isBridge || isBuilding || isInvisibleHelper || isMisc)) {
      const idxAttr = geom.index;
      const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
      const mw = mesh.matrixWorld;

      const collectGround = isStreet || isBridge;
      const collectWalls = isBuilding || isInvisibleHelper || isBridge || isMisc;

      for (let ti = 0; ti < triCount; ti++) {
        const i0 = idxAttr ? idxAttr.getX(ti * 3) : ti * 3;
        const i1 = idxAttr ? idxAttr.getX(ti * 3 + 1) : ti * 3 + 1;
        const i2 = idxAttr ? idxAttr.getX(ti * 3 + 2) : ti * 3 + 2;

        vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mw);
        if (isOutlierVertex(vA.x, vA.y, vA.z)) continue;
        vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mw);
        if (isOutlierVertex(vB.x, vB.y, vB.z)) continue;
        vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mw);
        if (isOutlierVertex(vC.x, vC.y, vC.z)) continue;

        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        nrm.crossVectors(e1, e2);
        const area2 = nrm.length();
        if (area2 < 1e-5) continue;
        nrm.divideScalar(area2);

        // Drivable ground triangles: upward-facing & above Thames water channel
        if (collectGround && nrm.y >= 0.5) {
          const minY = Math.min(vA.y, vB.y, vC.y);
          const maxY = Math.max(vA.y, vB.y, vC.y);
          if (maxY > -15.5) {
            registerGroundTri({
              ax: vA.x,
              ay: vA.y,
              az: vA.z,
              bx: vB.x,
              by: vB.y,
              bz: vB.z,
              cx: vC.x,
              cy: vC.y,
              cz: vC.z,
              minX: Math.min(vA.x, vB.x, vC.x),
              maxX: Math.max(vA.x, vB.x, vC.x),
              minZ: Math.min(vA.z, vB.z, vC.z),
              maxZ: Math.max(vA.z, vB.z, vC.z),
              minY,
              maxY,
            });
          }
        }

        // Wall / building / bridge-railing segments
        if (collectWalls && Math.abs(nrm.y) < 0.55) {
          const minY = Math.min(vA.y, vB.y, vC.y);
          const maxY = Math.max(vA.y, vB.y, vC.y);
          if (maxY - minY >= 0.35 && maxY > -14.5 && minY < 12) {
            // Project longest horizontal footprint edge onto XZ
            const dAB = Math.hypot(vB.x - vA.x, vB.z - vA.z);
            const dBC = Math.hypot(vC.x - vB.x, vC.z - vB.z);
            const dCA = Math.hypot(vA.x - vC.x, vA.z - vC.z);
            let ax = vA.x;
            let az = vA.z;
            let bx = vB.x;
            let bz = vB.z;
            if (dBC >= dAB && dBC >= dCA) {
              ax = vB.x;
              az = vB.z;
              bx = vC.x;
              bz = vC.z;
            } else if (dCA >= dAB && dCA >= dBC) {
              ax = vC.x;
              az = vC.z;
              bx = vA.x;
              bz = vA.z;
            }
            if (Math.hypot(bx - ax, bz - az) >= 0.25) {
              registerWallSeg({ ax, az, bx, bz, minY, maxY });
            }
          }
        }
      }
    }

    if (mesh.visible) {
      mesh.castShadow = !lightweight && (isBuilding || isBridge);
      mesh.receiveShadow = !lightweight && (isStreet || isBridge || isBuilding || isDecal);
      if (geom) {
        geom.computeBoundingSphere();
        track(geom);
      }

      for (const m of mats) {
        if (!m) continue;
        track(m);
        const std = m as THREE.MeshStandardMaterial;
        const configureTex = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
          if (!tex) return;
          if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = initialAnisotropy;
          tex.needsUpdate = true;
          managedTextures.push(tex);
          track(tex);
        };
        configureTex(std.map, true);
        configureTex(std.normalMap, false);
        configureTex(std.roughnessMap, false);
        configureTex(std.emissiveMap, true);

        if (isStreet && std.isMeshStandardMaterial) {
          // GLB exported WorldCityStreet1 with roughnessFactor=0; start dry asphalt & reflect in rain
          std.roughness = 0.82;
          std.metalness = 0.08;
          std.envMapIntensity = 0.48;
          std.color.copy(STREET_COLOR_DRY);
          std.needsUpdate = true;
          streetMaterials.push(std);
        } else if (isBuilding && std.isMeshStandardMaterial) {
          std.roughness = Math.max(0.65, std.roughness || 0.82);
          std.envMapIntensity = 0.72;
          if (std.map) {
            std.emissiveMap = std.map;
            std.emissive.setHex(0xffd28a);
            std.emissiveIntensity = 0.0;
          }
          std.needsUpdate = true;
          buildingMaterials.push(std);
        } else if (isAdvert && std.isMeshStandardMaterial) {
          if (std.map) {
            std.emissiveMap = std.map;
            std.emissive.setHex(0xffffff);
            std.emissiveIntensity = 0.35;
          }
          std.needsUpdate = true;
          advertMaterials.push(std);
        } else if (isBridge && std.isMeshStandardMaterial) {
          std.roughness = Math.max(0.6, std.roughness || 0.78);
          std.envMapIntensity = 0.55;
          std.needsUpdate = true;
        } else if (isDecal && std.isMeshStandardMaterial) {
          std.alphaTest = 0.06;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.polygonOffsetUnits = -1;
          std.needsUpdate = true;
        }
      }
    } else if (geom) {
      track(geom);
      for (const m of mats) if (m) track(m);
    }
  });

  root.add(gltf.scene);

  // ------------------------------------------------------------------
  // 1. Realistic Animated River Thames Water + Outer Horizon Water & Ground Skirt
  // ------------------------------------------------------------------
  const waveTex = track(new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}sea/waves.png`));
  waveTex.wrapS = THREE.RepeatWrapping;
  waveTex.wrapT = THREE.RepeatWrapping;
  waveTex.repeat.set(64, 4);
  waveTex.anisotropy = initialAnisotropy;
  managedTextures.push(waveTex);

  const thamesMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x0f3b4d),
      roughness: 0.14,
      metalness: 0.68,
      normalMap: waveTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
      envMapIntensity: 1.55,
    })
  );
  const thamesGeo = track(new THREE.PlaneGeometry(6400, 102, 1, 1));
  thamesGeo.rotateX(-Math.PI / 2);
  const thamesMesh = new THREE.Mesh(thamesGeo, thamesMat);
  thamesMesh.position.set(0, -19.82, -626);
  thamesMesh.receiveShadow = !lightweight;
  root.add(thamesMesh);

  // Distant London Greater Metro Horizon Ground Skirt (prevents void beyond city edges)
  const skirtMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262d36,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.25,
    })
  );
  const addSkirtSlab = (x: number, y: number, z: number, w: number, d: number) => {
    const g = track(new THREE.PlaneGeometry(w, d));
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, skirtMat);
    m.position.set(x, y, z);
    root.add(m);
  };
  // North bank outer metro horizon (Z < -1120 or outside East/West north of Thames)
  addSkirtSlab(0, -10.35, -2160, 6400, 2120);
  addSkirtSlab(-1820, -10.35, -830, 2800, 520);
  addSkirtSlab(1780, -10.35, -830, 2800, 520);
  // South bank outer metro horizon
  addSkirtSlab(0, -0.45, 1180, 6400, 2100);
  addSkirtSlab(-1820, -4.5, -220, 2800, 710);
  addSkirtSlab(1780, -4.5, -220, 2800, 710);

  // ------------------------------------------------------------------
  // 2. Ground Height & Collision Functions
  // ------------------------------------------------------------------
  const sampleGroundY = (x: number, z: number, curY: number, snapToLowestRoad = false): number => {
    const gx = Math.floor(x / GROUND_CELL);
    const gz = Math.floor(z / GROUND_CELL);
    const tris = groundGrid.get(`${gx},${gz}`);
    if (!tris || tris.length === 0) {
      return estimateFallbackGroundY(x, z);
    }

    let bestBelow = -Infinity;
    let lowestValid = Infinity;
    for (let i = 0; i < tris.length; i++) {
      const hitY = pointInTriBaryY(x, z, tris[i]);
      if (hitY === null || hitY < -15.5) continue;
      if (hitY < lowestValid) lowestValid = hitY;
      if (hitY <= curY + 2.35 && hitY > bestBelow) {
        bestBelow = hitY;
      }
    }

    if (snapToLowestRoad && lowestValid < Infinity) {
      return lowestValid;
    }
    if (bestBelow > -Infinity) {
      return bestBelow;
    }
    if (lowestValid < Infinity && lowestValid - curY < 4.5) {
      return lowestValid;
    }
    return estimateFallbackGroundY(x, z);
  };

  const isOverRoadOrDeck = (x: number, z: number, curY: number): boolean => {
    const gx = Math.floor(x / GROUND_CELL);
    const gz = Math.floor(z / GROUND_CELL);
    const tris = groundGrid.get(`${gx},${gz}`);
    if (!tris) return false;
    for (let i = 0; i < tris.length; i++) {
      const hitY = pointInTriBaryY(x, z, tris[i]);
      if (hitY !== null && Math.abs(hitY - curY) < 2.6) return true;
    }
    return false;
  };

  const getOverheadDeckY = (x: number, z: number, curY: number): number => {
    const gx = Math.floor(x / GROUND_CELL);
    const gz = Math.floor(z / GROUND_CELL);
    const tris = groundGrid.get(`${gx},${gz}`);
    if (!tris) return 0;
    let minAbove = Infinity;
    for (let i = 0; i < tris.length; i++) {
      const hitY = pointInTriBaryY(x, z, tris[i]);
      if (hitY !== null && hitY > curY + 3.2 && hitY < minAbove) {
        minAbove = hitY;
      }
    }
    return minAbove < Infinity ? minAbove : 0;
  };

  const seenSegs = new Set<WallSeg>();
  const resolveCarCollision = (
    pxInit: number,
    pzInit: number,
    y: number,
    halfW: number,
    halfL: number,
    heading: number,
    vxInit: number,
    vzInit: number
  ): LondonCollisionResult => {
    let px = pxInit;
    let pz = pzInit;
    let vx = vxInit;
    let vz = vzInit;
    let hit = false;
    let maxImpactMag = 0;
    let maxSlideSpeed = 0;
    let contactX = px;
    let contactZ = pz;

    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const sphereR = Math.max(0.75, halfW * 0.92);
    const offsets = [-halfL * 0.56, 0, halfL * 0.56];

    const cx0 = Math.floor(px / WALL_CELL);
    const cz0 = Math.floor(pz / WALL_CELL);
    seenSegs.clear();
    const nearby: WallSeg[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = wallGrid.get(`${cx0 + dx},${cz0 + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (seenSegs.has(s)) continue;
          seenSegs.add(s);
          if (s.maxY > y + 0.42 && s.minY < y + 2.15) {
            nearby.push(s);
          }
        }
      }
    }

    if (nearby.length === 0) {
      return { px, pz, vx, vz, hit: false, impactMag: 0, slideSpeed: 0, contactX, contactZ };
    }

    const rSq = sphereR * sphereR;
    for (let iter = 0; iter < 2; iter++) {
      for (let oi = 0; oi < 3; oi++) {
        const off = offsets[oi];
        const sx = px + fx * off;
        const sz = pz + fz * off;

        for (let si = 0; si < nearby.length; si++) {
          const s = nearby[si];
          const res = closestPointOnSeg2D(sx, sz, s.ax, s.az, s.bx, s.bz);
          if (res.distSq >= rSq) continue;

          const dist = Math.sqrt(res.distSq);
          let nx = 0;
          let nz = 0;
          if (dist > 1e-4) {
            nx = (sx - res.cx) / dist;
            nz = (sz - res.cz) / dist;
          } else {
            const dxSeg = s.bx - s.ax;
            const dzSeg = s.bz - s.az;
            const lSeg = Math.max(1e-4, Math.hypot(dxSeg, dzSeg));
            nx = -dzSeg / lSeg;
            nz = dxSeg / lSeg;
            if ((px - res.cx) * nx + (pz - res.cz) * nz < 0) {
              nx = -nx;
              nz = -nz;
            }
          }

          const pen = sphereR - dist;
          px += nx * pen;
          pz += nz * pen;
          hit = true;
          contactX = res.cx;
          contactZ = res.cz;

          const vn = vx * nx + vz * nz;
          if (vn < 0) {
            const tx = -nz;
            const tz = nx;
            const vt = vx * tx + vz * tz;
            const impactMag = Math.abs(vn);
            const restitution = impactMag < 6 ? 0.08 : 0.24;
            const slideFriction = Math.max(0.58, 1 - Math.min(0.4, impactMag * 0.013));
            vx = nx * (-vn * restitution) + tx * (vt * slideFriction);
            vz = nz * (-vn * restitution) + tz * (vt * slideFriction);
            if (impactMag > maxImpactMag) maxImpactMag = impactMag;
            if (Math.abs(vt) > maxSlideSpeed) maxSlideSpeed = Math.abs(vt);
          }
        }
      }
    }

    return {
      px,
      pz,
      vx,
      vz,
      hit,
      impactMag: maxImpactMag,
      slideSpeed: maxSlideSpeed,
      contactX,
      contactZ,
    };
  };

  // ------------------------------------------------------------------
  // 3. London Fuel Stations, Police Speed Radars, Speed Bumps & Challenge Gates
  // ------------------------------------------------------------------
  const fuelTemplate = createFuelStationTemplate({
    anisotropy: initialAnisotropy,
    lightweight,
    track,
    merge: mergeGeosSimple,
  });

  const fuelConfigs: { x: number; z: number; yaw: number; nameAr: string }[] = [
    { x: -75, z: 54, yaw: Math.PI / 2, nameAr: 'محطة وقود ووترلو — جنوب لندن' },
    { x: -322, z: -830, yaw: Math.PI, nameAr: 'محطة وقود مايفير — بارك لين' },
    { x: 185, z: -982, yaw: -Math.PI / 2, nameAr: 'محطة وقود كناري وورف' },
    { x: 118, z: -455, yaw: 0, nameAr: 'محطة وقود ساوث بانك' },
  ];

  const fuelStations: FuelStationZone[] = [];
  for (const fc of fuelConfigs) {
    const st = fuelTemplate.clone();
    const gy = sampleGroundY(fc.x, fc.z, fc.z < -540 ? -10 : 0, true);
    st.position.set(fc.x, gy - 0.08, fc.z);
    st.rotation.y = fc.yaw;
    root.add(st);

    const cosY = Math.cos(fc.yaw);
    const sinY = Math.sin(fc.yaw);
    const bayWorldX = fc.x + -8.5 * cosY;
    const bayWorldZ = fc.z + 8.5 * sinY;
    fuelStations.push({
      x: bayWorldX,
      z: bayWorldZ,
      radius: 14,
      nameAr: fc.nameAr,
    });

    // Fuel island pump colliders in world space
    for (const [ix, iz, hw, hl] of FUEL_ISLANDS) {
      const wx = fc.x + ix * cosY + iz * sinY;
      const wz = fc.z - ix * sinY + iz * cosY;
      addSolidCollider({
        x: wx,
        z: wz,
        hw: Math.max(hw, hl) + 0.5,
        hd: Math.max(hw, hl) + 0.5,
        h: 4,
        obb: { hw, hl, heading: fc.yaw },
      });
    }
  }

  const checkpoints: CheckpointZone[] = [
    { x: -5, z: -625, nameAr: 'رادار جسر وستمنستر', speedLimit: 85 },
    { x: -100, z: -700, nameAr: 'رادار فيكتوريا إمبانكمنت', speedLimit: 95 },
    { x: -100, z: -860, nameAr: 'رادار بيكاديلي وسوهو', speedLimit: 80 },
    { x: 95, z: -960, nameAr: 'رادار كناري وورف', speedLimit: 115 },
    { x: -290, z: -830, nameAr: 'رادار مايفير — بارك لين', speedLimit: 100 },
    { x: -5, z: -430, nameAr: 'رادار ساوث بانك', speedLimit: 95 },
  ];

  // Physical Roadside Speed Camera Poles
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.75 }));
  const camBoxMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 }));
  const flashMat = track(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const poleGeo = track(new THREE.CylinderGeometry(0.14, 0.18, 5.2, 8));
  const boxGeo = track(new THREE.BoxGeometry(0.75, 0.95, 0.55));
  const lensGeo = track(new THREE.SphereGeometry(0.18, 8, 6));

  for (const cp of checkpoints) {
    const gx = cp.x + 11.5;
    const gy = sampleGroundY(gx, cp.z, cp.z < -540 ? -10 : 0, true);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(gx, gy + 2.6, cp.z);
    const camBox = new THREE.Mesh(boxGeo, camBoxMat);
    camBox.position.set(gx, gy + 5.1, cp.z);
    const lens = new THREE.Mesh(lensGeo, flashMat);
    lens.position.set(gx - 0.38, gy + 5.1, cp.z);
    root.add(pole, camBox, lens);
  }

  const speedBumps: SpeedBumpZone[] = [
    { x: -5, z: -120, radius: 7.5 },
    { x: -100, z: -780, radius: 7.5 },
    { x: -115, z: -485, radius: 7.5 },
    { x: 95, z: -780, radius: 7.5 },
  ];

  const bumpMat = track(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65 }));
  const bumpGeo = track(new THREE.BoxGeometry(12, 0.14, 0.85));
  for (const sb of speedBumps) {
    const gy = sampleGroundY(sb.x, sb.z, sb.z < -540 ? -10 : 0, true);
    const bm = new THREE.Mesh(bumpGeo, bumpMat);
    bm.position.set(sb.x, gy + 0.04, sb.z);
    root.add(bm);
  }

  const challengeGates: ChallengeGateZone[] = [
    { id: 'lon_speed_bridge', x: -5, z: -655, kind: 'speed', labelAr: 'تحدي سرعة وستمنستر', targetVal: 145 },
    { id: 'lon_drift_waterloo', x: -85, z: 35, kind: 'drift', labelAr: 'تحدي دريفت ووترلو', targetVal: 0 },
    { id: 'lon_speed_canary', x: 60, z: -960, kind: 'speed', labelAr: 'تحدي سرعة كناري وورف', targetVal: 175 },
    { id: 'lon_drift_embank', x: -195, z: -700, kind: 'drift', labelAr: 'تحدي دريفت التايمز', targetVal: 0 },
  ];

  // Warm London Streetlight Halos along roads at night
  const lampPoints: THREE.Vector3[] = [];
  for (const road of LONDON_ROADS) {
    const len = Math.hypot(road.x2 - road.x1, road.z2 - road.z1);
    const step = 46;
    const count = Math.max(2, Math.floor(len / step));
    const ux = (road.x2 - road.x1) / Math.max(1, len);
    const uz = (road.z2 - road.z1) / Math.max(1, len);
    const rx = -uz;
    const rz = ux;
    const sideOffset = Math.min(11, road.width * 0.48);
    for (let i = 1; i < count; i++) {
      const s = (i / count) * len;
      const side = i % 2 === 0 ? 1 : -1;
      const lx = road.x1 + ux * s + rx * sideOffset * side;
      const lz = road.z1 + uz * s + rz * sideOffset * side;
      const ly = sampleGroundY(lx, lz, lz < -540 ? -10 : 0, true);
      lampPoints.push(new THREE.Vector3(lx, ly + 6.4, lz));
    }
  }
  const lampGeo = track(new THREE.BufferGeometry().setFromPoints(lampPoints));
  const lampMat = track(
    new THREE.PointsMaterial({
      map: glowTexture,
      color: 0xffc66e,
      size: 10.5,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  const lampCloud = new THREE.Points(lampGeo, lampMat);
  lampCloud.frustumCulled = false;
  root.add(lampCloud);

  // Night vs Day lighting cache
  let lastNight = -1;
  let lastWet = -1;

  return {
    isLondon: true,
    solids,
    fuelStations,
    checkpoints,
    speedBumps,
    challengeGates,
    sampleGroundY,
    isOverRoadOrDeck,
    getOverheadDeckY,
    resolveCarCollision,
    update(dt, now, _reflectionStrength, _camX, _camZ, roadWetness = 0) {
      // Animate River Thames gentle ripples
      waveTex.offset.x = (now * 0.018) % 1;
      waveTex.offset.y = (now * 0.011) % 1;

      const wet = THREE.MathUtils.clamp(roadWetness, 0, 1);
      if (Math.abs(wet - lastWet) > 0.01) {
        lastWet = wet;
        for (let i = 0; i < streetMaterials.length; i++) {
          const m = streetMaterials[i];
          m.roughness = THREE.MathUtils.lerp(0.84, 0.18, wet);
          m.envMapIntensity = THREE.MathUtils.lerp(0.45, 1.55, wet);
          m.color.copy(STREET_COLOR_DRY).lerp(STREET_COLOR_WET, wet * 0.85);
        }
        thamesMat.roughness = THREE.MathUtils.lerp(0.16, 0.08, wet);
      }
      void dt;
    },
    checkLampHit(_px, _pz, _sv, vx, vz) {
      return { vx, vz, hit: false };
    },
    setDayNightState(nightBlend, goldenBlend) {
      const nb = THREE.MathUtils.clamp(nightBlend, 0, 1);
      const gb = THREE.MathUtils.clamp(goldenBlend, 0, 1);
      if (Math.abs(nb - lastNight) < 0.005 && lastNight >= 0) return;
      lastNight = nb;

      lampMat.opacity = Math.min(0.82, nb * 0.78 + gb * 0.24);
      lampCloud.visible = lampMat.opacity > 0.03;

      for (let i = 0; i < buildingMaterials.length; i++) {
        buildingMaterials[i].emissiveIntensity = nb * 0.28 + gb * 0.06;
      }
      for (let i = 0; i < advertMaterials.length; i++) {
        advertMaterials[i].emissiveIntensity = 0.32 + nb * 1.15 + gb * 0.35;
      }
      thamesMat.color.setRGB(
        THREE.MathUtils.lerp(0.06, 0.02, nb),
        THREE.MathUtils.lerp(0.24, 0.07, nb),
        THREE.MathUtils.lerp(0.30, 0.12, nb)
      );
    },
    setDrawDistance(mode) {
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o !== thamesMesh) {
          o.receiveShadow = !lightweight && mode !== 'short';
        }
      });
    },
    setTextureAnisotropy(aniso) {
      const clamped = Math.max(1, Math.min(16, aniso));
      for (let i = 0; i < managedTextures.length; i++) {
        const t = managedTextures[i];
        if (t.anisotropy !== clamped) {
          t.anisotropy = clamped;
          t.needsUpdate = true;
        }
      }
    },
    dispose() {
      scene.remove(root);
      for (let i = 0; i < trackedDisposables.length; i++) {
        trackedDisposables[i].dispose();
      }
    },
  };
}

export { LONDON_MIN_X, LONDON_MAX_X, LONDON_MIN_Z, LONDON_MAX_Z };
