import type { CarSpec, CarUpgrades, EngineType } from '../types';
import { TURBO_TIERS } from '../types';

export type DrivetrainType = 'FWD' | 'RWD' | 'AWD';

export interface TorqueCurvePoint {
  rpmFrac: number; // 0..1 normalized between idle and redline
  torqueFactor: number; // multiplier around peak
}

export interface AxleSuspensionConfig {
  springRateNPerM: number; // per wheel
  bumpDampingNsPerM: number; // per wheel
  reboundDampingNsPerM: number; // per wheel
  antiRollBarNPerM: number;
  restLengthM: number;
  maxCompressionM: number;
  maxExtensionM: number;
}

export interface VehiclePhysicsConfig {
  id: string;
  massKg: number;
  wheelCount: 3 | 4 | 6;
  wheelbaseM: number;
  trackWidthM: number;
  cgToFrontAxleM: number;
  cgToRearAxleM: number;
  centerOfMassHeightM: number;
  weightDistFront: number;
  yawInertiaKgM2: number;
  rollInertiaKgM2: number;
  pitchInertiaKgM2: number;

  engineType: EngineType;
  maxTorqueNm: number;
  maxPowerKw: number;
  idleRpm: number;
  redlineRpm: number;
  torqueCurve: readonly TorqueCurvePoint[];
  gearRatios: readonly number[];
  reverseGearRatio: number;
  finalDriveRatio: number;
  drivetrain: DrivetrainType;
  drivetrainEfficiency: number;
  shiftDelaySec: number;
  flywheelInertiaKgM2: number;
  turboSpoolRate: number;
  engineBrakeTorqueNm: number;
  refTopSpeedMs: number;
  isOffroad4x4: boolean;
  isSport: boolean;
  isHyper: boolean;
  isHeavyBus: boolean;
  desertGripBonus: number;

  frontSuspension: AxleSuspensionConfig;
  rearSuspension: AxleSuspensionConfig;

  tireRadiusM: number;
  tireWidthM: number;
  tireGripMu: number;
  tirePressureBar: number;
  tirePacejkaB: number;
  tirePacejkaC: number;
  tirePacejkaE: number;
  rollingResistanceCrr: number;
  wheelInertiaKgM2: number;
  rearGripBias: number;

  /** Limited-slip differential strength (0 = open, 1 = strong) */
  diffLockFactor: number;

  brakeTorqueFrontNm: number; // per wheel
  brakeTorqueRearNm: number; // per wheel
  handbrakeTorqueRearNm: number; // per wheel
  brakeBiasFront: number;
  brakeThermalCapacity: number;

  steeringRatio: number;
  steeringLimitLowRad: number;
  steeringLimitHighRad: number;
  steeringSpeedHalfMs: number;
  ackermannFactor: number;

  dragCoefficient: number;
  frontalAreaM2: number;
  downforceCoefficient: number;
  downforceFrontShare: number;
}

export interface PhysicsStabilityOptions {
  absEnabled: boolean;
  tcsEnabled: boolean;
  escEnabled: boolean;
  /** 0 = pure sim (no assist), 1 = mobile-friendly stabilization */
  steerAssist: number;
  manualTransmission: boolean;
}

export const DEFAULT_STABILITY_OPTIONS: PhysicsStabilityOptions = {
  absEnabled: true,
  tcsEnabled: true,
  escEnabled: true,
  steerAssist: 0,
  manualTransmission: false,
};

const curve = (points: [number, number][]): readonly TorqueCurvePoint[] =>
  points.map(([rpmFrac, torqueFactor]) => ({ rpmFrac, torqueFactor }));

