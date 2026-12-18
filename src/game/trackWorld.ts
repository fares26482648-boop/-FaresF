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
  // Keep vertex coordinates local to short sections. Huge single planes lose float precision
  // as the car moves far down the 80 km track, making markings appear to tear or flicker.
  const sectionLength = 2000;
  const sectionCount = Math.ceil(roadLength / sectionLength);
  const roadGeometries: THREE.BufferGeometry[] = [];
  const groundGeometries: THREE.BufferGeometry[] = [];
  const markingGeometries: THREE.BufferGeometry[] = [];

  const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x777b72, roughness: 1 });
  const asphaltMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x34383b, roughness: 0.88, metalness: 0.025,
    clearcoat: 0.08, clearcoatRoughness: 0.92,
  });
  // Procedural fine aggregate texture: deterministic speckle, subtle tire wear and grain.
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const asphaltCtx = asphaltCanvas.getContext('2d');
  if (asphaltCtx) {
    asphaltCtx.fillStyle = '#34383b';
    asphaltCtx.fillRect(0, 0, 512, 512);
    let seed = 80421;
    for (let i = 0; i < 24000; i++) {
      seed = (seed * 1664525 + 1013904223) | 0;
      const x = (seed >>> 16) & 511;
      seed = (seed * 1664525 + 1013904223) | 0;
      const y = (seed >>> 16) & 511;
      seed = (seed * 1664525 + 1013904223) | 0;
      const shade = 38 + (seed & 31);
      const alpha = 0.08 + ((seed >>> 8) & 15) / 100;
      asphaltCtx.fillStyle = 'rgba(' + shade + ',' + shade + ',' + (shade + 2) + ',' + alpha + ')';
      asphaltCtx.fillRect(x, y, 1 + (seed & 1), 1 + ((seed >>> 1) & 1));
    }
    // Faint elongated wheel-track scuffs, not a high-contrast repeating pattern.
    for (const z of [154, 210, 300, 358]) {
      const gradient = asphaltCtx.createLinearGradient(0, z - 8, 0, z + 8);
      gradient.addColorStop(0, 'rgba(18,20,22,0)');
      gradient.addColorStop(0.5, 'rgba(18,20,22,0.12)');
      gradient.addColorStop(1, 'rgba(18,20,22,0)');
      asphaltCtx.fillStyle = gradient;
      asphaltCtx.fillRect(0, z - 8, 512, 16);
    }
  }
  const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
  asphaltTexture.colorSpace = THREE.SRGBColorSpace;
  asphaltTexture.wrapS = THREE.RepeatWrapping;
  asphaltTexture.wrapT = THREE.RepeatWrapping;
  asphaltTexture.repeat.set(4, 2);
  asphaltTexture.anisotropy = 8;
  asphaltMaterial.map = asphaltTexture;

  const shoulderMaterial = new THREE.MeshStandardMaterial({ color: 0x9b9b91, roughness: 0.96 });
  const markingMaterial = new THREE.MeshBasicMaterial({ color: 0xf4f0df });
  const yellowMaterial = new THREE.MeshBasicMaterial({ color: 0xe6bd28 });

  const addPlaneSection = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    collection: THREE.BufferGeometry[],
    receiveShadow = false,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = receiveShadow;
    root.add(mesh);
    collection.push(geometry);
  };

  for (let section = 0; section < sectionCount; section++) {
    const centerX = roadStart + section * sectionLength + sectionLength / 2;
    const actualLength = Math.min(sectionLength, roadEnd - (roadStart + section * sectionLength));
    // Split distant ground into smaller local meshes too, but keep it visually seamless.
    const groundGeometry = new THREE.PlaneGeometry(actualLength + 20, 900);
    addPlaneSection(groundGeometry, groundMaterial, centerX, -0.12, 0, groundGeometries, true);

    const asphaltGeometry = new THREE.PlaneGeometry(actualLength, roadHalfWidth * 2);
    addPlaneSection(asphaltGeometry, asphaltMaterial, centerX, 0.012, 0, roadGeometries, true);

    for (const side of [-1, 1]) {
      const shoulderGeometry = new THREE.PlaneGeometry(actualLength, shoulderWidth);
      addPlaneSection(
        shoulderGeometry, shoulderMaterial, centerX, 0.002,
        side * (roadHalfWidth + shoulderWidth / 2), roadGeometries, true
      );
    }

    // Per-section solid edge lines and double yellow center marking use bounded local geometry.
    for (const edgeZ of [-roadHalfWidth + 1.1, roadHalfWidth - 1.1]) {
      const edgeGeometry = new THREE.PlaneGeometry(actualLength, 0.32);
      addPlaneSection(edgeGeometry, markingMaterial, centerX, 0.045, edgeZ, markingGeometries);
    }
    const centerLineGeometry = new THREE.PlaneGeometry(actualLength, 0.22);
    addPlaneSection(centerLineGeometry, yellowMaterial, centerX, 0.045, 0, markingGeometries);

    // Batch dashes within each section so no vertex uses the full ±40 km world coordinate.
    const localDashPositions: number[] = [];
    const localDashIndices: number[] = [];
    const sectionStart = roadStart + section * sectionLength;
    const sectionEnd = sectionStart + actualLength;
    const firstDash = Math.ceil((sectionStart + 12 - (roadStart + 12)) / 22) * 22 + roadStart + 12;
    for (let dashX = firstDash; dashX < sectionEnd - 12; dashX += 22) {
      const localX = dashX - centerX;
      const halfLength = 5;
      const halfWidth = 0.09;
      const base = localDashPositions.length / 3;
      localDashPositions.push(
        localX - halfLength, 0.047, -halfWidth,
        localX + halfLength, 0.047, -halfWidth,
        localX + halfLength, 0.047, halfWidth,
        localX - halfLength, 0.047, halfWidth,
      );
      localDashIndices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    const dashGeometry = new THREE.BufferGeometry();
    dashGeometry.setAttribute('position', new THREE.Float32BufferAttribute(localDashPositions, 3));
    dashGeometry.setIndex(localDashIndices);
    dashGeometry.computeVertexNormals();
    const dashMesh = new THREE.Mesh(dashGeometry, markingMaterial);
    dashMesh.position.set(centerX, 0, 0);
    root.add(dashMesh);
    markingGeometries.push(dashGeometry);
  }

  // Subtle start/finish marking, localized around the start line.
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
    setTextureAnisotropy: (anisotropy) => { asphaltTexture.anisotropy = Math.max(1, anisotropy); },
    update: () => {},
    prewarm: () => {},
    checkLampHit: (_px, _pz, _speedMs, vx, vz) => ({ hit: false, vx, vz }),
    dispose: () => {
      scene.remove(root);
      roadGeometries.forEach((geometry) => geometry.dispose());
      groundGeometries.forEach((geometry) => geometry.dispose());
      markingGeometries.forEach((geometry) => geometry.dispose());
      asphaltTexture.dispose();
      groundMaterial.dispose();
      asphaltMaterial.dispose();
      shoulderMaterial.dispose();
      markingMaterial.dispose();
      yellowMaterial.dispose();
      (finish.geometry as THREE.BufferGeometry).dispose();
    },
  };
}
