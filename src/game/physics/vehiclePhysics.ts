import {
  createDrivetrainState,
  requestShiftDown,
  requestShiftUp,
  stepDrivetrain,
  type DrivetrainState,
  type DrivetrainStepResult,
} from './drivetrain';
import {
  computeTireForces,
  getSurfaceCrr,
  getSurfaceMuScale,
  type SurfaceType,
  type TireInput,
  type TireOutput,
} from './tireModel';
import {
  DEFAULT_STABILITY_OPTIONS,
  type PhysicsStabilityOptions,
  type VehiclePhysicsConfig,
} from './vehicleSpecs';

export const MAX_WHEELS = 6;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
/** Distance a tire must roll to build up lateral force (m) */
const TIRE_RELAXATION_M = 0.3;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface WheelLayout {
  /** Local lateral offset in real meters (+right, -left) */
  xM: number;
  /** Local longitudinal offset in real meters (-front, +rear) */
  zM: number;
  /** Wheel side: -1 left, 0 center (tuk-tuk front), +1 right */
  side: -1 | 0 | 1;
  isFront: boolean;
  radiusM: number;
}

export interface WheelDynamicState {
  omega: number; // rad/s
  angleRad: number; // spin angle
  steerRad: number; // Ackermann angle (+ = right)
  compressionM: number; // current suspension compression from static ride height (+ = compressed up, - = drooped down)
  compressionVelMs: number; // m/s
  grounded: boolean;
  normalLoadN: number;
  groundYOffsetM: number; // local surface offset relative to chassis plane (+ = bump higher)
  surface: SurfaceType;
  surfaceMuScale: number;
  tireTemp: number; // 0.18..1.0
  brakeHeat: number; // 0..3.0
  fxTireN: number;
  fyTireN: number;
  slipRatio: number;
  slipAngleRad: number;
  utilization: number;
  absActive: boolean;
  tcsActive: boolean;
  vGroundFwdMs: number;
}

export interface DamageSubsystems {
  /** 1 = pristine, 0.25 = severely damaged */
  engine: number;
  suspension: number;
  brakes: number;
  steering: number;
  /** Persistent alignment pull (-1 left .. +1 right) from bent steering/suspension */
  steeringPull: number;
}

export interface VehicleControlsInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  /** Raw steering command (-1 left .. +1 right) */
  steerTarget: number;
  handbrake: boolean;
  nitro: boolean;
  nitroMult: number;
  speedBoostMult: number;
  /** Max allowed speed hint for cruise/speed-limiter or boost modes (m/s); Infinity for pure physical aero limit */
  speedLimitHintMs: number;
  /** When true (countdown/cutscene), lock motion at rest */
  locked: boolean;
}

export interface EnvironmentInput {
  groundY: number;
  sinSlopePitch: number;
  sinSlopeRoll: number;
  wetness: number;
  windWorldX: number;
  windWorldZ: number;
  isAirborne: boolean;
  airHeightM: number;
  /** Multiplier from dynamic crest/dip acceleration (default 1.0) */
  verticalLoadScale: number;
  /** Optional per-wheel ground height offset in meters (+ bump higher, - pothole lower) */
  wheelGroundOffsets?: ArrayLike<number>;
  /** Optional per-wheel surface type */
  wheelSurfaces?: readonly SurfaceType[];
  /** Optional per-wheel distance from paved road center */
  wheelRoadDists?: ArrayLike<number>;
  /** Fallback uniform surface */
  uniformSurface: SurfaceType;
}

export interface WheelTelemetry {
  isFront: boolean;
  side: -1 | 0 | 1;
  fxN: number;
  fyN: number;
  fzN: number;
  slipRatio: number;
  slipAngleDeg: number;
  suspCompressionM: number;
  suspVelMs: number;
  grounded: boolean;
  steerDeg: number;
  tireTemp: number;
  brakeHeat: number;
  absActive: boolean;
  tcsActive: boolean;
  surface: SurfaceType;
}

export interface PhysicsTelemetry {
  speedKmh: number;
  speedMs: number;
  vfMs: number;
  vlMs: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..N
  longG: number;
  latG: number;
  sideslipDeg: number;
  yawRateDegS: number;
  pitchRad: number;
  rollRad: number;
  turboBoost: number;
  engineTemp: number;
  avgTireTemp: number;
  avgBrakeHeat: number;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  wheelCount: number;
  wheels: WheelTelemetry[];
  lastStepTimeMs: number;
  substepsLastFrame: number;
  damage: DamageSubsystems;
  dragForceN: number;
  downforceN: number;
  frontLoadShare: number;
  rearLoadShare: number;
}

export interface VehiclePoseSnapshot {
  x: number;
  z: number;
  heading: number;
  vf: number;
  vl: number;
  yawRate: number;
  pitch: number;
  roll: number;
  heave: number;
}

/**
 * Pure TypeScript rigid-body vehicle dynamics simulator.
 * Zero Three.js dependency -> runs directly in Node tests and at 90–120 Hz on mobile/desktop.
 */
export class VehiclePhysicsSolver {
  public config: VehiclePhysicsConfig;
  public stability: PhysicsStabilityOptions = { ...DEFAULT_STABILITY_OPTIONS };
  public drivetrain: DrivetrainState;
  public damage: DamageSubsystems = {
    engine: 1,
    suspension: 1,
    brakes: 1,
    steering: 1,
    steeringPull: 0,
  };

  // World & body-frame rigid-body state
  public x = 0;
  public z = 0;
  public heading = 0;
  public vx = 0;
  public vz = 0;
  public vf = 0; // longitudinal forward speed (m/s)
  public vl = 0; // lateral rightward speed (m/s)
  public yawRate = 0; // rad/s (+ turning RIGHT)
  public extraAngularVel = 0; // residual collision spin (rad/s)

  // Filtered accelerations
  public longAccelMs2 = 0;
  public latAccelMs2 = 0;
  public sideslipRad = 0;

  // Sprung chassis motion (driven directly by real load transfer & suspension forces!)
  public pitchRad = 0; // + nose up (squat), - nose down (dive)
  public pitchVel = 0;
  public rollRad = 0; // + left down / right up
  public rollVel = 0;
  public heaveM = 0;
  public heaveVel = 0;

  // Steering rack state (-1..1 normalized)
  public steerNorm = 0;

  // Tire pressure (bar)
  public tirePressureBar: number;

  // Stability flags
  public absActive = false;
  public tcsActive = false;
  public escActive = false;

  // Aerodynamic readouts
  public lastDragForceN = 0;
  public lastDownforceN = 0;
  public lastFrontLoadShare = 0.5;
  public lastRearLoadShare = 0.5;

  // Fixed-timestep accumulator
  private accumulator = 0;
  public readonly prevPose: VehiclePoseSnapshot;
  public readonly currPose: VehiclePoseSnapshot;
  public interpAlpha = 1;
  public lastStepTimeMs = 0;
  public lastSubsteps = 0;

  // Pre-allocated wheel layouts & states (zero GC in hot loop)
  public wheelCount = 4;
  public readonly wheelLayouts: WheelLayout[] = [];
  public readonly wheels: WheelDynamicState[] = [];

