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
export interface RoadTriangle {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }

export interface TrackWorld {
  mapId: RaceMapId;
  nameAr: string;
  waypoints: { x: number; y: number; z: number }[];
  getRoadSurfaceAt: (
    _x: number,
    _z: number,
    _maxDistance?: number,
    _referenceY?: number
  ) => { distance: number; y: number } | null;
  /** Height of the road mesh actually drawn under (x,z), or null when the ray misses. */
  getRenderedRoadY: (_x: number, _z: number, _fromY: number) => number | null;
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
const ROAD_SURFACE_CELL_SIZE = 32;

function createAsphaltTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#25282b';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    let seed = 91741;
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = (seed % 24) - 12;
      image.data[i] = 34 + noise;
      image.data[i + 1] = 36 + noise;
      image.data[i + 2] = 38 + noise;
      image.data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(24, 24);
  texture.anisotropy = Math.max(1, anisotropy);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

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

function getRouteSegmentOrder(name: string, mapId: RaceMapId): number[] | null {
  if (mapId === 'detroit') {
    const match = name.match(/_Track(\d+)(?:\.\d+)?_Track01(?:\.\d+)?_0$/);
    return match ? [-Number.parseInt(match[1], 10)] : null;
  }
  if (mapId === 'highway') {
    const match = name.match(/_Road2\.(\d+)_0$/);
    return match ? [Number.parseInt(match[1], 10)] : null;
  }
  const match = name.match(/^shaidao_(\d+)_(\d+)_D_lujian_4_0$/);
  return match
    ? [Number.parseInt(match[1], 10), Number.parseInt(match[2], 10)]
    : null;
}

export function buildRoadSurfaceGrid(
  scene: THREE.Group,
  mapId: RaceMapId,
  sourceCenter: THREE.Vector3,
  routeHeight: number,
  scale: number
): Record<string, RoadTriangle[]> {
  const grid: Record<string, RoadTriangle[]> = {};
  const addTriangle = (triangle: RoadTriangle) => {
    const minCellX = Math.floor(triangle.minX / ROAD_SURFACE_CELL_SIZE);
    const maxCellX = Math.floor(triangle.maxX / ROAD_SURFACE_CELL_SIZE);
    const minCellZ = Math.floor(triangle.minZ / ROAD_SURFACE_CELL_SIZE);
    const maxCellZ = Math.floor(triangle.maxZ / ROAD_SURFACE_CELL_SIZE);
    if ((maxCellX - minCellX + 1) * (maxCellZ - minCellZ + 1) > 4096) return;
    for (let cx = minCellX; cx <= maxCellX; cx++) {
      for (let cz = minCellZ; cz <= maxCellZ; cz++) {
        (grid[`${cx},${cz}`] ||= []).push(triangle);
      }
    }
  };
  const vertices = new THREE.Vector3();
  // Ensure imported node transforms are applied before reading road vertices.
  scene.updateMatrixWorld(true);

  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    if (!getRouteSegmentOrder(name, mapId)) return;
    const positions = mesh.geometry.getAttribute('position');
    if (!positions || positions.count < 3) return;
    const indices = mesh.geometry.getIndex();
    const indexCount = indices?.count ?? positions.count;
    const vertexAt = (index: number) => {
      const positionIndex = indices ? indices.getX(index) : index;
      const vertex = vertices.fromBufferAttribute(positions, positionIndex)
        .applyMatrix4(mesh.matrixWorld);
      // Match the rendered map transform: (worldY - routeHeight) * scale.
      // X/Z are centered around sourceCenter, but Y is centered around routeHeight only.
      const worldY = vertex.y;
      return vertex
        .sub(sourceCenter)
        .multiplyScalar(scale)
        .setY((worldY - routeHeight) * scale);
    };

    for (let i = 0; i + 2 < indexCount; i += 3) {
      const a = vertexAt(i).clone();
      const b = vertexAt(i + 1).clone();
      const c = vertexAt(i + 2).clone();
      const projectedArea = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
      if (Math.abs(projectedArea) < 0.02) continue;

      // Road meshes also contain side walls, curbs and underside faces.
      // Their X/Z projection can still look like a valid triangle and produce
      // false height samples. Keep only surfaces whose normal is predominantly
      // vertical (Y-facing), allowing ordinary road banking and ramps.
      const edgeAB = new THREE.Vector3().subVectors(b, a);
      const edgeAC = new THREE.Vector3().subVectors(c, a);
      const faceNormal = new THREE.Vector3().crossVectors(edgeAB, edgeAC);
      const normalLength = faceNormal.length();
      if (normalLength < 1e-8 || Math.abs(faceNormal.y) / normalLength < 0.68) continue;

      addTriangle({
        a,
        b,
        c,
        minX: Math.min(a.x, b.x, c.x),
        maxX: Math.max(a.x, b.x, c.x),
        minZ: Math.min(a.z, b.z, c.z),
        maxZ: Math.max(a.z, b.z, c.z),
      });
    }
  });
  return grid;
}

