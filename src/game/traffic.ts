import * as THREE from 'three';
import { CARS_CATALOG } from './carsCatalog';
import { loadGlbModel } from './carModel';

interface TrafficWheel {
  mesh: THREE.Object3D;
  spinSign: number;
  radius: number;
}

interface TrafficCar {
  group: THREE.Group;
  direction: 1 | -1;
  lane: number;
  parked: boolean;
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
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();


/** Closed loop of evenly spaced centre-line samples (x, y, z) that ambient cars follow. */
export interface TrafficPath {
  pts: Float32Array;
  count: number;
  step: number;
  length: number;
  /** Drivable width to the right / left of the centre line at each sample (0 = no road found). */
  reachR: Float32Array;
  reachL: Float32Array;
  /** True when ray probes found the road surface, so the reach values can be trusted. */
  probed: boolean;
}

export type RoadProbe = (x: number, z: number, aboveY: number) => number | null;

const catmull = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** Smooths the race waypoints into a loop sampled every ~3 m. */
export function buildTrafficPath(
  waypoints: { x: number; y?: number; z: number }[],
  probe?: RoadProbe,
  step = 3
): TrafficPath | null {
  const n = waypoints.length;
  if (n < 3) return null;
  const dense: number[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = waypoints[(i + n - 1) % n];
    const p1 = waypoints[i];
    const p2 = waypoints[(i + 1) % n];
    const p3 = waypoints[(i + 2) % n];
    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const sub = Math.max(1, Math.ceil(segLen / 2));
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      dense.push(
        catmull(p0.x, p1.x, p2.x, p3.x, t),
        catmull(p0.y ?? 0, p1.y ?? 0, p2.y ?? 0, p3.y ?? 0, t),
        catmull(p0.z, p1.z, p2.z, p3.z, t)
      );
    }
  }
  const m = dense.length / 3;
  const cum = new Float32Array(m + 1);
  for (let i = 0; i < m; i++) {
    const j = ((i + 1) % m) * 3;
    cum[i + 1] = cum[i] + Math.hypot(dense[j] - dense[i * 3], dense[j + 2] - dense[i * 3 + 2]);
  }
  const length = cum[m];
  if (!(length > 50)) return null;
  const count = Math.max(8, Math.floor(length / step));
  const pts = new Float32Array(count * 3);
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const d = (i / count) * length;
    while (seg < m - 1 && cum[seg + 1] < d) seg++;
    const span = Math.max(1e-6, cum[seg + 1] - cum[seg]);
    const t = Math.min(1, Math.max(0, (d - cum[seg]) / span));
    const a = seg * 3;
    const b = ((seg + 1) % m) * 3;
    pts[i * 3] = dense[a] + (dense[b] - dense[a]) * t;
    pts[i * 3 + 1] = dense[a + 1] + (dense[b + 1] - dense[a + 1]) * t;
    pts[i * 3 + 2] = dense[a + 2] + (dense[b + 2] - dense[a + 2]) * t;
  }
  const path: TrafficPath = {
    pts,
    count,
    step: length / count,
    length,
    reachR: new Float32Array(count).fill(6),
    reachL: new Float32Array(count).fill(6),
    probed: false,
  };
  if (probe) probeRoadWidth(path, probe);
  return path;
}

const SCAN_STEP = 1.5;
const SCAN_HALF = 14; // steps each side => +-21 m

/**
 * The race waypoints are bounding-box centres of road pieces, so on bends they drift off the asphalt.
 * Scan across the road with rays, move each sample to the middle of the asphalt and record how wide it is.
 */
