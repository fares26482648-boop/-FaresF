import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { addRoadGrain } from './detail';

// Expanded 8 km x 8 km mega-city proving ground ready for large districts & skylines
export const WORLD_MIN_X = -4000;
export const WORLD_MAX_X = 4000;
export const WORLD_MIN_Z = -4000;
export const WORLD_MAX_Z = 4000;

export const PLAY_MIN_X = -3940;
export const PLAY_MAX_X = 3940;
export const PLAY_MIN_Z = -3940;
export const PLAY_MAX_Z = 3940;

export interface ArenaRoadDef {
  id: string;
  nameAr: string;
  kind: 'grand' | 'arterial' | 'beltway';
  axis: 'x' | 'z';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

// 5 x 5 fully connected mega-city boulevard network (68 km total, ZERO dead ends)
// Forms 16 massive 1.7 km x 1.7 km buildable city blocks with 25 crisp intersections.
export const ARENA_GRID_COORDS = [-3400, -1700, 0, 1700, 3400] as const;

export function getGridLineWidth(coord: number): number {
  if (coord === 0) return 52; // Grand central 8-lane super-boulevard
  if (Math.abs(coord) === 3400) return 48; // Wide outer mega-city beltway
  return 44; // Wide mid-city arterial boulevard
}

function getGridLineName(axis: 'x' | 'z', coord: number): string {
  if (axis === 'z') {
    if (coord === 0) return 'المحور المركزي الكبير (شمال - جنوب)';
    if (coord === -3400) return 'الطريق الدائري الغربي الخارجي';
    if (coord === 3400) return 'الطريق الدائري الشرقي الخارجي';
    return coord < 0 ? 'بوليفارد غرب المدينة' : 'بوليفارد شرق المدينة';
  }
  if (coord === 0) return 'المحور المركزي الكبير (شرق - غرب)';
  if (coord === -3400) return 'الطريق الدائري الشمالي الخارجي';
  if (coord === 3400) return 'الطريق الدائري الجنوبي الخارجي';
  return coord < 0 ? 'بوليفارد شمال المدينة' : 'بوليفارد جنوب المدينة';
}

function getGridLineKind(coord: number): ArenaRoadDef['kind'] {
  if (coord === 0) return 'grand';
  if (Math.abs(coord) === 3400) return 'beltway';
  return 'arterial';
}

export const ARENA_ROADS: ArenaRoadDef[] = [
  // North-South highways (running along Z)
  ...ARENA_GRID_COORDS.map((x) => ({
    id: `ns_${x}`,
    nameAr: getGridLineName('z', x),
    kind: getGridLineKind(x),
    axis: 'z' as const,
    x1: x,
    z1: -3400,
    x2: x,
    z2: 3400,
    width: getGridLineWidth(x),
  })),
  // East-West highways (running along X)
  ...ARENA_GRID_COORDS.map((z) => ({
    id: `ew_${z}`,
    nameAr: getGridLineName('x', z),
    kind: getGridLineKind(z),
    axis: 'x' as const,
    x1: -3400,
    z1: z,
    x2: 3400,
    z2: z,
    width: getGridLineWidth(z),
  })),
];

interface RoadSpan {
  cx: number;
  cz: number;
  len: number;
  width: number;
  rotY: number;
}

interface IntersectionNode {
  x: number;
  z: number;
  wX: number; // width of the N-S road passing through X
  wZ: number; // width of the E-W road passing through Z
  size: number;
}

const INTERSECTIONS: IntersectionNode[] = [];
const ROAD_SPANS: RoadSpan[] = [];

for (const x of ARENA_GRID_COORDS) {
  const wX = getGridLineWidth(x);
  for (const z of ARENA_GRID_COORDS) {
    const wZ = getGridLineWidth(z);
    INTERSECTIONS.push({
      x,
      z,
      wX,
      wZ,
      size: Math.max(wX, wZ),
    });
  }
}

// Build exact straight spans strictly between intersection plaza edges (zero crossing overlap)
for (const x of ARENA_GRID_COORDS) {
  const width = getGridLineWidth(x);
  for (let i = 0; i < ARENA_GRID_COORDS.length - 1; i++) {
    const zA = ARENA_GRID_COORDS[i];
    const zB = ARENA_GRID_COORDS[i + 1];
    const padA = getGridLineWidth(zA) * 0.5;
    const padB = getGridLineWidth(zB) * 0.5;
    const startZ = zA + padA;
    const endZ = zB - padB;
    const len = endZ - startZ;
    if (len <= 1) continue;
    ROAD_SPANS.push({
      cx: x,
      cz: (startZ + endZ) * 0.5,
      len,
      width,
      rotY: 0, // runs along Z
    });
  }
}

for (const z of ARENA_GRID_COORDS) {
  const width = getGridLineWidth(z);
  for (let i = 0; i < ARENA_GRID_COORDS.length - 1; i++) {
    const xA = ARENA_GRID_COORDS[i];
    const xB = ARENA_GRID_COORDS[i + 1];
    const padA = getGridLineWidth(xA) * 0.5;
    const padB = getGridLineWidth(xB) * 0.5;
    const startX = xA + padA;
    const endX = xB - padB;
    const len = endX - startX;
    if (len <= 1) continue;
    ROAD_SPANS.push({
      cx: (startX + endX) * 0.5,
      cz: z,
      len,
      width,
      rotY: Math.PI / 2, // runs along X
    });
  }
}

// The user's road asset in their GitHub repository.
const arenaRoadLoader = new GLTFLoader();
let arenaRoadLoad: Promise<GLTF> | null = null;

function loadArenaRoad(): Promise<GLTF> {
  if (!arenaRoadLoad) {
    arenaRoadLoad = arenaRoadLoader.loadAsync(
      'https://raw.githubusercontent.com/fares26482648-boop/-FaresF/main/assets/american_road.glb'
    );
    arenaRoadLoad.catch(() => {
      arenaRoadLoad = null;
    });
  }
  return arenaRoadLoad;
}

interface NormalizedRoadPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

function buildNormalizedRoadParts(
  gltf: GLTF,
  anisotropy: number,
  geometries: THREE.BufferGeometry[]
): { parts: NormalizedRoadPart[]; nativeLen: number; nativeWidth: number } {
  const source = gltf.scene.clone(true);
  source.scale.setScalar(0.01);
  source.updateMatrixWorld(true);

  const rawParts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }> = [];
  const bounds = new THREE.Box3();
  source.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingBox();
    if (geometry.boundingBox) bounds.union(geometry.boundingBox);
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat) rawParts.push({ geometry, material: mat });
  });

  if (rawParts.length === 0 || bounds.isEmpty()) {
    throw new Error('American road GLB contains no renderable meshes');
  }

  const sizeX = Math.max(0.001, bounds.max.x - bounds.min.x);
  const sizeZ = Math.max(0.001, bounds.max.z - bounds.min.z);
  const swapXZ = sizeX > sizeZ; // Auto-align road length along local Z
  const nativeWidth = swapXZ ? sizeZ : sizeX;
  const nativeLen = swapXZ ? sizeX : sizeZ;

  const centerX = (bounds.min.x + bounds.max.x) * 0.5;
  const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
  const minY = bounds.min.y;
  const parts: NormalizedRoadPart[] = [];
  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

  for (const item of rawParts) {
    const geometry = item.geometry;
    const position = geometry.getAttribute('position');
    if (position) {
      for (let i = 0; i < position.count; i++) {
        const px = position.getX(i) - centerX;
        const pz = -(position.getZ(i) - centerZ);
        const py = position.getY(i);

        // Normalize horizontally to [-0.5, 0.5] so InstancedMesh scales exact road width & length.
        const lx = (swapXZ ? pz : px) / nativeWidth;
        const lz = (swapXZ ? px : pz) / nativeLen;
        // Preserve subtle surface height relief (curbs/sidewalks/markings) without snagging cars.
        const relief = Math.min(0.11, Math.max(0, (py - minY) * 0.14));
        position.setXYZ(i, lx, 0.068 + relief, lz);
      }
      position.needsUpdate = true;
    }

    // Reverse triangle winding after the Y-up horizontal flip so road tops stay front-facing.
    const index = geometry.getIndex();
    if (index) {
      for (let i = 0; i + 2 < index.count; i += 3) {
        const b = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, b);
      }
      index.needsUpdate = true;
    } else if (position) {
      const indices = Array.from({ length: position.count }, (_, i) => i);
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const b = indices[i + 1];
        indices[i + 1] = indices[i + 2];
        indices[i + 2] = b;
      }
      geometry.setIndex(indices);
    }

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometries.push(geometry);

    const mat = item.material as THREE.MeshStandardMaterial;
    mat.side = THREE.DoubleSide;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
    if (mat.roughness !== undefined) mat.roughness = Math.max(0.68, mat.roughness);
    for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
      if (map) {
        map.anisotropy = maxAniso;
        map.needsUpdate = true;
      }
    }

    parts.push({ geometry, material: mat });
  }

  return { parts, nativeLen, nativeWidth };
}

function createProceduralRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    // Wide sidewalk / shoulder margins
    g.fillStyle = '#475569';
    g.fillRect(0, 0, 512, 512);

    // Asphalt highway carriageways
    g.fillStyle = '#1f242d';
    g.fillRect(36, 0, 440, 512);

    // Subtle aggregate grain across asphalt
    for (let i = 0; i < 2400; i++) {
      const x = 36 + Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * 440;
      const y = Math.abs((Math.sin(i * 78.233) * 43758.5453) % 1) * 512;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      g.fillRect(x, y, 2, 2);
    }

    // Raised curb edge contrast strips
    g.fillStyle = '#94a3b8';
    g.fillRect(30, 0, 6, 512);
    g.fillRect(476, 0, 6, 512);

    // Solid white shoulder lines
    g.fillStyle = 'rgba(241, 245, 249, 0.9)';
    g.fillRect(48, 0, 6, 512);
    g.fillRect(458, 0, 6, 512);

    // Double yellow center median divider
    g.fillStyle = '#eab308';
    g.fillRect(249, 0, 5, 512);
    g.fillRect(258, 0, 5, 512);

    // Dashed multi-lane dividers (3 lanes each direction)
    g.fillStyle = 'rgba(248, 250, 252, 0.82)';
    const laneXs = [116, 183, 329, 396];
    for (const lx of laneXs) {
      for (let y = 16; y < 512; y += 64) {
        g.fillRect(lx - 2, y, 4, 34);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 20);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
}

function createIntersectionTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g) {
    // Rich dark asphalt plaza matching the highways
    g.fillStyle = '#1e232c';
    g.fillRect(0, 0, 512, 512);

    // Subtle aggregate texture
    for (let i = 0; i < 1800; i++) {
      const x = Math.abs((Math.sin(i * 19.31) * 43758.5453) % 1) * 512;
      const y = Math.abs((Math.sin(i * 91.7) * 43758.5453) % 1) * 512;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
      g.fillRect(x, y, 2, 2);
    }

    // Corner sidewalk curb quarters
    const r = 42;
    g.fillStyle = '#475569';
    g.strokeStyle = '#cbd5e1';
    g.lineWidth = 4;
    for (const [cx, cy, sa, ea] of [
      [0, 0, 0, Math.PI / 2],
      [512, 0, Math.PI / 2, Math.PI],
      [512, 512, Math.PI, Math.PI * 1.5],
      [0, 512, Math.PI * 1.5, Math.PI * 2],
    ] as const) {
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, r, sa, ea);
      g.closePath();
      g.fill();
      g.stroke();
    }

    // Crisp white zebra crosswalk bars on all 4 approaches
    g.fillStyle = 'rgba(241, 245, 249, 0.85)';
    for (let p = 68; p <= 444; p += 28) {
      // North & South
      g.fillRect(p, 16, 14, 42);
      g.fillRect(p, 454, 14, 42);
      // West & East
      g.fillRect(16, p, 42, 14);
      g.fillRect(454, p, 42, 14);
    }

    // Stop bars
    g.fillStyle = 'rgba(248, 250, 252, 0.78)';
    g.fillRect(58, 66, 396, 6);
    g.fillRect(58, 440, 396, 6);
    g.fillRect(66, 58, 6, 396);
    g.fillRect(440, 58, 6, 396);

    // Subtle yellow junction box marking
    g.strokeStyle = 'rgba(234, 179, 8, 0.45)';
    g.lineWidth = 5;
    g.strokeRect(108, 108, 296, 296);
    g.beginPath();
    g.moveTo(108, 108);
    g.lineTo(404, 404);
    g.moveTo(404, 108);
    g.lineTo(108, 404);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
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

    // Subtle urban plot grid lines for future city blocks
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
  tex.repeat.set(220, 220);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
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

