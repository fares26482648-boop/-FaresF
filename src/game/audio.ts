import { EngineType, HornType } from './types';

const _satCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

function makeWarmSaturationCurve(amount = 1.45): Float32Array<ArrayBuffer> {
  // Quantize to 0.05 buckets and cache so hot update() never allocates Float32Arrays on mobile
  const qAmt = Math.max(0.5, Math.min(3.0, Math.round(amount * 20) / 20));
  const cached = _satCurveCache.get(qAmt);
  if (cached) return cached;
  const n = 1024;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  const norm = Math.tanh(qAmt);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    // Gentle even-harmonic asymmetry mimics real stainless exhaust header pressure waves without harsh clipping
    const asym = x + 0.055 * x * x - 0.015 * x * x * x;
    curve[i] = Math.tanh(asym * qAmt) / norm;
  }
  _satCurveCache.set(qAmt, curve);
  return curve;
}

export interface AudioMixVolumes {
  master: number; // 0..1
  engine: number; // 0..1
  tire: number; // 0..1
  env: number; // 0..1
  sfx: number; // 0..1
  radio: number; // 0..1
}

export interface SpatialVehicleSample {
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  engineKind?: 'car' | 'heavy' | 'sport' | 'ev';
}

/**
 * Generates a short, silky stereo early-reflection impulse response representing
 * asphalt ground bounce + car undercarriage/rear-bumper exhaust acoustic space.
 */
function createExhaustSpaceIR(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = 0.145;
  const len = Math.max(256, Math.round(sr * dur));
  const ir = ctx.createBuffer(2, len, sr);
  const L = ir.getChannelData(0);
  const R = ir.getChannelData(1);
  const rand = makeSeededRand(42429);

  // Subtle discrete asphalt/curb early reflections for natural stereo width
  const tapsL: [number, number][] = [
    [0.0045, 0.34],
    [0.0112, 0.24],
    [0.0235, 0.16],
    [0.0410, 0.10],
    [0.0680, 0.06],
  ];
  const tapsR: [number, number][] = [
    [0.0058, 0.32],
    [0.0141, 0.22],
    [0.0278, 0.15],
    [0.0475, 0.09],
    [0.0740, 0.05],
  ];
  for (const [sec, amp] of tapsL) {
    const idx = Math.min(len - 1, Math.round(sec * sr));
    L[idx] += amp;
  }
  for (const [sec, amp] of tapsR) {
    const idx = Math.min(len - 1, Math.round(sec * sr));
    R[idx] += amp;
  }

  // Smooth exponential diffused tail filtered by a 1-pole lowpass to stay warm and mud-free
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.exp(-u * 6.4) * Math.min(1, i / 48);
    lpL = lpL * 0.72 + (rand() * 2 - 1) * 0.28;
    lpR = lpR * 0.72 + (rand() * 2 - 1) * 0.28;
    L[i] += lpL * env * 0.16;
    R[i] += lpR * env * 0.16;
  }
  return ir;
}

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface EngineProfile {
  label: string;
  baseRpm: number;
  idleRpm: number;
  cycles: number; // Number of 720-deg 4-stroke cycles packed into the seamless loop
  firingAnglesDeg: number[]; // Angles in [0, 720)
  pulseAmps: number[]; // Per-cylinder loudness variation (crossplane lope / bank imbalance)
  pulseWidths: number[]; // Normalized decay width per pulse
  pulseBrightness: number[]; // Per-cylinder sharp combustion transient vs round thump
  attackPow: number;
  decayRate: number;
  subWeight: number;
  mechRattle: number; // Mechanical valvetrain / diesel knock / 2-stroke roughness
  camLopeDepth: number; // Low-RPM cyclic idle chop
  misfireChance: number; // 2-stroke / heavy idle roughness
  jitterDeg: number; // Micro spark-timing variation
  bodyFreq: number; // Muffler cavity resonance (Hz)
  bodyQ: number;
  bodyGain: number;
  raspFreq: number; // Stainless exhaust header rasp (Hz)
  raspQ: number;
  raspGain: number;
  cutoffIdle: number;
  cutoffRedline: number;
  cutoffLoadBoost: number;
  intakeFreqBase: number;
  intakeFreqSpan: number;
  intakeGain: number;
  driveBase: number;
  driveLoad: number;
  turboKind: 'none' | 'turbo' | 'supercharger' | 'ev';
  turboPitchBase: number;
  turboPitchSpan: number;
  turboVol: number;
  turboHissVol: number;
  popPitch: number;
  popPunch: number;
  crackleBrightness: number;
  baseVolume: number;
  seed: number;
}

export const ENGINE_PROFILES: Record<EngineType, EngineProfile> = {
  v12: {
    label: 'V12 Exotic',
    baseRpm: 3200,
    idleRpm: 1050,
    cycles: 4,
    firingAnglesDeg: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
    pulseAmps: [1.0, 0.96, 1.02, 0.95, 1.01, 0.97, 1.0, 0.94, 1.03, 0.96, 1.01, 0.98],
    pulseWidths: [0.86, 0.88, 0.85, 0.87, 0.86, 0.89, 0.85, 0.88, 0.86, 0.87, 0.85, 0.89],
    pulseBrightness: [1.12, 1.05, 1.15, 1.08, 1.1, 1.06, 1.14, 1.05, 1.16, 1.08, 1.11, 1.04],
    attackPow: 0.42,
    decayRate: 9.2,
    subWeight: 0.28,
    mechRattle: 0.16,
    camLopeDepth: 0.04,
    misfireChance: 0,
    jitterDeg: 0.9,
    bodyFreq: 310,
    bodyQ: 1.15,
    bodyGain: 4.5,
    raspFreq: 1850,
    raspQ: 1.8,
    raspGain: 6.0,
    cutoffIdle: 680,
    cutoffRedline: 4400,
    cutoffLoadBoost: 1500,
    intakeFreqBase: 540,
    intakeFreqSpan: 1700,
    intakeGain: 0.11,
    driveBase: 1.15,
    driveLoad: 1.35,
    turboKind: 'none',
    turboPitchBase: 1400,
    turboPitchSpan: 2400,
    turboVol: 0,
    turboHissVol: 0,
    popPitch: 245,
    popPunch: 0.85,
    crackleBrightness: 1.25,
    baseVolume: 0.42,
    seed: 1201,
  },
  v10: {
    label: 'V10 Odd-Fire',
    baseRpm: 3000,
    idleRpm: 980,
    cycles: 4,
    // Authentic 54° / 90° alternating Lamborghini/Viper odd-fire V10 crank angles
    firingAnglesDeg: [0, 54, 144, 198, 288, 342, 432, 486, 576, 630],
    pulseAmps: [1.06, 0.92, 1.04, 0.94, 1.08, 0.91, 1.05, 0.93, 1.07, 0.95],
    pulseWidths: [0.92, 0.82, 0.94, 0.84, 0.92, 0.83, 0.95, 0.82, 0.91, 0.85],
    pulseBrightness: [1.22, 1.04, 1.2, 1.08, 1.24, 1.02, 1.2, 1.06, 1.22, 1.05],
    attackPow: 0.38,
    decayRate: 8.6,
    subWeight: 0.32,
    mechRattle: 0.2,
    camLopeDepth: 0.08,
    misfireChance: 0,
    jitterDeg: 1.2,
    bodyFreq: 270,
    bodyQ: 1.2,
    bodyGain: 5.0,
    raspFreq: 1620,
    raspQ: 2.0,
    raspGain: 6.5,
    cutoffIdle: 600,
    cutoffRedline: 4100,
    cutoffLoadBoost: 1450,
    intakeFreqBase: 480,
    intakeFreqSpan: 1550,
    intakeGain: 0.12,
    driveBase: 1.2,
    driveLoad: 1.45,
    turboKind: 'none',
    turboPitchBase: 1400,
    turboPitchSpan: 2400,
    turboVol: 0,
    turboHissVol: 0,
    popPitch: 220,
    popPunch: 0.95,
    crackleBrightness: 1.18,
    baseVolume: 0.44,
    seed: 1007,
  },
  v8_fp: {
    label: 'V8 Flat-Plane',
    baseRpm: 2800,
    idleRpm: 940,
    cycles: 4,
    firingAnglesDeg: [0, 90, 180, 270, 360, 450, 540, 630],
    pulseAmps: [1.05, 0.96, 1.02, 0.98, 1.04, 0.95, 1.03, 0.97],
    pulseWidths: [0.95, 0.9, 0.96, 0.92, 0.95, 0.89, 0.96, 0.91],
    pulseBrightness: [1.28, 1.12, 1.24, 1.15, 1.26, 1.1, 1.25, 1.14],
    attackPow: 0.34,
    decayRate: 8.1,
    subWeight: 0.42,
    mechRattle: 0.22,
    camLopeDepth: 0.12,
    misfireChance: 0,
    jitterDeg: 1.5,
    bodyFreq: 215,
    bodyQ: 1.25,
    bodyGain: 5.5,
    raspFreq: 1320,
    raspQ: 1.9,
    raspGain: 6.2,
    cutoffIdle: 520,
    cutoffRedline: 3800,
    cutoffLoadBoost: 1400,
    intakeFreqBase: 420,
    intakeFreqSpan: 1350,
    intakeGain: 0.13,
    driveBase: 1.28,
    driveLoad: 1.55,
    turboKind: 'turbo',
    turboPitchBase: 1180,
    turboPitchSpan: 2450,
    turboVol: 0.032,
    turboHissVol: 0.045,
    popPitch: 195,
    popPunch: 1.05,
    crackleBrightness: 1.08,
    baseVolume: 0.46,
    seed: 8081,
  },
  v8_sc: {
    label: 'V8 Cross-Plane Supercharged',
    baseRpm: 2400,
    idleRpm: 760,
    cycles: 8,
    // Cross-plane 90° bank firing asymmetry creates the unmistakable deep American muscle lope & burble!
    firingAnglesDeg: [0, 90, 180, 270, 360, 450, 540, 630],
    pulseAmps: [1.34, 0.72, 1.18, 0.84, 1.28, 0.68, 1.22, 0.78],
    pulseWidths: [1.22, 0.82, 1.14, 0.88, 1.2, 0.8, 1.15, 0.86],
    pulseBrightness: [1.35, 0.85, 1.18, 0.92, 1.32, 0.82, 1.2, 0.9],
    attackPow: 0.36,
    decayRate: 6.4,
    subWeight: 0.68,
    mechRattle: 0.24,
    camLopeDepth: 0.34,
    misfireChance: 0.02,
    jitterDeg: 2.8,
    bodyFreq: 138,
    bodyQ: 1.35,
    bodyGain: 6.8,
    raspFreq: 920,
    raspQ: 1.55,
    raspGain: 4.8,
    cutoffIdle: 430,
    cutoffRedline: 3000,
    cutoffLoadBoost: 1250,
    intakeFreqBase: 360,
    intakeFreqSpan: 1100,
    intakeGain: 0.14,
    driveBase: 1.48,
    driveLoad: 1.75,
    turboKind: 'supercharger',
    turboPitchBase: 760,
    turboPitchSpan: 2350,
    turboVol: 0.085,
    turboHissVol: 0.04,
    popPitch: 135,
    popPunch: 1.25,
    crackleBrightness: 0.88,
    baseVolume: 0.5,
    seed: 8808,
  },
  flat6: {
    label: 'Flat-6 Boxer',
    baseRpm: 2800,
    idleRpm: 880,
    cycles: 6,
    firingAnglesDeg: [0, 120, 240, 360, 480, 600],
    // Subtle opposing-bank boxer pairing
    pulseAmps: [1.14, 0.88, 1.09, 0.91, 1.12, 0.86],
    pulseWidths: [0.98, 0.88, 0.96, 0.89, 0.97, 0.87],
    pulseBrightness: [1.26, 1.04, 1.22, 1.06, 1.24, 1.02],
    attackPow: 0.35,
    decayRate: 7.9,
    subWeight: 0.4,
    mechRattle: 0.28,
    camLopeDepth: 0.14,
    misfireChance: 0,
    jitterDeg: 1.6,
    bodyFreq: 255,
    bodyQ: 1.3,
    bodyGain: 5.2,
    raspFreq: 1460,
    raspQ: 2.15,
    raspGain: 6.4,
    cutoffIdle: 520,
    cutoffRedline: 3750,
    cutoffLoadBoost: 1350,
    intakeFreqBase: 440,
    intakeFreqSpan: 1320,
    intakeGain: 0.115,
    driveBase: 1.26,
    driveLoad: 1.48,
    turboKind: 'turbo',
    turboPitchBase: 1220,
    turboPitchSpan: 2400,
    turboVol: 0.048,
    turboHissVol: 0.06,
    popPitch: 190,
    popPunch: 1.0,
    crackleBrightness: 1.12,
    baseVolume: 0.46,
    seed: 6061,
  },
  i6_tt: {
    label: 'Inline-6 Twin Turbo',
    baseRpm: 2700,
    idleRpm: 840,
    cycles: 6,
    // Perfectly balanced 120° inline-6 (2JZ / RB26 / B58 silky harmonic purr & howl)
    firingAnglesDeg: [0, 120, 240, 360, 480, 600],
    pulseAmps: [1.02, 0.98, 1.04, 0.97, 1.01, 0.99],
    pulseWidths: [1.0, 0.98, 1.01, 0.97, 1.0, 0.99],
    pulseBrightness: [1.14, 1.08, 1.16, 1.09, 1.13, 1.1],
    attackPow: 0.4,
    decayRate: 7.4,
    subWeight: 0.48,
    mechRattle: 0.14,
    camLopeDepth: 0.09,
    misfireChance: 0,
    jitterDeg: 1.0,
    bodyFreq: 235,
    bodyQ: 1.2,
    bodyGain: 5.4,
    raspFreq: 1240,
    raspQ: 1.75,
    raspGain: 5.8,
    cutoffIdle: 490,
    cutoffRedline: 3500,
    cutoffLoadBoost: 1380,
    intakeFreqBase: 410,
    intakeFreqSpan: 1360,
    intakeGain: 0.135,
    driveBase: 1.26,
    driveLoad: 1.52,
    turboKind: 'turbo',
    turboPitchBase: 1260,
    turboPitchSpan: 2750,
    turboVol: 0.068,
    turboHissVol: 0.085,
    popPitch: 175,
    popPunch: 1.02,
    crackleBrightness: 1.05,
    baseVolume: 0.46,
    seed: 2626,
  },
  v6_tt: {
    label: 'V6 Twin Turbo',
    baseRpm: 2650,
    idleRpm: 860,
    cycles: 6,
    // Slight bank phase & level asymmetry gives modern GT-R / VR38 punchy V6 snarl
    firingAnglesDeg: [0, 124, 236, 360, 484, 596],
    pulseAmps: [1.12, 0.9, 1.05, 1.08, 0.89, 1.04],
    pulseWidths: [1.04, 0.9, 1.0, 1.02, 0.91, 0.98],
    pulseBrightness: [1.18, 1.0, 1.12, 1.16, 0.98, 1.1],
    attackPow: 0.37,
    decayRate: 7.3,
    subWeight: 0.5,
    mechRattle: 0.18,
    camLopeDepth: 0.13,
    misfireChance: 0,
    jitterDeg: 1.4,
    bodyFreq: 205,
    bodyQ: 1.28,
    bodyGain: 5.6,
    raspFreq: 1120,
    raspQ: 1.85,
    raspGain: 5.6,
    cutoffIdle: 470,
    cutoffRedline: 3350,
    cutoffLoadBoost: 1320,
    intakeFreqBase: 390,
    intakeFreqSpan: 1280,
    intakeGain: 0.13,
    driveBase: 1.32,
    driveLoad: 1.56,
    turboKind: 'turbo',
    turboPitchBase: 1180,
    turboPitchSpan: 2600,
    turboVol: 0.064,
    turboHissVol: 0.08,
    popPitch: 168,
    popPunch: 1.06,
    crackleBrightness: 1.0,
    baseVolume: 0.46,
    seed: 3838,
  },
  diesel_turbo: {
    label: 'Diesel Turbo',
    baseRpm: 1900,
    idleRpm: 720,
    cycles: 8,
    // Heavy 4-cylinder turbo-diesel with sharp compression-ignition clatter & booming low torque
    firingAnglesDeg: [0, 180, 360, 540],
    pulseAmps: [1.18, 0.95, 1.14, 0.98],
    pulseWidths: [1.05, 0.96, 1.02, 0.98],
    pulseBrightness: [1.65, 1.48, 1.62, 1.5],
    attackPow: 0.22,
    decayRate: 7.0,
    subWeight: 0.72,
    mechRattle: 0.56,
    camLopeDepth: 0.2,
    misfireChance: 0.01,
    jitterDeg: 2.2,
    bodyFreq: 118,
    bodyQ: 1.4,
    bodyGain: 6.4,
    raspFreq: 690,
    raspQ: 1.7,
    raspGain: 4.5,
    cutoffIdle: 480,
    cutoffRedline: 2250,
    cutoffLoadBoost: 920,
    intakeFreqBase: 320,
    intakeFreqSpan: 860,
    intakeGain: 0.11,
    driveBase: 1.45,
    driveLoad: 1.65,
    turboKind: 'turbo',
    turboPitchBase: 980,
    turboPitchSpan: 2650,
    turboVol: 0.082,
    turboHissVol: 0.095,
    popPitch: 115,
    popPunch: 0.7,
    crackleBrightness: 0.62,
    baseVolume: 0.48,
    seed: 4401,
  },
  tuktuk_2s: {
    label: 'Tuk-Tuk 2-Stroke',
    baseRpm: 2200,
    idleRpm: 880,
    cycles: 10,
    // Snappy raw 2-stroke single-cylinder exhaust braap with slight cyclic sputter
    firingAnglesDeg: [0, 360],
    pulseAmps: [1.14, 0.92],
    pulseWidths: [0.76, 0.72],
    pulseBrightness: [1.62, 1.42],
    attackPow: 0.25,
    decayRate: 11.4,
    subWeight: 0.3,
    mechRattle: 0.46,
    camLopeDepth: 0.28,
    misfireChance: 0.08,
    jitterDeg: 4.2,
    bodyFreq: 195,
    bodyQ: 1.85,
    bodyGain: 5.5,
    raspFreq: 860,
    raspQ: 2.35,
    raspGain: 6.2,
    cutoffIdle: 520,
    cutoffRedline: 2600,
    cutoffLoadBoost: 980,
    intakeFreqBase: 460,
    intakeFreqSpan: 950,
    intakeGain: 0.09,
    driveBase: 1.65,
    driveLoad: 1.55,
    turboKind: 'none',
    turboPitchBase: 0,
    turboPitchSpan: 0,
    turboVol: 0,
    turboHissVol: 0,
    popPitch: 210,
    popPunch: 0.55,
    crackleBrightness: 0.95,
    baseVolume: 0.38,
    seed: 2022,
  },
  ev_metro: {
    label: 'Electric Dual-Inverter',
    baseRpm: 3000,
    idleRpm: 900,
    cycles: 4,
    firingAnglesDeg: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
    pulseAmps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    pulseWidths: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    pulseBrightness: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
    attackPow: 1,
    decayRate: 4,
    subWeight: 0.14,
    mechRattle: 0.02,
    camLopeDepth: 0,
    misfireChance: 0,
    jitterDeg: 0,
    bodyFreq: 340,
    bodyQ: 1.0,
    bodyGain: 2.0,
    raspFreq: 1950,
    raspQ: 1.8,
    raspGain: 2.5,
    cutoffIdle: 420,
    cutoffRedline: 3200,
    cutoffLoadBoost: 680,
    intakeFreqBase: 600,
    intakeFreqSpan: 1200,
    intakeGain: 0.02,
    driveBase: 1.02,
    driveLoad: 1.08,
    turboKind: 'ev',
    turboPitchBase: 290,
    turboPitchSpan: 1850,
    turboVol: 0.068,
    turboHissVol: 0.02,
    popPitch: 180,
    popPunch: 0,
    crackleBrightness: 0,
    baseVolume: 0.24,
    seed: 9001,
  },
};

