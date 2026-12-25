import * as THREE from 'three';
import { configureSafeGltfTextures } from './safeGltfLoader';

/**
 * Giant spider monster that hunts the player on the straight-road map.
 * It runs after the car, slams into it, lifts it, swings it round and throws it.
 * The held car hangs from a spring (lags, overshoots and swings like a real
 * heavy object) and is released with the velocity it actually has at that moment.
 */

/** Scale of the GLB (the model is ~2.1 m tall as exported). */
const MONSTER_SCALE = 3.4;
/** If the model looks backwards in game, change this by Math.PI. */
const MONSTER_YAW_OFFSET = 0;

export interface MonsterHooks {
  roar: (power: number, kind?: 'approach' | 'grab') => void;
  stomp: (vol: number) => void;
  proximity: (level: number) => void;
  crunch: (strength: number) => void;
  whoosh: () => void;
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface MonsterFrame {
  /** Car is held by the monster: engine must place the car at this pose. */
  carry: CarPose | null;
  /** Fired once at the moment of release, with the velocities the car really has. */
  throwEvent: { vx: number; vz: number; vy: number; height: number; spinYaw: number; spinPitch: number; spinRoll: number; yaw: number; pitch: number; roll: number } | null;
  /** Monster just hit the car. */
  grabbed: boolean;
}

type State = 'wait' | 'chase' | 'grab' | 'wind' | 'swing' | 'recover';

const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export class MonsterSystem {
  readonly group = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private procLegs: { pivot: THREE.Group; side: -1 | 1; index: number }[] = [];
  private timeScale = 0.3;
  private loaded = false;
  private disposed = false;
  private state: State = 'wait';
  private stateT = 0;
  private x = 0;
  private z = 0;
  private yaw = 0;
  private speed = 0;
  private prevSpeed = 0;
  private turnRate = 0;
  private waitT = 0;
  private stridePhase = 0;
  private prevStrideHalf = 0;
  private graceT = 0;
  private tauntCooldown = 0;
  private bobT = 0;
  // Smoothed body motion (visual only)
  private leanPitch = 0;
  private leanRoll = 0;
  private bob = 0;
  // Held-car spring state
  private car: CarPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private carV: CarPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private carStartVel = { x: 0, z: 0 };
  private carBaseYaw = 0;
  private heldYaw = 0;
  private windFrom = 0;
  private windTo = 0;
  private swingStart = 0;

  constructor(private scene: THREE.Scene, private hooks: MonsterHooks) {
    this.group.visible = false;
    this.scene.add(this.group);
  }

  private buildProceduralSpider(): THREE.Group {
    const spider = new THREE.Group();
    const chitinMat = new THREE.MeshStandardMaterial({
      color: 0x161218,
      roughness: 0.42,
      metalness: 0.36,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x261018,
      roughness: 0.32,
      metalness: 0.48,
      emissive: 0x3b0509,
      emissiveIntensity: 0.35,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff1e2d });
    const fangMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 0.25, metalness: 0.2 });

    // Armored thorax & towering abdomen
    const thorax = new THREE.Mesh(new THREE.SphereGeometry(1.45, 14, 12), chitinMat);
    thorax.scale.set(1.08, 0.78, 1.25);
    thorax.position.set(0, 2.35, 0.35);
    thorax.castShadow = true;

    const abdomen = new THREE.Mesh(new THREE.SphereGeometry(2.05, 16, 14), armorMat);
    abdomen.scale.set(1.05, 0.92, 1.32);
    abdomen.position.set(0, 2.95, -2.15);
    abdomen.castShadow = true;