  // Scratch structs reused every substep (zero allocations!)
  private readonly _tireIn: TireInput = {
    vxTire: 0,
    vyTire: 0,
    omega: 0,
    radiusM: 0.34,
    normalLoadN: 0,
    refLoadN: 3000,
    compoundMu: 1.2,
    surfaceMuScale: 1.0,
    tireTemp: 0.35,
    pressureBar: 2.3,
    optimalPressureBar: 2.3,
    pacejkaB: 10,
    pacejkaC: 1.45,
    pacejkaE: -0.35,
    surface: 'asphalt',
    gripBias: 1.0,
    wetness: 0,
    isOffroadTire: false,
  };
  private readonly _tireOut: TireOutput = {
    fx: 0,
    fy: 0,
    slipRatio: 0,
    slipAngleRad: 0,
    peakForceN: 0,
    muEffective: 0,
    utilization: 0,
    slipHeatRate: 0,
  };
  private readonly _dtResult: DrivetrainStepResult = {
    totalWheelTorqueNm: 0,
    engineBrakeWheelTorqueNm: 0,
    totalRatio: 0,
    inShiftCut: false,
  };
  private readonly _drivenMask = new Uint8Array(MAX_WHEELS);
  private readonly _wheelFz = new Float64Array(MAX_WHEELS);
  private readonly _wheelCompTarget = new Float64Array(MAX_WHEELS);
  private readonly _wheelSteer = new Float64Array(MAX_WHEELS);
  private readonly _wheelGroundFwd = new Float64Array(MAX_WHEELS);
  private readonly _wheelGroundLat = new Float64Array(MAX_WHEELS);

  public readonly telemetry: PhysicsTelemetry;

  constructor(config: VehiclePhysicsConfig, layouts?: WheelLayout[]) {
    this.config = config;
    this.tirePressureBar = config.tirePressureBar;
    this.drivetrain = createDrivetrainState(config);

    for (let i = 0; i < MAX_WHEELS; i++) {
      this.wheelLayouts.push({ xM: 0, zM: 0, side: -1, isFront: i < 2, radiusM: config.tireRadiusM });
      this.wheels.push({
        omega: 0,
        angleRad: 0,
        steerRad: 0,
        compressionM: 0,
        compressionVelMs: 0,
        grounded: true,
        normalLoadN: (config.massKg * GRAVITY) / Math.max(1, config.wheelCount),
        groundYOffsetM: 0,
        surface: 'asphalt',
        surfaceMuScale: 1.0,
        tireTemp: 0.35,
        brakeHeat: 0,
        fxTireN: 0,
        fyTireN: 0,
        slipRatio: 0,
        slipAngleRad: 0,
        utilization: 0,
        absActive: false,
        tcsActive: false,
        vGroundFwdMs: 0,
      });
    }

    this.setConfig(config, layouts);

    this.prevPose = this.capturePose();
    this.currPose = this.capturePose();

    const wheelTel: WheelTelemetry[] = [];
    for (let i = 0; i < MAX_WHEELS; i++) {
      wheelTel.push({
        isFront: this.wheelLayouts[i].isFront,
        side: this.wheelLayouts[i].side,
        fxN: 0,
        fyN: 0,
        fzN: 0,
        slipRatio: 0,
        slipAngleDeg: 0,
        suspCompressionM: 0,
        suspVelMs: 0,
        grounded: true,
        steerDeg: 0,
        tireTemp: 0.35,
        brakeHeat: 0,
        absActive: false,
        tcsActive: false,
        surface: 'asphalt',
      });
    }
    this.telemetry = {
      speedKmh: 0,
      speedMs: 0,
      vfMs: 0,
      vlMs: 0,
      rpm: config.idleRpm,
      redlineRpm: config.redlineRpm,
      gear: 1,
      longG: 0,
      latG: 0,
      sideslipDeg: 0,
      yawRateDegS: 0,
      pitchRad: 0,
      rollRad: 0,
      turboBoost: 0,
      engineTemp: 0.55,
      avgTireTemp: 0.35,
      avgBrakeHeat: 0,
      absActive: false,
      tcsActive: false,
      escActive: false,
      wheelCount: this.wheelCount,
      wheels: wheelTel,
      lastStepTimeMs: 0,
      substepsLastFrame: 0,
      damage: this.damage,
      dragForceN: 0,
      downforceN: 0,
      frontLoadShare: config.weightDistFront,
      rearLoadShare: 1 - config.weightDistFront,
    };
  }

  public setConfig(config: VehiclePhysicsConfig, layouts?: WheelLayout[]): void {
    this.config = config;
    this.tirePressureBar = config.tirePressureBar;
    this.drivetrain.rpm = clamp(this.drivetrain.rpm, config.idleRpm, config.redlineRpm);
    if (this.drivetrain.gear > config.gearRatios.length) {
      this.drivetrain.gear = config.gearRatios.length;
    }

    if (layouts && layouts.length > 0) {
      this.wheelCount = Math.min(MAX_WHEELS, layouts.length);
      for (let i = 0; i < this.wheelCount; i++) {
        const dst = this.wheelLayouts[i];
        const src = layouts[i];
        dst.xM = src.xM;
        dst.zM = src.zM;
        dst.side = src.side;
        dst.isFront = src.isFront;
        dst.radiusM = src.radiusM > 0.1 ? src.radiusM : config.tireRadiusM;
      }
    } else {
      this.buildDefaultWheelLayouts(config);
    }

    // Populate driven mask
    for (let i = 0; i < this.wheelCount; i++) {
      const w = this.wheelLayouts[i];
      this._drivenMask[i] =
        config.drivetrain === 'AWD' ? 1 : config.drivetrain === 'FWD' ? (w.isFront ? 1 : 0) : !w.isFront ? 1 : 0;
    }
  }

  private buildDefaultWheelLayouts(cfg: VehiclePhysicsConfig): void {
    const hw = cfg.trackWidthM * 0.5;
    const zF = -cfg.cgToFrontAxleM;
    const zR = cfg.cgToRearAxleM;
    const r = cfg.tireRadiusM;

    if (cfg.wheelCount === 3) {
      this.wheelCount = 3;
      this.setLayout(0, 0, zF, 0, true, r);
      this.setLayout(1, -hw, zR, -1, false, r);
      this.setLayout(2, hw, zR, 1, false, r);
    } else if (cfg.wheelCount === 6) {
      this.wheelCount = 6;
      const zMid = zR - 1.35;
      this.setLayout(0, -hw, zF, -1, true, r);
      this.setLayout(1, hw, zF, 1, true, r);
      this.setLayout(2, -hw, zMid, -1, false, r);
      this.setLayout(3, hw, zMid, 1, false, r);
      this.setLayout(4, -hw, zR, -1, false, r);
      this.setLayout(5, hw, zR, 1, false, r);
    } else {
      this.wheelCount = 4;
      this.setLayout(0, -hw, zF, -1, true, r);
      this.setLayout(1, hw, zF, 1, true, r);
      this.setLayout(2, -hw, zR, -1, false, r);
      this.setLayout(3, hw, zR, 1, false, r);
    }
  }

  private setLayout(i: number, xM: number, zM: number, side: -1 | 0 | 1, isFront: boolean, radiusM: number): void {
    const l = this.wheelLayouts[i];
    l.xM = xM;
    l.zM = zM;
    l.side = side;
    l.isFront = isFront;
    l.radiusM = radiusM;
  }