export function synthesizeCombustionBuffers(
  ctx: BaseAudioContext,
  type: EngineType
): { coreBuf: AudioBuffer; mechBuf: AudioBuffer } {
  const p = ENGINE_PROFILES[type];
  const sr = ctx.sampleRate;
  const revPerSec = p.baseRpm / 60;
  // Each 4-stroke cycle is 2 crankshaft revolutions (720°)
  // Three times longer than the profile's loop, so the repeat is much harder to hear (EV keeps its own).
  const cycles = type === 'ev_metro' ? p.cycles : p.cycles * 3;
  const duration = cycles * (2 / revPerSec);
  const length = Math.max(256, Math.round(sr * duration));
  const coreBuf = ctx.createBuffer(1, length, sr);
  const mechBuf = ctx.createBuffer(1, length, sr);
  const core = coreBuf.getChannelData(0);
  const mech = mechBuf.getChannelData(0);
  const rand = makeSeededRand(p.seed);

  if (type === 'ev_metro') {
    // Smooth multi-pole electric traction motor flux waveform (zero combustion rasp)
    for (let i = 0; i < length; i++) {
      const t = (i / length) * Math.PI * 2;
      const w =
        Math.sin(t * p.cycles * 2) * 0.62 +
        Math.sin(t * p.cycles * 4 + 0.4) * 0.24 +
        Math.sin(t * p.cycles * 6) * 0.1 +
        Math.sin(t * p.cycles * 12) * 0.04;
      const m =
        Math.sin(t * p.cycles * 8 + 0.7) * 0.52 +
        Math.sin(t * p.cycles * 16) * 0.28 +
        Math.sin(t * p.cycles * 24) * 0.16;
      core[i] = w;
      mech[i] = m;
    }
    return { coreBuf, mechBuf };
  }

  const totalDeg = cycles * 720;
  const numPulsesPerCycle = p.firingAnglesDeg.length;
  const avgSpacingDeg = 720 / numPulsesPerCycle;
  const degToSamples = length / totalDeg;
  const pulseLenSamples = Math.max(48, Math.round(avgSpacingDeg * 2.45 * degToSamples));
  const isCleanSport =
    type === 'v12' ||
    type === 'v10' ||
    type === 'v8_fp' ||
    type === 'flat6' ||
    type === 'i6_tt' ||
    type === 'v6_tt';

  // Characteristic harmonic order tuning per engine architecture (eliminates flat generic buzzer tone)
  const ord2 = type === 'v12' ? 0.58 : type === 'v10' ? 0.50 : type === 'flat6' ? 0.48 : type === 'i6_tt' ? 0.54 : 0.40;
  const ord3 = type === 'v12' ? 0.34 : type === 'v10' ? 0.36 : type === 'i6_tt' ? 0.28 : type === 'v8_sc' ? 0.22 : 0.26;
  const ord4 = type === 'v12' ? 0.22 : type === 'v10' ? 0.18 : type === 'v8_fp' ? 0.24 : 0.15;

  // Real engines never fire every cylinder equally; this is what gives the uneven, throaty beat.
  const cylinderGain = p.firingAnglesDeg.map(() => 0.84 + rand() * 0.32);
  let roar = 0;

  for (let c = 0; c < cycles; c++) {
    // Organic low-frequency cam lope & intake breathing across full loop cycles
    const cycPhase = (c / cycles) * Math.PI * 2;
    const lope =
      1 +
      p.camLopeDepth *
        (0.72 * Math.sin(cycPhase * (cycles >= 6 ? 2 : 1)) + 0.28 * Math.cos(cycPhase));
    for (let k = 0; k < numPulsesPerCycle; k++) {
      const misfire = p.misfireChance > 0 && rand() < p.misfireChance;
      const jitter = (rand() * 2 - 1) * p.jitterDeg * (isCleanSport ? 0.45 : 0.85);
      const startDeg = c * 720 + p.firingAnglesDeg[k] + jitter;
      const startIdx = Math.floor(startDeg * degToSamples);
      const amp = p.pulseAmps[k] * cylinderGain[k] * lope * (misfire ? 0.34 : 0.88 + rand() * 0.24);
      const width = p.pulseWidths[k] * (0.96 + rand() * 0.08);
      const bright = p.pulseBrightness[k] * (0.95 + rand() * 0.10);
      const localDecay = (p.decayRate * (isCleanSport ? 0.88 : 1.0)) / Math.max(0.6, width);
      const hMult = type === 'v12' ? 3.0 : type === 'v10' ? 2.5 : type === 'diesel_turbo' ? 3.6 : 2.0;

      for (let j = 0; j < pulseLenSamples; j++) {
        const idx = ((startIdx + j) % length + length) % length;
        const u = j / pulseLenSamples; // 0..1 across exhaust blowdown window
        // Smooth raised-cosine onset (16 samples) removes step clicks and digital harshness
        const onset = j < 16 ? 0.5 - 0.5 * Math.cos((j / 16) * Math.PI) : 1.0;
        // Soft tapered tail prevents truncation buzz at pulse end
        const tail = u > 0.86 ? 0.5 + 0.5 * Math.cos(((u - 0.86) / 0.14) * Math.PI) : 1.0;
        const win = onset * tail;

        // Clean physical exhaust pressure pulse: warm rounded ignition rise + smooth exponential blowdown
        const env = win * Math.pow(u + 0.012, p.attackPow * 1.12) * Math.exp(-localDecay * u);
        const w1 = Math.sin(u * Math.PI * 2 * (0.85 + 0.18 * bright));
        const w2 = Math.sin(u * Math.PI * 4 * (0.9 + 0.1 * bright) + 0.25) * ord2;
        const w3 = Math.sin(u * Math.PI * 6 * (0.92 + 0.08 * bright) + 0.6) * ord3 * 0.62;
        const subWave = win * Math.sin(u * Math.PI * 2) * Math.exp(-localDecay * 0.45 * u) * p.subWeight * 0.92;
        // Turbulent exhaust gas: soft noise that only sounds while the pulse is blowing out
        roar += ((rand() * 2 - 1) - roar) * 0.16;
        core[idx] += (env * (w1 * 0.92 + w2 * 0.45 + w3 * 0.26 + roar * (isCleanSport ? 1.1 : 1.5)) + subWave) * amp;

        // Clean band-limited header harmonic scream (replaces gritty raw white-noise buzz!)
        const mechEnv = win * Math.exp(-localDecay * 1.85 * u);
        const headerTone =
          Math.sin(u * Math.PI * 2 * (1.8 + hMult * 0.9)) * (0.48 + ord2 * 0.25) +
          Math.sin(u * Math.PI * 2 * (3.0 + hMult * 1.35) + 0.4) * (0.30 + ord3 * 0.35) +
          Math.sin(u * Math.PI * 2 * (4.5 + hMult * 1.65) + 0.9) * ord4 * 0.42;
        // Very restrained mechanical texture (distinctive diesel knock / 2-stroke pop, almost zero on exotic petrol)
        const subtleMech = (rand() * 2 - 1) * p.mechRattle * (isCleanSport ? 0.065 : 0.22);
        mech[idx] += (headerTone + subtleMech) * mechEnv * amp * (0.8 + 0.2 * bright);
      }
    }
  }

  // Blend continuous crankshaft & half-order firing resonance for silky seamless continuity
  for (let i = 0; i < length; i++) {
    const ph = (i / length) * Math.PI * 2 * cycles;
    const fOrder = ph * (numPulsesPerCycle / 2);
    core[i] +=
      Math.sin(ph) * p.subWeight * 0.09 +
      Math.sin(fOrder) * (isCleanSport ? 0.07 : 0.04) +
      Math.sin(fOrder * 2 + 0.35) * (isCleanSport ? 0.03 : 0.015);
    mech[i] +=
      Math.sin(fOrder * 2) * (isCleanSport ? 0.12 : 0.04) +
      Math.sin(fOrder * 3 + 0.5) * (isCleanSport ? 0.09 : 0.03);
  }

  // Gentle circular 1-pole low-pass anti-aliasing pass smooths harsh ultrasonic peaks before pitch shifting
  const lpAlpha = isCleanSport ? 0.56 : 0.48;
  let prevC = core[length - 1];
  let prevM = mech[length - 1];
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < length; i++) {
      prevC = prevC + (core[i] - prevC) * lpAlpha;
      prevM = prevM + (mech[i] - prevM) * (lpAlpha * 0.92);
      core[i] = prevC;
      mech[i] = prevM;
    }
  }

  // Peak normalize with silky soft saturation (zero harsh clipping, pure harmonic warmth)
  let peakC = 1e-4;
  let peakM = 1e-4;
  for (let i = 0; i < length; i++) {
    const ac = Math.abs(core[i]);
    const am = Math.abs(mech[i]);
    if (ac > peakC) peakC = ac;
    if (am > peakM) peakM = am;
  }
  const invC = 0.86 / peakC;
  const invM = 0.82 / peakM;
  let meanC = 0;
  let meanM = 0;
  for (let i = 0; i < length; i++) {
    core[i] = Math.tanh(core[i] * invC * 1.12) / Math.tanh(1.12);
    mech[i] = Math.tanh(mech[i] * invM * 1.08) / Math.tanh(1.08);
    meanC += core[i];
    meanM += mech[i];
  }
  // Remove residual DC offset
  meanC /= length;
  meanM /= length;
  for (let i = 0; i < length; i++) {
    core[i] -= meanC;
    mech[i] -= meanM;
  }
  // Smooth raised-cosine circular boundary wrap (32 samples) so loops are 100% click-free at any RPM
  const wrap = Math.min(32, Math.floor(length / 16));
  const avgCore = 0.5 * (core[length - 1] + core[0]);
  const avgMech = 0.5 * (mech[length - 1] + mech[0]);
  for (let i = 0; i < wrap; i++) {
    const w = 0.5 - 0.5 * Math.cos((i / wrap) * Math.PI);
    core[i] = avgCore + (core[i] - avgCore) * w;
    core[length - 1 - i] = avgCore + (core[length - 1 - i] - avgCore) * w;
    mech[i] = avgMech + (mech[i] - avgMech) * w;
    mech[length - 1 - i] = avgMech + (mech[length - 1 - i] - avgMech) * w;
  }

  return { coreBuf, mechBuf };
}

