import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { getRaceMap, type RaceMapId } from './raceMaps';

interface SolidBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  minY?: number;
  maxY?: number;
  obb?: { hw: number; hl: number; heading: number };
}
interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }

export interface TrackWorld {
  mapId: RaceMapId;
  nameAr: string;
  waypoints: { x: number; y: number; z: number }[];
  startHeading: number;
  distanceLabelAr: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  fuelStations: FuelStationZone[];
  checkpoints: CheckpointZone[];
  solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[];
  challengeGates: ChallengeGateZone[];
  ready: Promise<void>;
  setDrawDistance: (_distance: string | number) => void;
  setDayNightState: (nightBlend: number, goldenBlend: number) => void;
  setTextureAnisotropy: (anisotropy: number) => void;
  update: (
    _dt: number,
    _now: number,
    _reflectionStrength: number,
    _px: number,
    _pz: number,
    _roadWetness?: number
  ) => void;
  prewarm: (_px: number, _pz: number) => void;
  /** Height of the drivable surface just under (x, aboveY, z), or null when there is no road there. */
  probeRoad: (x: number, z: number, aboveY: number) => number | null;
  roadMeshCount: number;
  checkLampHit: (
    _px: number,
    _pz: number,
    _speedMs: number,
    vx: number,
    vz: number,
    _onCrash?: (strength: number) => void
  ) => { hit: false; vx: number; vz: number };
  dispose: () => void;
}

const loader = new GLTFLoader();
const modelCache = new Map<string, Promise<GLTF>>();
const COLLISION_CELL_SIZE = 80;
const COLLISION_VOXEL_SIZE = 8;

function buildCollisionGrid(
  scene: THREE.Group,
  sourceCenter: THREE.Vector3,
  routeHeight: number,
  scale: number
): Record<string, SolidBox[]> {
  const solids: Record<string, SolidBox[]> = {};
  const addBox = (box: SolidBox) => {
    const minX = Math.floor((box.x - box.hw) / COLLISION_CELL_SIZE);
    const maxX = Math.floor((box.x + box.hw) / COLLISION_CELL_SIZE);
    const minZ = Math.floor((box.z - box.hd) / COLLISION_CELL_SIZE);
    const maxZ = Math.floor((box.z + box.hd) / COLLISION_CELL_SIZE);
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        (solids[`${cx},${cz}`] ||= []).push(box);
      }
    }
  };

  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    const excludedGeometry =
      /track|road|ground|grass|tree|water|shadow|ads|marker|direction|arrow|tires|wheel|car|vehicle|pickup|plant|flower/i.test(name);
    const isFenceOrWall =
      /fence|barrier|wall|tunnelwall|rd_brdr|tiezhalan|hulang|qiang|zhibei|luzhang/i.test(name);
    const isBuilding =
      /peilou|build|tower|indus|res|stonewall|men_|tong|concrete/i.test(name);
    const isOtherSolid =
      !excludedGeometry &&
      /shaidao|dibiao|guangchang|huatang|peilou|zhibei|qiang|hulang|tiezhalan|luofugong|build|wall|barrier|fence/i.test(name);
    if (!isFenceOrWall && !isBuilding && !isOtherSolid) return;

    const bounds = new THREE.Box3().setFromObject(mesh);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new THREE.Vector3()).multiplyScalar(scale);
    if (size.y < 0.7 || Math.max(size.x, size.z) < 0.55) return;

    const center = bounds.getCenter(new THREE.Vector3());
    const box: SolidBox = {
      x: (center.x - sourceCenter.x) * scale,
      z: (center.z - sourceCenter.z) * scale,
      hw: size.x * 0.5,
      hd: size.z * 0.5,
      h: size.y,
      minY: (bounds.min.y - routeHeight) * scale,
      maxY: (bounds.max.y - routeHeight) * scale,
    };

    if (Math.max(size.x, size.z) <= 55) {
      addBox(box);
      return;
    }
    if (!isFenceOrWall) return;

    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    const cells = new Map<string, { minX: number; maxX: number; minZ: number; maxZ: number }>();
    const sampleStep = Math.max(1, Math.ceil(position.count / 120_000));
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i += sampleStep) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const x = (point.x - sourceCenter.x) * scale;
      const z = (point.z - sourceCenter.z) * scale;
      const cellX = Math.floor(x / COLLISION_VOXEL_SIZE);
      const cellZ = Math.floor(z / COLLISION_VOXEL_SIZE);
      const key = `${cellX},${cellZ}`;
      const cell = cells.get(key);
      if (cell) {
        cell.minX = Math.min(cell.minX, x);
        cell.maxX = Math.max(cell.maxX, x);
        cell.minZ = Math.min(cell.minZ, z);
        cell.maxZ = Math.max(cell.maxZ, z);
      } else {
        cells.set(key, { minX: x, maxX: x, minZ: z, maxZ: z });
      }
    }
    for (const cell of cells.values()) {
      addBox({
        ...box,
        x: (cell.minX + cell.maxX) * 0.5,
        z: (cell.minZ + cell.maxZ) * 0.5,
        hw: Math.max(0.65, (cell.maxX - cell.minX) * 0.5 + 0.55),
        hd: Math.max(0.65, (cell.maxZ - cell.minZ) * 0.5 + 0.55),
      });
    }
  });
  return solids;
}