export function getMinRoadDistance(x: number, z: number): { dist: number; road?: ArenaRoadDef } {
  let bestDist = Infinity;
  let bestRoad: ArenaRoadDef | undefined;

  for (let i = 0; i < ARENA_ROADS.length; i++) {
    const r = ARENA_ROADS[i];
    const d =
      r.axis === 'z'
        ? Math.hypot(x - r.x1, Math.max(0, Math.abs(z) - 3400)) - r.width * 0.5
        : Math.hypot(Math.max(0, Math.abs(x) - 3400), z - r.z1) - r.width * 0.5;
    if (d < bestDist) {
      bestDist = d;
      bestRoad = r;
    }
  }
  return { dist: bestDist, road: bestRoad };
}

export function getLocationLabelAr(x: number, z: number, _y = 0): string {
  const { dist, road } = getMinRoadDistance(x, z);
  if (Math.hypot(x, z) < 42) {
    return 'الميدان المركزي — تقاطع المحاور الكبرى';
  }
  if (road && dist < 8) {
    return road.nameAr;
  }
  const ns = z < 0 ? 'شمال' : 'جنوب';
  const ew = x < 0 ? 'غرب' : 'شرق';
  return `منطقة توسعة المدينة (${ns} ${ew})`;
}

export function getRoadElevationAt(_x: number, _z: number, _curY = 0): number {
  return 0;
}

export function getRoadSurfaceY(x: number, z: number): number {
  const { dist } = getMinRoadDistance(x, z);
  return dist <= 0 ? 0.068 : 0.0;
}

function buildStreetLampInstancing(
  parent: THREE.Group,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): { bulbMat: THREE.MeshStandardMaterial } {
  // Place sleek twin-arm steel streetlamps outside every highway shoulder (never blocking turns)
  const positions: Array<{ x: number; z: number; rotY: number }> = [];
  const spacing = 180;
  for (const span of ROAD_SPANS) {
    const sideOffset = span.width * 0.5 + 3.2;
    const count = Math.floor((span.len - 90) / spacing);
    if (count < 1) continue;
    const startOff = -((count - 1) * spacing) * 0.5;
    for (let i = 0; i < count; i++) {
      const along = startOff + i * spacing;
      for (const side of [-1, 1] as const) {
        if (span.rotY === 0) {
          positions.push({
            x: span.cx + side * sideOffset,
            z: span.cz + along,
            rotY: side === -1 ? 0 : Math.PI,
          });
        } else {
          positions.push({
            x: span.cx + along,
            z: span.cz + side * sideOffset,
            rotY: side === -1 ? -Math.PI / 2 : Math.PI / 2,
          });
        }
      }
    }
  }

  const total = positions.length;
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.72,
    roughness: 0.38,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.25,
    roughness: 0.78,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: 0xffc773,
    emissiveIntensity: 0.15,
    roughness: 0.18,
    metalness: 0.05,
  });
  materials.push(poleMat, baseMat, bulbMat);

  const baseGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.9, 6);
  const shaftGeo = new THREE.CylinderGeometry(0.11, 0.19, 10.2, 6);
  const armGeo = new THREE.BoxGeometry(2.6, 0.14, 0.14);
  const headGeo = new THREE.BoxGeometry(0.85, 0.16, 0.34);
  geometries.push(baseGeo, shaftGeo, armGeo, headGeo);

  const bases = new THREE.InstancedMesh(baseGeo, baseMat, total);
  const shafts = new THREE.InstancedMesh(shaftGeo, poleMat, total);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, total);
  const heads = new THREE.InstancedMesh(headGeo, bulbMat, total);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < total; i++) {
    const p = positions[i];
    dummy.rotation.set(0, p.rotY, 0);

    dummy.position.set(p.x, 0.45, p.z);
    dummy.updateMatrix();
    bases.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, 5.5, p.z);
    dummy.updateMatrix();
    shafts.setMatrixAt(i, dummy.matrix);

    const cos = Math.cos(p.rotY);
    const sin = Math.sin(p.rotY);
    dummy.position.set(p.x + cos * 1.25, 10.55, p.z - sin * 1.25);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x + cos * 2.25, 10.42, p.z - sin * 2.25);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);
  }

  for (const im of [bases, shafts, arms, heads]) {
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = false;
    im.computeBoundingSphere();
    parent.add(im);
  }

  return { bulbMat };
}

