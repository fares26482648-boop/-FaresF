import type { CarSpec, CarUpgrades, EngineType } from '../types';
import { TURBO_TIERS } from '../types';

export type DrivetrainType = 'FWD' | 'RWD' | 'AWD';

export interface TorqueCurvePoint {
  rpmFrac: number; // 0..1 normalized between idle and redline
  torqueFactor: number; // multiplier around peak (~0.4..1.0)
}

export interface AxleSuspensionConfig {
  /** Spring stiffness in N/m per wheel */
  springRateNPerM: number;
  /** Compression (bump) damping in N·s/m per wheel */
  bumpDampingNsPerM: number;
  /** Extension (rebound) damping in N·s/m per wheel */
  reboundDampingNsPerM: number;
  /** Anti-roll bar stiffness in N/m across left/right wheels on this axle */
  antiRollBarNPerM: number;
  /** Rest length from chassis mount to wheel hub at zero load (m) */
  restLengthM: number;
  /** Max upward compression travel from static ride height (m) */
  maxCompressionM: number;
  /** Max downward extension/droop travel from static ride height (m) */
  maxExtensionM: number;
}

export interface VehiclePhysicsConfig {
  id: string;
  massKg: number;
  wheelCount: 3 | 4 | 6;
  wheelbaseM: number;
  trackWidthM: number;
  /** Distance from CG to front axle (m, positive) */
  cgToFrontAxleM: number;
  /** Distance from CG to rear axle (m, positive) */
  cgToRearAxleM: number;
  centerOfMassHeightM: number;
  /** Static front axle weight share (0..1) */
  weightDistFront: number;
  /** Yaw moment of inertia around vertical axis (kg·m^2) */
  yawInertiaKgM2: number;
  /** Roll moment of inertia (kg·m^2) */
  rollInertiaKgM2: number;
  /** Pitch moment of inertia (kg·m^2) */
  pitchInertiaKgM2: number;

  // Engine & Drivetrain
  engineType: EngineType;
  maxTorqueNm: number;
  maxPowerKw: number;
  idleRpm: number;
  redlineRpm: number;
  torqueCurve: readonly TorqueCurvePoint[];
  /** Transmission gear ratios (1st..top) */
  gearRatios: readonly number[];
  reverseGearRatio: number;
  finalDriveRatio: number;
  drivetrain: DrivetrainType;
  /** Drivetrain mechanical efficiency (0..1) */
  drivetrainEfficiency: number;
  /** Torque cut duration during gear shifts (seconds) */
  shiftDelaySec: number;
  /** Engine rotational inertia reflected per gear (kg·m^2 equivalent) */
  flywheelInertiaKgM2: number;
  /** Turbo spool rate (1/s); 0 for naturally aspirated / EV */
  turboSpoolRate: number;
  /** Engine braking torque factor (Nm at redline throttle-off) */
  engineBrakeTorqueNm: number;
  /** Rated top speed reference for upgrade/boost envelopes (m/s) */
  refTopSpeedMs: number;
  /** Vehicle class characteristics */
  isOffroad4x4: boolean;
  isSport: boolean;
  isHyper: boolean;
  isHeavyBus: boolean;
  desertGripBonus: number;

  // Suspension
  frontSuspension: AxleSuspensionConfig;
  rearSuspension: AxleSuspensionConfig;

  // Tires
  tireRadiusM: number;
  tireWidthM: number;
  /** Peak dry-asphalt friction coefficient (mu) */
  tireGripMu: number;
  /** Nominal optimal tire pressure (bar) */
  tirePressureBar: number;
  /** Pacejka stiffness factor B */
  tirePacejkaB: number;
  /** Pacejka shape factor C */
  tirePacejkaC: number;
  /** Pacejka curvature factor E */
  tirePacejkaE: number;
  /** Rolling resistance coefficient on dry asphalt */
  rollingResistanceCrr: number;
  /** Tire wheel rotational inertia (kg·m^2 per wheel) */
  wheelInertiaKgM2: number;
  /** Slight rear grip balance factor for authentic chassis balance (e.g. wider rear tires) */
  rearGripBias: number;

  // Brakes
  brakeTorqueFrontNm: number;
  brakeTorqueRearNm: number;
  handbrakeTorqueRearNm: number;
  /** Static front brake bias (0..1) */
  brakeBiasFront: number;
  /** Brake rotor thermal capacity (higher = slower fade) */
  brakeThermalCapacity: number;

  // Steering
  /** Steering wheel to front-wheel ratio (e.g. 12:1 sport, 18:1 bus) */
  steeringRatio: number;
  /** Maximum low-speed inner/center wheel steering angle (radians) */
  steeringLimitLowRad: number;
  /** Maximum high-speed steering angle (radians) */
  steeringLimitHighRad: number;
  /** Speed at which steering limit has blended halfway to high-speed limit (m/s) */
  steeringSpeedHalfMs: number;
  /** Ackermann percentage (0 = parallel, 1 = pure Ackermann) */
  ackermannFactor: number;

  // Aerodynamics
  dragCoefficient: number;
  frontalAreaM2: number;
  /** Downforce coefficient CL (positive = downforce) */
  downforceCoefficient: number;
  /** Distribution of downforce to front axle (0..1) */
  downforceFrontShare: number;
}

export interface PhysicsStabilityOptions {
  absEnabled: boolean;
  tcsEnabled: boolean;
  escEnabled: boolean;
  /** 0 = pure sim (no assist), 1 = mild mobile-friendly stabilization */
  steerAssist: number;
  manualTransmission: boolean;
}

export const DEFAULT_STABILITY_OPTIONS: PhysicsStabilityOptions = {
  absEnabled: true,
  tcsEnabled: true,
  escEnabled: true,
  steerAssist: 0.25,
  manualTransmission: false,
};

