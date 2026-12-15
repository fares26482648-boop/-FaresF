import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addRoadGrain } from './detail';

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

// Expanded city-scale arena bounds (6.4 km x 6.4 km playable area)
export const WORLD_MIN_X = -3200;
export const WORLD_MAX_X = 3200;
export const WORLD_MIN_Z = -3200;
export const WORLD_MAX_Z = 3200;

export const PLAY_MIN_X = -3160;
export const PLAY_MAX_X = 3160;
export const PLAY_MIN_Z = -3160;
export const PLAY_MAX_Z = 3160;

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

// Egypt-style wide multi-lane road layout:
// - Grand central express highways (44 m wide, Jersey medians, W-beam guardrails, cat's-eyes, swan-neck lamps)
// - Outer Ring Road / الدائري (42 m wide, 4.8 km x 4.8 km loop)
// - Urban city boulevards (32 m wide, painted curbs, traffic signals, roundabout intersection discs)
export const CITY_ROADS: CityRoadSegment[] = [
  // Grand central express highways crossing the entire 6.4 km city
  {
    orientation: 'ns',
    coord: 0,
    min: -3180,
    max: 3180,
    width: 44,
    kind: 'express',
    tier: 'highway',
    labelAr: 'المحور السريع المركزي (شمال - جنوب)',
  },
  {
    orientation: 'ew',
    coord: 0,
    min: -3180,
    max: 3180,
    width: 44,
    kind: 'express',
    tier: 'highway',
    labelAr: 'المحور السريع المركزي (شرق - غرب)',
  },

  // Outer Ring Road (الدائري) — 4.8 km x 4.8 km loop
  {
    orientation: 'ns',
    coord: -2400,
    min: -2400,
    max: 2400,
    width: 42,
    kind: 'express',
    tier: 'beltway',
    labelAr: 'الطريق الدائري الغربي',
  },
  {
    orientation: 'ns',
    coord: 2400,
    min: -2400,
    max: 2400,
    width: 42,
    kind: 'express',
    tier: 'beltway',
    labelAr: 'الطريق الدائري الشرقي',
  },
  {
    orientation: 'ew',
    coord: -2400,
    min: -2400,
    max: 2400,
    width: 42,
    kind: 'express',
    tier: 'beltway',
    labelAr: 'الطريق الدائري الشمالي',
  },
  {
    orientation: 'ew',
    coord: 2400,
    min: -2400,
    max: 2400,
    width: 42,
    kind: 'express',
    tier: 'beltway',
    labelAr: 'الطريق الدائري الجنوبي',
  },

  // North-South Urban Boulevards (forming 6 x 6 large buildable city blocks)
  ...[-1600, -800, 800, 1600].map(
    (x): CityRoadSegment => ({
      orientation: 'ns',
      coord: x,
      min: -2400,
      max: 2400,
      width: 32,
      kind: 'urban',
      tier: 'avenue',
      labelAr: 'شارع المدينة الرئيسي',
    })
  ),

  // East-West Urban Boulevards
  ...[-1600, -800, 800, 1600].map(
    (z): CityRoadSegment => ({
      orientation: 'ew',
      coord: z,
      min: -2400,
      max: 2400,
      width: 32,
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
}

export function getLocationLabelAr(x: number, z: number, _y = 0): string {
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

function createArenaGridTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#242933';
    g.fillRect(0, 0, 512, 512);

    // Subtle aggregate variation
    for (let i = 0; i < 1800; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 43758.5453) % 1;
      const x = Math.abs(rx) * 512;
      const y = Math.abs(ry) * 512;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      g.fillRect(x, y, 2, 2);
    }

    // Subtle city block grid lines
    g.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(148, 163, 184, 0.035)';
    g.lineWidth = 1;
    for (let p = 128; p < 512; p += 128) {
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, 512);
      g.stroke();
      g.beginPath();
      g.moveTo(0, p);
      g.lineTo(512, p);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(224, 224);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
}

export function buildOpenArenaWorld(scene: THREE.Scene, anisotropy = 4): CityWorld {
  const root = new THREE.Group();
  root.name = 'EgyptStyleCityRoads';
  scene.add(root);
  let disposed = false;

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
      normalScale: new THREE.Vector2(0.92, 0.92),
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
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.58,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // === 2. Road Surfaces, Gravel Shoulders & Painted Urban Curbs ===
  const roadGeos: GeoEntry[] = [];
  const repoRoadGeos: GeoEntry[] = [];
  const repoSidewalkGeos: GeoEntry[] = [];
  const repoGrassGeos: GeoEntry[] = [];
  const shoulderGeos: GeoEntry[] = [];
  const curbGeos: GeoEntry[] = [];

  const jerseyTransforms: [number, number, number][] = [];
  const guardrailTransforms: [number, number, number, 1 | -1][] = [];
  const lampTransforms: { x: number; z: number; rot: number }[] = [];
  const centerStudMatrices: THREE.Matrix4[] = [];
  const edgeStudMatrices: THREE.Matrix4[] = [];
  const trafficLightSpots: { x: number; z: number; rot: number; phaseB: boolean }[] = [];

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
    const subSegs = Math.max(1, Math.ceil(len / 400));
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

      // Repo american_road.glb UV-matched road ribbon (1 V cycle per ~0.93 * asphaltWidth)
      const rg = new THREE.PlaneGeometry(r.width, subLen + 2.5);
      rg.rotateX(-Math.PI / 2);
      const ruv = rg.attributes.uv;
      const repoRepY = subLen / (r.width * 0.93);
      for (let i = 0; i < ruv.count; i++) ruv.setY(i, ruv.getY(i) * repoRepY);
      repoRoadGeos.push([rg, mat4(mx, roadY, mz, 0, angle, 0)]);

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
    const studStep = r.kind === 'express' ? 42 : 36;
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
      for (let d = 80; d < len - 80; d += 22) {
        if (Math.floor(d / 22) % 9 === 0) continue; // crossover gap every ~198m
        const px = x1 + ux * d;
        const pz = z1 + uz * d;
        if (isNearJunction(px, pz, 48)) continue;
        jerseyTransforms.push([px, pz, angle]);
      }

      // Composite W-beam galvanized steel guardrails along outer highway shoulders
      for (let d = 72; d < len - 72; d += 24) {
        if (Math.floor(d / 24) % 10 === 0) continue;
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

    // Ornamental Egypt Swan-Neck Street Lamps alternating along both edges
    const lampStep = r.kind === 'express' ? 110 : 120;
    for (let d = 64; d < len - 64; d += lampStep) {
      const px = x1 + ux * d;
      const pz = z1 + uz * d;
      const side = ((Math.round(d / lampStep) % 2) * 2 - 1) as 1 | -1;
      const lx = px + nx * side * (hw + 0.9);
      const lz = pz + nz * side * (hw + 0.9);
      if (isNearJunction(lx, lz, 28)) continue;
      // Rotate local +X arm inward toward the road center (-nx * side, -nz * side)
      const rot = Math.atan2(nz * side, -nx * side);
      lampTransforms.push({ x: lx, z: lz, rot });
    }
  }

  // Urban Intersection Traffic Signal spots (clean corners around every boulevard crossing)
  for (const j of CITY_JUNCTIONS) {
    // Skip central spawn roundabout so the starting hero view is majestic & unobstructed
    if (j.x === 0 && j.z === 0) continue;
    const isOuterRing = Math.abs(j.x) === 2400 || Math.abs(j.z) === 2400;
    if (isOuterRing && (Math.abs(j.x) === 2400 && Math.abs(j.z) === 2400)) continue;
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

  // Pre-build repo UV-matched geometry buffers so the swap from initial road to GitHub road is instant
  const repoRoadGeometry = trackGeo(mergeGeoList(repoRoadGeos));
  const repoSidewalkGeometry = trackGeo(mergeGeoList(repoSidewalkGeos));
  const repoGrassGeometry = trackGeo(mergeGeoList(repoGrassGeos));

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
  loadRepoRoad()
    .then((gltf) => {
      if (disposed) return;
      let roadSrc: THREE.MeshStandardMaterial | null = null;
      let sidewalkSrc: THREE.MeshStandardMaterial | null = null;
      let grassSrc: THREE.MeshStandardMaterial | null = null;
      gltf.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        if (!m) return;
        const n = (m.name || '').toLowerCase();
        if (n.includes('road') && !roadSrc) roadSrc = m;
        else if (n.includes('sidewalk') && !sidewalkSrc) sidewalkSrc = m;
        else if (n.includes('grass') && !grassSrc) grassSrc = m;
      });
      if (!roadSrc) return;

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

      roadMesh.geometry = repoRoadGeometry;
      roadMesh.material = repoRoadMat;

      if (juncMesh) {
        const { material: repoJuncMat, ownTexture } = extractCleanAsphaltMaterial(repoRoadMat, anisotropy);
        trackMat(repoJuncMat);
        if (ownTexture) trackTex(ownTexture);
        juncMesh.material = repoJuncMat;
      }

      shoulderMesh.visible = false;

      if (sidewalkSrc) {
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

      if (grassSrc) {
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

    const jInst = new THREE.InstancedMesh(jerseyGeo, curbConcreteMat, jerseyTransforms.length);
    const jCapInst = new THREE.InstancedMesh(jCapGeo, jCapMat, jerseyTransforms.length);
    jInst.castShadow = true;
    jInst.receiveShadow = true;
    const obj = new THREE.Object3D();
    jerseyTransforms.forEach(([bx, bz, ba], idx) => {
      obj.position.set(bx, 0.08, bz);
      obj.rotation.set(0, ba, 0);
      obj.updateMatrix();
      jInst.setMatrixAt(idx, obj.matrix);
      jCapInst.setMatrixAt(idx, obj.matrix);
    });
    jInst.instanceMatrix.needsUpdate = true;
    jCapInst.instanceMatrix.needsUpdate = true;
    jInst.computeBoundingSphere();
    jCapInst.computeBoundingSphere();
    root.add(jInst, jCapInst);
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

    const beamInst = new THREE.InstancedMesh(beamGeo, beamMat, guardrailTransforms.length);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, guardrailTransforms.length);
    const reflInst = new THREE.InstancedMesh(reflGeo, reflAmberMat, guardrailTransforms.length);
    beamInst.castShadow = true;
    beamInst.receiveShadow = true;
    postInst.castShadow = true;
    const obj = new THREE.Object3D();
    guardrailTransforms.forEach(([gx, gz, angle, sgn], idx) => {
      obj.position.set(gx, 0, gz);
      obj.rotation.set(0, angle + (sgn > 0 ? Math.PI : 0), 0);
      obj.updateMatrix();
      beamInst.setMatrixAt(idx, obj.matrix);
      postInst.setMatrixAt(idx, obj.matrix);
      reflInst.setMatrixAt(idx, obj.matrix);
    });
    beamInst.instanceMatrix.needsUpdate = true;
    postInst.instanceMatrix.needsUpdate = true;
    reflInst.instanceMatrix.needsUpdate = true;
    beamInst.computeBoundingSphere();
    postInst.computeBoundingSphere();
    reflInst.computeBoundingSphere();
    root.add(beamInst, postInst, reflInst);
  }

  // === 7. Ornamental Egypt Swan-Neck Street Lamps + Night Light Pools & Volumetric Cones ===
  const lampArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 7.6, 0),
    new THREE.Vector3(0.45, 8.38, 0),
    new THREE.Vector3(1.25, 8.66, 0),
    new THREE.Vector3(2.05, 8.54, 0),
  ]);
  const rearArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 6.7, 0),
    new THREE.Vector3(-0.35, 7.25, 0),
    new THREE.Vector3(-0.95, 7.35, 0),
  ]);
  const poleGeo = trackGeo(
    mergeGeoList([
      // Hero-proportioned base & fluted plinth that stays sharp & readable from far down the highway
      [new THREE.CylinderGeometry(0.42, 0.52, 0.36, 10), mat4(0, 0.18, 0)],
      [new THREE.CylinderGeometry(0.28, 0.38, 1.15, 10), mat4(0, 0.92, 0)],
      [new THREE.TorusGeometry(0.29, 0.065, 8, 12).rotateX(Math.PI / 2), mat4(0, 1.52, 0)],
      [new THREE.CylinderGeometry(0.13, 0.22, 7.6, 12), mat4(0, 5.1, 0)],
      [new THREE.TorusGeometry(0.19, 0.048, 8, 12).rotateX(Math.PI / 2), mat4(0, 3.8, 0)],
      [new THREE.TorusGeometry(0.16, 0.048, 8, 12).rotateX(Math.PI / 2), mat4(0, 7.6, 0)],
      [new THREE.ConeGeometry(0.15, 0.65, 10), mat4(0, 9.05, 0)],
      [new THREE.TubeGeometry(lampArmCurve, 14, 0.088, 8, false), mat4(0, 0, 0)],
      [new THREE.TorusGeometry(0.46, 0.042, 6, 16, Math.PI * 1.6), mat4(0.55, 7.95, 0, 0, 0, 2.2)],
      [new THREE.ConeGeometry(0.60, 0.42, 10), mat4(2.12, 8.68, 0)],
      [new THREE.SphereGeometry(0.11, 10, 8), mat4(2.12, 8.94, 0)],
      [new THREE.TubeGeometry(rearArmCurve, 10, 0.056, 6, false), mat4(0, 0, 0)],
      [new THREE.SphereGeometry(0.22, 10, 8), mat4(-0.95, 7.15, 0)],
    ])
  );
  const headGeo = trackGeo(new THREE.BoxGeometry(1.12, 0.1, 0.42).translate(2.12, 8.42, 0));
  const poolGeo = trackGeo(new THREE.PlaneGeometry(18, 18).rotateX(-Math.PI / 2));
  const coneGeo = trackGeo(new THREE.CylinderGeometry(0.45, 4.4, 8.2, 12, 1, true).translate(2.05, 4.2, 0));

  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.32,
      metalness: 0.8,
      envMapIntensity: 1.4,
    })
  );
  const headMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2a303a }));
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
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampTransforms.length);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, lampTransforms.length);
    poleInst.castShadow = true;
    poleInst.receiveShadow = true;
    poolInst = new THREE.InstancedMesh(poolGeo, poolMat, lampTransforms.length);
    coneInst = new THREE.InstancedMesh(coneGeo, coneMat, lampTransforms.length);
    poolInst.visible = false;
    coneInst.visible = false;

    const obj = new THREE.Object3D();
    lampTransforms.forEach((l, idx) => {
      obj.position.set(l.x, 0, l.z);
      obj.rotation.set(0, l.rot, 0);
      obj.updateMatrix();
      poleInst.setMatrixAt(idx, obj.matrix);
      headInst.setMatrixAt(idx, obj.matrix);
      coneInst!.setMatrixAt(idx, obj.matrix);

      const gx = l.x + Math.cos(l.rot) * 2.05;
      const gz = l.z - Math.sin(l.rot) * 2.05;
      obj.position.set(gx, 0.16, gz);
      obj.rotation.set(0, 0, 0);
      obj.updateMatrix();
      poolInst!.setMatrixAt(idx, obj.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    poolInst.instanceMatrix.needsUpdate = true;
    coneInst.instanceMatrix.needsUpdate = true;
    poleInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    poolInst.computeBoundingSphere();
    coneInst.computeBoundingSphere();
    root.add(poleInst, headInst, poolInst, coneInst);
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

  if (trafficLightSpots.length > 0) {
    const tlMastMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.36,
        metalness: 0.8,
        envMapIntensity: 1.35,
      })
    );
    const tlMastGeo = trackGeo(
      mergeGeoList([
        [new THREE.CylinderGeometry(0.14, 0.19, 6.2, 7), mat4(0, 3.1, 0)],
        [new THREE.CylinderGeometry(0.09, 0.11, 4.4, 6), mat4(-2.0, 5.95, 0, 0, 0, Math.PI / 2)],
        [new THREE.BoxGeometry(0.55, 1.48, 0.46), mat4(-3.4, 5.42, 0)],
        [new THREE.BoxGeometry(0.42, 0.85, 0.34), mat4(0, 3.3, 0)],
      ])
    );
    const bulbGeo = trackGeo(new THREE.SphereGeometry(0.145, 8, 6));
    const obj = new THREE.Object3D();
    const tlMastInst = new THREE.InstancedMesh(tlMastGeo, tlMastMat, trafficLightSpots.length);
    tlMastInst.castShadow = true;
    tlMastInst.receiveShadow = true;
    trafficLightSpots.forEach((s, idx) => {
      obj.position.set(s.x, 0, s.z);
      obj.rotation.set(0, s.rot, 0);
      obj.updateMatrix();
      tlMastInst.setMatrixAt(idx, obj.matrix);
    });
    tlMastInst.instanceMatrix.needsUpdate = true;
    tlMastInst.computeBoundingSphere();
    root.add(tlMastInst);

    const addPhaseBulbs = (
      spots: typeof trafficLightSpots,
      rMat: THREE.MeshStandardMaterial,
      aMat: THREE.MeshStandardMaterial,
      gMat: THREE.MeshStandardMaterial
    ) => {
      if (!spots.length) return;
      const rI = new THREE.InstancedMesh(bulbGeo, rMat, spots.length);
      const aI = new THREE.InstancedMesh(bulbGeo, aMat, spots.length);
      const gI = new THREE.InstancedMesh(bulbGeo, gMat, spots.length);
      spots.forEach((s, idx) => {
        const cos = Math.cos(s.rot);
        const sin = Math.sin(s.rot);
        const wx = s.x - 3.4 * cos + 0.24 * sin;
        const wz = s.z + 3.4 * sin + 0.24 * cos;
        const place = (inst: THREE.InstancedMesh, ly: number) => {
          obj.position.set(wx, ly, wz);
          obj.rotation.set(0, s.rot, 0);
          obj.updateMatrix();
          inst.setMatrixAt(idx, obj.matrix);
        };
        place(rI, 5.84);
        place(aI, 5.42);
        place(gI, 5.0);
      });
      [rI, aI, gI].forEach((inst) => {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        root.add(inst);
      });
    };
    addPhaseBulbs(
      trafficLightSpots.filter((s) => !s.phaseB),
      tlRedMatA,
      tlAmberMatA,
      tlGreenMatA
    );
    addPhaseBulbs(
      trafficLightSpots.filter((s) => s.phaseB),
      tlRedMatB,
      tlAmberMatB,
      tlGreenMatB
    );
  }

  // === 9. Base Ground Plane & Low Perimeter Curb ===
  const groundTex = trackTex(createArenaGridTexture(anisotropy));
  const groundGeo = trackGeo(new THREE.PlaneGeometry(12800, 12800));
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

  return {
    fuelStations: [],
    checkpoints: [],
    solids: {},
    speedBumps: [],
    challengeGates: [],
    checkLampHit: (_px: number, _pz: number, _speedMs: number, vx: number, vz: number) => ({
      hit: false,
      vx,
      vz,
    }),
    setDrawDistance: () => {},
    setDayNightState: (nightBlend: number, goldenBlend: number) => {
      const nightGlow = Math.max(0, Math.min(1, nightBlend + goldenBlend * 0.4));
      const showLamps = nightGlow > 0.03;
      if (poolInst) poolInst.visible = showLamps;
      if (coneInst) coneInst.visible = showLamps;
      poolMat.opacity = nightGlow * 0.36;
      coneMat.opacity = nightGlow * 0.075;
      headMat.color.setHex(showLamps ? 0xffe8ba : 0x22262e);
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
    update: (_dt: number, now: number) => {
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
