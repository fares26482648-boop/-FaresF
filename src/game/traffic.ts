import * as THREE from 'three';
import { CITY_ROADS, getRoadSurfaceY, type CityRoadSegment } from './openArena';
import { CARS_CATALOG } from './carsCatalog';
import { loadGlbModel } from './carModel';

interface TrafficCar {
  group: THREE.Group;
  road: CityRoadSegment;
  direction: 1 | -1;
  lane: number;
  speed: number;
  along: number;
  wheels: THREE.Object3D[];
  roadY: number;
  headlights: THREE.SpotLight[];
  headlightLenses: THREE.Mesh[];
  headlightMaterial: THREE.MeshStandardMaterial;
}

const TRAFFIC_MODELS = CARS_CATALOG.filter((spec) =>
  Boolean(spec.modelUrl) &&
  !spec.modelUrl!.includes('tuktuk') &&
  !spec.modelUrl!.includes('metro') &&
  !spec.modelUrl!.includes('ambulance')
);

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

  constructor(private scene: THREE.Scene, density: 'low' | 'medium' | 'high', mobile: boolean) {
    this.mobile = mobile;
    this.root.name = 'AmbientTrafficRealCars';
    this.scene.add(this.root);
    const count = mobile
      ? 2
      : (density === 'high' ? 76 : density === 'medium' ? 58 : 38);
    for (let i = 0; i < count; i++) this.addCar(i);
  }

  private addCar(index: number) {
    const group = new THREE.Group();
    group.name = 'AmbientTrafficRealCar';
    group.visible = false;

    const road = CITY_ROADS[index % CITY_ROADS.length];
    const direction: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const lane = road.width * 0.16 * (direction === 1 ? 1 : -1);
    const along = road.min + ((index * 173 + 91) % Math.max(1, road.max - road.min));
    const car: TrafficCar = {
      group, road, direction, lane,
      // Ambient traffic cruises briskly: roughly 90–145 km/h.
      speed: 25 + (index % 8) * 1.8,
      along,
      wheels: [],
      roadY: getRoadSurfaceY(road.orientation === 'ns' ? road.coord + lane : along, road.orientation === 'ns' ? along : road.coord + lane),
      headlights: [],
      headlightLenses: [],
      headlightMaterial: new THREE.MeshStandardMaterial({
        color: 0xf4f8ff, emissive: 0xddeaff, emissiveIntensity: 0,
        roughness: 0.22, metalness: 0,
      }),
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
      model.rotation.y = modelYaw(url);

      // Normalize each repository car model to a consistent road-going size,
      // then place its lowest point exactly on the road surface.
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const length = Math.max(size.x, size.z);
      const scale = 4.45 / Math.max(0.1, length);
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      const scaledWidth = size.x * scale;
      const scaledHeight = size.y * scale;
      const scaledLength = size.z * scale;
      const facing = modelYaw(url) === Math.PI ? 1 : -1;
      const frontZ = facing < 0 ? -scaledLength * 0.5 : scaledLength * 0.5;
      const lampY = Math.max(0.35, scaledHeight * 0.38);
      for (const side of [-1, 1]) {
        const lampX = side * scaledWidth * 0.29;
        const lens = new THREE.Mesh(
          new THREE.BoxGeometry(0.19, 0.085, 0.035),
          car.headlightMaterial
        );
        lens.position.set(lampX, lampY, frontZ + facing * 0.025);
        lens.renderOrder = 4;
        group.add(lens);
        car.headlightLenses.push(lens);

        if (!this.mobile) {
          const spot = new THREE.SpotLight(0xeaf4ff, 0, 76, 0.25, 0.72, 1.5);
          spot.position.set(lampX, lampY, frontZ);
          spot.castShadow = false;
          spot.target.position.set(lampX * 0.9, 0.12, frontZ + facing * 38);
          group.add(spot, spot.target);
          car.headlights.push(spot);
        }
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
      group.visible = true;
    }).catch(() => {
      // If an actual repository vehicle cannot load, do not display a fake bot car.
      group.visible = false;
    });
  }

  private placeCar(car: TrafficCar) {
    const { road, along, lane, direction, group } = car;
    if (road.orientation === 'ns') {
      group.position.set(road.coord + lane, car.roadY, along);
      group.rotation.y = direction === 1 ? Math.PI : 0;
    } else {
      group.position.set(along, car.roadY, road.coord + lane);
      group.rotation.y = direction === 1 ? -Math.PI / 2 : Math.PI / 2;
    }
  }

  private nearestRoad(x: number, z: number): CityRoadSegment {
    const ranked = CITY_ROADS
      .map((road) => ({
        road,
        distance: road.orientation === 'ns' ? Math.abs(x - road.coord) : Math.abs(z - road.coord),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 6);
    return ranked[Math.floor(Math.random() * ranked.length)]?.road ?? CITY_ROADS[0];
  }

  update(dt: number, playerX: number, playerZ: number, nightBlend = 0) {
    if (this.disposed) return;
    // Ambient traffic updates at a steady 30 Hz; rendering remains independent.
    this.updateAccumulator += Math.min(dt, 0.05);
    if (this.updateAccumulator < 1 / 30) return;
    const step = Math.min(this.updateAccumulator, 0.1);
    this.updateAccumulator = 0;
    for (const car of this.cars) {
      car.along += car.speed * step * car.direction;
      if (car.along > car.road.max - 30) car.along = car.road.min + 30;
      if (car.along < car.road.min + 30) car.along = car.road.max - 30;

      const x = car.road.orientation === 'ns' ? car.road.coord + car.lane : car.along;
      const z = car.road.orientation === 'ns' ? car.along : car.road.coord + car.lane;
      if (Math.hypot(x - playerX, z - playerZ) > 1120) {
        const road = this.nearestRoad(playerX, playerZ);
        car.road = road;
        car.direction = Math.random() < 0.5 ? 1 : -1;
        car.lane = road.width * 0.16 * (car.direction === 1 ? 1 : -1);
        const center = road.orientation === 'ns' ? playerZ : playerX;
        car.along = THREE.MathUtils.clamp(center + (Math.random() - 0.5) * 900, road.min + 40, road.max - 40);
        const roadX = road.orientation === 'ns' ? road.coord + car.lane : car.along;
        const roadZ = road.orientation === 'ns' ? car.along : road.coord + car.lane;
        car.roadY = getRoadSurfaceY(roadX, roadZ);
      }
      this.placeCar(car);
      const distance = Math.hypot(x - playerX, z - playerZ);
      const beamOn = nightBlend > 0.14 && distance < 270 && car.group.visible;
      for (const spot of car.headlights) {
        spot.visible = beamOn;
        spot.intensity = beamOn ? THREE.MathUtils.clamp((1 - distance / 340) * 95, 18, 95) : 0;
      }
      car.headlightMaterial.emissiveIntensity = nightBlend > 0.14 && car.group.visible ? 3.0 : 0;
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
      car.headlights.length = 0;
      car.headlightLenses.length = 0;
      car.headlightMaterial.dispose();
    }
    this.cars = [];
  }
}