// Realistic normalized torque curves per engine architecture (rpmFrac -> fraction of peak torque)
export const TORQUE_CURVES: Record<EngineType, readonly TorqueCurvePoint[]> = {
  // High-revving naturally aspirated V12
  v12: [
    { rpmFrac: 0.0, torqueFactor: 0.56 },
    { rpmFrac: 0.2, torqueFactor: 0.72 },
    { rpmFrac: 0.45, torqueFactor: 0.88 },
    { rpmFrac: 0.72, torqueFactor: 1.0 },
    { rpmFrac: 0.88, torqueFactor: 0.96 },
    { rpmFrac: 0.96, torqueFactor: 0.88 },
    { rpmFrac: 1.0, torqueFactor: 0.72 },
  ],
  // High-revving V10
  v10: [
    { rpmFrac: 0.0, torqueFactor: 0.54 },
    { rpmFrac: 0.25, torqueFactor: 0.70 },
    { rpmFrac: 0.5, torqueFactor: 0.87 },
    { rpmFrac: 0.75, torqueFactor: 1.0 },
    { rpmFrac: 0.9, torqueFactor: 0.94 },
    { rpmFrac: 1.0, torqueFactor: 0.70 },
  ],
  // Flat-plane / twin-turbo race V8 (Aston Vantage GTE style)
  v8_fp: [
    { rpmFrac: 0.0, torqueFactor: 0.58 },
    { rpmFrac: 0.18, torqueFactor: 0.74 },
    { rpmFrac: 0.35, torqueFactor: 0.96 },
    { rpmFrac: 0.58, torqueFactor: 1.0 },
    { rpmFrac: 0.78, torqueFactor: 0.95 },
    { rpmFrac: 0.92, torqueFactor: 0.84 },
    { rpmFrac: 1.0, torqueFactor: 0.68 },
  ],
  // Muscular American 6.2L V8 (Camaro SS 1LE)
  v8_sc: [
    { rpmFrac: 0.0, torqueFactor: 0.68 },
    { rpmFrac: 0.2, torqueFactor: 0.82 },
    { rpmFrac: 0.42, torqueFactor: 0.95 },
    { rpmFrac: 0.6, torqueFactor: 1.0 },
    { rpmFrac: 0.8, torqueFactor: 0.92 },
    { rpmFrac: 0.94, torqueFactor: 0.79 },
    { rpmFrac: 1.0, torqueFactor: 0.64 },
  ],
  // Boxer flat-6
  flat6: [
    { rpmFrac: 0.0, torqueFactor: 0.55 },
    { rpmFrac: 0.25, torqueFactor: 0.74 },
    { rpmFrac: 0.52, torqueFactor: 0.91 },
    { rpmFrac: 0.76, torqueFactor: 1.0 },
    { rpmFrac: 0.92, torqueFactor: 0.91 },
    { rpmFrac: 1.0, torqueFactor: 0.72 },
  ],
  // Small NA / mild petrol inline (Renault Megane 1.6L)
  i6_tt: [
    { rpmFrac: 0.0, torqueFactor: 0.52 },
    { rpmFrac: 0.2, torqueFactor: 0.70 },
    { rpmFrac: 0.45, torqueFactor: 0.93 },
    { rpmFrac: 0.62, torqueFactor: 1.0 },
    { rpmFrac: 0.8, torqueFactor: 0.88 },
    { rpmFrac: 0.95, torqueFactor: 0.70 },
    { rpmFrac: 1.0, torqueFactor: 0.52 },
  ],
  // Supercharged / twin-turbo V6 (Lotus Exige Cup 380 / Jeep 3.6L)
  v6_tt: [
    { rpmFrac: 0.0, torqueFactor: 0.56 },
    { rpmFrac: 0.22, torqueFactor: 0.76 },
    { rpmFrac: 0.48, torqueFactor: 0.96 },
    { rpmFrac: 0.68, torqueFactor: 1.0 },
    { rpmFrac: 0.86, torqueFactor: 0.90 },
    { rpmFrac: 0.96, torqueFactor: 0.78 },
    { rpmFrac: 1.0, torqueFactor: 0.62 },
  ],
  // Turbo-diesel (heavy low-end surge, early falloff)
  diesel_turbo: [
    { rpmFrac: 0.0, torqueFactor: 0.62 },
    { rpmFrac: 0.18, torqueFactor: 0.92 },
    { rpmFrac: 0.34, torqueFactor: 1.0 },
    { rpmFrac: 0.55, torqueFactor: 0.89 },
    { rpmFrac: 0.76, torqueFactor: 0.68 },
    { rpmFrac: 0.92, torqueFactor: 0.48 },
    { rpmFrac: 1.0, torqueFactor: 0.34 },
  ],
  // Small 205–250cc auto-rickshaw engine
  tuktuk_2s: [
    { rpmFrac: 0.0, torqueFactor: 0.55 },
    { rpmFrac: 0.25, torqueFactor: 0.78 },
    { rpmFrac: 0.52, torqueFactor: 1.0 },
    { rpmFrac: 0.74, torqueFactor: 0.86 },
    { rpmFrac: 0.9, torqueFactor: 0.64 },
    { rpmFrac: 1.0, torqueFactor: 0.45 },
  ],
  // Dual-motor electric transit bus (instant max torque, constant-power taper)
  ev_metro: [
    { rpmFrac: 0.0, torqueFactor: 1.0 },
    { rpmFrac: 0.15, torqueFactor: 1.0 },
    { rpmFrac: 0.32, torqueFactor: 0.96 },
    { rpmFrac: 0.52, torqueFactor: 0.78 },
    { rpmFrac: 0.74, torqueFactor: 0.58 },
    { rpmFrac: 0.9, torqueFactor: 0.44 },
    { rpmFrac: 1.0, torqueFactor: 0.34 },
  ],
};

const DEG = Math.PI / 180;

/**
 * Hand-tuned real-world physics configurations for every vehicle in Fares Racing.
 * Each car feels unmistakably distinct in weight, inertia, balance, suspension, engine, gearbox, brakes & aero.
 */
