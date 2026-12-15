import * as THREE from 'three';
import { CITY_ROADS, getRoadSurfaceY, type CityRoadSegment } from './openArena';

interface TrafficCar {
  group: THREE.Group;
  road: CityRoadSegment;
  direction: 1 | -1;
  lane: number;
  speed: number;
  along: number;
  color: number;
}

const PAINTS = [0xe8e8e8, 0x172033, 0xb91c1c, 0x1d4ed8, 0x64748b, 0xd6a84b, 0x15803d, 0x111827, 0xf8fafc, 0x7c3aed];

export class AmbientTrafficSystem {
  private cars: TrafficCar[] = [];
  private root = new THREE.Group();
  private bodyGeo = new THREE.BoxGeometry(1.88, 0.62, 4.25);
  private cabinGeo = new THREE.BoxGeometry(1.58, 0.72, 2.05);
  private wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12);
  private glassGeo = new THREE.BoxGeometry(1.49, 0.48, 1.65);
  private wheelMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.94 });
  private glassMat = new THREE.MeshStandardMaterial({ color: 0x263b50, metalness: 0.18, roughness: 0.22 });
  private trimMat = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.55 });
  private headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
  private tailMat = new THREE.MeshBasicMaterial({ color: 0xc51f2d });
  private disposed = false;

  constructor(private scene: THREE.Scene, density: 'low' | 'medium' | 'high', mobile: boolean) {
    this.root.name = 'AmbientCityTraffic';
    this.scene.add(this.root);
    const count = mobile ? (density === 'high' ? 18 : density === 'medium' ? 12 : 7)
      : (density === 'high' ? 34 : density === 'medium' ? 23 : 13);
    for (let i = 0; i < count; i++) this.addCar(i);
  }

  private addCar(index: number) {
    const group = new THREE.Group();
    group.name = 'AmbientTrafficCar';
    const color = PAINTS[index % PAINTS.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.42, roughness: 0.34 });
    const body = new THREE.Mesh(this.bodyGeo, bodyMat);
    body.position.y = 0.68;
    body.castShadow = false;
    body.receiveShadow = true;
    group.add(body);

    const cabin = new THREE.Mesh(this.cabinGeo, bodyMat);
    cabin.position.set(0, 1.29, -0.12);
    group.add(cabin);
    const glass = new THREE.Mesh(this.glassGeo, this.glassMat);
    glass.position.set(0, 1.34, -0.12);
    group.add(glass);

    for (const x of [-0.91, 0.91]) {
      for (const z of [-1.34, 1.34]) {
        const wheel = new THREE.Mesh(this.wheelGeo, this.wheelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.37, z);
        group.add(wheel);
      }
    }
    const frontLights = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.035), this.headMat);
    frontLights.position.set(0, 0.76, -2.14);
    group.add(frontLights);
    const rearLights = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.035), this.tailMat);
    rearLights.position.set(0, 0.76, 2.14);
    group.add(rearLights);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.16, 0.12), this.trimMat);
    bumper.position.set(0, 0.48, 2.12);
    group.add(bumper);

    const road = CITY_ROADS[index % CITY_ROADS.length];
    const direction: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const lane = (road.width * 0.16) * (direction === 1 ? 1 : -1);
    const along = road.min + ((index * 173 + 91) % Math.max(1, road.max - road.min));
    this.root.add(group);
    this.cars.push({ group, road, direction, lane, speed: 13 + (index % 7) * 2.2, along, color });
    this.placeCar(this.cars[this.cars.length - 1]);
  }

  private placeCar(car: TrafficCar) {
    const { road, along, lane, direction, group } = car;
    if (road.orientation === 'ns') {
      group.position.set(road.coord + lane, getRoadSurfaceY(road.coord + lane, along), along);
      group.rotation.y = direction === 1 ? Math.PI : 0;
    } else {
      group.position.set(along, getRoadSurfaceY(along, road.coord + lane), road.coord + lane);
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

  update(dt: number, playerX: number, playerZ: number) {
    if (this.disposed) return;
    for (const car of this.cars) {
      car.along += car.speed * dt * car.direction;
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
      }
      this.placeCar(car);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const car of this.cars) {
      this.root.remove(car.group);
      car.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial &&
            mesh.material !== this.wheelMat && mesh.material !== this.glassMat && mesh.material !== this.trimMat) {
          mesh.material.dispose();
        }
      });
    }
    this.scene.remove(this.root);
    this.bodyGeo.dispose();
    this.cabinGeo.dispose();
    this.wheelGeo.dispose();
    this.glassGeo.dispose();
    this.wheelMat.dispose();
    this.glassMat.dispose();
    this.trimMat.dispose();
    this.headMat.dispose();
    this.tailMat.dispose();
    this.cars = [];
  }
}
