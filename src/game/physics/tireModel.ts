/**
 * Combined-slip Pacejka Magic Formula tire model (similarity method).
 * Longitudinal and lateral forces share ONE grip budget: a locked or spinning tire loses cornering force.
 * Zero-GC: callers pass a pre-allocated output object.
 */

export type SurfaceType = 'asphalt' | 'wet' | 'curb' | 'gravel' | 'sand';

export interface TireInput {
  /** Longitudinal speed of the contact patch in the tire's heading frame (m/s) */
  vxTire: number;
  /** Lateral speed of the contact patch in the tire's heading frame (m/s) */
  vyTire: number;
  /** Tire angular velocity (rad/s) */
  omega: number;
  /** Loaded tire radius (m) */
  radiusM: number;
  /** Vertical load Fz (N) */
  normalLoadN: number;
  /** Nominal static wheel load, for load sensitivity (N) */
  refLoadN: number;
  /** Dry-asphalt peak mu of this compound */
  compoundMu: number;
  /** Surface friction multiplier relative to dry asphalt */
  surfaceMuScale: number;
  /** Normalized tire temperature (0.18 cold .. 0.62 optimal .. 1.0 overheating) */
  tireTemp: number;
  pressureBar: number;
  optimalPressureBar: number;
  pacejkaB: number;
  pacejkaC: number;
  pacejkaE: number;
  surface: SurfaceType;
  gripBias: number;
  /** Wetness 0..1 */
  wetness: number;
  isOffroadTire: boolean;
}

export interface TireOutput {
  /** Longitudinal force in tire frame (+forward, N) */
  fx: number;
  /** Lateral force in tire frame (+right, opposes +vyTire, N) */
  fy: number;
  slipRatio: number;
  slipAngleRad: number;
  /** Peak force capacity mu*Fz (N) */
  peakForceN: number;
  muEffective: number;
  /** 0 = free rolling, 1 = at the grip peak, >1 = sliding past it */
  utilization: number;
  slipHeatRate: number;
}

/** How strongly mu drops as load rises (real tires: about 0.08..0.15) */
const LOAD_SENSITIVITY = 0.1;
/** Cornering stiffness grows slower than load */
const STIFFNESS_LOAD_SENSITIVITY = 0.15;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Finds z = B*x at which the Magic Formula reaches its peak (Newton iteration). */
function peakArgument(c: number, e: number): number {
  const target = Math.tan(Math.PI / (2 * Math.max(1.05, c)));
  let z = target;
  for (let i = 0; i < 6; i++) {
    z -= ((1 - e) * z + e * Math.atan(z) - target) / (1 - e + e / (1 + z * z));
  }
  return z;
}

