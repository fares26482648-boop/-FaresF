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

function getRacewaySegments(scene: THREE.Group, mapId: RaceMapId): { order: number[]; center: THREE.Vector3 }[] {
  const segments: { order: number[]; center: THREE.Vector3 }[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    let order: number[] | null = null;
    if (mapId === 'detroit') {
      const match = name.match(/_Track(\d+)(?:\.\d+)?_Track01(?:\.\d+)?_0$/);
      if (match) order = [-Number.parseInt(match[1], 10)];
    } else if (mapId === 'highway') {
      const match = name.match(/_Road2\.(\d+)_0$/);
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
      const center = bounds.getCenter(new THREE.Vector3());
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
  const asphaltTexture = createAsphaltTexture(Math.min(16, 16));
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name || mesh.parent?.name || '';
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const enhanced = materials.map((sourceMaterial) => {
      if (!sourceMaterial) return sourceMaterial;
      if (sourceMaterial instanceof THREE.MeshPhysicalMaterial) {
        sourceMaterial.envMapIntensity = 1.25;
        sourceMaterial.roughness = /road|track|ground|asphalt/i.test(name)
          ? 0.68
          : /glass|window/i.test(name)
            ? 0.12
            : THREE.MathUtils.clamp(sourceMaterial.roughness, 0.36, 0.92);
        if (/road|track|ground|asphalt/i.test(name) && !sourceMaterial.map) {
          sourceMaterial.map = asphaltTexture;
          sourceMaterial.needsUpdate = true;
        }
        if (/glass|window/i.test(name)) {
          sourceMaterial.transmission = 0.15;
          sourceMaterial.thickness = 0.08;
          sourceMaterial.clearcoat = 1;
          sourceMaterial.clearcoatRoughness = 0.02;
        }
        return sourceMaterial;
      }
      if (sourceMaterial instanceof THREE.MeshStandardMaterial) {
        const physical = sourceMaterial.clone() as THREE.MeshPhysicalMaterial;
        physical.envMapIntensity = 1.15;
        physical.roughness = /road|track|ground|asphalt/i.test(name)
          ? 0.68
          : /glass|window/i.test(name)
            ? 0.12
            : THREE.MathUtils.clamp(physical.roughness, 0.36, 0.92);
        if (/road|track|ground|asphalt/i.test(name) && !physical.map) {
          physical.map = asphaltTexture;
        }
        if (/glass|window/i.test(name)) {
          physical.transmission = 0.15;
          physical.thickness = 0.08;
          physical.clearcoat = 1;
          physical.clearcoatRoughness = 0.02;
        }
        physical.needsUpdate = true;
        return physical;
      }
      return sourceMaterial;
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
