import * as THREE from 'three';
import { CARS_CATALOG } from './carsCatalog';
import { CAR_SCALE } from './carBuilder';
import { loadGlbModel } from './carModel';
import { dentCar, resetCarDamage } from './damage';

/** Returns the drivable surface height at (x,z) near `refY`, or null when there is no road there. */
export type TrafficGroundY = (_x: number, _z: number, _refY: number) => number | null;

export interface TrafficOptions {
  /** 'loop' = closed circuit built from the waypoints (Hong Kong). 'straight' = endless straight highway. */
  kind: 'loop' | 'straight';
  mobile: boolean;
  /** Loop mode: path distance around the start line that stays free of moving traffic. */
  avoidS?: number;
}

interface TrafficWheel {
  mesh: THREE.Object3D;
  spinSign: number;
  radius: number;
}

interface TrafficCar {
  group: THREE.Group;
  direction: 1 | -1;
  parked: boolean;
  roomOnly: boolean;
  laneIdx: number;
  /** Lateral offset (to the right of the travel direction). Loop mode recomputes it from the measured road width. */
  lat: number;
  /** Desired cruising speed (m/s). */
  v0: number;
  speed: number;
  along: number;
  accelMax: number;
  headway: number;
  wheels: TrafficWheel[];
  frontZ: number;
  rearZ: number;
  modelReady: boolean;
  /** Not on the road right now (waiting to be re-spawned near the player). */
  waiting: boolean;
  pendingMode: 'ahead' | 'behind' | 'seed';
  braking: boolean;
  fx: number;
  fz: number;
  pitch: number;
  roll: number;
  lastYaw: number;
  /** Crash state: seconds the car stays out of control after being hit. */
  crash: number;
  /** Displacement from the lane line caused by impacts, with its own velocity and spin. */
  offX: number;
  offZ: number;
  offVX: number;
  offVZ: number;
  yawOff: number;
  yawVel: number;
  // Deterministic roadside parking pool (straight highway).
  poolN: number;
  poolIdx: number;
  poolSpacing: number;
  poolPhase: number;
  poolSide: number;
  slot: number;
  dented: boolean;
  lastDentAt: number;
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

const isHeavyModel = (url: string) => url.includes('lotus') || url.includes('aston');

/**
 * Model pool for traffic. The detailed sports cars have ~100 meshes each, so phones only get the
 * light models and desktops get the sports cars rarely, keeping draw calls low with dense traffic.
 */
function buildModelPool(mobile: boolean): string[] {
  const pool: string[] = [];
  const light = TRAFFIC_MODELS.map((spec) => spec.modelUrl!).filter((url) => !isHeavyModel(url));
  const heavy = TRAFFIC_MODELS.map((spec) => spec.modelUrl!).filter((url) => isHeavyModel(url));
  for (let round = 0; round < 5; round++) {
    for (const url of light) pool.push(url);
    if (!mobile && round % 2 === 0) for (const url of heavy) pool.push(url);
  }
  return pool.length > 0 ? pool : TRAFFIC_MODELS.map((spec) => spec.modelUrl!);
}

const modelMetricsCache = new Map<string, CachedModelMetrics>();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _dentContact = new THREE.Vector3();
const _dentInto = new THREE.Vector3();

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
  /** World velocity of the traffic car (path motion plus any impact slide). */
  vx: number;
  vz: number;
  /** Applies a velocity change (m/s) and a spin change (rad/s) to the traffic car after an impact. */
  knock: (_dvx: number, _dvz: number, _dyaw: number) => void;
  /** Crumples the car's body panels around a world-space impact point; `into` is the push direction (into the car). */
  dent: (_wx: number, _wz: number, _intoX: number, _intoZ: number, _depth: number, _radius: number) => void;
}

interface PathSample {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
}

const CAR_LENGTH = 4.6;
const wrapAngle = (a: number) => {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
};