export const TORQUE_CURVES: Record<EngineType, readonly TorqueCurvePoint[]> = {
  v12: curve([[0, 0.56], [0.2, 0.72], [0.45, 0.88], [0.72, 1], [0.88, 0.96], [0.96, 0.88], [1, 0.72]]),
  v10: curve([[0, 0.54], [0.25, 0.7], [0.5, 0.87], [0.75, 1], [0.9, 0.94], [1, 0.7]]),
  v8_fp: curve([[0, 0.58], [0.18, 0.74], [0.35, 0.96], [0.58, 1], [0.78, 0.95], [0.92, 0.84], [1, 0.68]]),
  v8_sc: curve([[0, 0.68], [0.2, 0.82], [0.42, 0.95], [0.6, 1], [0.8, 0.92], [0.94, 0.79], [1, 0.64]]),
  flat6: curve([[0, 0.55], [0.25, 0.74], [0.52, 0.91], [0.76, 1], [0.92, 0.91], [1, 0.72]]),
  i6_tt: curve([[0, 0.52], [0.2, 0.7], [0.45, 0.93], [0.62, 1], [0.8, 0.88], [0.95, 0.7], [1, 0.52]]),
  v6_tt: curve([[0, 0.56], [0.22, 0.76], [0.48, 0.96], [0.68, 1], [0.86, 0.9], [0.96, 0.78], [1, 0.62]]),
  diesel_turbo: curve([[0, 0.62], [0.18, 0.92], [0.34, 1], [0.55, 0.89], [0.76, 0.68], [0.92, 0.48], [1, 0.34]]),
  tuktuk_2s: curve([[0, 0.55], [0.25, 0.78], [0.52, 1], [0.74, 0.86], [0.9, 0.64], [1, 0.45]]),
  ev_metro: curve([[0, 1], [0.15, 1], [0.32, 0.96], [0.52, 0.78], [0.74, 0.58], [0.9, 0.44], [1, 0.34]]),
};

const DEG = Math.PI / 180;
const G = 9.81;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Real-world inputs. Geometry, inertia, springs, dampers and brakes are derived from these. */
interface CarData {
  id: string;
  mass: number;
  wheels: 3 | 4 | 6;
  wheelbase: number;
  track: number;
  cgHeight: number;
  frontWeight: number;
  /** Yaw dynamic index: Iz = mass * a * b * yawIndex */
  yawIndex: number;
  engine: EngineType;
  torque: number;
  power: number;
  idle: number;
  redline: number;
  gears: number[];
  reverse: number;
  final: number;
  drive: DrivetrainType;
  efficiency: number;
  shift: number;
  flywheel: number;
  turbo: number;
  engineBrake: number;
  topKmh: number;
  sport?: boolean;
  hyper?: boolean;
  offroad?: boolean;
  bus?: boolean;
  desert?: number;
  /** Suspension ride frequency [front, rear] in Hz: ~1.3 soft, ~2 sport, ~3 race */
  rideHz: [number, number];
  /** [rest length, compression travel, extension travel] (m) */
  travel: [number, number, number];
  tire: { radius: number; width: number; mu: number; bar: number; b: number; c: number; e: number; crr: number; inertia: number; rearGrip: number };
  brakeHeatCapacity: number;
  /** [ratio, low-speed lock deg, high-speed lock deg, half-speed m/s, ackermann] */
  steering: [number, number, number, number, number];
  /** [Cd, frontal area m2, downforce Cl, front share] */
  aero: [number, number, number, number];
}