export function sampleRoadTriangle(
  x: number,
  z: number,
  triangle: RoadTriangle
): { distanceSq: number; y: number } {
  const { a, b, c } = triangle;
  const denominator = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  const weightA = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / denominator;
  const weightB = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / denominator;
  const weightC = 1 - weightA - weightB;
  if (weightA >= 0 && weightB >= 0 && weightC >= 0) {
    return { distanceSq: 0, y: weightA * a.y + weightB * b.y + weightC * c.y };
  }

  let closestDistanceSq = Infinity;
  let closestY = a.y;
  const edges: [THREE.Vector3, THREE.Vector3][] = [[a, b], [b, c], [c, a]];
  for (const [start, end] of edges) {
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0
      ? THREE.MathUtils.clamp(((x - start.x) * dx + (z - start.z) * dz) / lengthSq, 0, 1)
      : 0;
    const nearestX = start.x + dx * t;
    const nearestZ = start.z + dz * t;
    const distanceSq = (x - nearestX) ** 2 + (z - nearestZ) ** 2;
    if (distanceSq < closestDistanceSq) {
      closestDistanceSq = distanceSq;
      closestY = THREE.MathUtils.lerp(start.y, end.y, t);
    }
  }
  return { distanceSq: closestDistanceSq, y: closestY };
}

export function sampleRoadSurface(
  grid: Record<string, RoadTriangle[]>,
  x: number,
  z: number,
  maxDistance: number,
  referenceY?: number
): { distance: number; y: number } | null {
  const cellX = Math.floor(x / ROAD_SURFACE_CELL_SIZE);
  const cellZ = Math.floor(z / ROAD_SURFACE_CELL_SIZE);
  const radius = Math.max(1, Math.ceil(maxDistance / ROAD_SURFACE_CELL_SIZE));
  const seen = new Set<RoadTriangle>();
  let bestDistanceSq = Infinity;
  let bestScore = Infinity;
  let bestY = referenceY ?? 0;
  const heightContinuityWeight = referenceY === undefined ? 0 : 4.0;
  for (let ox = -radius; ox <= radius; ox++) {
    for (let oz = -radius; oz <= radius; oz++) {
      const candidates = grid[`${cellX + ox},${cellZ + oz}`];
      if (!candidates) continue;
      for (const triangle of candidates) {
        if (seen.has(triangle)) continue;
        seen.add(triangle);
        if (x < triangle.minX - maxDistance || x > triangle.maxX + maxDistance ||
          z < triangle.minZ - maxDistance || z > triangle.maxZ + maxDistance) continue;
        const sample = sampleRoadTriangle(x, z, triangle);
        const heightDelta = referenceY === undefined ? 0 : sample.y - referenceY;
        // Prefer the road layer that is both close in X/Z and continuous with
        // the car's current height. This avoids snapping between stacked road
        // meshes (bridges/underpasses) when their projected triangles overlap.
        const score = sample.distanceSq + heightDelta * heightDelta * heightContinuityWeight;
        if (score < bestScore) {
          bestScore = score;
          bestDistanceSq = sample.distanceSq;
          bestY = sample.y;
        }
      }
    }
  }
  return bestDistanceSq <= maxDistance * maxDistance
    ? { distance: Math.sqrt(bestDistanceSq), y: bestY }
    : null;
}

