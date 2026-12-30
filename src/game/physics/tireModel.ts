/**
 * Nonlinear combined-slip Pacejka Magic Formula tire model with friction ellipse.
 * Zero-GC: callers pass a pre-allocated output object.
 */

export type SurfaceType = 'asphalt' | 'wet' | 'curb' | 'gravel' | 'sand';

export interface TireInput {
  /** Longitudinal speed of tire contact patch in tire's heading frame (m/s) */
  vxTire: number;
  /** Lateral speed of tire contact patch in tire's heading frame (m/s) */
  vyTire: number;
  /** Tire angular velocity (rad/s) */
  omega: number;
  /** Loaded tire radius (m) */
  radiusM: number;
  /** Vertical normal load Fz on this tire (N) */
  normalLoadN: number;
  /** Reference nominal static wheel load for load sensitivity (N) */
  refLoadN: number;
  /** Base dry-asphalt peak mu of this compound */
  compoundMu: number;
  /** Surface friction multiplier relative to dry asphalt (e.g. 1.0 dry, 0.72 wet, 0.58 sand) */
  surfaceMuScale: number;
  /** Tire core temperature normalized (0.18 cold .. 0.65 optimal .. 1.0 overheating) */
  tireTemp: number;
  /** Actual tire pressure (bar) */
  pressureBar: number;
  /** Optimal tire pressure (bar) */
  optimalPressureBar: number;
  /** Pacejka B/C/E base parameters */
  pacejkaB: number;
  pacejkaC: number;
  pacejkaE: number;
  /** Surface category for curve shaping */
  surface: SurfaceType;
  /** Rear/front balance bias multiplier */
  gripBias: number;
  /** Wetness 0..1 for subtle high-speed aquaplaning */
  wetness: number;
  /** Whether AWD off-road tires are fitted */
  isOffroadTire: boolean;
}

