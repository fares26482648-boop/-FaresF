import { CarSpec, CarUpgrades, DEFAULT_CAR_UPGRADES, TURBO_TIERS } from './types';

export const CARS_CATALOG: CarSpec[] = [
  {
    id: 'ford_f150_raptor_2024',
    brand: 'Ford',
    model: 'F-150 Raptor R',
    arLabel: 'فورد F-150 رابتور R دفع رباعي 2024',
    year: 2024,
    category: 'بيك أب رياضي دفع رباعي 4×4 — مجسم GLB واقعي',
    engineLabel: '5.2L V8 سوبرتشارجر',
    engineType: 'v8_sc',
    hornType: 'heavy',
    horsepower: 720,
    maxSpeedKmh: 240,
    accelRate: 8.4,
    handling: 1.04,
    driftBias: 0.82,
    braking: 27,
    massKg: 2700,
    redlineRpm: 7000,
    defaultColor: '#3b4652',
    palette: [
      { name: 'رمادي جرافيت', hex: '#3b4652' },
      { name: 'أزرق رابتور', hex: '#1265b7' },
      { name: 'أحمر', hex: '#b91c1c' },
      { name: 'أبيض', hex: '#eef2f5' },
      { name: 'أسود', hex: '#1c1e22' },
    ],
    caliperColor: '#f97316',
    rimStyle: 'deep_muscle',
    headlightStyle: 'audi_laser',
    taillightStyle: 'l_blades',
    wingStyle: 'none',
    bodyProfile: [
      [-2.95, 0.38],
      [2.95, 0.38],
      [3.00, 0.76],
      [2.88, 1.18],
      [1.75, 1.25],
      [0.65, 1.28],
      [-1.62, 1.25],
      [-2.88, 1.14],
      [-3.02, 0.62],
    ],
    cabinProfile: [
      [-1.05, 1.20],
      [-0.50, 1.95],
      [0.72, 1.95],
      [1.28, 1.22],
    ],
    width: 2.03,
    cabinWidth: 1.72,
    wheelBaseFront: -1.85,
    wheelBaseRear: 1.84,
    wheelRadius: 0.43,
    targetLengthM: 5.9,
    preserveOriginalMaterials: true,
    modelUrl: 'assets/2024_ford_f-150_raptor_r.glb',
    isBedouin4x4: true,
    bedouinStyle: 'pickup',
    desertGripBonus: 0.30,
  }
];

export function applyCarUpgrades(spec: CarSpec, upgrades: CarUpgrades = DEFAULT_CAR_UPGRADES): CarSpec {
  const eng = upgrades.engineStage ?? 0;
  const hnd = upgrades.handlingStage ?? 0;
  const spd = upgrades.speedStage ?? 0;
  const aeroSpeed = upgrades.aeroKit === 'wide_gt' ? 8 : upgrades.aeroKit === 'carbon_track' ? 4 : 0;
  const aeroGrip = upgrades.aeroKit === 'wide_gt' ? 0.1 : upgrades.aeroKit === 'carbon_track' ? 0.05 : 0;

  const turbo = upgrades.turboTier && upgrades.turboTier > 0 ? TURBO_TIERS[upgrades.turboTier] : null;
  const tunedMax = Math.round(spec.maxSpeedKmh + eng * 18 + aeroSpeed + spd * 14);

  return {
    ...spec,
    horsepower: Math.round(spec.horsepower * (1 + eng * 0.14)),
    maxSpeedKmh: turbo ? Math.max(tunedMax, turbo.kmh) : tunedMax,
    accelRate: Number((spec.accelRate * 1.08 * (1 + eng * 0.13) * (1 + spd * 0.06) * (turbo ? turbo.accel : 1)).toFixed(2)),
    handling: Number((spec.handling * (1 + hnd * 0.08 + aeroGrip)).toFixed(2)),
    braking: Number((spec.braking * 1.1 * (1 + hnd * 0.1)).toFixed(1)),
    redlineRpm: spec.redlineRpm + eng * 250,
  };
}
