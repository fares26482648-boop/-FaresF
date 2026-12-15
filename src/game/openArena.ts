import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { addRoadGrain } from './detail';

export const WORLD_MIN_X = -2000;
export const WORLD_MAX_X = 2000;
export const WORLD_MIN_Z = -2000;
export const WORLD_MAX_Z = 2000;

export const PLAY_MIN_X = -1960;
export const PLAY_MAX_X = 1960;
export const PLAY_MIN_Z = -1960;
export const PLAY_MAX_Z = 1960;

// The supplied road asset from the user's GitHub repository.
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

interface RoadChainSpec {
  prototype: THREE.Group;
  stepX: number;
  stepZ: number;
}

// Scale multipliers applied on top of the GLB's native 0.01 scale:
// - WIDTH_SCALE = 0.075 => ~21.3 m asphalt, ~31 m with sidewalks, ~54 m with grass shoulders
// - LENGTH_SCALE = 0.04 => ~400 m per section; 7 chained sections => ~2.8 km continuous road
const ROAD_WIDTH_SCALE = 0.075;
const ROAD_LENGTH_SCALE = 0.04;
const ROAD_CHAIN_COUNT = 7;

function getLayerY(matName: string): number {
  const n = matName.toLowerCase();
  if (n.includes('road')) return 0.095;
  if (n.includes('sidewalk')) return 0.078;
  return 0.058; // grass / outer shoulder
}

function buildArenaRoadPrototype(
  gltf: GLTF,
  anisotropy: number,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): RoadChainSpec {
  const source = gltf.scene.clone(true);
  source.updateMatrixWorld(true);

  const baked: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    matName: string;
  }> = [];

  let roadMinZ = Infinity;
  let roadMaxZ = -Infinity;
  let midSumX = 0;
  let midCount = 0;
  let startSumX = 0;
  let startSumZ = 0;
  let startCount = 0;
  let endSumX = 0;
  let endSumZ = 0;
  let endCount = 0;

  source.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat) return;
    const matName = mat.name || '';
    baked.push({ geometry, material: mat, matName });

    if (matName.toLowerCase().includes('road')) {
      const pos = geometry.getAttribute('position');
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          const z = pos.getZ(i);
          if (z < roadMinZ) roadMinZ = z;
          if (z > roadMaxZ) roadMaxZ = z;
        }
      }
    }
  });

  if (baked.length === 0 || !Number.isFinite(roadMinZ)) {
    throw new Error('American road GLB contains no renderable road meshes');
  }

  // Compute exact road centerline at the middle (for spawn at 0,0,0) and at both ends (for seamless chaining)
  const midZ = (roadMinZ + roadMaxZ) * 0.5;
  const band = (roadMaxZ - roadMinZ) * 0.02;
  for (const item of baked) {
    if (!item.matName.toLowerCase().includes('road')) continue;
    const pos = item.geometry.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(z - midZ) <= band) {
        midSumX += x;
        midCount++;
      }
      if (z <= roadMinZ + band) {
        startSumX += x;
        startSumZ += z;
        startCount++;
      }
      if (z >= roadMaxZ - band) {
        endSumX += x;
        endSumZ += z;
        endCount++;
      }
    }
  }

  const centerX = midCount > 0 ? midSumX / midCount : 0;
  const centerZ = midZ;
  const stepX =
    endCount > 0 && startCount > 0
      ? (endSumX / endCount - startSumX / startCount) * ROAD_WIDTH_SCALE
      : 0;
  const stepZ =
    endCount > 0 && startCount > 0
      ? (endSumZ / endCount - startSumZ / startCount) * ROAD_LENGTH_SCALE
      : (roadMaxZ - roadMinZ) * ROAD_LENGTH_SCALE;

  const prototype = new THREE.Group();
  const maxAniso = Math.max(1, Math.min(16, Math.round(anisotropy)));

  for (const item of baked) {
    const geometry = item.geometry;
    const position = geometry.getAttribute('position');
    const layerY = getLayerY(item.matName);
    if (position) {
      for (let i = 0; i < position.count; i++) {
        const x = (position.getX(i) - centerX) * ROAD_WIDTH_SCALE;
        const z = (position.getZ(i) - centerZ) * ROAD_LENGTH_SCALE;
        position.setXYZ(i, x, layerY, z);
      }
      position.needsUpdate = true;
    }

    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometries.push(geometry);

    const mat = item.material.clone() as THREE.MeshStandardMaterial;
    mat.side = THREE.DoubleSide;
    mat.polygonOffset = true;
    if (item.matName.toLowerCase().includes('road')) {
      mat.polygonOffsetFactor = -3;
      mat.polygonOffsetUnits = -3;
    } else if (item.matName.toLowerCase().includes('sidewalk')) {
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
    } else {
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
    }
    for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
      if (map) {
        map.anisotropy = maxAniso;
        map.needsUpdate = true;
      }
    }
    materials.push(mat);

    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    prototype.add(mesh);
  }

  return { prototype, stepX, stepZ };
}

