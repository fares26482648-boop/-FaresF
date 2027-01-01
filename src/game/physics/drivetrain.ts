import type { TorqueCurvePoint, VehiclePhysicsConfig } from './vehicleSpecs';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const RAD_S_PER_RPM = (Math.PI * 2) / 60;
/** Time for the clutch to take up torque again after a shift (s) */
const CLUTCH_ENGAGE_SEC = 0.22;
/** Minimum time between two automatic shifts, prevents gear hunting (s) */
const SHIFT_COOLDOWN_SEC = 0.7;
/** Reverse is geared for manoeuvring only (m/s) */
const MAX_REVERSE_MS = 8.5;

/** Linearly interpolates the engine torque curve at rpmFrac in [0, 1]. */
export function sampleVehicleTorqueCurve(curve: readonly TorqueCurvePoint[], rpmFrac: number): number {
  const r = clamp(rpmFrac, 0, 1);
  if (curve.length === 0) return 0.7;
  if (r <= curve[0].rpmFrac) return curve[0].torqueFactor;
  for (let i = 1; i < curve.length; i++) {
    const prev = curve[i - 1];
    const curr = curve[i];
    if (r <= curr.rpmFrac) {
      const span = Math.max(1e-5, curr.rpmFrac - prev.rpmFrac);
      const t = (r - prev.rpmFrac) / span;
      return prev.torqueFactor + (curr.torqueFactor - prev.torqueFactor) * t;
    }
  }
  return curve[curve.length - 1].torqueFactor;
}

/** Full-throttle engine torque at a given RPM, limited by both the torque curve and rated power. */
function engineTorqueAt(config: VehiclePhysicsConfig, rpm: number): number {
  const span = Math.max(1000, config.redlineRpm - config.idleRpm);
  const byCurve = config.maxTorqueNm * sampleVehicleTorqueCurve(config.torqueCurve, (rpm - config.idleRpm) / span);
  const byPower = (config.maxPowerKw * 1000) / Math.max(1, rpm * RAD_S_PER_RPM);
  return Math.min(byCurve, byPower);
}

export interface DrivetrainState {
  /** -1 = Reverse, 0 = Neutral, 1..N = forward gear */
  gear: number;
  rpm: number;
  shiftTimerSec: number;
  pendingGear: number;
  turboBoost: number;
  /** 0.2 cold .. 0.65 optimal .. 1.0 hot */
  engineTemp: number;
  throttle: number;
  revLimiterActive: boolean;
  engineTorqueNm: number;
  lastShiftDir: -1 | 0 | 1;
  downshiftBlip: number;
  /** 0 = clutch just released after a shift, 1 = fully engaged */
  clutchEngage: number;
  shiftCooldownSec: number;
  /** Set once the brake is released at a standstill; the next press selects reverse */
  reverseArmed: boolean;
}

export function createDrivetrainState(config: VehiclePhysicsConfig): DrivetrainState {
  return {
    gear: 1,
    rpm: config.idleRpm,
    shiftTimerSec: 0,
    pendingGear: 1,
    turboBoost: 0,
    engineTemp: 0.55,
    throttle: 0,
    revLimiterActive: false,
    engineTorqueNm: 0,
    lastShiftDir: 0,
    downshiftBlip: 0,
    clutchEngage: 1,
    shiftCooldownSec: 0,
    reverseArmed: false,
  };
}

export function getActiveGearRatio(config: VehiclePhysicsConfig, gear: number): number {
  if (gear === 0) return 0;
  if (gear < 0) return -config.reverseGearRatio;
  const idx = clamp(gear - 1, 0, config.gearRatios.length - 1);
  return config.gearRatios[idx];
}

function startShift(st: DrivetrainState, gear: number, delaySec: number): void {
  const prev = st.gear;
  st.pendingGear = gear;
  st.shiftTimerSec = Math.max(0, delaySec);
  st.shiftCooldownSec = SHIFT_COOLDOWN_SEC;
  if (st.shiftTimerSec <= 0.001) {
    st.shiftTimerSec = 0;
    st.gear = gear;
    st.lastShiftDir = gear > prev ? 1 : -1;
  }
}

export function requestShiftUp(dtState: DrivetrainState, config: VehiclePhysicsConfig): boolean {
  if (dtState.shiftTimerSec > 0) return false;
  if (dtState.gear >= config.gearRatios.length) return false;
  const nextGear = dtState.gear < 0 ? 0 : dtState.gear + 1;
  startShift(dtState, nextGear, config.shiftDelaySec);
  return true;
}

export function requestShiftDown(dtState: DrivetrainState, config: VehiclePhysicsConfig, vehicleForwardMs: number): boolean {
  if (dtState.shiftTimerSec > 0) return false;
  if (dtState.gear <= -1) return false;
  if (dtState.gear <= 1 && vehicleForwardMs > 3.5) return false;
  const nextGear = dtState.gear - 1;
  // Block money-shifts that would over-rev the engine
  if (nextGear >= 1) {
    const ratio = config.gearRatios[nextGear - 1] * config.finalDriveRatio;
    const estRpm = (Math.max(0, vehicleForwardMs) / Math.max(0.15, config.tireRadiusM)) * ratio / RAD_S_PER_RPM;
    if (estRpm > config.redlineRpm * 1.08) return false;
  }
  dtState.downshiftBlip = 1.0;
  startShift(dtState, nextGear, config.shiftDelaySec * 0.85);
  return true;
}

