import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addRoadGrain } from './detail';
import { buildGizaPlateau, getGizaPyramids, isInsideGizaPlateau } from './gizaPlateau';
import { buildEgyptianDistricts, type EgyptianDistrictWorld } from './egyptDistricts';
import { createModelSpot, updateModelSpots, type ModelSpot, type ModelName } from './worldModels';
import { buildCityPopulation } from './cityPopulation';
import { isInsideCity } from './cityLayout';

// Cached loader for the user's original road asset in their GitHub repository.
const repoRoadLoader = new GLTFLoader();
let repoRoadLoad: Promise<GLTF> | null = null;

function loadRepoRoad(): Promise<GLTF> {
  if (!repoRoadLoad) {
    repoRoadLoad = repoRoadLoader.loadAsync(
      'https://raw.githubusercontent.com/fares26482648-boop/-FaresF/main/assets/american_road.glb'
    );
    repoRoadLoad.catch(() => {
      repoRoadLoad = null;
    });
  }
  return repoRoadLoad;
}

function configureRepoRoadMaterial(
  sourceMat: THREE.MeshStandardMaterial,
  anisotropy: number,
  polygonOffsetFactor: number,
  polygonOffsetUnits: number,
  overrides?: { roughness?: number; metalness?: number; envMapIntensity?: number; normalScale?: number }
): THREE.MeshStandardMaterial {
  const mat = sourceMat.clone();
  mat.side = THREE.FrontSide;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = polygonOffsetFactor;
  mat.polygonOffsetUnits = polygonOffsetUnits;
  if (overrides?.roughness !== undefined) mat.roughness = overrides.roughness;
  if (overrides?.metalness !== undefined) mat.metalness = overrides.metalness;
  if (overrides?.envMapIntensity !== undefined) mat.envMapIntensity = overrides.envMapIntensity;
  if (overrides?.normalScale !== undefined && mat.normalMap) {
    mat.normalScale.set(overrides.normalScale, overrides.normalScale);
  }
  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
  for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
    if (map) {
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.generateMipmaps = true;
      map.minFilter = THREE.LinearMipmapLinearFilter;
      map.magFilter = THREE.LinearFilter;
      map.anisotropy = maxAniso;
      map.needsUpdate = true;
    }
  }
  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
  }
  return mat;
}

/**
 * Extracts a clean, line-free asphalt texture directly from the loaded GLB RoadLines albedo image
 * so roundabout junction discs blend seamlessly with the repo road asphalt.
 */