function probeRoadWidth(path: TrafficPath, probe: RoadProbe) {
  const n = path.count;
  const every = 2;
  const lo = new Float32Array(n).fill(NaN);
  const hi = new Float32Array(n).fill(NaN);
  const rxs = new Float32Array(n);
  const rzs = new Float32Array(n);
  let tried = 0;
  let found = 0;
  const hit = new Array<boolean>(SCAN_HALF * 2 + 1);
  for (let i = 0; i < n; i += every) {
    const a = i * 3;
    const b = ((i + 1) % n) * 3;
    const dx = path.pts[b] - path.pts[a];
    const dz = path.pts[b + 2] - path.pts[a + 2];
    const len = Math.hypot(dx, dz) || 1;
    const rx = -dz / len;
    const rz = dx / len;
    rxs[i] = rx;
    rzs[i] = rz;
    const cx = path.pts[a];
    const cz = path.pts[a + 2];
    const baseY = path.pts[a + 1];
    tried++;
    let any = false;
    for (let k = -SCAN_HALF; k <= SCAN_HALF; k++) {
      const y = probe(cx + rx * k * SCAN_STEP, cz + rz * k * SCAN_STEP, baseY);
      const ok = y !== null && Math.abs(y - baseY) < 7;
      hit[k + SCAN_HALF] = ok;
      if (ok) any = true;
    }
    if (!any) continue;
    // Close single-ray gaps (lane markings, seams), then take the run nearest the centre.
    for (let k = 1; k < hit.length - 1; k++) if (!hit[k] && hit[k - 1] && hit[k + 1]) hit[k] = true;
    let bestA = -1;
    let bestB = -1;
    let bestDist = Infinity;
    let k = 0;
    while (k < hit.length) {
      if (!hit[k]) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < hit.length && hit[e + 1]) e++;
      const mid = SCAN_HALF;
      const dist = mid >= k && mid <= e ? 0 : Math.min(Math.abs(k - mid), Math.abs(e - mid));
      if (dist < bestDist) {
        bestDist = dist;
        bestA = k;
        bestB = e;
      }
      k = e + 1;
    }
    if (bestA < 0 || (bestB - bestA) * SCAN_STEP < 3) continue;
    lo[i] = (bestA - SCAN_HALF - 0.5) * SCAN_STEP;
    hi[i] = (bestB - SCAN_HALF + 0.5) * SCAN_STEP;
    found++;
  }
  path.probed = tried > 0 && found / tried > 0.55;
  if (!path.probed) return;
  // Fill holes (junction gaps) from the nearest probed samples around the loop.
  const valid: number[] = [];
  for (let i = 0; i < n; i += every) if (!Number.isNaN(lo[i])) valid.push(i);
  for (let i = 0; i < n; i += every) {
    if (!Number.isNaN(lo[i])) continue;
    let prev = valid[valid.length - 1];
    let next = valid[0];
    for (const v of valid) {
      if (v < i) prev = v;
      else {
        next = v;
        break;
      }
    }
    lo[i] = (lo[prev] + lo[next]) / 2;
    hi[i] = (hi[prev] + hi[next]) / 2;
  }
  // Smooth the road-centre offset so the car lane does not wiggle.
  const centre = new Float32Array(n);
  const half = new Float32Array(n);
  const m = Math.ceil(n / every);
  for (let q = 0; q < m; q++) {
    let sc = 0;
    let sh = 0;
    for (let d = -3; d <= 3; d++) {
      const j = (((q + d) % m) + m) % m * every;
      sc += (lo[j] + hi[j]) / 2;
      sh += (hi[j] - lo[j]) / 2;
    }
    centre[q * every] = sc / 7;
    half[q * every] = sh / 7;
  }
  for (let i = 0; i < n; i++) {
    const q = Math.floor(i / every) * every;
    const q2 = (q + every) % n;
    const t = (i - q) / every;
    const c = centre[q] + (centre[q2 < n ? q2 : 0] - centre[q]) * t;
    const h = half[q] + (half[q2 < n ? q2 : 0] - half[q]) * t;
    const rx = rxs[q];
    const rz = rzs[q];
    path.pts[i * 3] += rx * c;
    path.pts[i * 3 + 2] += rz * c;
    path.reachR[i] = Math.max(0, h);
    path.reachL[i] = Math.max(0, h);
    const y = probe(path.pts[i * 3], path.pts[i * 3 + 2], path.pts[i * 3 + 1]);
    if (y !== null) path.pts[i * 3 + 1] = y;
  }
}

/** Reach (m) on the given side at distance s along the path. side 1 = right of the path direction. */
function reachAt(path: TrafficPath, s: number, side: number): number {
  const L = path.length;
  const i = Math.floor((((s % L) + L) % L) / path.step) % path.count;
  return side > 0 ? path.reachR[i] : path.reachL[i];
}

const _pa = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
function pathPoint(path: TrafficPath, s: number) {
  const L = path.length;
  const w = ((s % L) + L) % L;
  const f = w / path.step;
  const i = Math.floor(f) % path.count;
  const j = (i + 1) % path.count;
  const t = f - Math.floor(f);
  const a = i * 3;
  const b = j * 3;
  _pa.x = path.pts[a] + (path.pts[b] - path.pts[a]) * t;
  _pa.y = path.pts[a + 1] + (path.pts[b + 1] - path.pts[a + 1]) * t;
  _pa.z = path.pts[a + 2] + (path.pts[b + 2] - path.pts[a + 2]) * t;
  const dx = path.pts[b] - path.pts[a];
  const dz = path.pts[b + 2] - path.pts[a + 2];
  const len = Math.hypot(dx, dz) || 1;
  _pa.tx = dx / len;
  _pa.tz = dz / len;
  return _pa;
}