/** Closed driving loop built from the waypoints, with measured road width and corner speed limits. */
class LoopPath {
  readonly samples: PathSample[] = [];
  readonly cum: number[] = [];
  length = 0;
  private step = 1;
  private probeStride = 6;
  private hwR: Float32Array;
  private hwL: Float32Array;
  private capF: Float32Array;
  private capB: Float32Array;

  constructor(
    waypoints: { x: number; y?: number; z: number }[],
    groundY: TrafficGroundY
  ) {
    const curve = new THREE.CatmullRomCurve3(
      waypoints.map((w) => new THREE.Vector3(w.x, w.y ?? 0, w.z)),
      true,
      'centripetal'
    );
    const total = curve.getLength();
    const n = Math.max(120, Math.round(total / 2));
    const pts = curve.getSpacedPoints(n);
    pts.pop();
    const count = pts.length;

    // Exact heights: refine every third sample against the real road surface and blend in between.
    const anchorOffset = new Float32Array(count);
    for (let i = 0; i < count; i += 3) {
      const p = pts[i];
      const gy = groundY(p.x, p.z, p.y);
      anchorOffset[i] = gy !== null && Math.abs(gy - p.y) < 1.2 ? gy - p.y : 0;
    }
    for (let i = 0; i < count; i++) {
      if (i % 3 === 0) continue;
      const a = i - (i % 3);
      const b = a + 3 < count ? a + 3 : 0;
      const k = (i - a) / 3;
      anchorOffset[i] = anchorOffset[a] + (anchorOffset[b] - anchorOffset[a]) * k;
    }

    let acc = 0;
    for (let i = 0; i < count; i++) {
      const prev = pts[(i - 1 + count) % count];
      const cur = pts[i];
      const next = pts[(i + 1) % count];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const dl = Math.hypot(dx, dz) || 1;
      this.samples.push({ x: cur.x, z: cur.z, y: cur.y + anchorOffset[i], tx: dx / dl, tz: dz / dl });
      this.cum.push(acc);
      acc += Math.hypot(next.x - cur.x, next.z - cur.z);
    }
    this.length = acc;
    this.step = acc / count;

    // Road half-width on each side of the centre line, probed every ~12 m.
    const probes = Math.ceil(count / this.probeStride);
    let hwR = new Float32Array(probes);
    let hwL = new Float32Array(probes);
    const offsets = [1.5, 3, 4.5, 6, 7.5, 9];
    for (let j = 0; j < probes; j++) {
      const s = this.samples[Math.min(count - 1, j * this.probeStride)];
      const centreOk = groundY(s.x, s.z, s.y) !== null;
      if (!centreOk) {
        hwR[j] = 5.5;
        hwL[j] = 5.5;
        continue;
      }
      const rx = -s.tz;
      const rz = s.tx;
      for (const side of [1, -1] as const) {
        let hw = 0;
        for (const d of offsets) {
          if (groundY(s.x + rx * side * d, s.z + rz * side * d, s.y) !== null) hw = d;
          else break;
        }
        if (side === 1) hwR[j] = hw;
        else hwL[j] = hw;
      }
    }
    const smooth = (src: Float32Array) => {
      const m = src.length;
      const minF = new Float32Array(m);
      for (let j = 0; j < m; j++) {
        minF[j] = Math.min(src[(j - 1 + m) % m], src[j], src[(j + 1) % m]);
      }
      const out = new Float32Array(m);
      for (let j = 0; j < m; j++) {
        out[j] = (minF[(j - 1 + m) % m] + minF[j] + minF[(j + 1) % m]) / 3;
      }
      return out;
    };
    hwR = smooth(hwR);
    hwL = smooth(hwL);
    this.hwR = hwR;
    this.hwL = hwL;

    // Corner speed limits from path curvature, propagated backwards so cars brake before the bend.
    const heading = new Float32Array(count);
    for (let i = 0; i < count; i++) heading[i] = Math.atan2(this.samples[i].tz, this.samples[i].tx);
    const win = Math.max(2, Math.round(8 / this.step));
    const cap = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const dh = Math.abs(wrapAngle(heading[(i + win) % count] - heading[(i - win + count) % count]));
      const kappa = dh / (2 * win * this.step);
      cap[i] = THREE.MathUtils.clamp(Math.sqrt(4.2 / Math.max(kappa, 1e-4)), 5, 60);
    }
    const decel = 3.0;
    this.capF = new Float32Array(cap);
    this.capB = new Float32Array(cap);
    for (let pass = 0; pass < 2 * count; pass++) {
      const i = (count - 1 - (pass % count) + count) % count;
      const nx = (i + 1) % count;
      this.capF[i] = Math.min(this.capF[i], Math.sqrt(this.capF[nx] * this.capF[nx] + 2 * decel * this.step));
    }
    for (let pass = 0; pass < 2 * count; pass++) {
      const i = pass % count;
      const pv = (i - 1 + count) % count;
      this.capB[i] = Math.min(this.capB[i], Math.sqrt(this.capB[pv] * this.capB[pv] + 2 * decel * this.step));
    }
  }

  private indexAt(t: number): number {
    const n = this.samples.length;
    let i = Math.min(n - 1, Math.floor(t / this.step));
    while (i < n - 1 && this.cum[i + 1] <= t) i++;
    while (i > 0 && this.cum[i] > t) i--;
    return i;
  }

  at(s: number): PathSample {
    const L = this.length;
    const t = ((s % L) + L) % L;
    const n = this.samples.length;
    const i = this.indexAt(t);
    const j = (i + 1) % n;
    const segEnd = j === 0 ? L : this.cum[j];
    const seg = Math.max(1e-6, segEnd - this.cum[i]);
    const k = THREE.MathUtils.clamp((t - this.cum[i]) / seg, 0, 1);
    const a = this.samples[i];
    const b = this.samples[j];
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

  /** Measured paved half-width on the right of a car travelling in `dir` at path position `s`. */
  halfWidth(s: number, dir: 1 | -1): number {
    const L = this.length;
    const t = ((s % L) + L) % L;
    const arr = dir === 1 ? this.hwR : this.hwL;
    const m = arr.length;
    const f = t / (this.step * this.probeStride);
    const i = Math.floor(f) % m;
    const k = f - Math.floor(f);
    return arr[i] + (arr[(i + 1) % m] - arr[i]) * k;
  }

  capAt(s: number, dir: 1 | -1): number {
    const L = this.length;
    const t = ((s % L) + L) % L;
    const n = this.samples.length;
    const arr = dir === 1 ? this.capF : this.capB;
    return arr[this.indexAt(t) % n];
  }
}