const PER_CAR_PHYSICS_OVERRIDES: Record<string, VehiclePhysicsConfig> = {
  // 1) Chevrolet Camaro SS 1LE — heavy front-mid V8 muscle coupe, crisp track springs, playful RWD
  chevrolet_camaro_1le: {
    id: 'chevrolet_camaro_1le',
    massKg: 1700,
    wheelCount: 4,
    wheelbaseM: 2.81,
    trackWidthM: 1.62,
    cgToFrontAxleM: 1.32,
    cgToRearAxleM: 1.49,
    centerOfMassHeightM: 0.49,
    weightDistFront: 0.53,
    yawInertiaKgM2: 2680,
    rollInertiaKgM2: 590,
    pitchInertiaKgM2: 2520,
    engineType: 'v8_sc',
    maxTorqueNm: 617,
    maxPowerKw: 339,
    idleRpm: 800,
    redlineRpm: 6500,
    torqueCurve: TORQUE_CURVES.v8_sc,
    gearRatios: [2.66, 1.78, 1.30, 1.0, 0.80, 0.64],
    reverseGearRatio: 2.90,
    finalDriveRatio: 3.73,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.87,
    shiftDelaySec: 0.11,
    flywheelInertiaKgM2: 0.24,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 145,
    refTopSpeedMs: 290 / 3.6,
    isOffroad4x4: false,
    isSport: true,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 64000,
      bumpDampingNsPerM: 4200,
      reboundDampingNsPerM: 6800,
      antiRollBarNPerM: 24000,
      restLengthM: 0.30,
      maxCompressionM: 0.085,
      maxExtensionM: 0.095,
    },
    rearSuspension: {
      springRateNPerM: 76000,
      bumpDampingNsPerM: 4800,
      reboundDampingNsPerM: 7800,
      antiRollBarNPerM: 21000,
      restLengthM: 0.31,
      maxCompressionM: 0.09,
      maxExtensionM: 0.10,
    },
    tireRadiusM: 0.34,
    tireWidthM: 0.295,
    tireGripMu: 1.24,
    tirePressureBar: 2.25,
    tirePacejkaB: 10.5,
    tirePacejkaC: 1.45,
    tirePacejkaE: -0.35,
    rollingResistanceCrr: 0.013,
    wheelInertiaKgM2: 1.25,
    rearGripBias: 1.08,
    brakeTorqueFrontNm: 3800,
    brakeTorqueRearNm: 2100,
    handbrakeTorqueRearNm: 4200,
    brakeBiasFront: 0.65,
    brakeThermalCapacity: 1.15,
    steeringRatio: 13.8,
    steeringLimitLowRad: 36 * DEG,
    steeringLimitHighRad: 12.5 * DEG,
    steeringSpeedHalfMs: 36,
    ackermannFactor: 0.85,
    dragCoefficient: 0.35,
    frontalAreaM2: 2.18,
    downforceCoefficient: 0.24,
    downforceFrontShare: 0.40,
  },

  // 2) Renault Megane Grand Tour 2009 — practical FWD wagon, soft comfort suspension, safe understeer
  renault_megane_grand_tour_2009: {
    id: 'renault_megane_grand_tour_2009',
    massKg: 1390,
    wheelCount: 4,
    wheelbaseM: 2.70,
    trackWidthM: 1.54,
    cgToFrontAxleM: 1.11,
    cgToRearAxleM: 1.59,
    centerOfMassHeightM: 0.56,
    weightDistFront: 0.59,
    yawInertiaKgM2: 2140,
    rollInertiaKgM2: 520,
    pitchInertiaKgM2: 2080,
    engineType: 'i6_tt',
    maxTorqueNm: 185,
    maxPowerKw: 98,
    idleRpm: 820,
    redlineRpm: 6500,
    torqueCurve: TORQUE_CURVES.i6_tt,
    gearRatios: [3.72, 2.05, 1.39, 1.03, 0.82],
    reverseGearRatio: 3.55,
    finalDriveRatio: 4.07,
    drivetrain: 'FWD',
    drivetrainEfficiency: 0.89,
    shiftDelaySec: 0.16,
    flywheelInertiaKgM2: 0.20,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 80,
    refTopSpeedMs: 195 / 3.6,
    isOffroad4x4: false,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 32000,
      bumpDampingNsPerM: 2400,
      reboundDampingNsPerM: 3900,
      antiRollBarNPerM: 11000,
      restLengthM: 0.34,
      maxCompressionM: 0.11,
      maxExtensionM: 0.12,
    },
    rearSuspension: {
      springRateNPerM: 35000,
      bumpDampingNsPerM: 2600,
      reboundDampingNsPerM: 4200,
      antiRollBarNPerM: 9500,
      restLengthM: 0.35,
      maxCompressionM: 0.115,
      maxExtensionM: 0.125,
    },
    tireRadiusM: 0.325,
    tireWidthM: 0.205,
    tireGripMu: 1.05,
    tirePressureBar: 2.35,
    tirePacejkaB: 8.8,
    tirePacejkaC: 1.38,
    tirePacejkaE: -0.25,
    rollingResistanceCrr: 0.012,
    wheelInertiaKgM2: 0.92,
    rearGripBias: 1.06,
    brakeTorqueFrontNm: 2600,
    brakeTorqueRearNm: 1400,
    handbrakeTorqueRearNm: 3200,
    brakeBiasFront: 0.68,
    brakeThermalCapacity: 0.85,
    steeringRatio: 16.0,
    steeringLimitLowRad: 38 * DEG,
    steeringLimitHighRad: 12 * DEG,
    steeringSpeedHalfMs: 32,
    ackermannFactor: 0.9,
    dragCoefficient: 0.32,
    frontalAreaM2: 2.16,
    downforceCoefficient: 0.04,
    downforceFrontShare: 0.45,
  },

  // 3) Ford E-450 Ambulance 2003 — heavy high-CG diesel box truck, huge roll & inertia, long stopping distance
  ford_e450_ambulance_2003: {
    id: 'ford_e450_ambulance_2003',
    massKg: 4300,
    wheelCount: 4,
    wheelbaseM: 4.01,
    trackWidthM: 1.92,
    cgToFrontAxleM: 1.92,
    cgToRearAxleM: 2.09,
    centerOfMassHeightM: 1.08,
    weightDistFront: 0.52,
    yawInertiaKgM2: 14200,
    rollInertiaKgM2: 2950,
    pitchInertiaKgM2: 13800,
    engineType: 'diesel_turbo',
    maxTorqueNm: 760,
    maxPowerKw: 190,
    idleRpm: 700,
    redlineRpm: 4500,
    torqueCurve: TORQUE_CURVES.diesel_turbo,
    gearRatios: [3.42, 2.10, 1.41, 1.0, 0.71],
    reverseGearRatio: 3.12,
    finalDriveRatio: 4.10,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.84,
    shiftDelaySec: 0.22,
    flywheelInertiaKgM2: 0.55,
    turboSpoolRate: 2.6,
    engineBrakeTorqueNm: 260,
    refTopSpeedMs: 165 / 3.6,
    isOffroad4x4: false,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 92000,
      bumpDampingNsPerM: 6800,
      reboundDampingNsPerM: 10500,
      antiRollBarNPerM: 28000,
      restLengthM: 0.42,
      maxCompressionM: 0.13,
      maxExtensionM: 0.14,
    },
    rearSuspension: {
      springRateNPerM: 118000,
      bumpDampingNsPerM: 8200,
      reboundDampingNsPerM: 12800,
      antiRollBarNPerM: 32000,
      restLengthM: 0.44,
      maxCompressionM: 0.13,
      maxExtensionM: 0.14,
    },
    tireRadiusM: 0.44,
    tireWidthM: 0.245,
    tireGripMu: 0.94,
    tirePressureBar: 3.25,
    tirePacejkaB: 7.4,
    tirePacejkaC: 1.32,
    tirePacejkaE: -0.20,
    rollingResistanceCrr: 0.017,
    wheelInertiaKgM2: 2.8,
    rearGripBias: 1.04,
    brakeTorqueFrontNm: 6800,
    brakeTorqueRearNm: 4400,
    handbrakeTorqueRearNm: 6200,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.05,
    steeringRatio: 18.2,
    steeringLimitLowRad: 35 * DEG,
    steeringLimitHighRad: 9.5 * DEG,
    steeringSpeedHalfMs: 26,
    ackermannFactor: 0.85,
    dragCoefficient: 0.58,
    frontalAreaM2: 4.85,
    downforceCoefficient: -0.04, // mild high-speed front lift on boxy truck
    downforceFrontShare: 0.5,
  },

  // 4) Lotus Exige Cup 380 — featherweight mid-engine track weapon, surgical turn-in & sharp weight balance
  lotus_exige_cup_380_2017: {
    id: 'lotus_exige_cup_380_2017',
    massKg: 1057,
    wheelCount: 4,
    wheelbaseM: 2.37,
    trackWidthM: 1.62,
    cgToFrontAxleM: 1.44,
    cgToRearAxleM: 0.93,
    centerOfMassHeightM: 0.41,
    weightDistFront: 0.39,
    yawInertiaKgM2: 1240,
    rollInertiaKgM2: 295,
    pitchInertiaKgM2: 1210,
    engineType: 'v6_tt',
    maxTorqueNm: 410,
    maxPowerKw: 280,
    idleRpm: 900,
    redlineRpm: 7200,
    torqueCurve: TORQUE_CURVES.v6_tt,
    gearRatios: [3.54, 2.13, 1.49, 1.13, 0.92, 0.76],
    reverseGearRatio: 3.16,
    finalDriveRatio: 3.78,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.89,
    shiftDelaySec: 0.085,
    flywheelInertiaKgM2: 0.14,
    turboSpoolRate: 5.8,
    engineBrakeTorqueNm: 110,
    refTopSpeedMs: 282 / 3.6,
    isOffroad4x4: false,
    isSport: true,
    isHyper: true,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 68000,
      bumpDampingNsPerM: 4300,
      reboundDampingNsPerM: 6900,
      antiRollBarNPerM: 22000,
      restLengthM: 0.25,
      maxCompressionM: 0.068,
      maxExtensionM: 0.075,
    },
    rearSuspension: {
      springRateNPerM: 92000,
      bumpDampingNsPerM: 5400,
      reboundDampingNsPerM: 8600,
      antiRollBarNPerM: 18500,
      restLengthM: 0.26,
      maxCompressionM: 0.072,
      maxExtensionM: 0.080,
    },
    tireRadiusM: 0.315,
    tireWidthM: 0.265,
    tireGripMu: 1.38,
    tirePressureBar: 2.05,
    tirePacejkaB: 12.2,
    tirePacejkaC: 1.52,
    tirePacejkaE: -0.40,
    rollingResistanceCrr: 0.014,
    wheelInertiaKgM2: 0.92,
    rearGripBias: 1.12,
    brakeTorqueFrontNm: 3400,
    brakeTorqueRearNm: 2050,
    handbrakeTorqueRearNm: 3400,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.45,
    steeringRatio: 12.2,
    steeringLimitLowRad: 34 * DEG,
    steeringLimitHighRad: 13.5 * DEG,
    steeringSpeedHalfMs: 40,
    ackermannFactor: 0.80,
    dragCoefficient: 0.37,
    frontalAreaM2: 1.72,
    downforceCoefficient: 0.56,
    downforceFrontShare: 0.38,
  },

  // 5) Aston Martin Vantage GTE 2018 — GT endurance racecar, huge slick grip, high downforce, rapid DCT
  aston_martin_vantage_gte_2018: {
    id: 'aston_martin_vantage_gte_2018',
    massKg: 1245,
    wheelCount: 4,
    wheelbaseM: 2.70,
    trackWidthM: 1.76,
    cgToFrontAxleM: 1.38,
    cgToRearAxleM: 1.32,
    centerOfMassHeightM: 0.39,
    weightDistFront: 0.49,
    yawInertiaKgM2: 1780,
    rollInertiaKgM2: 390,
    pitchInertiaKgM2: 1690,
    engineType: 'v8_fp',
    maxTorqueNm: 700,
    maxPowerKw: 400,
    idleRpm: 1000,
    redlineRpm: 7200,
    torqueCurve: TORQUE_CURVES.v8_fp,
    gearRatios: [3.12, 2.15, 1.58, 1.24, 1.02, 0.86],
    reverseGearRatio: 2.95,
    finalDriveRatio: 3.65,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.91,
    shiftDelaySec: 0.055,
    flywheelInertiaKgM2: 0.13,
    turboSpoolRate: 5.2,
    engineBrakeTorqueNm: 165,
    refTopSpeedMs: 310 / 3.6,
    isOffroad4x4: false,
    isSport: true,
    isHyper: true,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 112000,
      bumpDampingNsPerM: 6400,
      reboundDampingNsPerM: 9800,
      antiRollBarNPerM: 34000,
      restLengthM: 0.23,
      maxCompressionM: 0.058,
      maxExtensionM: 0.068,
    },
    rearSuspension: {
      springRateNPerM: 124000,
      bumpDampingNsPerM: 6900,
      reboundDampingNsPerM: 10800,
      antiRollBarNPerM: 31000,
      restLengthM: 0.24,
      maxCompressionM: 0.062,
      maxExtensionM: 0.070,
    },
    tireRadiusM: 0.34,
    tireWidthM: 0.315,
    tireGripMu: 1.48,
    tirePressureBar: 2.00,
    tirePacejkaB: 13.0,
    tirePacejkaC: 1.55,
    tirePacejkaE: -0.42,
    rollingResistanceCrr: 0.015,
    wheelInertiaKgM2: 1.05,
    rearGripBias: 1.10,
    brakeTorqueFrontNm: 4500,
    brakeTorqueRearNm: 2800,
    handbrakeTorqueRearNm: 4200,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.80,
    steeringRatio: 11.8,
    steeringLimitLowRad: 33 * DEG,
    steeringLimitHighRad: 14.0 * DEG,
    steeringSpeedHalfMs: 42,
    ackermannFactor: 0.78,
    dragCoefficient: 0.34,
    frontalAreaM2: 1.92,
    downforceCoefficient: 0.85,
    downforceFrontShare: 0.42,
  },

  // 6) Tuk-Tuk Classic — tiny 3-wheeler, high CG relative to track, lively rear swing & very tight turn radius
  tuktuk_classic: {
    id: 'tuktuk_classic',
    massKg: 340,
    wheelCount: 3,
    wheelbaseM: 2.02,
    trackWidthM: 1.24,
    cgToFrontAxleM: 1.26,
    cgToRearAxleM: 0.76,
    centerOfMassHeightM: 0.66,
    weightDistFront: 0.38,
    yawInertiaKgM2: 265,
    rollInertiaKgM2: 115,
    pitchInertiaKgM2: 245,
    engineType: 'tuktuk_2s',
    maxTorqueNm: 26,
    maxPowerKw: 18,
    idleRpm: 1100,
    redlineRpm: 7500,
    torqueCurve: TORQUE_CURVES.tuktuk_2s,
    gearRatios: [3.65, 2.18, 1.44, 1.00],
    reverseGearRatio: 3.80,
    finalDriveRatio: 4.95,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.82,
    shiftDelaySec: 0.16,
    flywheelInertiaKgM2: 0.06,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 14,
    refTopSpeedMs: 96 / 3.6,
    isOffroad4x4: false,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 11500,
      bumpDampingNsPerM: 950,
      reboundDampingNsPerM: 1450,
      antiRollBarNPerM: 0,
      restLengthM: 0.28,
      maxCompressionM: 0.09,
      maxExtensionM: 0.10,
    },
    rearSuspension: {
      springRateNPerM: 14000,
      bumpDampingNsPerM: 1100,
      reboundDampingNsPerM: 1750,
      antiRollBarNPerM: 3200,
      restLengthM: 0.28,
      maxCompressionM: 0.095,
      maxExtensionM: 0.105,
    },
    tireRadiusM: 0.26,
    tireWidthM: 0.115,
    tireGripMu: 0.96,
    tirePressureBar: 2.00,
    tirePacejkaB: 8.2,
    tirePacejkaC: 1.32,
    tirePacejkaE: -0.20,
    rollingResistanceCrr: 0.018,
    wheelInertiaKgM2: 0.28,
    rearGripBias: 1.02,
    brakeTorqueFrontNm: 680,
    brakeTorqueRearNm: 540,
    handbrakeTorqueRearNm: 900,
    brakeBiasFront: 0.54,
    brakeThermalCapacity: 0.55,
    steeringRatio: 8.5,
    steeringLimitLowRad: 44 * DEG,
    steeringLimitHighRad: 15 * DEG,
    steeringSpeedHalfMs: 22,
    ackermannFactor: 1.0,
    dragCoefficient: 0.62,
    frontalAreaM2: 1.85,
    downforceCoefficient: 0.0,
    downforceFrontShare: 0.5,
  },

  // 7) Jeep Gladiator Rubicon 2020 — tall 4x4 AWD pickup, long-travel soft off-road suspension, strong sand grip
  jeep_gladiator_2020: {
    id: 'jeep_gladiator_2020',
    massKg: 2180,
    wheelCount: 4,
    wheelbaseM: 3.49,
    trackWidthM: 1.72,
    cgToFrontAxleM: 1.61,
    cgToRearAxleM: 1.88,
    centerOfMassHeightM: 0.78,
    weightDistFront: 0.54,
    yawInertiaKgM2: 4950,
    rollInertiaKgM2: 1080,
    pitchInertiaKgM2: 4680,
    engineType: 'v6_tt',
    maxTorqueNm: 380,
    maxPowerKw: 213,
    idleRpm: 720,
    redlineRpm: 6400,
    torqueCurve: TORQUE_CURVES.v6_tt,
    gearRatios: [4.71, 3.14, 2.10, 1.67, 1.29, 1.0, 0.84, 0.67],
    reverseGearRatio: 3.30,
    finalDriveRatio: 4.10,
    drivetrain: 'AWD',
    drivetrainEfficiency: 0.83,
    shiftDelaySec: 0.14,
    flywheelInertiaKgM2: 0.30,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 140,
    refTopSpeedMs: 215 / 3.6,
    isOffroad4x4: true,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0.35,
    frontSuspension: {
      springRateNPerM: 38000,
      bumpDampingNsPerM: 3400,
      reboundDampingNsPerM: 5200,
      antiRollBarNPerM: 8500,
      restLengthM: 0.48,
      maxCompressionM: 0.17,
      maxExtensionM: 0.21,
    },
    rearSuspension: {
      springRateNPerM: 42000,
      bumpDampingNsPerM: 3600,
      reboundDampingNsPerM: 5600,
      antiRollBarNPerM: 7500,
      restLengthM: 0.49,
      maxCompressionM: 0.18,
      maxExtensionM: 0.22,
    },
    tireRadiusM: 0.41,
    tireWidthM: 0.285,
    tireGripMu: 1.06,
    tirePressureBar: 2.30,
    tirePacejkaB: 8.2,
    tirePacejkaC: 1.35,
    tirePacejkaE: -0.22,
    rollingResistanceCrr: 0.019,
    wheelInertiaKgM2: 2.45,
    rearGripBias: 1.06,
    brakeTorqueFrontNm: 4200,
    brakeTorqueRearNm: 2800,
    handbrakeTorqueRearNm: 4500,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.15,
    steeringRatio: 16.5,
    steeringLimitLowRad: 38 * DEG,
    steeringLimitHighRad: 11.5 * DEG,
    steeringSpeedHalfMs: 30,
    ackermannFactor: 0.88,
    dragCoefficient: 0.50,
    frontalAreaM2: 3.15,
    downforceCoefficient: 0.02,
    downforceFrontShare: 0.5,
  },

  ford_f150_raptor_2024: {
    id: 'ford_f150_raptor_2024',
    massKg: 2700,
    wheelCount: 4,
    wheelbaseM: 3.69,
    trackWidthM: 1.78,
    cgToFrontAxleM: 1.82,
    cgToRearAxleM: 1.87,
    centerOfMassHeightM: 0.76,
    weightDistFront: 0.56,
    yawInertiaKgM2: 6100,
    rollInertiaKgM2: 1380,
    pitchInertiaKgM2: 5900,
    // The 2024 Raptor R uses a supercharged 5.2L V8, not a twin-turbo V6.
    // Match the physics drivetrain to the catalog engine so torque delivery and RPM response agree.
    engineType: 'v8_sc',
    maxTorqueNm: 868,
    maxPowerKw: 537,
    idleRpm: 720,
    redlineRpm: 7000,
    torqueCurve: TORQUE_CURVES.v8_sc,
    gearRatios: [4.71, 3.14, 2.10, 1.67, 1.29, 1.0, 0.84, 0.67],
    reverseGearRatio: 3.30,
    finalDriveRatio: 4.10,
    drivetrain: 'AWD',
    drivetrainEfficiency: 0.83,
    shiftDelaySec: 0.14,
    flywheelInertiaKgM2: 0.30,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 140,
    refTopSpeedMs: 240 / 3.6,
    isOffroad4x4: true,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0.35,
    frontSuspension: {
      springRateNPerM: 46000,
      bumpDampingNsPerM: 4200,
      reboundDampingNsPerM: 6200,
      antiRollBarNPerM: 10500,
      restLengthM: 0.52,
      maxCompressionM: 0.20,
      maxExtensionM: 0.24,
    },
    rearSuspension: {
      springRateNPerM: 50000,
      bumpDampingNsPerM: 4400,
      reboundDampingNsPerM: 6500,
      antiRollBarNPerM: 9000,
      restLengthM: 0.53,
      maxCompressionM: 0.21,
      maxExtensionM: 0.25,
    },
    tireRadiusM: 0.43,
    tireWidthM: 0.325,
    tireGripMu: 1.10,
    tirePressureBar: 2.25,
    tirePacejkaB: 8.2,
    tirePacejkaC: 1.35,
    tirePacejkaE: -0.22,
    rollingResistanceCrr: 0.019,
    wheelInertiaKgM2: 3.05,
    rearGripBias: 1.06,
    brakeTorqueFrontNm: 5100,
    brakeTorqueRearNm: 3500,
    handbrakeTorqueRearNm: 5000,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.15,
    // Pickup steering: moderate low-speed lock, progressively reduced at road speed.
    // Ackermann keeps the inside front tire at a tighter angle during parking/slow turns.
    steeringRatio: 16.2,
    steeringLimitLowRad: 35 * DEG,
    steeringLimitHighRad: 9.5 * DEG,
    steeringSpeedHalfMs: 27,
    ackermannFactor: 0.92,
    dragCoefficient: 0.48,
    frontalAreaM2: 3.35,
    downforceCoefficient: 0.02,
    downforceFrontShare: 0.5,
  },

  // 8) Brisbane Metro Bus 25 — 14.5t electric articulated transit bus, huge inertia, instant EV torque
  brisbane_metro_bus_25: {
    id: 'brisbane_metro_bus_25',
    massKg: 14500,
    wheelCount: 6,
    wheelbaseM: 9.8,
    trackWidthM: 2.15,
    cgToFrontAxleM: 4.5,
    cgToRearAxleM: 5.3,
    centerOfMassHeightM: 1.18,
    weightDistFront: 0.42,
    yawInertiaKgM2: 185000,
    rollInertiaKgM2: 19200,
    pitchInertiaKgM2: 176000,
    engineType: 'ev_metro',
    maxTorqueNm: 3850,
    maxPowerKw: 507,
    idleRpm: 0,
    redlineRpm: 5500,
    torqueCurve: TORQUE_CURVES.ev_metro,
    gearRatios: [1.0],
    reverseGearRatio: 1.0,
    finalDriveRatio: 5.65,
    drivetrain: 'AWD',
    drivetrainEfficiency: 0.92,
    shiftDelaySec: 0,
    flywheelInertiaKgM2: 0.85,
    turboSpoolRate: 0,
    engineBrakeTorqueNm: 950,
    refTopSpeedMs: 155 / 3.6,
    isOffroad4x4: false,
    isSport: false,
    isHyper: false,
    isHeavyBus: true,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 260000,
      bumpDampingNsPerM: 19500,
      reboundDampingNsPerM: 29000,
      antiRollBarNPerM: 68000,
      restLengthM: 0.45,
      maxCompressionM: 0.14,
      maxExtensionM: 0.15,
    },
    rearSuspension: {
      springRateNPerM: 225000,
      bumpDampingNsPerM: 16500,
      reboundDampingNsPerM: 24500,
      antiRollBarNPerM: 58000,
      restLengthM: 0.45,
      maxCompressionM: 0.14,
      maxExtensionM: 0.15,
    },
    tireRadiusM: 0.48,
    tireWidthM: 0.295,
    tireGripMu: 0.92,
    tirePressureBar: 3.45,
    tirePacejkaB: 7.2,
    tirePacejkaC: 1.30,
    tirePacejkaE: -0.18,
    rollingResistanceCrr: 0.015,
    wheelInertiaKgM2: 5.4,
    rearGripBias: 1.06,
    brakeTorqueFrontNm: 15000,
    brakeTorqueRearNm: 11000,
    handbrakeTorqueRearNm: 14000,
    brakeBiasFront: 0.56,
    brakeThermalCapacity: 1.8,
    steeringRatio: 20.0,
    steeringLimitLowRad: 36 * DEG,
    steeringLimitHighRad: 9.0 * DEG,
    steeringSpeedHalfMs: 24,
    ackermannFactor: 0.85,
    dragCoefficient: 0.68,
    frontalAreaM2: 6.9,
    downforceCoefficient: 0.0,
    downforceFrontShare: 0.5,
  },

  // 9) Toyota HiAce Microbus — RWD turbo-diesel van, tall body roll, punchy low-end torque
  toyota_hiace_microbus: {
    id: 'toyota_hiace_microbus',
    massKg: 2150,
    wheelCount: 4,
    wheelbaseM: 2.75,
    trackWidthM: 1.66,
    cgToFrontAxleM: 1.32,
    cgToRearAxleM: 1.43,
    centerOfMassHeightM: 0.86,
    weightDistFront: 0.52,
    yawInertiaKgM2: 4320,
    rollInertiaKgM2: 1180,
    pitchInertiaKgM2: 4180,
    engineType: 'diesel_turbo',
    maxTorqueNm: 450,
    maxPowerKw: 130,
    idleRpm: 720,
    redlineRpm: 4600,
    torqueCurve: TORQUE_CURVES.diesel_turbo,
    gearRatios: [3.62, 2.08, 1.38, 1.0, 0.78],
    reverseGearRatio: 3.45,
    finalDriveRatio: 3.91,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.86,
    shiftDelaySec: 0.16,
    flywheelInertiaKgM2: 0.34,
    turboSpoolRate: 3.4,
    engineBrakeTorqueNm: 155,
    refTopSpeedMs: 178 / 3.6,
    isOffroad4x4: false,
    isSport: false,
    isHyper: false,
    isHeavyBus: false,
    desertGripBonus: 0,
    frontSuspension: {
      springRateNPerM: 48000,
      bumpDampingNsPerM: 3600,
      reboundDampingNsPerM: 5600,
      antiRollBarNPerM: 14000,
      restLengthM: 0.38,
      maxCompressionM: 0.12,
      maxExtensionM: 0.13,
    },
    rearSuspension: {
      springRateNPerM: 56000,
      bumpDampingNsPerM: 4100,
      reboundDampingNsPerM: 6400,
      antiRollBarNPerM: 12500,
      restLengthM: 0.39,
      maxCompressionM: 0.125,
      maxExtensionM: 0.135,
    },
    tireRadiusM: 0.365,
    tireWidthM: 0.215,
    tireGripMu: 1.02,
    tirePressureBar: 2.85,
    tirePacejkaB: 8.0,
    tirePacejkaC: 1.34,
    tirePacejkaE: -0.22,
    rollingResistanceCrr: 0.015,
    wheelInertiaKgM2: 1.48,
    rearGripBias: 1.05,
    brakeTorqueFrontNm: 3600,
    brakeTorqueRearNm: 2200,
    handbrakeTorqueRearNm: 3800,
    brakeBiasFront: 0.64,
    brakeThermalCapacity: 0.95,
    steeringRatio: 17.2,
    steeringLimitLowRad: 39 * DEG,
    steeringLimitHighRad: 11.5 * DEG,
    steeringSpeedHalfMs: 28,
    ackermannFactor: 0.90,
    dragCoefficient: 0.44,
    frontalAreaM2: 3.45,
    downforceCoefficient: 0.0,
    downforceFrontShare: 0.5,
  },
};

