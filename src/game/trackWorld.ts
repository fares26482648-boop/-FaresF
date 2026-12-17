import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { getRaceMap, type RaceMapId } from './raceMaps';
import type {
  ChallengeGateZone,
  CheckpointZone,
  FuelStationZone,
  SolidBox,
  SpeedBumpZone,
} from './egyptWorld';

export interface TrackWorld {
  mapId: RaceMapId;
  nameAr: string;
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
  model.scale.setScalar(scale);
  model.position.set(-sourceCenter.x * scale, 0, -sourceCenter.z * scale);
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (mesh.geometry && !mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  });
  root.add(model);

  const width = sourceSize.x * scale;
  const depth = sourceSize.z * scale;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 160, depth + 160).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x343b43, roughness: 0.94, metalness: 0.02 })
  );
  ground.position.y = -0.08;
  ground.receiveShadow = true;
  root.add(ground);
  scene.add(root);

  const world: TrackWorld = {
    mapId,
    nameAr: map.nameAr,
    bounds: {
      minX: -width / 2,
      maxX: width / 2,
      minZ: -depth / 2,
      maxZ: depth / 2,
    },
    fuelStations: [],
    checkpoints: [],
    solids: {},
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
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
    },
  };
  return world;
}