function addChainedGitHubRoad(target: THREE.Group, spec: RoadChainSpec): void {
  const half = Math.floor(ROAD_CHAIN_COUNT / 2);
  // Slight 0.996 overlap factor seals the joints between consecutive copies with zero gap.
  const dx = spec.stepX * 0.996;
  const dz = spec.stepZ * 0.996;
  for (let i = -half; i <= half; i++) {
    const segment = i === 0 ? spec.prototype : spec.prototype.clone(true);
    segment.position.set(i * dx, 0, i * dz);
    target.add(segment);
  }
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

export function getLocationLabelAr(_x: number, _z: number, _y = 0): string {
  return 'الساحة المفتوحة';
}

export function getRoadElevationAt(_x: number, _z: number, _curY = 0): number {
  return 0;
}

export function getRoadSurfaceY(_x: number, _z: number): number {
  return 0.04;
}

export function getMinRoadDistance(_x: number, _z: number): { dist: number } {
  return { dist: 0 };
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

    // Subtle proving-ground grid lines
    g.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(148, 163, 184, 0.04)';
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
  tex.repeat.set(140, 140);
  tex.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  return tex;
}

export function buildOpenArenaWorld(scene: THREE.Scene, anisotropy = 4): CityWorld {
  const root = new THREE.Group();
  scene.add(root);
  let disposed = false;
  const roadGeometries: THREE.BufferGeometry[] = [];
  const roadMaterials: THREE.Material[] = [];
  const roadRoot = new THREE.Group();
  roadRoot.name = 'AmericanRoadCourse';
  root.add(roadRoot);

  loadArenaRoad()
    .then((gltf) => {
      if (disposed) return;
      const spec = buildArenaRoadPrototype(gltf, anisotropy, roadGeometries, roadMaterials);
      addChainedGitHubRoad(roadRoot, spec);
    })
    .catch((error) => console.warn('American road asset failed to load', error));

  const tex = createArenaGridTexture(anisotropy);
  const groundGeo = new THREE.PlaneGeometry(8000, 8000);
  const groundMat = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
  });
  addRoadGrain(groundMat);

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = false;
  root.add(ground);

  // Subtle center start circle marking at (0, 0)
  const padGeo = new THREE.RingGeometry(14.5, 15.2, 64);
  const padMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide,
  });
  const padMesh = new THREE.Mesh(padGeo, padMat);
  padMesh.rotation.x = -Math.PI / 2;
  padMesh.position.y = 0.025;
  root.add(padMesh);

  // Low outer perimeter curb marking the open arena bounds
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
    metalness: 0.1,
  });
  const wallN = new THREE.BoxGeometry(4000, 0.9, 2.0);
  const wallE = new THREE.BoxGeometry(2.0, 0.9, 4000);

  const nMesh = new THREE.Mesh(wallN, curbMat);
  nMesh.position.set(0, 0.45, WORLD_MIN_Z);
  const sMesh = new THREE.Mesh(wallN, curbMat);
  sMesh.position.set(0, 0.45, WORLD_MAX_Z);
  const wMesh = new THREE.Mesh(wallE, curbMat);
  wMesh.position.set(WORLD_MIN_X, 0.45, 0);
  const eMesh = new THREE.Mesh(wallE, curbMat);
  eMesh.position.set(WORLD_MAX_X, 0.45, 0);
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
    setDayNightState: () => {},
    setTextureAnisotropy: (a: number) => {
      tex.anisotropy = Math.max(1, Math.min(16, Math.round(a)));
      tex.needsUpdate = true;
    },
    update: () => {},
    dispose: () => {
      disposed = true;
      scene.remove(root);
      roadGeometries.forEach((g) => g.dispose());
      roadGeometries.length = 0;
      roadMaterials.forEach((m) => m.dispose());
      roadMaterials.length = 0;
      groundGeo.dispose();
      groundMat.dispose();
      tex.dispose();
      padGeo.dispose();
      padMat.dispose();
      curbMat.dispose();
      wallN.dispose();
      wallE.dispose();
    },
  };
}
