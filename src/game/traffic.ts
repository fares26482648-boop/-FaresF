import * as THREE from 'three';
import { ROADS, pointAt, roadsNear, type EgyptRoad } from './egyptRoads';
import { CARS_CATALOG } from './carsCatalog';
import { loadGlbModel } from './carModel';

interface TrafficCar {
  group: THREE.Group;
  road: EgyptRoad;
  direction: 1 | -1;
  speed: number;
  along: number;
  wheels: THREE.Object3D[];
  headlightLenses: THREE.Mesh[];
  headlightMaterial: THREE.MeshStandardMaterial;
  frontZ: number;
  lampX: number;
  lampY: number;
  facing: number;
  modelReady: boolean;
}

interface CachedModelMetrics {
  scale: number;
  ox: number;
  oy: number;
  oz: number;
  scaledWidth: number;
  scaledHeight: number;
  scaledLength: number;
}

const TRAFFIC_MODELS = CARS_CATALOG.filter((spec) =>
  Boolean(spec.modelUrl) &&
  !spec.modelUrl!.includes('tuktuk') &&
  !spec.modelUrl!.includes('metro') &&
  !spec.modelUrl!.includes('ambulance')
);

const modelMetricsCache = new Map<string, CachedModelMetrics>();
let sharedLensGeo: THREE.BoxGeometry | null = null;

function modelYaw(url: string): number {
  return [
    '2009_renault_megane_grand_tour',
    '2017_lotus_exige_cup_380',
    '2018_aston_martin_vantage_gte',
    '2020_jeep_gladiator',
  ].some((part) => url.includes(part)) ? Math.PI : 0;
}

export class AmbientTrafficSystem {
  private cars: TrafficCar[] = [];
  private root = new THREE.Group();
  private disposed = false;
  private loadGeneration = 0;
  private updateAccumulator = 0;
  private mobile: boolean;
  // Shared small pool of SpotLights (max 3 cars = 6 lights) avoids compiling 150+ shader lights in Three.js
  private spotPool: { spot: THREE.SpotLight; target: THREE.Object3D }[] = [];

  constructor(private scene: THREE.Scene, density: 'low' | 'medium' | 'high', mobile: boolean) {
    this.mobile = mobile;
    this.root.name = 'AmbientTrafficRealCars';
    this.scene.add(this.root);
    if (!sharedLensGeo) {
      sharedLensGeo = new THREE.BoxGeometry(0.19, 0.085, 0.035);
    }
    if (!mobile) {
      for (let i = 0; i < 6; i++) {
        const spot = new THREE.SpotLight(0xeaf4ff, 0, 76, 0.25, 0.72, 1.5);
        spot.castShadow = false;
        spot.visible = false;
        this.root.add(spot, spot.target);
        this.spotPool.push({ spot, target: spot.target });
      }
    }
    const count = mobile
      ? 3
      : (density === 'high' ? 48 : density === 'medium' ? 34 : 22);
    for (let i = 0; i < count; i++) this.addCar(i);
  }

