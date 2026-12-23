import * as THREE from 'three';
import { CARS_CATALOG } from './carsCatalog';
import { CAR_SCALE } from './carBuilder';
import { loadGlbModel } from './carModel';
import type { RaceMapId } from './raceMaps';

interface TrafficWheel {
  mesh: THREE.Object3D;
  spinSign: number;
  radius: number;
}

interface TrafficCar {
  group: THREE.Group;
  direction: 1 | -1;
  parked: boolean;
  lane: number;
  baseSpeed: number;
  speed: number;
  along: number;
  wheels: TrafficWheel[];
  headlightLenses: THREE.Mesh[];
  headlightMaterial: THREE.MeshStandardMaterial;
  taillightLenses: THREE.Mesh[];
  taillightMaterial: THREE.MeshStandardMaterial;
  frontZ: number;
  rearZ: number;
  lampX: number;
  lampY: number;
  facing: number;
  braking: boolean;
  fx: number;
  fz: number;
  modelReady: boolean;
  /** Extra parked cars that only exist in online rooms, so every player sees the same obstacles. */
  roomOnly?: boolean;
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
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();

function modelYaw(url: string): number {
  return [
    '2009_renault_megane_grand_tour',
    '2017_lotus_exige_cup_380',
    '2018_aston_martin_vantage_gte',
    '2020_jeep_gladiator',
  ].some((part) => url.includes(part)) ? Math.PI : 0;
}

export interface TrafficBody {
  x: number;
  z: number;
  heading: number;
  hw: number;
  hl: number;
  speed: number;
  fx: number;
  fz: number;
  slow: (_factor: number) => void;
}

interface PathSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
}

/** Closed driving loop built from the arena waypoints (exact, no probing needed). */
class TrafficPath {
  readonly samples: PathSample[] = [];
  readonly cum: number[] = [];
  length = 0;
  onRoad = 0;

  constructor(
    waypoints: { x: number; z: number }[],
    groundY: (_x: number, _z: number) => number | null
  ) {
    const curve = new THREE.CatmullRomCurve3(
      waypoints.map((w) => new THREE.Vector3(w.x, 0, w.z)),
      true,
      'centripetal'
    );
    const n = 360;
    const pts = curve.getSpacedPoints(n);
    pts.pop();
    let acc = 0;
    let lastY = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const gy = groundY(a.x, a.z);
      if (gy !== null) this.onRoad++;
      lastY = gy ?? lastY;
      this.samples.push({ x: a.x, z: a.z, y: lastY, tx: dx / len, tz: dz / len });
      this.cum.push(acc);
      acc += len;
    }
    this.length = acc;
  }

  at(s: number): PathSample {
    const L = this.length;
    const t = ((s % L) + L) % L;
    const n = this.samples.length;
    const step = L / n;
    const f = t / step;
    const i = Math.min(n - 1, Math.floor(f));
    const k = f - i;
    const a = this.samples[i];
    const b = this.samples[(i + 1) % n];
    const tx = a.tx + (b.tx - a.tx) * k;
    const tz = a.tz + (b.tz - a.tz) * k;
    const tl = Math.hypot(tx, tz) || 1;
    return {
      x: a.x + (b.x - a.x) * k,
      z: a.z + (b.z - a.z) * k,
      y: a.y + (b.y - a.y) * k,
      tx: tx / tl,
      tz: tz / tl,
    };
  }
}

const LANE_OFFSET = 5.2;
const PARK_OFFSET = 13.2;

export class AmbientTrafficSystem {
  private cars: TrafficCar[] = [];
  private root = new THREE.Group();
  private disposed = false;
  private loadGeneration = 0;
  private updateAccumulator = 0;
  private path: TrafficPath;
  private bodies: TrafficBody[] = [];
  /** In online rooms only parked cars are used: moving traffic reacts to each device's own player and would differ between friends. */
  private roomMode = false;
  private readonly straightTraffic: boolean;
  private readonly straightMinX: number;
  private readonly straightMaxX: number;
  private readonly mobile: boolean;
  setRoomMode(on: boolean) {
    this.roomMode = on;
  }
  private isActive(car: TrafficCar): boolean {
    return this.roomMode ? car.parked : !car.roomOnly;
  }
  private groundY: (_x: number, _z: number) => number | null;
  get roadCoverage() { return this.path.onRoad / this.path.samples.length; }