function extractCleanAsphaltMaterial(
  roadMat: THREE.MeshStandardMaterial,
  anisotropy: number
): { material: THREE.MeshStandardMaterial; ownTexture: THREE.CanvasTexture | null } {
  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));
  const fallback = new THREE.MeshStandardMaterial({
    color: 0x2c3037,
    roughness: 0.9,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  try {
    const img = roadMat.map?.image as CanvasImageSource | undefined;
    if (!img) return { material: fallback, ownTexture: null };

    const sampleW = 128;
    const sampleH = 128;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = sampleW;
    sampleCanvas.height = sampleH;
    const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return { material: fallback, ownTexture: null };
    sCtx.drawImage(img, 0, 0, sampleW, sampleH);
    const data = sCtx.getImageData(0, 0, sampleW, sampleH).data;

    let bestCol = Math.floor(sampleW * 0.3);
    let bestScore = Infinity;
    const minCol = Math.floor(sampleW * 0.14);
    const maxCol = Math.floor(sampleW * 0.86);

    for (let x = minCol; x < maxCol - 10; x++) {
      let lumSum = 0;
      let lumSq = 0;
      let satSum = 0;
      let n = 0;
      for (let y = 0; y < sampleH; y += 2) {
        for (let dx = 0; dx < 10; dx += 2) {
          const idx = (y * sampleW + (x + dx)) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          lumSum += lum;
          lumSq += lum * lum;
          satSum += sat;
          n++;
        }
      }
      const mean = lumSum / n;
      const variance = Math.max(0, lumSq / n - mean * mean);
      const score = mean * 0.7 + (satSum / n) * 4.0 + Math.sqrt(variance) * 3.5;
      if (score < bestScore) {
        bestScore = score;
        bestCol = x;
      }
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = 256;
    outCanvas.height = 256;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) return { material: fallback, ownTexture: null };

    const stripW = 12;
    const tileW = 32;
    for (let tx = 0; tx < 256; tx += tileW) {
      oCtx.save();
      if (((tx / tileW) | 0) % 2 === 1) {
        oCtx.translate(tx + tileW, 0);
        oCtx.scale(-1, 1);
        oCtx.drawImage(sampleCanvas, bestCol, 0, stripW, sampleH, 0, 0, tileW, 256);
      } else {
        oCtx.drawImage(sampleCanvas, bestCol, 0, stripW, sampleH, tx, 0, tileW, 256);
      }
      oCtx.restore();
    }

    const asphaltTex = new THREE.CanvasTexture(outCanvas);
    asphaltTex.colorSpace = THREE.SRGBColorSpace;
    asphaltTex.wrapS = THREE.RepeatWrapping;
    asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.generateMipmaps = true;
    asphaltTex.minFilter = THREE.LinearMipmapLinearFilter;
    asphaltTex.magFilter = THREE.LinearFilter;
    asphaltTex.anisotropy = maxAniso;
    asphaltTex.needsUpdate = true;

    fallback.dispose();
    const mat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    addRoadGrain(mat);
    return { material: mat, ownTexture: asphaltTex };
  } catch {
    return { material: fallback, ownTexture: null };
  }
}
import {
  createAsphaltTextures,
  createCurbPaintTexture,
  createGravelShoulderTextures,
  createGuardrailSteelTextures,
  createSoftGlowTexture,
  createVolumetricBeamTexture,
  createWeatheredConcreteTextures,
} from './textures';

// Huge open Egyptian-desert arena (24 km x 24 km playable area)
export const WORLD_MIN_X = -12000;
export const WORLD_MAX_X = 12000;
export const WORLD_MIN_Z = -12000;
export const WORLD_MAX_Z = 12000;

export const PLAY_MIN_X = -11960;
export const PLAY_MAX_X = 11960;
export const PLAY_MIN_Z = -11960;
export const PLAY_MAX_Z = 11960;

export type CityRoadTier = 'highway' | 'beltway' | 'avenue';

export interface CityRoadSegment {
  orientation: 'ns' | 'ew';
  coord: number; // x for 'ns', z for 'ew'
  min: number; // start z for 'ns', start x for 'ew'
  max: number; // end z for 'ns', end x for 'ew'
  width: number; // asphalt width in meters
  kind: 'express' | 'urban';
  tier: CityRoadTier;
  labelAr: string;
}

// Egypt-style wide multi-lane road layout (no buildings, only roads, lamps and desert):
// - Two grand central express highways, 23.9 km long each (52 m wide)
// - Outer Ring Road / الدائري (50 m wide, 18 km x 18 km loop)
// - Middle Ring Road / الدائري الأوسط (46 m wide, 10.8 km x 10.8 km loop)
// - Long urban boulevards (38 m wide, painted curbs, traffic signals, roundabout discs)
const RING_OUTER = 9000;
const RING_MID = 5400;
const HIGHWAY_HALF = 11950;

export const CITY_ROADS: CityRoadSegment[] = [
  {
    orientation: 'ns',
    coord: 0,
    min: -HIGHWAY_HALF,
    max: HIGHWAY_HALF,
    width: 52,
    kind: 'express',
    tier: 'highway',
    labelAr: 'المحور السريع المركزي (شمال - جنوب)',
  },
  {
    orientation: 'ew',
    coord: 0,
    min: -HIGHWAY_HALF,
    max: HIGHWAY_HALF,
    width: 52,
    kind: 'express',
    tier: 'highway',
    labelAr: 'المحور السريع المركزي (شرق - غرب)',
  },

  // Outer Ring Road (الدائري)
  { orientation: 'ns', coord: -RING_OUTER, min: -RING_OUTER, max: RING_OUTER, width: 50, kind: 'express', tier: 'beltway', labelAr: 'الطريق الدائري الغربي' },
  { orientation: 'ns', coord: RING_OUTER, min: -RING_OUTER, max: RING_OUTER, width: 50, kind: 'express', tier: 'beltway', labelAr: 'الطريق الدائري الشرقي' },
  { orientation: 'ew', coord: -RING_OUTER, min: -RING_OUTER, max: RING_OUTER, width: 50, kind: 'express', tier: 'beltway', labelAr: 'الطريق الدائري الشمالي' },
  { orientation: 'ew', coord: RING_OUTER, min: -RING_OUTER, max: RING_OUTER, width: 50, kind: 'express', tier: 'beltway', labelAr: 'الطريق الدائري الجنوبي' },

  // Middle Ring Road (الدائري الأوسط)
  { orientation: 'ns', coord: -RING_MID, min: -RING_MID, max: RING_MID, width: 46, kind: 'express', tier: 'beltway', labelAr: 'الدائري الأوسط الغربي' },
  { orientation: 'ns', coord: RING_MID, min: -RING_MID, max: RING_MID, width: 46, kind: 'express', tier: 'beltway', labelAr: 'الدائري الأوسط الشرقي' },
  { orientation: 'ew', coord: -RING_MID, min: -RING_MID, max: RING_MID, width: 46, kind: 'express', tier: 'beltway', labelAr: 'الدائري الأوسط الشمالي' },
  { orientation: 'ew', coord: RING_MID, min: -RING_MID, max: RING_MID, width: 46, kind: 'express', tier: 'beltway', labelAr: 'الدائري الأوسط الجنوبي' },

  // Long north-south urban boulevards
  ...[-7200, -3600, -2400, -1600, -800, 800, 1600, 2400, 3600, 7200].map(
    (x): CityRoadSegment => ({
      orientation: 'ns',
      coord: x,
      min: -RING_OUTER,
      max: RING_OUTER,
      width: 38,
      kind: 'urban',
      tier: 'avenue',
      labelAr: 'شارع المدينة الرئيسي',
    })
  ),

  // Long east-west urban boulevards
  ...[-7200, -3600, -2400, -1600, -800, 800, 1600, 2400, 3600, 7200].map(
    (z): CityRoadSegment => ({
      orientation: 'ew',
      coord: z,
      min: -RING_OUTER,
      max: RING_OUTER,
      width: 38,
      kind: 'urban',
      tier: 'avenue',
      labelAr: 'شارع المدينة الرئيسي',
    })
  ),
];

interface RoadJunction {
  x: number;
  z: number;
  r: number;
}

const CITY_JUNCTIONS: RoadJunction[] = (() => {
  const ns = CITY_ROADS.filter((r) => r.orientation === 'ns');
  const ew = CITY_ROADS.filter((r) => r.orientation === 'ew');
  const map = new Map<string, RoadJunction>();
  for (const a of ns) {
    for (const b of ew) {
      if (b.min <= a.coord && a.coord <= b.max && a.min <= b.coord && b.coord <= a.max) {
        const key = `${a.coord},${b.coord}`;
        const maxW = Math.max(a.width, b.width);
        map.set(key, { x: a.coord, z: b.coord, r: maxW * 0.76 });
      }
    }
  }
  return Array.from(map.values());
})();

function isNearJunction(x: number, z: number, extraMargin: number): boolean {
  for (let i = 0; i < CITY_JUNCTIONS.length; i++) {
    const j = CITY_JUNCTIONS[i];
    const limit = j.r + extraMargin;
    const dx = x - j.x;
    const dz = z - j.z;
    if (dx * dx + dz * dz < limit * limit) return true;
  }
  return false;
}

type GeoEntry = [THREE.BufferGeometry, THREE.Matrix4];

function mat4(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
  return m;
}

/**
 * Merges heterogeneous geometries (indexed or non-indexed) safely by baking transforms
 * and normalizing to non-indexed [position, normal, uv] attribute layouts.
 */
function mergeGeoList(entries: GeoEntry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  for (const [raw, matrix] of entries) {
    const cloned = raw.index ? raw.toNonIndexed() : raw.clone();
    cloned.applyMatrix4(matrix);
    if (!cloned.getAttribute('normal')) cloned.computeVertexNormals();
    if (!cloned.getAttribute('uv')) {
      const count = cloned.getAttribute('position').count;
      cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Keep strictly [position, normal, uv] so mergeGeometries never fails
    for (const key of Object.keys(cloned.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        cloned.deleteAttribute(key);
      }
    }
    prepared.push(cloned);
    raw.dispose();
  }
  const merged = mergeGeometries(prepared, false);
  prepared.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('Failed to merge road geometries');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export interface SolidBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  obb?: { hw: number; hl: number; heading: number };
}

export interface FuelStationZone {
  x: number;
  z: number;
  radius: number;
  nameAr: string;
}

export interface CheckpointZone {
  id: string;
  x: number;
  z: number;
  speedLimit: number;
  nameAr: string;
}

export interface SpeedBumpZone {
  x: number;
  z: number;
  radius: number;
  ux: number;
  uz: number;
  halfW: number;
  halfL: number;
}

export interface ChallengeGateZone {
  id: string;
  x: number;
  z: number;
  kind: 'speed' | 'drift';
  targetVal: number;
  labelAr: string;
}

export interface CityWorld {
  fuelStations: FuelStationZone[];
  checkpoints: CheckpointZone[];
  solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[];
  challengeGates: ChallengeGateZone[];
  checkLampHit: (
    px: number,
    pz: number,
    speedMs: number,
    vx: number,
    vz: number,
    onCrash?: (strength: number) => void
  ) => { hit: boolean; vx: number; vz: number };
  setDrawDistance: (dist: string | number) => void;
  setDayNightState: (nightBlend: number, goldenBlend: number) => void;
  setTextureAnisotropy: (anisotropy: number) => void;
  update: (
    dt: number,
    now: number,
    reflectionStrength: number,
    px: number,
    pz: number,
    roadWetness?: number
  ) => void;
  dispose: () => void;
  /** Resolves when the road textures (american_road.glb) are applied. */
  ready: Promise<void>;
  /** Instantiates every lamp/signal model near a point right now (used before play starts). */
  prewarm: (px: number, pz: number) => void;
}

export function getLocationLabelAr(x: number, z: number, _y = 0): string {
  if (isInsideGizaPlateau(x, z)) return 'هضبة الأهرامات — الجيزة';
  for (const r of CITY_ROADS) {
    const hw = r.width * 0.5 + 5;
    if (r.orientation === 'ns') {
      if (Math.abs(x - r.coord) <= hw && z >= r.min && z <= r.max) return r.labelAr;
    } else {
      if (Math.abs(z - r.coord) <= hw && x >= r.min && x <= r.max) return r.labelAr;
    }
  }
  return 'أراضي المدينة المفتوحة';
}

export function getRoadElevationAt(_x: number, _z: number, _curY = 0): number {
  return 0;
}

export function getRoadSurfaceY(x: number, z: number): number {
  for (let i = 0; i < CITY_JUNCTIONS.length; i++) {
    const j = CITY_JUNCTIONS[i];
    const dx = x - j.x;
    const dz = z - j.z;
    if (dx * dx + dz * dz < j.r * j.r) return 0.145;
  }
  let onNs = false;
  let onEw = false;
  let bestSidewalkY = 0;
  let bestGrassY = 0;
  for (let i = 0; i < CITY_ROADS.length; i++) {
    const r = CITY_ROADS[i];
    const hw = r.width * 0.5;
    let d: number;
    if (r.orientation === 'ns') {
      const dz = z < r.min ? r.min - z : z > r.max ? z - r.max : 0;
      const dx = Math.max(0, Math.abs(x - r.coord) - hw);
      d = Math.hypot(dx, dz);
      if (d <= 0) onNs = true;
    } else {
      const dx = x < r.min ? r.min - x : x > r.max ? x - r.max : 0;
      const dz = Math.max(0, Math.abs(z - r.coord) - hw);
      d = Math.hypot(dx, dz);
      if (d <= 0) onEw = true;
    }
    if (d > 0) {
      const swW = r.width * 0.22 - 0.6;
      const gwW = swW + r.width * 0.3 - 0.6;
      if (d <= swW) {
        bestSidewalkY = Math.max(bestSidewalkY, r.orientation === 'ns' ? 0.072 : 0.08);
      } else if (d <= gwW) {
        bestGrassY = Math.max(bestGrassY, r.orientation === 'ns' ? 0.04 : 0.048);
      }
    }
  }
  if (onEw) return 0.122;
  if (onNs) return 0.11;
  if (bestSidewalkY > 0) return bestSidewalkY;
  if (bestGrassY > 0) return bestGrassY;
  return 0;
}

export function getMinRoadDistance(x: number, z: number): { dist: number } {
  let minD = Infinity;
  for (const r of CITY_ROADS) {
    const hw = r.width * 0.5;
    if (r.orientation === 'ns') {
      const dz = z < r.min ? r.min - z : z > r.max ? z - r.max : 0;
      const dx = Math.max(0, Math.abs(x - r.coord) - hw);
      const d = Math.hypot(dx, dz);
      if (d < minD) minD = d;
    } else {
      const dx = x < r.min ? r.min - x : x > r.max ? x - r.max : 0;
      const dz = Math.max(0, Math.abs(z - r.coord) - hw);
      const d = Math.hypot(dx, dz);
      if (d < minD) minD = d;
    }
  }
  return { dist: Number.isFinite(minD) ? minD : 0 };
}

function createArenaGridTexture(anisotropy: number, mobile = false): THREE.CanvasTexture {
  // Lower texture memory on phones while preserving the same seamless sand pattern.
  const S = mobile ? 256 : 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#b99b6b';
    g.fillRect(0, 0, S, S);
    const rnd = (i: number) => {
      const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    // Soft patches (drawn with wrap-around so the tile has no seams)
    for (let i = 0; i < 70; i++) {
      const x = rnd(i * 3 + 1) * S;
      const y = rnd(i * 3 + 2) * S;
      const r = 26 + rnd(i * 3 + 3) * 70;
      const light = i % 2 === 0;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          grd.addColorStop(0, light ? 'rgba(232,208,160,0.16)' : 'rgba(120,92,56,0.14)');
          grd.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grd;
          g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
      }
    }
    // Fine grains and tiny pebbles
    for (let i = 0; i < 5200; i++) {
      const x = Math.floor(rnd(i * 5 + 11) * S);
      const y = Math.floor(rnd(i * 5 + 12) * S);
      const k = rnd(i * 5 + 13);
      g.fillStyle = k < 0.45 ? 'rgba(255,240,205,0.16)' : k < 0.9 ? 'rgba(90,66,38,0.14)' : 'rgba(70,58,46,0.32)';
      g.fillRect(x, y, k > 0.93 ? 3 : 2, k > 0.93 ? 2 : 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(530, 530);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
}

/**
 * Builds the city asphalt from the actual RoadLines mesh in assets/american_road.glb.
 * The SketchUp export is authored in centimetre-like units: normalize its 100 m
 * source strip to each city segment, repeat its longitudinal UVs, and bake the
 * road layout into one draw-call-friendly geometry.
 */
function buildRepoRoadNetworkGeometry(gltf: GLTF): THREE.BufferGeometry {
  gltf.scene.updateMatrixWorld(true);
  const sourceMeshes: THREE.Mesh[] = [];
  const allMeshes: THREE.Mesh[] = [];
  gltf.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    allMeshes.push(mesh);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.some((material) => /roadlines|asphalt|road surface/i.test(material?.name || ''))) {
      sourceMeshes.push(mesh);
    }
  });
  // Some GLB exports rename materials. In that case, choose the broadest flat
  // horizontal mesh as the roadway template rather than silently skipping the road.
  const sourceMesh = sourceMeshes[0] || allMeshes
    .map((mesh) => {
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      const score = box
        ? (box.max.x - box.min.x) * (box.max.z - box.min.z) /
          Math.max(0.05, box.max.y - box.min.y)
        : 0;
      geometry.dispose();
      return { mesh, score };
    })
    .sort((a, b) => b.score - a.score)[0]?.mesh;
  if (!sourceMesh) throw new Error('american_road.glb contains no usable roadway mesh');

  const sourceGeometry = sourceMesh.geometry.clone();
  sourceGeometry.applyMatrix4(sourceMesh.matrixWorld);
  sourceGeometry.computeBoundingBox();
  let bounds = sourceGeometry.boundingBox;
  if (!bounds) {
    sourceGeometry.dispose();
    throw new Error('american_road.glb RoadLines mesh has no bounds');
  }

  // GLB exports do not agree on whether the road runs along local X or Z.
  // Normalize the template so its short axis is X (road width) and long axis is Z
  // (road length) before scaling it into the city's north/south and east/west roads.
  const extentX = bounds.max.x - bounds.min.x;
  const extentZ = bounds.max.z - bounds.min.z;
  if (extentX > extentZ) {
    sourceGeometry.rotateY(Math.PI / 2);
    sourceGeometry.computeBoundingBox();
    bounds = sourceGeometry.boundingBox;
  }
  if (!bounds) {
    sourceGeometry.dispose();
    throw new Error('american_road.glb RoadLines mesh bounds could not be normalized');
  }

  const sourceWidthM = (bounds.max.x - bounds.min.x) * 0.01;
  const sourceLengthM = (bounds.max.z - bounds.min.z) * 0.01;
  if (sourceWidthM < 1 || sourceLengthM < 1) {
    sourceGeometry.dispose();
    throw new Error('american_road.glb RoadLines mesh has invalid dimensions');
  }

  const centerX = (bounds.min.x + bounds.max.x) * 0.5;
  const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
  const topY = bounds.max.y;
  const template = sourceGeometry.index ? sourceGeometry.toNonIndexed() : sourceGeometry.clone();
  sourceGeometry.dispose();

  const pieces: GeoEntry[] = [];
  for (const road of CITY_ROADS) {
    const x1 = road.orientation === 'ns' ? road.coord : road.min;
    const z1 = road.orientation === 'ns' ? road.min : road.coord;
    const x2 = road.orientation === 'ns' ? road.coord : road.max;
    const z2 = road.orientation === 'ns' ? road.max : road.coord;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const length = Math.hypot(dx, dz);
    if (length < 1) continue;

    const geometry = template.clone();
    geometry.translate(-centerX, -topY, -centerZ);
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uv) {
      const repeatAlongRoad = length / sourceLengthM;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repeatAlongRoad);
      uv.needsUpdate = true;
    }
    geometry.scale(
      road.width / sourceWidthM,
      0.01,
      length / sourceLengthM
    );

    const midpointX = (x1 + x2) * 0.5;
    const midpointZ = (z1 + z2) * 0.5;
    const roadY = road.orientation === 'ns' ? 0.11 : 0.122;
    const angle = Math.atan2(dx, dz);
    pieces.push([geometry, mat4(midpointX, roadY, midpointZ, 0, angle, 0)]);
  }

  template.dispose();
  return mergeGeoList(pieces);
}

