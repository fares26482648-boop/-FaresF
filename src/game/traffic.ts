import * as THREE from 'three';
import type { BuiltCar } from './carBuilder';
import { CAR_SCALE } from './carBuilder';
import { getCarTargetLength } from './carModel';
import { CARS_CATALOG } from './carsCatalog';
import type { CarSpec } from './types';

/**
 * Mischievous traffic for the straight race road (map "practice"): a small recycled pool of differently shaped
 * cars that change speed, weave between lanes, brake-check and can be challenged to a street race with the horn.
 *
 * The road runs along X. East-bound traffic (dir +1) uses z > 0, west-bound (dir -1) uses z < 0 (right-hand traffic).
 */

const ROAD_HALF_WIDTH = 16.4;
const LANES_Z = [3.0, 8.6, 14.0];
const RACE_LENGTH_M = 2500;
const CHALLENGE_BEHIND_M = 14;
const CHALLENGE_AHEAD_M = 70;
const CHALLENGE_LATERAL_M = 20;
/** The crowd lives in a window around the player: [-RECYCLE_BEHIND, RECYCLE_AHEAD] along the road. */
const SPAWN_AHEAD_MAX = 560;
const RECYCLE_BEHIND = 200;
const RECYCLE_AHEAD = 680;

type Persona = 'cruiser' | 'weaver' | 'speedster' | 'prankster' | 'oncoming';

interface PersonaDef {
  label: string;
  minKmh: number;
  maxKmh: number;
  laneEveryMin: number;
  laneEveryMax: number;
  maxLatSpeed: number;
  accept: number;
  weight: number;
}

const PERSONAS: Record<Persona, PersonaDef> = {
  cruiser: { label: 'هادي', minKmh: 70, maxKmh: 115, laneEveryMin: 9, laneEveryMax: 18, maxLatSpeed: 1.6, accept: 0.45, weight: 3 },
  weaver: { label: 'متعرّج', minKmh: 100, maxKmh: 150, laneEveryMin: 1.3, laneEveryMax: 3.2, maxLatSpeed: 4.2, accept: 0.8, weight: 3 },
  speedster: { label: 'مجنون سرعة', minKmh: 165, maxKmh: 235, laneEveryMin: 3, laneEveryMax: 6, maxLatSpeed: 3.2, accept: 0.95, weight: 2 },
  prankster: { label: 'شقي', minKmh: 70, maxKmh: 175, laneEveryMin: 2, laneEveryMax: 4.5, maxLatSpeed: 3.8, accept: 0.85, weight: 2 },
  oncoming: { label: 'قادم عكسي', minKmh: 80, maxKmh: 140, laneEveryMin: 5, laneEveryMax: 11, maxLatSpeed: 2.0, accept: 0, weight: 2 },
};

export interface TrafficHost {
  scene: THREE.Scene;
  buildCar: (spec: CarSpec, colorHex: string) => BuiltCar;
  seat: (car: BuiltCar, dt: number) => void;
  roadY: (x: number, z: number) => number;
  say: (msg: string, ms?: number) => void;
  earn: (amountEgp: number, reasonAr: string) => void;
  xp: (amount: number) => void;
  isMobile: () => boolean;
  density: () => 'low' | 'medium' | 'high';
}

export interface TrafficPlayer {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
}

export interface TrafficCar {
  /** Full detailed model; only exists while the car is near the player (see lodDistance / maxFullModels). */
  car: BuiltCar | null;
  /** Cheap stand-in shown for far cars (3 meshes). */
  proxy: THREE.Group;
  proxyBody: THREE.Mesh;
  proxyTail: THREE.Mesh;
  colorHex: string;
  /** True while the car is inside the draw distance (either as full model or proxy). */
  shown: boolean;
  spec: CarSpec;
  halfW: number;
  halfLen: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  dir: 1 | -1;
  persona: Persona;
  baseSpeed: number;
  vTarget: number;
  speedTimer: number;
  zTarget: number;
  zTimer: number;
  zVel: number;
  velX: number;
  velZ: number;
  brakeTimer: number;
  burstTimer: number;
  stunTimer: number;
  phase: number;
  braking: boolean;
  placed: boolean;
  declineUntil: number;
  hintUntil: number;
}

interface RaceState {
  rival: TrafficCar;
  phase: 'countdown' | 'running' | 'done';
  countdown: number;
  lastCount: number;
  dir: 1 | -1;
  finishX: number;
  rivalTopMs: number;
  prizeEgp: number;
  gate: THREE.Group | null;
  doneTimer: number;
  msgTimer: number;
}