export interface TireOutput {
  /** Longitudinal tire force in tire heading frame (+forward, N) */
  fx: number;
  /** Lateral tire force in tire heading frame (+right, opposes +vyTire, N) */
  fy: number;
  /** Longitudinal slip ratio kappa (unitless, clamped) */
  slipRatio: number;
  /** Lateral slip angle alpha in radians */
  slipAngleRad: number;
  /** Peak combined force capacity mu*Fz (N) */
  peakForceN: number;
  /** Effective friction coefficient used */
  muEffective: number;
  /** Combined slip utilization (0 = free, 1+ = sliding past peak) */
  utilization: number;
  /** Heating power proportional to slip work (normalized rate) */
  slipHeatRate: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Evaluates a single Pacejka Magic Formula curve:
 * D * sin(C * atan(B*x - E*(B*x - atan(B*x))))
 */
function pacejka(x: number, b: number, c: number, e: number): number {
  const bx = b * x;
  return Math.sin(c * Math.atan(bx - e * (bx - Math.atan(bx))));
}

/**
 * Computes longitudinal & lateral tire forces using Pacejka Magic Formula + friction ellipse.
 * Guarantees smooth progressive grip buildup, peak, and gradual post-peak falloff (never infinite or sudden ice).
 */
export function computeTireForces(input: TireInput, out: TireOutput): void {
  const fz = input.normalLoadN;
  if (fz <= 1.0) {
    out.fx = 0;
    out.fy = 0;
    out.slipRatio = 0;
    out.slipAngleRad = 0;
    out.peakForceN = 0;
    out.muEffective = 0;
    out.utilization = 0;
    out.slipHeatRate = 0;
    return;
  }

  // 1) Load sensitivity: higher vertical load slightly lowers peak friction efficiency
  const loadRatio = clamp(fz / Math.max(100, input.refLoadN), 0.2, 2.4);
  const loadSens = Math.pow(loadRatio, -0.08);

  // 2) Temperature grip window (optimal around 0.62, cold/overheated lose modest grip)
  const tempDiff = input.tireTemp - 0.62;
  const tempGrip = 0.90 + 0.14 * Math.exp(-(tempDiff * tempDiff) / (0.38 * 0.38));

  // 3) Tire pressure effect (asphalt prefers optimal pressure; sand likes slightly softer pressure)
  const pDev = (input.pressureBar - input.optimalPressureBar) / Math.max(0.5, input.optimalPressureBar);
  const isLoose = input.surface === 'sand' || input.surface === 'gravel';
  const pressureGrip = isLoose
    ? clamp(1.0 + Math.max(0, -pDev) * 0.26 - Math.max(0, pDev) * 0.15, 0.88, 1.12)
    : clamp(1.02 - pDev * pDev * 0.38, 0.86, 1.03);
  const pressureStiff = clamp(1.0 + pDev * 0.30, 0.84, 1.16);

  // 4) Mild high-speed aquaplaning on wet asphalt
  const speedAbs = Math.hypot(input.vxTire, input.vyTire);
  const aquaLoss =
    input.surface === 'wet' && input.wetness > 0.12 && speedAbs > 28
      ? Math.min(input.isOffroadTire ? 0.08 : 0.14, ((speedAbs - 28) / 68) * input.wetness * (input.isOffroadTire ? 0.10 : 0.18))
      : 0;

  const muEff = Math.max(
    0.25,
    input.compoundMu * input.surfaceMuScale * input.gripBias * loadSens * tempGrip * pressureGrip * (1 - aquaLoss)
  );
  const peakN = muEff * fz;

  // 5) Longitudinal slip ratio kappa = (omega * R - vx) / max(|vx|, |omega*R|, vMin)
  // Using stabilized denominator prevents NaN or explosion at standstill / launch.
  const vWheel = input.omega * input.radiusM;
  const vLongDenom = Math.max(2.2, Math.abs(input.vxTire), Math.abs(vWheel) * 0.65);
  const kappaRaw = (vWheel - input.vxTire) / vLongDenom;
  const kappa = clamp(kappaRaw, -2.0, 2.0);

  // 6) Lateral slip angle alpha = atan2(vy, max(|vx|, vMin))
  const vLatDenom = Math.max(2.0, Math.abs(input.vxTire));
  const alpha = Math.atan2(input.vyTire, vLatDenom);

  // 7) Surface-shaped Pacejka curves (loose surfaces have broader, softer slip peaks)
  const bLong = (isLoose ? input.pacejkaB * 0.68 : input.surface === 'wet' ? input.pacejkaB * 0.86 : input.pacejkaB) * 1.15 * pressureStiff;
  const cLong = isLoose ? 1.38 : 1.56;
  const eLong = isLoose ? -0.45 : input.pacejkaE;

  const bLat = (isLoose ? input.pacejkaB * 0.62 : input.surface === 'wet' ? input.pacejkaB * 0.84 : input.pacejkaB) * pressureStiff;
  const cLat = isLoose ? 1.28 : input.pacejkaC;
  const eLat = isLoose ? -0.40 : input.pacejkaE;

  const nx = pacejka(kappa, bLong, cLong, eLong);
  // Lateral restoring force opposes +vyTire
  const ny = -pacejka(alpha, bLat, cLat, eLat);

  // 8) Combined-slip friction ellipse:
  // Braking/accelerating consumes grip budget from cornering (and vice versa).
  const peakKappa = isLoose ? 0.24 : 0.14;
  const peakAlpha = isLoose ? 0.26 : 0.14;
  const normK = kappa / peakKappa;
  const normA = alpha / peakAlpha;
  const combinedMag = Math.hypot(normK, normA);

  let fx: number;
  let fy: number;
  if (combinedMag > 1e-4) {
    // Pure combined Magic Formula envelope scaled by elliptical direction
    const combinedCurve = Math.abs(pacejka(combinedMag * peakAlpha, bLat, cLat, eLat));
    const maxLongShare = 1.0;
    const maxLatShare = 1.0;
    const weightX = Math.abs(normK) / combinedMag;
    const weightY = Math.abs(normA) / combinedMag;
    // Smooth blend between individual Pacejka forces (small slip) and friction-ellipse limited vector (high slip)
    const rawFx = nx * peakN * maxLongShare;
    const rawFy = ny * peakN * maxLatShare;
    const rawLen = Math.hypot(rawFx, rawFy);
    const ellCap = peakN * clamp(Math.max(combinedCurve, 0.72), 0.72, 1.02);
    if (rawLen > ellCap && rawLen > 1e-3) {
      const s = ellCap / rawLen;
      fx = rawFx * s;
      fy = rawFy * s;
    } else {
      // Even below saturation, mildly couple strong braking/throttle into cornering capacity
      const softScale = combinedMag > 0.8 ? clamp(1 - 0.18 * weightX * weightY, 0.82, 1.0) : 1.0;
      fx = rawFx * softScale;
      fy = rawFy * softScale;
    }
  } else {
    fx = 0;
    fy = 0;
  }

  // Smooth zero-speed damping prevents micro-jitter when parked
  if (speedAbs < 0.35 && Math.abs(vWheel) < 0.35) {
    const lowScale = clamp(Math.max(speedAbs, Math.abs(vWheel)) / 0.35, 0, 1);
    fx *= lowScale;
    fy *= lowScale;
  }

  out.fx = fx;
  out.fy = fy;
  out.slipRatio = kappa;
  out.slipAngleRad = alpha;
  out.peakForceN = peakN;
  out.muEffective = muEff;
  out.utilization = clamp(Math.hypot(fx, fy) / Math.max(1, peakN), 0, 1.5);
  out.slipHeatRate = Math.min(2.0, (Math.abs(vWheel - input.vxTire) * Math.abs(fx) + Math.abs(input.vyTire) * Math.abs(fy)) / Math.max(8000, fz * 14));
}

export function getSurfaceMuScale(surface: SurfaceType, offroadDesertBonus = 0, wetness = 0): number {
  switch (surface) {
    case 'asphalt':
      return 1.0;
    case 'wet':
      return clamp(0.84 - wetness * 0.14, 0.68, 0.90);
    case 'curb':
      return 0.86;
    case 'gravel':
      return clamp(0.64 + offroadDesertBonus * 0.25, 0.56, 0.84);
    case 'sand':
      return clamp(0.42 + offroadDesertBonus * 0.45, 0.38, 0.78);
  }
}

export function getSurfaceCrr(surface: SurfaceType, baseCrr: number, isOffroad4x4: boolean): number {
  switch (surface) {
    case 'asphalt':
      return baseCrr;
    case 'wet':
      return baseCrr + 0.006;
    case 'curb':
      return baseCrr + 0.012;
    case 'gravel':
      return isOffroad4x4 ? 0.036 : 0.052;
    case 'sand':
      return isOffroad4x4 ? 0.062 : 0.105;
  }
}