function buildFallbackConfig(spec: CarSpec): VehiclePhysicsConfig {
  const wb = Math.max(1.8, Math.abs(spec.wheelBaseRear - spec.wheelBaseFront));
  const track = Math.max(1.2, spec.width * 0.88);
  const mass = Math.max(320, spec.massKg);
  const isThree = spec.wheelCount === 3;
  const isBus = (spec.wheelCount ?? 4) >= 6;
  const is4x4 = Boolean(spec.isBedouin4x4);
  const isHyper = !is4x4 && !isThree && !isBus && (spec.engineType === 'v12' || spec.engineType === 'v10' || spec.engineType === 'v8_fp' || spec.maxSpeedKmh >= 290);
  const isSport = !isHyper && !is4x4 && !isThree && !isBus && spec.maxSpeedKmh >= 230;
  const wFront = is4x4 ? 0.54 : isThree ? 0.38 : isSport ? 0.48 : 0.52;
  const cgH = isHyper ? 0.42 : isSport ? 0.50 : is4x4 ? 0.76 : isBus ? 1.15 : isThree ? 0.66 : 0.58;
  const wheelCount = spec.wheelCount ?? 4;
  const springBase = (mass / wheelCount) * (isHyper ? 68 : isSport ? 42 : is4x4 ? 22 : 26);
  const powerKw = Math.max(12, spec.horsepower * 0.7457);
  const peakRpm = spec.redlineRpm * 0.70;
  const maxTorqueNm = Math.max(20, (powerKw * 9549) / Math.max(1800, peakRpm));

  return {
    id: spec.id,
    massKg: mass,
    wheelCount,
    wheelbaseM: wb,
    trackWidthM: track,
    cgToFrontAxleM: wb * (1 - wFront),
    cgToRearAxleM: wb * wFront,
    centerOfMassHeightM: cgH,
    weightDistFront: wFront,
    yawInertiaKgM2: mass * wb * wb * 0.19,
    rollInertiaKgM2: mass * track * track * 0.22,
    pitchInertiaKgM2: mass * wb * wb * 0.18,
    engineType: spec.engineType,
    maxTorqueNm,
    maxPowerKw: powerKw,
    idleRpm: spec.engineType === 'ev_metro' ? 0 : 850,
    redlineRpm: spec.redlineRpm,
    torqueCurve: TORQUE_CURVES[spec.engineType] ?? TORQUE_CURVES.v8_sc,
    gearRatios: spec.engineType === 'ev_metro'
      ? [1.0]
      : isThree
        ? [3.65, 2.18, 1.44, 1.0]
        : [3.4, 2.1, 1.46, 1.1, 0.88, 0.72],
    reverseGearRatio: 3.2,
    finalDriveRatio: isThree ? 4.9 : isBus ? 5.5 : 3.8,
    drivetrain: is4x4 || isBus ? 'AWD' : spec.brand === 'Renault' ? 'FWD' : 'RWD',
    drivetrainEfficiency: 0.87,
    shiftDelaySec: isHyper ? 0.065 : isSport ? 0.11 : 0.16,
    flywheelInertiaKgM2: Math.max(0.06, mass * 0.00014),
    turboSpoolRate: spec.engineType === 'diesel_turbo' || spec.engineType === 'v6_tt' || spec.engineType === 'v8_fp' ? 4.2 : 0,
    engineBrakeTorqueNm: maxTorqueNm * 0.22,
    refTopSpeedMs: spec.maxSpeedKmh / 3.6,
    isOffroad4x4: is4x4,
    isSport,
    isHyper,
    isHeavyBus: isBus,
    desertGripBonus: spec.desertGripBonus ?? 0,
    frontSuspension: {
      springRateNPerM: springBase,
      bumpDampingNsPerM: Math.sqrt(springBase * (mass / wheelCount)) * 0.65,
      reboundDampingNsPerM: Math.sqrt(springBase * (mass / wheelCount)) * 1.05,
      antiRollBarNPerM: isThree ? 0 : springBase * 0.32,
      restLengthM: is4x4 ? 0.46 : 0.30,
      maxCompressionM: is4x4 ? 0.16 : isSport ? 0.08 : 0.11,
      maxExtensionM: is4x4 ? 0.20 : isSport ? 0.09 : 0.12,
    },
    rearSuspension: {
      springRateNPerM: springBase * 1.1,
      bumpDampingNsPerM: Math.sqrt(springBase * 1.1 * (mass / wheelCount)) * 0.68,
      reboundDampingNsPerM: Math.sqrt(springBase * 1.1 * (mass / wheelCount)) * 1.08,
      antiRollBarNPerM: springBase * 0.28,
      restLengthM: is4x4 ? 0.48 : 0.31,
      maxCompressionM: is4x4 ? 0.17 : isSport ? 0.085 : 0.115,
      maxExtensionM: is4x4 ? 0.21 : isSport ? 0.095 : 0.125,
    },
    tireRadiusM: spec.wheelRadius,
    tireWidthM: isThree ? 0.12 : 0.245,
    tireGripMu: isHyper ? 1.38 : isSport ? 1.24 : is4x4 ? 1.06 : 1.0,
    tirePressureBar: isBus ? 3.4 : isThree ? 2.0 : isHyper ? 2.05 : 2.35,
    tirePacejkaB: isHyper ? 12.2 : isSport ? 10.2 : 8.2,
    tirePacejkaC: isHyper ? 1.5 : 1.36,
    tirePacejkaE: isHyper ? -0.38 : -0.22,
    rollingResistanceCrr: is4x4 ? 0.018 : 0.014,
    wheelInertiaKgM2: Math.max(0.28, spec.wheelRadius * spec.wheelRadius * 10.5),
    rearGripBias: 1.06,
    brakeTorqueFrontNm: mass * 2.1,
    brakeTorqueRearNm: mass * 1.25,
    handbrakeTorqueRearNm: mass * 2.3,
    brakeBiasFront: 0.62,
    brakeThermalCapacity: 1.0,
    steeringRatio: isThree ? 8.5 : isSport ? 13.0 : 16.0,
    steeringLimitLowRad: (isThree ? 44 : 37) * DEG,
    steeringLimitHighRad: (isHyper ? 13.5 : 11.5) * DEG,
    steeringSpeedHalfMs: isSport ? 36 : 30,
    ackermannFactor: 0.85,
    dragCoefficient: isHyper ? 0.34 : is4x4 ? 0.50 : isThree ? 0.62 : 0.36,
    frontalAreaM2: isBus ? 6.8 : is4x4 ? 3.1 : 2.1,
    downforceCoefficient: isHyper ? 0.62 : isSport ? 0.22 : 0.02,
    downforceFrontShare: 0.42,
  };
}