// Straight highway: 4 lanes each way, 36 m wide, shoulders outside (see trackWorld).
const STRAIGHT_HALF_WIDTH = 18;
const STRAIGHT_SHOULDER = 5;
const STRAIGHT_LANE_LAT = [2.4, 6.75, 11.1, 15.45];
const STRAIGHT_LANE_SPEED = [28.2, 27.8, 27.5, 27.0];

export class AmbientTrafficSystem {
  private cars: TrafficCar[] = [];
  private root = new THREE.Group();
  private disposed = false;
  private loadGeneration = 0;
  private loopPath: LoopPath | null = null;
  private bodies: TrafficBody[] = [];
  private readonly straight: boolean;
  private readonly modelPool: string[];
  private readonly minSpacing: number;
  private readonly viewAhead: number;
  private readonly viewBehind: number;
  private readonly startX: number;
  private readonly endX: number;
  private lastPx = 0;
  private lastPz = 0;
  private pvx = 0;
  private pvz = 0;
  private hasPlayer = false;
  /** In online rooms only parked cars are used: moving traffic reacts to each device's own player and would differ between friends. */
  private roomMode = false;
  setRoomMode(on: boolean) {
    this.roomMode = on;
  }
  private isActive(car: TrafficCar): boolean {
    return this.roomMode ? car.parked : !car.roomOnly;
  }