  private addCar(index: number) {
    const group = new THREE.Group();
    group.name = 'AmbientTrafficRealCar';
    group.visible = false;

    const road = ROADS[index % ROADS.length];
    const direction: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const car: TrafficCar = {
      group, road, direction,
      speed: 14 + (index % 8) * 1.6,
      along: (index * 173 + 91) % Math.max(1, road.length),
      wheels: [],
      headlightLenses: [],
      headlightMaterial: new THREE.MeshStandardMaterial({
        color: 0xf4f8ff, emissive: 0xddeaff, emissiveIntensity: 0,
        roughness: 0.22, metalness: 0,
      }),
      frontZ: -2.2,
      lampX: 0.65,
      lampY: 0.55,
      facing: -1,
      modelReady: false,
    };
    this.root.add(group);
    this.cars.push(car);
    this.placeCar(car);

    const spec = TRAFFIC_MODELS[index % TRAFFIC_MODELS.length];
    const url = spec.modelUrl!;
    const generation = this.loadGeneration;
    void loadGlbModel(url).then((gltf) => {
      if (this.disposed || generation !== this.loadGeneration) return;
      const model = gltf.scene.clone(true);
      const yaw = modelYaw(url);
      model.rotation.y = yaw;

      let metrics = modelMetricsCache.get(url);
      if (!metrics) {
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const length = Math.max(size.x, size.z);
        const scale = 4.45 / Math.max(0.1, length);
        metrics = {
          scale,
          ox: -center.x * scale,
          oy: -box.min.y * scale,
          oz: -center.z * scale,
          scaledWidth: size.x * scale,
          scaledHeight: size.y * scale,
          scaledLength: size.z * scale,
        };
        modelMetricsCache.set(url, metrics);
      }

      model.scale.setScalar(metrics.scale);
      model.position.set(metrics.ox, metrics.oy, metrics.oz);
      const facing = yaw === Math.PI ? 1 : -1;
      const frontZ = facing < 0 ? -metrics.scaledLength * 0.5 : metrics.scaledLength * 0.5;
      const lampY = Math.max(0.35, metrics.scaledHeight * 0.38);
      car.frontZ = frontZ;
      car.lampX = metrics.scaledWidth * 0.29;
      car.lampY = lampY;
      car.facing = facing;

      for (const side of [-1, 1]) {
        const lampX = side * car.lampX;
        const lens = new THREE.Mesh(sharedLensGeo!, car.headlightMaterial);
        lens.position.set(lampX, lampY, frontZ + facing * 0.025);
        lens.renderOrder = 4;
        group.add(lens);
        car.headlightLenses.push(lens);
      }

      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          if (mesh.name.toLowerCase().includes('wheel') || mesh.name.toLowerCase().includes('tire')) {
            car.wheels.push(mesh);
          }
        }
      });
      group.add(model);
      car.modelReady = true;
      group.visible = true;
    }).catch(() => {
      group.visible = false;
    });
  }

  /** Keeps to the right-hand lane and follows the bends. */
  private placeCar(car: TrafficCar) {
    const p = pointAt(car.road, car.along);
    const dx = p.tx * car.direction;
    const dz = p.tz * car.direction;
    const lane = car.road.width * 0.24;
    car.group.position.set(p.x - dz * lane, 0.13, p.z + dx * lane);
    car.group.rotation.y = Math.atan2(-dx, -dz);
  }

  /** Puts the car back on a road close to the player, out of immediate sight. */
  private relocate(car: TrafficCar, x: number, z: number) {
    const angle = Math.random() * Math.PI * 2;
    const near = roadsNear(x + Math.cos(angle) * 250, z + Math.sin(angle) * 250);
    const local = near.length ? near : roadsNear(x, z);
    if (!local.length) return;
    car.road = local[Math.floor(Math.random() * local.length)];
    car.direction = Math.random() < 0.5 ? 1 : -1;
    let best = Infinity;
    car.road.pts.forEach(([px, pz], i) => {
      const d = Math.abs(Math.hypot(px - x, pz - z) - 250);
      if (d < best) {
        best = d;
        car.along = car.road.cum[i];
      }
    });
  }

  update(dt: number, playerX: number, playerZ: number, nightBlend = 0) {
    if (this.disposed) return;
    // Ambient traffic updates at a steady 30 Hz; rendering remains independent.
    this.updateAccumulator += Math.min(dt, 0.05);
    if (this.updateAccumulator < 1 / 30) return;
    const step = Math.min(this.updateAccumulator, 0.1);
    this.updateAccumulator = 0;

    const nightOn = nightBlend > 0.14;
    const nearestForLights: { car: TrafficCar; distSq: number }[] = [];

    for (const car of this.cars) {
      car.along += car.speed * step * car.direction;
      if (car.along > car.road.length || car.along < 0) {
        car.direction = car.direction === 1 ? -1 : 1;
        car.along = THREE.MathUtils.clamp(car.along, 0, car.road.length);
      }
      this.placeCar(car);
      let dx = car.group.position.x - playerX;
      let dz = car.group.position.z - playerZ;
      let distSq = dx * dx + dz * dz;
      if (distSq > 800 * 800) {
        this.relocate(car, playerX, playerZ);
        this.placeCar(car);
        dx = car.group.position.x - playerX;
        dz = car.group.position.z - playerZ;
        distSq = dx * dx + dz * dz;
      }

      const show = car.modelReady && distSq < 540 * 540;
      if (car.group.visible !== show) car.group.visible = show;
      car.headlightMaterial.emissiveIntensity = nightOn && show ? 3.0 : 0;

      if (nightOn && show && this.spotPool.length > 0 && distSq < 220 * 220) {
        nearestForLights.push({ car, distSq });
      }
    }

    if (this.spotPool.length > 0) {
      if (nearestForLights.length > 1) {
        nearestForLights.sort((a, b) => a.distSq - b.distSq);
      }
      const maxLit = Math.min(3, nearestForLights.length);
      for (let i = 0; i < 3; i++) {
        const entryL = this.spotPool[i * 2];
        const entryR = this.spotPool[i * 2 + 1];
        if (i >= maxLit) {
          entryL.spot.visible = false;
          entryR.spot.visible = false;
          continue;
        }
        const { car, distSq } = nearestForLights[i];
        const dist = Math.sqrt(distSq);
        const intensity = THREE.MathUtils.clamp((1 - dist / 240) * 90, 18, 90);
        const ry = car.group.rotation.y;
        const sinY = Math.sin(ry);
        const cosY = Math.cos(ry);
        const cx = car.group.position.x;
        const cy = car.group.position.y;
        const cz = car.group.position.z;
        const fz = car.frontZ;
        const tz = car.frontZ + car.facing * 38;

        for (let s = 0; s < 2; s++) {
          const side = s === 0 ? -1 : 1;
          const lx = side * car.lampX;
          const pair = s === 0 ? entryL : entryR;
          pair.spot.visible = true;
          pair.spot.intensity = intensity;
          pair.spot.position.set(
            cx + lx * cosY + fz * sinY,
            cy + car.lampY,
            cz - lx * sinY + fz * cosY
          );
          pair.target.position.set(
            cx + lx * 0.9 * cosY + tz * sinY,
            0.12,
            cz - lx * 0.9 * sinY + tz * cosY
          );
        }
      }
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loadGeneration++;
    this.scene.remove(this.root);
    for (const car of this.cars) {
      car.group.clear();
      car.wheels.length = 0;
      car.headlightLenses.length = 0;
      car.headlightMaterial.dispose();
    }
    this.cars = [];
    this.spotPool = [];
  }
}