export interface NearbyTrafficCar {
  x: number;
  z: number;
  heading: number;
  halfW: number;
  halfL: number;
  vx: number;
  vz: number;
  nudge: (dx: number, dz: number, slow: number) => void;
}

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
  private nearestForLights: { car: TrafficCar; distSq: number }[] = [];
  // Shared small pool of SpotLights (max 3 cars = 6 lights) avoids compiling 150+ shader lights in Three.js
  private spotPool: { spot: THREE.SpotLight; target: THREE.Object3D }[] = [];

  private path: TrafficPath;
  private blocked: (x: number, z: number, r: number) => boolean;

  constructor(
    private scene: THREE.Scene,
    path: TrafficPath,
    density: 'low' | 'medium' | 'high',
    mobile: boolean,
    blocked: (x: number, z: number, r: number) => boolean = () => false
  ) {
    this.path = path;
    this.blocked = blocked;
    this.mobile = mobile;
    this.root.name = 'AmbientTrafficRealCars';
    this.scene.add(this.root);
    if (!sharedLensGeo) {
      sharedLensGeo = new THREE.BoxGeometry(0.19, 0.085, 0.035);
    }
    if (!mobile) {
      for (let i = 0; i < 6; i++) {
        const spot = new THREE.SpotLight(0xf3f8ff, 0, 82, 0.27, 0.72, 1.4);
        spot.castShadow = false;
        spot.visible = false;
        this.root.add(spot, spot.target);
        this.spotPool.push({ spot, target: spot.target });
      }
    }
    // Cars scale with the loop length so a short circuit is not crowded and a long one is not empty.
    const perKm = mobile ? 3 : density === 'high' ? 9 : density === 'medium' ? 7 : 5;
    const count = Math.max(mobile ? 6 : 10, Math.min(mobile ? 12 : 44, Math.round((path.length / 1000) * perKm)));
    for (let i = 0; i < count; i++) this.addCar(i, count);
    // A few cars parked beside the road just ahead of the start so the yard is never empty.
    const parkedCount = mobile ? 4 : 8;
    for (let i = 0; i < parkedCount; i++) this.addParked(i, count + i);
  }

  private addParked(slot: number, index: number) {
    const wanted = slot % 2 === 0 ? 1 : -1;
    for (let attempt = 0; attempt < 10; attempt++) {
      const along = 28 + slot * 46 + (slot % 3) * 9 + attempt * 17;
      for (const side of [wanted, -wanted]) {
        const room = this.path.probed ? reachAt(this.path, along, side) : 7;
        if (room < 4.6) continue;
        const lateral = Math.min(7, room * 0.78);
        const p = pathPoint(this.path, along);
        const x = p.x - p.tz * lateral * side;
        const z = p.z + p.tx * lateral * side;
        if (this.blocked(x, z, 2.6)) continue;
        this.addCar(index, 0, { along, lane: lateral * side, parked: true });
        return;
      }
    }
  }

  private addCar(index: number, total: number, fixed?: { along: number; lane: number; parked: boolean }) {
    const group = new THREE.Group();
    group.name = 'AmbientTrafficRealCar';
    group.visible = false;

    const direction: 1 | -1 = fixed ? 1 : index % 2 === 0 ? 1 : -1;
    const baseSpeed = fixed ? 0 : 13.5 + (index % 7) * 1.7;
    const L = this.path.length;
    // The first cars are spread around the start so some are in view straight away.
    const near = !fixed && index < 10;
    const along = fixed
      ? fixed.along
      : near
        ? 90 + index * 85 + (index % 3) * 23
        : (L * (index + 0.37)) / Math.max(1, total) + 150;
    const car: TrafficCar = {
      group, direction,
      lane: fixed ? fixed.lane : 3.1,
      parked: fixed?.parked ?? false,
      baseSpeed,
      speed: baseSpeed,
      along,
      wheels: [],
      headlightLenses: [],
      headlightMaterial: new THREE.MeshStandardMaterial({
        color: 0xf4f8ff, emissive: 0xddeaff, emissiveIntensity: 0,
        roughness: 0.2, metalness: 0,
      }),
      taillightLenses: [],
      taillightMaterial: new THREE.MeshStandardMaterial({
        color: 0xaa111a, emissive: 0xff1a24, emissiveIntensity: 0,
        roughness: 0.25, metalness: 0,
      }),
      frontZ: -2.2,
      rearZ: 2.2,
      lampX: 0.65,
      lampY: 0.55,
      facing: -1,
      braking: false,
      fx: 0,
      fz: -1,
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
      // Group forward direction is ALWAYS -Z after applying modelYaw(url)
      const facing = -1;
      const frontZ = -metrics.scaledLength * 0.5;
      const rearZ = metrics.scaledLength * 0.5;
      const lampY = Math.max(0.35, metrics.scaledHeight * 0.38);
      car.frontZ = frontZ;
      car.rearZ = rearZ;
      car.lampX = metrics.scaledWidth * 0.29;
      car.lampY = lampY;
      car.facing = facing;

      for (const side of [-1, 1]) {
        const lampX = side * car.lampX;
        const headLens = new THREE.Mesh(sharedLensGeo!, car.headlightMaterial);
        headLens.position.set(lampX, lampY, frontZ - 0.025);
        headLens.renderOrder = 4;
        group.add(headLens);
        car.headlightLenses.push(headLens);

        const tailLens = new THREE.Mesh(sharedLensGeo!, car.taillightMaterial);
        tailLens.position.set(lampX, lampY * 1.05, rearZ + 0.025);
        tailLens.renderOrder = 4;
        group.add(tailLens);
        car.taillightLenses.push(tailLens);
      }

      const spinSign = yaw === Math.PI ? 1 : -1;
      model.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          const lname = mesh.name.toLowerCase();
          if ((lname.includes('wheel') || lname.includes('tire')) && mesh.geometry) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const bb = mesh.geometry.boundingBox;
            if (bb) {
              bb.getCenter(_tmpCenter);
              bb.getSize(_tmpSize);
              const approxRadius = Math.max(0.24, (_tmpSize.y * metrics.scale) * 0.5);
              // Only spin meshes whose local origin sits at the wheel axle
              if (_tmpCenter.length() * metrics.scale < approxRadius * 0.35) {
                car.wheels.push({ mesh, spinSign, radius: approxRadius });
              }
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

  /** Keeps to the right-hand lane and follows the bends. */
  private placeCar(car: TrafficCar) {
    const p = pathPoint(this.path, car.along);
    const dx = p.tx * car.direction;
    const dz = p.tz * car.direction;
    car.fx = dx;
    car.fz = dz;
    if (car.parked) {
      // Parked cars sit at a fixed side offset and face along the road.
      const side = Math.sign(car.lane) || 1;
      car.group.position.set(p.x - p.tz * car.lane, p.y + 0.03, p.z + p.tx * car.lane);
      // Right-hand side faces the traffic direction, left-hand side faces oncoming.
      car.group.rotation.y = Math.atan2(-p.tx * side, -p.tz * side);
      return;
    }
    // Keep inside the real road: never further out than 60% of the room on that side.
    const side = car.direction;
    const room = this.path.probed ? reachAt(this.path, car.along, side) : 99;
    const lane = Math.max(0.6, Math.min(car.lane, room * 0.6));
    car.group.position.set(p.x - dz * lane, p.y + 0.03, p.z + dx * lane);
    car.group.rotation.y = Math.atan2(-dx, -dz);
  }

  private active = true;

  setActive(on: boolean) {
    if (this.active === on) return;
    this.active = on;
    this.root.visible = on;
    if (!on) for (const sp of this.spotPool) sp.spot.visible = false;
  }

  update(dt: number, playerX: number, playerZ: number, nightBlend = 0) {
    if (this.disposed || !this.active) return;
    // Ambient traffic updates at a steady 30 Hz; rendering remains independent.
    this.updateAccumulator += Math.min(dt, 0.05);
    if (this.updateAccumulator < 1 / 30) return;
    const step = Math.min(this.updateAccumulator, 0.1);
    this.updateAccumulator = 0;

    const nightOn = nightBlend > 0.14;
    this.nearestForLights.length = 0;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.parked) {
        const pdx = car.group.position.x - playerX;
        const pdz = car.group.position.z - playerZ;
        const pShow = car.modelReady && pdx * pdx + pdz * pdz < 520 * 520;
        if (car.group.visible !== pShow) car.group.visible = pShow;
        continue;
      }
      let targetSpeed = car.baseSpeed;
      let braking = false;

      // Keep safe headway distance behind any traffic car ahead on the same road & lane
      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const other = this.cars[j];
        if (other.parked || other.direction !== car.direction) continue;
        const L = this.path.length;
        const gap = ((((other.along - car.along) * car.direction) % L) + L) % L;
        if (gap > 0 && gap < 15) {
          targetSpeed = Math.min(targetSpeed, gap < 8.5 ? 0 : other.speed * 0.85);
          braking = true;
        }
      }

      // Brake smoothly if player car is stopped/driving directly in front of this traffic car
      const toPlayerX = playerX - car.group.position.x;
      const toPlayerZ = playerZ - car.group.position.z;
      const fwdDot = toPlayerX * car.fx + toPlayerZ * car.fz;
      if (fwdDot > 2 && fwdDot < 17) {
        const latDist = Math.abs(toPlayerX * (-car.fz) + toPlayerZ * car.fx);
        if (latDist < 2.9) {
          targetSpeed = Math.min(targetSpeed, fwdDot < 9 ? 0 : car.baseSpeed * 0.3);
          braking = true;
        }
      }

      car.braking = braking;
      const accelRate = braking ? 9.5 : 4.2;
      car.speed += (targetSpeed - car.speed) * Math.min(1, step * accelRate);

      car.along += car.speed * step * car.direction;
      const loopLen = this.path.length;
      car.along = ((car.along % loopLen) + loopLen) % loopLen;
      this.placeCar(car);

      if (car.wheels.length > 0 && car.speed > 0.05) {
        const distStep = car.speed * step;
        for (let w = 0; w < car.wheels.length; w++) {
          const wh = car.wheels[w];
          wh.mesh.rotation.x = (wh.mesh.rotation.x + wh.spinSign * (distStep / wh.radius)) % (Math.PI * 2);
        }
      }

      const dx = car.group.position.x - playerX;
      const dz = car.group.position.z - playerZ;
      const distSq = dx * dx + dz * dz;
      const show = car.modelReady && distSq < 540 * 540;
      if (car.group.visible !== show) car.group.visible = show;
      car.headlightMaterial.emissiveIntensity = nightOn && show ? 3.2 : 0;
      car.taillightMaterial.emissiveIntensity = show
        ? (car.braking ? 3.4 : nightOn ? 0.95 : 0)
        : 0;

      if (nightOn && show && this.spotPool.length > 0 && distSq < 220 * 220) {
        this.nearestForLights.push({ car, distSq });
      }
    }

    if (this.spotPool.length > 0) {
      if (this.nearestForLights.length > 1) {
        this.nearestForLights.sort((a, b) => a.distSq - b.distSq);
      }
      const maxLit = Math.min(3, this.nearestForLights.length);
      for (let i = 0; i < 3; i++) {
        const entryL = this.spotPool[i * 2];
        const entryR = this.spotPool[i * 2 + 1];
        if (i >= maxLit) {
          entryL.spot.visible = false;
          entryR.spot.visible = false;
          continue;
        }
        const { car, distSq } = this.nearestForLights[i];
        const dist = Math.sqrt(distSq);
        const intensity = THREE.MathUtils.clamp((1 - dist / 240) * 95, 20, 95);
        const ry = car.group.rotation.y;
        const sinY = Math.sin(ry);
        const cosY = Math.cos(ry);
        const cx = car.group.position.x;
        const cy = car.group.position.y;
        const cz = car.group.position.z;
        const fz = car.frontZ - 0.1;
        const tz = car.frontZ - 42;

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
            cx + lx * 0.88 * cosY + tz * sinY,
            0.12,
            cz - lx * 0.88 * sinY + tz * cosY
          );
        }
      }
    }
  }

  /** Calls back for every visible car within `radius` of a point so the player can bump into them. */
  forEachNear(x: number, z: number, radius: number, cb: (car: NearbyTrafficCar) => void) {
    if (this.disposed || !this.active) return;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (!car.group.visible || !car.modelReady) continue;
      const cx = car.group.position.x;
      const cz = car.group.position.z;
      if (Math.abs(cx - x) > radius || Math.abs(cz - z) > radius) continue;
      cb({
        x: cx,
        z: cz,
        heading: car.group.rotation.y,
        halfW: 0.95,
        halfL: Math.max(1.8, (car.rearZ - car.frontZ) * 0.5),
        vx: car.parked ? 0 : car.fx * car.speed,
        vz: car.parked ? 0 : car.fz * car.speed,
        nudge: (dx, dz, slow) => {
          if (car.parked) return;
          car.speed = Math.max(0, car.speed - slow);
        },
      });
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
      car.taillightLenses.length = 0;
      car.headlightMaterial.dispose();
      car.taillightMaterial.dispose();
    }
    this.cars = [];
    this.nearestForLights.length = 0;
    this.spotPool = [];
  }
}