export interface DrivetrainStepResult {
  totalWheelTorqueNm: number;
  engineBrakeWheelTorqueNm: number;
  totalRatio: number;
  inShiftCut: boolean;
}

/** Automatic gearbox: decides from ROAD speed, so wheelspin cannot trick it into shifting. */
function autoShift(
  st: DrivetrainState,
  config: VehiclePhysicsConfig,
  forwardSpeedMs: number,
  throttle: number,
  braking: boolean,
  sinSlopePitch: number
): void {
  const count = config.gearRatios.length;
  if (count < 2 || st.shiftCooldownSec > 0) return;

  const span = Math.max(1200, config.redlineRpm - config.idleRpm);
  const shaft = Math.max(0, forwardSpeedMs) / Math.max(0.15, config.tireRadiusM) / RAD_S_PER_RPM;
  const rpmIn = (gear: number) => shaft * config.gearRatios[gear - 1] * config.finalDriveRatio;
  const frac = (rpm: number) => (rpm - config.idleRpm) / span;

  const demand = throttle * throttle;
  const uphill = Math.max(0, sinSlopePitch) * 0.6;
  // Gentle driving shifts early, full throttle holds to the top of the rev range
  const upshiftAt = Math.min(0.94, 0.3 + 0.64 * demand + uphill);
  const current = frac(rpmIn(st.gear));

  if (st.gear < count && forwardSpeedMs > 2) {
    let up = current > upshiftAt;
    // At full throttle also shift once the next gear would push harder
    if (!up && throttle > 0.9 && current > 0.7) {
      const nowNm = engineTorqueAt(config, rpmIn(st.gear)) * config.gearRatios[st.gear - 1];
      const nextNm = engineTorqueAt(config, rpmIn(st.gear + 1)) * config.gearRatios[st.gear];
      up = nextNm > nowNm;
    }
    // Do not upshift into a gear that would immediately bog down
    if (up && !braking && frac(rpmIn(st.gear + 1)) > 0.08) {
      startShift(st, st.gear + 1, config.shiftDelaySec);
      return;
    }
  }

  if (st.gear > 1) {
    const lower = frac(rpmIn(st.gear - 1));
    const downshiftAt = braking ? 0.28 : 0.14 + 0.5 * demand + uphill;
    // Never downshift into a state that would upshift again straight away (gear hunting)
    const ceiling = braking ? 0.65 : upshiftAt - 0.06;
    const pullNow = engineTorqueAt(config, rpmIn(st.gear)) * config.gearRatios[st.gear - 1];
    const pullLower = engineTorqueAt(config, rpmIn(st.gear - 1)) * config.gearRatios[st.gear - 2];
    const worthIt = braking || throttle < 0.6 || pullLower > pullNow * 1.08;
    if (current < downshiftAt && lower < ceiling && worthIt) {
      st.downshiftBlip = 0.85;
      startShift(st, st.gear - 1, config.shiftDelaySec * 0.8);
    }
  }
}