    const dorsalStripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 2.6), eyeMat);
    dorsalStripe.position.set(0, 4.72, -2.1);

    // Glowing red predator eye cluster facing +Z
    const eyeOffsets: [number, number, number, number][] = [
      [-0.42, 2.62, 1.98, 0.24],
      [0.42, 2.62, 1.98, 0.24],
      [-0.78, 2.48, 1.78, 0.16],
      [0.78, 2.48, 1.78, 0.16],
      [-0.22, 2.92, 1.88, 0.12],
      [0.22, 2.92, 1.88, 0.12],
    ];
    for (const [ex, ey, ez, er] of eyeOffsets) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(er, 8, 8), eyeMat);
      eye.position.set(ex, ey, ez);
      spider.add(eye);
    }

    // Sharp downward fangs
    for (const sx of [-0.46, 0.46]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.15, 8), fangMat);
      fang.rotation.x = Math.PI - 0.28;
      fang.rotation.z = sx > 0 ? 0.18 : -0.18;
      fang.position.set(sx, 1.72, 2.02);
      fang.castShadow = true;
      spider.add(fang);
    }

    // 8 articulated long chitin legs driven by stridePhase
    this.procLegs = [];
    const upperGeo = new THREE.CylinderGeometry(0.18, 0.25, 3.2, 7);
    upperGeo.translate(0, 1.6, 0);
    const lowerGeo = new THREE.CylinderGeometry(0.08, 0.17, 4.1, 7);
    lowerGeo.translate(0, -2.05, 0);
    const legZ = [1.05, 0.25, -0.55, -1.35];
    const legYaw = [0.55, 0.18, -0.22, -0.62];

    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 4; i++) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 1.15, 2.25, legZ[i]);
        pivot.rotation.y = side * legYaw[i];

        const upper = new THREE.Mesh(upperGeo, chitinMat);
        upper.rotation.z = side * -1.02;
        upper.castShadow = true;

        const knee = new THREE.Group();
        knee.position.set(side * 2.72, 1.68, 0);
        const lower = new THREE.Mesh(lowerGeo, armorMat);
        lower.rotation.z = side * -0.28;
        lower.castShadow = true;
        knee.add(lower);

        pivot.add(upper, knee);
        spider.add(pivot);
        this.procLegs.push({ pivot, side, index: i });
      }
    }

    spider.add(thorax, abdomen, dorsalStripe);
    spider.scale.setScalar(1.12);
    return spider;
  }

  async load(): Promise<void> {
    if (this.disposed) return;
    // Use the built-in articulated 3D giant spider directly (assets/monster_spider.glb is not bundled),
    // ensuring instant availability with zero 404 console errors.
    void configureSafeGltfTextures;
    const model = this.buildProceduralSpider();
    model.rotation.y = MONSTER_YAW_OFFSET;
    this.model = model;
    this.group.add(model);
    this.loaded = true;
  }

  /** Put the monster far behind the player and wait a few seconds before the hunt. */
  reset(px: number, pz: number, playerHeading: number) {
    const fx = -Math.sin(playerHeading);
    const fz = -Math.cos(playerHeading);
    this.x = px - fx * 220;
    this.z = pz - fz * 220;
    this.yaw = Math.atan2(fx, fz);
    this.speed = 0;
    this.prevSpeed = 0;
    this.turnRate = 0;
    this.state = 'wait';
    this.stateT = 0;
    this.waitT = 7;
    this.graceT = 0;
    this.tauntCooldown = 0;
    this.group.visible = this.loaded;
    this.applyTransform();
  }

  private applyTransform() {
    this.group.position.set(this.x, this.bob, this.z);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.leanPitch, this.yaw, this.leanRoll);
  }

  /** Spring-damper pull of the held car toward its target pose (heavy, lagging, swinging). */
  private stepCar(t: CarPose, dt: number, stiff: number, damp: number) {
    const keys: (keyof CarPose)[] = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'];
    for (const k of keys) {
      let err = t[k] - this.car[k];
      if (k === 'yaw') err = wrapAngle(err);
      const kk = k === 'x' || k === 'y' || k === 'z' ? stiff : stiff * 0.6;
      const dd = k === 'x' || k === 'y' || k === 'z' ? damp : damp * 0.8;
      this.carV[k] += (err * kk - this.carV[k] * dd) * dt;
      this.car[k] += this.carV[k] * dt;
    }
  }

  update(dt: number, px: number, pz: number, pvx: number, pvz: number, playerY: number, playerYaw: number): MonsterFrame {
    const frame: MonsterFrame = { carry: null, throwEvent: null, grabbed: false };
    if (!this.loaded) return frame;
    dt = Math.min(dt, 0.05);
    this.group.visible = true;
    this.stateT += dt;
    const dx = px - this.x;
    const dz = pz - this.z;
    const dist = Math.hypot(dx, dz);
    const pSpeed = Math.hypot(pvx, pvz);
    const prevYaw = this.yaw;

    switch (this.state) {
      case 'wait': {
        this.waitT -= dt;
        this.speed = 0;
        // Slowly turns its head/body toward the car while it waits, breathing in place.
        const want = Math.atan2(dx, dz);
        this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * 1.5);
        if (this.waitT <= 0) {
          this.state = 'chase';
          this.stateT = 0;
          this.tauntCooldown = 6;
          this.hooks.roar(0.85, 'approach');
        }
        break;
      }
      case 'chase': {
        // Intercept: aim where the car will be when we arrive, not where it is now.
        const closing = Math.max(8, this.speed + 6);
        const tArrive = Math.min(2.2, dist / closing);
        const tx = px + pvx * tArrive;
        const tz = pz + pvz * tArrive;
        const want = Math.atan2(tx - this.x, tz - this.z);
        const diff = wrapAngle(want - this.yaw);
        // A heavy animal turns slower the faster it runs.
        const maxTurnRate = 3.1 / (1 + this.speed * 0.045);
        const desiredRate = THREE.MathUtils.clamp(diff * 3.2, -maxTurnRate, maxTurnRate);
        this.turnRate += THREE.MathUtils.clamp(desiredRate - this.turnRate, -9 * dt, 9 * dt);
        this.yaw += this.turnRate * dt;
        // Rubber-banded top speed: always faster than the car, never teleporting.
        let vMax = THREE.MathUtils.clamp(pSpeed * 1.08 + 6, 18, 78);
        if (dist > 160) vMax *= 1.35;
        if (this.graceT > 0) {
          this.graceT -= dt;
          vMax *= 0.55;
        }
        // Sharp turns bleed speed (it has to plant its legs).
        vMax *= 1 - Math.min(0.45, Math.abs(diff) * 0.35);
        // Final lunge when close and lined up.
        if (dist < 22 && Math.abs(diff) < 0.35) vMax = Math.max(vMax, pSpeed * 1.25 + 8);
        this.tauntCooldown = Math.max(0, this.tauntCooldown - dt);
        if (dist < 95 && this.tauntCooldown <= 0) {
          this.tauntCooldown = dist < 38 ? 7.5 : 10.5;
          this.hooks.roar(dist < 38 ? 1.05 : 0.9, 'approach');
        }
        const accel = this.speed < vMax ? 13 : 26;
        this.speed += THREE.MathUtils.clamp(vMax - this.speed, -accel * dt, accel * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        if (dist < 7.5 && playerY < 3 && this.graceT <= 0) {
          this.state = 'grab';
          this.stateT = 0;
          this.tauntCooldown = 7.5;
          this.car = { x: px, y: playerY, z: pz, yaw: playerYaw, pitch: 0, roll: 0 };
          this.carV = { x: pvx * 0.7, y: 0, z: pvz * 0.7, yaw: 0, pitch: 0, roll: 0 };
          this.carStartVel = { x: pvx, z: pvz };
          this.carBaseYaw = playerYaw;
          frame.grabbed = true;
          this.hooks.crunch(1.3);
          this.hooks.roar(1.15, 'grab');
        }
        break;
      }
      case 'grab': {
        // The monster slams into the car, decelerates, then lifts it to its jaws.
        this.speed = Math.max(0, this.speed - 42 * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        const want = Math.atan2(dx, dz);
        this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * 5);
        const lift = THREE.MathUtils.smoothstep(this.stateT, 0.15, 1.5);
        const hx = this.x + Math.sin(this.yaw) * 4.2;
        const hz = this.z + Math.cos(this.yaw) * 4.2;
        const target: CarPose = {
          x: hx,
          y: THREE.MathUtils.lerp(0.5, 6.3, lift),
          z: hz,
          yaw: this.carBaseYaw + lift * 0.9,
          pitch: lift * 0.6 + Math.sin(this.stateT * 30) * 0.03 * lift,
          roll: Math.sin(this.stateT * 19) * 0.13 * lift,
        };
        this.stepCar(target, dt, 55, 9);
        if (this.car.y < 0.45) {
          this.car.y = 0.45;
          if (this.carV.y < 0) this.carV.y = 0;
        }
        frame.carry = { ...this.car };
        if (this.stateT >= 1.7) {
          this.state = 'wind';
          this.stateT = 0;
          this.heldYaw = this.yaw;
          // Pick a throw direction mostly forward/sideways and away.
          const side = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.7);
          const throwAngle = this.yaw + side;
          // Swing sweeps 2.3 rad, the release tangent points along throwAngle.
          const endYaw = Math.PI / 2 - throwAngle;
          this.swingStart = endYaw - 2.3;
          this.windFrom = this.heldYaw;
          this.windTo = this.heldYaw + wrapAngle(this.swingStart - this.heldYaw);
        }
        break;
      }
      case 'wind': {
        // Turn on the spot with the car overhead, loading the swing.
        const k = THREE.MathUtils.smoothstep(this.stateT, 0, 0.85);
        this.yaw = THREE.MathUtils.lerp(this.windFrom, this.windTo, k);
        const r = 4.4 + k * 0.6;
        const target: CarPose = {
          x: this.x + Math.sin(this.yaw) * r,
          y: 6.3 + k * 1.3,
          z: this.z + Math.cos(this.yaw) * r,
          yaw: this.carBaseYaw + 0.9 + k * 1.2,
          pitch: 0.6 + k * 0.25,
          roll: Math.sin(this.stateT * 14) * 0.1,
        };
        this.stepCar(target, dt, 48, 8);
        frame.carry = { ...this.car };
        if (this.stateT >= 0.85) {
          this.state = 'swing';
          this.stateT = 0;
          this.hooks.whoosh();
        }
        break;
      }
      case 'swing': {
        // Fast arc: the release speed comes from the arc itself.
        const dur = 0.42;
        const k = Math.min(1, this.stateT / dur);
        const e = k * k * (3 - 2 * k) * 0.35 + k * 0.65; // accelerating then steady
        this.yaw = this.swingStart + e * 2.3;
        const r = 5 + e * 1.4;
        const target: CarPose = {
          x: this.x + Math.sin(this.yaw) * r,
          y: 7.6 - e * 0.6,
          z: this.z + Math.cos(this.yaw) * r,
          yaw: this.car.yaw + 5 * dt,
          pitch: 0.9 - e * 0.4,
          roll: 0.25,
        };
        // Stiffer spring: the car trails the hand slightly like a heavy object on an arm.
        this.stepCar(target, dt, 120, 10);
        frame.carry = { ...this.car };
        if (this.stateT >= dur) {
          let vx = this.carV.x;
          let vz = this.carV.z;
          const h = Math.hypot(vx, vz);
          if (h < 24) {
            // Safety: guarantee a real throw even if the spring lagged.
            const dirx = h > 1 ? vx / h : Math.cos(this.swingStart + 2.3);
            const dirz = h > 1 ? vz / h : -Math.sin(this.swingStart + 2.3);
            vx = dirx * 28;
            vz = dirz * 28;
          } else if (h > 46) {
            vx *= 46 / h;
            vz *= 46 / h;
          }
          frame.throwEvent = {
            vx,
            vz,
            vy: THREE.MathUtils.clamp(Math.max(this.carV.y, 0) + 9, 9, 15),
            height: this.car.y,
            spinYaw: THREE.MathUtils.clamp(this.carV.yaw, -6, 6) + (Math.random() - 0.5) * 2,
            spinPitch: 2.5 + Math.random() * 2.5,
            spinRoll: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5),
            yaw: this.car.yaw,
            pitch: this.car.pitch,
            roll: this.car.roll,
          };
          this.state = 'recover';
          this.stateT = 0;
          this.tauntCooldown = 7.5;
          this.hooks.roar(1.05, 'approach');
        }
        break;
      }
      case 'recover': {
        this.speed = Math.max(0, this.speed - 30 * dt);
        this.x += Math.sin(this.yaw) * this.speed * dt;
        this.z += Math.cos(this.yaw) * this.speed * dt;
        if (this.stateT >= 4.5) {
          this.state = 'chase';
          this.stateT = 0;
          this.graceT = 3.5;
          this.turnRate = 0;
        } else if (this.stateT > 1.2) {
          const want = Math.atan2(dx, dz);
          this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * 1.2);
        }
        break;
      }
    }

    // --- Animation: legs follow the real ground speed so feet do not skate -------------
    const accelNow = (this.speed - this.prevSpeed) / Math.max(dt, 1e-3);
    this.prevSpeed = this.speed;
    const yawRate = wrapAngle(this.yaw - prevYaw) / Math.max(dt, 1e-3);
    const targetScale =
      this.state === 'chase' || this.state === 'grab'
        ? THREE.MathUtils.clamp(this.speed / 8.5, 0.35, 3.4)
        : this.state === 'wait'
          ? 0.2
          : 0.35;
    this.timeScale = THREE.MathUtils.damp(this.timeScale, targetScale, 5, dt);
    if (this.mixer) {
      this.mixer.timeScale = this.timeScale;
      this.mixer.update(dt);
    }
    this.stridePhase += dt * this.timeScale * 1.2;
    if (this.procLegs.length > 0) {
      const swingAmp = this.state === 'chase' || this.state === 'grab' ? 0.34 : this.state === 'wait' ? 0.04 : 0.14;
      const liftAmp = this.state === 'chase' || this.state === 'grab' ? 0.2 : 0.03;
      const basePhase = this.stridePhase * Math.PI * 2;
      for (const leg of this.procLegs) {
        const phase = basePhase + leg.index * 1.2 + (leg.side > 0 ? Math.PI : 0);
        leg.pivot.rotation.y = leg.side * ([0.55, 0.18, -0.22, -0.62][leg.index] ?? 0) + Math.sin(phase) * swingAmp;
        leg.pivot.rotation.z = leg.side * Math.max(0, Math.cos(phase)) * liftAmp;
      }
    }
    const half = Math.floor(this.stridePhase * 2);
    if (half !== this.prevStrideHalf) {
      this.prevStrideHalf = half;
      if (this.state === 'chase' && this.speed > 4) {
        this.hooks.stomp(Math.max(0.08, 1 - dist / 260));
      }
    }

    // --- Procedural body motion: lean into acceleration and turns, bob with each stride ---
    const running = this.state === 'chase' ? Math.min(1, this.speed / 20) : 0;
    const wantPitch = THREE.MathUtils.clamp(accelNow * 0.012, -0.12, 0.18) * (this.state === 'chase' ? 1 : 0.3) + running * 0.05;
    const wantRoll = THREE.MathUtils.clamp(-yawRate * this.speed * 0.0045, -0.28, 0.28);
    this.leanPitch = THREE.MathUtils.damp(this.leanPitch, wantPitch, 6, dt);
    this.leanRoll = THREE.MathUtils.damp(this.leanRoll, wantRoll, 6, dt);
    this.bobT += dt * this.timeScale * 7.5;
    const bobAmp = running * 0.2 + (this.state === 'wait' ? 0.04 : 0);
    this.bob = Math.abs(Math.sin(this.bobT)) * bobAmp - bobAmp * 0.4 + (this.state === 'wait' ? Math.sin(this.bobT * 0.35) * 0.05 : 0);

    this.hooks.proximity(this.state === 'wait' ? 0 : Math.max(0, 1 - dist / 220));
    this.applyTransform();
    return frame;
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (!mat) return;
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        });
      }
    });
    this.mixer?.stopAllAction();
    this.model = null;
  }
}