function buildConfig(d: CarData): VehiclePhysicsConfig {
  const frontCount = d.wheels === 3 ? 1 : 2;
  const rearCount = d.wheels - frontCount;
  const wf = d.frontWeight;

  // 6-wheelers: the solver puts two rear axles 1.35 m apart, so balance around their midpoint
  const rearOffset = d.wheels === 6 ? 0.675 : 0;
  const effBase = d.wheelbase - rearOffset;
  const a = effBase * (1 - wf);
  const b = effBase * wf;
  const yawI = d.mass * a * b * d.yawIndex;

  const cornerF = (d.mass * wf) / frontCount;
  const cornerR = (d.mass * (1 - wf)) / rearCount;
  const kF = cornerF * (2 * Math.PI * d.rideHz[0]) ** 2;
  const kR = cornerR * (2 * Math.PI * d.rideHz[1]) ** 2;

  // Anti-roll bars: front gets slightly more roll stiffness than its weight share (safe understeer)
  const barRatio = d.sport || d.hyper ? 0.5 : d.offroad ? 0.2 : 0.35;
  const rollTotal = (kF + kR) * (1 + barRatio);
  const rollFront = rollTotal * clamp(wf + 0.05, 0.42, 0.65);
  const arbF = d.wheels === 3 ? 0 : Math.max(0, rollFront - kF);
  const arbR = d.wheels === 3 ? kR * 0.3 : Math.max(0, rollTotal - rollFront - kR);

  const zetaBump = d.sport || d.hyper ? 0.45 : 0.32;
  const zetaRebound = d.sport || d.hyper ? 0.75 : 0.6;
  const axle = (k: number, corner: number, bar: number): AxleSuspensionConfig => {
    const critical = 2 * Math.sqrt(k * corner);
    return {
      springRateNPerM: k,
      bumpDampingNsPerM: critical * zetaBump,
      reboundDampingNsPerM: critical * zetaRebound,
      antiRollBarNPerM: bar,
      restLengthM: d.travel[0],
      maxCompressionM: d.travel[1],
      maxExtensionM: d.travel[2],
    };
  };

  // Brakes sized to just exceed tire grip, with bias following forward weight transfer
  const t = d.tire;
  const totalBrakeNm = d.mass * G * t.mu * 1.15 * t.radius;
  const bias = clamp(wf + (t.mu * d.cgHeight) / d.wheelbase - 0.04, 0.5, 0.75);

  return {
    id: d.id,
    massKg: d.mass,
    wheelCount: d.wheels,
    wheelbaseM: d.wheelbase,
    trackWidthM: d.track,
    cgToFrontAxleM: a,
    cgToRearAxleM: d.wheelbase - a,
    centerOfMassHeightM: d.cgHeight,
    weightDistFront: wf,
    yawInertiaKgM2: yawI,
    rollInertiaKgM2: d.mass * (d.track * 0.38) ** 2,
    pitchInertiaKgM2: yawI * 0.95,
    engineType: d.engine,
    maxTorqueNm: d.torque,
    maxPowerKw: d.power,
    idleRpm: d.idle,
    redlineRpm: d.redline,
    torqueCurve: TORQUE_CURVES[d.engine] ?? TORQUE_CURVES.v8_sc,
    gearRatios: d.gears,
    reverseGearRatio: d.reverse,
    finalDriveRatio: d.final,
    drivetrain: d.drive,
    drivetrainEfficiency: d.efficiency,
    shiftDelaySec: d.shift,
    flywheelInertiaKgM2: d.flywheel,
    turboSpoolRate: d.turbo,
    engineBrakeTorqueNm: d.engineBrake,
    refTopSpeedMs: d.topKmh / 3.6,
    isOffroad4x4: !!d.offroad,
    isSport: !!d.sport,
    isHyper: !!d.hyper,
    isHeavyBus: !!d.bus,
    desertGripBonus: d.desert ?? 0,
    frontSuspension: axle(kF, cornerF, arbF),
    rearSuspension: axle(kR, cornerR, arbR),
    tireRadiusM: t.radius,
    tireWidthM: t.width,
    tireGripMu: t.mu,
    tirePressureBar: t.bar,
    tirePacejkaB: t.b,
    tirePacejkaC: t.c,
    tirePacejkaE: t.e,
    rollingResistanceCrr: t.crr,
    wheelInertiaKgM2: t.inertia,
    rearGripBias: t.rearGrip,
    diffLockFactor: d.hyper ? 0.45 : d.sport ? 0.35 : d.offroad ? 0.5 : 0,
    brakeTorqueFrontNm: (totalBrakeNm * bias) / frontCount,
    brakeTorqueRearNm: (totalBrakeNm * (1 - bias)) / rearCount,
    handbrakeTorqueRearNm: (d.mass * (1 - wf) * G * t.mu * t.radius * 1.3) / rearCount,
    brakeBiasFront: bias,
    brakeThermalCapacity: d.brakeHeatCapacity,
    steeringRatio: d.steering[0],
    steeringLimitLowRad: d.steering[1] * DEG,
    steeringLimitHighRad: d.steering[2] * DEG,
    steeringSpeedHalfMs: d.steering[3],
    ackermannFactor: d.steering[4],
    dragCoefficient: d.aero[0],
    frontalAreaM2: d.aero[1],
    downforceCoefficient: d.aero[2],
    downforceFrontShare: d.aero[3],
  };
}

