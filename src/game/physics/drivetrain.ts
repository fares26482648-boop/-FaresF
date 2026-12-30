import type { TorqueCurvePoint, VehiclePhysicsConfig } from './vehicleSpecs';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Linearly interpolates a vehicle's real engine torque curve at rpmFrac in [0, 1].
 */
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

export interface DrivetrainState {
  /** Current gear: -1 = Reverse, 0 = Neutral, 1..N = Forward gear */
  gear: number;
  /** Engine speed (RPM) */
  rpm: number;
  /** Remaining gear-shift torque cut time (seconds) */
  shiftTimerSec: number;
  /** Pending target gear while shift cut is active */
  pendingGear: number;
  /** Turbo boost build-up (0..1) */
  turboBoost: number;
  /** Engine operating temperature (0.2 cold .. 0.65 optimal .. 1.0 hot) */
  engineTemp: number;
  /** Smoothed throttle opening (0..1) */
  throttle: number;
  /** Rev limiter active flag */
  revLimiterActive: boolean;
  /** Current output torque at engine flywheel (Nm) */
  engineTorqueNm: number;
  /** Recent upshift/downshift event flag for audio/effects */
  lastShiftDir: -1 | 0 | 1;
  /** Downshift rev-match blip timer */
  downshiftBlip: number;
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
  };
}

export function getActiveGearRatio(config: VehiclePhysicsConfig, gear: number): number {
  if (gear === 0) return 0;
  if (gear < 0) return -config.reverseGearRatio;
  const idx = clamp(gear - 1, 0, config.gearRatios.length - 1);
  return config.gearRatios[idx];
}

export function requestShiftUp(dtState: DrivetrainState, config: VehiclePhysicsConfig): boolean {
  if (dtState.shiftTimerSec > 0) return false;
  if (dtState.gear >= config.gearRatios.length) return false;
  const nextGear = dtState.gear < 0 ? 0 : dtState.gear === 0 ? 1 : dtState.gear + 1;
  dtState.pendingGear = nextGear;
  dtState.shiftTimerSec = Math.max(0, config.shiftDelaySec);
  if (dtState.shiftTimerSec <= 0.001) {
    dtState.gear = nextGear;
    dtState.lastShiftDir = 1;
  }
  return true;
}

export function requestShiftDown(dtState: DrivetrainState, config: VehiclePhysicsConfig, vehicleForwardMs: number): boolean {
  if (dtState.shiftTimerSec > 0) return false;
  if (dtState.gear <= -1) return false;
  // Prevent shifting into reverse while moving fast forward
  if (dtState.gear === 1 && vehicleForwardMs > 3.5) return false;
  if (dtState.gear === 0 && vehicleForwardMs > 3.5) return false;
  const nextGear = dtState.gear - 1;
  // Avoid money-shifting beyond redline in manual mode
  if (nextGear >= 1) {
    const targetRatio = config.gearRatios[nextGear - 1] * config.finalDriveRatio;
    const estWheelOmega = Math.max(0, vehicleForwardMs) / Math.max(0.15, config.tireRadiusM);
    const estRpm = (estWheelOmega * targetRatio * 60) / (Math.PI * 2);
    if (estRpm > config.redlineRpm * 1.12) return false;
  }
  dtState.pendingGear = nextGear;
  dtState.shiftTimerSec = Math.max(0, config.shiftDelaySec * 0.85);
  dtState.downshiftBlip = 1.0;
  if (dtState.shiftTimerSec <= 0.001) {
    dtState.gear = nextGear;
    dtState.lastShiftDir = -1;
  }
  return true;
}

export interface DrivetrainStepResult {
  /** Total torque delivered to the driven wheels (Nm, signed with forward motion) */
  totalWheelTorqueNm: number;
  /** Applied engine braking torque at driven wheels (Nm, opposes wheel spin) */
  engineBrakeWheelTorqueNm: number;
  /** Active total ratio (gear * finalDrive) */
  totalRatio: number;
  /** Whether torque is currently cut for a gear shift */
  inShiftCut: boolean;
}