/** Magic Formula with D = 1, evaluated at z = B*x */
function magic(z: number, c: number, e: number): number {
  return Math.sin(c * Math.atan((1 - e) * z + e * Math.atan(z)));
}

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

  // 1) Load sensitivity
  const loadRatio = clamp(fz / Math.max(100, input.refLoadN), 0.2, 2.8);
  const loadSens = Math.pow(loadRatio, -LOAD_SENSITIVITY);

  // 2) Temperature window
  const tempDiff = input.tireTemp - 0.62;
  const tempGrip = 0.9 + 0.12 * Math.exp(-(tempDiff * tempDiff) / (0.38 * 0.38));

  // 3) Pressure (loose ground likes a slightly softer tire)
  const pDev = (input.pressureBar - input.optimalPressureBar) / Math.max(0.5, input.optimalPressureBar);
  const isLoose = input.surface === 'sand' || input.surface === 'gravel';
  const isWet = input.surface === 'wet';
  const pressureGrip = isLoose
    ? clamp(1.0 + Math.max(0, -pDev) * 0.26 - Math.max(0, pDev) * 0.15, 0.88, 1.12)
    : clamp(1.02 - pDev * pDev * 0.38, 0.86, 1.03);
  const pressureStiff = clamp(1.0 + pDev * 0.3, 0.84, 1.16);

  // 4) Aquaplaning on wet asphalt at high speed
  const speed = Math.hypot(input.vxTire, input.vyTire);
  const aquaLoss =
    isWet && input.wetness > 0.12 && speed > 22
      ? Math.min(input.isOffroadTire ? 0.18 : 0.28, ((speed - 22) / 50) * input.wetness * (input.isOffroadTire ? 0.18 : 0.3))
      : 0;

  const muEff = Math.max(
    0.2,
    input.compoundMu * input.surfaceMuScale * input.gripBias * loadSens * tempGrip * pressureGrip * (1 - aquaLoss)
  );
  const peakN = muEff * fz;

  // 5) Slip ratio and slip angle (minimum speeds keep standstill stable)
  const vWheel = input.omega * input.radiusM;
  const vLongDenom = Math.max(2.2, Math.abs(input.vxTire), Math.abs(vWheel) * 0.65);
  const kappa = clamp((vWheel - input.vxTire) / vLongDenom, -2.0, 2.0);
  const tanAlpha = input.vyTire / Math.max(2.0, Math.abs(input.vxTire));

  // 6) Curve shape per surface: lower B = later peak, lower C = less drop after the peak
  const surfaceStiff = isLoose ? 0.65 : isWet ? 0.85 : 1.0;
  const b = input.pacejkaB * surfaceStiff * pressureStiff * Math.pow(loadRatio, -STIFFNESS_LOAD_SENSITIVITY);
  const bLong = b * 1.15;
  const cLong = isLoose ? 1.25 : isWet ? 1.58 : 1.5;
  const eLong = isLoose ? -0.45 : input.pacejkaE;
  const cLat = isLoose ? 1.22 : isWet ? input.pacejkaC + 0.06 : input.pacejkaC;
  const eLat = isLoose ? -0.4 : input.pacejkaE;

  const zPeakLong = peakArgument(cLong, eLong);
  const zPeakLat = peakArgument(cLat, eLat);

  // 7) Combined slip: normalize each slip by its own peak, then share the grip by direction
  const sx = (kappa * bLong) / zPeakLong;
  const sy = (tanAlpha * b) / zPeakLat;
  const s = Math.hypot(sx, sy);

  let fx = 0;
  let fy = 0;
  if (s > 1e-6) {
    fx = peakN * magic(s * zPeakLong, cLong, eLong) * (sx / s);
    fy = -peakN * magic(s * zPeakLat, cLat, eLat) * (sy / s);
  }

  out.fx = fx;
  out.fy = fy;
  out.slipRatio = kappa;
  out.slipAngleRad = Math.atan(tanAlpha);
  out.peakForceN = peakN;
  out.muEffective = muEff;
  out.utilization = clamp(s, 0, 1.5);
  out.slipHeatRate = Math.min(
    2.0,
    (Math.abs(vWheel - input.vxTire) * Math.abs(fx) + Math.abs(input.vyTire) * Math.abs(fy)) / Math.max(8000, fz * 14)
  );
}

export function getSurfaceMuScale(surface: SurfaceType, offroadDesertBonus = 0, wetness = 0): number {
  switch (surface) {
    case 'asphalt':
      // Rain also makes ordinary asphalt slippery
      return clamp(1.0 - wetness * 0.28, 0.72, 1.0);
    case 'wet':
      return clamp(0.78 - wetness * 0.14, 0.6, 0.8);
    case 'curb':
      return clamp(0.86 - wetness * 0.3, 0.55, 0.86);
    case 'gravel':
      return clamp(0.62 + offroadDesertBonus * 0.25, 0.55, 0.82);
    case 'sand':
      return clamp(0.45 + offroadDesertBonus * 0.45, 0.4, 0.78);
  }
}

export function getSurfaceCrr(surface: SurfaceType, baseCrr: number, isOffroad4x4: boolean): number {
  switch (surface) {
    case 'asphalt':
      return baseCrr;
    case 'wet':
      return baseCrr + 0.004;
    case 'curb':
      return baseCrr + 0.012;
    case 'gravel':
      return isOffroad4x4 ? 0.036 : 0.052;
    case 'sand':
      return isOffroad4x4 ? 0.08 : 0.15;
  }
}