const TUKTUK: CarData = {
  id: 'tuktuk_classic', mass: 410, wheels: 3, wheelbase: 2.02, track: 1.15, cgHeight: 0.66, frontWeight: 0.34, yawIndex: 0.95,
  engine: 'tuktuk_2s', torque: 17, power: 8, idle: 1100, redline: 6500,
  gears: [3.65, 2.18, 1.44, 1.0], reverse: 3.8, final: 7.2, drive: 'RWD', efficiency: 0.82, shift: 0.3, flywheel: 0.06, turbo: 0, engineBrake: 6, topKmh: 75,
  rideHz: [1.6, 1.8], travel: [0.28, 0.09, 0.1],
  tire: { radius: 0.26, width: 0.115, mu: 0.82, bar: 2.0, b: 8.2, c: 1.32, e: -0.2, crr: 0.018, inertia: 0.28, rearGrip: 1.02 },
  brakeHeatCapacity: 0.55, steering: [8.5, 44, 15, 14, 1], aero: [0.62, 1.85, 0, 0.5],
};

const CARS: CarData[] = [
  {
    id: 'chevrolet_camaro_1le', mass: 1710, wheels: 4, wheelbase: 2.81, track: 1.62, cgHeight: 0.48, frontWeight: 0.53, yawIndex: 0.98,
    engine: 'v8_sc', torque: 617, power: 339, idle: 800, redline: 6500,
    gears: [2.66, 1.78, 1.3, 1.0, 0.8, 0.63], reverse: 2.9, final: 3.73, drive: 'RWD', efficiency: 0.86, shift: 0.2, flywheel: 0.24, turbo: 0, engineBrake: 110, topKmh: 290,
    sport: true, rideHz: [1.9, 2.2], travel: [0.3, 0.085, 0.095],
    tire: { radius: 0.34, width: 0.295, mu: 1.12, bar: 2.25, b: 10.5, c: 1.45, e: -0.35, crr: 0.013, inertia: 1.35, rearGrip: 1.06 },
    brakeHeatCapacity: 1.15, steering: [13.8, 36, 12.5, 36, 0.85], aero: [0.37, 2.2, 0.24, 0.42],
  },
  {
    id: 'renault_megane_grand_tour_2009', mass: 1390, wheels: 4, wheelbase: 2.7, track: 1.54, cgHeight: 0.56, frontWeight: 0.59, yawIndex: 1.0,
    engine: 'i6_tt', torque: 151, power: 81, idle: 750, redline: 6500,
    gears: [3.72, 2.05, 1.39, 1.03, 0.82], reverse: 3.55, final: 4.36, drive: 'FWD', efficiency: 0.89, shift: 0.4, flywheel: 0.16, turbo: 0, engineBrake: 40, topKmh: 190,
    rideHz: [1.3, 1.45], travel: [0.34, 0.11, 0.12],
    tire: { radius: 0.32, width: 0.205, mu: 0.95, bar: 2.35, b: 8.8, c: 1.38, e: -0.25, crr: 0.012, inertia: 0.92, rearGrip: 1.04 },
    brakeHeatCapacity: 0.85, steering: [16, 38, 12, 32, 0.9], aero: [0.32, 2.2, 0.02, 0.45],
  },
  {
    id: 'ford_e450_ambulance_2003', mass: 4600, wheels: 4, wheelbase: 4.01, track: 1.82, cgHeight: 1.1, frontWeight: 0.38, yawIndex: 1.15,
    engine: 'diesel_turbo', torque: 712, power: 175, idle: 700, redline: 3300,
    gears: [2.71, 1.54, 1.0, 0.71], reverse: 2.18, final: 4.1, drive: 'RWD', efficiency: 0.83, shift: 0.45, flywheel: 0.55, turbo: 2.0, engineBrake: 160, topKmh: 145,
    rideHz: [1.6, 1.9], travel: [0.42, 0.13, 0.14],
    tire: { radius: 0.39, width: 0.225, mu: 0.78, bar: 4.5, b: 7.4, c: 1.32, e: -0.2, crr: 0.011, inertia: 4.5, rearGrip: 1.08 },
    brakeHeatCapacity: 1.05, steering: [18.2, 35, 9.5, 26, 0.85], aero: [0.6, 5.5, -0.02, 0.5],
  },
  {
    id: 'lotus_exige_cup_380_2017', mass: 1130, wheels: 4, wheelbase: 2.37, track: 1.5, cgHeight: 0.42, frontWeight: 0.39, yawIndex: 0.9,
    engine: 'v6_tt', torque: 410, power: 280, idle: 900, redline: 7000,
    gears: [3.54, 1.91, 1.41, 1.09, 0.97, 0.86], reverse: 3.16, final: 3.78, drive: 'RWD', efficiency: 0.89, shift: 0.18, flywheel: 0.14, turbo: 0, engineBrake: 90, topKmh: 282,
    sport: true, hyper: true, rideHz: [2.4, 2.7], travel: [0.25, 0.068, 0.075],
    tire: { radius: 0.32, width: 0.265, mu: 1.28, bar: 2.05, b: 12.2, c: 1.52, e: -0.4, crr: 0.014, inertia: 0.95, rearGrip: 1.1 },
    brakeHeatCapacity: 1.45, steering: [13, 34, 13.5, 40, 0.8], aero: [0.43, 1.75, 0.65, 0.38],
  },
  {
    id: 'aston_martin_vantage_gte_2018', mass: 1320, wheels: 4, wheelbase: 2.7, track: 1.72, cgHeight: 0.36, frontWeight: 0.48, yawIndex: 0.9,
    engine: 'v8_fp', torque: 700, power: 400, idle: 1200, redline: 7200,
    gears: [2.9, 2.1, 1.65, 1.34, 1.13, 0.96], reverse: 2.95, final: 3.4, drive: 'RWD', efficiency: 0.91, shift: 0.06, flywheel: 0.1, turbo: 5.2, engineBrake: 140, topKmh: 300,
    sport: true, hyper: true, rideHz: [3.2, 3.4], travel: [0.23, 0.058, 0.068],
    tire: { radius: 0.345, width: 0.31, mu: 1.5, bar: 1.9, b: 13, c: 1.55, e: -0.42, crr: 0.015, inertia: 1.15, rearGrip: 1.07 },
    brakeHeatCapacity: 1.8, steering: [12, 33, 14, 42, 0.78], aero: [0.46, 1.95, 1.4, 0.42],
  },
  TUKTUK,
  {
    id: 'jeep_gladiator_2020', mass: 2300, wheels: 4, wheelbase: 3.49, track: 1.72, cgHeight: 0.8, frontWeight: 0.53, yawIndex: 1.05,
    engine: 'v6_tt', torque: 353, power: 213, idle: 720, redline: 6400,
    gears: [4.71, 3.14, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], reverse: 3.3, final: 4.1, drive: 'AWD', efficiency: 0.82, shift: 0.25, flywheel: 0.3, turbo: 0, engineBrake: 70, topKmh: 180,
    offroad: true, desert: 0.35, rideHz: [1.35, 1.55], travel: [0.48, 0.17, 0.21],
    tire: { radius: 0.41, width: 0.285, mu: 0.9, bar: 2.5, b: 8.2, c: 1.35, e: -0.22, crr: 0.019, inertia: 2.6, rearGrip: 1.04 },
    brakeHeatCapacity: 1.15, steering: [16.5, 36, 11.5, 30, 0.88], aero: [0.52, 3.2, 0, 0.5],
  },
  {
    id: 'ford_f150_raptor_2024', mass: 2700, wheels: 4, wheelbase: 3.69, track: 1.86, cgHeight: 0.78, frontWeight: 0.56, yawIndex: 1.05,
    engine: 'v6_tt', torque: 868, power: 537, idle: 720, redline: 7000,
    gears: [4.7, 2.99, 2.15, 1.77, 1.52, 1.28, 1.0, 0.85, 0.69, 0.64], reverse: 4.87, final: 4.1, drive: 'AWD', efficiency: 0.83, shift: 0.18, flywheel: 0.3, turbo: 0, engineBrake: 130, topKmh: 180,
    offroad: true, desert: 0.35, rideHz: [1.25, 1.45], travel: [0.52, 0.2, 0.24],
    tire: { radius: 0.46, width: 0.315, mu: 0.9, bar: 2.5, b: 8.2, c: 1.35, e: -0.22, crr: 0.019, inertia: 3.6, rearGrip: 1.05 },
    brakeHeatCapacity: 1.15, steering: [17.2, 36, 11.5, 30, 0.88], aero: [0.5, 3.5, 0, 0.5],
  },
  {
    id: 'brisbane_metro_bus_25', mass: 14500, wheels: 6, wheelbase: 9.8, track: 2.1, cgHeight: 1.18, frontWeight: 0.36, yawIndex: 0.9,
    engine: 'ev_metro', torque: 1150, power: 320, idle: 0, redline: 5500,
    gears: [1.0], reverse: 1.0, final: 9.0, drive: 'AWD', efficiency: 0.9, shift: 0, flywheel: 0.85, turbo: 0, engineBrake: 450, topKmh: 90,
    bus: true, rideHz: [1.3, 1.45], travel: [0.45, 0.14, 0.15],
    tire: { radius: 0.48, width: 0.295, mu: 0.75, bar: 8.0, b: 7.2, c: 1.3, e: -0.18, crr: 0.008, inertia: 12, rearGrip: 1.06 },
    brakeHeatCapacity: 1.8, steering: [20, 44, 9, 18, 0.85], aero: [0.68, 7.5, 0, 0.5],
  },
  {
    id: 'toyota_hiace_microbus', mass: 2200, wheels: 4, wheelbase: 2.75, track: 1.66, cgHeight: 0.82, frontWeight: 0.53, yawIndex: 1.1,
    engine: 'diesel_turbo', torque: 420, power: 130, idle: 720, redline: 4400,
    gears: [3.62, 2.08, 1.38, 1.0, 0.78], reverse: 3.45, final: 3.91, drive: 'RWD', efficiency: 0.86, shift: 0.35, flywheel: 0.34, turbo: 3.0, engineBrake: 110, topKmh: 165,
    rideHz: [1.45, 1.75], travel: [0.38, 0.12, 0.13],
    tire: { radius: 0.345, width: 0.215, mu: 0.88, bar: 3.2, b: 8, c: 1.34, e: -0.22, crr: 0.013, inertia: 1.5, rearGrip: 1.05 },
    brakeHeatCapacity: 0.95, steering: [17.2, 39, 11.5, 28, 0.9], aero: [0.42, 3.6, 0, 0.5],
  },
];