function getRacewaySegments(scene: THREE.Group, mapId: RaceMapId): { order: number[]; center: THREE.Vector3 }[] {
  const segments: { order: number[]; center: THREE.Vector3 }[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    let order: number[] | null = null;
    if (mapId === 'detroit') {
      const match = name.match(/_Track01(\d*)_0$/);
      if (match) order = [Number.parseInt(match[1] || '0', 10)];
    } else if (mapId === 'highway') {
      const match = name.match(/_Road20(\d+)_0$/);
      if (match) order = [Number.parseInt(match[1], 10)];
    } else {
      const match = name.match(/^shaidao_(\d+)_(\d+)_D_lujian_4_0$/);
      if (match) order = [Number.parseInt(match[1], 10), Number.parseInt(match[2], 10)];
    }
    if (!order) return;
    const bounds = new THREE.Box3().setFromObject(mesh);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    center.y = bounds.max.y;
    segments.push({ order, center });
  });
  return segments.sort((a, b) => {
    for (let i = 0; i < Math.max(a.order.length, b.order.length); i++) {
      const difference = (a.order[i] ?? 0) - (b.order[i] ?? 0);
      if (difference) return difference;
    }
    return 0;
  });
}

function loadMap(file: string): Promise<GLTF> {
  let loading = modelCache.get(file);
  if (!loading) {
    loading = loader.loadAsync(`${import.meta.env.BASE_URL}${file}`);
    loading.catch(() => modelCache.delete(file));
    modelCache.set(file, loading);
  }
  return loading;
}