/**
 * Updates engine RPM, torque curve, turbo spool, gearbox shifting, and returns wheel torque.
 */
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

  // Smooth progressive throttle actuator (EV instant, petrol/diesel mechanical response)
  const thRate = throttleInput > st.throttle ? (config.engineType === 'ev_metro' ? 28 : 14.5) : 13.0;
  st.throttle += (clamp(throttleInput, 0, 1) - st.throttle) * (1 - Math.exp(-thRate * dt));

  // Turbo spool dynamics (builds with throttle & RPM, vents off-throttle)
  if (config.turboSpoolRate > 0) {
    const rpmSpool = clamp((st.rpm - config.idleRpm) / Math.max(1000, config.redlineRpm * 0.38 - config.idleRpm), 0, 1);
    const boostTarget = st.throttle * (0.28 + 0.72 * rpmSpool) * (st.shiftTimerSec > 0 ? 0.35 : 1.0);
    const rate = boostTarget > st.turboBoost ? config.turboSpoolRate : config.turboSpoolRate * 1.9;
    st.turboBoost += (boostTarget - st.turboBoost) * (1 - Math.exp(-rate * dt));
  } else {
    st.turboBoost = 0;
  }

  // Handle active shift delay (torque cut)
  if (st.shiftTimerSec > 0) {
    st.shiftTimerSec = Math.max(0, st.shiftTimerSec - dt);
    if (st.shiftTimerSec <= 0) {
      const prev = st.gear;
      st.gear = st.pendingGear;
      st.lastShiftDir = st.gear > prev ? 1 : st.gear < prev ? -1 : 0;
    }
  } else if (!manualMode) {
    // Automatic transmission shifting based on actual wheel speed, RPM, load & slope
    if (config.gearRatios.length === 1) {
      // Single-speed EV: auto switch between D(1) and R(-1)
      if (brakeInput && forwardSpeedMs < 0.45 && throttleInput < 0.05) {
        st.gear = -1;
      } else if (throttleInput > 0.05 && forwardSpeedMs > -0.45 && st.gear < 1) {
        st.gear = 1;
      }
    } else if (st.gear === -1) {
      if (throttleInput > 0.1 && forwardSpeedMs > -0.6) {
        st.pendingGear = 1;
        st.shiftTimerSec = config.shiftDelaySec;
      }
    } else {
      if (st.gear < 1) st.gear = 1;
      if (brakeInput && throttleInput < 0.05 && forwardSpeedMs < 0.25 && st.gear === 1) {
        // Stay ready for reverse once stopped
        st.gear = -1;
      } else {
        const gearCount = config.gearRatios.length;
        const rpmSpan = Math.max(1200, config.redlineRpm - config.idleRpm);
        const curRpmFrac = (st.rpm - config.idleRpm) / rpmSpan;
        const uphillHold = Math.max(0, sinSlopePitch) * 0.10;
        const upshiftAt = Math.min(0.97, (throttleInput > 0.55 ? 0.90 : 0.62) + uphillHold);
        if (st.gear < gearCount && curRpmFrac > upshiftAt && forwardSpeedMs > 2.0) {
          st.pendingGear = st.gear + 1;
          st.shiftTimerSec = config.shiftDelaySec;
        } else if (st.gear > 1) {
          const lowerRatio = config.gearRatios[st.gear - 2] * config.finalDriveRatio;
          const lowerRpm = (Math.abs(drivenAvgOmega) * lowerRatio * 60) / (Math.PI * 2);
          const lowerFrac = (lowerRpm - config.idleRpm) / rpmSpan;
          const kickdownThresh = throttleInput > 0.72 ? 0.78 : 0.52;
          if (lowerFrac < kickdownThresh && curRpmFrac < (throttleInput > 0.72 ? 0.58 : 0.36 + uphillHold)) {
            st.pendingGear = st.gear - 1;
            st.shiftTimerSec = config.shiftDelaySec * 0.8;
            st.downshiftBlip = 0.85;
          }
        }
      }
    }
  }

  const gearRatio = getActiveGearRatio(config, st.gear);
  const totalRatio = gearRatio * config.finalDriveRatio;
  const inShiftCut = st.shiftTimerSec > 0;

  // Couple engine RPM directly to driven wheel speed through the active gear ratio & final drive
  const absRatio = Math.abs(totalRatio);
  const wheelRpm = absRatio > 0.01 ? (Math.abs(drivenAvgOmega) * absRatio * 60) / (Math.PI * 2) : config.idleRpm;
  const clutchSlipFloor =
    config.engineType === 'ev_metro'
      ? 0
      : config.idleRpm + st.throttle * Math.min(1800, (config.redlineRpm - config.idleRpm) * 0.24);
  const rawTargetRpm =
    st.gear === 0
      ? config.idleRpm + st.throttle * (config.redlineRpm - config.idleRpm) * 0.85
      : Math.max(clutchSlipFloor, wheelRpm) + st.downshiftBlip * 950;
  const clampedRpm = clamp(rawTargetRpm, config.idleRpm, config.redlineRpm * 1.03);
  const rpmFollow = st.gear === 0 ? 10 : st.throttle > 0.1 ? 14 : 9;
  st.rpm += (clampedRpm - st.rpm) * (1 - Math.exp(-rpmFollow * dt));

  const rpmSpan = Math.max(1000, config.redlineRpm - config.idleRpm);
  const rpmFrac = clamp((st.rpm - config.idleRpm) / rpmSpan, 0, 1);

  // Soft electronic rev-limiter cut
  st.revLimiterActive = !nitroActive && speedBoostMult <= 1.01 && rpmFrac > 0.965;
  const limiterMult = st.revLimiterActive ? clamp(1 - (rpmFrac - 0.965) / 0.04, 0.08, 1.0) : 1.0;

  // Engine temperature slowly stabilizes toward 0.62, slightly higher under sustained boost/load
  const tempTarget = 0.56 + st.throttle * 0.18 + (nitroActive ? 0.14 : 0);
  st.engineTemp += (tempTarget - st.engineTemp) * (1 - Math.exp(-dt * 0.08));
  // Slight thermal power loss if engine is cold or overheating
  const tempPowerMult = st.engineTemp > 0.88 ? clamp(1 - (st.engineTemp - 0.88) * 0.55, 0.88, 1.0) : 1.0;

  // Real torque curve lookup * turbo boost factor * damage degradation * shift cut * rev limiter
  const curveVal = sampleVehicleTorqueCurve(config.torqueCurve, rpmFrac);
  const turboMult = config.turboSpoolRate > 0 ? 0.82 + 0.18 * st.turboBoost : 1.0;
  const damageMult = clamp(0.45 + 0.55 * engineHealthFrac, 0.45, 1.0);
  const shiftMult = inShiftCut ? 0.12 : 1.0;
  const boostFactor = nitroActive ? nitroMult : 1.0;

  const isReversing = st.gear < 0;
  const driveInput = isReversing ? (brakeInput ? 1.0 : 0.0) : st.throttle;
  const rawEngineTorque =
    config.maxTorqueNm * curveVal * turboMult * damageMult * tempPowerMult * limiterMult * shiftMult * driveInput * boostFactor * speedBoostMult;

  st.engineTorqueNm = rawEngineTorque;

  // Torque delivered to driven wheels through gearbox, final drive & drivetrain efficiency
  out.totalWheelTorqueNm = rawEngineTorque * totalRatio * config.drivetrainEfficiency;
  out.totalRatio = totalRatio;
  out.inShiftCut = inShiftCut;

  // Engine braking opposes wheel rotation when throttle is off and car is in gear
  if (st.gear !== 0 && driveInput < 0.06 && !inShiftCut) {
    const ebScale = 0.30 + 0.70 * rpmFrac;
    out.engineBrakeWheelTorqueNm = config.engineBrakeTorqueNm * ebScale * Math.abs(totalRatio) * config.drivetrainEfficiency;
  } else {
    out.engineBrakeWheelTorqueNm = 0;
  }
}