const PER_CAR_PHYSICS_OVERRIDES: Record<string, VehiclePhysicsConfig> = {};
for (const car of CARS) PER_CAR_PHYSICS_OVERRIDES[car.id] = buildConfig(car);

function buildFallbackConfig(spec: CarSpec): VehiclePhysicsConfig {
  const wheels = (spec.wheelCount ?? 4) as 3 | 4 | 6;
  const isThree = wheels === 3;
  const bus = wheels === 6;
  const offroad = Boolean(spec.isBedouin4x4);
  const plainCar = !offroad && !isThree && !bus;
  const hyper = plainCar && (spec.engineType === 'v12' || spec.engineType === 'v10' || spec.engineType === 'v8_fp' || spec.maxSpeedKmh >= 290);
  const sport = plainCar && !hyper && spec.maxSpeedKmh >= 230;
  const power = Math.max(6, spec.horsepower * 0.7457);
  // Peak torque is reached well below peak-power rpm
  const torque = Math.max(12, (power * 9549) / Math.max(1800, spec.redlineRpm * 0.65));

  return buildConfig({
    id: spec.id,
    mass: Math.max(320, spec.massKg),
    wheels,
    wheelbase: Math.max(1.8, Math.abs(spec.wheelBaseRear - spec.wheelBaseFront)),
    track: Math.max(1.1, spec.width * 0.86),
    cgHeight: hyper ? 0.4 : sport ? 0.48 : offroad ? 0.78 : bus ? 1.18 : isThree ? 0.66 : 0.56,
    frontWeight: offroad ? 0.54 : isThree ? 0.34 : bus ? 0.36 : sport || hyper ? 0.48 : 0.58,
    yawIndex: hyper || sport ? 0.92 : 1.0,
    engine: spec.engineType,
    torque,
    power,
    idle: spec.engineType === 'ev_metro' ? 0 : 850,
    redline: spec.redlineRpm,
    gears: spec.engineType === 'ev_metro' ? [1.0] : isThree ? [3.65, 2.18, 1.44, 1.0] : [3.4, 2.1, 1.46, 1.1, 0.88, 0.72],
    reverse: 3.2,
    final: isThree ? 7.2 : bus ? 9.0 : 3.8,
    drive: offroad || bus ? 'AWD' : spec.brand === 'Renault' ? 'FWD' : 'RWD',
    efficiency: 0.87,
    shift: hyper ? 0.08 : sport ? 0.18 : 0.35,
    flywheel: Math.max(0.06, spec.massKg * 0.00014),
    turbo: spec.engineType === 'diesel_turbo' || spec.engineType === 'v8_fp' ? 3.5 : 0,
    engineBrake: torque * 0.2,
    topKmh: spec.maxSpeedKmh,
    sport: sport || hyper,
    hyper,
    offroad,
    bus,
    desert: spec.desertGripBonus ?? 0,
    rideHz: hyper ? [2.4, 2.7] : sport ? [1.9, 2.2] : [1.35, 1.55],
    travel: offroad ? [0.48, 0.17, 0.21] : sport || hyper ? [0.3, 0.08, 0.09] : [0.33, 0.11, 0.12],
    tire: {
      radius: spec.wheelRadius,
      width: isThree ? 0.12 : 0.245,
      mu: hyper ? 1.28 : sport ? 1.12 : offroad ? 0.9 : bus ? 0.75 : 0.93,
      bar: bus ? 8 : isThree ? 2 : hyper ? 2.05 : 2.35,
      b: hyper ? 12.2 : sport ? 10.2 : 8.2,
      c: hyper ? 1.5 : 1.36,
      e: hyper ? -0.38 : -0.22,
      crr: offroad ? 0.018 : 0.013,
      inertia: Math.max(0.28, spec.wheelRadius * spec.wheelRadius * 10.5),
      rearGrip: 1.05,
    },
    brakeHeatCapacity: 1.0,
    steering: [isThree ? 8.5 : sport ? 13 : 16, isThree ? 44 : 37, hyper ? 13.5 : 11.5, sport || hyper ? 36 : 28, 0.85],
    aero: [hyper ? 0.38 : offroad ? 0.5 : isThree ? 0.62 : 0.34, bus ? 7.5 : offroad ? 3.2 : 2.1, hyper ? 0.65 : sport ? 0.22 : 0.02, 0.42],
  });
}