export async function buildTrackWorld(scene: THREE.Scene, mapId: RaceMapId): Promise<TrackWorld> {
  const map = getRaceMap(mapId);
  const gltf = await loadMap(map.file);
  const root = new THREE.Group();
  root.name = `RaceMap:${map.id}`;
  const model = gltf.scene.clone(true);
  model.updateMatrixWorld(true);
  const sourceBounds = new THREE.Box3().setFromObject(model);
  if (sourceBounds.isEmpty()) {
    throw new Error(`Race map "${map.id}" contains no renderable geometry.`);
  }
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  const scale = 2400 / Math.max(sourceSize.x, sourceSize.z);
  const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
  const segments = getRacewaySegments(gltf.scene, mapId);
  if (segments.length < 3) {
    throw new Error(`Race map "${map.id}" does not contain enough track segments.`);
  }
  const routeHeight = segments.reduce((sum, segment) => sum + segment.center.y, 0) / segments.length;
  const waypoints = segments.map(({ center }) => ({
    x: (center.x - sourceCenter.x) * scale,
    y: (center.y - routeHeight) * scale,
    z: (center.z - sourceCenter.z) * scale,
  }));
  const distance = waypoints.reduce((sum, point, index) => {
    const next = waypoints[(index + 1) % waypoints.length];
    return sum + Math.hypot(next.x - point.x, next.z - point.z);
  }, 0);
  model.scale.setScalar(scale);
  model.position.set(-sourceCenter.x * scale, -routeHeight * scale, -sourceCenter.z * scale);
  model.updateMatrixWorld(true);
  // Road surface meshes (the same pieces the route is built from) for ray probes.
  const roadMeshes: THREE.Mesh[] = [];
  const isRoadName = (name: string) =>
    mapId === 'detroit'
      ? /_Track01(\d*)_0$/.test(name)
      : mapId === 'highway'
        ? /_Road20(\d+)_0$/.test(name)
        : /^shaidao_(\d+)_(\d+)_D_lujian_4_0$/.test(name);
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && isRoadName(mesh.name || mesh.parent?.name || '')) roadMeshes.push(mesh);
  });
  // Spatial hash so a probe only tests the few road pieces near it.
  const PROBE_CELL = 32;
  const cellKey = (cx: number, cz: number) => (cx + 4000) * 8192 + (cz + 4000);
  const roadGrid = new Map<number, THREE.Mesh[]>();
  const roadEverywhere: THREE.Mesh[] = [];
  const meshBox = new THREE.Box3();
  for (const mesh of roadMeshes) {
    meshBox.setFromObject(mesh);
    if (meshBox.isEmpty()) continue;
    const x0 = Math.floor(meshBox.min.x / PROBE_CELL);
    const x1 = Math.floor(meshBox.max.x / PROBE_CELL);
    const z0 = Math.floor(meshBox.min.z / PROBE_CELL);
    const z1 = Math.floor(meshBox.max.z / PROBE_CELL);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 600) {
      roadEverywhere.push(mesh);
      continue;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = cellKey(cx, cz);
        const list = roadGrid.get(k);
        if (list) list.push(mesh);
        else roadGrid.set(k, [mesh]);
      }
    }
  }
  const probeRay = new THREE.Raycaster();
  const probeOrigin = new THREE.Vector3();
  const probeDown = new THREE.Vector3(0, -1, 0);
  const probeRoad = (x: number, z: number, aboveY: number): number | null => {
    const near = roadGrid.get(cellKey(Math.floor(x / PROBE_CELL), Math.floor(z / PROBE_CELL)));
    if (!near && !roadEverywhere.length) return null;
    probeOrigin.set(x, aboveY + 3, z);
    probeRay.set(probeOrigin, probeDown);
    probeRay.far = 40;
    const hits = probeRay.intersectObjects(roadEverywhere.length ? (near ? near.concat(roadEverywhere) : roadEverywhere) : near!, false);
    return hits.length ? hits[0].point.y : null;
  };

  const solids = buildCollisionGrid(gltf.scene, sourceCenter, routeHeight, scale);
  root.add(model);

  const width = sourceSize.x * scale;
  const depth = sourceSize.z * scale;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 160, depth + 160).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x343b43, roughness: 0.94, metalness: 0.02 })
  );
  ground.position.y = Math.min(...waypoints.map((point) => point.y)) - 8;
  ground.receiveShadow = true;
  root.add(ground);
  scene.add(root);

  const world: TrackWorld = {
    mapId,
    nameAr: map.nameAr,
    waypoints,
    startHeading: Math.atan2(-(waypoints[1].x - waypoints[0].x), -(waypoints[1].z - waypoints[0].z)),
    distanceLabelAr: `${(distance / 1000).toFixed(1)} كم`,
    bounds: {
      minX: -width / 2,
      maxX: width / 2,
      minZ: -depth / 2,
      maxZ: depth / 2,
    },
    fuelStations: [],
    checkpoints: [],
    solids,
    speedBumps: [],
    challengeGates: [],
    ready: Promise.resolve(),
    setDrawDistance: () => {},
    setDayNightState: () => {},
    setTextureAnisotropy: (anisotropy) => {
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const textures = Object.values(material).filter(
            (value): value is THREE.Texture => value instanceof THREE.Texture
          );
          for (const texture of textures) {
            texture.anisotropy = anisotropy;
            texture.needsUpdate = true;
          }
        }
      });
    },
    update: () => {},
    prewarm: () => {},
    probeRoad,
    roadMeshCount: roadMeshes.length,
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
    },
  };
  return world;
}
