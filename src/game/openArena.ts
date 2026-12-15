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


// The supplied road asset is Z-up internally. GLTFLoader applies its authored
// node transform; bake that transform once, normalize its scale, and level the
// roadway so the existing flat-ground vehicle physics stays aligned with it.
const arenaRoadLoader = new GLTFLoader();
let arenaRoadLoad: Promise<GLTF> | null = null;

function loadArenaRoad(): Promise<GLTF> {
  if (!arenaRoadLoad) {
    arenaRoadLoad = arenaRoadLoader.loadAsync(`${import.meta.env.BASE_URL}assets/american_road.glb`);
    arenaRoadLoad.catch(() => {
      arenaRoadLoad = null;
    });
  }
  return arenaRoadLoad;
}

function buildArenaRoadPrototype(
  gltf: GLTF,
  anisotropy: number,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const source = gltf.scene.clone(true);
  source.scale.setScalar(0.01);
  source.updateMatrixWorld(true);

  const prototype = new THREE.Group();
  source.traverse((object) => {
    const sourceMesh = object as THREE.Mesh;
    if (!sourceMesh.isMesh || !sourceMesh.geometry) return;

    const geometry = sourceMesh.geometry.clone();
    geometry.applyMatrix4(sourceMesh.matrixWorld);
    const position = geometry.getAttribute('position');
    if (position) {
      for (let i = 0; i < position.count; i++) {
        // This GLB is authored Z-up: its long axis is source Y and
        // its elevation axis is source Z. Convert to Three.js Y-up and
        // keep the road plane level with the existing vehicle physics.
        const x = position.getX(i) - 2.23;
        const y = 0.04;
        const z = -position.getY(i);
        position.setXYZ(i, x, y, z);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
    geometries.push(geometry);

    const materials = Array.isArray(sourceMesh.material)
      ? sourceMesh.material
      : [sourceMesh.material];
    for (const material of materials) {
      const mat = material as THREE.MeshStandardMaterial;
      for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
        if (map) {
          map.anisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
          map.needsUpdate = true;
        }
      }
    }

    const mesh = new THREE.Mesh(geometry, sourceMesh.material);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    prototype.add(mesh);
  });
  return prototype;
}

function addArenaRoadSegments(
  target: THREE.Group,
  prototype: THREE.Group
): void {
  // Seven overlapping 100 m sections follow a broad, smooth-radius bend.
  // The overlap keeps the road, sidewalks and grass shoulders visually joined.
  const radius = 620;
  const spacing = 88;
  for (let i = -3; i <= 3; i++) {
    const distance = i * spacing;
    const angle = distance / radius;
    const segment = prototype.clone(true);
    segment.position.set(
      radius * (1 - Math.cos(angle)),
      0,
      radius * Math.sin(angle)
    );
    segment.rotation.y = angle;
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
  const roadRoot = new THREE.Group();
  roadRoot.name = 'AmericanRoadCourse';
  root.add(roadRoot);

  loadArenaRoad()
    .then((gltf) => {
      if (disposed) return;
      const prototype = buildArenaRoadPrototype(gltf, anisotropy, roadGeometries);
      addArenaRoadSegments(roadRoot, prototype);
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
      roadGeometries.forEach((geometry) => geometry.dispose());
      roadGeometries.length = 0;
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