/** Global pace: stronger pull and a higher top end for every car. Set both to 1 to undo. */
const POWER_BOOST = 1.25;
const DRAG_SCALE = 0.8;

/** Resolve the physics config for a car spec and its garage upgrades. */
export function getVehiclePhysicsConfig(spec: CarSpec, upgrades?: CarUpgrades): VehiclePhysicsConfig {
  const config = resolvePhysicsConfig(spec, upgrades);
  return {
    ...config,
    maxTorqueNm: config.maxTorqueNm * POWER_BOOST,
    maxPowerKw: config.maxPowerKw * POWER_BOOST,
    dragCoefficient: config.dragCoefficient * DRAG_SCALE,
    refTopSpeedMs: config.refTopSpeedMs * 1.1,
  };
}

function resolvePhysicsConfig(spec: CarSpec, upgrades?: CarUpgrades): VehiclePhysicsConfig {
  let base = PER_CAR_PHYSICS_OVERRIDES[spec.id];
  if (!base) {
    if (spec.id === 'tuktuk_taxi') {
      base = buildConfig({ ...TUKTUK, id: spec.id, mass: 430, torque: 19, power: 9.5, redline: 6800, topKmh: 82 });
    } else if (spec.id === 'tuktuk_detail') {
      base = buildConfig({ ...TUKTUK, id: spec.id, mass: 420, torque: 18, power: 9, redline: 6600, topKmh: 78 });
    } else {
      base = buildFallbackConfig(spec);
    }
  }

  if (!upgrades) return base;

  const eng = upgrades.engineStage ?? 0;
  const hnd = upgrades.handlingStage ?? 0;
  const spd = upgrades.speedStage ?? 0;
  const wide = upgrades.aeroKit === 'wide_gt';
  const carbon = upgrades.aeroKit === 'carbon_track';
  const turbo = upgrades.turboTier && upgrades.turboTier > 0 ? TURBO_TIERS[upgrades.turboTier] : null;
  const torqueMult = (1 + eng * 0.12) * (1 + spd * 0.03) * (turbo ? turbo.accel : 1);
  const gripMult = 1 + hnd * 0.025 + (wide ? 0.03 : carbon ? 0.015 : 0);
  const brakeMult = gripMult * (1 + hnd * 0.03);
  const suspMult = 1 + hnd * 0.06;
  const tunedTopMs = base.refTopSpeedMs + (eng * 12 + spd * 10 + (wide ? 4 : carbon ? 2 : 0)) / 3.6;

  const tune = (s: AxleSuspensionConfig): AxleSuspensionConfig => ({
    ...s,
    springRateNPerM: s.springRateNPerM * suspMult,
    bumpDampingNsPerM: s.bumpDampingNsPerM * Math.sqrt(suspMult),
    reboundDampingNsPerM: s.reboundDampingNsPerM * Math.sqrt(suspMult),
    antiRollBarNPerM: s.antiRollBarNPerM * suspMult,
  });

  return {
    ...base,
    maxTorqueNm: base.maxTorqueNm * torqueMult,
    maxPowerKw: base.maxPowerKw * torqueMult,
    redlineRpm: base.redlineRpm + eng * 200,
    refTopSpeedMs: turbo ? Math.max(tunedTopMs, turbo.kmh / 3.6) : tunedTopMs,
    turboSpoolRate: turbo ? Math.max(base.turboSpoolRate, 4.5) : base.turboSpoolRate,
    tireGripMu: base.tireGripMu * gripMult,
    downforceCoefficient: base.downforceCoefficient + (wide ? 0.28 : carbon ? 0.14 : 0),
    brakeTorqueFrontNm: base.brakeTorqueFrontNm * brakeMult,
    brakeTorqueRearNm: base.brakeTorqueRearNm * brakeMult,
    frontSuspension: tune(base.frontSuspension),
    rearSuspension: tune(base.rearSuspension),
  };
}