function pickWeighted(): Persona {
  const entries = Object.entries(PERSONAS) as [Persona, PersonaDef][];
  const total = entries.reduce((s, [, d]) => s + d.weight, 0);
  let r = Math.random() * total;
  for (const [key, def] of entries) {
    r -= def.weight;
    if (r <= 0) return key;
  }
  return 'cruiser';
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function makeCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const cell = 16;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 16; x++) {
        g.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#111111';
        g.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class TrafficSystem {
  public cars: TrafficCar[] = [];
  private roster: CarSpec[];
  private nextModel = 0;
  private buildTimer = 0;
  private targetCount = 0;
  private lastPx = Number.NaN;
  private race: RaceState | null = null;
  private clock = 0;
  private hintCooldown = 0;
  private disposed = false;
  private gateTex: THREE.CanvasTexture | null = null;
  private paintMats = new Map<string, THREE.MeshStandardMaterial>();
  private boxGeo: THREE.BoxGeometry | null = null;
  private glassMat: THREE.MeshStandardMaterial | null = null;
  private skirtMat: THREE.MeshStandardMaterial | null = null;
  private tailOffMat: THREE.MeshBasicMaterial | null = null;
  private tailOnMat: THREE.MeshBasicMaterial | null = null;
  private modelTimer = 0;

  constructor(private host: TrafficHost) {
    const shuffled = [...CARS_CATALOG].sort(() => Math.random() - 0.5);
    this.roster = shuffled;
  }

  public get racing(): boolean {
    return this.race !== null && this.race.phase !== 'done';
  }

  private desiredCount(): number {
    const mobile = this.host.isMobile();
    const d = this.host.density();
    // The road is meant to feel packed. Only the nearest cars use the detailed model (~45 draw calls each); everything
    // further away is a 3-mesh stand-in, so the pool size is cheap and the detailed-model budget is what scales.
    if (mobile) return 50;
    return d === 'high' ? 60 : 50;
  }

  /** Cars closer than this get the detailed model. */
  private lodDistance(): number {
    const d = this.host.density();
    if (this.host.isMobile()) return d === 'high' ? 120 : d === 'medium' ? 105 : 90;
    return d === 'low' ? 150 : d === 'medium' ? 190 : 230;
  }

  /** Upper bound for simultaneously alive detailed models. */
  private maxFullModels(): number {
    const d = this.host.density();
    if (this.host.isMobile()) return d === 'high' ? 8 : d === 'medium' ? 7 : 6;
    return d === 'low' ? 12 : d === 'medium' ? 16 : 20;
  }

  private drawDistance(): number {
    return this.host.isMobile() ? 520 : 1000;
  }

  private paintMat(hex: string): THREE.MeshStandardMaterial {
    let m = this.paintMats.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.38, metalness: 0.55 });
      this.paintMats.set(hex, m);
    }
    return m;
  }

  /** Three-mesh stand-in with the same footprint, height and colour as the detailed car. */
  private buildProxy(spec: CarSpec, colorHex: string): { proxy: THREE.Group; body: THREE.Mesh; tail: THREE.Mesh } {
    if (!this.boxGeo) {
      this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
      this.glassMat = new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.12, metalness: 0.8 });
      this.skirtMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9, metalness: 0 });
      this.tailOffMat = new THREE.MeshBasicMaterial({ color: 0x5a0808 });
      this.tailOnMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    }
    const len = getCarTargetLength(spec) * CAR_SCALE;
    const wid = spec.width * CAR_SCALE * 0.96;
    const id = spec.id;
    const hM =
      id.includes('brisbane') ? 3.1 : id.includes('ambulance') ? 2.5 : id.includes('hiace') ? 2.1 : id.includes('jeep') ? 1.9
      : id.includes('tuktuk') ? 1.7 : id.includes('megane') ? 1.5 : id.includes('lotus') ? 1.15 : id.includes('aston') ? 1.25 : 1.32;
    const h = hM * CAR_SCALE;
    const boxy = id.includes('brisbane') || id.includes('ambulance') || id.includes('hiace') || id.includes('tuktuk');
    const g = new THREE.Group();
    // Dark skirt that reads as the wheels / underbody from a distance.
    const skirt = new THREE.Mesh(this.boxGeo, this.skirtMat!);
    skirt.scale.set(wid * 0.94, h * 0.22, len * 0.86);
    skirt.position.set(0, h * 0.11, 0);
    const body = new THREE.Mesh(this.boxGeo, this.paintMat(colorHex));
    body.scale.set(wid, h * (boxy ? 0.78 : 0.42), len);
    body.position.set(0, h * 0.22 + body.scale.y * 0.5, 0);
    const cabin = new THREE.Mesh(this.boxGeo, boxy ? this.paintMat(colorHex) : this.glassMat!);
    if (boxy) {
      // Tall vehicles: a dark glass band instead of a separate cabin.
      cabin.material = this.glassMat!;
      cabin.scale.set(wid * 1.01, h * 0.2, len * 0.8);
      cabin.position.set(0, h * 0.62, 0);
    } else {
      cabin.scale.set(wid * 0.84, h * 0.34, len * 0.5);
      cabin.position.set(0, h * 0.22 + body.scale.y + cabin.scale.y * 0.5 - 0.02, len * 0.04);
    }
    // Tail-light strip on the back (local +Z is the rear: cars drive towards -Z).
    const tail = new THREE.Mesh(this.boxGeo, this.tailOffMat!);
    tail.scale.set(wid * 0.86, h * 0.07, 0.12);
    tail.position.set(0, h * 0.22 + body.scale.y * 0.78, len * 0.5 + 0.02);
    for (const m of [skirt, body, cabin, tail]) {
      m.castShadow = false;
      m.receiveShadow = false;
      g.add(m);
    }
    return { proxy: g, body, tail };
  }

  /** Builds the detailed model for a car that came close to the player. */
  private ensureModel(t: TrafficCar) {
    if (t.car) return;
    const car = this.host.buildCar(t.spec, t.colorHex);
    if (this.host.isMobile()) {
      // No shadow casting for traffic on phones: it would roughly double the draw calls per car.
      car.group.traverse((o) => {
        o.castShadow = false;
      });
    }
    car.group.visible = false;
    car.group.position.set(t.x, this.host.roadY(t.x, t.z), t.z);
    car.group.rotation.y = t.heading;
    this.host.scene.add(car.group);
    t.car = car;
  }

  private releaseModel(t: TrafficCar) {
    if (!t.car) return;
    this.host.scene.remove(t.car.group);
    t.car.dispose();
    t.car = null;
  }

  private spawnCar(): TrafficCar {
    const spec = this.roster[this.nextModel % this.roster.length];
    this.nextModel++;
    const palette = spec.palette && spec.palette.length > 0 ? spec.palette : [{ name: '', hex: spec.defaultColor }];
    const colorHex = palette[Math.floor(Math.random() * palette.length)].hex;
    const { proxy, body, tail } = this.buildProxy(spec, colorHex);
    proxy.visible = false;
    this.host.scene.add(proxy);
    const entry: TrafficCar = {
      car: null,
      proxy,
      proxyBody: body,
      proxyTail: tail,
      colorHex,
      shown: false,
      spec,
      halfW: spec.width * 0.62 * CAR_SCALE,
      halfLen: Math.max(1.4, getCarTargetLength(spec) * 0.48 * CAR_SCALE),
      x: 0,
      z: 0,
      heading: -Math.PI / 2,
      speed: 0,
      dir: 1,
      persona: 'cruiser',
      baseSpeed: 25,
      vTarget: 25,
      speedTimer: 0,
      zTarget: 3,
      zTimer: 0,
      zVel: 0,
      velX: 0,
      velZ: 0,
      brakeTimer: 0,
      burstTimer: 0,
      stunTimer: 0,
      phase: Math.random() * 6.28,
      braking: false,
      placed: false,
      declineUntil: 0,
      hintUntil: 0,
    };
    return entry;
  }

  /** Re-roll personality, lane and speed, then drop the car at `along` metres ahead (+) / behind (-) of the player. */
  private place(t: TrafficCar, p: TrafficPlayer, along: number, fwdSign: 1 | -1) {
    let persona = pickWeighted();
    // The first car in the pool is always a slow-ish cruiser; keeps the road feeling like a real road.
    if (this.cars.indexOf(t) === 0) persona = 'cruiser';
    const def = PERSONAS[persona];
    t.persona = persona;
    t.dir = persona === 'oncoming' ? ((-fwdSign) as 1 | -1) : fwdSign;
    // East-bound (dir +1) lanes are at z > 0, west-bound at z < 0.
    const laneIdx = Math.floor(Math.random() * LANES_Z.length);
    const laneZ = LANES_Z[laneIdx] * (t.dir === 1 ? 1 : -1);
    t.baseSpeed = rand(def.minKmh, def.maxKmh) / 3.6;
    // Cars cannot exceed what their engine can do.
    t.baseSpeed = Math.min(t.baseSpeed, (t.spec.maxSpeedKmh * 0.8) / 3.6);
    t.speed = t.baseSpeed;
    t.vTarget = t.baseSpeed;
    t.speedTimer = rand(2, 6);
    t.zTimer = rand(def.laneEveryMin, def.laneEveryMax);
    t.zVel = 0;
    t.brakeTimer = 0;
    t.burstTimer = 0;
    t.stunTimer = 0;
    t.declineUntil = 0;
    t.hintUntil = 0;
    // Place along the road relative to the player's direction of travel.
    let x = p.x + fwdSign * along;
    // Avoid spawning on top of another car in the same lane.
    for (let tries = 0; tries < 6; tries++) {
      const clash = this.cars.some(
        (o) => o !== t && o.placed && Math.abs(o.x - x) < 26 && Math.abs(o.z - laneZ) < 4.5
      );
      if (!clash) break;
      x += fwdSign * rand(24, 60);
    }
    t.x = THREE.MathUtils.clamp(x, -39800, 39800);
    t.z = laneZ;
    t.zTarget = laneZ;
    t.heading = t.dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    t.velX = t.dir * t.speed;
    t.velZ = 0;
    t.placed = true;
    t.proxy.position.set(t.x, this.host.roadY(t.x, t.z), t.z);
    t.proxy.rotation.y = t.heading;
    t.shown = true;
    t.proxy.visible = !t.car;
    if (t.car) {
      t.car.group.position.copy(t.proxy.position);
      t.car.group.rotation.y = t.heading;
      t.car.group.visible = true;
    }
  }

  private fwdSign(p: TrafficPlayer): 1 | -1 {
    const fx = -Math.sin(p.heading);
    if (Math.abs(fx) < 0.25) return 1;
    return fx >= 0 ? 1 : -1;
  }

  private populate(p: TrafficPlayer) {
    const fs = this.fwdSign(p);
    const n = this.cars.length;
    for (let i = 0; i < n; i++) {
      const t = this.cars[i];
      // Mostly ahead so the road looks alive straight away, a couple around/behind for overtakes.
      const along = i < 4 ? -rand(40, 170) : rand(40, SPAWN_AHEAD_MAX);
      this.place(t, p, along, fs);
    }
  }

  public update(dt: number, p: TrafficPlayer, active: boolean) {
    if (this.disposed) return;
    if (!active) {
      for (const t of this.cars) {
        t.shown = false;
        t.proxy.visible = false;
        if (t.car) t.car.group.visible = false;
      }
      if (this.race) this.endRace(false, true);
      return;
    }
    this.clock += dt;
    this.targetCount = this.desiredCount();

    // Proxies are cheap: the whole crowd appears within about a second. Detailed models come later (see below).
    this.buildTimer -= dt;
    if (this.cars.length < this.targetCount && this.buildTimer <= 0) {
      this.buildTimer = 0.02;
      for (let k = 0; k < 4 && this.cars.length < this.targetCount; k++) {
        const t = this.spawnCar();
        this.cars.push(t);
        const fs = this.fwdSign(p);
        this.place(t, p, this.cars.length <= 4 ? -rand(40, 170) : rand(40, SPAWN_AHEAD_MAX), fs);
      }
    }
    // Shrink when the density setting is lowered.
    while (this.cars.length > this.targetCount && this.cars.length > 0 && !(this.race && this.race.rival === this.cars[this.cars.length - 1])) {
      const t = this.cars.pop();
      if (t) this.disposeCar(t);
    }

    if (Number.isFinite(this.lastPx) && Math.abs(p.x - this.lastPx) > 700) {
      this.populate(p);
      if (this.race) this.endRace(false, true);
    }
    this.lastPx = p.x;

    const fs = this.fwdSign(p);
    const drawDist = this.drawDistance();
    const lodDist = this.lodDistance();
    const dtc = Math.min(dt, 0.05);
    let bestNeed: TrafficCar | null = null;
    let bestNeedDist = 1e9;
    const farModels: TrafficCar[] = [];

    for (let i = 0; i < this.cars.length; i++) {
      const t = this.cars[i];
      if (!t.placed) continue;
      const isRival = this.race !== null && this.race.rival === t && this.race.phase !== 'done';
      this.driveCar(t, dtc, p, isRival);

      // Recycle cars the player has left far behind (or that fell too far ahead) – never the active rival.
      const along = (t.x - p.x) * fs;
      if (!isRival) {
        if (along < -RECYCLE_BEHIND || along > RECYCLE_AHEAD) {
          // Speedsters sometimes come screaming up from behind instead of appearing in front.
          const fromBehind = Math.random() < 0.22;
          this.place(t, p, fromBehind ? -rand(110, 190) : rand(420, 650), fs);
          if (fromBehind) {
            t.persona = 'speedster';
            t.dir = fs;
            t.z = LANES_Z[Math.floor(Math.random() * LANES_Z.length)] * (fs === 1 ? 1 : -1);
            t.zTarget = t.z;
            t.heading = fs === 1 ? -Math.PI / 2 : Math.PI / 2;
            t.baseSpeed = Math.max(t.baseSpeed, Math.abs(p.speed) + rand(8, 20));
            t.baseSpeed = Math.min(t.baseSpeed, (t.spec.maxSpeedKmh * 0.85) / 3.6);
            t.speed = t.baseSpeed;
            t.vTarget = t.baseSpeed;
          }
          continue;
        }
      }

      const dist = Math.hypot(t.x - p.x, t.z - p.z);
      t.shown = dist < drawDist;
      if (!t.shown) {
        t.proxy.visible = false;
        if (t.car) t.car.group.visible = false;
        continue;
      }
      const y = this.host.roadY(t.x, t.z);
      const full = !!t.car && dist < lodDist * 1.12;
      if (full && t.car) {
        t.proxy.visible = false;
        t.car.group.visible = true;
        t.car.group.position.set(t.x, y, t.z);
        t.car.group.rotation.y = t.heading;
        this.animateWheels(t, dtc);
        this.host.seat(t.car, dtc);
      } else {
        if (t.car) t.car.group.visible = false;
        t.proxy.visible = true;
        t.proxy.position.set(t.x, y, t.z);
        t.proxy.rotation.y = t.heading;
        t.proxyTail.material = t.braking ? this.tailOnMat! : this.tailOffMat!;
      }
      if (dist < lodDist && !t.car && dist < bestNeedDist) {
        bestNeedDist = dist;
        bestNeed = t;
      }
      if (t.car && dist > lodDist * 1.6 && this.race?.rival !== t) farModels.push(t);
    }

    // Detailed models: build the nearest car that still wears its stand-in (one per ~0.22 s, never a frame hitch
    // storm), and drop models of cars that have drifted well out of range.
    this.modelTimer -= dtc;
    for (const t of farModels) this.releaseModel(t);
    if (bestNeed && this.modelTimer <= 0) {
      let alive = 0;
      for (const t of this.cars) if (t.car) alive++;
      if (alive < this.maxFullModels()) {
        this.modelTimer = 0.22;
        this.ensureModel(bestNeed);
      }
    }

    this.updateChallenge(dtc, p, fs);
  }

  private driveCar(t: TrafficCar, dt: number, p: TrafficPlayer, isRival: boolean) {
    const def = PERSONAS[t.persona];
    t.phase += dt;
    t.stunTimer = Math.max(0, t.stunTimer - dt);
    t.brakeTimer = Math.max(0, t.brakeTimer - dt);
    t.burstTimer = Math.max(0, t.burstTimer - dt);

    // --- Longitudinal target ---------------------------------------------------------------------------------
    let vTarget: number;
    if (isRival && this.race) {
      vTarget = this.rivalTargetSpeed(t, p);
    } else {
      t.speedTimer -= dt;
      if (t.speedTimer <= 0) {
        t.speedTimer = rand(2.5, 7);
        // Everybody changes pace now and then: slow down, speed up, or throw in a burst.
        const roll = Math.random();
        const kmh = t.baseSpeed * 3.6;
        if (roll < 0.25) t.vTarget = Math.max(12, t.baseSpeed * rand(0.55, 0.8));
        else if (roll < 0.5) t.vTarget = Math.min((t.spec.maxSpeedKmh * 0.85) / 3.6, t.baseSpeed * rand(1.12, 1.4));
        else t.vTarget = t.baseSpeed * rand(0.92, 1.08);
        if (t.persona === 'speedster' && kmh > 140 && Math.random() < 0.3) t.burstTimer = rand(2, 4);
      }
      vTarget = t.vTarget;
      if (t.persona === 'prankster') {
        vTarget *= 1 + 0.22 * Math.sin(t.phase * 0.7);
        // Brake-check: if the player is glued to the bumper, slam the brakes for a moment.
        const along = (p.x - t.x) * t.dir;
        const lateral = Math.abs(p.z - t.z);
        if (t.brakeTimer <= 0 && along < -6 && along > -32 && lateral < 3.2 && Math.abs(p.speed) > t.speed * 0.9 && Math.random() < dt * 0.9) {
          t.brakeTimer = rand(0.9, 1.6);
        }
      }
      if (t.burstTimer > 0) vTarget = Math.min((t.spec.maxSpeedKmh * 0.9) / 3.6, vTarget * 1.35);
      if (t.brakeTimer > 0) vTarget = Math.min(vTarget, t.speed * 0.4);
    }

    // --- Don't rear-end the car in front (AI only; the player has to look out for themselves) -----------------
    let lead: TrafficCar | null = null;
    let leadGap = 1e9;
    for (let i = 0; i < this.cars.length; i++) {
      const o = this.cars[i];
      if (o === t || !o.placed || o.dir !== t.dir) continue;
      const gap = (o.x - t.x) * t.dir - (o.halfLen + t.halfLen);
      if (gap > 0 && gap < leadGap && Math.abs(o.z - t.z) < o.halfW + t.halfW + 0.7) {
        leadGap = gap;
        lead = o;
      }
    }
    if (lead && leadGap < 34) {
      const follow = Math.max(0, lead.speed * (leadGap < 9 ? 0.6 : 0.95));
      vTarget = Math.min(vTarget, follow);
      // Boxed in: pick another lane.
      if (t.zTimer > 0.8 && leadGap < 22 && !isRival) t.zTimer = 0.25;
    }
    if (t.stunTimer > 0) vTarget = Math.min(vTarget, 5);

    const accelMax = Math.min(9, Math.max(3.2, t.spec.accelRate * 0.75)) * (1 - THREE.MathUtils.clamp(t.speed / Math.max(30, t.spec.maxSpeedKmh / 3.6), 0, 0.92));
    const decelMax = t.brakeTimer > 0 ? 14 : 8;
    const dv = THREE.MathUtils.clamp(vTarget - t.speed, -decelMax * dt, accelMax * dt);
    t.braking = dv < -1.5 * dt || t.brakeTimer > 0 || vTarget < t.speed - 1.5;
    t.speed = Math.max(0, t.speed + dv);
    t.car?.setTailGlow?.(t.braking ? 1.0 : 0.16);

    // --- Lateral behaviour -------------------------------------------------------------------------------------
    t.zTimer -= dt;
    if (isRival && this.race && this.race.phase === 'running') {
      this.rivalLateral(t, p);
    } else if (t.zTimer <= 0) {
      t.zTimer = rand(def.laneEveryMin, def.laneEveryMax);
      this.pickLane(t, p);
    }
    const maxLat = def.maxLatSpeed * (isRival ? 1.3 : 1) * THREE.MathUtils.clamp(1.25 - t.speed / 80, 0.35, 1);
    const wantVz = THREE.MathUtils.clamp((t.zTarget - t.z) * 1.5, -maxLat, maxLat);
    t.zVel += (wantVz - t.zVel) * (1 - Math.exp(-dt * 3.2));
    t.z += t.zVel * dt;
    if (Math.abs(t.z) > ROAD_HALF_WIDTH) {
      t.z = Math.sign(t.z) * ROAD_HALF_WIDTH;
      t.zVel *= -0.2;
    }
    // Weavers add a gentle continuous wiggle on top so they never drive ruler-straight.
    if (t.persona === 'weaver' || t.persona === 'prankster') {
      t.z += Math.sin(t.phase * 1.7) * 0.012 * Math.min(1, t.speed / 20);
    }

    t.x += t.dir * t.speed * dt;
    t.velX = t.dir * t.speed;
    t.velZ = t.zVel;
    const wantHdg = t.speed > 2 ? Math.atan2(-t.velX, -t.velZ) : t.heading;
    t.heading = wrapPi(t.heading + wrapPi(wantHdg - t.heading) * (1 - Math.exp(-dt * 8)));
  }

  private pickLane(t: TrafficCar, p: TrafficPlayer) {
    const sign = t.dir === 1 ? 1 : -1;
    const lanes = LANES_Z.map((z) => z * sign);
    // Weavers and pranksters sometimes cut across the whole carriageway, pranksters aim for the player's lane.
    let target: number;
    if (t.persona === 'prankster' && Math.random() < 0.45 && Math.sign(p.z) === sign && Math.abs(p.z - t.z) < 14) {
      target = THREE.MathUtils.clamp(p.z, sign * 1.8, sign * 15.2);
    } else if (t.persona === 'weaver' && Math.random() < 0.5) {
      target = sign * rand(2, 15);
    } else {
      target = lanes[Math.floor(Math.random() * lanes.length)];
    }
    // Don't move into a lane with a car right beside us.
    const blocked = this.cars.some(
      (o) => o !== t && o.placed && o.dir === t.dir && Math.abs(o.z - target) < 3 && Math.abs(o.x - t.x) < o.halfLen + t.halfLen + 8
    );
    if (!blocked) t.zTarget = target;
  }

  private animateWheels(t: TrafficCar, dt: number) {
    const fwd = t.speed * dt;
    const steerTarget = THREE.MathUtils.clamp(t.zVel * t.dir * 0.05, -0.4, 0.4);
    if (!t.car) return;
    const wheels = t.car.wheels;
    for (let wi = 0; wi < wheels.length; wi++) {
      const w = wheels[wi];
      const effWr = (w.actualRadius || 0.34) * CAR_SCALE;
      w.spinGroup.rotation.x = (w.spinGroup.rotation.x - fwd / effWr) % (Math.PI * 2);
      w.blurDisc.visible = false;
      w.blurMat.opacity = 0;
      if (w.isFront) w.steerPivot.rotation.y = THREE.MathUtils.damp(w.steerPivot.rotation.y, steerTarget, 10, dt);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Challenge / street race
  // ---------------------------------------------------------------------------------------------------------------

  private challengeable(t: TrafficCar, p: TrafficPlayer, fs: 1 | -1): boolean {
    if (!t.placed || !t.shown) return false;
    if (t.dir !== fs || t.persona === 'oncoming') return false;
    const along = (t.x - p.x) * fs;
    if (along < -CHALLENGE_BEHIND_M || along > CHALLENGE_AHEAD_M) return false;
    return Math.abs(t.z - p.z) < CHALLENGE_LATERAL_M;
  }

  private nearestChallengeable(p: TrafficPlayer, fs: 1 | -1): TrafficCar | null {
    let best: TrafficCar | null = null;
    let bestD = 1e9;
    for (const t of this.cars) {
      if (!this.challengeable(t, p, fs)) continue;
      const d = Math.hypot(t.x - p.x, (t.z - p.z) * 1.5);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private updateChallenge(dt: number, p: TrafficPlayer, fs: 1 | -1) {
    this.hintCooldown = Math.max(0, this.hintCooldown - dt);
    this.lastPlayer = p;
    this.lastFs = fs;
    if (this.race) {
      this.updateRace(dt, p);
      return;
    }
    if (this.hintCooldown > 0) return;
    const near = this.nearestChallengeable(p, fs);
    if (near && this.clock > near.hintUntil) {
      near.hintUntil = this.clock + 25;
      this.hintCooldown = 7;
      this.host.say(`🏁 ${near.spec.arLabel} قدامك — زمّر (الكلاكس) لتتحداه في سباق!`, 3200);
    }
  }

  private lastPlayer: TrafficPlayer | null = null;
  private lastFs: 1 | -1 = 1;

  /** Called when the player honks. Starts a race if a car is in challenge range. */
  public playerHonk(): void {
    const p = this.lastPlayer;
    if (!p || this.disposed || this.race) return;
    const t = this.nearestChallengeable(p, this.lastFs);
    if (!t) return;
    if (this.clock < t.declineUntil) {
      this.host.say(`🚗 ${t.spec.arLabel}: قلتلك مش فاضي!`, 1800);
      return;
    }
    const def = PERSONAS[t.persona];
    if (Math.random() > def.accept) {
      t.declineUntil = this.clock + 20;
      this.host.say(`😒 ${t.spec.arLabel} تجاهلك... جرّب سيارة تانية!`, 2400);
      return;
    }
    this.startRace(t, p);
  }

  private startRace(t: TrafficCar, p: TrafficPlayer) {
    const dir = this.lastFs;
    const topKmh = THREE.MathUtils.clamp(t.spec.maxSpeedKmh * 0.72, 125, 235);
    const lead = Math.max(p.x * dir, t.x * dir);
    const finishX = (lead + RACE_LENGTH_M) * dir;
    this.race = {
      rival: t,
      phase: 'countdown',
      countdown: 3.2,
      lastCount: 4,
      dir,
      finishX,
      rivalTopMs: topKmh / 3.6,
      prizeEgp: Math.round(topKmh * 220),
      gate: this.buildGate(finishX),
      doneTimer: 0,
      msgTimer: 0,
    };
    // The rival lines up in a straight lane for the start.
    t.persona = 'speedster';
    t.zTimer = 99;
    this.host.say(`😎 ${t.spec.arLabel} قبل التحدي! السباق ${RACE_LENGTH_M / 1000} كم — استعد...`, 2600);
  }

  private rivalTargetSpeed(t: TrafficCar, p: TrafficPlayer): number {
    const race = this.race;
    if (!race) return t.speed;
    if (race.phase === 'countdown') return Math.max(12, Math.min(Math.abs(p.speed), race.rivalTopMs * 0.5));
    // Rubber band so the race stays close and exciting but still beatable.
    const gap = (p.x - t.x) * race.dir; // >0: player ahead
    let v = race.rivalTopMs;
    if (gap > 60) v *= 1 + Math.min(0.12, (gap - 60) / 1500);
    else if (gap < -140) v *= 1 - Math.min(0.14, (-gap - 140) / 1200);
    // Occasional nitro-like burst.
    if (Math.sin(this.clock * 0.9 + t.phase) > 0.93) v *= 1.06;
    return v;
  }

  private rivalLateral(t: TrafficCar, p: TrafficPlayer) {
    const race = this.race;
    if (!race) return;
    const sign = t.dir === 1 ? 1 : -1;
    const behindBy = (t.x - p.x) * race.dir; // >0: player is behind the rival
    const lateral = p.z - t.z;
    // Cheeky blocking: when the player lines up behind to overtake, slide across to cut them off.
    if (behindBy > 4 && behindBy < 40 && Math.abs(lateral) > 1.2 && Math.abs(lateral) < 7) {
      t.zTarget = THREE.MathUtils.clamp(p.z, sign * 1.8, sign * 15.4);
    } else if (t.zTimer <= 0) {
      t.zTimer = rand(4, 7);
      t.zTarget = LANES_Z[Math.floor(Math.random() * LANES_Z.length)] * sign;
    }
  }

  private updateRace(dt: number, p: TrafficPlayer) {
    const race = this.race;
    if (!race) return;
    const t = race.rival;
    if (race.phase === 'countdown') {
      race.countdown -= dt;
      const n = Math.ceil(race.countdown);
      if (n !== race.lastCount && n >= 1 && n <= 3) {
        race.lastCount = n;
        this.host.say(`${n}`, 900);
      }
      if (race.countdown <= 0) {
        race.phase = 'running';
        // Fair finish line: measured from whoever is further ahead at the green light.
        const lead = Math.max(p.x * race.dir, t.x * race.dir);
        race.finishX = (lead + RACE_LENGTH_M) * race.dir;
        this.moveGate(race, race.finishX);
        this.host.say('🏁 انطلق!!', 1400);
      }
      return;
    }
    if (race.phase === 'running') {
      const pRem = (race.finishX - p.x) * race.dir;
      const rRem = (race.finishX - t.x) * race.dir;
      if (rRem <= 0 || pRem <= 0) {
        const playerWon = pRem <= 0 && (rRem > 0 || pRem <= rRem);
        this.finishRace(playerWon);
        return;
      }
      // Abort when the player has clearly quit the race.
      const apart = Math.hypot(p.x - t.x, p.z - t.z);
      if (apart > 900 && (p.x - t.x) * race.dir < 0) {
        this.host.say(`🏁 ${t.spec.arLabel} فاز بالسباق — خسرت!`, 3500);
        this.endRace(false, false);
        return;
      }
      race.msgTimer -= dt;
      if (race.msgTimer <= 0) {
        race.msgTimer = 1.4;
        const gap = Math.round(Math.abs((p.x - t.x) * race.dir));
        const status = (p.x - t.x) * race.dir >= 0 ? `أنت متقدّم بـ ${gap} م` : `الخصم متقدّم بـ ${gap} م`;
        this.host.say(`🏁 باقي ${Math.max(0, Math.round(pRem))} م — ${status}`, 1500);
      }
      return;
    }
    race.doneTimer -= dt;
    if (race.doneTimer <= 0) this.endRace(false, false);
  }

  private finishRace(playerWon: boolean) {
    const race = this.race;
    if (!race) return;
    race.phase = 'done';
    race.doneTimer = 7;
    const t = race.rival;
    // Rival goes back to ordinary cruising after the line.
    t.persona = 'cruiser';
    t.baseSpeed = Math.max(20, t.speed * 0.8);
    t.vTarget = t.baseSpeed;
    t.zTimer = 3;
    if (playerWon) {
      this.host.earn(race.prizeEgp, `فوز في تحدي ${t.spec.arLabel}`);
      this.host.xp(120);
      this.host.say(`🏆 فزت على ${t.spec.arLabel}! +${race.prizeEgp.toLocaleString('en-US')} جنيه`, 4500);
    } else {
      this.host.say(`😤 ${t.spec.arLabel} سبقك للخط — خسرت! جرّب تاني`, 4000);
    }
  }

  private endRace(_playerWon: boolean, silent: boolean) {
    const race = this.race;
    if (!race) return;
    if (race.gate) {
      this.host.scene.remove(race.gate);
      race.gate.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mat = m.material as THREE.Material | THREE.Material[];
          (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
        }
      });
    }
    const t = race.rival;
    if (race.phase !== 'done') {
      t.persona = 'cruiser';
      t.baseSpeed = Math.max(20, t.speed * 0.8);
      t.vTarget = t.baseSpeed;
      t.zTimer = 3;
    }
    this.race = null;
    void silent;
  }

  private buildGate(finishX: number): THREE.Group {
    if (!this.gateTex) this.gateTex = makeCheckerTexture();
    const g = new THREE.Group();
    g.name = 'TrafficRaceFinishGate';
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, metalness: 0.2 });
    const bannerMat = new THREE.MeshBasicMaterial({ map: this.gateTex, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9, 0.7), postMat);
      post.position.set(0, 4.5, side * 19.5);
      g.add(post);
    }
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(39, 3), bannerMat);
    banner.rotation.y = Math.PI / 2;
    banner.position.set(0, 8.2, 0);
    g.add(banner);
    const stripMat = new THREE.MeshBasicMaterial({ map: this.gateTex, transparent: false });
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 36), stripMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.03, 0);
    g.add(strip);
    // Tall light beam so the finish can be seen from kilometres away.
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 700, 12, 1, true), beamMat);
    beam.position.set(0, 350, 0);
    g.add(beam);
    g.position.set(finishX, 0, 0);
    g.traverse((o) => o.layers.enable(1));
    this.host.scene.add(g);
    return g;
  }

  private moveGate(race: RaceState, x: number) {
    if (race.gate) race.gate.position.x = x;
  }

  // ---------------------------------------------------------------------------------------------------------------

  private disposeCar(t: TrafficCar) {
    this.releaseModel(t);
    this.host.scene.remove(t.proxy);
  }

  public dispose() {
    this.disposed = true;
    if (this.race) this.endRace(false, true);
    for (const t of this.cars) this.disposeCar(t);
    this.cars = [];
    this.gateTex?.dispose();
    this.gateTex = null;
    this.paintMats.forEach((m) => m.dispose());
    this.paintMats.clear();
    this.boxGeo?.dispose();
    this.glassMat?.dispose();
    this.skirtMat?.dispose();
    this.tailOffMat?.dispose();
    this.tailOnMat?.dispose();
    this.boxGeo = null;
  }
}