export function buildOpenArenaWorld(scene: THREE.Scene, anisotropy = 4, mobile = false): CityWorld {
  const root = new THREE.Group();
  root.name = 'EgyptStyleCityRoads';
  scene.add(root);
  let disposed = false;
  const giza = buildGizaPlateau(scene, anisotropy);
  const egyptDistricts: EgyptianDistrictWorld = buildEgyptianDistricts(scene, mobile, (x, z) =>
    // The city blocks have their own buildings; a distance of 0 keeps district clones out of them.
    isInsideCity(x, z, mobile) ? 0 : getMinRoadDistance(x, z).dist
  );
  const city = buildCityPopulation(scene, CITY_ROADS, mobile);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const anisoTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T, scaleAniso = true): T => {
    textures.push(t);
    if (scaleAniso) anisoTex.push(t);
    return t;
  };

  // === 1. Exact Egypt Road PBR Textures ===
  const {
    map: roadMapBase,
    roughnessMap: roadRoughBase,
    normalMap: roadNormalBase,
    intersectionMap,
  } = createAsphaltTextures(anisotropy);
  trackTex(roadMapBase);
  trackTex(roadRoughBase);
  trackTex(roadNormalBase);
  trackTex(intersectionMap);

  const { map: concreteMap, normalMap: concreteNorm } = createWeatheredConcreteTextures(anisotropy);
  trackTex(concreteMap);
  trackTex(concreteNorm);

  const curbPaintMap = trackTex(createCurbPaintTexture(anisotropy));

  const {
    map: guardrailMap,
    roughnessMap: guardrailRough,
    normalMap: guardrailNorm,
  } = createGuardrailSteelTextures(anisotropy);
  trackTex(guardrailMap);
  trackTex(guardrailRough);
  trackTex(guardrailNorm);

  const { map: shoulderMap, normalMap: shoulderNorm } = createGravelShoulderTextures(anisotropy);
  trackTex(shoulderMap);
  trackTex(shoulderNorm);

  const softGlowTex = trackTex(createSoftGlowTexture(), false);
  const beamTex = trackTex(createVolumetricBeamTexture(), false);

  const roadMap = trackTex(roadMapBase.clone());
  roadMap.repeat.set(1, 1);
  roadMap.needsUpdate = true;
  const roadRough = trackTex(roadRoughBase.clone());
  roadRough.repeat.set(1, 1);
  roadRough.needsUpdate = true;
  const roadNormal = trackTex(roadNormalBase.clone());
  roadNormal.repeat.set(1, 1);
  roadNormal.needsUpdate = true;

  // Main multi-lane highway asphalt material (exact match to cityBuilder.ts)
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadMap,
      roughnessMap: roadRough,
      normalMap: roadNormal,
      normalScale: new THREE.Vector2(1.12, 1.12),
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.24,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  addRoadGrain(roadMat);

  const shoulderMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: shoulderMap,
      normalMap: shoulderNorm,
      normalScale: new THREE.Vector2(1.9, 1.9),
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );

  const curbConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: concreteMap,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  const curbPaintedMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: curbPaintMap,
      normalMap: concreteNorm,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.72,
      metalness: 0.05,
    })
  );

  const juncMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: intersectionMap,
      normalMap: roadNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.58,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // === 2. Road Surfaces, Gravel Shoulders & Painted Urban Curbs ===
  const roadGeos: GeoEntry[] = [];
    const repoSidewalkGeos: GeoEntry[] = [];
  const repoGrassGeos: GeoEntry[] = [];
  const shoulderGeos: GeoEntry[] = [];
  const curbGeos: GeoEntry[] = [];

  const jerseyTransforms: [number, number, number][] = [];
  const guardrailTransforms: [number, number, number, 1 | -1][] = [];
  const lampTransforms: { x: number; z: number; yaw: number; reach: number; model: ModelName }[] = [];
  const centerStudMatrices: THREE.Matrix4[] = [];
  const edgeStudMatrices: THREE.Matrix4[] = [];
  const trafficLightSpots: { x: number; z: number; rot: number; phaseB: boolean }[] = [];
  let palmSeed = 20261216;
  const palmRand = () => {
    palmSeed = (palmSeed * 1664525 + 1013904223) >>> 0;
    return palmSeed / 4294967296;
  };

  const makeShoulderRibbon = (halfW: number, segLen: number, side: 1 | -1) => {
    const g = new THREE.PlaneGeometry(3.8, segLen + 2.0);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i);
      const isOuter = (side > 0 && lx > 0) || (side < 0 && lx < 0);
      p.setY(i, isOuter ? -0.18 : 0.055);
    }
    g.translate(side * (halfW + 1.65), 0, 0);
    g.computeVertexNormals();
    const uv = g.attributes.uv;
    const repY = Math.max(1, segLen / 18);
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repY);
    return g;
  };

  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpY = new THREE.Vector3(0, 1, 0);
  const tmpS = new THREE.Vector3(1, 1, 1);
  const tmpP = new THREE.Vector3();

  for (const r of CITY_ROADS) {
    const x1 = r.orientation === 'ns' ? r.coord : r.min;
    const z1 = r.orientation === 'ns' ? r.min : r.coord;
    const x2 = r.orientation === 'ns' ? r.coord : r.max;
    const z2 = r.orientation === 'ns' ? r.max : r.coord;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;

    const ux = dx / len;
    const uz = dz / len;
    const nx = uz;
    const nz = -ux;
    const angle = Math.atan2(dx, dz);
    const hw = r.width * 0.5;

    // Wider Y separation between NS and EW surfaces prevents far-distance depth shimmering
    const roadY = r.orientation === 'ns' ? 0.11 : 0.122;
    const subSegs = Math.max(1, Math.ceil(len / (mobile ? 1200 : 400)));
    const subLen = len / subSegs;

    for (let s = 0; s < subSegs; s++) {
      const tMid = (s + 0.5) / subSegs;
      const mx = x1 + dx * tMid;
      const mz = z1 + dz * tMid;

      // Initial fast asphalt plane (exact Egypt road UV scaling while repo GLB loads)
      const g = new THREE.PlaneGeometry(r.width, subLen + 2.5);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      const repY = subLen / 16;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * repY);
      roadGeos.push([g, mat4(mx, roadY, mz, 0, angle, 0)]);

      if (!mobile) {
      // Repo Sidewalk01 concrete border strips flanking both edges (under curbs/guardrails)
      const sw = r.width * 0.22;
      const swRepY = subLen / (sw * 1.42);
      const swY = r.orientation === 'ns' ? 0.072 : 0.08;
      for (const side of [-1, 1] as const) {
        const sg = new THREE.PlaneGeometry(sw, subLen + 2.5);
        sg.rotateX(-Math.PI / 2);
        const suv = sg.attributes.uv;
        for (let i = 0; i < suv.count; i++) suv.setY(i, suv.getY(i) * swRepY);
        sg.translate(side * (hw + sw * 0.5 - 0.6), 0, 0);
        repoSidewalkGeos.push([sg, mat4(mx, swY, mz, 0, angle, 0)]);
      }

      // Repo Grass02 outer verge strips sloping cleanly into the city blocks
      const gw = r.width * 0.30;
      const gwRepY = subLen / (gw * 0.61);
      const gwY = r.orientation === 'ns' ? 0.04 : 0.048;
      for (const side of [-1, 1] as const) {
        const gg = new THREE.PlaneGeometry(gw, subLen + 2.5);
        gg.rotateX(-Math.PI / 2);
        const guv = gg.attributes.uv;
        for (let i = 0; i < guv.count; i++) guv.setY(i, guv.getY(i) * gwRepY);
        gg.translate(side * (hw + sw + gw * 0.5 - 1.2), 0, 0);
        repoGrassGeos.push([gg, mat4(mx, gwY, mz, 0, angle, 0)]);
      }
      }

      // Sloped gravel shoulders along both sides (shown instantaneously before GLB finishes loading)
      shoulderGeos.push([makeShoulderRibbon(hw, subLen, 1), mat4(mx, 0, mz, 0, angle, 0)]);
      shoulderGeos.push([makeShoulderRibbon(hw, subLen, -1), mat4(mx, 0, mz, 0, angle, 0)]);
    }

    // Split urban curbs cleanly between intersections so junctions stay 100% open
    if (r.kind === 'urban') {
      const curbStep = 800;
      for (let d = 0; d < len; d += curbStep) {
        const segStart = d + 48;
        const segEnd = Math.min(len, d + curbStep) - 48;
        const curbLen = segEnd - segStart;
        if (curbLen < 24) continue;
        const mid = (segStart + segEnd) * 0.5;
        const cx = x1 + ux * mid;
        const cz = z1 + uz * mid;
        curbGeos.push([
          new THREE.BoxGeometry(0.36, 0.24, curbLen),
          mat4(cx - nx * (hw + 0.18), 0.14, cz - nz * (hw + 0.18), 0, angle, 0),
        ]);
        curbGeos.push([
          new THREE.BoxGeometry(0.36, 0.24, curbLen),
          mat4(cx + nx * (hw + 0.18), 0.14, cz + nz * (hw + 0.18), 0, angle, 0),
        ]);
      }
    }

    // Retroreflective Cat's-Eye Highway Studs (white center, amber edges)
    tmpQ.setFromAxisAngle(tmpY, angle);
    const studStep = mobile ? (r.kind === 'express' ? 84 : 72) : (r.kind === 'express' ? 42 : 36);
    const halfEdge = r.width * 0.44;
    for (let d = 28; d < len - 28; d += studStep) {
      const cx = x1 + ux * d;
      const cz = z1 + uz * d;
      if (isNearJunction(cx, cz, 12)) continue;
      tmpP.set(cx, 0.175, cz);
      tmpM.compose(tmpP, tmpQ, tmpS);
      centerStudMatrices.push(tmpM.clone());

      if (r.kind === 'express') {
        tmpP.set(cx + nx * halfEdge, 0.165, cz + nz * halfEdge);
        tmpM.compose(tmpP, tmpQ, tmpS);
        edgeStudMatrices.push(tmpM.clone());
        tmpP.set(cx - nx * halfEdge, 0.165, cz - nz * halfEdge);
        tmpM.compose(tmpP, tmpQ, tmpS);
        edgeStudMatrices.push(tmpM.clone());
      }
    }

    // Center Concrete F-Shape Jersey Median Barriers on Expressways & Ring Road
    // (leaves wide U-turn crossover gaps and keeps every intersection completely clear)
    if (r.kind === 'express') {
      // Sections are 11.8 m long and placed every 11.6 m: a continuous, overlapping concrete wall.
      for (let d = 80; d < len - 80; d += 11.6) {
        const px = x1 + ux * d;
        const pz = z1 + uz * d;
        if (isNearJunction(px, pz, 48)) continue;
        jerseyTransforms.push([px, pz, angle]);
      }

      // Composite W-beam galvanized steel guardrails along outer highway shoulders
      for (let d = 72; d < len - 72; d += 24) {
        const px = x1 + ux * d;
        const pz = z1 + uz * d;
        if (isNearJunction(px, pz, 42)) continue;
        for (const sgn of [-1, 1] as const) {
          const gx = px + nx * sgn * (hw + 1.45);
          const gz = pz + nz * sgn * (hw + 1.45);
          guardrailTransforms.push([gx, gz, angle, sgn]);
        }
      }
    }

    // Street lamps from the repository GLB models, alternating sides and models along both edges
    const lampStep = mobile ? (r.kind === 'express' ? 210 : 230) : (r.kind === 'express' ? 110 : 120);
    for (let d = 64; d < len - 64; d += lampStep) {
      const px = x1 + ux * d;
      const pz = z1 + uz * d;
      const lampIdx = Math.round(d / lampStep);
      const side = ((lampIdx % 2) * 2 - 1) as 1 | -1;
      const useCctv = ((lampIdx >> 1) & 1) === 1;
      // Express roads carry a guardrail at hw + 1.45, so the pole stands behind it.
      const off = r.kind === 'express' ? hw + 2.7 : hw + 0.9;
      const lx = px + nx * side * off;
      const lz = pz + nz * side * off;
      if (isNearJunction(lx, lz, 28)) continue;
      if (useCctv) {
        // Twin-arm CCTV post: its crossbar runs along the road.
        lampTransforms.push({ x: lx, z: lz, yaw: Math.atan2(-uz, ux), reach: 0, model: 'street-light-cctv' });
      } else {
        // Single-arm pole: the arm (local +Z) reaches over the carriageway.
        lampTransforms.push({
          x: lx,
          z: lz,
          yaw: Math.atan2(-nx * side, -nz * side),
          reach: 4.3,
          model: 'street-light-pole',
        });
      }
    }
  }

  // Urban Intersection Traffic Signal spots (clean corners around every boulevard crossing)
  for (const j of CITY_JUNCTIONS) {
    // Skip central spawn roundabout so the starting hero view is majestic & unobstructed
    if (j.x === 0 && j.z === 0) continue;
    // Ring-road corners are left clear of signals
    if (Math.abs(j.x) === RING_OUTER && Math.abs(j.z) === RING_OUTER) continue;
    if (Math.abs(j.x) === RING_MID && Math.abs(j.z) === RING_MID) continue;
    const cornerOff = j.r * 0.78;
    trafficLightSpots.push({ x: j.x + cornerOff, z: j.z + cornerOff, rot: 0, phaseB: false });
    trafficLightSpots.push({ x: j.x - cornerOff, z: j.z - cornerOff, rot: Math.PI, phaseB: true });
  }

  // Add merged asphalt roads, sloped gravel shoulders & painted urban curbs
  const roadMesh = new THREE.Mesh(trackGeo(mergeGeoList(roadGeos)), roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  const shoulderMesh = new THREE.Mesh(trackGeo(mergeGeoList(shoulderGeos)), shoulderMat);
  shoulderMesh.receiveShadow = true;
  root.add(shoulderMesh);

  // The original GLB road mesh replaces the temporary asphalt plane after loading.
  const repoSidewalkGeometry = mobile ? shoulderMesh.geometry : trackGeo(mergeGeoList(repoSidewalkGeos));
  const repoGrassGeometry = mobile ? shoulderMesh.geometry : trackGeo(mergeGeoList(repoGrassGeos));

  if (curbGeos.length) {
    const curbMesh = new THREE.Mesh(trackGeo(mergeGeoList(curbGeos)), curbPaintedMat);
    curbMesh.receiveShadow = true;
    root.add(curbMesh);
  }

  // === 3. Smooth Asphalt Roundabout Junction Discs ===
  let juncMesh: THREE.Mesh | null = null;
  {
    const juncGeos: GeoEntry[] = [];
    for (const j of CITY_JUNCTIONS) {
      const disc = new THREE.CircleGeometry(1, 48);
      disc.rotateX(-Math.PI / 2);
      juncGeos.push([disc, mat4(j.x, 0.145, j.z, 0, 0, 0, j.r, 1, j.r)]);
    }
    if (juncGeos.length) {
      juncMesh = new THREE.Mesh(trackGeo(mergeGeoList(juncGeos)), juncMat);
      juncMesh.receiveShadow = true;
      root.add(juncMesh);
    }
  }

  // Upgrade the entire Egypt-style city road network surfaces onto the user's real GitHub american_road.glb PBR textures
  const roadReady: Promise<void> = loadRepoRoad()
    .then((gltf) => {
      if (disposed) return;
      let roadSrc: THREE.MeshStandardMaterial | null = null;
      let sidewalkSrc: THREE.MeshStandardMaterial | null = null;
      let grassSrc: THREE.MeshStandardMaterial | null = null;
      gltf.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
        for (const m of materials) {
          if (!m) continue;
          const n = (m.name || '').toLowerCase();
          // Prefer the exact material used by the asphalt/line mesh; keep broad
          // "road" matching as a fallback for alternate exports of the GLB.
          if (n.includes('roadlines')) roadSrc = m;
          else if (n.includes('road') && !roadSrc) roadSrc = m;
          if (n.includes('sidewalk') && !sidewalkSrc) sidewalkSrc = m;
          if (n.includes('grass') && !grassSrc) grassSrc = m;
        }
      });
      // Alternate GLB exports may rename the roadway material. Fall back to
      // the first textured standard material so the built-in road stays rendered
      // and the asset can still provide its surface texture.
      if (!roadSrc) {
        gltf.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || roadSrc) return;
          const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
          roadSrc = materials.find((m) => m && m.map) || null;
        });
      }
      if (!roadSrc) throw new Error('american_road.glb has no usable road material');

      const repoRoadMat = trackMat(
        configureRepoRoadMaterial(roadSrc, anisotropy, -1, -1, {
          roughness: 0.9,
          metalness: 0.02,
          envMapIntensity: 0.44,
          normalScale: 1.2,
        })
      );
      for (const map of [
        repoRoadMat.map,
        repoRoadMat.normalMap,
        repoRoadMat.roughnessMap,
        repoRoadMat.metalnessMap,
        repoRoadMat.aoMap,
      ]) {
        if (map) anisoTex.push(map);
      }

      // Keep the already-built city road geometry. It is generated directly
      // from CITY_ROADS in world coordinates and is the reliable visible layout.
      // The imported GLB is used only as a source of asphalt PBR material;
      // replacing the geometry with GLB bounds had caused the road network
      // to disappear when exports used unexpected axes/units.
      roadMesh.material = repoRoadMat;

      if (juncMesh) {
        const { material: repoJuncMat, ownTexture } = extractCleanAsphaltMaterial(repoRoadMat, anisotropy);
        trackMat(repoJuncMat);
        if (ownTexture) trackTex(ownTexture);
        juncMesh.material = repoJuncMat;
      }

      if (!mobile) shoulderMesh.visible = false;

      if (!mobile && sidewalkSrc) {
        const repoSidewalkMat = trackMat(
          configureRepoRoadMaterial(sidewalkSrc, anisotropy, 0, 0, {
            roughness: 0.9,
            envMapIntensity: 0.36,
            normalScale: 1.15,
          })
        );
        for (const map of [
          repoSidewalkMat.map,
          repoSidewalkMat.normalMap,
          repoSidewalkMat.roughnessMap,
          repoSidewalkMat.metalnessMap,
          repoSidewalkMat.aoMap,
        ]) {
          if (map) anisoTex.push(map);
        }
        const swMesh = new THREE.Mesh(repoSidewalkGeometry, repoSidewalkMat);
        swMesh.receiveShadow = true;
        root.add(swMesh);
      }

      if (!mobile && grassSrc) {
        const repoGrassMat = trackMat(
          configureRepoRoadMaterial(grassSrc, anisotropy, 1, 1, {
            roughness: 0.95,
            envMapIntensity: 0.28,
            normalScale: 1.1,
          })
        );
        for (const map of [
          repoGrassMat.map,
          repoGrassMat.normalMap,
          repoGrassMat.roughnessMap,
          repoGrassMat.metalnessMap,
          repoGrassMat.aoMap,
        ]) {
          if (map) anisoTex.push(map);
        }
        const grMesh = new THREE.Mesh(repoGrassGeometry, repoGrassMat);
        grMesh.receiveShadow = true;
        root.add(grMesh);
      }
    })
    .catch((err) => console.warn('Repo american_road.glb texture swap skipped:', err));

  // === 4. Retroreflective Cat's-Eye Studs ===
  const studCenterMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.42 })
  );
  const studEdgeMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xffaa22, transparent: true, opacity: 0.36 })
  );
  {
    const studGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.28));
    if (centerStudMatrices.length > 0) {
      const cInst = new THREE.InstancedMesh(studGeo, studCenterMat, centerStudMatrices.length);
      centerStudMatrices.forEach((m, idx) => cInst.setMatrixAt(idx, m));
      cInst.instanceMatrix.needsUpdate = true;
      cInst.computeBoundingSphere();
      root.add(cInst);
    }
    if (edgeStudMatrices.length > 0) {
      const eInst = new THREE.InstancedMesh(studGeo, studEdgeMat, edgeStudMatrices.length);
      edgeStudMatrices.forEach((m, idx) => eInst.setMatrixAt(idx, m));
      eInst.instanceMatrix.needsUpdate = true;
      eInst.computeBoundingSphere();
      root.add(eInst);
    }
  }

  // Tiled instancing: big road furniture sets are split into 480 m tiles that are hidden beyond the
  // cull distance, so a 16 km world with hundreds of km of road stays light.
  const TILE = mobile ? 720 : 480;
  const cullTiles: { g: THREE.Group; x: number; z: number; r: number }[] = [];
  // Draw-distance scale: 'short' 0.45, 'medium' 0.7, 'far' 1. Phones start on 'medium'.
  let drawScale = mobile ? 0.48 : 1; // Fewer distant props on phones; full detail remains close to the player.
  const addTiled = <I,>(
    items: I[],
    posOf: (it: I) => [number, number],
    layers: { geo: THREE.BufferGeometry; mat: THREE.Material; cast?: boolean; recv?: boolean }[],
    write: (it: I, o: THREE.Object3D) => void,
    cullR: number
  ) => {
    const buckets = new Map<string, I[]>();
    for (const it of items) {
      const [x, z] = posOf(it);
      const k = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      const arr = buckets.get(k);
      if (arr) arr.push(it);
      else buckets.set(k, [it]);
    }
    const o = new THREE.Object3D();
    buckets.forEach((list, k) => {
      const [tx, tz] = k.split(',').map(Number);
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      for (const L of layers) {
        const m = new THREE.InstancedMesh(L.geo, L.mat, list.length);
        m.matrixAutoUpdate = false;
        m.castShadow = !!L.cast;
        m.receiveShadow = !!L.recv;
        list.forEach((it, i) => {
          o.position.set(0, 0, 0);
          o.rotation.set(0, 0, 0);
          o.scale.set(1, 1, 1);
          write(it, o);
          o.updateMatrix();
          m.setMatrixAt(i, o.matrix);
        });
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
        g.add(m);
      }
      root.add(g);
      cullTiles.push({ g, x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE, r: cullR + TILE });
    });
  };

  // === 5. Precast Concrete F-Shape Jersey Median Barriers ===
  if (jerseyTransforms.length) {
    const jShape = new THREE.Shape();
    jShape.moveTo(-0.36, 0);
    jShape.lineTo(0.36, 0);
    jShape.lineTo(0.36, 0.1);
    jShape.lineTo(0.18, 0.34);
    jShape.lineTo(0.12, 0.86);
    jShape.lineTo(-0.12, 0.86);
    jShape.lineTo(-0.18, 0.34);
    jShape.lineTo(-0.36, 0.1);
    jShape.closePath();

    const jerseyGeo = trackGeo(
      new THREE.ExtrudeGeometry(jShape, { depth: 11.8, bevelEnabled: false })
    );
    jerseyGeo.translate(0, 0, -5.9);
    jerseyGeo.computeVertexNormals();

    const jCapGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.06, 11.6).translate(0, 0.88, 0));
    const jCapMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.32,
        roughness: 0.36,
      })
    );

    addTiled(
      jerseyTransforms,
      (t) => [t[0], t[1]],
      [
        { geo: jerseyGeo, mat: curbConcreteMat, cast: true, recv: true },
        { geo: jCapGeo, mat: jCapMat },
      ],
      ([bx, bz, ba], o) => {
        o.position.set(bx, 0.08, bz);
        o.rotation.set(0, ba, 0);
      },
      3200
    );
  }

  // === 6. Composite W-Beam Galvanized Steel Highway Guardrails ===
  if (guardrailTransforms.length) {
    const wShape = new THREE.Shape();
    const profPts: [number, number][] = [
      [-0.025, 0.39],
      [0.015, 0.42],
      [0.068, 0.47],
      [0.082, 0.52],
      [0.062, 0.56],
      [-0.008, 0.6],
      [-0.018, 0.63],
      [-0.008, 0.66],
      [0.062, 0.7],
      [0.082, 0.74],
      [0.068, 0.79],
      [0.015, 0.84],
      [-0.025, 0.87],
    ];
    wShape.moveTo(profPts[0][0], profPts[0][1]);
    for (let i = 1; i < profPts.length; i++) wShape.lineTo(profPts[i][0], profPts[i][1]);
    const thick = 0.022;
    for (let i = profPts.length - 1; i >= 0; i--) {
      wShape.lineTo(profPts[i][0] - thick, profPts[i][1]);
    }
    wShape.closePath();

    const beamLen = 24.16;
    const beamGeo = trackGeo(
      new THREE.ExtrudeGeometry(wShape, { depth: beamLen, bevelEnabled: false, curveSegments: 1 })
    );
    beamGeo.translate(0, 0, -beamLen * 0.5);
    {
      const pos = beamGeo.attributes.position;
      const uvAttr = beamGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        uvAttr.setXY(i, (pos.getZ(i) + beamLen * 0.5) / 12.0, (pos.getY(i) - 0.39) / 0.48);
      }
      uvAttr.needsUpdate = true;
    }
    beamGeo.computeVertexNormals();

    const postParts: GeoEntry[] = [];
    for (let pz = -10; pz <= 10; pz += 4) {
      postParts.push([new THREE.BoxGeometry(0.14, 1.02, 0.028), mat4(-0.18, 0.43, pz)]);
      postParts.push([new THREE.BoxGeometry(0.032, 1.02, 0.13), mat4(-0.24, 0.43, pz)]);
      postParts.push([new THREE.BoxGeometry(0.032, 1.02, 0.13), mat4(-0.12, 0.43, pz)]);
      postParts.push([new THREE.BoxGeometry(0.12, 0.34, 0.11), mat4(-0.075, 0.63, pz)]);
      postParts.push([new THREE.BoxGeometry(0.28, 0.06, 0.28), mat4(-0.18, 0.015, pz)]);
    }
    const postGeo = trackGeo(mergeGeoList(postParts));

    const reflParts: GeoEntry[] = [];
    for (const rz of [-8, 0, 8]) {
      reflParts.push([new THREE.BoxGeometry(0.045, 0.16, 0.11), mat4(0.035, 0.9, rz)]);
    }
    const reflGeo = trackGeo(mergeGeoList(reflParts));

    const beamMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: guardrailMap,
        roughnessMap: guardrailRough,
        normalMap: guardrailNorm,
        normalScale: new THREE.Vector2(1.4, 1.4),
        roughness: 0.32,
        metalness: 0.86,
        envMapIntensity: 1.4,
      })
    );
    const postMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b7480,
        normalMap: guardrailNorm,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.45,
        metalness: 0.72,
        envMapIntensity: 1.15,
      })
    );
    const reflAmberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd24a,
        emissive: 0xff9f1a,
        emissiveIntensity: 1.05,
        roughness: 0.2,
        metalness: 0.35,
      })
    );

    addTiled(
      guardrailTransforms,
      (t) => [t[0], t[1]],
      [
        { geo: beamGeo, mat: beamMat, cast: true, recv: true },
        { geo: postGeo, mat: postMat, cast: true },
        { geo: reflGeo, mat: reflAmberMat },
      ],
      ([gx, gz, angle, sgn], o) => {
        o.position.set(gx, 0, gz);
        o.rotation.set(0, angle + (sgn > 0 ? Math.PI : 0), 0);
      },
      3200
    );
  }

  // === 7. Street lamps (repository GLB models) + night light pools & volumetric cones ===
  const modelSpots: ModelSpot[] = [];
  const poolGeo = trackGeo(new THREE.PlaneGeometry(18, 18).rotateX(-Math.PI / 2));
  const coneGeo = trackGeo(new THREE.CylinderGeometry(0.45, 4.4, 8.6, 12, 1, true).translate(0, 4.4, 0));
  const poolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: softGlowTex,
      color: 0xffb060,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const coneMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: beamTex,
      color: 0xffc680,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );

  let poolInst: THREE.InstancedMesh | null = null;
  let coneInst: THREE.InstancedMesh | null = null;

  if (lampTransforms.length > 0) {
    poolInst = new THREE.InstancedMesh(poolGeo, poolMat, lampTransforms.length);
    coneInst = new THREE.InstancedMesh(coneGeo, coneMat, lampTransforms.length);
    poolInst.visible = false;
    coneInst.visible = false;
    const obj = new THREE.Object3D();
    lampTransforms.forEach((l, idx) => {
      const spot = createModelSpot(l.model, l.x, 0, l.z, l.yaw, 9, 720);
      modelSpots.push(spot);
      // Light head position: pole base + arm reach along the arm direction
      const hx = l.x + Math.sin(l.yaw) * l.reach;
      const hz = l.z + Math.cos(l.yaw) * l.reach;
      obj.position.set(hx, 0, hz);
      obj.rotation.set(0, 0, 0);
      obj.updateMatrix();
      coneInst!.setMatrixAt(idx, obj.matrix);
      obj.position.set(hx, 0.16, hz);
      obj.updateMatrix();
      poolInst!.setMatrixAt(idx, obj.matrix);
    });
    poolInst.instanceMatrix.needsUpdate = true;
    coneInst.instanceMatrix.needsUpdate = true;
    poolInst.computeBoundingSphere();
    coneInst.computeBoundingSphere();
    root.add(poolInst, coneInst);
  }

  // === 8. Animated Urban Intersection Traffic Signals ===
  const tlRedMatA = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1e22, emissiveIntensity: 3.4, roughness: 0.25 })
  );
  const tlAmberMatA = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b2404, emissive: 0xffaa00, emissiveIntensity: 0.1, roughness: 0.25 })
  );
  const tlGreenMatA = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10e868, emissiveIntensity: 0.1, roughness: 0.25 })
  );
  const tlRedMatB = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1e22, emissiveIntensity: 0.1, roughness: 0.25 })
  );
  const tlAmberMatB = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b2404, emissive: 0xffaa00, emissiveIntensity: 0.1, roughness: 0.25 })
  );
  const tlGreenMatB = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10e868, emissiveIntensity: 3.4, roughness: 0.25 })
  );

  // Distant lamps: slim low-poly poles so the whole road is lined with lamps all the way to the horizon;
  // the detailed GLB lamps take over close up (they are slightly thicker, so no flicker).
  if (lampTransforms.length) {
    const farPoleGeo = trackGeo(
      mergeGeoList([
        [new THREE.CylinderGeometry(0.06, 0.1, 9.2, 5), mat4(0, 4.6, 0)],
        [new THREE.BoxGeometry(0.1, 0.1, 4.4), mat4(0, 9.1, 2.2)],
        [new THREE.BoxGeometry(0.5, 0.12, 0.9), mat4(0, 9.0, 4.2)],
      ])
    );
    const farBarGeo = trackGeo(
      mergeGeoList([
        [new THREE.CylinderGeometry(0.06, 0.1, 9.2, 5), mat4(0, 4.6, 0)],
        [new THREE.BoxGeometry(3.4, 0.1, 0.1), mat4(0, 9.1, 0)],
      ])
    );
    const farMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5b6670, metalness: 0.6, roughness: 0.5 }));
    const single = lampTransforms.filter((l) => l.model === 'street-light-pole');
    const twin = lampTransforms.filter((l) => l.model !== 'street-light-pole');
    addTiled(single, (t) => [t.x, t.z], [{ geo: farPoleGeo, mat: farMat }], (t, o) => {
      o.position.set(t.x, 0, t.z);
      o.rotation.set(0, t.yaw, 0);
    }, 4200);
    addTiled(twin, (t) => [t.x, t.z], [{ geo: farBarGeo, mat: farMat }], (t, o) => {
      o.position.set(t.x, 0, t.z);
      o.rotation.set(0, t.yaw, 0);
    }, 4200);
  }

  // Traffic signals use the repository GLB (mast arm reaches toward the junction along local -X)
  for (const t of trafficLightSpots) {
    const spot = createModelSpot('traffic-light', t.x, 0, t.z, t.rot, 8, 360);
    modelSpots.push(spot);
  }

  // === Desert detail: rocks, dry shrubs and highway signs ===
  const rockSpots: { x: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  const shrubSpots: { x: number; z: number; sc: number; ry: number }[] = [];
  const signSpots: { x: number; z: number; angle: number }[] = [];
  for (const r of CITY_ROADS) {
    const horizontal = r.orientation === 'ew';
    const len = r.max - r.min;
    const hwr = r.width * 0.5;
    const place = (d: number, lat: number): [number, number] =>
      horizontal ? [r.min + d, r.coord + lat] : [r.coord + lat, r.min + d];
    for (let d = 60; d < len - 60; d += mobile ? 170 : 70) {
      for (const sgn of [-1, 1] as const) {
        const roll = palmRand();
        const lat = sgn * (hwr + 14 + palmRand() * 70);
        const [x, z] = place(d + (palmRand() - 0.5) * 50, lat);
        if (Math.abs(x) > 11900 || Math.abs(z) > 11900) continue;
        if (isNearJunction(x, z, 60)) continue;
        // No desert rocks or shrubs inside the built-up city.
        if (isInsideCity(x, z, mobile)) continue;
        if (getMinRoadDistance(x, z).dist < hwr * 0.4 + 12) continue;
        if (roll < 0.34) {
          const b = 0.7 + palmRand() * 1.5;
          rockSpots.push({ x, z, sx: b * (0.9 + palmRand() * 0.6), sy: b * (0.55 + palmRand() * 0.5), sz: b * (0.9 + palmRand() * 0.6), ry: palmRand() * 6.28 });
        } else if (roll < 0.8) {
          shrubSpots.push({ x, z, sc: 0.7 + palmRand() * 0.9, ry: palmRand() * 6.28 });
        }
      }
    }
    if (r.kind === 'express') {
      for (let d = 400; d < len - 400; d += 1500) {
        for (const sgn of [-1, 1] as const) {
          const [x, z] = place(d, sgn * (hwr + 7));
          if (isNearJunction(x, z, 80)) continue;
          signSpots.push({ x, z, angle: horizontal ? Math.PI / 2 : 0 });
        }
      }
    }
  }
  if (rockSpots.length) {
    const rockGeo = trackGeo(new THREE.IcosahedronGeometry(1, 1));
    {
      const pa = rockGeo.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const h = Math.sin(pa.getX(i) * 12.9 + pa.getY(i) * 78.2 + pa.getZ(i) * 37.7) * 43758.5;
        const j = 0.82 + (h - Math.floor(h)) * 0.3;
        pa.setXYZ(i, pa.getX(i) * j, pa.getY(i) * j, pa.getZ(i) * j);
      }
      rockGeo.computeVertexNormals();
    }
    const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9a7f5c, roughness: 0.96, metalness: 0.02, flatShading: true }));
    addTiled(rockSpots, (t) => [t.x, t.z], [{ geo: rockGeo, mat: rockMat }], (t, o) => {
      o.position.set(t.x, t.sy * 0.35, t.z);
      o.rotation.set(0, t.ry, 0);
      o.scale.set(t.sx, t.sy, t.sz);
    }, 2600);
  }
  if (shrubSpots.length) {
    const shrubGeo = trackGeo(new THREE.IcosahedronGeometry(0.8, 1).scale(1.3, 0.62, 1.3));
    const shrubMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x77723f, roughness: 1, flatShading: true }));
    addTiled(shrubSpots, (t) => [t.x, t.z], [{ geo: shrubGeo, mat: shrubMat }], (t, o) => {
      o.position.set(t.x, 0.3 * t.sc, t.z);
      o.rotation.set(0, t.ry, 0);
      o.scale.set(t.sc, t.sc, t.sc);
    }, 2000);
  }
  if (signSpots.length) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 384;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#0a6a3c';
      g.fillRect(0, 0, 1024, 384);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 14;
      g.strokeRect(14, 14, 996, 356);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.direction = 'rtl';
      g.font = 'bold 150px Arial, sans-serif';
      g.fillText('الطريق السريع', 512, 190);
      g.direction = 'ltr';
      g.font = 'bold 84px Arial, sans-serif';
      g.fillText('EXPRESSWAY  ·  120', 512, 300);
    }
    const signTex = trackTex(new THREE.CanvasTexture(c));
    signTex.colorSpace = THREE.SRGBColorSpace;
    const boardA = new THREE.PlaneGeometry(5, 1.875).translate(0, 5.0, 0.06);
    const boardB = new THREE.PlaneGeometry(5, 1.875).rotateY(Math.PI).translate(0, 5.0, -0.06);
    const boardGeo = trackGeo(mergeGeoList([[boardA, new THREE.Matrix4()], [boardB, new THREE.Matrix4()]]));
    const postGeo2 = trackGeo(
      mergeGeoList([
        [new THREE.CylinderGeometry(0.09, 0.11, 6.1, 8).translate(-2.1, 3.05, 0), new THREE.Matrix4()],
        [new THREE.CylinderGeometry(0.09, 0.11, 6.1, 8).translate(2.1, 3.05, 0), new THREE.Matrix4()],
      ])
    );
    const boardMat = trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55, emissive: 0x0a2a18, emissiveMap: signTex, emissiveIntensity: 0.35 }));
    const postMat2 = trackMat(new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.7, roughness: 0.4 }));
    addTiled(signSpots, (t) => [t.x, t.z], [
      { geo: boardGeo, mat: boardMat },
      { geo: postGeo2, mat: postMat2 },
    ], (t, o) => {
      o.position.set(t.x, 0, t.z);
      o.rotation.set(0, t.angle, 0);
    }, 4500);
  }

  // === 9. Base Ground Plane & Low Perimeter Curb ===
  const groundTex = trackTex(createArenaGridTexture(anisotropy, mobile));
  const groundGeo = trackGeo(new THREE.PlaneGeometry(30000, 30000));
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.03,
    })
  );
  addRoadGrain(groundMat);

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = false;
  root.add(ground);

  const worldSpan = WORLD_MAX_X - WORLD_MIN_X;
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.75,
      metalness: 0.1,
    })
  );
  const wallN = trackGeo(new THREE.BoxGeometry(worldSpan, 0.9, 2.0));
  const wallE = trackGeo(new THREE.BoxGeometry(2.0, 0.9, worldSpan));

  const nMesh = new THREE.Mesh(wallN, curbMat);
  nMesh.position.set(0, 0.45, WORLD_MIN_Z);
  const sMesh = new THREE.Mesh(wallN, curbMat);
  sMesh.position.set(0, 0.45, WORLD_MAX_Z);
  const wMesh = new THREE.Mesh(wallE, curbMat);
  wMesh.position.set(WORLD_MIN_X, 0.45, 0);
  const eMesh = new THREE.Mesh(wallE, curbMat);
  eMesh.position.set(WORLD_MAX_X, 0.45, 0);
  root.add(nMesh, sMesh, wMesh, eMesh);

  let lastTlPhase = -1;
  let spotTick = 0;

  // === 10. Solid collision for guardrails, jersey barriers, lamp poles and signal masts ===
  const solids: Record<string, SolidBox[]> = {};
  const registerWall = (x: number, z: number, halfAlong: number, halfThick: number, heading: number, h: number) => {
    const c = Math.abs(Math.cos(heading));
    const sn = Math.abs(Math.sin(heading));
    const box: SolidBox = {
      x,
      z,
      hw: c * halfThick + sn * halfAlong,
      hd: sn * halfThick + c * halfAlong,
      h,
      obb: { hw: halfThick, hl: halfAlong, heading },
    };
    for (let cx = Math.floor((x - box.hw) / 80); cx <= Math.floor((x + box.hw) / 80); cx++) {
      for (let cz = Math.floor((z - box.hd) / 80); cz <= Math.floor((z + box.hd) / 80); cz++) {
        (solids[`${cx},${cz}`] ||= []).push(box);
      }
    }
  };
  // The steel beam is 24.16 m long on 24 m centres: overlapping, no squeezing between sections.
  for (const [gx, gz, ga] of guardrailTransforms) registerWall(gx, gz, 12.1, 0.55, ga, 1.0);
  for (const [bx, bz, ba] of jerseyTransforms) registerWall(bx, bz, 5.9, 0.5, ba, 0.95);
  for (const l of lampTransforms) registerWall(l.x, l.z, 0.34, 0.34, 0, 9);
  for (const b of city.placements) registerWall(b.x, b.z, b.halfZ, b.halfX, 0, b.height);
  // Giza pyramids are solid: you cannot drive through them
  for (const py of getGizaPyramids()) registerWall(py.x, py.z, py.half, py.half, py.heading, 220);
  for (const t of trafficLightSpots) registerWall(t.x, t.z, 0.34, 0.34, 0, 6);
  for (const rk of rockSpots) if (rk.sx * rk.sz > 2.4) registerWall(rk.x, rk.z, Math.max(rk.sx, rk.sz) * 0.85, Math.max(rk.sx, rk.sz) * 0.85, 0, 1.6);
  for (const sg of signSpots) {
    const ox = Math.cos(sg.angle) * 2.1;
    const oz = -Math.sin(sg.angle) * 2.1;
    registerWall(sg.x + ox, sg.z + oz, 0.2, 0.2, 0, 6);
    registerWall(sg.x - ox, sg.z - oz, 0.2, 0.2, 0, 6);
  }

  return {
    fuelStations: [],
    checkpoints: [],
    solids,
    ready: Promise.all([roadReady, giza.ready, city.ready]).then(() => undefined),
    prewarm: (px: number, pz: number) => { updateModelSpots(modelSpots, px, pz, 2.2, root); egyptDistricts.update(px, pz, 1.6); city.update(0, px, pz, 1); },
    speedBumps: [],
    challengeGates: [],
    checkLampHit: (_px: number, _pz: number, _speedMs: number, vx: number, vz: number) => ({
      hit: false,
      vx,
      vz,
    }),
    setDrawDistance: (dist: string | number) => {
      drawScale = mobile ? 0.56 : dist === 'short' ? 0.55 : dist === 'medium' ? 0.85 : typeof dist === 'number' ? Math.max(0.3, Math.min(1, dist)) : 1;
    },
    setDayNightState: (nightBlend: number, goldenBlend: number) => {
      const nightGlow = Math.max(0, Math.min(1, nightBlend + goldenBlend * 0.4));
      const showLamps = nightGlow > 0.03;
      giza.setNight(nightGlow);
      if (poolInst) poolInst.visible = showLamps;
      if (coneInst) coneInst.visible = showLamps;
      poolMat.opacity = nightGlow * 0.36;
      coneMat.opacity = nightGlow * 0.075;
      studCenterMat.opacity = 0.28 + nightGlow * 0.55;
      studEdgeMat.opacity = 0.24 + nightGlow * 0.52;
    },
    setTextureAnisotropy: (a: number) => {
      const clamped = Math.max(1, Math.min(16, Math.round(a)));
      for (const t of anisoTex) {
        t.anisotropy = clamped;
        t.needsUpdate = true;
      }
    },
    update: (dt: number, now: number, _reflectionStrength: number, px: number, pz: number) => {
      city.update(dt, px, pz, drawScale);
      // Visibility and streamed street props do not need per-frame CPU work.
      // Recheck at 15 Hz; camera/player motion remains full-rate and rendering is unchanged.
      if (++spotTick % 4 === 0) {
        updateModelSpots(modelSpots, px, pz, drawScale, root);
        egyptDistricts.update(px, pz, drawScale);
        for (let i = 0; i < cullTiles.length; i++) {
          const t = cullTiles[i];
          const dx = t.x - px;
          const dz = t.z - pz;
          const rr = (t.r - TILE) * drawScale + TILE;
          const vis = dx * dx + dz * dz < rr * rr;
          if (t.g.visible !== vis) t.g.visible = vis;
        }
      }
      // Smooth traffic light cycling (12-second cycle matching Egypt city intersections)
      const cycle = ((now * 0.001) % 12) | 0;
      const phase = cycle < 5 ? 0 : cycle < 6 ? 1 : cycle < 11 ? 2 : 3;
      if (phase !== lastTlPhase) {
        lastTlPhase = phase;
        tlRedMatA.emissiveIntensity = phase === 2 || phase === 3 ? 3.4 : 0.1;
        tlAmberMatA.emissiveIntensity = phase === 1 ? 3.4 : 0.1;
        tlGreenMatA.emissiveIntensity = phase === 0 ? 3.4 : 0.1;
        tlRedMatB.emissiveIntensity = phase === 0 || phase === 1 ? 3.4 : 0.1;
        tlAmberMatB.emissiveIntensity = phase === 3 ? 3.4 : 0.1;
        tlGreenMatB.emissiveIntensity = phase === 2 ? 3.4 : 0.1;
      }
    },
    dispose: () => {
      disposed = true;
      scene.remove(root);
      egyptDistricts.dispose();
      giza.dispose();
      city.dispose();
      geos.forEach((g) => g.dispose());
      geos.length = 0;
      mats.forEach((m) => m.dispose());
      mats.length = 0;
      textures.forEach((t) => t.dispose());
      textures.length = 0;
      anisoTex.length = 0;
    },
  };
}
