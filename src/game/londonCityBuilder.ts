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
import { makeCanvasTex } from './textures';
import {
  LONDON_MAX_X,
  LONDON_MAX_Z,
  LONDON_MIN_X,
  LONDON_MIN_Z,
  LONDON_OFFSET_X,
  LONDON_OFFSET_Z,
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
  const lx = x - LONDON_OFFSET_X;
  const lz = z - LONDON_OFFSET_Z;
  return Math.abs(lx) > 480 || Math.abs(y) > 345 || lz > 180 || lz < -1230;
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
  // Canary Wharf East Ascending Connector Ramp (X: -5940 -> -5680, Z: -2310)
  if (x >= -5945 && x <= -5675 && Math.abs(z - -2310) <= 24) {
    const t = THREE.MathUtils.clamp((x - -5940) / (-5680 - -5940), 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return THREE.MathUtils.lerp(-10.02, 0.02, smooth);
  }
  // Waterloo East Transition Apron (X: -6110 -> -5680, Z: -1315)
  if (x >= -6110 && x <= -5680 && Math.abs(z - -1322) <= 46) {
    const t = THREE.MathUtils.clamp((x - -6105) / (-5680 - -6105), 0, 1);
    return THREE.MathUtils.lerp(-0.14, 0.02, t);
  }

  const lx = x - LONDON_OFFSET_X;
  const lz = z - LONDON_OFFSET_Z;
  if (lz >= -340) return -0.14;
  if (lz <= -555) {
    if (lz >= -675 && lz <= -575 && lx >= -24 && lx <= 14) return -9.75;
    return -10.02;
  }
  const t = THREE.MathUtils.clamp((-340 - lz) / (-340 - -555), 0, 1);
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

  gltf.scene.position.set(LONDON_OFFSET_X, 0, LONDON_OFFSET_Z);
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
    const isCrosses = /Crosses/i.test(fullTag);
    const isStaticSea = /WorldCitySea/i.test(fullTag);
    const isStreet = /WorldCityStreet/i.test(fullTag);
    const isBridge = /BridgeAndTunnel/i.test(fullTag);
    const isBuilding = /WorldCityBuildings/i.test(fullTag);
    const isMisc = /WorldCityMisc/i.test(fullTag);
    const isAdvert = /Advertisements/i.test(fullTag);
    const isDecal = /Parking|Transparent/i.test(fullTag);

    // Hide lightmap helpers, invisible boundary walls, static sea planes, and dead-end red barrier crosses
    if (isLightmap || isInvisibleHelper || isStaticSea || isCrosses) {
      mesh.visible = false;
    }

    // Extract clean collision & drivable road geometry while stripping outlier calibration tris & border walls
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom?.attributes?.position;
    if (posAttr && (isStreet || isBridge || isBuilding || isMisc)) {
      const idxAttr = geom.index;
      const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
      const mw = mesh.matrixWorld;

      const collectGround = isStreet || isBridge;
      const collectWalls = isBuilding || isBridge || isMisc;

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
              // Keep East exit gateways onto Egypt highways unobstructed from minor misc props
              const midLx = (ax + bx) * 0.5 - LONDON_OFFSET_X;
              const midLz = (az + bz) * 0.5 - LONDON_OFFSET_Z;
              const inWaterlooExit = midLx > 140 && Math.abs(midLz - 35) < 22;
              const inCanaryExit = midLx > 280 && Math.abs(midLz - -960) < 18;
              if (!(isMisc && (inWaterlooExit || inCanaryExit))) {
                registerWallSeg({ ax, az, bx, bz, minY, maxY });
              }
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
  const thamesGeo = track(new THREE.PlaneGeometry(3200, 102, 1, 1));
  thamesGeo.rotateX(-Math.PI / 2);
  const thamesMesh = new THREE.Mesh(thamesGeo, thamesMat);
  // Extends West and across London without encroaching into Egypt terrain (X >= -5700)
  thamesMesh.position.set(LONDON_OFFSET_X - 1050, -19.82, LONDON_OFFSET_Z - 626);
  thamesMesh.receiveShadow = !lightweight;
  root.add(thamesMesh);

  // Distant London Outer Horizon Ground Skirts (strictly West of X = -5700 so Egypt stays clean)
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
  // North bank outer metro horizon (X: -8600 .. -5700)
  addSkirtSlab(-7150, -10.35, LONDON_OFFSET_Z - 2160, 2900, 2120);
  addSkirtSlab(LONDON_OFFSET_X - 1820, -10.35, LONDON_OFFSET_Z - 830, 2800, 520);
  // South bank outer metro horizon (X: -8600 .. -5700)
  addSkirtSlab(-7150, -0.45, LONDON_OFFSET_Z + 1180, 2900, 2100);
  addSkirtSlab(LONDON_OFFSET_X - 1820, -4.5, LONDON_OFFSET_Z - 220, 2800, 710);
  // Subtle filler between London East edge (-5820) and Egypt terrain edge (-5700) on South Bank
  addSkirtSlab(-5760, -0.18, LONDON_OFFSET_Z - 110, 140, 820);

  // ------------------------------------------------------------------
  // 1B. Paved Connector Ramps & London-Egypt Border Gateway Arch
  // ------------------------------------------------------------------
  const connectorAsphaltMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x23272e,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.45,
    })
  );
  const connectorStripeMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  );
  const registerMeshGroundTris = (mesh: THREE.Mesh) => {
    mesh.updateMatrixWorld(true);
    const geom = mesh.geometry;
    const posAttr = geom.attributes.position;
    const idxAttr = geom.index;
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
    const mw = mesh.matrixWorld;
    for (let ti = 0; ti < triCount; ti++) {
      const i0 = idxAttr ? idxAttr.getX(ti * 3) : ti * 3;
      const i1 = idxAttr ? idxAttr.getX(ti * 3 + 1) : ti * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(ti * 3 + 2) : ti * 3 + 2;
      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mw);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mw);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mw);
      registerGroundTri({
        ax: vA.x, ay: vA.y, az: vA.z,
        bx: vB.x, by: vB.y, bz: vB.z,
        cx: vC.x, cy: vC.y, cz: vC.z,
        minX: Math.min(vA.x, vB.x, vC.x),
        maxX: Math.max(vA.x, vB.x, vC.x),
        minZ: Math.min(vA.z, vB.z, vC.z),
        maxZ: Math.max(vA.z, vB.z, vC.z),
        minY: Math.min(vA.y, vB.y, vC.y),
        maxY: Math.max(vA.y, vB.y, vC.y),
      });
    }
  };

  // Smooth paved ascending bridge-ramp from Canary Wharf East (X=-5940, Y=-10.02) up to Egypt Desert (X=-5680, Y=0.02)
  {
    const segs = 24;
    const width = 34;
    const xStart = -5942;
    const xEnd = -5678;
    const zCenter = -2310;
    const rampGeo = track(new THREE.PlaneGeometry(xEnd - xStart, width, segs, 2));
    rampGeo.rotateX(-Math.PI / 2);
    const rp = rampGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const wx = rp.getX(i) + (xStart + xEnd) * 0.5;
      const t = THREE.MathUtils.clamp((wx - xStart) / (xEnd - xStart), 0, 1);
      const smooth = t * t * (3 - 2 * t);
      rp.setY(i, THREE.MathUtils.lerp(-10.02, 0.04, smooth));
    }
    rampGeo.computeVertexNormals();
    const rampMesh = new THREE.Mesh(rampGeo, connectorAsphaltMat);
    rampMesh.position.set((xStart + xEnd) * 0.5, 0, zCenter);
    rampMesh.receiveShadow = !lightweight;
    root.add(rampMesh);
    registerMeshGroundTris(rampMesh);

    // Side kerbs along the Canary Wharf ramp
    const railMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.65 }));
    for (const sgn of [-1, 1]) {
      const curbGeo = track(new THREE.BoxGeometry(xEnd - xStart, 0.85, 0.65));
      const cp = curbGeo.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        const wx = cp.getX(i) + (xStart + xEnd) * 0.5;
        const t = THREE.MathUtils.clamp((wx - xStart) / (xEnd - xStart), 0, 1);
        const smooth = t * t * (3 - 2 * t);
        cp.setY(i, cp.getY(i) + THREE.MathUtils.lerp(-10.02, 0.04, smooth) + 0.42);
      }
      curbGeo.computeVertexNormals();
      const curb = new THREE.Mesh(curbGeo, railMat);
      curb.position.set((xStart + xEnd) * 0.5, 0, zCenter + sgn * (width * 0.5 + 0.4));
      root.add(curb);
    }
  }

  // Smooth Waterloo Plaza East paved apron connecting Waterloo (-6105) directly onto Egypt terrain (-5680)
  {
    const apronGeo = track(new THREE.PlaneGeometry(430, 44, 16, 2));
    apronGeo.rotateX(-Math.PI / 2);
    const ap = apronGeo.attributes.position;
    for (let i = 0; i < ap.count; i++) {
      const wx = ap.getX(i) - 5895;
      const t = THREE.MathUtils.clamp((wx - -6105) / (-5680 - -6105), 0, 1);
      ap.setY(i, THREE.MathUtils.lerp(-0.14, 0.03, t));
    }
    apronGeo.computeVertexNormals();
    const apronMesh = new THREE.Mesh(apronGeo, connectorAsphaltMat);
    apronMesh.position.set(-5895, 0, -1318);
    apronMesh.receiveShadow = !lightweight;
    root.add(apronMesh);
    registerMeshGroundTris(apronMesh);

    const dashGeo = track(new THREE.PlaneGeometry(14, 0.45));
    dashGeo.rotateX(-Math.PI / 2);
    for (let dx = -6080; dx <= -5710; dx += 28) {
      const dash = new THREE.Mesh(dashGeo, connectorStripeMat);
      const t = THREE.MathUtils.clamp((dx - -6105) / (-5680 - -6105), 0, 1);
      dash.position.set(dx, THREE.MathUtils.lerp(-0.12, 0.05, t), -1318);
      root.add(dash);
    }
  }

  // Grand London-Egypt Border Gateway Arch straddling the International Highway at X = -5760, Z = -1322
  {
    const gateX = -5760;
    const gateZ = -1322;
    const halfSpan = 24;
    const steelMat = track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.8 }));
    const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.85 }));
    const cyanGlowMat = track(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));

    const pillarGeo = track(new THREE.BoxGeometry(3.2, 13.5, 3.2));
    const accentGeo = track(new THREE.BoxGeometry(3.4, 1.0, 3.4));
    for (const sgn of [-1, 1]) {
      const pz = gateZ + sgn * halfSpan;
      const pMesh = new THREE.Mesh(pillarGeo, steelMat);
      pMesh.position.set(gateX, 6.7, pz);
      const cap = new THREE.Mesh(accentGeo, goldMat);
      cap.position.set(gateX, 12.8, pz);
      const strip = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 11.5, 0.4)), cyanGlowMat);
      strip.position.set(gateX, 6.2, pz - sgn * 1.65);
      root.add(pMesh, cap, strip);
      addSolidCollider({ x: gateX, z: pz, hw: 2.0, hd: 2.0, h: 14 });
    }

    const beam = new THREE.Mesh(track(new THREE.BoxGeometry(3.0, 2.4, halfSpan * 2 + 4)), steelMat);
    beam.position.set(gateX, 13.8, gateZ);
    root.add(beam);

    const signTex = track(
      makeCanvasTex(1024, 256, (c) => {
        const gr = c.createLinearGradient(0, 0, 1024, 0);
        gr.addColorStop(0, '#091526');
        gr.addColorStop(0.5, '#0f2744');
        gr.addColorStop(1, '#1e1b0b');
        c.fillStyle = gr;
        c.fillRect(0, 0, 1024, 256);
        c.strokeStyle = '#38bdf8';
        c.lineWidth = 8;
        c.strokeRect(10, 10, 1004, 236);
        c.fillStyle = '#38bdf8';
        c.font = 'bold 46px Cairo, sans-serif';
        c.textAlign = 'center';
        c.fillText('LONDON  ◄══════►  EGYPT', 512, 92);
        c.fillStyle = '#fbbf24';
        c.font = '900 54px Cairo, sans-serif';
        c.fillText('بوابة العبور الدولية · لندن — مصر', 512, 182);
      })
    );
    signTex.anisotropy = initialAnisotropy;
    const signMat = track(
      new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide })
    );
    const signBoard = new THREE.Mesh(track(new THREE.PlaneGeometry(34, 6.2)), signMat);
    signBoard.rotation.y = Math.PI / 2;
    signBoard.position.set(gateX + 1.6, 13.6, gateZ);
    const signBoardBack = new THREE.Mesh(track(new THREE.PlaneGeometry(34, 6.2)), signMat);
    signBoardBack.rotation.y = -Math.PI / 2;
    signBoardBack.position.set(gateX - 1.6, 13.6, gateZ);
    root.add(signBoard, signBoardBack);
  }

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
    { x: -75 + LONDON_OFFSET_X, z: 54 + LONDON_OFFSET_Z, yaw: Math.PI / 2, nameAr: 'محطة وقود ووترلو — جنوب لندن' },
    { x: -322 + LONDON_OFFSET_X, z: -830 + LONDON_OFFSET_Z, yaw: Math.PI, nameAr: 'محطة وقود مايفير — بارك لين' },
    { x: 185 + LONDON_OFFSET_X, z: -982 + LONDON_OFFSET_Z, yaw: -Math.PI / 2, nameAr: 'محطة وقود كناري وورف' },
    { x: 118 + LONDON_OFFSET_X, z: -455 + LONDON_OFFSET_Z, yaw: 0, nameAr: 'محطة وقود ساوث بانك' },
  ];

  const fuelStations: FuelStationZone[] = [];
  for (const fc of fuelConfigs) {
    const st = fuelTemplate.clone();
    const lz = fc.z - LONDON_OFFSET_Z;
    const gy = sampleGroundY(fc.x, fc.z, lz < -540 ? -10 : 0, true);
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
    { x: -5 + LONDON_OFFSET_X, z: -625 + LONDON_OFFSET_Z, nameAr: 'رادار جسر وستمنستر', speedLimit: 85 },
    { x: -100 + LONDON_OFFSET_X, z: -700 + LONDON_OFFSET_Z, nameAr: 'رادار فيكتوريا إمبانكمنت', speedLimit: 95 },
    { x: -100 + LONDON_OFFSET_X, z: -860 + LONDON_OFFSET_Z, nameAr: 'رادار بيكاديلي وسوهو', speedLimit: 80 },
    { x: 95 + LONDON_OFFSET_X, z: -960 + LONDON_OFFSET_Z, nameAr: 'رادار كناري وورف', speedLimit: 115 },
    { x: -290 + LONDON_OFFSET_X, z: -830 + LONDON_OFFSET_Z, nameAr: 'رادار مايفير — بارك لين', speedLimit: 100 },
    { x: -5 + LONDON_OFFSET_X, z: -430 + LONDON_OFFSET_Z, nameAr: 'رادار ساوث بانك', speedLimit: 95 },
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
    const lz = cp.z - LONDON_OFFSET_Z;
    const gy = sampleGroundY(gx, cp.z, lz < -540 ? -10 : 0, true);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(gx, gy + 2.6, cp.z);
    const camBox = new THREE.Mesh(boxGeo, camBoxMat);
    camBox.position.set(gx, gy + 5.1, cp.z);
    const lens = new THREE.Mesh(lensGeo, flashMat);
    lens.position.set(gx - 0.38, gy + 5.1, cp.z);
    root.add(pole, camBox, lens);
  }

  const speedBumps: SpeedBumpZone[] = [
    { x: -5 + LONDON_OFFSET_X, z: -120 + LONDON_OFFSET_Z, radius: 7.5 },
    { x: -100 + LONDON_OFFSET_X, z: -780 + LONDON_OFFSET_Z, radius: 7.5 },
    { x: -115 + LONDON_OFFSET_X, z: -485 + LONDON_OFFSET_Z, radius: 7.5 },
    { x: 95 + LONDON_OFFSET_X, z: -780 + LONDON_OFFSET_Z, radius: 7.5 },
  ];

  const bumpMat = track(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65 }));
  const bumpGeo = track(new THREE.BoxGeometry(12, 0.14, 0.85));
  for (const sb of speedBumps) {
    const lz = sb.z - LONDON_OFFSET_Z;
    const gy = sampleGroundY(sb.x, sb.z, lz < -540 ? -10 : 0, true);
    const bm = new THREE.Mesh(bumpGeo, bumpMat);
    bm.position.set(sb.x, gy + 0.04, sb.z);
    root.add(bm);
  }

  const challengeGates: ChallengeGateZone[] = [
    { id: 'lon_speed_bridge', x: -5 + LONDON_OFFSET_X, z: -655 + LONDON_OFFSET_Z, kind: 'speed', labelAr: 'تحدي سرعة وستمنستر', targetVal: 145 },
    { id: 'lon_drift_waterloo', x: -85 + LONDON_OFFSET_X, z: 35 + LONDON_OFFSET_Z, kind: 'drift', labelAr: 'تحدي دريفت ووترلو', targetVal: 0 },
    { id: 'lon_speed_canary', x: 60 + LONDON_OFFSET_X, z: -960 + LONDON_OFFSET_Z, kind: 'speed', labelAr: 'تحدي سرعة كناري وورف', targetVal: 175 },
    { id: 'lon_drift_embank', x: -195 + LONDON_OFFSET_X, z: -700 + LONDON_OFFSET_Z, kind: 'drift', labelAr: 'تحدي دريفت التايمز', targetVal: 0 },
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
      const ly = sampleGroundY(lx, lz, lz - LONDON_OFFSET_Z < -540 ? -10 : 0, true);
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
    update(dt, now, _reflectionStrength, camX, _camZ, roadWetness = 0) {
      // Hide London GLB completely when driving deep inside Egypt for max framerate
      root.visible = camX < -3500;
      if (!root.visible) return;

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