  constructor(
    private scene: THREE.Scene,
    waypoints: { x: number; y?: number; z: number }[],
    groundY: TrafficGroundY,
    opts: TrafficOptions
  ) {
    this.straight = opts.kind === 'straight';
    this.startX = waypoints[0]?.x ?? 0;
    this.endX = waypoints[waypoints.length - 1]?.x ?? 0;
    const mobile = opts.mobile;
    this.viewAhead = mobile ? 340 : 470;
    this.viewBehind = this.viewAhead * 0.35;
    this.modelPool = buildModelPool(mobile);
    this.minSpacing = mobile ? 70 : 85;
    this.root.name = 'AmbientTrafficRealCars';
    this.scene.add(this.root);
    const avoidS = opts.avoidS ?? 0;

    let idx = 0;
    if (this.straight) {
      const moving = mobile ? 16 : 26;
      const parked = mobile ? 2 : 4;
      const roomExtra = mobile ? 4 : 8;
      for (let i = 0; i < moving; i++) {
        const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
        const lane = (i >> 1) % STRAIGHT_LANE_LAT.length;
        this.addCar(idx++, {
          direction: dir,
          parked: false,
          laneIdx: lane,
          lat: STRAIGHT_LANE_LAT[lane],
          v0: STRAIGHT_LANE_SPEED[lane] * (0.96 + Math.random() * 0.08),
          along: 0,
          waiting: true,
        });
      }
      const spawnPool = (n: number, spacing: number, phase: number, side: number, roomOnly: boolean) => {
        for (let i = 0; i < n; i++) {
          this.addCar(idx++, {
            direction: 1,
            parked: true,
            laneIdx: 0,
            lat: STRAIGHT_HALF_WIDTH + STRAIGHT_SHOULDER * 0.5,
            v0: 0,
            along: 0,
            waiting: true,
            roomOnly,
            pool: { n, idx: i, spacing, phase, side },
          });
        }
      };
      spawnPool(parked, 110, 0, 0, false);
      spawnPool(roomExtra, 150, 75, 1, true);
    } else {
      const path = new LoopPath(waypoints, groundY);
      this.loopPath = path;
      const L = path.length;
      const moving = mobile ? 18 : 40;
      const perDir = Math.max(1, Math.floor(moving / 2));
      const spacing = (L - 140) / perDir;
      for (let i = 0; i < perDir * 2; i++) {
        const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
        const k = i >> 1;
        const s = avoidS + 70 + k * spacing + (dir === 1 ? 0 : spacing * 0.5) + Math.random() * spacing * 0.2;
        const v0 = 12 + Math.random() * 8;
        this.addCar(idx++, {
          direction: dir,
          parked: false,
          laneIdx: 0,
          lat: 3,
          v0,
          along: s,
          speed: v0 * 0.8,
          waiting: false,
        });
      }
      const placeParked = (n: number, base: number, span: number, roomOnly: boolean) => {
        for (let i = 0; i < n; i++) {
          const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
          const s0 = avoidS + base + (span * (i + 0.3)) / n;
          // Only park where the kerb is clearly wider than the traffic lane.
          for (let attempt = 0; attempt < 8; attempt++) {
            const s = s0 + attempt * 41;
            const hw = path.halfWidth(s, dir);
            if (hw < 6.4) continue;
            this.addCar(idx++, {
              direction: dir,
              parked: true,
              laneIdx: 0,
              lat: hw - 1.25,
              v0: 0,
              along: s,
              waiting: false,
              roomOnly,
            });
            break;
          }
        }
      };
      placeParked(mobile ? 8 : 16, 80, L - 160, false);
      placeParked(mobile ? 6 : 10, 105, L - 210, true);
    }
  }

