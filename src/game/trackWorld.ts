import * as THREE from 'three';
import { type RaceMapId } from './raceMaps';

interface FuelStationZone { x: number; z: number; radius: number; nameAr: string }
interface CheckpointZone { id: string; x: number; z: number; speedLimit: number; nameAr: string }
interface SpeedBumpZone { x: number; z: number; radius: number; ux: number; uz: number; halfW: number; halfL: number }
interface ChallengeGateZone { id: string; x: number; z: number; kind: 'speed' | 'drift'; targetVal: number; labelAr: string }
export interface SolidBox {
  x: number; z: number; hw: number; hd: number; h: number; minY?: number; maxY?: number;
  obb?: { hw: number; hl: number; heading: number };
}
export interface TrackWorld {
  mapId: RaceMapId; nameAr: string; waypoints: { x: number; y: number; z: number }[];
  getRoadSurfaceAt: (_x: number, _z: number, _maxDistance?: number, _referenceY?: number) => { distance: number; y: number } | null;
  getRenderedRoadY: (_x: number, _z: number, _fromY: number) => number | null;
  startHeading: number; distanceLabelAr: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  fuelStations: FuelStationZone[]; checkpoints: CheckpointZone[]; solids: Record<string, SolidBox[]>;
  speedBumps: SpeedBumpZone[]; challengeGates: ChallengeGateZone[]; ready: Promise<void>;
  setDrawDistance: (_distance: string | number) => void;
  setDayNightState: (_nightBlend: number, _goldenBlend: number) => void;
  setTextureAnisotropy: (_anisotropy: number) => void;
  update: (_dt: number, _now: number, _reflectionStrength: number, _px: number, _pz: number, _roadWetness?: number) => void;
  prewarm: (_px: number, _pz: number) => void;
  checkLampHit: (_px: number, _pz: number, _speedMs: number, vx: number, vz: number, _onCrash?: (strength: number) => void) => { hit: false; vx: number; vz: number };
  dispose: () => void;
}

export async function buildTrackWorld(scene: THREE.Scene, mapId: RaceMapId): Promise<TrackWorld> {
  const root = new THREE.Group();
  root.name = 'GeneratedStraightRaceRoad';

  const roadLength = 80000;
  const roadHalfWidth = 18;
  const shoulderWidth = 5;
  const roadStart = -roadLength / 2;
  const roadEnd = roadLength / 2;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(roadLength + 500, 900),
    new THREE.MeshStandardMaterial({ color: 0x777b72, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  root.add(ground);

  // Broad asphalt strip and realistic paved shoulders, all level with the ground.
  const asphalt = new THREE.Mesh(
    new THREE.PlaneGeometry(roadLength, roadHalfWidth * 2),
    new THREE.MeshPhysicalMaterial({ color: 0x292d31, roughness: 0.78, metalness: 0.015 })
  );
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.y = 0.012;
  asphalt.receiveShadow = true;
  root.add(asphalt);

  const shoulderMaterial = new THREE.MeshStandardMaterial({ color: 0x9b9b91, roughness: 0.95 });
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(
      new THREE.PlaneGeometry(roadLength, shoulderWidth),
      shoulderMaterial
    );
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(0, 0.002, side * (roadHalfWidth + shoulderWidth / 2));
    shoulder.receiveShadow = true;
    root.add(shoulder);
  }

  const markingMaterial = new THREE.MeshBasicMaterial({ color: 0xf4f0df });
  const yellowMaterial = new THREE.MeshBasicMaterial({ color: 0xf2c329 });
  const addStripe = (x: number, z: number, length: number, width: number, material: THREE.Material) => {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(length, width), material);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(x, 0.045, z);
    root.add(stripe);
  };

  // Solid edge lines and a dashed center line for a long, straight racing stretch.
  addStripe(0, -roadHalfWidth + 1.1, roadLength, 0.32, markingMaterial);
  addStripe(0, roadHalfWidth - 1.1, roadLength, 0.32, markingMaterial);
  addStripe(0, 0, roadLength, 0.22, yellowMaterial);
  // Batch thousands of dashed center-line segments into one geometry to keep an 80 km road performant.
  const dashPositions: number[] = [];
  const dashIndices: number[] = [];
  for (let x = roadStart + 12; x < roadEnd - 12; x += 22) {
    const halfLength = 5;
    const halfWidth = 0.09;
    const base = dashPositions.length / 3;
    dashPositions.push(
      x - halfLength, 0.047, -halfWidth,
      x + halfLength, 0.047, -halfWidth,
      x + halfLength, 0.047, halfWidth,
      x - halfLength, 0.047, halfWidth,
    );
    dashIndices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const dashGeometry = new THREE.BufferGeometry();
  dashGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dashPositions, 3));
  dashGeometry.setIndex(dashIndices);
  dashGeometry.computeVertexNormals();
  root.add(new THREE.Mesh(dashGeometry, markingMaterial));

  // Subtle start/finish marking across the track.
  const finish = new THREE.Mesh(new THREE.PlaneGeometry(3.2, roadHalfWidth * 2 - 2), markingMaterial);
  finish.rotation.x = -Math.PI / 2;
  finish.position.set(roadStart + 65, 0.05, 0);
  root.add(finish);

  const waypoints = Array.from({ length: 401 }, (_, i) => ({
    x: roadStart + (i / 400) * roadLength,
    y: 0,
    z: 0,
  }));

  scene.add(root);

  const roadSurfaceAt = (x: number, z: number, maxDistance: number) => {
    const longitudinalDistance = Math.max(roadStart - x, 0, x - roadEnd);
    const lateralDistance = Math.max(Math.abs(z) - roadHalfWidth, 0);
    const distance = Math.hypot(longitudinalDistance, lateralDistance);
    return distance <= maxDistance
      ? { distance, y: 0 }
      : null;
  };

  return {
    mapId,
    nameAr: 'طريق سباق مستقيم',
    waypoints,
    getRoadSurfaceAt: (x, z, maxDistance = 60) => roadSurfaceAt(x, z, maxDistance),
    getRenderedRoadY: () => 0,
    startHeading: 0,
    distanceLabelAr: '80 كم',
    bounds: {
      minX: roadStart - 100,
      maxX: roadEnd + 100,
      minZ: -(roadHalfWidth + shoulderWidth + 100),
      maxZ: roadHalfWidth + shoulderWidth + 100,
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
      (asphalt.geometry as THREE.BufferGeometry).dispose();
      dashGeometry.dispose();
      (asphalt.material as THREE.Material).dispose();
      shoulderMaterial.dispose();
      markingMaterial.dispose();
      yellowMaterial.dispose();
      (ground.geometry as THREE.BufferGeometry).dispose();
      (ground.material as THREE.Material).dispose();
    },
  };
}
