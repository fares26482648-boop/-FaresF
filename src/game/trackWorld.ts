import * as THREE from 'three';
import { type RaceMapId } from './raceMaps';

interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }
export interface SolidBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  minY?: number;
  maxY?: number;
  obb?: { hw: number; hl: number; heading: number };
}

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
  setDayNightState: (_nightBlend: number, _goldenBlend: number) => void;
  setTextureAnisotropy: (_anisotropy: number) => void;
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

export async function buildTrackWorld(scene: THREE.Scene, mapId: RaceMapId): Promise<TrackWorld> {
  const root = new THREE.Group();
  root.name = 'GeneratedPracticeOval';

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1800, 1400),
    new THREE.MeshStandardMaterial({ color: 0x777b72, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  root.add(ground);

  const radiusX = 260;
  const radiusZ = 165;
  const roadHalfWidth = 16;
  const count = 96;
  const positions: number[] = [];
  const indices: number[] = [];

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
  }

  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    indices.push(i * 2, i * 2 + 1, next * 2, next * 2, i * 2 + 1, next * 2 + 1);
  }

  const roadGeometry = new THREE.BufferGeometry();
  roadGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeometry.setIndex(indices);
  roadGeometry.computeVertexNormals();
  const road = new THREE.Mesh(
    roadGeometry,
    new THREE.MeshPhysicalMaterial({
      color: 0x25282b,
      roughness: 0.72,
      metalness: 0.02,
    })
  );
  road.receiveShadow = true;
  road.castShadow = false;
  root.add(road);

  const waypoints = Array.from({ length: 24 }, (_, i) => {
    const angle = -Math.PI / 2 + (i / 24) * Math.PI * 2;
    return { x: Math.cos(angle) * radiusX, y: 0, z: Math.sin(angle) * radiusZ };
  });

  const laneMaterial = new THREE.MeshBasicMaterial({ color: 0xe6e2c9 });
  for (let i = 0; i < 24; i += 2) {
    const a = (-Math.PI / 2) + (i / 24) * Math.PI * 2;
    const b = (-Math.PI / 2) + ((i + 0.8) / 24) * Math.PI * 2;
    const start = new THREE.Vector3(Math.cos(a) * radiusX, 0.035, Math.sin(a) * radiusZ);
    const end = new THREE.Vector3(Math.cos(b) * radiusX, 0.035, Math.sin(b) * radiusZ);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(12, 0.035, 0.22), laneMaterial);
    dash.position.copy(start).add(end).multiplyScalar(0.5);
    dash.rotation.y = -Math.atan2(end.z - start.z, end.x - start.x);
    root.add(dash);
  }

  scene.add(root);

  const roadSurfaceAt = (x: number, z: number, maxDistance: number) => {
    const angle = Math.atan2(z / radiusZ, x / radiusX);
    const centerX = Math.cos(angle) * radiusX;
    const centerZ = Math.sin(angle) * radiusZ;
    const distance = Math.hypot(x - centerX, z - centerZ);
    return distance <= roadHalfWidth + maxDistance
      ? { distance: Math.max(0, distance - roadHalfWidth), y: 0 }
      : null;
  };

  return {
    mapId,
    nameAr: 'ساحة تدريب مولدة',
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60) => roadSurfaceAt(x, z, maxDistance),
    getRenderedRoadY: () => 0,
    startHeading: 0,
    distanceLabelAr: '1.3 كم',
    bounds: {
      minX: -(radiusX + roadHalfWidth + 30),
      maxX: radiusX + roadHalfWidth + 30,
      minZ: -(radiusZ + roadHalfWidth + 30),
      maxZ: radiusZ + roadHalfWidth + 30,
    },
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
    dispose: () => {
      scene.remove(root);
      roadGeometry.dispose();
      laneMaterial.dispose();
    },
  };
}