  private addCar(
    index: number,
    init: {
      direction: 1 | -1;
      parked: boolean;
      laneIdx: number;
      lat: number;
      v0: number;
      along: number;
      waiting: boolean;
      speed?: number;
      roomOnly?: boolean;
      pool?: { n: number; idx: number; spacing: number; phase: number; side: number };
    }
  ) {
    const group = new THREE.Group();
    group.name = init.parked ? 'AmbientParkedCar' : 'AmbientTrafficRealCar';
    group.visible = false;
    group.rotation.order = 'YXZ';
    const car: TrafficCar = {
      group,
      direction: init.direction,
      parked: init.parked,
      roomOnly: init.roomOnly ?? false,
      laneIdx: init.laneIdx,
      lat: init.lat,
      v0: init.v0,
      speed: init.speed ?? (init.parked ? 0 : init.v0 * 0.9),
      along: init.along,
      accelMax: 1.9 + Math.random() * 0.9,
      headway: 1.2 + Math.random() * 0.5,
      wheels: [],
      frontZ: -2.2,
      rearZ: 2.2,
      modelReady: false,
      waiting: init.waiting,
      pendingMode: 'seed',
      braking: false,
      fx: 0,
      fz: -1,
      pitch: 0,
      roll: 0,
      lastYaw: 0,
      crash: 0,
      offX: 0,
      offZ: 0,
      offVX: 0,
      offVZ: 0,
      yawOff: 0,
      yawVel: 0,
      poolN: init.pool?.n ?? 0,
      poolIdx: init.pool?.idx ?? 0,
      poolSpacing: init.pool?.spacing ?? 0,
      poolPhase: init.pool?.phase ?? 0,
      poolSide: init.pool?.side ?? 0,
      slot: -1,
      dented: false,
      lastDentAt: 0,
    };
    this.root.add(group);
    this.cars.push(car);
    if (!car.waiting) this.placeCar(car, 0);

    const url = this.modelPool[index % this.modelPool.length];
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
      car.frontZ = -metrics.scaledLength * 0.5;
      car.rearZ = metrics.scaledLength * 0.5;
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
    }).catch(() => {
      group.visible = false;
    });
  }

  private pathAt(s: number): PathSample {
    if (this.loopPath) return this.loopPath.at(s);
    return { x: s, z: 0, y: 0, tx: 1, tz: 0 };
  }

  private placeCar(car: TrafficCar, dt: number) {
    const p = this.pathAt(car.along);
    const dx = p.tx * car.direction;
    const dz = p.tz * car.direction;
    car.fx = dx;
    car.fz = dz;
    let lat = car.lat;
    if (this.loopPath && !car.parked) {
      lat = THREE.MathUtils.clamp(this.loopPath.halfWidth(car.along, car.direction) * 0.52, 1.7, 5.2);
      car.lat = lat;
    }
    car.group.position.set(p.x - dz * lat + car.offX, p.y, p.z + dx * lat + car.offZ);
    const baseYaw = Math.atan2(-dx, -dz);
    const yaw = baseYaw + car.yawOff;
    // Lean into corners and pitch under braking / acceleration.
    if (!car.parked && dt > 0) {
      const yawRate = wrapAngle(baseYaw - car.lastYaw) / dt;
      const rollTarget = THREE.MathUtils.clamp(-yawRate * car.speed * 0.010, -0.05, 0.05);
      car.roll += (rollTarget - car.roll) * Math.min(1, dt * 5);
    }
    car.lastYaw = baseYaw;
    car.group.rotation.set(car.pitch, yaw, car.roll);
  }

  /** Visits every car within `radius` of (x,z) so the engine can run its own collision response. */
  forEachNear(x: number, z: number, radius: number, cb: (_body: TrafficBody) => void) {
    const r2 = radius * radius;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!car.modelReady || car.waiting || !this.isActive(car)) continue;
      const dx = car.group.position.x - x;
      const dz = car.group.position.z - z;
      if (dx * dx + dz * dz > r2) continue;
      const body = this.bodies[i] ||= {
        x: 0, z: 0, heading: 0, hw: 1.05, hl: 2.2, speed: 0, fx: 0, fz: -1, vx: 0, vz: 0,
        knock: () => {},
        dent: () => {},
      };
      body.x = car.group.position.x;
      body.z = car.group.position.z;
      body.heading = car.group.rotation.y;
      body.hl = Math.max(1.8, Math.abs(car.rearZ - car.frontZ) * 0.5);
      body.speed = car.speed;
      body.fx = car.fx;
      body.fz = car.fz;
      body.vx = car.fx * car.speed + car.offVX;
      body.vz = car.fz * car.speed + car.offVZ;
      body.knock = (dvx, dvz, dyaw) => this.knockCar(car, dvx, dvz, dyaw);
      body.dent = (wx, wz, ix, iz, depth, rad) => this.dentTrafficCar(car, wx, wz, ix, iz, depth, rad);
      cb(body);
    }
  }

  private dentTrafficCar(car: TrafficCar, wx: number, wz: number, ix: number, iz: number, depth: number, radius: number) {
    const now = performance.now();
    if (now - car.lastDentAt < 110) return;
    car.lastDentAt = now;
    _dentContact.set(wx, car.group.position.y + 0.6, wz);
    _dentInto.set(ix, 0, iz);
    try {
      if (dentCar(car.group, _dentContact, _dentInto, depth, radius) > 0) car.dented = true;
    } catch (error) {
      console.warn('Traffic car damage failed:', error);
    }
  }

  private repairTrafficCar(car: TrafficCar) {
    if (!car.dented) return;
    resetCarDamage(car.group);
    car.dented = false;
  }

  private knockCar(car: TrafficCar, dvx: number, dvz: number, dyaw: number) {
    // Split the velocity change into the part along the car's own heading (speed) and a sideways slide.
    const da = dvx * car.fx + dvz * car.fz;
    const newSpeed = car.speed + da;
    let restX = dvx - da * car.fx;
    let restZ = dvz - da * car.fz;
    if (newSpeed < 0) {
      // Pushed backwards: the leftover keeps sliding the car backwards.
      restX += car.fx * newSpeed;
      restZ += car.fz * newSpeed;
      car.speed = 0;
    } else {
      car.speed = newSpeed;
    }
    car.offVX += restX;
    car.offVZ += restZ;
    car.yawVel += dyaw;
    const mag = Math.hypot(dvx, dvz);
    if (!car.parked && mag > 2.2) car.crash = Math.max(car.crash, Math.min(5.5, 2.2 + mag * 0.3));
  }

  /** Re-spawns a straight-road car near the player (ahead, behind or anywhere for the first seeding). */
  private respawnStraight(car: TrafficCar, px: number, mode: 'ahead' | 'behind' | 'seed'): boolean {
    const A = this.viewAhead;
    const B = this.viewBehind;
    for (let attempt = 0; attempt < 14; attempt++) {
      let s: number;
      if (mode === 'seed') s = Math.random() < 0.65 ? px + 50 + Math.random() * A * 0.55 : px - B * 0.85 + Math.random() * (A + B * 0.85);
      else if (mode === 'ahead') s = px + A * 0.8 + Math.random() * A * 0.18;
      else s = px - B - Math.random() * 55;
      s = THREE.MathUtils.clamp(s, this.startX + 120, this.endX - 120);
      if (mode === 'seed' && Math.abs(s - px) < 45) continue;
      let free = true;
      for (let j = 0; j < this.cars.length; j++) {
        const o = this.cars[j];
        if (o === car || o.parked || o.waiting) continue;
        if (o.direction !== car.direction || o.laneIdx !== car.laneIdx) continue;
        if (Math.abs(o.along - s) < this.minSpacing) {
          free = false;
          break;
        }
      }
      if (!free) continue;
      car.pendingMode = 'ahead';
      car.along = s;
      car.speed = car.v0 * (0.85 + Math.random() * 0.1);
      car.crash = 0;
      this.repairTrafficCar(car);
      car.offX = car.offZ = car.offVX = car.offVZ = car.yawOff = car.yawVel = 0;
      car.pitch = 0;
      car.roll = 0;
      car.waiting = false;
      this.placeCar(car, 0);
      return true;
    }
    car.waiting = true;
    car.pendingMode = mode === 'seed' ? 'seed' : mode;
    return false;
  }

  private updateParkedSlots(px: number) {
    const B = this.viewBehind;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!car.parked || car.poolN === 0) continue;
      const x0 = this.startX + 180 + car.poolPhase;
      const kmin = Math.max(0, Math.floor((px - B - 60 - x0) / car.poolSpacing));
      const N = car.poolN;
      const k = kmin + ((((car.poolIdx - kmin) % N) + N) % N);
      if (k === car.slot) continue;
      car.slot = k;
      const hash = ((Math.imul(k + 1 + car.poolSide * 977, 2654435761) >>> 0) % 1000) / 1000;
      const along = x0 + k * car.poolSpacing + hash * car.poolSpacing * 0.35;
      if (along > this.endX - 150) {
        car.waiting = true;
        continue;
      }
      car.along = along;
      this.repairTrafficCar(car);
      car.direction = ((k + car.poolSide) & 1) === 0 ? 1 : -1;
      car.offX = car.offZ = car.offVX = car.offVZ = car.yawOff = car.yawVel = 0;
      car.waiting = false;
      this.placeCar(car, 0);
    }
  }

  update(dt: number, playerX: number, playerZ: number, _nightBlend = 0) {
    if (this.disposed) return;
    const step = Math.min(dt, 0.05);
    if (step <= 0) return;

    // Smoothed player velocity so traffic can react to a car in its lane.
    if (this.hasPlayer) {
      const jx = playerX - this.lastPx;
      const jz = playerZ - this.lastPz;
      if (jx * jx + jz * jz > 80 * 80) {
        this.pvx = 0;
        this.pvz = 0;
      } else {
        const k = Math.min(1, step * 6);
        this.pvx += (jx / Math.max(step, 1e-3) - this.pvx) * k;
        this.pvz += (jz / Math.max(step, 1e-3) - this.pvz) * k;
      }
    }
    this.hasPlayer = true;
    this.lastPx = playerX;
    this.lastPz = playerZ;

    if (this.straight) this.updateParkedSlots(playerX);
    const A = this.viewAhead;
    const B = this.viewBehind;
    const loop = this.loopPath;
    const L = loop ? loop.length : 0;
    const showR = A + 25;
    const showR2 = showR * showR;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!this.isActive(car)) {
        if (car.group.visible) car.group.visible = false;
        continue;
      }

      if (!car.parked) {
        if (this.straight) {
          if (car.waiting) {
            const farLoss = this.respawnStraight(car, playerX, car.pendingMode);
            if (!farLoss) {
              car.group.visible = false;
              continue;
            }
          } else {
            const d = car.along - playerX;
            if (Math.abs(d) > 2500) this.respawnStraight(car, playerX, 'seed');
            else if (d > A + 40) this.respawnStraight(car, playerX, 'behind');
            else if (d < -(B + 80)) this.respawnStraight(car, playerX, 'ahead');
            if (car.waiting) {
              car.group.visible = false;
              continue;
            }
          }
        }
        this.driveCar(i, car, step, playerX, playerZ, loop, L);
      }

      // Impact slide / spin, with a gentle return to the lane for moving cars once they recover.
      this.integrateImpact(car, step);
      if (car.parked) {
        if (car.offVX !== 0 || car.offVZ !== 0 || car.yawVel !== 0) this.placeCar(car, 0);
      }

      const dx = car.group.position.x - playerX;
      const dz = car.group.position.z - playerZ;
      const show = car.modelReady && !car.waiting && dx * dx + dz * dz < showR2;
      if (car.group.visible !== show) car.group.visible = show;
    }
  }

  private integrateImpact(car: TrafficCar, step: number) {
    const sliding = Math.abs(car.offVX) + Math.abs(car.offVZ) > 0.02 || Math.abs(car.yawVel) > 0.01;
    if (sliding) {
      const fr = Math.exp(-(car.parked ? 2.6 : 1.7) * step);
      car.offVX *= fr;
      car.offVZ *= fr;
      car.yawVel *= Math.exp(-2.1 * step);
      car.offX += car.offVX * step;
      car.offZ += car.offVZ * step;
      car.yawOff += car.yawVel * step;
      const mag = Math.hypot(car.offX, car.offZ);
      if (mag > 16) {
        car.offX *= 16 / mag;
        car.offZ *= 16 / mag;
      }
    } else {
      car.offVX = 0;
      car.offVZ = 0;
      car.yawVel = 0;
    }
    if (!car.parked && car.crash <= 0 && (car.offX !== 0 || car.offZ !== 0 || car.yawOff !== 0)) {
      const k = Math.exp(-0.9 * step);
      car.offX *= k;
      car.offZ *= k;
      car.yawOff *= k;
      if (Math.abs(car.offX) + Math.abs(car.offZ) + Math.abs(car.yawOff) < 0.01) {
        car.offX = car.offZ = car.yawOff = 0;
      }
    }
  }

  /** Intelligent-driver-model car following with corner speed limits and a reaction to the player's car. */
  private driveCar(i: number, car: TrafficCar, step: number, px: number, pz: number, loop: LoopPath | null, L: number) {
    let gap = Infinity;
    let leadSpeed = 0;
    for (let j = 0; j < this.cars.length; j++) {
      if (j === i) continue;
      const o = this.cars[j];
      if (o.parked || o.waiting || !this.isActive(o)) continue;
      if (o.direction !== car.direction || o.laneIdx !== car.laneIdx) continue;
      let d = (o.along - car.along) * car.direction;
      if (loop) {
        d = ((d % L) + L) % L;
        if (d < 0.01) continue;
      } else if (d <= 0) {
        continue;
      }
      const g = d - CAR_LENGTH;
      if (g < gap) {
        gap = g;
        leadSpeed = o.speed;
      }
    }
    // The player's car counts as a leader when it is ahead in this car's lane.
    const tpx = px - car.group.position.x;
    const tpz = pz - car.group.position.z;
    if (tpx * tpx + tpz * tpz < 110 * 110) {
      const f = tpx * car.fx + tpz * car.fz;
      if (f > 0) {
        const lat = Math.abs(-tpx * car.fz + tpz * car.fx);
        if (lat < 2.5) {
          const g = f - 4.4;
          if (g < gap) {
            gap = g;
            leadSpeed = Math.max(0, this.pvx * car.fx + this.pvz * car.fz);
          }
        }
      }
    }

    const cap = loop ? loop.capAt(car.along, car.direction) : Infinity;
    const v0 = Math.max(1, Math.min(car.v0, cap));
    const v = car.speed;
    let acc: number;
    if (car.crash > 0) {
      car.crash -= step;
      acc = -Math.min(6, v / Math.max(step, 0.016));
      car.speed = Math.max(0, v * Math.exp(-2.0 * step));
    } else {
      const ratio = v / v0;
      acc = car.accelMax * (1 - ratio * ratio * ratio * ratio);
      if (gap < 160) {
        const b = 3.0;
        const sStar = 2.6 + Math.max(0, v * car.headway + (v * (v - leadSpeed)) / (2 * Math.sqrt(car.accelMax * b)));
        const q = sStar / Math.max(0.3, gap);
        acc -= car.accelMax * q * q;
      }
      acc = THREE.MathUtils.clamp(acc, -9, car.accelMax);
      car.speed = Math.max(0, v + acc * step);
    }
    car.braking = acc < -1.4 || car.crash > 0;
    car.along += car.direction * ((v + car.speed) * 0.5) * step;
    if (loop) car.along = ((car.along % L) + L) % L;

    // Body attitude: squat on acceleration, dive on braking.
    const pitchTarget = THREE.MathUtils.clamp(acc * 0.0045, -0.04, 0.025);
    car.pitch += (pitchTarget - car.pitch) * Math.min(1, step * 6);
    this.placeCar(car, step);
    if (car.wheels.length > 0 && car.speed > 0.05) {
      const distStep = car.speed * step;
      for (const wh of car.wheels) {
        wh.mesh.rotation.x = (wh.mesh.rotation.x + wh.spinSign * (distStep / wh.radius)) % (Math.PI * 2);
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
    }
    this.cars = [];
    this.bodies = [];
  }
}