/**
 * Resolve the dedicated VehiclePhysicsConfig for a car spec and its garage upgrades.
 * Handles tuk-tuk variants (classic / taxi / detail) with distinct mass & power tuning.
 */
export function getVehiclePhysicsConfig(spec: CarSpec, upgrades?: CarUpgrades): VehiclePhysicsConfig {
  let base = PER_CAR_PHYSICS_OVERRIDES[spec.id];
  if (!base) {
    if (spec.id === 'tuktuk_taxi') {
      const c = PER_CAR_PHYSICS_OVERRIDES.tuktuk_classic;
      base = {
        ...c,
        id: spec.id,
        massKg: 360,
        maxTorqueNm: 34,
        maxPowerKw: 24,
        redlineRpm: 7800,
        refTopSpeedMs: 114 / 3.6,
        tireGripMu: 1.0,
        steeringLimitLowRad: 45 * DEG,
      };
    } else if (spec.id === 'tuktuk_detail') {
      const c = PER_CAR_PHYSICS_OVERRIDES.tuktuk_classic;
      base = {
        ...c,
        id: spec.id,
        massKg: 350,
        maxTorqueNm: 30,
        maxPowerKw: 21,
        redlineRpm: 7600,
        refTopSpeedMs: 105 / 3.6,
      };
    } else {
      base = buildFallbackConfig(spec);
    }
  }

  if (!upgrades) return base;

  const eng = upgrades.engineStage ?? 0;
  const hnd = upgrades.handlingStage ?? 0;
  const spd = upgrades.speedStage ?? 0;
  const aeroKitBonus = upgrades.aeroKit === 'wide_gt' ? 0.28 : upgrades.aeroKit === 'carbon_track' ? 0.14 : 0;
  const aeroGripBonus = upgrades.aeroKit === 'wide_gt' ? 0.10 : upgrades.aeroKit === 'carbon_track' ? 0.05 : 0;
  const turbo = upgrades.turboTier && upgrades.turboTier > 0 ? TURBO_TIERS[upgrades.turboTier] : null;
  const torqueMult = (1 + eng * 0.15) * (1 + spd * 0.05) * (turbo ? turbo.accel : 1);
  const suspMult = 1 + hnd * 0.09;
  const tunedTopMs = base.refTopSpeedMs + (eng * 18 + spd * 14 + (upgrades.aeroKit === 'wide_gt' ? 8 : upgrades.aeroKit === 'carbon_track' ? 4 : 0)) / 3.6;

  return {
    ...base,
    maxTorqueNm: base.maxTorqueNm * torqueMult,
    maxPowerKw: base.maxPowerKw * torqueMult,
    redlineRpm: base.redlineRpm + eng * 250,
    refTopSpeedMs: turbo ? Math.max(tunedTopMs, turbo.kmh / 3.6) : tunedTopMs,
    turboSpoolRate: turbo ? Math.max(base.turboSpoolRate, 5.5) : base.turboSpoolRate,
    tireGripMu: base.tireGripMu * (1 + hnd * 0.05 + aeroGripBonus),
    downforceCoefficient: base.downforceCoefficient + aeroKitBonus,
    brakeTorqueFrontNm: base.brakeTorqueFrontNm * (1 + hnd * 0.09),
    brakeTorqueRearNm: base.brakeTorqueRearNm * (1 + hnd * 0.09),
    frontSuspension: {
      ...base.frontSuspension,
      springRateNPerM: base.frontSuspension.springRateNPerM * suspMult,
      bumpDampingNsPerM: base.frontSuspension.bumpDampingNsPerM * Math.sqrt(suspMult),
      reboundDampingNsPerM: base.frontSuspension.reboundDampingNsPerM * Math.sqrt(suspMult),
      antiRollBarNPerM: base.frontSuspension.antiRollBarNPerM * suspMult,
    },
    rearSuspension: {
      ...base.rearSuspension,
      springRateNPerM: base.rearSuspension.springRateNPerM * suspMult,
      bumpDampingNsPerM: base.rearSuspension.bumpDampingNsPerM * Math.sqrt(suspMult),
      reboundDampingNsPerM: base.rearSuspension.reboundDampingNsPerM * Math.sqrt(suspMult),
      antiRollBarNPerM: base.rearSuspension.antiRollBarNPerM * suspMult,
    },
  };
}