export function buildOpenArenaWorld(scene: THREE.Scene, anisotropy = 4): CityWorld {
  const root = new THREE.Group();
  scene.add(root);
  let disposed = false;

  const roadGeometries: THREE.BufferGeometry[] = [];
  const roadMaterials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // 1. Massive flat city ground plane (12 km x 12 km including distant horizon apron)
  const tex = createArenaGridTexture(anisotropy);
  textures.push(tex);
  const groundGeo = new THREE.PlaneGeometry(12000, 12000);
  const groundMat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
  });
  addRoadGrain(groundMat);
  roadGeometries.push(groundGeo);
  roadMaterials.push(groundMat);

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = false;
  root.add(ground);

  // 2. Immediate procedural multi-lane highway network (visible immediately while GLB downloads)
  const procRoadTex = createProceduralRoadTexture(anisotropy);
  textures.push(procRoadTex);
  const procRoadGeo = new THREE.PlaneGeometry(1, 1);
  procRoadGeo.rotateX(-Math.PI / 2);
  const procRoadMat = new THREE.MeshStandardMaterial({
    map: procRoadTex,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  addRoadGrain(procRoadMat);
  roadGeometries.push(procRoadGeo);
  roadMaterials.push(procRoadMat);

  const procRoadsMesh = new THREE.InstancedMesh(procRoadGeo, procRoadMat, ROAD_SPANS.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ROAD_SPANS.length; i++) {
    const s = ROAD_SPANS[i];
    dummy.position.set(s.cx, 0.045, s.cz);
    dummy.rotation.set(0, s.rotY, 0);
    dummy.scale.set(s.width, 1, s.len + 0.5);
    dummy.updateMatrix();
    procRoadsMesh.setMatrixAt(i, dummy.matrix);
  }
  procRoadsMesh.instanceMatrix.needsUpdate = true;
  procRoadsMesh.computeBoundingSphere();
  root.add(procRoadsMesh);

  // 3. Seamless 25 intersection plazas connecting all crossing boulevards with crosswalks
  const interTex = createIntersectionTexture(anisotropy);
  textures.push(interTex);
  const interGeo = new THREE.PlaneGeometry(1, 1);
  interGeo.rotateX(-Math.PI / 2);
  const interMat = new THREE.MeshStandardMaterial({
    map: interTex,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  addRoadGrain(interMat);
  roadGeometries.push(interGeo);
  roadMaterials.push(interMat);

  const interMesh = new THREE.InstancedMesh(interGeo, interMat, INTERSECTIONS.length);
  for (let i = 0; i < INTERSECTIONS.length; i++) {
    const node = INTERSECTIONS[i];
    dummy.position.set(node.x, 0.075, node.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(node.wX + 0.6, 1, node.wZ + 0.6);
    dummy.updateMatrix();
    interMesh.setMatrixAt(i, dummy.matrix);
  }
  interMesh.instanceMatrix.needsUpdate = true;
  interMesh.computeBoundingSphere();
  root.add(interMesh);

  // 4. User's real american_road.glb widened & tiled continuously across all 68 km of straight spans via InstancedMesh
  const roadRoot = new THREE.Group();
  roadRoot.name = 'AmericanRoadCourse';
  root.add(roadRoot);

  loadArenaRoad()
    .then((gltf) => {
      if (disposed) return;
      const { parts, nativeLen } = buildNormalizedRoadParts(gltf, anisotropy, roadGeometries);
      const segTargetLen = Math.max(80, Math.min(130, nativeLen > 10 ? nativeLen : 100));

      const transforms: THREE.Matrix4[] = [];
      const mObj = new THREE.Object3D();
      for (const span of ROAD_SPANS) {
        const segCount = Math.max(1, Math.round(span.len / segTargetLen));
        const actualSegLen = span.len / segCount;
        const cos = Math.cos(span.rotY);
        const sin = Math.sin(span.rotY);
        for (let i = 0; i < segCount; i++) {
          const along = -span.len * 0.5 + (i + 0.5) * actualSegLen;
          mObj.position.set(
            span.cx + sin * along,
            0,
            span.cz + cos * along
          );
          mObj.rotation.set(0, span.rotY, 0);
          // Slight 0.4 m overlap fuses adjacent GLB sections with zero visible seams
          mObj.scale.set(span.width, 1, actualSegLen + 0.4);
          mObj.updateMatrix();
          transforms.push(mObj.matrix.clone());
        }
      }

      for (const part of parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
        for (let i = 0; i < transforms.length; i++) {
          inst.setMatrixAt(i, transforms[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.castShadow = false;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        roadRoot.add(inst);
      }
      // Hide procedural base asphalt now that the user's real widened GLB road network is mounted
      procRoadsMesh.visible = false;
    })
    .catch((error) => console.warn('American road asset failed to load, keeping procedural highway', error));

  // 5. Sleek instanced highway streetlamps lining the mega-city corridors
  const { bulbMat } = buildStreetLampInstancing(root, roadGeometries, roadMaterials);

  // 6. Central spawn roundabout ring marking at (0, 0)
  const padGeo = new THREE.RingGeometry(15.5, 16.4, 64);
  const padMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  roadGeometries.push(padGeo);
  roadMaterials.push(padMat);
  const padMesh = new THREE.Mesh(padGeo, padMat);
  padMesh.rotation.x = -Math.PI / 2;
  padMesh.position.y = 0.095;
  root.add(padMesh);

  // 7. Outer perimeter curb marking the expanded 8 km x 8 km mega-city bounds
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
    metalness: 0.1,
  });
  const worldSpan = WORLD_MAX_X - WORLD_MIN_X;
  const wallN = new THREE.BoxGeometry(worldSpan, 1.1, 2.4);
  const wallE = new THREE.BoxGeometry(2.4, 1.1, worldSpan);
  roadGeometries.push(wallN, wallE);
  roadMaterials.push(curbMat);

  const nMesh = new THREE.Mesh(wallN, curbMat);
  nMesh.position.set(0, 0.55, WORLD_MIN_Z);
  const sMesh = new THREE.Mesh(wallN, curbMat);
  sMesh.position.set(0, 0.55, WORLD_MAX_Z);
  const wMesh = new THREE.Mesh(wallE, curbMat);
  wMesh.position.set(WORLD_MIN_X, 0.55, 0);
  const eMesh = new THREE.Mesh(wallE, curbMat);
  eMesh.position.set(WORLD_MAX_X, 0.55, 0);
  root.add(nMesh, sMesh, wMesh, eMesh);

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
      const glow = THREE.MathUtils.clamp(nightBlend * 2.8 + goldenBlend * 0.9, 0.12, 3.0);
      if (Math.abs(bulbMat.emissiveIntensity - glow) > 0.04) {
        bulbMat.emissiveIntensity = glow;
      }
    },
    setTextureAnisotropy: (a: number) => {
      const clamped = Math.max(1, Math.min(16, Math.round(a)));
      for (const t of textures) {
        t.anisotropy = clamped;
        t.needsUpdate = true;
      }
    },
    update: () => {},
    dispose: () => {
      disposed = true;
      scene.remove(root);
      roadGeometries.forEach((g) => g.dispose());
      roadGeometries.length = 0;
      roadMaterials.forEach((m) => m.dispose());
      roadMaterials.length = 0;
      textures.forEach((t) => t.dispose());
      textures.length = 0;
    },
  };
}