/**
 * Finds the area-weighted center of a road mesh in world space.
 * A bounding-box center is often outside curved/diagonal road pieces, which
 * makes the generated route drift away from the visible asphalt.
 */
export function getRoadMeshPlanarCentroid(mesh: THREE.Mesh): THREE.Vector3 {
  mesh.updateWorldMatrix(true, false);
  const positions = mesh.geometry.getAttribute('position');
  if (!positions || positions.count < 3) {
    return new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
  }
  const indices = mesh.geometry.getIndex();
  const count = indices?.count ?? positions.count;
  const pointA = new THREE.Vector3();
  const pointB = new THREE.Vector3();
  const pointC = new THREE.Vector3();
  let weightedX = 0;
  let weightedY = 0;
  let weightedZ = 0;
  let totalArea = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = indices ? indices.getX(i) : i;
    const ib = indices ? indices.getX(i + 1) : i + 1;
    const ic = indices ? indices.getX(i + 2) : i + 2;
    pointA.fromBufferAttribute(positions, ia).applyMatrix4(mesh.matrixWorld);
    pointB.fromBufferAttribute(positions, ib).applyMatrix4(mesh.matrixWorld);
    pointC.fromBufferAttribute(positions, ic).applyMatrix4(mesh.matrixWorld);
    const area = Math.abs(
      (pointB.x - pointA.x) * (pointC.z - pointA.z) -
      (pointB.z - pointA.z) * (pointC.x - pointA.x)
    ) * 0.5;
    if (area < 1e-8) continue;
    weightedX += ((pointA.x + pointB.x + pointC.x) / 3) * area;
    weightedY += ((pointA.y + pointB.y + pointC.y) / 3) * area;
    weightedZ += ((pointA.z + pointB.z + pointC.z) / 3) * area;
    totalArea += area;
  }
  if (totalArea <= 1e-8) {
    return new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
  }
  return new THREE.Vector3(
    weightedX / totalArea,
    weightedY / totalArea,
    weightedZ / totalArea
  );
}

function getRacewaySegments(scene: THREE.Group, mapId: RaceMapId): { order: number[]; center: THREE.Vector3 }[] {
  const segments: { order: number[]; center: THREE.Vector3 }[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    const order = getRouteSegmentOrder(name, mapId);
    if (!order) return;
    const bounds = new THREE.Box3().setFromObject(mesh);
    if (bounds.isEmpty()) return;
    const center = getRoadMeshPlanarCentroid(mesh);
    // Keep the route at the top of the rendered road surface, not the mesh's
    // vertical centroid (which can include the road underside/thickness).
    center.y = bounds.max.y;
    segments.push({ order, center });
  });
  // Imported GLBs do not always preserve consistent mesh-name conventions.
  // If the map-specific naming pattern yields too few segments, infer a fallback
  // route from the flat road-like meshes so the map can still initialize.
  if (segments.length < 3) {
    const candidates: { center: THREE.Vector3; area: number }[] = [];
    scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = `${mesh.name || ''} ${mesh.parent?.name || ''}`.toLowerCase();
      if (!/(road|track|asphalt|shaidao|lujian|raceway)/i.test(name)) return;
      if (/(roadside|road_sign|roadmark|arrow|shadow|rail|barrier|curb)/i.test(name)) return;
      const bounds = new THREE.Box3().setFromObject(mesh);
      if (bounds.isEmpty()) return;
      const size = bounds.getSize(new THREE.Vector3());
      const horizontal = Math.max(size.x, size.z);
      if (horizontal < 12 || size.y > horizontal * 0.45) return;
      const center = getRoadMeshPlanarCentroid(mesh);
      center.y = bounds.max.y;
      candidates.push({ center, area: size.x * size.z });
    });
    if (candidates.length >= 3) {
      // Prefer one consistently inferred route over mixing partial named segments
      // with fallback candidates, which can scramble waypoint order.
      segments.length = 0;
      const center = candidates.reduce(
        (sum, item) => sum.add(item.center),
        new THREE.Vector3()
      ).multiplyScalar(1 / candidates.length);
      candidates.sort((a, b) =>
        Math.atan2(a.center.z - center.z, a.center.x - center.x) -
        Math.atan2(b.center.z - center.z, b.center.x - center.x)
      );
      // Remove duplicate centers produced by multi-material/duplicate road meshes.
      for (const candidate of candidates) {
        if (segments.some((existing) => existing.center.distanceTo(candidate.center) < 8)) continue;
        segments.push({ order: [segments.length], center: candidate.center });
      }
    }
  }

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