  constructor(
    private scene: THREE.Scene,
    waypoints: { x: number; z: number }[],
    groundY: (_x: number, _z: number) => number | null,
    private readonly mobile: boolean,
    private avoidS = 0,
    mapId: RaceMapId = 'hongkong'
  ) {
    this.groundY = groundY;
    this.straightTraffic = mapId === 'practice';
    this.straightMinX = Math.min(...waypoints.map((p) => p.x));
    this.straightMaxX = Math.max(...waypoints.map((p) => p.x));
    this.root.name = 'AmbientTrafficRealCars';
    this.scene.add(this.root);
    this.path = new TrafficPath(waypoints, groundY);
    // Stream dense traffic around the player on the long straight road, with stable lane assignment.
    const moving = this.straightTraffic ? (mobile ? 18 : 40) : (mobile ? 10 : 22);
    const parked = this.straightTraffic ? 0 : (mobile ? 6 : 12);
    const roomExtra = mobile ? 6 : 10;
    const L = this.path.length;
    let idx = 0;
    // Spread moving cars around the loop, away from the start line.
    for (let i = 0; i < moving; i++) {
      const s = this.avoidS + 60 + ((L - 120) * (i + 0.5)) / moving;
      this.addCar(idx++, s, i % 2 === 0 ? 1 : -1, false);
    }
    for (let i = 0; i < parked; i++) {
      const s = this.avoidS + 70 + ((L - 140) * (i + 0.25)) / parked;
      this.addCar(idx++, s, i % 2 === 0 ? 1 : -1, true);
    }
    for (let i = 0; i < roomExtra; i++) {
      const s = this.avoidS + 95 + ((L - 190) * (i + 0.6)) / roomExtra;
      this.addCar(idx++, s, i % 2 === 0 ? -1 : 1, true, true);
    }
  }