export function stepDrivetrain(
  st: DrivetrainState,
  config: VehiclePhysicsConfig,
  drivenAvgOmega: number,
  forwardSpeedMs: number,
  throttleInput: number,
  brakeInput: boolean,
  manualMode: boolean,
  engineHealthFrac: number,
  nitroActive: boolean,
  nitroMult: number,
  speedBoostMult: number,
  sinSlopePitch: number,
  dt: number,
  out: DrivetrainStepResult
): void {
  st.lastShiftDir = 0;
  st.downshiftBlip = Math.max(0, st.downshiftBlip - dt * 3.4);
  st.shiftCooldownSec = Math.max(0, st.shiftCooldownSec - dt);
  const isEv = config.engineType === 'ev_metro';

  // Throttle body response (pedal travel is already handled by the vehicle solver)
  const pedal = clamp(throttleInput, 0, 1);
  st.throttle += (pedal - st.throttle) * (1 - Math.exp(-(isEv ? 30 : 18) * dt));

  // Finish a running shift
  if (st.shiftTimerSec > 0) {
    st.shiftTimerSec = Math.max(0, st.shiftTimerSec - dt);
    if (st.shiftTimerSec <= 0) {
      const prev = st.gear;
      st.gear = st.pendingGear;
      st.lastShiftDir = st.gear > prev ? 1 : st.gear < prev ? -1 : 0;
      st.clutchEngage = 0;
    }
  } else if (!manualMode) {
    // Reverse needs a fresh press of the brake, so holding the brake simply keeps the car stopped
    const stopped = Math.abs(forwardSpeedMs) < 0.4;
    if (!stopped) st.reverseArmed = false;
    else if (!brakeInput) st.reverseArmed = true;

    if (st.gear === -1) {
      if (pedal > 0.1 && forwardSpeedMs > -0.6) startShift(st, 1, config.shiftDelaySec);
    } else {
      if (st.gear < 1) st.gear = 1;
      if (brakeInput && pedal < 0.05 && stopped && st.reverseArmed) {
        st.reverseArmed = false;
        st.gear = -1;
      } else if (stopped && st.gear > 1) {
        st.gear = 1;
      } else {
        autoShift(st, config, forwardSpeedMs, pedal, brakeInput, sinSlopePitch);
      }
    }
  }

  const inShiftCut = st.shiftTimerSec > 0;
  if (!inShiftCut) st.clutchEngage = Math.min(1, st.clutchEngage + dt / CLUTCH_ENGAGE_SEC);

  const totalRatio = getActiveGearRatio(config, st.gear) * config.finalDriveRatio;
  const absRatio = Math.abs(totalRatio);
  const wheelRpm = (Math.abs(drivenAvgOmega) * absRatio) / RAD_S_PER_RPM;

  const isReversing = st.gear < 0;
  let driveInput = isReversing ? (brakeInput ? 0.6 : 0) : st.throttle;
  if (isReversing) driveInput *= clamp((MAX_REVERSE_MS + forwardSpeedMs) / 2, 0, 1);

  // Engine speed: follows the wheels, with clutch / converter slip when pulling away
  const launchRpm = isEv ? 0 : config.idleRpm + driveInput * Math.min(2200, (config.redlineRpm - config.idleRpm) * 0.35);
  const targetRpm =
    st.gear === 0
      ? config.idleRpm + st.throttle * (config.redlineRpm - config.idleRpm)
      : Math.max(launchRpm, wheelRpm) + st.downshiftBlip * 700;
  const follow = st.gear === 0 ? 7 : 16;
  st.rpm += (clamp(targetRpm, config.idleRpm, config.redlineRpm * 1.03) - st.rpm) * (1 - Math.exp(-follow * dt));

  const span = Math.max(1000, config.redlineRpm - config.idleRpm);
  const rpmFrac = clamp((st.rpm - config.idleRpm) / span, 0, 1);

  // Turbo lag: boost needs both exhaust flow (rpm) and load (throttle)
  if (config.turboSpoolRate > 0) {
    const flow = clamp(rpmFrac / 0.3, 0, 1);
    const boostTarget = driveInput * (0.2 + 0.8 * flow) * (inShiftCut ? 0.5 : 1);
    const rate = boostTarget > st.turboBoost ? config.turboSpoolRate * 0.6 : config.turboSpoolRate * 1.9;
    st.turboBoost += (boostTarget - st.turboBoost) * (1 - Math.exp(-rate * dt));
  } else {
    st.turboBoost = 0;
  }

  // Rev limiter (also covers wheels spinning faster than the redline allows)
  const boosted = nitroActive || speedBoostMult > 1.01;
  const limit = config.redlineRpm * (boosted ? 1.08 : 1.0);
  st.revLimiterActive = Math.max(st.rpm, wheelRpm) > limit - 60;
  const limiterMult = clamp((limit + 60 - wheelRpm) / 120, 0, 1);

  const tempTarget = 0.56 + st.throttle * 0.18 + (nitroActive ? 0.14 : 0);
  st.engineTemp += (tempTarget - st.engineTemp) * (1 - Math.exp(-dt * 0.08));
  const tempMult = st.engineTemp > 0.88 ? clamp(1 - (st.engineTemp - 0.88) * 0.55, 0.88, 1) : 1;

  const turboMult = config.turboSpoolRate > 0 ? 0.68 + 0.32 * st.turboBoost : 1;
  const damageMult = clamp(0.45 + 0.55 * engineHealthFrac, 0.45, 1);
  const clutchMult = inShiftCut ? 0 : 0.3 + 0.7 * st.clutchEngage;

  st.engineTorqueNm =
    st.gear === 0
      ? 0
      : engineTorqueAt(config, st.rpm) * driveInput * turboMult * damageMult * tempMult * limiterMult * clutchMult *
        (nitroActive ? nitroMult : 1) * speedBoostMult;

  out.totalWheelTorqueNm = st.engineTorqueNm * totalRatio * config.drivetrainEfficiency;
  out.totalRatio = totalRatio;
  out.inShiftCut = inShiftCut;

  // Engine braking off throttle. The clutch opens near idle, so it fades out as the car stops.
  if (st.gear !== 0 && driveInput < 0.06 && !inShiftCut) {
    const clutchClosed = isEv
      ? clamp((Math.abs(forwardSpeedMs) - 1) / 3, 0, 1)
      : clamp((wheelRpm - config.idleRpm * 0.8) / Math.max(200, config.idleRpm * 0.6), 0, 1);
    out.engineBrakeWheelTorqueNm =
      config.engineBrakeTorqueNm * (0.3 + 0.7 * rpmFrac) * absRatio * clutchClosed * st.clutchEngage;
  } else {
    out.engineBrakeWheelTorqueNm = 0;
  }
}