function buildTemporaryMapWorld(scene: THREE.Scene, mapId: RaceMapId): TrackWorld {
  // Temporary replacement environment: all imported race-map GLBs remain in the repository,
  // but none are loaded while this switch is active.
  const root = new THREE.Group();
  root.name = 'TemporaryMap:PracticeOval';
  const asphalt = new THREE.MeshPhysicalMaterial({
    color: 0x303438,
    roughness: 0.88,
    metalness: 0.02,
  });
  const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x777b72, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1400), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  root.add(ground);

  const count = 96;
  const radiusX = 260;
  const radiusZ = 165;
  const roadHalfWidth = 16;
  const positions: number[] = [];
  const indices: number[] = [];
  const waypoints = Array.from({ length: 24 }, (_, i) => {
    const angle = -Math.PI / 2 + (i / 24) * Math.PI * 2;
    return { x: Math.cos(angle) * radiusX, y: 0, z: Math.sin(angle) * radiusZ };
  });
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const cx = Math.cos(angle) * radiusX;
    const cz = Math.sin(angle) * radiusZ;
    const nx = Math.cos(angle) / radiusX;
    const nz = Math.sin(angle) / radiusZ;
    const norm = Math.hypot(nx, nz);
    const ox = (nx / norm) * roadHalfWidth;
    const oz = (nz / norm) * roadHalfWidth;
    positions.push(cx + ox, 0, cz + oz, cx - ox, 0, cz - oz);
    const next = (i + 1) % count;
    indices.push(i * 2, i * 2 + 1, next * 2, next * 2, i * 2 + 1, next * 2 + 1);
  }
  const roadGeometry = new THREE.BufferGeometry();
  roadGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeometry.setIndex(indices);
  roadGeometry.computeVertexNormals();
  const road = new THREE.Mesh(roadGeometry, asphalt);
  road.receiveShadow = true;
  road.castShadow = false;
  root.add(road);

  const laneMaterial = new THREE.MeshBasicMaterial({ color: 0xe6e2c9 });
  for (let i = 0; i < 24; i += 2) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const b = ((i + 0.8) / 24) * Math.PI * 2 - Math.PI / 2;
    const points = [
      new THREE.Vector3(Math.cos(a) * radiusX, 0.035, Math.sin(a) * radiusZ),
      new THREE.Vector3(Math.cos(b) * radiusX, 0.035, Math.sin(b) * radiusZ),
    ];
    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(12, 0.035, 0.22),
      laneMaterial
    );
    const mid = points[0].clone().add(points[1]).multiplyScalar(0.5);
    dash.position.copy(mid);
    dash.rotation.y = -Math.atan2(points[1].z - points[0].z, points[1].x - points[0].x);
    root.add(dash);
  }

  const barrierMaterial = new THREE.MeshStandardMaterial({ color: 0xc3c6c8, metalness: 0.45, roughness: 0.5 });
  const barrierCurve = new THREE.EllipseCurve(0, 0, radiusX + 22, radiusZ + 22, 0, Math.PI * 2, false, 0);
  const barrierPoints = barrierCurve.getPoints(96).map(p => new THREE.Vector3(p.x, 0.8, p.y));
  const barrier = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(barrierPoints), 96, 0.45, 6, true), barrierMaterial);
  barrier.castShadow = true;
  root.add(barrier);
  scene.add(root);

  const roadSurfaceAt = (x: number, z: number, maxDistance: number) => {
    const angle = Math.atan2(z / radiusZ, x / radiusX);
    const centerX = Math.cos(angle) * radiusX;
    const centerZ = Math.sin(angle) * radiusZ;
    const distance = Math.hypot(x - centerX, z - centerZ);
    return distance <= roadHalfWidth + maxDistance ? { distance: Math.max(0, distance - roadHalfWidth), y: 0 } : null;
  };
  return {
    mapId,
    nameAr: 'ساحة مؤقتة للتجربة',
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60) => roadSurfaceAt(x, z, maxDistance),
    getRenderedRoadY: () => null,
    startHeading: 0,
    distanceLabelAr: '1.3 كم',
    bounds: { minX: -(radiusX + roadHalfWidth + 30), maxX: radiusX + roadHalfWidth + 30, minZ: -(radiusZ + roadHalfWidth + 30), maxZ: radiusZ + roadHalfWidth + 30 },
    fuelStations: [],
    checkpoints: [],
    solids: {},
    speedBumps: [],
    challengeGates: [],
    ready: Promise.resolve(),
    setDrawDistance: () => {},
    setDayNightState: () => {},
    setTextureAnisotropy: () => {},
    update: () => {},
    prewarm: () => {},
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => { scene.remove(root); },
  };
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
  const roadSurfaceGrid = buildRoadSurfaceGrid(gltf.scene, mapId, sourceCenter, routeHeight, scale);
  const waypoints = segments.map(({ center }) => {
    const x = (center.x - sourceCenter.x) * scale;
    const z = (center.z - sourceCenter.z) * scale;
    const fallbackY = (center.y - routeHeight) * scale;
    // Waypoint height must come from the actual drivable asphalt at its X/Z,
    // not the mesh bounding-box maximum (which may include curbs or rails).
    const roadSample = sampleRoadSurface(
      roadSurfaceGrid,
      x,
      z,
      24,
      fallbackY
    );
    return { x, y: roadSample?.y ?? fallbackY, z };
  });
  const distance = waypoints.reduce((sum, point, index) => {
    const next = waypoints[(index + 1) % waypoints.length];
    return sum + Math.hypot(next.x - point.x, next.z - point.z);
  }, 0);
  model.scale.setScalar(scale);
  model.position.set(-sourceCenter.x * scale, -routeHeight * scale, -sourceCenter.z * scale);
  const asphaltTexture = createAsphaltTexture(Math.min(16, 16));
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isRoad = /road|track|ground|asphalt/i.test(name);
    const isGlass = /glass|window/i.test(name);
    const isBuilding = /building|house|facade|wall|roof|brick|concrete|store|tower|apartment/i.test(name);
    const enhanced = materials.map((sourceMaterial) => {
      if (!sourceMaterial) return sourceMaterial;
      const physical = sourceMaterial instanceof THREE.MeshPhysicalMaterial
        ? sourceMaterial
        : sourceMaterial instanceof THREE.MeshStandardMaterial
          ? sourceMaterial.clone() as THREE.MeshPhysicalMaterial
          : null;
      if (!physical) return sourceMaterial;

      // Preserve imported textures and colors; tune PBR response for realistic city materials.
      physical.envMapIntensity = isBuilding ? 0.72 : isGlass ? 0.9 : 1.0;
      physical.roughness = isRoad
        ? 0.72
        : isGlass
          ? 0.14
          : isBuilding
            ? THREE.MathUtils.clamp(physical.roughness, 0.68, 0.96)
            : THREE.MathUtils.clamp(physical.roughness, 0.38, 0.94);
      if (isBuilding) {
        physical.metalness = Math.min(physical.metalness, 0.08);
        physical.aoMapIntensity = physical.aoMap ? 1.25 : physical.aoMapIntensity;
        if (physical.normalMap) physical.normalScale.multiplyScalar(1.18);
      }
      if (isRoad && !physical.map) physical.map = asphaltTexture;
      if (isGlass) {
        physical.transmission = 0.12;
        physical.thickness = 0.06;
        physical.clearcoat = 0.8;
        physical.clearcoatRoughness = 0.06;
      }
      physical.needsUpdate = true;
      return physical;
    });
    mesh.material = Array.isArray(mesh.material) ? enhanced : enhanced[0];
    mesh.castShadow =
      !/ads|markers|directionarrow|grass|tree|water|shadow/i.test(name) &&
      materials.some((material) => !material.transparent || material.alphaTest > 0);
    mesh.receiveShadow = true;
    if (mesh.geometry && !mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  });
  const solids = buildCollisionGrid(gltf.scene, sourceCenter, routeHeight, scale);
  root.add(model);
  root.updateMatrixWorld(true);

  // Real rendered road geometry, used to calibrate ride height so the tyres
  // touch exactly the asphalt that is drawn on screen.
  const renderedRoadMeshes: THREE.Mesh[] = [];
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    if (getRouteSegmentOrder(name, mapId)) renderedRoadMeshes.push(mesh);
  });
  const roadRaycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDown = new THREE.Vector3(0, -1, 0);
  const sideBackup = new Map<THREE.Material, THREE.Side>();
  for (const mesh of renderedRoadMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) if (m) sideBackup.set(m, m.side);
  }

  const width = sourceSize.x * scale;
  const depth = sourceSize.z * scale;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 160, depth + 160).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: 0x343b43,
      map: asphaltTexture,
      roughness: 0.82,
      metalness: 0.04,
      clearcoat: 0.08,
      clearcoatRoughness: 0.38,
    })
  );
  ground.position.y = Math.min(...waypoints.map((point) => point.y)) - 8;
  ground.receiveShadow = true;
  root.add(ground);
  scene.add(root);

  const world: TrackWorld = {
    mapId,
    nameAr: map.nameAr,
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60, referenceY) =>
      sampleRoadSurface(roadSurfaceGrid, x, z, maxDistance, referenceY),
    getRenderedRoadY: (x, z, fromY) => {
      rayOrigin.set(x, fromY + 1.2, z);
      roadRaycaster.set(rayOrigin, rayDown);
      roadRaycaster.far = 4;
      // Hit both faces so a flipped winding can never hide the road.
      sideBackup.forEach((_, m) => { m.side = THREE.DoubleSide; });
      const hits = roadRaycaster.intersectObjects(renderedRoadMeshes, false);
      sideBackup.forEach((side, m) => { m.side = side; });
      return hits.length ? hits[0].point.y : null;
    },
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
    setDrawDistance: (distance) => {
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = mesh.name || mesh.parent?.name || '';
        if (/grass|plant|flower|tree|leaf|ads|billboard|marker/i.test(name)) {
          mesh.visible = distance !== 'short';
          mesh.castShadow = distance === 'far';
        }
        if (/shadowback|shadowfront|directionarrow/i.test(name)) {
          mesh.visible = distance !== 'short';
        }
      });
    },
    setDayNightState: (nightBlend, goldenBlend) => {
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          if (!material) continue;
          const name = `${mesh.name || ''} ${material.name || ''}`.toLowerCase();
          if (/light|lamp|glow|emiss|neon|window|advert/i.test(name)) {
            if ('emissive' in material) {
              const emissive = (material as THREE.MeshStandardMaterial).emissive;
              if (nightBlend > 0.15) {
                emissive.setHex(/red|tail|neon/.test(name) ? 0xff3b24 : 0xffd18a);
                (material as THREE.MeshStandardMaterial).emissiveIntensity =
                  0.35 + nightBlend * 2.2;
              } else {
                emissive.setHex(0x000000);
                (material as THREE.MeshStandardMaterial).emissiveIntensity =
                  goldenBlend * 0.08;
              }
            }
          }
        }
      });
    },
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
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
    },
  };
  return world;
}