  private addCar(index: number, along: number, direction: 1 | -1, parked: boolean, roomOnly = false) {
    if (parked) {
      const p = this.path.at(along);
      const rx = p.x - p.tz * direction * PARK_OFFSET;
      const rz = p.z + p.tx * direction * PARK_OFFSET;
      if (this.groundY(rx, rz) === null) return;
    }
    const group = new THREE.Group();
    group.name = parked ? 'AmbientParkedCar' : 'AmbientTrafficRealCar';
    group.visible = false;
    const baseSpeed = 12 + (index % 6) * 1.8;
    const car: TrafficCar = {
      group,
      direction,
      parked,
      lane: parked ? PARK_OFFSET : LANE_OFFSET + (index % 2) * 0.0,
      baseSpeed,
      speed: parked ? 0 : baseSpeed,
      along,
      wheels: [],
      headlightLenses: [],
      headlightMaterial: new THREE.MeshStandardMaterial({
        color: 0xf4f8ff, emissive: 0xddeaff, emissiveIntensity: 0, roughness: 0.2, metalness: 0,
      }),
      taillightLenses: [],
      taillightMaterial: new THREE.MeshStandardMaterial({
        color: 0xaa111a, emissive: 0xff1a24, emissiveIntensity: 0, roughness: 0.25, metalness: 0,
      }),
      frontZ: -2.2, rearZ: 2.2, lampX: 0.65, lampY: 0.55,
      facing: -1, braking: false, fx: 0, fz: -1, modelReady: false, roomOnly,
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
        const scale = (4.45 * CAR_SCALE) / Math.max(0.1, length);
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
      const frontZ = -metrics.scaledLength * 0.5;
      const rearZ = metrics.scaledLength * 0.5;
      const lampY = Math.max(0.35, metrics.scaledHeight * 0.38);
      car.frontZ = frontZ;
      car.rearZ = rearZ;
      car.lampX = metrics.scaledWidth * 0.29;
      car.lampY = lampY;
      // Lamps use the car model's own glow; no box lenses in front of them.
      const spinSign = yaw === Math.PI ? 1 : -1;
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const lname = mesh.name.toLowerCase();
        if ((lname.includes('wheel') || lname.includes('tire')) && mesh.geometry) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          const bb = mesh.geometry.boundingBox;
          if (bb) {
            bb.getCenter(_tmpCenter);
            bb.getSize(_tmpSize);
            const approxRadius = Math.max(0.24, _tmpSize.y * metrics!.scale * 0.5);
            if (_tmpCenter.length() * metrics!.scale < approxRadius * 0.35) {
              car.wheels.push({ mesh, spinSign, radius: approxRadius });
            }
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

  private placeCar(car: TrafficCar) {
    const p = this.path.at(car.along);
    const dx = p.tx * car.direction;
    const dz = p.tz * car.direction;
    car.fx = dx;
    car.fz = dz;
    // Right-hand side of the travel direction.
    car.group.position.set(p.x - dz * car.lane, p.y, p.z + dx * car.lane);
    car.group.rotation.y = Math.atan2(-dx, -dz);
  }

  /** Visits every car within `radius` of (x,z) so the engine can run its own collision response. */
  forEachNear(x: number, z: number, radius: number, cb: (_body: TrafficBody) => void) {
    const r2 = radius * radius;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!car.modelReady || !this.isActive(car)) continue;
      const dx = car.group.position.x - x;
      const dz = car.group.position.z - z;
      if (dx * dx + dz * dz > r2) continue;
      const body = this.bodies[i] ||= {
        x: 0, z: 0, heading: 0, hw: 1.05, hl: 2.2, speed: 0, fx: 0, fz: -1,
        slow: () => {},
      };
      body.x = car.group.position.x;
      body.z = car.group.position.z;
      body.heading = car.group.rotation.y;
      body.hl = Math.max(1.8, Math.abs(car.rearZ - car.frontZ) * 0.5);
      body.speed = car.speed;
      body.fx = car.fx;
      body.fz = car.fz;
      body.slow = (f) => { car.speed *= f; };
      cb(body);
    }
  }

  update(dt: number, playerX: number, playerZ: number, nightBlend = 0) {
    if (this.disposed) return;
    this.updateAccumulator += Math.min(dt, 0.05);
    if (this.updateAccumulator < 1 / 30) return;
    const step = Math.min(this.updateAccumulator, 0.1);
    this.updateAccumulator = 0;
    const nightOn = nightBlend > 0.14;
    const L = this.path.length;
    const straightPlayerAlong = this.straightTraffic
      ? THREE.MathUtils.clamp(
          ((playerX - this.straightMinX) / Math.max(1, this.straightMaxX - this.straightMinX)) * (L * 0.5),
          0,
          L
        )
      : 0;
    const straightBand = this.mobile ? 430 : 620;
    const movingCount = this.straightTraffic
      ? this.cars.filter((entry) => !entry.parked && this.isActive(entry)).length
      : 0;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!car.parked && this.isActive(car)) {
        if (this.straightTraffic) {
          const slot = movingCount > 1 ? (i / (movingCount - 1)) * 2 - 1 : 0;
          car.along = THREE.MathUtils.clamp(straightPlayerAlong + slot * straightBand, 8, L - 8);
          car.lane = 3.35 + (Math.floor(i / 2) % 2) * 3.7;
        }
        let targetSpeed = car.baseSpeed;
        let braking = false;
        for (let j = 0; j < this.cars.length; j++) {
          if (i === j) continue;
          const other = this.cars[j];
          if (other.parked || other.direction !== car.direction) continue;
          let gap = (other.along - car.along) * car.direction;
          gap = ((gap % L) + L) % L;
          if (gap > 0 && gap < 15) {
            targetSpeed = Math.min(targetSpeed, gap < 8.5 ? 0 : other.speed * 0.85);
            braking = true;
          }
        }
        const toPX = playerX - car.group.position.x;
        const toPZ = playerZ - car.group.position.z;
        const fwdDot = toPX * car.fx + toPZ * car.fz;
        if (fwdDot > 2 && fwdDot < 17) {
          const latDist = Math.abs(toPX * -car.fz + toPZ * car.fx);
          if (latDist < 2.9) {
            targetSpeed = Math.min(targetSpeed, fwdDot < 9 ? 0 : car.baseSpeed * 0.3);
            braking = true;
          }
        }
        car.braking = braking;
        car.speed += (targetSpeed - car.speed) * Math.min(1, step * (braking ? 9.5 : 4.2));
        car.along += car.speed * step * car.direction;
        this.placeCar(car);
        if (car.wheels.length > 0 && car.speed > 0.05) {
          const distStep = car.speed * step;
          for (const wh of car.wheels) {
            wh.mesh.rotation.x = (wh.mesh.rotation.x + wh.spinSign * (distStep / wh.radius)) % (Math.PI * 2);
          }
        }
      }
      const dx = car.group.position.x - playerX;
      const dz = car.group.position.z - playerZ;
      const show = car.modelReady && this.isActive(car) && dx * dx + dz * dz < 520 * 520;
      if (car.group.visible !== show) car.group.visible = show;
      car.headlightMaterial.emissiveIntensity = nightOn && show && !car.parked ? 3.2 : 0;
      car.taillightMaterial.emissiveIntensity = show
        ? (car.braking ? 3.4 : nightOn ? 0.95 : 0)
        : 0;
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
      car.headlightMaterial.dispose();
      car.taillightMaterial.dispose();
    }
    this.cars = [];
    this.bodies = [];
  }
}