  public reset(x = 0, z = 0, heading = 0): void {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.vf = 0;
    this.vl = 0;
    this.yawRate = 0;
    this.extraAngularVel = 0;
    this.longAccelMs2 = 0;
    this.latAccelMs2 = 0;
    this.sideslipRad = 0;
    this.pitchRad = 0;
    this.pitchVel = 0;
    this.rollRad = 0;
    this.rollVel = 0;
    this.heaveM = 0;
    this.heaveVel = 0;
    this.steerNorm = 0;
    this.accumulator = 0;
    this.absActive = false;
    this.tcsActive = false;
    this.escActive = false;
    this.drivetrain = createDrivetrainState(this.config);
    for (let i = 0; i < this.wheelCount; i++) {
      const w = this.wheels[i];
      w.omega = 0;
      w.steerRad = 0;
      w.compressionM = 0;
      w.compressionVelMs = 0;
      w.grounded = true;
      w.normalLoadN = (this.config.massKg * GRAVITY) / Math.max(1, this.wheelCount);
      w.fxTireN = 0;
      w.fyTireN = 0;
      w.slipRatio = 0;
      w.slipAngleRad = 0;
      w.utilization = 0;
      w.brakeHeat = 0;
      w.tireTemp = 0.35;
      w.absActive = false;
      w.tcsActive = false;
      w.vGroundFwdMs = 0;
    }
    this.syncPose(this.prevPose);
    this.syncPose(this.currPose);
    this.interpAlpha = 1;
    this.updateTelemetry();
  }

  public repairDamage(): void {
    this.damage.engine = 1;
    this.damage.suspension = 1;
    this.damage.brakes = 1;
    this.damage.steering = 1;
    this.damage.steeringPull = 0;
  }

  public shiftUp(): boolean {
    return requestShiftUp(this.drivetrain, this.config);
  }

  public shiftDown(): boolean {
    return requestShiftDown(this.drivetrain, this.config, this.vf);
  }

  /**
   * Apply directional damage to mechanical subsystems based on impact point in world space.
   * Front hits hurt engine/brakes; side/corner hits hurt suspension/steering; rear hits hurt rear suspension.
   */
  public applyDirectionalDamage(impactMs: number, contactWorldX: number, contactWorldZ: number): void {
    if (impactMs < 3.5) return;
    const severity = clamp((impactMs - 3.5) / 28, 0.01, 0.42);
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    const dx = contactWorldX - this.x;
    const dz = contactWorldZ - this.z;
    const localFwd = dx * fx + dz * fz;
    const localRight = dx * rx + dz * rz;
    const absF = Math.abs(localFwd);
    const absR = Math.abs(localRight);

    if (localFwd > 0.4 && absF >= absR * 0.7) {
      // Front impact -> engine & front brakes (+ steering/suspension if corner hit)
      this.damage.engine = Math.max(0.32, this.damage.engine - severity * 0.48);
      this.damage.brakes = Math.max(0.42, this.damage.brakes - severity * 0.24);
      this.damage.suspension = Math.max(0.42, this.damage.suspension - severity * (absR > 0.4 ? 0.30 : 0.16));
      if (absR > 0.4) {
        this.damage.steering = Math.max(0.42, this.damage.steering - severity * 0.28);
      }
      // Keep steering alignment neutral so bumps never hijack the car into pulling left/right on its own
      this.damage.steeringPull = 0;
    } else if (absR > 0.45) {
      // Side / corner impact -> suspension & steering durability
      this.damage.suspension = Math.max(0.40, this.damage.suspension - severity * 0.36);
      if (localFwd > -0.2) {
        this.damage.steering = Math.max(0.42, this.damage.steering - severity * 0.30);
      }
      this.damage.steeringPull = 0;
      this.damage.brakes = Math.max(0.48, this.damage.brakes - severity * 0.14);
    } else {
      // Rear impact
      this.damage.suspension = Math.max(0.48, this.damage.suspension - severity * 0.18);
      this.damage.engine = Math.max(0.42, this.damage.engine - severity * 0.12);
    }
  }

  /**
   * Rigid-body impulse against an immovable wall/barrier using actual vehicle mass and yaw inertia.
   */
  public applyStaticImpact(
    nx: number,
    nz: number,
    rxWorld: number,
    rzWorld: number
  ): { impact: number; slide: number } | null {
    const vn = this.vx * nx + this.vz * nz;
    if (vn >= 0) return null;
    const impact = -vn;
    const mass = Math.max(300, this.config.massKg);
    const invI = 1 / Math.max(120, this.config.yawInertiaKgM2);
    const invM = 1 / mass;

    // Cross product arm r x n (vertical axis)
    const armN = rzWorld * nx - rxWorld * nz;
    const restitution = impact < 4 ? 0.06 : impact < 12 ? 0.14 : 0.22;
    const jn = (-(1 + restitution) * vn) / (invM + armN * armN * invI);

    // Tangential Coulomb friction for realistic scraping
    const tx = -nz;
    const tz = nx;
    const vt = this.vx * tx + this.vz * tz;
    const armT = rzWorld * tx - rxWorld * tz;
    const maxFriction = 0.30 * jn;
    const jt = clamp(-vt / (invM + armT * armT * invI), -maxFriction, maxFriction);

    const jx = jn * nx + jt * tx;
    const jz = jn * nz + jt * tz;

    this.vx += jx * invM;
    this.vz += jz * invM;

    // Update body-frame velocity components so physics state stays 100% consistent
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rxC = Math.cos(this.heading);
    const rzC = -Math.sin(this.heading);
    this.vf = this.vx * fx + this.vz * fz;
    this.vl = this.vx * rxC + this.vz * rzC;

    // Torque around CG divided by true yaw inertia. Goes into yawRate so the tires react to it.
    const dOmega = (rzWorld * jx - rxWorld * jz) * invI;
    this.yawRate = clamp(this.yawRate - dOmega * 0.72, -5.5, 5.5);

    // Directional chassis pitch/roll shock
    if (impact > 2.0) {
      const frontDot = nx * fx + nz * fz;
      const sideDot = nx * rxC + nz * rzC;
      const shock = Math.min(1.5, impact * 0.044);
      this.pitchVel += frontDot * shock;
      this.rollVel += sideDot * shock * 0.85;
    }

    return { impact, slide: vt };
  }

  /** Re-sync body-frame vf/vl after an external world-space velocity adjustment (traffic/bounds/lamps). */
  public syncBodyVelocityFromWorld(): void {
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    this.vf = this.vx * fx + this.vz * fz;
    this.vl = this.vx * rx + this.vz * rz;
  }

  /**
   * Advances simulation using a true Fixed-Timestep Accumulator.
   * Ensures identical physics behavior across 30, 60, 90, and 120 FPS devices.
   */
  public advanceFrame(
    frameDt: number,
    controls: VehicleControlsInput,
    env: EnvironmentInput,
    isMobile = false
  ): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const fixedDt = isMobile ? 1 / 90 : 1 / 120;
    const maxSubsteps = isMobile ? 4 : 6;
    const clampedFrameDt = clamp(frameDt, 0, 0.05);

    // Split the frame into equal substeps that add up to it exactly. A leftover carried between frames
    // made the car move a different distance on alternate frames (1 step, then 2), which looked like stutter.
    const steps = clampedFrameDt > 0 ? Math.min(maxSubsteps, Math.ceil(clampedFrameDt / fixedDt - 1e-6)) : 0;

    for (let i = 0; i < steps; i++) {
      this.syncPose(this.prevPose);
      this.stepFixed(clampedFrameDt / steps, controls, env);
      this.syncPose(this.currPose);
    }