export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private tireBus: GainNode | null = null;
  private envBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private allLoopSources: (AudioBufferSourceNode | OscillatorNode)[] = [];
  private isMobileAudio = false;

  private mixVolumes: AudioMixVolumes = {
    master: 1.0,
    engine: 1.0,
    tire: 1.0,
    env: 1.0,
    sfx: 1.0,
    radio: 1.0,
  };

  // Cached per-engine-type combustion loop buffers
  private engineBufCache = new Map<EngineType, { coreBuf: AudioBuffer; mechBuf: AudioBuffer }>();

  // Multi-layer combustion & exhaust signal chain:
  // coreSrc -> coreGain ─┐
  // mechSrc -> mechGain ─┼─> exhaustShaper -> exhaustLP -> bodyPeak -> raspPeak -> cabinLP -> engineGain -> comp
  // subOsc  -> subGain  ─┘
  // intakeSrc -> intakeBP -> intakeGain -> cabinLP
  private coreSrc: AudioBufferSourceNode | null = null;
  private mechSrc: AudioBufferSourceNode | null = null;
  private coreGain: GainNode | null = null;
  private mechGain: GainNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private exhaustShaper: WaveShaperNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private midBodyFilter: BiquadFilterNode | null = null;
  private raspFilter: BiquadFilterNode | null = null;
  private exhaustShelf: BiquadFilterNode | null = null;
  private cabinFilter: BiquadFilterNode | null = null;
  private exhaustSpaceGain: GainNode | null = null;
  private engineGain: GainNode | null = null;

  // Subtle mechanical transmission / differential gear whine (tracks wheel speed)
  private gearWhineOsc: OscillatorNode | null = null;
  private gearWhineGain: GainNode | null = null;
  private flutterPhase = 0;

  // Cold-air intake induction roar (pink noise shaped by throttle & RPM)
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  // Dual-layer forced induction: Turbo whistle + pressurized air hiss OR Supercharger harmonic twin-screw
  private oscTurbo: OscillatorNode | null = null;
  private oscTurboHarm: OscillatorNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;
  private turboHarmGain: GainNode | null = null;
  private turboHissFilter: BiquadFilterNode | null = null;
  private turboHissGain: GainNode | null = null;

  // Smooth engine physics state for authentic load, boost inertia, overrun & rev-limiter bounce
  private engineLoad = 0;
  private turboBoost = 0;
  private prevRpm = 900;
  private limiterPhase = 0;
  private shiftCutUntil = 0;
  private startCrankUntil = 0;
  private startFlareUntil = 0;
  private engineFadeToken = 0;
  private lastShiftAtMs = 0;
  private lastBovAtMs = 0;
  private lastCrackleAtMs = 0;
  private lastScrapeAtMs = 0;
  private lastImpactAtMs = 0;
  private lastNearMissAtMs = 0;
  private lastSpatialTickMs = 0;

  // Dual-band tire squeal, sand/gravel crunch, wet water spray & ABS brake pulse
  private screechGain: GainNode | null = null;
  private screechBand: BiquadFilterNode | null = null;
  private screechHiGain: GainNode | null = null;
  private screechHiBand: BiquadFilterNode | null = null;
  private sandGain: GainNode | null = null;
  private sandFilter: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private wetFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private absPulsePhase = 0;

  // Nitro whoosh
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;

  // Police siren
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private sirenLastTick = performance.now();

  // Tunnel / under-bridge diffused dual-tap echo reverb send
  private tunnelSend: GainNode | null = null;
  private tunnelTireSend: GainNode | null = null;
  private tunnelDelay: DelayNode | null = null;
  private tunnelDelay2: DelayNode | null = null;
  private tunnelFeedback: GainNode | null = null;

  // Subtle tire rolling texture on paved roads, blended with wind at speed.
  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;

  // High-speed wind rush
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  // Continuous rain ambiance bed (scales with rainIntensity, softened inside cockpit)
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  // Pooled 2-voice spatial Doppler passerby engine bank (zero per-frame allocations)
  private spatialVoices: {
    osc: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
    panner: StereoPannerNode | null;
  }[] = [];

  // Police helicopter rotor thump
  private heliGain: GainNode | null = null;
  private heliFilter: BiquadFilterNode | null = null;
  private heliLfo: OscillatorNode | null = null;
  private heliLfoGain: GainNode | null = null;

  // In-car radio: plays built-in tracks via Web Audio API first (same unlocked ctx as engine) with HTML5 fallback
  public radioStation: 0 | 1 | 2 | 3 = 0;
  public onRadioStatus?: (msg: string) => void;
  private builtInTrackEl: HTMLAudioElement | null = null;
  private builtInTrackUrlUsed = '';
  private radioTrackCache = new Map<
    1 | 2 | 3,
    {
      arrayBuf: ArrayBuffer;
      strippedBuf: ArrayBuffer;
      blobUrl: string;
    }
  >();
  private radioFetchPromises = new Map<1 | 2 | 3, Promise<ArrayBuffer | null>>();
  private radioPauseOffsets: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
  private builtInWebBuffer: AudioBuffer | null = null;
  private builtInWebBufferStation: 0 | 1 | 2 | 3 = 0;
  private builtInWebSource: AudioBufferSourceNode | null = null;
  private builtInWebGain: GainNode | null = null;
  private builtInWebStartTime = 0;
  private builtInWebSourceStation: 0 | 1 | 2 | 3 = 0;
  private builtInUseHtmlFallback = false;
  private builtInVolume = 0.95;
  private radioPlayToken = 0;
  private radioLastError = '';

  private engineType: EngineType = 'i6_tt';
  private lastEngineUpdateMs = 0;
  private currentDriveCurveAmt = 1.35;
  public muted = false;

  private getCombustionBuffers(type: EngineType): { coreBuf: AudioBuffer; mechBuf: AudioBuffer } | null {
    if (!this.ctx) return null;
    let cached = this.engineBufCache.get(type);
    if (!cached) {
      cached = synthesizeCombustionBuffers(this.ctx, type);
      this.engineBufCache.set(type, cached);
    }
    return cached;
  }

  private startCombustionSources(type: EngineType) {
    if (!this.ctx || !this.coreGain || !this.mechGain) return;
    const bufs = this.getCombustionBuffers(type);
    if (!bufs) return;
    const now = this.ctx.currentTime;
    const p = ENGINE_PROFILES[type];
    const startRate = Math.max(0.22, p.idleRpm / p.baseRpm);

    // Gracefully stop previous loop sources with tiny fade to prevent clicks
    const oldCore = this.coreSrc;
    const oldMech = this.mechSrc;
    this.coreSrc = null;
    this.mechSrc = null;
    const token = ++this.engineFadeToken;
    if (oldCore || oldMech) {
      try {
        oldCore?.stop(now + 0.03);
        oldMech?.stop(now + 0.03);
      } catch {
        // already stopped
      }
    }

    const coreSrc = this.ctx.createBufferSource();
    coreSrc.buffer = bufs.coreBuf;
    coreSrc.loop = true;
    coreSrc.playbackRate.setValueAtTime(startRate, now);
    coreSrc.connect(this.coreGain);

    const mechSrc = this.ctx.createBufferSource();
    mechSrc.buffer = bufs.mechBuf;
    mechSrc.loop = true;
    mechSrc.playbackRate.setValueAtTime(startRate, now);
    mechSrc.connect(this.mechGain);

    if (token === this.engineFadeToken) {
      coreSrc.start(now);
      mechSrc.start(now);
      this.coreSrc = coreSrc;
      this.mechSrc = mechSrc;
    }
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().then(() => {
          if (this.radioStation > 0 && !this.muted && !this.isBuiltInPlaying()) {
            this.playBuiltInTrack(true);
          }
        }).catch(() => {});
      } else if (this.radioStation > 0 && !this.muted && !this.isBuiltInPlaying()) {
        this.playBuiltInTrack(true);
      }
      this.warmBuiltInTrack(this.radioStation !== 0 ? this.radioStation : 1);
      return;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.isMobileAudio =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      this.allLoopSources = [];
      this.spatialVoices = [];

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.78 * this.mixVolumes.master;
      this.masterGain.connect(ctx.destination);

      // Punchy mastering limiter: thick real-engine loudness without digital clipping on phone speakers
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -13.5;
      comp.knee.value = 18;
      comp.ratio.value = 3.4;
      comp.attack.value = 0.009;
      comp.release.value = 0.16;
      comp.connect(this.masterGain);
      this.comp = comp;

      // Dedicated mixing sub-buses routed into mastering compressor (radio bypasses comp directly to masterGain)
      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = this.mixVolumes.engine;
      this.engineBus.connect(comp);

      this.tireBus = ctx.createGain();
      this.tireBus.gain.value = this.mixVolumes.tire;
      this.tireBus.connect(comp);

      this.envBus = ctx.createGain();
      this.envBus.gain.value = this.mixVolumes.env;
      this.envBus.connect(comp);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.mixVolumes.sfx;
      this.sfxBus.connect(comp);

      // White noise buffer (2s) + Warm Pink noise buffer (2s) for natural intake, road, wind & exhaust tails
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const out = noiseBuf.getChannelData(0);
      const pinkBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const pout = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufSize; i++) {
        const w = Math.random() * 2 - 1;
        out[i] = w;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        pout[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11));
        b6 = w * 0.115926;
      }
      this.noiseBuf = noiseBuf;
      this.pinkNoiseBuf = pinkBuf;

      // ===== Physically Modeled Combustion & Exhaust Bus =====
      this.coreGain = ctx.createGain();
      this.coreGain.gain.value = 0.78;
      this.mechGain = ctx.createGain();
      this.mechGain.gain.value = 0.16;

      this.subOsc = ctx.createOscillator();
      this.subOsc.type = 'sine';
      this.subOsc.frequency.value = 42;
      this.subGain = ctx.createGain();
      this.subGain.gain.value = 0.22;
      this.subOsc.connect(this.subGain);

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeWarmSaturationCurve(1.38);
      // Avoid costly 2x oversampling on low-power mobile GPUs/CPUs (e.g. Infinix Smart 7)
      shaper.oversample = this.isMobileAudio ? 'none' : '2x';
      this.exhaustShaper = shaper;

      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 540;
      this.filter.Q.value = 0.72;

      this.midBodyFilter = ctx.createBiquadFilter();
      this.midBodyFilter.type = 'peaking';
      this.midBodyFilter.frequency.value = 225;
      this.midBodyFilter.Q.value = 1.15;
      this.midBodyFilter.gain.value = 4.6;

      this.raspFilter = ctx.createBiquadFilter();
      this.raspFilter.type = 'peaking';
      this.raspFilter.frequency.value = 1240;
      this.raspFilter.Q.value = 1.65;
      this.raspFilter.gain.value = 3.8;

      // Smooth warm anti-aliasing high-shelf removes digital fizz while preserving metallic exhaust air
      this.exhaustShelf = ctx.createBiquadFilter();
      this.exhaustShelf.type = 'highshelf';
      this.exhaustShelf.frequency.value = 4200;
      this.exhaustShelf.gain.value = -5.5;

      // Camera perspective filter (muffles harsh highs slightly inside cockpit while keeping warm chest punch)
      this.cabinFilter = ctx.createBiquadFilter();
      this.cabinFilter.type = 'lowpass';
      this.cabinFilter.frequency.value = 11500;
      this.cabinFilter.Q.value = 0.52;

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;

      // Subtle stereo early-reflection exhaust space (gives dry Web Audio synthesis realistic 3D recorded mic depth!)
      const spaceConv = ctx.createConvolver();
      spaceConv.buffer = createExhaustSpaceIR(ctx);
      const spaceHp = ctx.createBiquadFilter();
      spaceHp.type = 'highpass';
      spaceHp.frequency.value = 140;
      const spaceLp = ctx.createBiquadFilter();
      spaceLp.type = 'lowpass';
      spaceLp.frequency.value = 3200;
      this.exhaustSpaceGain = ctx.createGain();
      this.exhaustSpaceGain.gain.value = 0.14;

      const engDest = this.engineBus || comp;
      const tireDest = this.tireBus || comp;
      const envDest = this.envBus || comp;
      const sfxDest = this.sfxBus || comp;

      this.coreGain.connect(shaper);
      this.mechGain.connect(shaper);
      this.subGain.connect(shaper);

      shaper.connect(this.filter);
      this.filter.connect(this.midBodyFilter);
      this.midBodyFilter.connect(this.raspFilter);
      this.raspFilter.connect(this.exhaustShelf);
      this.exhaustShelf.connect(this.cabinFilter);
      this.cabinFilter.connect(this.engineGain);
      this.engineGain.connect(engDest);
      // Parallel warm stereo early-reflection send
      this.engineGain.connect(spaceHp);
      spaceHp.connect(spaceConv);
      spaceConv.connect(spaceLp);
      spaceLp.connect(this.exhaustSpaceGain);
      this.exhaustSpaceGain.connect(engDest);

      // Subtle mechanical transmission / differential gear whine tied to wheel speed
      this.gearWhineOsc = ctx.createOscillator();
      this.gearWhineOsc.type = 'triangle';
      this.gearWhineOsc.frequency.value = 260;
      const gwBp = ctx.createBiquadFilter();
      gwBp.type = 'bandpass';
      gwBp.frequency.value = 720;
      gwBp.Q.value = 2.4;
      this.gearWhineGain = ctx.createGain();
      this.gearWhineGain.gain.value = 0;
      this.gearWhineOsc.connect(gwBp);
      gwBp.connect(this.gearWhineGain);
      this.gearWhineGain.connect(this.cabinFilter);
      this.gearWhineOsc.start();
      this.allLoopSources.push(this.gearWhineOsc);

      // Tightly tuned cold-air intake bark (focused Q so it sounds like airbox induction, NEVER wind hiss)
      const intakeSrc = ctx.createBufferSource();
      intakeSrc.buffer = pinkBuf;
      intakeSrc.loop = true;
      this.intakeFilter = ctx.createBiquadFilter();
      this.intakeFilter.type = 'bandpass';
      this.intakeFilter.frequency.value = 520;
      this.intakeFilter.Q.value = 1.95;
      this.intakeGain = ctx.createGain();
      this.intakeGain.gain.value = 0;
      intakeSrc.connect(this.intakeFilter);
      this.intakeFilter.connect(this.intakeGain);
      this.intakeGain.connect(this.cabinFilter);
      intakeSrc.start();
      this.allLoopSources.push(intakeSrc);

      // Tunnel / Flyover Diffused Dual-Tap Echo Send (warm enclosed slapback that fades cleanly outside)
      this.tunnelSend = ctx.createGain();
      this.tunnelSend.gain.value = 0;
      this.tunnelTireSend = ctx.createGain();
      this.tunnelTireSend.gain.value = 0;
      this.tunnelDelay = ctx.createDelay(0.5);
      this.tunnelDelay.delayTime.value = 0.135;
      this.tunnelDelay2 = ctx.createDelay(0.5);
      this.tunnelDelay2.delayTime.value = 0.215;
      const tunnelLp = ctx.createBiquadFilter();
      tunnelLp.type = 'lowpass';
      tunnelLp.frequency.value = 1480;
      const tunnelLp2 = ctx.createBiquadFilter();
      tunnelLp2.type = 'lowpass';
      tunnelLp2.frequency.value = 980;
      this.tunnelFeedback = ctx.createGain();
      this.tunnelFeedback.gain.value = 0.36;
      const tunnelTap2Gain = ctx.createGain();
      tunnelTap2Gain.gain.value = 0.52;
      this.engineGain.connect(this.tunnelSend);
      this.tunnelSend.connect(this.tunnelDelay);
      this.tunnelTireSend.connect(this.tunnelDelay2);
      this.tunnelDelay.connect(tunnelLp);
      tunnelLp.connect(this.tunnelFeedback);
      this.tunnelFeedback.connect(this.tunnelDelay);
      this.tunnelDelay.connect(this.tunnelDelay2);
      this.tunnelDelay2.connect(tunnelLp2);
      tunnelLp2.connect(tunnelTap2Gain);
      tunnelLp.connect(envDest);
      tunnelTap2Gain.connect(envDest);

      // Clean direct music gain (bypasses engine compressor so radio stays crisp and never pumps)
      this.builtInWebGain = ctx.createGain();
      this.builtInWebGain.gain.value = this.muted ? 0 : this.builtInVolume * this.mixVolumes.radio;
      this.builtInWebGain.connect(this.masterGain);
      // Warm & resume built-in radio track when enabled
      this.warmBuiltInTrack(this.radioStation !== 0 ? this.radioStation : 1);
      if (this.radioStation > 0 && !this.muted) {
        this.playBuiltInTrack(true);
      }

      this.subOsc.start();
      this.allLoopSources.push(this.subOsc);

      // Dual-Layer Forced Induction: Turbo blade whistle + pressurized boost hiss OR Supercharger twin-screw harmonic whine
      this.oscTurbo = ctx.createOscillator();
      this.oscTurbo.type = 'sine';
      this.oscTurbo.frequency.value = 1400;
      this.oscTurboHarm = ctx.createOscillator();
      this.oscTurboHarm.type = 'triangle';
      this.oscTurboHarm.frequency.value = 2100;
      const turboFilter = ctx.createBiquadFilter();
      turboFilter.type = 'bandpass';
      turboFilter.frequency.value = 2200;
      turboFilter.Q.value = 2.6;
      this.turboFilter = turboFilter;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboHarmGain = ctx.createGain();
      this.turboHarmGain.gain.value = 0;
      this.oscTurbo.connect(turboFilter);
      this.oscTurboHarm.connect(this.turboHarmGain);
      this.turboHarmGain.connect(turboFilter);
      turboFilter.connect(this.turboGain);
      this.turboGain.connect(engDest);
      this.oscTurbo.start();
      this.oscTurboHarm.start();
      this.allLoopSources.push(this.oscTurbo, this.oscTurboHarm);

      const turboHissSrc = ctx.createBufferSource();
      turboHissSrc.buffer = pinkBuf;
      turboHissSrc.loop = true;
      this.turboHissFilter = ctx.createBiquadFilter();
      this.turboHissFilter.type = 'bandpass';
      this.turboHissFilter.frequency.value = 2800;
      this.turboHissFilter.Q.value = 1.4;
      this.turboHissGain = ctx.createGain();
      this.turboHissGain.gain.value = 0;
      turboHissSrc.connect(this.turboHissFilter);
      this.turboHissFilter.connect(this.turboHissGain);
      this.turboHissGain.connect(engDest);
      turboHissSrc.start();
      this.allLoopSources.push(turboHissSrc);

      // Dual-Band Tire Squeal (natural pink-weighted rubber scrub + realistic harmonic slip howl)
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = pinkBuf;
      screechSrc.loop = true;
      this.screechBand = ctx.createBiquadFilter();
      this.screechBand.type = 'bandpass';
      this.screechBand.frequency.value = 840;
      this.screechBand.Q.value = 3.8;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(this.screechBand);
      this.screechBand.connect(this.screechGain);
      this.screechGain.connect(tireDest);
      this.screechGain.connect(this.tunnelTireSend);

      this.screechHiBand = ctx.createBiquadFilter();
      this.screechHiBand.type = 'bandpass';
      this.screechHiBand.frequency.value = 1680;
      this.screechHiBand.Q.value = 5.8;
      this.screechHiGain = ctx.createGain();
      this.screechHiGain.gain.value = 0;
      screechSrc.connect(this.screechHiBand);
      this.screechHiBand.connect(this.screechHiGain);
      this.screechHiGain.connect(tireDest);
      screechSrc.start();
      this.allLoopSources.push(screechSrc);

      // Desert Sand / Gravel Rolling Tire Crunch
      const sandSrc = ctx.createBufferSource();
      sandSrc.buffer = pinkBuf;
      sandSrc.loop = true;
      this.sandFilter = ctx.createBiquadFilter();
      this.sandFilter.type = 'bandpass';
      this.sandFilter.frequency.value = 540;
      this.sandFilter.Q.value = 1.05;
      this.sandGain = ctx.createGain();
      this.sandGain.gain.value = 0;
      sandSrc.connect(this.sandFilter);
      this.sandFilter.connect(this.sandGain);
      this.sandGain.connect(tireDest);
      sandSrc.start();
      this.allLoopSources.push(sandSrc);

      // Wet Asphalt Water Tire Spray / Hiss
      const wetSrc = ctx.createBufferSource();
      wetSrc.buffer = pinkBuf;
      wetSrc.loop = true;
      this.wetFilter = ctx.createBiquadFilter();
      this.wetFilter.type = 'bandpass';
      this.wetFilter.frequency.value = 2300;
      this.wetFilter.Q.value = 0.7;
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = 0;
      wetSrc.connect(this.wetFilter);
      this.wetFilter.connect(this.wetGain);
      this.wetGain.connect(tireDest);
      wetSrc.start();
      this.allLoopSources.push(wetSrc);

      // Brake Pad Friction & Hydraulic ABS Pulse
      const brakeSrc = ctx.createBufferSource();
      brakeSrc.buffer = pinkBuf;
      brakeSrc.loop = true;
      this.brakeFilter = ctx.createBiquadFilter();
      this.brakeFilter.type = 'bandpass';
      this.brakeFilter.frequency.value = 340;
      this.brakeFilter.Q.value = 1.65;
      this.brakeGain = ctx.createGain();
      this.brakeGain.gain.value = 0;
      brakeSrc.connect(this.brakeFilter);
      this.brakeFilter.connect(this.brakeGain);
      this.brakeGain.connect(tireDest);
      brakeSrc.start();
      this.allLoopSources.push(brakeSrc);

      // Nitro Jet Whoosh
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = pinkBuf;
      nitroSrc.loop = true;
      this.nitroFilter = ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.value = 540;
      this.nitroFilter.Q.value = 0.85;
      this.nitroGain = ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(sfxDest);
      nitroSrc.start();
      this.allLoopSources.push(nitroSrc);

      // Police Hi-Lo Two-Tone Siren
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = 'lowpass';
      sirenFilter.frequency.value = 1900;
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(envDest);
      this.sirenOsc.start();
      this.allLoopSources.push(this.sirenOsc);

      // High-speed Wind Rush (aerodynamic pink-weighted whoosh scaling with velocity)
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = pinkBuf;
      windSrc.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 280;
      this.windFilter.Q.value = 0.55;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(envDest);
      windSrc.start();
      this.allLoopSources.push(windSrc);

      // Continuous Rain Ambiance Bed (roof/road patter filtered nicely inside cockpit)
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = pinkBuf;
      rainSrc.loop = true;
      this.rainFilter = ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1850;
      this.rainFilter.Q.value = 0.55;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(envDest);
      rainSrc.start();
      this.allLoopSources.push(rainSrc);

      // Warm asphalt tire rolling rumble (pink noise shaped low-mid)
      const roadSrc = ctx.createBufferSource();
      roadSrc.buffer = pinkBuf;
      roadSrc.loop = true;
      this.roadFilter = ctx.createBiquadFilter();
      this.roadFilter.type = 'lowpass';
      this.roadFilter.frequency.value = 460;
      this.roadFilter.Q.value = 0.6;
      this.roadGain = ctx.createGain();
      this.roadGain.gain.value = 0;
      roadSrc.connect(this.roadFilter);
      this.roadFilter.connect(this.roadGain);
      this.roadGain.connect(tireDest);
      roadSrc.start();
      this.allLoopSources.push(roadSrc);

      // Police Helicopter Rotor Thump (pulsed lowpass noise)
      const heliSrc = ctx.createBufferSource();
      heliSrc.buffer = noiseBuf;
      heliSrc.loop = true;
      this.heliFilter = ctx.createBiquadFilter();
      this.heliFilter.type = 'lowpass';
      this.heliFilter.frequency.value = 145;
      this.heliGain = ctx.createGain();
      this.heliGain.gain.value = 0;
      const heliModGain = ctx.createGain();
      heliModGain.gain.value = 0.5;
      this.heliLfo = ctx.createOscillator();
      this.heliLfo.type = 'sine';
      this.heliLfo.frequency.value = 11.5;
      this.heliLfoGain = ctx.createGain();
      this.heliLfoGain.gain.value = 0.45;
      this.heliLfo.connect(this.heliLfoGain);
      this.heliLfoGain.connect(heliModGain.gain);
      heliSrc.connect(this.heliFilter);
      this.heliFilter.connect(heliModGain);
      heliModGain.connect(this.heliGain);
      this.heliGain.connect(envDest);
      heliSrc.start();
      this.heliLfo.start();
      this.allLoopSources.push(heliSrc, this.heliLfo);

      // Pooled 2-voice spatial Doppler bank for nearby moving traffic / rivals / friends
      for (let vi = 0; vi < 2; vi++) {
        const osc = ctx.createOscillator();
        osc.type = vi === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.value = 95;
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = 420;
        flt.Q.value = 0.85;
        const g = ctx.createGain();
        g.gain.value = 0;
        let panner: StereoPannerNode | null = null;
        osc.connect(flt);
        flt.connect(g);
        if (typeof ctx.createStereoPanner === 'function') {
          panner = ctx.createStereoPanner();
          panner.pan.value = 0;
          g.connect(panner);
          panner.connect(envDest);
        } else {
          g.connect(envDest);
        }
        osc.start();
        this.allLoopSources.push(osc);
        this.spatialVoices.push({ osc, filter: flt, gain: g, panner });
      }

      this.setEngineType(this.engineType);
    } catch {
      // AudioContext unavailable
    }
  }

  setEngineType(type: EngineType) {
    const changed = this.engineType !== type;
    this.engineType = type;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const p = ENGINE_PROFILES[type];

    if (this.midBodyFilter) {
      this.midBodyFilter.frequency.setTargetAtTime(p.bodyFreq, now, 0.05);
      this.midBodyFilter.Q.setTargetAtTime(p.bodyQ, now, 0.05);
      this.midBodyFilter.gain.setTargetAtTime(p.bodyGain, now, 0.05);
    }
    if (this.raspFilter) {
      this.raspFilter.frequency.setTargetAtTime(p.raspFreq, now, 0.05);
      this.raspFilter.Q.setTargetAtTime(p.raspQ, now, 0.05);
      this.raspFilter.gain.setTargetAtTime(p.raspGain, now, 0.05);
    }
    if (this.exhaustShaper) {
      this.exhaustShaper.curve = makeWarmSaturationCurve(p.driveBase);
      this.currentDriveCurveAmt = p.driveBase;
    }
    if (this.oscTurbo) {
      this.oscTurbo.type = p.turboKind === 'supercharger' ? 'triangle' : 'sine';
    }
    if (this.turboHarmGain) {
      this.turboHarmGain.gain.setTargetAtTime(p.turboKind === 'supercharger' ? 0.42 : p.turboKind === 'ev' ? 0.28 : 0.14, now, 0.05);
    }
    if (!this.coreSrc || changed) {
      this.startCombustionSources(type);
      this.turboBoost = 0;
      this.prevRpm = p.idleRpm;
    }
  }

  /** Realistic starter motor crank + engine catch bark when switching cars or starting a drive. */
  playEngineStart(type: EngineType = this.engineType) {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const p = ENGINE_PROFILES[type];
    const now = this.ctx.currentTime;
    const dest = this.engineBus || this.comp || this.masterGain;

    if (type === 'ev_metro') {
      // Clean futuristic EV ready chime & inverter arm hum
      try {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(680, now + 0.17);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.072, now + 0.035);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 0.36);
      } catch {
        // ignore
      }
      return;
    }

    try {
      // 1. Rhythmic starter solenoid crank pulses with brief idle dip so crank never fights running idle
      const cranks = type === 'diesel_turbo' ? 4 : type === 'tuktuk_2s' ? 2 : 3;
      const crankDur = type === 'diesel_turbo' ? 0.108 : 0.082;
      const gap = 0.022;
      const catchTime = now + cranks * (crankDur + gap);
      this.startCrankUntil = catchTime;
      this.startFlareUntil = catchTime + 0.48;

      if (this.engineGain) {
        this.engineGain.gain.cancelScheduledValues(now);
        this.engineGain.gain.setTargetAtTime(0.02, now, 0.025);
      }

      for (let i = 0; i < cranks; i++) {
        const t0 = now + i * (crankDur + gap);
        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        // Triangle + bandpass gives mechanical solenoid whir without harsh sawtooth buzz
        osc.type = type === 'diesel_turbo' ? 'sawtooth' : 'triangle';
        const baseF = type === 'diesel_turbo' ? 62 : type === 'v12' || type === 'v10' ? 92 : 76;
        osc.frequency.setValueAtTime(baseF + i * 7, t0);
        osc.frequency.linearRampToValueAtTime(baseF + 26 + i * 9, t0 + crankDur * 0.72);
        flt.type = 'bandpass';
        flt.frequency.value = type === 'diesel_turbo' ? 250 : 380;
        flt.Q.value = 1.9;
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(type === 'tuktuk_2s' ? 0.085 : 0.105, t0 + 0.016);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + crankDur);
        osc.connect(flt);
        flt.connect(g);
        g.connect(dest);
        osc.start(t0);
        osc.stop(t0 + crankDur + 0.02);
      }

      // 2. Ignition catch bark (smooth combustion flare that settles gracefully into idle)
      const punch = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(Math.max(52, p.bodyFreq * 0.68), catchTime);
      punch.frequency.exponentialRampToValueAtTime(Math.max(30, p.bodyFreq * 0.25), catchTime + 0.26);
      pg.gain.setValueAtTime(0.001, catchTime);
      pg.gain.linearRampToValueAtTime(0.21, catchTime + 0.028);
      pg.gain.exponentialRampToValueAtTime(0.001, catchTime + 0.34);
      punch.connect(pg);
      pg.connect(dest);
      punch.start(catchTime);
      punch.stop(catchTime + 0.36);

      if (this.pinkNoiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(p.bodyFreq * 2.0, catchTime);
        bp.frequency.exponentialRampToValueAtTime(p.bodyFreq * 0.85, catchTime + 0.36);
        bp.Q.value = 1.3;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.001, catchTime);
        ng.gain.linearRampToValueAtTime(0.18, catchTime + 0.032);
        ng.gain.exponentialRampToValueAtTime(0.001, catchTime + 0.42);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        if (this.tunnelSend) ng.connect(this.tunnelSend);
        src.start(catchTime, Math.random() * 0.5, 0.45);
      }
    } catch {
      // ignore
    }
  }

  /** Silence everything while the page is hidden (app switched away / screen off) and bring it back on return. */
  setBackgrounded(backgrounded: boolean) {
    if (!this.ctx) return;
    if (backgrounded) {
      this.ctx.suspend().catch(() => {});
      this.pauseBuiltInTrack();
      return;
    }
    this.ctx
      .resume()
      .then(() => {
        if (this.radioStation > 0 && !this.muted) {
          this.playBuiltInTrack(true);
        }
      })
      .catch(() => {});
  }

  /** Resume suspended AudioContext safely after mobile user gestures or pause return. */
  resumeIfSuspended() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /** Set per-bus mix volumes (0..1) while keeping mute button & radio behavior intact. */
  setVolumes(partial: Partial<AudioMixVolumes>) {
    if (partial.master !== undefined) this.mixVolumes.master = Math.max(0, Math.min(1, partial.master));
    if (partial.engine !== undefined) this.mixVolumes.engine = Math.max(0, Math.min(1, partial.engine));
    if (partial.tire !== undefined) this.mixVolumes.tire = Math.max(0, Math.min(1, partial.tire));
    if (partial.env !== undefined) this.mixVolumes.env = Math.max(0, Math.min(1, partial.env));
    if (partial.sfx !== undefined) this.mixVolumes.sfx = Math.max(0, Math.min(1, partial.sfx));
    if (partial.radio !== undefined) this.mixVolumes.radio = Math.max(0, Math.min(1, partial.radio));
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.78 * this.mixVolumes.master, now, 0.035);
    }
    if (this.engineBus) this.engineBus.gain.setTargetAtTime(this.mixVolumes.engine, now, 0.035);
    if (this.tireBus) this.tireBus.gain.setTargetAtTime(this.mixVolumes.tire, now, 0.035);
    if (this.envBus) this.envBus.gain.setTargetAtTime(this.mixVolumes.env, now, 0.035);
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.mixVolumes.sfx, now, 0.035);
    if (this.builtInWebGain) {
      this.builtInWebGain.gain.setTargetAtTime(this.muted ? 0 : this.builtInVolume * this.mixVolumes.radio, now, 0.035);
    }
    if (this.builtInTrackEl) {
      this.builtInTrackEl.volume = this.muted ? 0 : this.builtInVolume * this.mixVolumes.radio * this.mixVolumes.master;
    }
  }

  getVolumes(): AudioMixVolumes {
    return { ...this.mixVolumes };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.78 * this.mixVolumes.master, this.ctx.currentTime, 0.04);
    }
    if (this.builtInTrackEl) {
      this.builtInTrackEl.volume = muted ? 0 : this.builtInVolume * this.mixVolumes.radio * this.mixVolumes.master;
    }
    if (this.builtInWebGain && this.ctx) {
      this.builtInWebGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.builtInWebGain.gain.setTargetAtTime(muted ? 0 : this.builtInVolume * this.mixVolumes.radio, this.ctx.currentTime, 0.04);
    }
    if (muted) {
      this.stopMonsterVoice();
    }
  }

  update(
    rpm: number,
    gas: boolean,
    nitro: boolean,
    tireSlip: number,
    isBraking = false,
    speedMs = 0,
    surface: 'asphalt' | 'sand' | 'wet' = 'asphalt',
    wetness = 0,
    opts?: {
      redlineRpm?: number;
      isCockpit?: boolean;
      cameraMode?: 0 | 1 | 2;
      throttle?: number;
      absActive?: boolean;
      boost?: number;
      gear?: number | string;
      transmissionType?: 'manual' | 'auto' | 'dct';
      rainIntensity?: number;
      gravel?: boolean;
      windowOpen?: number;
      tuningStage?: number;
      turboTier?: number;
      shiftCut?: boolean;
      airborne?: boolean;
    }
  ) {
    if (!this.ctx || !this.engineGain || !this.filter) return;
    if (this.muted || this.ctx.state !== 'running') return;
    if (!this.coreSrc) {
      this.startCombustionSources(this.engineType);
    }

    // Update smoothly (~70 Hz) so rev climbs, turbo spools, and fuel-cut bounces feel razor crisp & zipper-free.
    const perfNow = performance.now();
    if (this.lastEngineUpdateMs === 0) {
      this.lastEngineUpdateMs = perfNow - 16;
    }
    const dtMs = perfNow - this.lastEngineUpdateMs;
    if (dtMs < 14) return;
    const dt = Math.min(0.1, Math.max(0.012, dtMs * 0.001));
    this.lastEngineUpdateMs = perfNow;

    const now = this.ctx.currentTime;
    const p = ENGINE_PROFILES[this.engineType];
    const isEv = this.engineType === 'ev_metro';
    const isTuk = this.engineType === 'tuktuk_2s';
    const redline = Math.max(4500, opts?.redlineRpm ?? 8000);
    const cranking = now < this.startCrankUntil;
    const flareAmt = now < this.startFlareUntil ? Math.max(0, (this.startFlareUntil - now) / 0.48) : 0;

    // Gentle starter catch flare up to ~1.28x idle that decays naturally into steady idle
    const effectiveRpm = cranking
      ? p.idleRpm * 0.55
      : rpm + flareAmt * p.idleRpm * 0.28;
    const rpmClamped = Math.max(p.idleRpm * 0.52, Math.min(redline * 1.04, effectiveRpm));
    const rpmNorm = Math.min(1, Math.max(0, (rpmClamped - p.idleRpm) / Math.max(1200, redline - p.idleRpm)));
    const spdNorm = Math.min(1, Math.max(0, speedMs / 58));
    const tuningStage = Math.max(0, Math.min(4, opts?.tuningStage ?? 0));
    const turboTier = Math.max(0, Math.min(3, opts?.turboTier ?? 0));

    // 3-mode camera acoustic perspective: 0 = Chase, 1 = Close-up Detail, 2 = Interior Cockpit
    const camMode: 0 | 1 | 2 = opts?.cameraMode ?? (opts?.isCockpit ? 2 : 0);
    const isCockpit = camMode === 2;
    const isCloseUp = camMode === 1;
    const windowOpen = Math.max(0, Math.min(1, opts?.windowOpen ?? 0));

    // Continuous analog throttle (falls back cleanly to boolean gas when omitted)
    const throttlePedal =
      opts?.throttle !== undefined
        ? Math.max(0, Math.min(1, opts.throttle))
        : gas
          ? 1.0
          : 0.0;
    const onGas = throttlePedal > 0.06;

    // Smooth physical throttle load (distinct WOT vs partial throttle vs coasting vs engine braking)
    const targetLoad = nitro
      ? 1.0
      : onGas
        ? 0.22 + throttlePedal * 0.74
        : isBraking
          ? 0.06
          : speedMs > 4
            ? 0.14
            : 0.10;
    const loadRate = targetLoad > this.engineLoad ? 12.5 + throttlePedal * 4 : 6.8;
    this.engineLoad += (targetLoad - this.engineLoad) * Math.min(1, dt * loadRate);

    // Real turbo boost spool inertia (prefers real physics boost when supplied)
    let targetBoost = 0;
    if (p.turboKind === 'turbo' || (p.turboKind === 'none' && turboTier > 0)) {
      if (opts?.boost !== undefined && Number.isFinite(opts.boost)) {
        targetBoost = Math.max(0, Math.min(1.2, opts.boost)) * (1 + turboTier * 0.12);
      } else {
        targetBoost =
          (onGas || nitro) && rpmNorm > 0.14
            ? Math.min(1, (rpmNorm - 0.1) * 1.25 * (0.45 + throttlePedal * 0.65)) * (1 + turboTier * 0.16)
            : 0;
      }
    } else if (p.turboKind === 'supercharger') {
      targetBoost = (onGas || nitro ? 0.28 + throttlePedal * 0.22 : 0.1) + rpmNorm * 0.72;
    } else if (p.turboKind === 'ev') {
      targetBoost = spdNorm * (onGas || isBraking ? 0.85 : 0.28);
    }
    const boostLag = p.turboKind === 'turbo' ? (targetBoost > this.turboBoost ? 5.6 : 10.2) : 16;
    this.turboBoost += (targetBoost - this.turboBoost) * Math.min(1, dt * boostLag);

    // Realistic overrun detection (lift-off deceleration at mid/high RPM opens burbly mid-bass warmth)
    const rpmDeriv = (rpmClamped - this.prevRpm) / dt;
    this.prevRpm = rpmClamped;
    const isOverrun = !onGas && !nitro && rpmNorm > 0.26 && rpmDeriv < -160;

    // Authentic redline fuel-cut rev-limiter bounce (non-EV)
    let limiterMul = 1.0;
    if (!isEv && onGas && rpmNorm > 0.955 && speedMs > 3) {
      this.limiterPhase += dt * (isTuk ? 14 : 25);
      limiterMul = Math.sin(this.limiterPhase * Math.PI * 2) > 0.35 ? 0.4 : 1.0;
    }

    // Brief ignition-cut dip during gearshifts (synced with playShift)
    const shiftMul = opts?.shiftCut || now < this.shiftCutUntil ? 0.24 : 1.0;

    // ===== Drive playbackRate of true combustion firing buffers with organic crankshaft flutter =====
    this.flutterPhase += dt * (isTuk ? 16 : 9.2 + rpmNorm * 13.5);
    const flutterDepth = isEv
      ? 0
      : (isTuk ? 0.015 : this.engineType === 'v8_sc' || this.engineType === 'diesel_turbo' ? 0.01 : 0.005) *
        (1 - rpmNorm * 0.62);
    const rpmFlutter =
      1 + Math.sin(this.flutterPhase) * flutterDepth + Math.sin(this.flutterPhase * 2.37) * (flutterDepth * 0.42);
    const playbackRate = isEv
      ? Math.max(0.18, Math.min(4.6, 0.22 + spdNorm * 2.8))
      : Math.max(0.22, Math.min(5.2, (rpmClamped / p.baseRpm) * rpmFlutter));

    if (this.coreSrc) {
      this.coreSrc.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
    }
    if (this.mechSrc) {
      this.mechSrc.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
    }

    // Fundamental chest-punch sub oscillator tracks true firing frequency (quiet for EV at standstill)
    const firingFreq = isEv
      ? 55 + spdNorm * 210
      : Math.max(26, (rpmClamped / 60) * (p.firingAnglesDeg.length / 2) * rpmFlutter);
    if (this.subOsc) {
      this.subOsc.frequency.setTargetAtTime(Math.min(250, firingFreq * (isEv ? 1 : 0.5)), now, 0.02);
    }

    // Subtle mechanical transmission / differential gear whine tied strictly to wheel speed
    if (this.gearWhineOsc && this.gearWhineGain) {
      const isSportWhine =
        this.engineType === 'v12' ||
        this.engineType === 'v10' ||
        this.engineType === 'v8_fp' ||
        this.engineType === 'flat6' ||
        this.engineType === 'i6_tt' ||
        this.engineType === 'v6_tt';
      const gwAmt = isEv
        ? 0.015 * Math.pow(spdNorm, 0.85)
        : (isSportWhine ? 0.005 : 0.002) * Math.pow(spdNorm, 1.2) * (0.4 + this.engineLoad * 0.6) * shiftMul;
      const gwFreq = isEv ? 240 + spdNorm * 1160 : 210 + spdNorm * 820;
      this.gearWhineOsc.frequency.setTargetAtTime(gwFreq, now, 0.04);
      this.gearWhineGain.gain.setTargetAtTime(
        gwAmt * (isCockpit ? 0.86 : isCloseUp ? 0.7 : 0.54),
        now,
        0.05
      );
    }

    // Balance rich low exhaust body vs clean soaring high-RPM header harmonics
    const coreMix = isEv ? Math.min(0.45, spdNorm * 0.65) : 0.96 - rpmNorm * 0.14;
    const mechMix = isEv
      ? Math.min(0.32, spdNorm * 0.42)
      : (0.14 + rpmNorm * 0.40 + this.engineLoad * 0.25 + tuningStage * 0.042) * (isOverrun ? 0.84 : 1);
    const subMix = isEv
      ? spdNorm * 0.06
      : p.subWeight * (0.58 + (1 - rpmNorm) * 0.34 + this.engineLoad * 0.24) * 0.55;

    this.coreGain?.gain.setTargetAtTime(coreMix, now, 0.028);
    this.mechGain?.gain.setTargetAtTime(mechMix, now, 0.028);
    this.subGain?.gain.setTargetAtTime(subMix, now, 0.028);

    // Exhaust saturation warmth via pre-cached curve table (zero Float32Array allocations!)
    const desiredDrive =
      (p.driveBase + (p.driveLoad - p.driveBase) * this.engineLoad * 0.58 + (nitro ? 0.22 : 0)) * 0.94;
    if (this.exhaustShaper && Math.abs(desiredDrive - this.currentDriveCurveAmt) > 0.14) {
      this.currentDriveCurveAmt = desiredDrive;
      this.exhaustShaper.curve = makeWarmSaturationCurve(desiredDrive);
    }

    // Dynamic exhaust lowpass & muffler formants
    const tunedBright = 1 + tuningStage * 0.065;
    const cutoff = isEv
      ? p.cutoffIdle + spdNorm * p.cutoffRedline + this.engineLoad * p.cutoffLoadBoost * spdNorm
      : Math.min(
          7400,
          (p.cutoffIdle * 0.96 +
            Math.pow(rpmNorm, 0.9) * (p.cutoffRedline - p.cutoffIdle) * 0.92 +
            this.engineLoad * p.cutoffLoadBoost * 0.9 +
            (nitro ? 550 : 0)) *
            tunedBright
        );
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.028);
    this.filter.Q.setTargetAtTime(isTuk ? 1.5 : 0.68 + this.engineLoad * 0.3, now, 0.036);

    if (this.midBodyFilter) {
      this.midBodyFilter.frequency.setTargetAtTime(p.bodyFreq + rpmNorm * 125, now, 0.038);
      this.midBodyFilter.gain.setTargetAtTime(
        p.bodyGain * 0.92 + 0.7 + (isOverrun ? 2.2 : 0) + this.engineLoad * 1.45,
        now,
        0.038
      );
    }
    if (this.raspFilter) {
      this.raspFilter.frequency.setTargetAtTime(p.raspFreq + rpmNorm * 520, now, 0.038);
      this.raspFilter.gain.setTargetAtTime(
        (p.raspGain * 0.72 + 0.55) *
          (0.32 + rpmNorm * 0.72 + this.engineLoad * 0.32) *
          (isCloseUp ? 1.16 : 1.0),
        now,
        0.038
      );
    }
    if (this.exhaustShelf) {
      this.exhaustShelf.gain.setTargetAtTime(isEv ? -3.0 : -6.2 + rpmNorm * 2.0, now, 0.055);
    }
    if (this.cabinFilter) {
      // Natural cabin isolation in cockpit (respects optional windowOpen), clearer presence in close-up
      const cockpitCutoff = 2350 + windowOpen * 4200;
      const targetCabin = isCockpit ? cockpitCutoff : isCloseUp ? 12400 : 10200;
      this.cabinFilter.frequency.setTargetAtTime(targetCabin, now, 0.07);
    }
    if (this.exhaustSpaceGain) {
      this.exhaustSpaceGain.gain.setTargetAtTime(
        isCockpit ? 0.06 + windowOpen * 0.05 : isCloseUp ? 0.17 + this.engineLoad * 0.07 : 0.13 + this.engineLoad * 0.06,
        now,
        0.08
      );
    }

    // Tight airbox induction bark under throttle
    if (this.intakeGain && this.intakeFilter) {
      const intakeLevel = isEv
        ? 0
        : p.intakeGain *
          0.54 *
          (0.06 + this.engineLoad * 0.94) *
          (0.24 + rpmNorm * 0.76) *
          (1 + tuningStage * 0.1) *
          (isCockpit ? 0.88 + windowOpen * 0.1 : isCloseUp ? 1.08 : 0.86) *
          limiterMul;
      this.intakeFilter.frequency.setTargetAtTime(
        p.intakeFreqBase + rpmNorm * (p.intakeFreqSpan * 0.82) + this.engineLoad * 240,
        now,
        0.04
      );
      this.intakeGain.gain.setTargetAtTime(intakeLevel, now, 0.045);
    }

    // Authentic engine-braking overrun texture when lifting off throttle at mid/high RPM
    const overrunBurble = isOverrun && !isEv ? 1 + Math.sin(this.flutterPhase * 1.9) * 0.06 : 1.0;
    const camEngGain = isCockpit ? 0.84 + windowOpen * 0.1 : isCloseUp ? 1.08 : 1.0;
    const rawLevel = cranking
      ? 0.02
      : isEv
        ? spdNorm * 0.17 + (isBraking && speedMs > 3 ? 0.035 : 0) + this.engineLoad * spdNorm * 0.05
        : p.baseVolume *
          1.16 *
          (0.35 + rpmNorm * 0.37 + this.engineLoad * 0.30 + (nitro ? 0.12 : 0)) *
          (1 + tuningStage * 0.045) *
          overrunBurble;
    this.engineGain.gain.setTargetAtTime(
      Math.min(0.75, rawLevel * limiterMul * shiftMul * camEngGain),
      now,
      cranking ? 0.03 : shiftMul < 1 ? 0.01 : 0.036
    );

    // Dual-layer Forced Induction: Turbo spool whistle / Supercharger twin-screw whine / EV Dual-Inverter
    if (this.oscTurbo && this.turboGain && this.turboFilter) {
      const hasFI = p.turboKind !== 'none' || turboTier > 0;
      if (hasFI) {
        const effTurboVol =
          p.turboKind === 'none' ? 0.03 + turboTier * 0.014 : p.turboVol * (1 + turboTier * 0.16);
        const effBase = p.turboKind === 'none' ? 1280 : p.turboPitchBase;
        const effSpan = p.turboKind === 'none' ? 2550 : p.turboPitchSpan;
        const freq = isEv
          ? effBase + spdNorm * effSpan + (isBraking && speedMs > 3 ? -95 : 0)
          : p.turboKind === 'supercharger'
            ? effBase + rpmNorm * effSpan
            : effBase + this.turboBoost * effSpan * 0.65 + rpmNorm * effSpan * 0.35;
        this.oscTurbo.frequency.setTargetAtTime(Math.max(180, freq), now, 0.045);
        if (this.oscTurboHarm) {
          const harmMult = p.turboKind === 'supercharger' ? 1.5 : p.turboKind === 'ev' ? 2.0 : 1.34;
          this.oscTurboHarm.frequency.setTargetAtTime(Math.max(240, freq * harmMult), now, 0.045);
        }
        this.turboFilter.frequency.setTargetAtTime(Math.max(380, freq * 1.12), now, 0.05);
        const activeBoost =
          p.turboKind === 'ev'
            ? spdNorm * (onGas || isBraking ? 0.85 : 0.32)
            : Math.max(0, this.turboBoost);
        const turboCamScale = isCockpit ? 0.66 + windowOpen * 0.25 : isCloseUp ? 1.2 : 1.0;
        this.turboGain.gain.setTargetAtTime(effTurboVol * activeBoost * turboCamScale, now, 0.055);
      } else {
        this.turboGain.gain.setTargetAtTime(0, now, 0.06);
      }
      if (this.turboHissGain && this.turboHissFilter) {
        const hissAmt =
          (p.turboKind === 'turbo' || (p.turboKind === 'none' && turboTier > 0)) && this.turboBoost > 0.05
            ? (p.turboHissVol || 0.04) *
              0.52 *
              Math.max(0, this.turboBoost) *
              (1 + turboTier * 0.16) *
              (isCloseUp ? 1.18 : isCockpit ? 0.58 + windowOpen * 0.3 : 1.0)
            : 0;
        this.turboHissFilter.frequency.setTargetAtTime(2400 + Math.max(0, this.turboBoost) * 1650, now, 0.05);
        this.turboHissGain.gain.setTargetAtTime(hissAmt, now, 0.06);
      }
    }

    const isAirborne = Boolean(opts?.airborne);
    const cabinEnvAtten = isCockpit ? 0.62 + windowOpen * 0.3 : 1.0;

    // Realistic dual-band tire screech (muted when airborne or stopped, attenuated inside cockpit)
    const slipClamped = isAirborne || speedMs < 1.2 ? 0 : Math.min(1, Math.max(0, tireSlip));
    const asphaltSlipScale =
      surface === 'sand' ? 0.14 : Math.max(0.4, 1 - wetness * 0.55) * cabinEnvAtten;
    if (this.screechBand) {
      this.screechBand.frequency.setTargetAtTime(760 + spdNorm * 240 + slipClamped * 160, now, 0.04);
    }
    if (this.screechGain) {
      this.screechGain.gain.setTargetAtTime(slipClamped * 0.095 * asphaltSlipScale, now, 0.04);
    }
    if (this.screechHiBand) {
      this.screechHiBand.frequency.setTargetAtTime(1520 + spdNorm * 420 + slipClamped * 220, now, 0.04);
    }
    if (this.screechHiGain) {
      const hiAmt = Math.max(0, slipClamped - 0.18) * 0.072 * asphaltSlipScale;
      this.screechHiGain.gain.setTargetAtTime(hiAmt, now, 0.04);
    }

    // Desert sand vs gravel granular crunch under tires
    if (this.sandGain && this.sandFilter) {
      const isGravel = Boolean(opts?.gravel);
      const sandActive = !isAirborne && (surface === 'sand' || isGravel) && speedMs > 1.2;
      const sandNorm = Math.min(1, speedMs / 30);
      this.sandFilter.frequency.setTargetAtTime(
        (isGravel ? 680 : 380) + sandNorm * (isGravel ? 620 : 480) + slipClamped * 220,
        now,
        0.05
      );
      this.sandFilter.Q.setTargetAtTime(isGravel ? 1.45 : 0.95, now, 0.05);
      this.sandGain.gain.setTargetAtTime(
        sandActive
          ? (0.04 + sandNorm * (isGravel ? 0.072 : 0.062) + slipClamped * 0.04) * cabinEnvAtten
          : 0,
        now,
        0.06
      );
    }

    // Wet asphalt water tire spray hiss (silent when dry/stopped/airborne)
    if (this.wetGain && this.wetFilter) {
      const wetStrength = surface === 'sand' ? 0 : Math.min(1, Math.max(0, wetness));
      const wetActive = !isAirborne && wetStrength > 0.12 && speedMs > 3.5;
      const wetNorm = Math.min(1, speedMs / 44);
      this.wetFilter.frequency.setTargetAtTime(1500 + wetNorm * 1100, now, 0.06);
      this.wetGain.gain.setTargetAtTime(
        wetActive ? wetStrength * wetNorm * 0.048 * cabinEnvAtten : 0,
        now,
        0.07
      );
    }

    // Brake pad friction + genuine hydraulic ABS pulse tied strictly to physics absActive flag!
    if (this.brakeGain && this.brakeFilter) {
      const activeBrake = !isAirborne && isBraking && speedMs > 3.2;
      if (activeBrake) {
        const absOn = Boolean(opts?.absActive);
        let absMod = 1.0;
        if (absOn) {
          this.absPulsePhase += dt * 16.5; // realistic ~16 Hz hydraulic ABS modulation
          absMod = Math.sin(this.absPulsePhase * Math.PI * 2) > 0 ? 1.32 : 0.28;
        }
        const brakeStrength = Math.min(1, speedMs / 30);
        this.brakeFilter.frequency.setTargetAtTime(
          (absOn ? 240 : 320) + brakeStrength * (absOn ? 380 : 420),
          now,
          0.035
        );
        this.brakeGain.gain.setTargetAtTime(
          0.085 * brakeStrength * absMod * (isCockpit ? 0.85 : 1.0),
          now,
          absOn ? 0.014 : 0.045
        );
      } else {
        this.brakeGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }

    if (this.nitroGain && this.nitroFilter) {
      this.nitroFilter.frequency.setTargetAtTime(nitro ? 540 + rpmNorm * 340 : 400, now, 0.055);
      this.nitroGain.gain.setTargetAtTime(nitro ? 0.088 : 0, now, 0.05);
    }

    // Subtle high-speed aerodynamic wind rush (attenuated naturally inside cockpit)
    if (this.windGain && this.windFilter) {
      const windNorm = Math.min(1, Math.max(0, (speedMs - (isAirborne ? 14 : 24)) / 74));
      const airBoost = isAirborne ? 1.55 : 1.0;
      const windCam = isCockpit ? 0.0085 + windowOpen * 0.012 : 0.02;
      this.windFilter.frequency.setTargetAtTime(190 + windNorm * 320 + (isAirborne ? 110 : 0), now, 0.09);
      this.windGain.gain.setTargetAtTime(windNorm * windNorm * windCam * airBoost, now, 0.1);
    }

    // Continuous rain ambiance bed scaled by rainIntensity (muffled naturally inside cockpit)
    if (this.rainGain && this.rainFilter) {
      const rainAmt = Math.max(0, Math.min(1, opts?.rainIntensity ?? 0));
      const rainCutoff = isCockpit ? 980 + windowOpen * 1200 : 2100 + rainAmt * 650;
      this.rainFilter.frequency.setTargetAtTime(rainCutoff, now, 0.12);
      this.rainGain.gain.setTargetAtTime(
        rainAmt * (isCockpit ? 0.032 + windowOpen * 0.025 : 0.055),
        now,
        0.15
      );
    }

    // Warm asphalt rolling hum + higher-frequency wet water-spray texture (muted cleanly when airborne or stopped!)
    if (this.roadGain && this.roadFilter) {
      const rollNorm = Math.min(1, Math.max(0, speedMs / 58));
      const paved = !isAirborne && !opts?.gravel && (surface === 'asphalt' || surface === 'wet') && speedMs > 0.8;
      const wetTone = Math.max(0, Math.min(1, wetness));
      this.roadFilter.frequency.setTargetAtTime(220 + rollNorm * 300 + wetTone * 440, now, 0.08);
      this.roadGain.gain.setTargetAtTime(
        paved ? rollNorm * rollNorm * (0.022 + wetTone * 0.022) * cabinEnvAtten : 0,
        now,
        isAirborne ? 0.06 : 0.12
      );
    }
  }

  /** Transmission-aware upshift/downshift audio with mechanical clunk, debounce guard, and rev-match bark. */
  playShift(kind: 'up' | 'down', trans: 'manual' | 'auto' | 'dct' = 'dct', intensity = 0.75) {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro') return;
    const perfNow = performance.now();
    if (perfNow - this.lastShiftAtMs < 95) return;
    this.lastShiftAtMs = perfNow;

    try {
      const now = this.ctx.currentTime;
      const p = ENGINE_PROFILES[this.engineType];
      const str = Math.min(1.3, Math.max(0.2, intensity));
      const dest = this.engineBus || this.comp || this.masterGain;

      // Transmission-matched ignition-cut dip duration
      const cutSec =
        kind === 'down'
          ? 0.045
          : trans === 'manual'
            ? 0.135
            : trans === 'auto'
              ? 0.105
              : 0.055;
      this.shiftCutUntil = Math.max(this.shiftCutUntil, now + cutSec);

      // Subtle mechanical selector/synchro clunk for both manual & DCT
      const clunk = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      clunk.type = 'triangle';
      clunk.frequency.setValueAtTime(kind === 'down' ? 190 : 145, now);
      clunk.frequency.exponentialRampToValueAtTime(kind === 'down' ? 78 : 58, now + 0.055);
      cg.gain.setValueAtTime(0.001, now);
      cg.gain.linearRampToValueAtTime((trans === 'manual' ? 0.095 : 0.062) * str, now + 0.005);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      clunk.connect(cg);
      cg.connect(dest);
      clunk.start(now);
      clunk.stop(now + 0.065);

      if (kind === 'up') {
        if (trans === 'auto') return; // smooth torque-converter upshift stays subtle
        const barkScale = trans === 'dct' ? 1.0 : 0.72;
        this.playShiftPop(str * barkScale);
      } else {
        // Distinct rev-match throttle blip + tight exhaust bark on downshift
        if (this.engineType !== 'tuktuk_2s') {
          const tBlip = now + 0.018;
          const blip = this.ctx.createOscillator();
          const bg = this.ctx.createGain();
          blip.type = 'sine';
          blip.frequency.setValueAtTime(p.popPitch * 0.95, tBlip);
          blip.frequency.exponentialRampToValueAtTime(p.popPitch * 1.42, tBlip + 0.055);
          blip.frequency.exponentialRampToValueAtTime(p.popPitch * 0.65, tBlip + 0.14);
          bg.gain.setValueAtTime(0.001, tBlip);
          bg.gain.linearRampToValueAtTime(0.11 * str * Math.max(0.4, p.popPunch), tBlip + 0.015);
          bg.gain.exponentialRampToValueAtTime(0.001, tBlip + 0.155);
          blip.connect(bg);
          bg.connect(dest);
          if (this.tunnelSend) bg.connect(this.tunnelSend);
          blip.start(tBlip);
          blip.stop(tBlip + 0.165);

          this.playExhaustCrackle(2);
        }
      }
    } catch {
      // ignore
    }
  }

  /** Punchy real DCT exhaust shift bark (warm sub pressure thump + clean filtered crack + tunnel echo). */
  playShiftPop(intensity = 0.75) {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro') return;
    try {
      const now = this.ctx.currentTime;
      const p = ENGINE_PROFILES[this.engineType];
      const str = Math.min(1.35, Math.max(0.25, intensity)) * Math.max(0.4, p.popPunch);
      const dest = this.engineBus || this.comp || this.masterGain;
      this.shiftCutUntil = Math.max(this.shiftCutUntil, now + 0.058);

      // 1. Deep resonant exhaust pressure thump
      const thump = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(p.popPitch * 0.82 + Math.random() * 14, now);
      thump.frequency.exponentialRampToValueAtTime(38, now + 0.115);
      tg.gain.setValueAtTime(0.001, now);
      tg.gain.linearRampToValueAtTime(0.22 * str, now + 0.007);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.135);
      thump.connect(tg);
      tg.connect(dest);
      if (this.tunnelSend) tg.connect(this.tunnelSend);
      thump.start(now);
      thump.stop(now + 0.145);

      // 2. Clean pink-filtered unburned-fuel bark (warm, zero harsh white-noise static)
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((p.popPitch * 1.9 + 170) * p.crackleBrightness, now);
      bp.frequency.exponentialRampToValueAtTime(140, now + 0.105);
      bp.Q.value = 1.45;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18 * str, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      if (this.tunnelSend) g.connect(this.tunnelSend);
      src.start(now, Math.random() * 0.8, 0.135);
    } catch {
      // ignore
    }
  }

  /** Realistic boost-gated turbo wastegate flutter OR supercharger bypass rush (unique per engine). */
  playTurboBlowOff(intensity = 0.75, boostHint?: number) {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro' || this.engineType === 'tuktuk_2s') return;
    const effBoost = boostHint !== undefined ? Math.max(this.turboBoost, boostHint) : this.turboBoost;
    if (this.engineType !== 'v8_sc' && effBoost < 0.22) return;
    const perfNow = performance.now();
    if (perfNow - this.lastBovAtMs < 180) return;
    this.lastBovAtMs = perfNow;

    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.25, Math.max(0.25, intensity)) * Math.min(1.15, 0.55 + effBoost * 0.65);
      const dest = this.engineBus || this.comp || this.masterGain;
      const isSC = this.engineType === 'v8_sc';
      const isDiesel = this.engineType === 'diesel_turbo';
      const isFlat6 = this.engineType === 'flat6';
      const pulses = isSC
        ? [0]
        : isDiesel
          ? [0, 0.088, 0.176]
          : isFlat6
            ? [0, 0.062, 0.124]
            : [0, 0.068, 0.136, 0.205];
      const baseFreq = isSC ? 2300 : isDiesel ? 2550 : isFlat6 ? 3550 : 3250;
      const qVal = isSC ? 2.2 : isDiesel ? 3.4 : isFlat6 ? 4.8 : 4.2;

      pulses.forEach((offset, idx) => {
        if (!this.ctx || !this.pinkNoiseBuf || !this.masterGain) return;
        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(baseFreq - idx * 340, now + offset);
        bp.frequency.exponentialRampToValueAtTime(isSC ? 1100 : 1220, now + offset + 0.085);
        bp.Q.value = qVal;
        const g = this.ctx.createGain();
        const peak = (isSC ? 0.08 : isDiesel ? 0.095 : 0.115) * str * Math.pow(0.74, idx);
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(peak, now + offset + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + (isSC ? 0.14 : 0.085));
        src.connect(bp);
        bp.connect(g);
        g.connect(dest);
        if (this.tunnelSend) g.connect(this.tunnelSend);
        src.start(now + offset, Math.random() * 0.9, 0.15);
      });
    } catch {
      // ignore
    }
  }

  /** Realistic warm multi-pop exhaust overrun crackle & burble tuned to the active engine's tone. */
  playExhaustCrackle(count = 3) {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro') return;
    const perfNow = performance.now();
    if (perfNow - this.lastCrackleAtMs < 140) return;
    this.lastCrackleAtMs = perfNow;
    try {
      const now = this.ctx.currentTime;
      const p = ENGINE_PROFILES[this.engineType];
      const dest = this.engineBus || this.comp || this.masterGain;
      const pops = Math.min(4, Math.max(1, count));
      let offset = 0;
      for (let i = 0; i < pops; i++) {
        offset += i === 0 ? 0 : 0.058 + Math.random() * 0.062;
        const t0 = now + offset;
        const decayAmp = (0.72 + Math.random() * 0.24) * (1 - i * 0.14) * Math.max(0.45, p.popPunch);

        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(p.popPitch * (0.68 + Math.random() * 0.22), t0);
        sub.frequency.exponentialRampToValueAtTime(38, t0 + 0.068);
        sg.gain.setValueAtTime(0.001, t0);
        sg.gain.linearRampToValueAtTime(0.11 * decayAmp, t0 + 0.005);
        sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
        sub.connect(sg);
        sg.connect(dest);
        if (this.tunnelSend) sg.connect(this.tunnelSend);
        sub.start(t0);
        sub.stop(t0 + 0.082);

        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime((240 + Math.random() * 260) * p.crackleBrightness, t0);
        bp.Q.value = 1.65;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.11 * decayAmp, t0 + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.072);
        src.connect(bp);
        bp.connect(g);
        g.connect(dest);
        if (this.tunnelSend) g.connect(this.tunnelSend);
        src.start(t0, Math.random() * 0.9, 0.082);
      }
    } catch {
      // ignore
    }
  }

  playSuspensionThump(strength = 0.6) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.4, Math.max(0.2, strength));
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(84 + str * 14, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.18);
      g.gain.setValueAtTime(Math.min(0.38, 0.22 * str), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g);
      g.connect(this.comp || this.masterGain);
      osc.start(now);
      osc.stop(now + 0.22);

      if (this.pinkNoiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(260, now);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.14 * str, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(lp);
        lp.connect(ng);
        ng.connect(this.comp || this.masterGain);
        src.start(now, Math.random() * 0.7, 0.15);
      }
    } catch {
      // ignore
    }
  }

  playNearMissWhoosh(speedFactor = 0.8) {
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf || this.muted) return;
    const perfNow = performance.now();
    if (perfNow - this.lastNearMissAtMs < 240) return;
    this.lastNearMissAtMs = perfNow;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.3, Math.max(0.35, speedFactor));
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450 * str, now);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.24);
      bp.Q.value = 1.7;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.2 * str, now + 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus || this.comp || this.masterGain);
      src.start(now, Math.random() * 0.6, 0.28);
    } catch {
      // ignore
    }
  }

  playNitroIgnite() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(106, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.24);
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g);
      g.connect(this.comp || this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);

      if (this.pinkNoiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(380, now);
        bp.frequency.exponentialRampToValueAtTime(1650, now + 0.18);
        bp.Q.value = 1.1;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.001, now);
        ng.gain.linearRampToValueAtTime(0.21, now + 0.03);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.comp || this.masterGain);
        src.start(now, Math.random() * 0.5, 0.27);
      }
    } catch {
      // ignore
    }
  }

  private monsterRumble: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private monsterVoiceBuffers: Record<'approach' | 'grab', AudioBuffer | null> = {
    approach: null,
    grab: null,
  };
  private monsterVoiceRaws: Record<'approach' | 'grab', ArrayBuffer | null> = {
    approach: null,
    grab: null,
  };
  private monsterVoicePromises: Record<'approach' | 'grab', Promise<void> | null> = {
    approach: null,
    grab: null,
  };
  private monsterVoiceEls: Record<'approach' | 'grab', HTMLAudioElement | null> = {
    approach: null,
    grab: null,
  };
  private monsterVoiceSource: AudioBufferSourceNode | null = null;
  private monsterDuckTimer: number | null = null;
  private monsterVoiceLastMs = 0;
  private monsterSpeakingFallback = false;
  private readonly monsterVoiceMeta: Record<'approach' | 'grab', { file: string; text: string }> = {
    approach: {
      file: 'assets/monster_harkabak.mp3',
      text: 'هَرْكَبَكْ يَا مُسَابِق',
    },
    grab: {
      file: 'assets/monster_rakebtak.mp3',
      text: 'رِكِبْتَكْ يَا مُسَابِق',
    },
  };

  private getMonsterVoiceUrl(kind: 'approach' | 'grab'): string {
    const file = this.monsterVoiceMeta[kind].file;
    const rawBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const rel = `${base}${file}`;
    const baseHref =
      typeof document !== 'undefined' && document.baseURI
        ? document.baseURI
        : typeof window !== 'undefined' && window.location?.href
          ? window.location.href
          : '';
    if (baseHref) {
      try {
        return new URL(file, baseHref).href;
      } catch {
        return rel;
      }
    }
    return rel;
  }

  private duckRadioForMonsterVoice(active: boolean, restoreDelayMs = 3100): void {
    if (this.monsterDuckTimer !== null) {
      window.clearTimeout(this.monsterDuckTimer);
      this.monsterDuckTimer = null;
    }
    if (this.muted) return;
    const targetVol = active ? this.builtInVolume * 0.22 : this.builtInVolume;
    if (this.builtInWebGain && this.ctx) {
      this.builtInWebGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.builtInWebGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, active ? 0.05 : 0.28);
    }
    if (this.builtInTrackEl) {
      this.builtInTrackEl.volume = targetVol;
    }
    if (active && typeof window !== 'undefined') {
      this.monsterDuckTimer = window.setTimeout(() => {
        this.monsterDuckTimer = null;
        this.duckRadioForMonsterVoice(false);
      }, restoreDelayMs);
    }
  }

  private async decodeMonsterVoiceRaw(kind: 'approach' | 'grab'): Promise<AudioBuffer | null> {
    if (this.monsterVoiceBuffers[kind]) return this.monsterVoiceBuffers[kind];
    const raw = this.monsterVoiceRaws[kind];
    if (!this.ctx || !raw) return null;
    try {
      const stripped = this.stripId3v2(raw.slice(0));
      const decoded = await this.ctx.decodeAudioData(stripped);
      this.monsterVoiceBuffers[kind] = decoded;
      return decoded;
    } catch {
      try {
        const decoded = await this.ctx.decodeAudioData(raw.slice(0));
        this.monsterVoiceBuffers[kind] = decoded;
        return decoded;
      } catch {
        return null;
      }
    }
  }

  private ensureMonsterVoiceEl(kind: 'approach' | 'grab'): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.monsterVoiceEls[kind]) {
      try {
        const el = new Audio(this.getMonsterVoiceUrl(kind));
        el.preload = 'auto';
        el.volume = 1;
        this.monsterVoiceEls[kind] = el;
      } catch {
        return null;
      }
    }
    return this.monsterVoiceEls[kind];
  }

  private warmMonsterVoiceKind(kind: 'approach' | 'grab'): void {
    this.ensureMonsterVoiceEl(kind);
    if (this.monsterVoiceBuffers[kind] || this.monsterVoicePromises[kind] || typeof fetch === 'undefined') return;
    const url = this.getMonsterVoiceUrl(kind);
    this.monsterVoicePromises[kind] = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        this.monsterVoiceRaws[kind] = await res.arrayBuffer();
        await this.decodeMonsterVoiceRaw(kind);
      } catch {
        // Fallback to HTML5 Audio / Web Speech API if fetch is unavailable.
      } finally {
        this.monsterVoicePromises[kind] = null;
      }
    })();
  }

  /** Preload both horror-sculpted Arabic monster voice clips ("هركبك يا مسابق" & "ركبتك يا مسابق"). */
  warmMonsterVoice(): void {
    this.warmMonsterVoiceKind('approach');
    this.warmMonsterVoiceKind('grab');
  }

  private stopMonsterVoice(): void {
    if (this.monsterVoiceSource) {
      try {
        this.monsterVoiceSource.stop();
        this.monsterVoiceSource.disconnect();
      } catch {
        // ignore
      }
      this.monsterVoiceSource = null;
    }
    for (const kind of ['approach', 'grab'] as const) {
      const el = this.monsterVoiceEls[kind];
      if (el) {
        try {
          el.pause();
          el.currentTime = 0;
        } catch {
          // ignore
        }
      }
    }
    if (
      this.monsterSpeakingFallback &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      this.monsterSpeakingFallback = false;
    }
    this.duckRadioForMonsterVoice(false);
  }

  private playMonsterHtmlFallback(power: number, kind: 'approach' | 'grab'): boolean {
    if (this.muted) return false;
    const el = this.ensureMonsterVoiceEl(kind);
    if (!el) return false;
    try {
      this.stopMonsterVoice();
      el.currentTime = 0;
      el.playbackRate = Math.max(0.9, Math.min(1.02, 0.98 - (power - 0.85) * 0.08));
      el.volume = 1;
      el.onended = () => {
        this.duckRadioForMonsterVoice(false);
      };
      this.duckRadioForMonsterVoice(true, 3200);
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this.speakMonsterFallback(power, kind);
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  private speakMonsterFallback(power: number, kind: 'approach' | 'grab'): void {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(this.monsterVoiceMeta[kind].text);
      const voices = synth.getVoices ? synth.getVoices() : [];
      const arVoice =
        voices.find((v) => v.lang?.toLowerCase().startsWith('ar-eg')) ||
        voices.find((v) => v.lang?.toLowerCase().startsWith('ar'));
      if (arVoice) utter.voice = arVoice;
      utter.lang = arVoice?.lang || 'ar-EG';
      utter.pitch = 0.2;
      utter.rate = 0.82;
      utter.volume = Math.min(1, 0.9 + power * 0.1);
      utter.onend = () => {
        this.monsterSpeakingFallback = false;
        this.duckRadioForMonsterVoice(false);
      };
      utter.onerror = () => {
        this.monsterSpeakingFallback = false;
        this.duckRadioForMonsterVoice(false);
      };
      this.monsterSpeakingFallback = true;
      this.duckRadioForMonsterVoice(true, 3400);
      synth.speak(utter);
    } catch {
      this.monsterSpeakingFallback = false;
      this.duckRadioForMonsterVoice(false);
    }
  }

  private startMonsterBufferSource(buf: AudioBuffer, power: number, kind: 'approach' | 'grab'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    this.stopMonsterVoice();
    try {
      const ctx = this.ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      // Subtle menacing pitch shift per encounter while preserving crisp Arabic intelligibility.
      src.playbackRate.value = Math.max(0.9, Math.min(1.02, 0.98 - (power - 0.85) * 0.08));

      const gain = ctx.createGain();
      gain.gain.value = Math.min(1.88, (kind === 'grab' ? 1.56 : 1.42) + power * 0.26);

      // Connect directly to masterGain so the compressor never ducks the spoken words.
      src.connect(gain);
      gain.connect(this.masterGain);
      this.duckRadioForMonsterVoice(true, Math.ceil((buf.duration / src.playbackRate.value) * 1000) + 400);
      src.onended = () => {
        if (this.monsterVoiceSource === src) {
          this.monsterVoiceSource = null;
          this.duckRadioForMonsterVoice(false);
        }
      };
      this.monsterVoiceSource = src;
      src.start(ctx.currentTime + 0.01);
    } catch {
      if (!this.playMonsterHtmlFallback(power, kind)) {
        this.speakMonsterFallback(power, kind);
      }
    }
  }

  private playMonsterVoiceClip(power: number, kind: 'approach' | 'grab'): void {
    const nowMs = Date.now();
    // Always let the grab line ("ركبتك يا مسابق") cut in immediately over an earlier approach taunt.
    if (kind !== 'grab' && nowMs - this.monsterVoiceLastMs < 1400) return;
    this.monsterVoiceLastMs = nowMs;

    const cached = this.monsterVoiceBuffers[kind];
    if (cached && this.ctx) {
      this.startMonsterBufferSource(cached, power, kind);
      return;
    }
    if (this.monsterVoiceRaws[kind] && this.ctx) {
      void this.decodeMonsterVoiceRaw(kind).then((buf) => {
        if (buf && !this.muted) {
          this.startMonsterBufferSource(buf, power, kind);
        } else if (!this.playMonsterHtmlFallback(power, kind)) {
          this.speakMonsterFallback(power, kind);
        }
      });
      return;
    }
    this.warmMonsterVoiceKind(kind);
    if (!this.playMonsterHtmlFallback(power, kind)) {
      this.speakMonsterFallback(power, kind);
    }
  }

  /** Continuous low growl that gets louder as the monster gets closer (0..1). */
  setMonsterProximity(level: number) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const ctx = this.ctx;
      if (!this.monsterRumble) {
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 220;
        osc.type = 'sawtooth';
        osc2.type = 'square';
        osc.frequency.value = 38;
        osc2.frequency.value = 57;
        gain.gain.value = 0;
        osc.connect(lp);
        osc2.connect(lp);
        lp.connect(gain);
        gain.connect(this.comp || this.masterGain);
        osc.start();
        osc2.start();
        this.monsterRumble = { osc, osc2, gain };
      }
      const t = ctx.currentTime;
      const l = Math.max(0, Math.min(1, level));
      this.monsterRumble.gain.gain.setTargetAtTime(l * 0.24, t, 0.15);
      this.monsterRumble.osc.frequency.setTargetAtTime(34 + l * 16 + Math.random() * 3, t, 0.1);
      this.monsterRumble.osc2.frequency.setTargetAtTime(51 + l * 22 + Math.random() * 4, t, 0.1);
    } catch {
      // ignore
    }
  }

  stopMonsterAudio() {
    this.stopMonsterVoice();
    if (!this.monsterRumble || !this.ctx) return;
    try {
      this.monsterRumble.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      const r = this.monsterRumble;
      window.setTimeout(() => {
        try { r.osc.stop(); r.osc2.stop(); } catch { /* ignore */ }
      }, 600);
    } catch {
      // ignore
    }
    this.monsterRumble = null;
  }

  /** Monster speaks "هركبك يا مسابق" when approaching or "ركبتك يا مسابق" on grab over a dark horror bed. */
  playMonsterRoar(power = 1, kind: 'approach' | 'grab' = 'approach') {
    if (this.muted) return;
    const p = Math.max(0.25, Math.min(1.25, power));
    this.playMonsterVoiceClip(p, kind);

    if (!this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const dur = 2.4 + p * 0.4;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(512);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * 3.8);
      }
      shaper.curve = curve;

      // Deep abyssal sub-growl kept strictly below speech frequencies for maximum horror & clarity.
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 170;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, now);
      out.gain.exponentialRampToValueAtTime((kind === 'grab' ? 0.34 : 0.25) * p, now + 0.12);
      out.gain.setValueAtTime((kind === 'grab' ? 0.26 : 0.19) * p, now + dur * 0.62);
      out.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      shaper.connect(lp);
      lp.connect(out);
      out.connect(this.comp || this.masterGain);

      const growl = ctx.createOscillator();
      growl.type = 'sawtooth';
      growl.frequency.setValueAtTime(kind === 'grab' ? 52 : 40, now);
      growl.frequency.linearRampToValueAtTime(kind === 'grab' ? 32 : 56, now + dur * 0.4);
      growl.frequency.linearRampToValueAtTime(28, now + dur);
      const trem = ctx.createOscillator();
      const tremG = ctx.createGain();
      trem.frequency.value = 16;
      tremG.gain.value = 12;
      trem.connect(tremG);
      tremG.connect(growl.frequency);
      const gg = ctx.createGain();
      gg.gain.value = 0.85;
      growl.connect(gg);
      gg.connect(shaper);

      // Faint eerie horror breath far above Arabic vocal mids so it adds chills without masking words.
      if (this.noiseBuf) {
        const nz = ctx.createBufferSource();
        nz.buffer = this.noiseBuf;
        nz.loop = true;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 4200;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, now);
        ng.gain.exponentialRampToValueAtTime(0.065 * p, now + 0.2);
        ng.gain.exponentialRampToValueAtTime(0.0008, now + dur);
        nz.connect(hp);
        hp.connect(ng);
        ng.connect(this.masterGain);
        nz.start(now);
        nz.stop(now + dur + 0.05);
      }

      growl.start(now);
      trem.start(now);
      growl.stop(now + dur + 0.05);
      trem.stop(now + dur + 0.05);
    } catch {
      // ignore
    }
  }

  /** Fast air whoosh for the monster's swing. */
  playMonsterWhoosh() {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(300, now);
      bp.frequency.exponentialRampToValueAtTime(1800, now + 0.4);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.45, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.comp || this.masterGain);
      src.start(now, Math.random() * 0.5, 0.6);
    } catch {
      // ignore
    }
  }

  /** Heavy footstep thud, volume 0..1. */
  playMonsterStomp(vol = 0.6) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(70, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.22);
      g.gain.setValueAtTime(Math.min(0.55, 0.5 * vol), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch {
      // ignore
    }
  }

  playScrape(strength = 0.5) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    const perfNow = performance.now();
    if (perfNow - this.lastScrapeAtMs < 65) return;
    this.lastScrapeAtMs = perfNow;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.15, Math.max(0.15, strength));
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1280 + Math.random() * 680, now);
      bp.Q.value = 3.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.075 * str, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus || this.comp || this.masterGain);
      src.start(now, Math.random() * 0.7, 0.13);
    } catch {
      // ignore
    }
  }

  playImpact(strength = 0.7) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const perfNow = performance.now();
    if (perfNow - this.lastImpactAtMs < 140) return;
    this.lastImpactAtMs = perfNow;
    try {
      const now = this.ctx.currentTime;
      // Soft progressive curve so minor brushes stay subtle and never boom
      const raw = Math.min(1.5, Math.max(0.12, strength));
      const str = raw < 0.35 ? raw * 0.72 : raw;
      const dest = this.sfxBus || this.comp || this.masterGain;

      // 1. Deep chassis thud
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(108 + str * 24, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
      g.gain.setValueAtTime(Math.min(0.42, 0.19 * str), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(dest);
      if (this.tunnelSend && str > 0.35) g.connect(this.tunnelSend);
      osc.start(now);
      osc.stop(now + 0.32);

      // 2. Metallic crunch noise burst
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(640 + str * 360, now);
        bp.frequency.exponentialRampToValueAtTime(210, now + 0.22);
        bp.Q.value = 1.65;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(Math.min(0.32, 0.15 * str), now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        src.start(now, Math.random() * 0.5, 0.26);
      }

      // 3. Resonant steel clang + subtle body rattle for heavier impacts
      if (str > 0.45) {
        const clang = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        clang.type = 'triangle';
        clang.frequency.setValueAtTime(340 + Math.random() * 140, now);
        clang.frequency.exponentialRampToValueAtTime(135, now + 0.17);
        cg.gain.setValueAtTime(Math.min(0.14, 0.062 * str), now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        clang.connect(cg);
        cg.connect(dest);
        clang.start(now);
        clang.stop(now + 0.2);
      }
    } catch {
      // ignore
    }
  }

  playCountdownBeep(isGo = false) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
      if (isGo) {
        osc.frequency.setValueAtTime(1174.66, now + 0.09);
      }
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.34 : 0.18));
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + (isGo ? 0.36 : 0.2));
    } catch {
      // ignore
    }
  }

  playCheckpointChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      [587.33, 880].forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.075);
        g.gain.setValueAtTime(0.12, now + i * 0.075);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.26);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + i * 0.075);
        osc.stop(now + i * 0.075 + 0.28);
      });
    } catch {
      // ignore
    }
  }

  playRewardFanfare() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + i * 0.085;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.14, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.44);
      });
    } catch {
      // ignore
    }
  }

  playPurchaseChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      [784, 1046.5, 1318.5].forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        const t0 = now + i * 0.055;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.1, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
    } catch {
      // ignore
    }
  }

  updateSiren(active: boolean, proximity = 0.5) {
    if (!this.ctx || !this.sirenOsc || !this.sirenGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const perfNow = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (perfNow - this.sirenLastTick) * 0.001));
    this.sirenLastTick = perfNow;
    this.sirenPhase += dt;
    const hiLo = Math.floor(this.sirenPhase * 2.2) % 2 === 0 ? 790 : 590;
    const wail = Math.sin(this.sirenPhase * 5.2) * 32;
    this.sirenOsc.frequency.setTargetAtTime(hiLo + wail, now, 0.035);
    const level = 0.018 + Math.max(0, Math.min(1, proximity)) * 0.068;
    this.sirenGain.gain.setTargetAtTime(level, now, 0.06);
  }

  playRadarFlash() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.setValueAtTime(1960, now + 0.055);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    } catch {
      // ignore
    }
  }

  setTunnelEcho(amount: number) {
    if (!this.ctx || !this.tunnelSend || !this.tunnelFeedback) return;
    const amt = Math.max(0, Math.min(1, amount));
    const now = this.ctx.currentTime;
    this.tunnelSend.gain.setTargetAtTime(amt * 0.44, now, amt > 0.05 ? 0.07 : 0.16);
    if (this.tunnelTireSend) {
      this.tunnelTireSend.gain.setTargetAtTime(amt * 0.28, now, amt > 0.05 ? 0.07 : 0.16);
    }
    this.tunnelFeedback.gain.setTargetAtTime(0.18 + amt * 0.34, now, amt > 0.05 ? 0.08 : 0.18);
  }

  /**
   * Pooled 2-voice stereo spatial + Doppler pass-by engine audio for closest moving traffic/rivals/friends.
   * Zero per-frame allocations; throttled to ~25 Hz for Infinix Smart 7 CPU safety.
   */
  updateSpatialTraffic(
    vehicles: readonly SpatialVehicleSample[],
    listenerX: number,
    listenerZ: number,
    listenerHeading: number,
    listenerVx: number,
    listenerVz: number,
    isCockpit = false
  ) {
    if (!this.ctx || this.spatialVoices.length === 0) return;
    const perfNow = performance.now();
    if (perfNow - this.lastSpatialTickMs < 38) return;
    this.lastSpatialTickMs = perfNow;

    const now = this.ctx.currentTime;
    if (this.muted || this.ctx.state !== 'running' || vehicles.length === 0) {
      for (let i = 0; i < this.spatialVoices.length; i++) {
        this.spatialVoices[i].gain.gain.setTargetAtTime(0, now, 0.09);
      }
      return;
    }

    const rightX = Math.cos(listenerHeading);
    const rightZ = -Math.sin(listenerHeading);
    const maxDist = 52;
    const cabinScale = isCockpit ? 0.48 : 1.0;

    for (let i = 0; i < this.spatialVoices.length; i++) {
      const voice = this.spatialVoices[i];
      if (i >= vehicles.length) {
        voice.gain.gain.setTargetAtTime(0, now, 0.09);
        continue;
      }
      const v = vehicles[i];
      const dx = v.x - listenerX;
      const dz = v.z - listenerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist || dist < 0.01 || v.speed < 1.2) {
        voice.gain.gain.setTargetAtTime(0, now, 0.08);
        continue;
      }

      // Distance attenuation (smooth inverse-square-like rolloff)
      const prox = 1 - dist / maxDist;
      const vol = prox * prox * Math.min(1, v.speed / 12) * 0.055 * cabinScale;

      // Stereo pan relative to player heading
      const invDist = 1 / dist;
      const nx = dx * invDist;
      const nz = dz * invDist;
      const pan = Math.max(-0.92, Math.min(0.92, nx * rightX + nz * rightZ));

      // Doppler pitch shift from relative radial velocity (capped safely)
      const relVx = v.vx - listenerVx;
      const relVz = v.vz - listenerVz;
      const radialSpeed = relVx * nx + relVz * nz; // + receding, - approaching
      const c = 343;
      const doppler = Math.max(0.72, Math.min(1.38, c / (c + radialSpeed)));

      const baseHz =
        v.engineKind === 'heavy'
          ? 64 + v.speed * 1.9
          : v.engineKind === 'sport'
            ? 112 + v.speed * 3.1
            : v.engineKind === 'ev'
              ? 240 + v.speed * 8.5
              : 86 + v.speed * 2.4;

      voice.osc.frequency.setTargetAtTime(baseHz * doppler, now, 0.05);
      voice.filter.frequency.setTargetAtTime(
        Math.min(1600, (240 + v.speed * 14 + prox * 380) * (isCockpit ? 0.65 : 1)),
        now,
        0.06
      );
      if (voice.panner) {
        voice.panner.pan.setTargetAtTime(pan, now, 0.05);
      }
      voice.gain.gain.setTargetAtTime(vol, now, 0.06);
    }
  }

  playHorn(isDouble = true, variant: HornType = 'sport') {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const dest = this.comp || this.masterGain;

      if (variant === 'microbus') {
        // Cheerful iconic 3-note Egyptian microbus melody ("ta-ta-taaa")
        const steps = isDouble
          ? [
              { t: 0, dur: 0.11, f1: 523.25, f2: 659.25 },
              { t: 0.14, dur: 0.11, f1: 587.33, f2: 739.99 },
              { t: 0.28, dur: 0.26, f1: 659.25, f2: 830.61 },
            ]
          : [{ t: 0, dur: 0.28, f1: 587.33, f2: 739.99 }];
        for (const st of steps) {
          for (const freq of [st.f1, st.f2]) {
            const osc = this.ctx.createOscillator();
            const flt = this.ctx.createBiquadFilter();
            const g = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freq, now + st.t);
            flt.type = 'lowpass';
            flt.frequency.setValueAtTime(1950, now + st.t);
            g.gain.setValueAtTime(0.001, now + st.t);
            g.gain.linearRampToValueAtTime(0.088, now + st.t + 0.012);
            g.gain.setValueAtTime(0.082, now + st.t + st.dur - 0.02);
            g.gain.exponentialRampToValueAtTime(0.001, now + st.t + st.dur);
            osc.connect(flt);
            flt.connect(g);
            g.connect(dest);
            osc.start(now + st.t);
            osc.stop(now + st.t + st.dur + 0.02);
          }
        }
        return;
      }

      const freqs =
        variant === 'tuktuk'
          ? [659.25, 830.61]
          : variant === 'heavy'
            ? [185.0, 233.08]
            : variant === 'emergency'
              ? [220.0, 277.18]
              : [392, 493.88];
      const lpFreq = variant === 'tuktuk' ? 2400 : variant === 'heavy' ? 1100 : 1600;
      const durBase = variant === 'tuktuk' ? 0.1 : variant === 'heavy' ? 0.24 : 0.14;
      const bursts = isDouble ? [0, durBase + 0.07] : [0];

      for (const offset of bursts) {
        const dur = isDouble ? durBase : durBase * 2.1;
        for (const freq of freqs) {
          const osc = this.ctx.createOscillator();
          const flt = this.ctx.createBiquadFilter();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + offset);
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(lpFreq, now + offset);
          g.gain.setValueAtTime(0.001, now + offset);
          g.gain.linearRampToValueAtTime(variant === 'heavy' ? 0.11 : 0.095, now + offset + 0.014);
          g.gain.setValueAtTime(variant === 'heavy' ? 0.105 : 0.09, now + offset + dur - 0.025);
          g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(flt);
          flt.connect(g);
          g.connect(dest);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        }
      }

      if (variant === 'emergency') {
        const chirp = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        chirp.type = 'triangle';
        chirp.frequency.setValueAtTime(740, now + 0.34);
        chirp.frequency.linearRampToValueAtTime(1180, now + 0.44);
        chirp.frequency.linearRampToValueAtTime(760, now + 0.54);
        cg.gain.setValueAtTime(0.001, now + 0.34);
        cg.gain.linearRampToValueAtTime(0.085, now + 0.36);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        chirp.connect(cg);
        cg.connect(dest);
        chirp.start(now + 0.34);
        chirp.stop(now + 0.58);
      }
    } catch {
      // ignore
    }
  }

  playTrafficBeep(kind: 'sedan' | 'tuktuk' | 'heavy' = 'sedan') {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const dest = this.comp || this.masterGain;
      const pair = kind === 'tuktuk' ? [680, 860] : kind === 'heavy' ? [196, 246.94] : [415.3, 523.25];
      const dur = kind === 'tuktuk' ? 0.09 : 0.14;
      for (const freq of pair) {
        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(kind === 'heavy' ? 980 : 1500, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.048, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(flt);
        flt.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }
    } catch {
      // ignore
    }
  }

  playThunder() {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(165, now);
      lp.frequency.exponentialRampToValueAtTime(52, now + 1.9);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 0.4, 2.1);
    } catch {
      // ignore
    }
  }

  updateHelicopterAudio(active: boolean) {
    if (!this.ctx || !this.heliGain) return;
    const now = this.ctx.currentTime;
    this.heliGain.gain.setTargetAtTime(active && !this.muted ? 0.14 : 0, now, 0.14);
  }

  private getRadioTrackMeta(station: 1 | 2 | 3): { title: string; file: string } {
    if (station === 3) {
      return {
        title: 'حمو المرشدي — رقم واحد أنا الصدارة',
        file: 'assets/aistudio/____________________________-_________1_.mp3.mpeg_978318d7.mp3',
      };
    }
    if (station === 2) {
      return {
        title: 'حمو المرشدي — افتحولو سبوتيفاي',
        file: 'assets/aistudio/_________________________-_______.mp3.mpeg_c55de2dc.mp3',
      };
    }
    return {
      title: 'ويجز — الحظ',
      file: 'assets/aistudio/Albumaty.Com_wygz_alhz.mp3.mpeg_e0f125d8.mp3',
    };
  }

  private getBuiltInTrackUrl(station: 1 | 2 | 3): string {
    const rawBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const rel = `${base}${this.getRadioTrackMeta(station).file}`;
    if (typeof window !== 'undefined' && window.location?.href) {
      try {
        return new URL(rel, window.location.href).href;
      } catch {
        return rel;
      }
    }
    return rel;
  }

  /** Strips leading ID3v2 tag (e.g. embedded PNG/JPEG cover art) so strict mobile MP3 decoders start at raw MPEG frames. */
  private stripId3v2(buf: ArrayBuffer): ArrayBuffer {
    if (buf.byteLength <= 10) return buf;
    const bytes = new Uint8Array(buf);
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const size =
        ((bytes[6] & 0x7f) << 21) |
        ((bytes[7] & 0x7f) << 14) |
        ((bytes[8] & 0x7f) << 7) |
        (bytes[9] & 0x7f);
      const footer = (bytes[5] & 0x10) !== 0 ? 10 : 0;
      const offset = 10 + size + footer;
      if (offset > 10 && offset < buf.byteLength - 4096) {
        return buf.slice(offset);
      }
    }
    return buf;
  }

  private isBuiltInPlaying(): boolean {
    if (this.builtInWebSource && this.builtInWebSourceStation === this.radioStation) return true;
    return !!(this.builtInTrackEl && !this.builtInTrackEl.paused && !this.builtInTrackEl.ended && this.builtInTrackEl.currentTime > 0);
  }

  private fetchBuiltInTrack(station: 1 | 2 | 3): Promise<ArrayBuffer | null> {
    const cached = this.radioTrackCache.get(station);
    if (cached) return Promise.resolve(cached.arrayBuf);
    const pending = this.radioFetchPromises.get(station);
    if (pending) return pending;
    if (typeof fetch === 'undefined') return Promise.resolve(null);
    const url = this.getBuiltInTrackUrl(station);
    const promise = (async () => {
      try {
        this.radioLastError = '';
        let res: Response | null = null;
        try {
          res = await fetch(url, { credentials: 'include' });
        } catch {
          res = null;
        }
        if (!res || !res.ok) {
          try {
            res = await fetch(url, { credentials: 'same-origin' });
          } catch {
            res = null;
          }
        }
        if (!res || !res.ok) {
          try {
            res = await fetch(url);
          } catch {
            res = null;
          }
        }
        if (!res) {
          this.radioLastError = 'تعذر الاتصال بملف الأغنية';
          return null;
        }
        if (!res.ok) {
          this.radioLastError = `تعذر تحميل الأغنية (${res.status})`;
          return null;
        }
        const ctype = (res.headers.get('content-type') || '').toLowerCase();
        if (ctype.includes('text/html')) {
          this.radioLastError = 'ملف الأغنية غير متاح في هذا الرابط';
          return null;
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 16384) {
          this.radioLastError = 'ملف الأغنية غير مكتمل';
          return null;
        }
        const strippedBuf = this.stripId3v2(buf);
        const blob = new Blob([strippedBuf], { type: 'audio/mpeg' });
        const blobUrl = URL.createObjectURL(blob);
        this.radioTrackCache.set(station, { arrayBuf: buf, strippedBuf, blobUrl });
        return buf;
      } catch {
        this.radioLastError = 'حدث خطأ أثناء تحميل الأغنية';
        return null;
      } finally {
        if (!this.radioTrackCache.has(station)) {
          this.radioFetchPromises.delete(station);
        }
      }
    })();
    this.radioFetchPromises.set(station, promise);
    return promise;
  }

  private warmBuiltInTrack(station: 1 | 2 | 3 = 1) {
    if (typeof window === 'undefined' || this.radioTrackCache.has(station) || this.radioFetchPromises.has(station)) return;
    void this.fetchBuiltInTrack(station);
  }

  private ensureBuiltInAudioEl(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (this.builtInTrackEl) return this.builtInTrackEl;
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.style.display = 'none';
    if (typeof document !== 'undefined' && document.body && !el.parentNode) {
      document.body.appendChild(el);
    }
    this.builtInTrackEl = el;
    return el;
  }

  private stopBuiltInWebSource(saveOffset: boolean) {
    if (!this.builtInWebSource) return;
    const src = this.builtInWebSource;
    const srcStation = this.builtInWebSourceStation;
    this.builtInWebSource = null;
    this.builtInWebSourceStation = 0;
    if (
      saveOffset &&
      (srcStation === 1 || srcStation === 2 || srcStation === 3) &&
      this.ctx &&
      this.builtInWebBuffer &&
      this.builtInWebBufferStation === srcStation &&
      this.builtInWebBuffer.duration > 0
    ) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.builtInWebStartTime);
      this.radioPauseOffsets[srcStation] = (this.radioPauseOffsets[srcStation] + elapsed) % this.builtInWebBuffer.duration;
    }
    try {
      src.stop();
    } catch {
      // already stopped
    }
    try {
      src.disconnect();
    } catch {
      // ignore
    }
  }

  private async playBuiltInViaHtmlFallback(station: 1 | 2 | 3, token: number, silent = false) {
    const title = this.getRadioTrackMeta(station).title;
    const el = this.ensureBuiltInAudioEl();
    if (!el) {
      if (!silent) this.onRadioStatus?.(this.radioLastError || `تعذر تشغيل أغنية ${title}`);
      return;
    }
    let cached = this.radioTrackCache.get(station);
    if (!cached) {
      await this.fetchBuiltInTrack(station);
      if (token !== this.radioPlayToken || this.radioStation !== station) return;
      cached = this.radioTrackCache.get(station);
    }
    const targetUrl = cached?.blobUrl || this.getBuiltInTrackUrl(station);
    if (this.builtInTrackUrlUsed !== targetUrl) {
      el.src = targetUrl;
      this.builtInTrackUrlUsed = targetUrl;
      el.load();
    }
    el.volume = this.muted ? 0 : this.builtInVolume;
    try {
      await el.play();
      if (!silent) this.onRadioStatus?.(`🎶 ${title}`);
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'NotAllowedError') {
        if (!silent) this.onRadioStatus?.('اضغط مرة أخرى لتشغيل الأغنية');
        return;
      }
      if (!silent) this.onRadioStatus?.(this.radioLastError || `تعذر تشغيل أغنية ${title}`);
    }
  }

  private async playBuiltInViaWebAudio(station: 1 | 2 | 3, token: number, silent = false) {
    const title = this.getRadioTrackMeta(station).title;
    if (!this.ctx || !this.masterGain) {
      await this.playBuiltInViaHtmlFallback(station, token, silent);
      return;
    }
    if (!this.builtInWebGain) {
      this.builtInWebGain = this.ctx.createGain();
      this.builtInWebGain.gain.value = this.muted ? 0 : this.builtInVolume;
      this.builtInWebGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // continue trying
      }
    }
    if (!this.builtInWebBuffer || this.builtInWebBufferStation !== station) {
      let cached = this.radioTrackCache.get(station);
      if (!cached) {
        if (!silent) this.onRadioStatus?.(`⏳ جاري تحميل ${title}...`);
        await this.fetchBuiltInTrack(station);
        cached = this.radioTrackCache.get(station);
      }
      if (token !== this.radioPlayToken || this.radioStation !== station) return;
      if (!cached) {
        if (!silent) this.onRadioStatus?.(this.radioLastError || `تعذر تحميل ${title}`);
        return;
      }
      let decoded: AudioBuffer | null = null;
      if (cached.strippedBuf) {
        try {
          decoded = await this.ctx.decodeAudioData(cached.strippedBuf.slice(0));
        } catch {
          decoded = null;
        }
      }
      if (!decoded) {
        try {
          decoded = await this.ctx.decodeAudioData(cached.arrayBuf.slice(0));
        } catch {
          decoded = null;
        }
      }
      if (token !== this.radioPlayToken || this.radioStation !== station) return;
      if (!decoded) {
        this.builtInUseHtmlFallback = true;
        await this.playBuiltInViaHtmlFallback(station, token, silent);
        return;
      }
      this.builtInWebBuffer = decoded;
      this.builtInWebBufferStation = station;
    }
    if (token !== this.radioPlayToken || this.radioStation !== station || !this.builtInWebBuffer) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // ignore
      }
    }
    this.stopBuiltInWebSource(false);
    this.builtInTrackEl?.pause();
    const src = this.ctx.createBufferSource();
    src.buffer = this.builtInWebBuffer;
    src.loop = true;
    src.connect(this.builtInWebGain);
    this.builtInWebGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.builtInWebGain.gain.setValueAtTime(this.muted ? 0 : this.builtInVolume * this.mixVolumes.radio, this.ctx.currentTime);
    this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.78 * this.mixVolumes.master, this.ctx.currentTime);
    const offset = this.radioPauseOffsets[station] % this.builtInWebBuffer.duration;
    this.builtInWebStartTime = this.ctx.currentTime;
    this.builtInWebSourceStation = station;
    src.start(0, offset);
    this.builtInWebSource = src;
    if (!silent) {
      this.onRadioStatus?.(`🎶 ${title}`);
    }
  }

  private pauseBuiltInTrack() {
    this.radioPlayToken++;
    if (this.builtInTrackEl && !this.builtInTrackEl.paused) {
      this.builtInTrackEl.pause();
    }
    this.stopBuiltInWebSource(true);
  }

  private playBuiltInTrack(silent = false) {
    if (this.radioStation !== 1 && this.radioStation !== 2 && this.radioStation !== 3) return;
    const station = this.radioStation;
    const token = ++this.radioPlayToken;
    this.stopBuiltInWebSource(true);
    if (this.builtInTrackEl && !this.builtInTrackEl.paused) {
      this.builtInTrackEl.pause();
    }
    if (this.builtInUseHtmlFallback) {
      void this.playBuiltInViaHtmlFallback(station, token, silent);
      return;
    }
    void this.playBuiltInViaWebAudio(station, token, silent);
  }

  setRadioStation(station: 0 | 1 | 2 | 3, silent = false) {
    this.radioStation = station;
    if (station === 1 || station === 2 || station === 3) {
      this.playBuiltInTrack(silent);
    } else {
      this.pauseBuiltInTrack();
      if (!silent) this.onRadioStatus?.('إيقاف الراديو');
    }
  }

  dispose() {
    this.stopMonsterAudio();
    if (this.monsterDuckTimer !== null) {
      window.clearTimeout(this.monsterDuckTimer);
      this.monsterDuckTimer = null;
    }
    for (const kind of ['approach', 'grab'] as const) {
      const el = this.monsterVoiceEls[kind];
      if (el) {
        el.pause();
        el.removeAttribute('src');
        this.monsterVoiceEls[kind] = null;
      }
      this.monsterVoiceBuffers[kind] = null;
      this.monsterVoiceRaws[kind] = null;
    }
    this.pauseBuiltInTrack();
    if (this.builtInTrackEl) {
      this.builtInTrackEl.pause();
      this.builtInTrackEl.removeAttribute('src');
      if (this.builtInTrackEl.parentNode) {
        this.builtInTrackEl.parentNode.removeChild(this.builtInTrackEl);
      }
      this.builtInTrackEl = null;
    }
    this.radioTrackCache.forEach((entry) => {
      URL.revokeObjectURL(entry.blobUrl);
    });
    this.radioTrackCache.clear();
    this.radioFetchPromises.clear();
    this.builtInWebBuffer = null;
    this.builtInWebBufferStation = 0;
    try {
      this.coreSrc?.stop();
      this.mechSrc?.stop();
      for (let i = 0; i < this.allLoopSources.length; i++) {
        try {
          this.allLoopSources[i].stop();
          this.allLoopSources[i].disconnect();
        } catch {
          // already stopped
        }
      }
      this.allLoopSources = [];
      this.spatialVoices = [];
      this.engineBufCache.clear();
      this.coreSrc = null;
      this.mechSrc = null;
      this.ctx?.close();
      this.ctx = null;
    } catch {
      // ignore
    }
  }
}
