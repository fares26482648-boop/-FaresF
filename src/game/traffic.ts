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
  car: BuiltCar;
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
  signalDir: -1 | 0 | 1;
  signalDelay: number;
  pendingZTarget: number | null;
  blinkerLeft: THREE.Mesh[];
  blinkerRight: THREE.Mesh[];
  blinkerLeftMat: THREE.MeshBasicMaterial;
  blinkerRightMat: THREE.MeshBasicMaterial;
  // Living-world chassis suspension & lighting state
  bodyPitch: number;
  bodyPitchVel: number;
  bodyRoll: number;
  bodyRollVel: number;
  bodyHeave: number;
  bodyHeaveVel: number;
  roadPitch: number;
  prevZVel: number;
  prevHeading: number;
  headingRate: number;
  tailGlowNow: number;
  startleCooldown: number;
  beamApplied: number;
  massClassRoll: number;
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
    // Each GLB car is ~45 draw calls, so phones get a much smaller pool than desktops.
    if (mobile) return d === 'low' ? 3 : d === 'high' ? 5 : 4;
    return d === 'low' ? 5 : d === 'high' ? 11 : 8;
  }

  private drawDistance(): number {
    return this.host.isMobile() ? 420 : 900;
  }

  private spawnCar(): TrafficCar {
    const spec = this.roster[this.nextModel % this.roster.length];
    this.nextModel++;
    const palette = spec.palette && spec.palette.length > 0 ? spec.palette : [{ name: '', hex: spec.defaultColor }];
    const colorHex = palette[Math.floor(Math.random() * palette.length)].hex;
    const car = this.host.buildCar(spec, colorHex);
    car.group.visible = false;
    if (this.host.isMobile()) {
      // No shadow casting for traffic on phones: it would roughly double the draw calls per car.
      car.group.traverse((o) => {
        o.castShadow = false;
      });
    }
    this.host.scene.add(car.group);
    // Add amber front & rear turn-signal indicator lamps (left/right) for realistic lane-change signaling
    const blinkGeo = new THREE.BoxGeometry(0.28, 0.14, 0.16);
    const blinkerLeftMat = new THREE.MeshBasicMaterial({ color: 0xffaa11, transparent: true, opacity: 0.0 });
    const blinkerRightMat = new THREE.MeshBasicMaterial({ color: 0xffaa11, transparent: true, opacity: 0.0 });
    const bw = Math.max(0.75, spec.width * 0.44 * CAR_SCALE);
    const bl = Math.max(1.5, getCarTargetLength(spec) * 0.46 * CAR_SCALE);
    const by = Math.max(0.72, 0.56 * CAR_SCALE);
    const mkLamp = (x: number, z: number, mat: THREE.MeshBasicMaterial) => {
      const m = new THREE.Mesh(blinkGeo, mat);
      m.position.set(x, by, z);
      m.visible = false;
      car.group.add(m);
      return m;
    };
    const blinkerLeft = [mkLamp(-bw, -bl, blinkerLeftMat), mkLamp(-bw, bl, blinkerLeftMat)];
    const blinkerRight = [mkLamp(bw, -bl, blinkerRightMat), mkLamp(bw, bl, blinkerRightMat)];
    const entry: TrafficCar = {
      car,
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
      signalDir: 0,
      signalDelay: 0,
      pendingZTarget: null,
      blinkerLeft,
      blinkerRight,
      blinkerLeftMat,
      blinkerRightMat,
      bodyPitch: 0,
      bodyPitchVel: 0,
      bodyRoll: 0,
      bodyRollVel: 0,
      bodyHeave: 0,
      bodyHeaveVel: 0,
      roadPitch: 0,
      prevZVel: 0,
      prevHeading: -Math.PI / 2,
      headingRate: 0,
      tailGlowNow: 0.14,
      startleCooldown: 0,
      beamApplied: -1,
      massClassRoll:
        spec.wheelCount === 3
          ? 1.38
          : spec.isBedouin4x4 || spec.id.includes('ambulance') || spec.id.includes('hiace')
            ? 1.24
            : (spec.wheelCount ?? 4) >= 6
              ? 0.85
              : spec.maxSpeedKmh >= 280
                ? 0.72
                : 1.0,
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
    t.signalDir = 0;
    t.signalDelay = 0;
    t.pendingZTarget = null;
    // Place along the road relative to the player's direction of travel.
    let x = p.x + fwdSign * along;
    // Avoid spawning on top of another car in the same lane.
    for (let tries = 0; tries < 6; tries++) {
      const clash = this.cars.some(
        (o) => o !== t && o.placed && Math.abs(o.x - x) < 45 && Math.abs(o.z - laneZ) < 4.5
      );
      if (!clash) break;
      x += fwdSign * rand(40, 90);
    }
    t.x = THREE.MathUtils.clamp(x, -39800, 39800);
    t.z = laneZ;
    t.zTarget = laneZ;
    t.heading = t.dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    t.velX = t.dir * t.speed;
    t.velZ = 0;
    t.prevZVel = 0;
    t.prevHeading = t.heading;
    t.headingRate = 0;
    t.bodyPitch = 0;
    t.bodyPitchVel = 0;
    t.bodyRoll = 0;
    t.bodyRollVel = 0;
    t.bodyHeave = 0;
    t.bodyHeaveVel = 0;
    t.roadPitch = 0;
    t.tailGlowNow = 0.14;
    t.startleCooldown = 0;
    t.placed = true;
    t.car.group.position.set(t.x, this.host.roadY(t.x, t.z), t.z);
    t.car.group.rotation.order = 'YXZ';
    t.car.group.rotation.set(0, t.heading, 0);
    t.car.bodyTiltGroup.rotation.set(0, 0, 0);
    t.car.bodyTiltGroup.position.y = 0;
    t.car.group.visible = true;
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
      const along = i < 2 ? -rand(60, 220) : rand(90, 700);
      this.place(t, p, along, fs);
    }
  }

  public update(dt: number, p: TrafficPlayer, active: boolean, beamFactor = 0) {
    if (this.disposed) return;
    if (!active) {
      for (const t of this.cars) t.car.group.visible = false;
      if (this.race) this.endRace(false, true);
      return;
    }
    this.clock += dt;
    this.targetCount = this.desiredCount();

    // Staggered pool construction: one car every ~0.4 s so building GLB cars never hitches a frame.
    this.buildTimer -= dt;
    if (this.cars.length < this.targetCount && this.buildTimer <= 0) {
      this.buildTimer = 0.4;
      const t = this.spawnCar();
      this.cars.push(t);
      const fs = this.fwdSign(p);
      this.place(t, p, this.cars.length <= 2 ? -rand(60, 200) : rand(120, 650), fs);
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
    const dtc = Math.min(dt, 0.05);

    for (let i = 0; i < this.cars.length; i++) {
      const t = this.cars[i];
      if (!t.placed) continue;
      const isRival = this.race !== null && this.race.rival === t && this.race.phase !== 'done';
      this.driveCar(t, dtc, p, isRival);

      // Recycle cars the player has left far behind (or that fell too far ahead) – never the active rival.
      const along = (t.x - p.x) * fs;
      if (!isRival) {
        if (along < -320 || along > 1250) {
          // Speedsters sometimes come screaming up from behind instead of appearing in front.
          const fromBehind = Math.random() < 0.22;
          this.place(t, p, fromBehind ? -rand(130, 260) : rand(520, 950), fs);
          if (fromBehind) {
            t.persona = 'speedster';
            t.dir = fs;
            t.z = LANES_Z[Math.floor(Math.random() * LANES_Z.length)] * (fs === 1 ? 1 : -1);
            t.zTarget = t.z;
            t.heading = fs === 1 ? -Math.PI / 2 : Math.PI / 2;
            t.prevHeading = t.heading;
            t.baseSpeed = Math.max(t.baseSpeed, Math.abs(p.speed) + rand(8, 20));
            t.baseSpeed = Math.min(t.baseSpeed, (t.spec.maxSpeedKmh * 0.85) / 3.6);
            t.speed = t.baseSpeed;
            t.vTarget = t.baseSpeed;
          }
          continue;
        }
      }

      const dist = Math.hypot(t.x - p.x, t.z - p.z);
      const show = dist < drawDist;
      t.car.group.visible = show;
      if (!show) continue;
      const groundY = this.host.roadY(t.x, t.z);
      // Sample road grade along car's forward axis so traffic tracks climbs/descents cleanly
      const probe = Math.min(2.6, t.halfLen * 0.85);
      const fY = this.host.roadY(t.x + t.dir * probe, t.z);
      const rY = this.host.roadY(t.x - t.dir * probe, t.z);
      const wantRoadPitch = THREE.MathUtils.clamp(Math.atan2(fY - rY, probe * 2), -0.30, 0.30);
      t.roadPitch = THREE.MathUtils.damp(t.roadPitch, wantRoadPitch, 14, dtc);

      t.car.group.position.set(t.x, groundY, t.z);
      t.car.group.rotation.order = 'YXZ';
      t.car.group.rotation.set(t.roadPitch, t.heading, 0);
      // Apply 2nd-order sprung body dive, squat, roll & expansion-joint heave
      t.car.bodyTiltGroup.rotation.x = t.bodyPitch;
      t.car.bodyTiltGroup.rotation.z = t.bodyRoll;
      const roadRipple =
        t.speed > 4
          ? Math.sin(t.x * 0.19 + t.phase * 0.4) * 0.0045 * Math.min(1, t.speed / 22) +
            Math.pow(Math.max(0, Math.sin(t.x * 0.095 + t.phase)), 24) * 0.009 * Math.min(1, t.speed / 25)
          : 0;
      t.car.bodyTiltGroup.position.y = t.bodyHeave + roadRipple;

      // Keep traffic headlights automatically matched to dusk/night/rain
      const clampedBeam = THREE.MathUtils.clamp(beamFactor, 0, 1);
      if (Math.abs(clampedBeam - t.beamApplied) > 0.04) {
        t.beamApplied = clampedBeam;
        t.car.setNightBeamIntensity(clampedBeam);
      }

      this.animateWheels(t, dtc);
      this.host.seat(t.car, dtc);
    }

    this.updateChallenge(dtc, p, fs);
  }

  private driveCar(t: TrafficCar, dt: number, p: TrafficPlayer, isRival: boolean) {
    const def = PERSONAS[t.persona];
    t.phase += dt;
    t.stunTimer = Math.max(0, t.stunTimer - dt);
    t.brakeTimer = Math.max(0, t.brakeTimer - dt);
    t.burstTimer = Math.max(0, t.burstTimer - dt);
    t.startleCooldown = Math.max(0, t.startleCooldown - dt);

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

    // --- Don't rear-end the car in front (smart TTC braking + proactive overtaking) -------------------------
    let lead: TrafficCar | null = null;
    let leadGap = 1e9;
    for (let i = 0; i < this.cars.length; i++) {
      const o = this.cars[i];
      if (o === t || !o.placed || o.dir !== t.dir) continue;
      const gap = (o.x - t.x) * t.dir - (o.halfLen + t.halfLen);
      const laneOverlap = Math.abs(o.z - t.z) < o.halfW + t.halfW + 0.9;
      if (gap > -1.0 && gap < leadGap && laneOverlap) {
        leadGap = gap;
        lead = o;
      }
    }
    const closingSpeed = lead ? Math.max(0, t.speed - lead.speed) : 0;
    const ttc = closingSpeed > 0.5 ? leadGap / closingSpeed : 99;
    if (lead && (leadGap < 46 || ttc < 3.0)) {
      // Smooth elastic convoy following ratio avoids abrupt speed steps behind slower traffic
      const safeGapT = THREE.MathUtils.clamp((leadGap - 7) / 26, 0, 1);
      const safeRatio = 0.42 + safeGapT * 0.56;
      const follow = Math.max(0, lead.speed * safeRatio);
      vTarget = Math.min(vTarget, follow);
      // Fast-closing car proactively signals and moves to an open lane to overtake.
      if (!isRival && (leadGap < 30 || ttc < 2.8) && t.zTimer > 0.40 && t.pendingZTarget === null) {
        t.zTimer = 0.06;
      }
    }
    // Non-prankster AI avoids a much slower or stopped player sitting in their lane.
    if (!isRival && t.persona !== 'prankster') {
      const pGap = (p.x - t.x) * t.dir - (t.halfLen + 3.8);
      if (pGap > 0 && pGap < 48 && Math.abs(p.z - t.z) < t.halfW + 3.4) {
        const playerFwdSpeed = p.vx * t.dir;
        if (playerFwdSpeed < t.speed - 4) {
          vTarget = Math.min(vTarget, Math.max(0, playerFwdSpeed * (pGap < 14 ? 0.4 : 0.85)));
          if (t.pendingZTarget === null && t.zTimer > 0.35) t.zTimer = 0.05;
        }
      }
    }
    if (t.stunTimer > 0) vTarget = Math.min(vTarget, 5);

    // Living-world near-miss reaction: when a fast player blows past closely, react with a subtle nudge & brake tap
    if (!isRival && t.startleCooldown <= 0 && Math.abs(p.speed) > 34) {
      const dxP = Math.abs(p.x - t.x);
      const dzP = p.z - t.z;
      if (dxP < 7.5 && Math.abs(dzP) > 1.8 && Math.abs(dzP) < 5.4) {
        t.startleCooldown = 2.6;
        const awaySign = dzP > 0 ? -1 : 1;
        t.zVel += awaySign * 1.15;
        t.bodyRollVel += awaySign * t.dir * 0.48;
        t.bodyHeaveVel -= 0.14;
        if (Math.random() < 0.55) t.brakeTimer = Math.max(t.brakeTimer, 0.35);
      }
    }

    const accelMax = Math.min(9, Math.max(3.2, t.spec.accelRate * 0.75)) * (1 - THREE.MathUtils.clamp(t.speed / Math.max(30, t.spec.maxSpeedKmh / 3.6), 0, 0.92));
    const decelMax = t.brakeTimer > 0 || (lead && leadGap < 10) ? 16 : 9;
    const dv = THREE.MathUtils.clamp(vTarget - t.speed, -decelMax * dt, accelMax * dt);
    const longAccel = dt > 1e-4 ? dv / dt : 0;
    t.braking = longAccel < -1.3 || t.brakeTimer > 0 || vTarget < t.speed - 1.8;
    t.speed = Math.max(0, t.speed + dv);
    const wantTailGlow = t.braking ? (longAccel < -5 ? 1.0 : 0.78) : longAccel < -0.4 ? 0.38 : 0.14;
    t.tailGlowNow = THREE.MathUtils.damp(t.tailGlowNow, wantTailGlow, 14, dt);
    t.car.setTailGlow?.(t.tailGlowNow);

    // --- Lateral behaviour with turn-signal anticipation -----------------------------------------------------
    t.zTimer -= dt;
    if (isRival && this.race && this.race.phase === 'running') {
      this.rivalLateral(t, p);
      t.pendingZTarget = null;
    } else if (t.pendingZTarget !== null) {
      t.signalDelay -= dt;
      if (t.signalDelay <= 0) {
        if (this.isLaneSafe(t, t.pendingZTarget, p)) {
          t.zTarget = t.pendingZTarget;
        }
        t.pendingZTarget = null;
      }
    } else if (t.zTimer <= 0) {
      t.zTimer = rand(def.laneEveryMin, def.laneEveryMax);
      this.pickLane(t, p);
    }

    const activeLatTarget = t.pendingZTarget !== null ? t.pendingZTarget : t.zTarget;
    const latDelta = activeLatTarget - t.z;
    if (Math.abs(latDelta) > 0.85 && !isRival) {
      // Turn-signal direction in the car's local frame (left = -1, right = +1)
      const localRight = latDelta * t.dir;
      t.signalDir = localRight > 0 ? -1 : 1;
    } else {
      t.signalDir = 0;
    }

    // Blink amber signal lamps cleanly at ~2.6 Hz (or double-blink hazards while stunned after a bump!)
    const hazardActive = t.stunTimer > 0.15;
    const blinkOn = Math.sin(this.clock * (hazardActive ? 22.0 : 16.5) + t.phase) > 0.0;
    const leftActive = (hazardActive || t.signalDir === -1) && blinkOn;
    const rightActive = (hazardActive || t.signalDir === 1) && blinkOn;
    t.blinkerLeftMat.opacity = leftActive ? 0.96 : 0;
    t.blinkerRightMat.opacity = rightActive ? 0.96 : 0;
    for (let bi = 0; bi < t.blinkerLeft.length; bi++) {
      t.blinkerLeft[bi].visible = leftActive;
    }
    for (let bi = 0; bi < t.blinkerRight.length; bi++) {
      t.blinkerRight[bi].visible = rightActive;
    }

    const maxLat = def.maxLatSpeed * (isRival ? 1.3 : 1) * THREE.MathUtils.clamp(1.22 - t.speed / 84, 0.36, 1);
    const laneErr = t.zTarget - t.z;
    // Soft S-curve lateral gain ramps cleanly into and out of lane changes instead of snapping
    const latEase = THREE.MathUtils.clamp(Math.abs(laneErr) / 2.2, 0.38, 1.0);
    const wantVz = THREE.MathUtils.clamp(laneErr * (1.28 + 0.32 * latEase), -maxLat, maxLat);
    t.prevZVel = t.zVel;
    t.zVel += (wantVz - t.zVel) * (1 - Math.exp(-dt * (2.6 + 0.9 * latEase)));
    const latAccel = dt > 1e-4 ? (t.zVel - t.prevZVel) / dt : 0;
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
    t.prevHeading = t.heading;
    const wantHdg = t.speed > 2 ? Math.atan2(-t.velX, -t.velZ) : t.heading;
    t.heading = wrapPi(t.heading + wrapPi(wantHdg - t.heading) * (1 - Math.exp(-dt * 8.6)));
    t.headingRate = dt > 1e-4 ? wrapPi(t.heading - t.prevHeading) / dt : 0;

    // 2nd-order damped chassis springs: brake dive, accel squat, lane-change lean, subtle tarmac breathing & impact wobble
    const targetPitch = THREE.MathUtils.clamp((longAccel / 9.81) * 0.072 * t.massClassRoll, -0.076, 0.058);
    const latForce = latAccel * t.dir * 0.012 + t.headingRate * Math.min(1, t.speed / 28) * 0.044;
    const targetRoll = THREE.MathUtils.clamp(-latForce * t.massClassRoll, -0.086, 0.086);
    const kP = 42;
    const cP = 2 * 0.72 * Math.sqrt(kP);
    t.bodyPitchVel += ((targetPitch - t.bodyPitch) * kP - t.bodyPitchVel * cP) * dt;
    t.bodyPitch = THREE.MathUtils.clamp(t.bodyPitch + t.bodyPitchVel * dt, -0.095, 0.085);
    const kR = 46;
    const cR = 2 * 0.70 * Math.sqrt(kR);
    t.bodyRollVel += ((targetRoll - t.bodyRoll) * kR - t.bodyRollVel * cR) * dt;
    t.bodyRoll = THREE.MathUtils.clamp(t.bodyRoll + t.bodyRollVel * dt, -0.105, 0.105);
    const roadBreath = Math.sin(t.phase * (5.2 + t.speed * 0.08) + t.z * 0.7) * 0.004 * Math.min(1, t.speed / 22);
    const kH = 84;
    const cH = 2 * 0.78 * Math.sqrt(kH);
    t.bodyHeaveVel += ((roadBreath - t.bodyHeave) * kH - t.bodyHeaveVel * cH) * dt;
    t.bodyHeave = THREE.MathUtils.clamp(t.bodyHeave + t.bodyHeaveVel * dt, -0.055, 0.075);
  }

  private isLaneSafe(t: TrafficCar, targetZ: number, p: TrafficPlayer): boolean {
    const blockedByTraffic = this.cars.some((o) => {
      if (o === t || !o.placed || o.dir !== t.dir) return false;
      const occupyZ = Math.abs(o.z - targetZ) < 3.6 || Math.abs(o.zTarget - targetZ) < 3.2 || (o.pendingZTarget !== null && Math.abs(o.pendingZTarget - targetZ) < 3.2);
      if (!occupyZ) return false;
      const dx = Math.abs(o.x - t.x);
      return dx < o.halfLen + t.halfLen + 11;
    });
    if (blockedByTraffic) return false;
    if (t.persona !== 'prankster') {
      const playerClose = Math.abs(p.z - targetZ) < 3.8 && Math.abs(p.x - t.x) < t.halfLen + 12;
      if (playerClose) return false;
    }
    return true;
  }

  private pickLane(t: TrafficCar, p: TrafficPlayer) {
    const sign = t.dir === 1 ? 1 : -1;
    const lanes = LANES_Z.map((z) => z * sign);
    // Try preferred lane first, then fall back to any other clear lane for real overtaking.
    const candidates: number[] = [];
    if (t.persona === 'prankster' && Math.random() < 0.45 && Math.sign(p.z) === sign && Math.abs(p.z - t.z) < 14) {
      candidates.push(THREE.MathUtils.clamp(p.z, sign * 1.8, sign * 15.2));
    } else if (t.persona === 'weaver' && Math.random() < 0.5) {
      candidates.push(sign * rand(2, 15));
    }
    const shuffled = [...lanes].sort(() => Math.random() - 0.5);
    for (const lane of shuffled) {
      if (Math.abs(lane - t.z) > 1.8) candidates.push(lane);
    }
    for (const target of candidates) {
      if (this.isLaneSafe(t, target, p)) {
        // Blink turn signal briefly before steering across into the target lane.
        t.pendingZTarget = target;
        t.signalDelay = t.persona === 'cruiser' ? 0.55 : 0.32;
        return;
      }
    }
  }

  private animateWheels(t: TrafficCar, dt: number) {
    const fwd = t.speed * dt;
    // Speed-sensitive front wheel steering angle so lane changes look crisp at all speeds
    const spdScale = THREE.MathUtils.clamp(1.15 - t.speed / 78, 0.42, 1.12);
    const steerTarget = THREE.MathUtils.clamp((t.zVel * t.dir * 0.046 - t.headingRate * 0.19) * spdScale, -0.44, 0.44);
    const wheels = t.car.wheels;
    for (let wi = 0; wi < wheels.length; wi++) {
      const w = wheels[wi];
      const effWr = (w.actualRadius || 0.34) * CAR_SCALE;
      w.spinGroup.rotation.x = (w.spinGroup.rotation.x - fwd / effWr) % (Math.PI * 2);
      w.blurDisc.visible = false;
      w.blurMat.opacity = 0;
      if (w.isFront) w.steerPivot.rotation.y = THREE.MathUtils.damp(w.steerPivot.rotation.y, steerTarget, 11, dt);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Challenge / street race
  // ---------------------------------------------------------------------------------------------------------------

  private challengeable(t: TrafficCar, p: TrafficPlayer, fs: 1 | -1): boolean {
    if (!t.placed || !t.car.group.visible) return false;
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
    this.host.scene.remove(t.car.group);
    if (t.blinkerLeft[0]) t.blinkerLeft[0].geometry.dispose();
    t.blinkerLeftMat.dispose();
    t.blinkerRightMat.dispose();
    t.car.dispose();
  }

  public dispose() {
    this.disposed = true;
    if (this.race) this.endRace(false, true);
    for (const t of this.cars) this.disposeCar(t);
    this.cars = [];
    this.gateTex?.dispose();
    this.gateTex = null;
  }
}