    this.accumulator = 0;
    this.interpAlpha = 1;
    this.lastSubsteps = steps;
    if (typeof performance !== 'undefined') {
      this.lastStepTimeMs = performance.now() - t0;
    }
    this.updateTelemetry();
  }

  /**
   * Run a single deterministic fixed timestep. Also used directly by unit tests!
   */
  public stepFixed(dt: number, controls: VehicleControlsInput, env: EnvironmentInput): void {
    const cfg = this.config;
    const nW = this.wheelCount;
    const mass = Math.max(300, cfg.massKg);
    const invMass = 1 / mass;
    const yawI = Math.max(120, cfg.yawInertiaKgM2);
    const rollI = Math.max(80, cfg.rollInertiaKgM2);
    const pitchI = Math.max(120, cfg.pitchInertiaKgM2);

    if (controls.locked) {
      this.vf = 0;
      this.vl = 0;
      this.vx = 0;
      this.vz = 0;
      this.yawRate = 0;
      this.extraAngularVel = 0;
      this.longAccelMs2 = 0;
      this.latAccelMs2 = 0;
      this.sideslipRad = 0;
      this.absActive = false;
      this.tcsActive = false;
      this.escActive = false;
      for (let i = 0; i < nW; i++) {
        this.wheels[i].omega = 0;
        this.wheels[i].slipRatio = 0;
        this.wheels[i].slipAngleRad = 0;
        this.wheels[i].fxTireN = 0;
        this.wheels[i].fyTireN = 0;
        this.wheels[i].absActive = false;
        this.wheels[i].tcsActive = false;
      }
      return;
    }

    const sSpeed = Math.abs(this.vf);

    // 1) Steering rack & grip-aware speed-sensitive Ackermann geometry
    // Player always has full clean neutral straight-line tracking (no automatic left/right pull).
    const steerHealth = clamp(this.damage.steering, 0.45, 1.0);
    const targetSteer = clamp(controls.steerTarget, -1, 1);
    const switchingDir = targetSteer * this.steerNorm < -0.01;
    const returning = Math.abs(targetSteer) < Math.abs(this.steerNorm) || switchingDir;
    const highSpeedCalm = sSpeed > 26 ? Math.max(0.55, 1 - (sSpeed - 26) * 0.008) : 1.0;
    const rackRate = (returning ? 18.0 : 10.5 * highSpeedCalm) * (cfg.isHeavyBus ? 0.72 : 1.0);
    const maxRackDelta = (returning ? 6.2 : 3.5 * highSpeedCalm) * dt;
    const nextSteer = this.steerNorm + (targetSteer - this.steerNorm) * (1 - Math.exp(-rackRate * dt));
    this.steerNorm += clamp(nextSteer - this.steerNorm, -maxRackDelta, maxRackDelta);
    if (Math.abs(targetSteer) < 0.004 && Math.abs(this.steerNorm) < 0.006) {
      this.steerNorm = 0;
    }

    // Speed-sensitive max steering lock blended with physical tire-grip envelope:
    // Full tight steering for parking/city turns, crisp controlled lock on highways (prevents snap spinouts).
    const speedBlend = 1 / (1 + Math.pow(sSpeed / Math.max(8, cfg.steeringSpeedHalfMs * 0.52), 1.55));
    const baseBlendLock =
      (cfg.steeringLimitHighRad + (cfg.steeringLimitLowRad - cfg.steeringLimitHighRad) * speedBlend) *
      (0.84 + 0.16 * steerHealth);
    const gripFactor = controls.handbrake ? 2.4 : 1.45;
    const gripMaxLatA = cfg.tireGripMu * GRAVITY * (cfg.isHeavyBus ? 0.72 : cfg.isOffroad4x4 ? 0.88 : 1.06);
    const gripAwareLock =
      sSpeed > 5.0
        ? Math.atan((cfg.wheelbaseM * gripMaxLatA * gripFactor) / (sSpeed * sSpeed))
        : cfg.steeringLimitLowRad;
    const minHighwayLock = (cfg.isHeavyBus ? 2.2 : cfg.isSport || cfg.isHyper ? 2.8 : 2.6) * (Math.PI / 180);
    const maxLockRad = Math.min(baseBlendLock, Math.max(minHighwayLock, gripAwareLock));
    const baseSteerRad = this.steerNorm * maxLockRad;
    const absTanBase = Math.abs(Math.tan(baseSteerRad));
    const ackBase = ((cfg.trackWidthM * 0.5) / Math.max(1.4, cfg.wheelbaseM)) * cfg.ackermannFactor;
    const innerSteerRad = absTanBase > 0.001 ? Math.atan(absTanBase / Math.max(0.42, 1 - ackBase * absTanBase)) : 0;
    const outerSteerRad = absTanBase > 0.001 ? Math.atan(absTanBase / (1 + ackBase * absTanBase)) : 0;
    const steerSign = Math.sign(baseSteerRad);

    for (let i = 0; i < nW; i++) {
      const l = this.wheelLayouts[i];
      if (l.isFront) {
        if (l.side === 0 || absTanBase <= 0.001) {
          this._wheelSteer[i] = baseSteerRad;
        } else {
          const isInner = l.side * steerSign > 0;
          this._wheelSteer[i] = steerSign * (isInner ? innerSteerRad : outerSteerRad);
        }
      } else {
        this._wheelSteer[i] = 0;
      }
      this.wheels[i].steerRad = this._wheelSteer[i];
    }

    // 2) Aerodynamics (Drag & Downforce with wind relative velocity & ground effect)
    const fxW = -Math.sin(this.heading);
    const fzW = -Math.cos(this.heading);
    const rxW = Math.cos(this.heading);
    const rzW = -Math.sin(this.heading);
    const relWx = this.vx - env.windWorldX;
    const relWz = this.vz - env.windWorldZ;
    const relVf = relWx * fxW + relWz * fzW;
    const relVl = relWx * rxW + relWz * rzW;
    const airSpeed = Math.hypot(relVf, relVl);

    const dragForceN = 0.5 * AIR_DENSITY * cfg.dragCoefficient * cfg.frontalAreaM2 * airSpeed * relVf;
    const crossWindForceN = -0.5 * AIR_DENSITY * (cfg.dragCoefficient * 1.4) * (cfg.frontalAreaM2 * 1.3) * airSpeed * relVl * 0.25;
    // Ground-effect efficiency fades gently as ride height climbs into the air
    const groundEffect = clamp(1.0 - env.airHeightM * 0.45, 0.25, 1.0);
    const rawDownforceN = 0.5 * AIR_DENSITY * cfg.downforceCoefficient * cfg.frontalAreaM2 * relVf * relVf * groundEffect;
    // Prevent artificial gluing: cap downforce realistically at ~0.75 * vehicle weight
    const downforceN = clamp(rawDownforceN, -mass * GRAVITY * 0.15, mass * GRAVITY * 0.78);
    this.lastDragForceN = dragForceN;
    this.lastDownforceN = downforceN;

    // 3) Tire pressure (ideal gas warming) & Suspension / Weight Transfer
    let avgTireTemp = 0;
    for (let i = 0; i < nW; i++) avgTireTemp += this.wheels[i].tireTemp;
    avgTireTemp /= Math.max(1, nW);
    const targetPressure = cfg.tirePressureBar * (1 + (avgTireTemp - 0.35) * 0.14);
    this.tirePressureBar += (targetPressure - this.tirePressureBar) * (1 - Math.exp(-dt * 1.8));

    // Suspension health softens damping & introduces slight imbalance when damaged
    const suspHealth = clamp(this.damage.suspension, 0.35, 1.0);
    const frontAxleCount = cfg.wheelCount === 3 ? 1 : 2;
    const rearAxleCount = Math.max(1, nW - frontAxleCount);

    // Weight transfer from acceleration + slope (moment = force x CG height / base)
    const cgH = cfg.centerOfMassHeightM;
    const longTransferN =
      ((this.longAccelMs2 + GRAVITY * env.sinSlopePitch) * mass * cgH) / Math.max(1.5, cfg.wheelbaseM);
    const latTransferN =
      ((this.latAccelMs2 + GRAVITY * env.sinSlopeRoll) * mass * cgH) / Math.max(1.1, cfg.trackWidthM);

    // Split lateral transfer between axles by roll stiffness
    let frontSide = 0;
    let rearSide = 0;
    for (let i = 0; i < nW; i++) {
      if (this.wheelLayouts[i].side === 0) continue;
      if (this.wheelLayouts[i].isFront) frontSide++;
      else rearSide++;
    }
    const kF = cfg.frontSuspension.springRateNPerM + cfg.frontSuspension.antiRollBarNPerM;
    const kR = cfg.rearSuspension.springRateNPerM + cfg.rearSuspension.antiRollBarNPerM;
    const frontRollShare = frontSide === 0 ? 0 : rearSide === 0 ? 1 : kF / (kF + kR);

    const totalBaseWeight = mass * GRAVITY * clamp(env.verticalLoadScale, 0.0, 2.2);
    const frontStaticN = totalBaseWeight * cfg.weightDistFront;
    const rearStaticN = totalBaseWeight * (1 - cfg.weightDistFront);
    const frontAeroN = downforceN * cfg.downforceFrontShare;
    const rearAeroN = downforceN * (1 - cfg.downforceFrontShare);

    const frontTargetTotalN = frontStaticN + frontAeroN - longTransferN;
    const rearTargetTotalN = rearStaticN + rearAeroN + longTransferN;
    const refWheelLoadN = (mass * GRAVITY) / Math.max(1, nW);

    let sumFrontLoadN = 0;
    let sumRearLoadN = 0;
    let sumWheelLoadN = 0;

    for (let i = 0; i < nW; i++) {
      const l = this.wheelLayouts[i];
      const ws = this.wheels[i];
      const axCfg = l.isFront ? cfg.frontSuspension : cfg.rearSuspension;
      const groundOff = env.wheelGroundOffsets ? (env.wheelGroundOffsets[i] ?? 0) : 0;
      ws.groundYOffsetM = groundOff;

      // Determine surface under this wheel
      const surf = env.wheelSurfaces ? (env.wheelSurfaces[i] ?? env.uniformSurface) : env.uniformSurface;
      ws.surface = surf;
      ws.surfaceMuScale = getSurfaceMuScale(surf, cfg.desertGripBonus, env.wetness);

      // Desired wheel vertical offset from local ground + chassis pitch/roll/heave geometry
      // Pitch (+ nose up): front (zM < 0) extends (-), rear (zM > 0) compresses (+)
      // Roll (+ left down): left (xM < 0) compresses (+), right (xM > 0) extends (-)
      const chassisCornerDrop = -this.heaveM + l.zM * this.pitchRad - l.xM * this.rollRad;
      const rawComp = groundOff + chassisCornerDrop;
      const clampedComp = clamp(rawComp, -axCfg.maxExtensionM, axCfg.maxCompressionM);
      this._wheelCompTarget[i] = clampedComp;

      // Per-wheel spring + asymmetric bump/rebound damper integration (semi-implicit stability)
      if (env.isAirborne && env.airHeightM > 0.08) {
        ws.grounded = false;
        const droopTarget = -axCfg.maxExtensionM * Math.min(1, 0.35 + env.airHeightM * 0.4);
        const kAir = axCfg.springRateNPerM / Math.max(8, mass * 0.06);
        const cAir = axCfg.reboundDampingNsPerM / Math.max(8, mass * 0.06);
        const aAir = (droopTarget - ws.compressionM) * kAir - ws.compressionVelMs * cAir;
        ws.compressionVelMs = clamp(ws.compressionVelMs + aAir * dt, -3.5, 3.5);
        ws.compressionM = clamp(ws.compressionM + ws.compressionVelMs * dt, -axCfg.maxExtensionM, axCfg.maxCompressionM);
        this._wheelFz[i] = 0;
        ws.normalLoadN = 0;
        continue;
      }

      // Compute unsprung suspension state driven by road bumps + chassis motion
      const unsprungMass = Math.max(12, mass * (cfg.isHeavyBus ? 0.045 : 0.065) / nW);
      const kWheel = axCfg.springRateNPerM;
      const compError = clampedComp - ws.compressionM;
      const isCompressing = compError > 0;
      const cWheel = (isCompressing ? axCfg.bumpDampingNsPerM : axCfg.reboundDampingNsPerM) * (0.65 + 0.35 * suspHealth);
      const aWheel = (compError * kWheel - ws.compressionVelMs * cWheel) / unsprungMass;
      ws.compressionVelMs = clamp(ws.compressionVelMs + aWheel * dt, -4.0, 4.0);
      ws.compressionM = clamp(ws.compressionM + ws.compressionVelMs * dt, -axCfg.maxExtensionM, axCfg.maxCompressionM);

      // Static share + weight transfer + lateral roll transfer
      const axCount = l.isFront ? frontAxleCount : rearAxleCount;
      const axTotalN = l.isFront ? frontTargetTotalN : rearTargetTotalN;
      const axleShare = axTotalN / Math.max(1, axCount);
      // During a RIGHT turn (latAccelMs2 > 0), weight transfers to the LEFT (outside, side = -1).
      // During a RIGHT-side-up bank (sinSlopeRoll > 0), gravity loads the LEFT (lower, side = -1) wheels.
      const latShare =
        l.side === 0
          ? 0
          : -l.side *
            latTransferN *
            (l.isFront ? frontRollShare / (frontSide / 2) : (1 - frontRollShare) / (rearSide / 2));

      // Real suspension spring/damper bump delta shifts dynamic load instantaneously over bumps & potholes!
      const roadSpringDeltaN = (ws.compressionM - chassisCornerDrop) * axCfg.springRateNPerM * 0.22 + ws.compressionVelMs * axCfg.bumpDampingNsPerM * 0.06;
      const rawFz = axleShare + latShare + roadSpringDeltaN;

      // Wheel loses contact naturally if vertical load drops to zero (inside wheel unloading / crest / jump)
      if (rawFz <= 15 || rawComp < -axCfg.maxExtensionM - 0.06) {
        ws.grounded = false;
        this._wheelFz[i] = 0;
        ws.normalLoadN = 0;
      } else {
        ws.grounded = true;
        const fzClamped = Math.min(rawFz, refWheelLoadN * 2.8);
        this._wheelFz[i] = fzClamped;
        ws.normalLoadN = fzClamped;
      }

      if (l.isFront) sumFrontLoadN += ws.normalLoadN;
      else sumRearLoadN += ws.normalLoadN;
      sumWheelLoadN += ws.normalLoadN;
    }

    if (sumWheelLoadN > 10) {
      this.lastFrontLoadShare = sumFrontLoadN / sumWheelLoadN;
      this.lastRearLoadShare = sumRearLoadN / sumWheelLoadN;
    }

    // 4) Drivetrain (Engine torque curve -> Gearbox -> Final Drive -> Driven wheels)
    let drivenOmegaSum = 0;
    let drivenCount = 0;
    for (let i = 0; i < nW; i++) {
      if (this._drivenMask[i]) {
        drivenOmegaSum += this.wheels[i].omega;
        drivenCount++;
      }
    }
    const drivenAvgOmega = drivenCount > 0 ? drivenOmegaSum / drivenCount : 0;

    stepDrivetrain(
      this.drivetrain,
      cfg,
      drivenAvgOmega,
      this.vf,
      controls.throttle,
      controls.brake > 0.05,
      this.stability.manualTransmission,
      clamp(this.damage.engine, 0.35, 1.0),
      controls.nitro,
      controls.nitroMult,
      controls.speedBoostMult,
      env.sinSlopePitch,
      dt,
      this._dtResult
    );

    // Count grounded driven wheels for realistic open/LSD differential torque distribution
    const torquePerDrivenWheel = drivenCount > 0 ? this._dtResult.totalWheelTorqueNm / drivenCount : 0;
    const engineBrakePerDriven = drivenCount > 0 ? this._dtResult.engineBrakeWheelTorqueNm / drivenCount : 0;

    // Brakes health + EBD (Electronic Brakeforce Distribution)
    const brakeHealth = clamp(this.damage.brakes, 0.38, 1.0);
    const ebdFrontBias = clamp(cfg.brakeBiasFront - env.sinSlopePitch * 0.14 + Math.max(0, -this.longAccelMs2 / 35), 0.48, 0.80);
    const brakePedalForce = controls.brake;

    // 5) Compute each wheel's tire forces (Pacejka Magic Formula + friction ellipse) & wheel spin dynamics
    let sumFxCar = 0;
    let sumFyCar = 0;
    let sumMzCar = 0;
    let sumRollResistN = 0;
    let anyAbs = false;
    let anyTcs = false;

    const tireIn = this._tireIn;
    const tireOut = this._tireOut;
    tireIn.compoundMu = cfg.tireGripMu;
    tireIn.pressureBar = this.tirePressureBar;
    tireIn.optimalPressureBar = cfg.tirePressureBar;
    tireIn.pacejkaB = cfg.tirePacejkaB;
    tireIn.pacejkaC = cfg.tirePacejkaC;
    tireIn.pacejkaE = cfg.tirePacejkaE;
    tireIn.wetness = env.wetness;
    tireIn.refLoadN = refWheelLoadN;
    tireIn.isOffroadTire = cfg.isOffroad4x4;

    for (let i = 0; i < nW; i++) {
      const l = this.wheelLayouts[i];
      const ws = this.wheels[i];
      const delta = this._wheelSteer[i];
      const cosD = Math.cos(delta);
      const sinD = Math.sin(delta);
      const isDriven = this._drivenMask[i] === 1;

      // Contact-patch velocity in car frame (+F forward, +R right)
      const vwFwd = this.vf - this.yawRate * l.xM;
      const vwLat = this.vl - this.yawRate * l.zM;
      ws.vGroundFwdMs = vwFwd;
      this._wheelGroundFwd[i] = vwFwd;
      this._wheelGroundLat[i] = vwLat;

      // Rotate into tire heading frame
      const vxTire = vwFwd * cosD + vwLat * sinD;
      const vyTire = vwLat * cosD - vwFwd * sinD;

      // Evaluate nonlinear combined-slip Pacejka tire forces
      tireIn.vxTire = vxTire;
      tireIn.vyTire = vyTire;
      tireIn.omega = ws.omega;
      tireIn.radiusM = l.radiusM;
      tireIn.normalLoadN = ws.normalLoadN;
      tireIn.surface = ws.surface;
      tireIn.surfaceMuScale = ws.surfaceMuScale;
      tireIn.tireTemp = ws.tireTemp;
      tireIn.gripBias = l.isFront ? 1.0 : cfg.rearGripBias;

      computeTireForces(tireIn, tireOut);

      ws.slipRatio = tireOut.slipRatio;
      ws.slipAngleRad = tireOut.slipAngleRad;
      ws.utilization = tireOut.utilization;
      ws.fxTireN = tireOut.fx;
      // Relaxation length: lateral force builds up as the tire rolls, not instantly
      const relax = 1 - Math.exp((-Math.max(Math.abs(vxTire), 3) * dt) / TIRE_RELAXATION_M);
      ws.fyTireN += (tireOut.fy - ws.fyTireN) * relax;

      // Tire temperature thermodynamics (heats with slip work, cools with airflow & water)
      const heatGain = tireOut.slipHeatRate * 0.24 + (ws.grounded && sSpeed > 18 ? (sSpeed - 18) * 0.00045 : 0);
      const heatCool = 0.024 + env.wetness * 0.048 + Math.min(0.032, sSpeed / 900);
      ws.tireTemp = clamp(ws.tireTemp + (heatGain - heatCool) * dt, 0.18, 1.0);

      // Rotate tire forces back into car frame (+R = fcLat, +F = fcFwd)
      const fcFwd = tireOut.fx * cosD - ws.fyTireN * sinD;
      const fcLat = ws.fyTireN * cosD + tireOut.fx * sinD;

      if (ws.grounded) {
        sumFxCar += fcFwd;
        sumFyCar += fcLat;
        // Exact yaw moment around CG: Mz = a * fcLat - x * fcFwd where a = -zM (front > 0, rear < 0)
        // Mildly soften lateral asymmetry from wheel-by-wheel surface edge brushing so hitting a curb doesn't yank violently
        const asymScale = ws.surface !== env.uniformSurface ? 0.45 : 1.0;
        sumMzCar += -l.zM * fcLat - l.xM * fcFwd * asymScale;
        const crr = getSurfaceCrr(ws.surface, cfg.rollingResistanceCrr, cfg.isOffroad4x4);
        sumRollResistN += crr * ws.normalLoadN;
      }

      // Brake heat & thermal fade per wheel
      const isBrakingThisWheel =
        (brakePedalForce > 0.05 && this.drivetrain.gear >= 0) ||
        (!l.isFront && controls.handbrake && Math.abs(ws.omega) > 0.5);
      const heatIn = isBrakingThisWheel ? Math.min(2.6, Math.abs(vxTire) * brakePedalForce * 0.045 / cfg.brakeThermalCapacity) : 0;
      const coolOut = 0.16 + Math.min(0.45, sSpeed / 90) + env.wetness * 0.22;
      ws.brakeHeat = clamp(ws.brakeHeat + (heatIn - coolOut * ws.brakeHeat * 0.45) * dt, 0, 3.0);
      const brakeFade = ws.brakeHeat > 1.85 ? clamp(1 - (ws.brakeHeat - 1.85) * 0.14, 0.80, 1.0) : 1.0;

      // Wheel torques: Drive + Engine brake + Service brake + Handbrake + Road reaction torque
      let driveT = isDriven ? torquePerDrivenWheel : 0;

      // Traction Control System (TCS): modulates excessive wheelspin torque without eliminating physics
      ws.tcsActive = false;
      if (
        this.stability.tcsEnabled &&
        isDriven &&
        driveT > 0 &&
        ws.grounded &&
        tireOut.slipRatio > 0.19 &&
        !controls.handbrake &&
        !controls.nitro
      ) {
        const cut = clamp((tireOut.slipRatio - 0.19) * 3.2, 0, 0.72);
        driveT *= 1 - cut;
        ws.tcsActive = true;
        anyTcs = true;
      }

      // Service brake torque (distributed front/rear via EBD). Works at any speed, including standstill.
      const isForwardBraking = brakePedalForce > 0.02 && this.drivetrain.gear >= 0;
      const isReversingThrottle = this.drivetrain.gear < 0 && brakePedalForce > 0.02;
      let brakeMag = 0;
      if (isForwardBraking) {
        const maxAxleBrake = l.isFront ? cfg.brakeTorqueFrontNm : cfg.brakeTorqueRearNm;
        const ebdRatio = l.isFront ? ebdFrontBias / Math.max(0.2, cfg.brakeBiasFront) : (1 - ebdFrontBias) / Math.max(0.2, 1 - cfg.brakeBiasFront);
        brakeMag = maxAxleBrake * clamp(ebdRatio, 0.75, 1.25) * brakePedalForce * brakeHealth * brakeFade;
      } else if (!isReversingThrottle && this.vf < -0.35 && controls.throttle > 0.05) {
        // Pressing gas while rolling backward applies service brakes cleanly
        const maxAxleBrake = l.isFront ? cfg.brakeTorqueFrontNm : cfg.brakeTorqueRearNm;
        brakeMag = maxAxleBrake * controls.throttle * brakeHealth * brakeFade;
      }

      // Handbrake locks rear wheels physically
      if (!l.isFront && controls.handbrake) {
        brakeMag = Math.max(brakeMag, cfg.handbrakeTorqueRearNm * brakeHealth);
      }

      // ABS: prevents wheel lockup during hard service braking (never cancels handbrake)
      ws.absActive = false;
      if (
        this.stability.absEnabled &&
        isForwardBraking &&
        !(controls.handbrake && !l.isFront) &&
        ws.grounded &&
        sSpeed > 2.2 &&
        tireOut.slipRatio < -0.17
      ) {
        const release = clamp((-tireOut.slipRatio - 0.17) * 4.4, 0, 0.78);
        brakeMag *= 1 - release;
        ws.absActive = true;
        anyAbs = true;
      }

      // Integrate wheel angular velocity semi-implicitly (prevents oscillation for light wheels)
      // Driven wheels also carry the engine's inertia, multiplied by the gear ratio squared
      const engineI = cfg.isHeavyBus ? 1.2 : 0.18; // kg·m², estimate
      const ratio = this._dtResult.totalRatio;
      const reflectedI =
        isDriven && this.drivetrain.gear !== 0 && !this._dtResult.inShiftCut
          ? (engineI * ratio * ratio) / Math.max(1, drivenCount)
          : 0;
      const invIw = 1 / Math.max(0.2, cfg.wheelInertiaKgM2 + reflectedI);
      const roadReactionT = ws.grounded ? -tireOut.fx * l.radiusM : 0;
      const engineBrakeT = isDriven && !controls.handbrake ? -Math.sign(ws.omega) * engineBrakePerDriven : 0;
      const totalDriveT = driveT + engineBrakeT + roadReactionT;

      // Analytical longitudinal slip damping stabilizes wheel omega around road speed
      const cSlipWheel = ws.grounded ? (tireOut.peakForceN * cfg.tirePacejkaB * l.radiusM * l.radiusM) / Math.max(2.6, Math.abs(vxTire)) : 0;
      const stabWheel = Math.min(10.0, cSlipWheel * invIw * dt * 0.65);

      let nextOmega = ws.omega + (totalDriveT * invIw * dt) / (1 + stabWheel);

      // Apply opposing brake torque cleanly without crossing zero / chattering
      if (brakeMag > 0.1) {
        const dOmegaBrake = brakeMag * invIw * dt;
        if (Math.abs(nextOmega) <= dOmegaBrake) {
          nextOmega = 0;
        } else {
          nextOmega -= Math.sign(nextOmega) * dOmegaBrake;
        }
      }

      // Keep wheel rolling cleanly at low free-rolling speeds — NEVER lock undriven wheels during launch!
      if (!ws.grounded) {
        // Free spinning in air (only subtle bearing friction)
        nextOmega *= Math.exp(-dt * 0.65);
      } else if (Math.abs(driveT) < 1 && brakeMag < 1 && Math.abs(this.vf) < 0.08 && Math.abs(roadReactionT) < 25) {
        nextOmega = 0;
      }

      ws.omega = clamp(nextOmega, -260, 260);
      ws.angleRad = (ws.angleRad - ws.omega * dt) % (Math.PI * 2);
    }

    this.absActive = anyAbs;
    this.tcsActive = anyTcs;

    // 6) Electronic Stability Control (ESC) + optional steering assist, both limited by available grip
    this.escActive = false;
    if (!env.isAirborne && sSpeed > 4.0 && !controls.handbrake) {
      let muSum = 0;
      let groundedCount = 0;
      for (let i = 0; i < nW; i++) {
        if (!this.wheels[i].grounded) continue;
        muSum += this.wheels[i].surfaceMuScale;
        groundedCount++;
      }
      const mu = cfg.tireGripMu * (groundedCount ? muSum / groundedCount : 0);
      const wheelBase = Math.max(1.6, cfg.wheelbaseM);
      const understeerGrad = cfg.isOffroad4x4 ? 0.004 : cfg.isHeavyBus ? 0.006 : cfg.isSport ? 0.0012 : 0.0022;
      const kinematicYaw = (this.vf * Math.tan(baseSteerRad)) / (wheelBase * (1 + understeerGrad * this.vf * this.vf));
      const gripYaw = (mu * GRAVITY) / sSpeed;
      const targetYaw = clamp(kinematicYaw, -gripYaw, gripYaw);
      const yawError = targetYaw - this.yawRate;

      if (this.stability.escEnabled && Math.abs(yawError) > 0.18) {
        const maxMz = mu * mass * GRAVITY * cfg.trackWidthM * 0.25;
        sumMzCar += clamp(yawError * yawI * 3, -maxMz, maxMz);
        sumFxCar -= Math.sign(this.vf) * Math.min(mu * mass * GRAVITY * 0.2, Math.abs(yawError) * mass * 0.8);
        this.escActive = true;
      }

      const assistAmt = clamp(this.stability.steerAssist, 0, 1);
      if (assistAmt > 0.01) {
        const limit = mu * yawI;
        sumMzCar += clamp(yawError * yawI * assistAmt * 2, -limit, limit);
      }
    }

    // 7) Optional speed-limit envelope (for non-boost top-speed protection when configured)
    let boostCapForceN = 0;
    if (Number.isFinite(controls.speedLimitHintMs) && this.vf > controls.speedLimitHintMs) {
      boostCapForceN = -Math.min(mass * 12, (this.vf - controls.speedLimitHintMs) * mass * 3.2);
    }

    // 8) Newton-Euler Rigid Body Integration in car frame
    const prevVf = this.vf;
    const prevVl = this.vl;
    const prevYaw = this.yawRate;

    const totalFx =
      sumFxCar -
      dragForceN -
      Math.sign(this.vf) * sumRollResistN -
      mass * GRAVITY * env.sinSlopePitch +
      boostCapForceN;

    const steepRoll = Math.abs(env.sinSlopeRoll) > 0.05 ? env.sinSlopeRoll - Math.sign(env.sinSlopeRoll) * 0.05 : 0;
    const totalFy = sumFyCar + crossWindForceN - mass * GRAVITY * steepRoll;

    // Small aerodynamic rotational damping; the tires provide the real yaw damping
    const aeroYawDamp = (env.isAirborne ? 0.15 : 0.05) * yawI;
    const totalMz = sumMzCar - this.yawRate * aeroYawDamp;

    // Semi-implicit linear accelerations
    const aLong = totalFx * invMass + prevVl * prevYaw;
    const aLat = totalFy * invMass - prevVf * prevYaw;
    const alphaYaw = totalMz / yawI;

    let nextVf = this.vf + aLong * dt;
    let nextVl = this.vl + aLat * dt;
    let nextYaw = this.yawRate + alphaYaw * dt;

    // Limit reverse speed realistically
    if (nextVf < -14.0) nextVf = -14.0;

    // Low-speed damping, only when the WHOLE car is slow (so sideways slides are not frozen)
    if (!env.isAirborne && !controls.handbrake && Math.abs(this.steerNorm) < 0.02 && Math.hypot(nextVf, nextVl) < 1.5) {
      nextVl *= Math.exp(-dt * 6.0);
      nextYaw *= Math.exp(-dt * 6.0);
    }

    // Static friction hold when virtually stopped
    const reversing = this.drivetrain.gear < 0 && brakePedalForce > 0.02;
    const holding = brakePedalForce > 0.05 || controls.handbrake;
    const isHeld =
      !env.isAirborne &&
      controls.throttle < 0.03 &&
      !reversing &&
      Math.hypot(nextVf, nextVl) < 0.35 &&
      Math.abs(nextYaw) < 0.3 &&
      (holding || Math.abs(env.sinSlopePitch) < 0.025);

    if (isHeld) {
      nextVf = 0;
      nextVl = 0;
      nextYaw = 0;
    }

    this.vf = nextVf;
    this.vl = nextVl;
    this.yawRate = clamp(nextYaw, -5.5, 5.5);

    // Filtered chassis accelerations for weight transfer & sprung body motion
    const rawLongA = isHeld ? 0 : totalFx * invMass;
    const rawLatA = isHeld ? 0 : totalFy * invMass;
    const accFilter = 1 - Math.exp(-dt * 14.0);
    this.longAccelMs2 += (clamp(rawLongA, -28, 28) - this.longAccelMs2) * accFilter;
    this.latAccelMs2 += (clamp(rawLatA, -28, 28) - this.latAccelMs2) * accFilter;

    this.sideslipRad = Math.hypot(this.vf, this.vl) > 1.2 ? Math.atan2(this.vl, Math.max(0.5, Math.abs(this.vf))) : 0;

    // 9) Sprung chassis Pitch, Roll, and Heave integrated from real weight transfer & suspension forces
    const maxPitch = cfg.isHeavyBus ? 0.036 : cfg.isHyper ? 0.052 : cfg.isOffroad4x4 ? 0.095 : 0.072;
    const maxRoll = cfg.isHeavyBus ? 0.050 : cfg.isHyper ? 0.068 : cfg.isOffroad4x4 ? 0.125 : 0.092;

    const kPitchTotal =
      (cfg.frontSuspension.springRateNPerM * frontAxleCount + cfg.rearSuspension.springRateNPerM * rearAxleCount) *
      (cfg.wheelbaseM * cfg.wheelbaseM * 0.25);
    const kRollTotal =
      ((cfg.frontSuspension.springRateNPerM + cfg.frontSuspension.antiRollBarNPerM) * 2 +
        (cfg.rearSuspension.springRateNPerM + cfg.rearSuspension.antiRollBarNPerM) * 2) *
      (cfg.trackWidthM * cfg.trackWidthM * 0.25);

    const pitchTorque = env.isAirborne ? 0 : this.longAccelMs2 * mass * cgH - this.pitchRad * kPitchTotal;
    // Body leans to the OUTSIDE of the corner (+roll = left down, so a right turn gives +roll)
    const rollTorque = env.isAirborne ? 0 : this.latAccelMs2 * mass * cgH - this.rollRad * kRollTotal;

    const cPitchTotal = 2 * (0.76 * (0.7 + 0.3 * suspHealth)) * Math.sqrt(Math.max(100, kPitchTotal * pitchI));
    const cRollTotal = 2 * (0.78 * (0.7 + 0.3 * suspHealth)) * Math.sqrt(Math.max(100, kRollTotal * rollI));

    this.pitchVel = clamp(this.pitchVel + ((pitchTorque - this.pitchVel * cPitchTotal) / pitchI) * dt, -3.2, 3.2);
    this.rollVel = clamp(this.rollVel + ((rollTorque - this.rollVel * cRollTotal) / rollI) * dt, -3.5, 3.5);
    this.pitchRad = clamp(this.pitchRad + this.pitchVel * dt, -maxPitch, maxPitch);
    this.rollRad = clamp(this.rollRad + this.rollVel * dt, -maxRoll, maxRoll);

    // 10) Integrate heading & world position
    this.extraAngularVel *= Math.exp(-dt * 6.5);
    this.heading = wrapAngle(this.heading - (this.yawRate + this.extraAngularVel) * dt);

    const sFx = -Math.sin(this.heading);
    const sFz = -Math.cos(this.heading);
    const sRx = Math.cos(this.heading);
    const sRz = -Math.sin(this.heading);
    this.vx = sFx * this.vf + sRx * this.vl;
    this.vz = sFz * this.vf + sRz * this.vl;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }

  private capturePose(): VehiclePoseSnapshot {
    return {
      x: this.x,
      z: this.z,
      heading: this.heading,
      vf: this.vf,
      vl: this.vl,
      yawRate: this.yawRate,
      pitch: this.pitchRad,
      roll: this.rollRad,
      heave: this.heaveM,
    };
  }

  private syncPose(target: VehiclePoseSnapshot): void {
    target.x = this.x;
    target.z = this.z;
    target.heading = this.heading;
    target.vf = this.vf;
    target.vl = this.vl;
    target.yawRate = this.yawRate;
    target.pitch = this.pitchRad;
    target.roll = this.rollRad;
    target.heave = this.heaveM;
  }

  private updateTelemetry(): void {
    const tel = this.telemetry;
    const speedMs = Math.hypot(this.vf, this.vl);
    tel.speedMs = speedMs;
    tel.speedKmh = speedMs * 3.6;
    tel.vfMs = this.vf;
    tel.vlMs = this.vl;
    tel.rpm = this.drivetrain.rpm;
    tel.redlineRpm = this.config.redlineRpm;
    tel.gear = this.drivetrain.gear;
    tel.longG = this.longAccelMs2 / GRAVITY;
    tel.latG = this.latAccelMs2 / GRAVITY;
    tel.sideslipDeg = (this.sideslipRad * 180) / Math.PI;
    tel.yawRateDegS = (this.yawRate * 180) / Math.PI;
    tel.pitchRad = this.pitchRad;
    tel.rollRad = this.rollRad;
    tel.turboBoost = this.drivetrain.turboBoost;
    tel.engineTemp = this.drivetrain.engineTemp;
    tel.absActive = this.absActive;
    tel.tcsActive = this.tcsActive;
    tel.escActive = this.escActive;
    tel.wheelCount = this.wheelCount;
    tel.lastStepTimeMs = this.lastStepTimeMs;
    tel.substepsLastFrame = this.lastSubsteps;
    tel.dragForceN = this.lastDragForceN;
    tel.downforceN = this.lastDownforceN;
    tel.frontLoadShare = this.lastFrontLoadShare;
    tel.rearLoadShare = this.lastRearLoadShare;

    let tempSum = 0;
    let brakeSum = 0;
    for (let i = 0; i < this.wheelCount; i++) {
      const ws = this.wheels[i];
      const l = this.wheelLayouts[i];
      const wt = tel.wheels[i];
      wt.isFront = l.isFront;
      wt.side = l.side;
      wt.fxN = ws.fxTireN;
      wt.fyN = ws.fyTireN;
      wt.fzN = ws.normalLoadN;
      wt.slipRatio = ws.slipRatio;
      wt.slipAngleDeg = (ws.slipAngleRad * 180) / Math.PI;
      wt.suspCompressionM = ws.compressionM;
      wt.suspVelMs = ws.compressionVelMs;
      wt.grounded = ws.grounded;
      wt.steerDeg = (ws.steerRad * 180) / Math.PI;
      wt.tireTemp = ws.tireTemp;
      wt.brakeHeat = ws.brakeHeat;
      wt.absActive = ws.absActive;
      wt.tcsActive = ws.tcsActive;
      wt.surface = ws.surface;
      tempSum += ws.tireTemp;
      brakeSum += ws.brakeHeat;
    }
    tel.avgTireTemp = tempSum / Math.max(1, this.wheelCount);
    tel.avgBrakeHeat = brakeSum / Math.max(1, this.wheelCount);
  }
}

export { dirSignHelper };
function dirSignHelper(v: number): number {
  return v >= 0 ? 1 : -1;
}
