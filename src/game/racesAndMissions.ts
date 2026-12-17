import { AeroKit, HeadlightTint, RaceDifficulty } from './types';
import { ROADS, pointAt } from './egyptRoads';

export const STARTER_CAR_ID = 'chevrolet_camaro_1le';
export const INITIAL_MONEY_EGP = 150_000;

export function formatEgp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ج.م`;
}

export const CAR_PRICES_EGP: Record<string, number> = {
  chevrolet_camaro_1le: 0, // Starter car (unlocked)
  tuktuk_classic: 75_000,
  tuktuk_taxi: 120_000,
  toyota_hiace_microbus: 195_000,
  renault_megane_grand_tour_2009: 280_000,
  ford_e450_ambulance_2003: 600_000,
  jeep_gladiator_2020: 1_150_000,
  brisbane_metro_bus_25: 1_650_000,
  lotus_exige_cup_380_2017: 2_200_000,
  aston_martin_vantage_gte_2018: 5_200_000,
};

export function getCarPriceEgp(carId: string): number {
  return CAR_PRICES_EGP[carId] ?? 1_500_000;
}

export const ENGINE_STAGE_PRICES: Record<0 | 1 | 2 | 3, number> = {
  0: 0,
  1: 60_000,
  2: 180_000,
  3: 450_000,
};

export const HANDLING_STAGE_PRICES: Record<0 | 1 | 2 | 3, number> = {
  0: 0,
  1: 50_000,
  2: 150_000,
  3: 380_000,
};

export const NITRO_STAGE_PRICES: Record<0 | 1 | 2 | 3, number> = {
  0: 0,
  1: 45_000,
  2: 130_000,
  3: 320_000,
};

export const AERO_KIT_PRICES: Record<AeroKit, number> = {
  stock: 0,
  carbon_track: 140_000,
  wide_gt: 320_000,
};

export const HEADLIGHT_TINT_PRICES: Record<HeadlightTint, number> = {
  xenon: 0,
  ice_blue: 25_000,
  amber_gt: 35_000,
};

export interface DifficultyConfig {
  id: RaceDifficulty;
  labelAr: string;
  descAr: string;
  rewardMult: number;
  aiSpeedMult: number;
  aiRubberBand: number;
  aiNitroChance: number;
  aiAvoidanceSkill: number;
  aiCornerBrake: number;
  badgeColor: string;
}

export const DIFFICULTY_CONFIGS: Record<RaceDifficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    labelAr: 'سهل',
    descAr: 'منافسون هادئون · جوائز ×1.0',
    rewardMult: 1.0,
    aiSpeedMult: 0.80,
    aiRubberBand: 0.08,
    aiNitroChance: 0.08,
    aiAvoidanceSkill: 0.55,
    aiCornerBrake: 0.78,
    badgeColor: '#34d399',
  },
  medium: {
    id: 'medium',
    labelAr: 'متوسط',
    descAr: 'منافسون أذكياء · جوائز ×1.5',
    rewardMult: 1.5,
    aiSpeedMult: 0.96,
    aiRubberBand: 0.14,
    aiNitroChance: 0.35,
    aiAvoidanceSkill: 0.82,
    aiCornerBrake: 0.9,
    badgeColor: '#fbbf24',
  },
  hard: {
    id: 'hard',
    labelAr: 'صعب',
    descAr: 'منافسون محترفون + نيترو · جوائز ×2.2',
    rewardMult: 2.2,
    aiSpeedMult: 1.1,
    aiRubberBand: 0.18,
    aiNitroChance: 0.65,
    aiAvoidanceSkill: 1.0,
    aiCornerBrake: 0.98,
    badgeColor: '#f87171',
  },
};

export interface Waypoint {
  x: number;
  z: number;
}

export interface RaceTrackDef {
  id: string;
  nameAr: string;
  regionAr: string;
  descAr: string;
  country: 'arena';
  basePrizeEgp: number;
  startHeading: number;
  waypoints: Waypoint[];
  distanceLabelAr: string;
}

/** Checkpoints every 140 m along a real road of the map, so the track follows its bends. */
function alongRoad(roadId: string, length: number): { waypoints: Waypoint[]; startHeading: number } {
  const road = ROADS.find((r) => r.id === roadId) || ROADS[0];
  const waypoints: Waypoint[] = [];
  for (let s = 40; s <= Math.min(road.length, length); s += 140) {
    const p = pointAt(road, s);
    waypoints.push({ x: p.x, z: p.z });
  }
  const [a, b] = waypoints;
  return { waypoints, startHeading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
}

export const RACE_TRACKS: RaceTrackDef[] = [
  {
    id: 'detroit_race_arena',
    nameAr: 'ساحة السباق ديترويت',
    regionAr: 'ساحة سباق خاصة',
    descAr: 'حلبة سباق أونلاين واسعة ومخصصة للرومات متعددة اللاعبين.',
    country: 'arena',
    basePrizeEgp: 300_000,
    distanceLabelAr: 'حلبة خاصة',
    ...alongRoad('nile_spine_s', 1900),
  },
  {
    id: 'open_arena_sprint',
    nameAr: 'سباق طريق الصعيد',
    regionAr: 'القاهرة',
    descAr: 'انطلق على منحنيات طريق الصعيد السريع حتى خط النهاية.',
    country: 'arena',
    basePrizeEgp: 250_000,
    distanceLabelAr: '1.8 كم',
    ...alongRoad('nile_spine_s', 1900),
  },
  {
    id: 'alex_corniche_run',
    nameAr: 'سباق كورنيش الإسكندرية',
    regionAr: 'الإسكندرية',
    descAr: 'سباق على كورنيش الإسكندرية بمحاذاة البحر.',
    country: 'arena',
    basePrizeEgp: 320_000,
    distanceLabelAr: '1.4 كم',
    ...alongRoad('alex_corniche', 1500),
  },
];

const PLACE_MULT = [1.0, 0.62, 0.38, 0.22, 0.14];

export function computeRaceRewardEgp(
  track: RaceTrackDef,
  difficulty: RaceDifficulty,
  position: number,
  isNewRecord: boolean
): { baseReward: number; difficultyBonus: number; recordBonus: number; total: number } {
  const placeIdx = Math.max(0, Math.min(4, position - 1));
  const baseReward = Math.round(track.basePrizeEgp * PLACE_MULT[placeIdx]);
  const diffMult = DIFFICULTY_CONFIGS[difficulty].rewardMult;
  const withDiff = Math.round(baseReward * diffMult);
  const difficultyBonus = withDiff - baseReward;
  const recordBonus = isNewRecord && position === 1 ? 50_000 : 0;
  return {
    baseReward,
    difficultyBonus,
    recordBonus,
    total: baseReward + difficultyBonus + recordBonus,
  };
}

export interface MissionDef {
  id: string;
  titleAr: string;
  descAr: string;
  regionAr: string;
  country: 'arena';
  rewardEgp: number;
  replayRewardEgp: number;
  timeLimitSec: number;
  startHeading: number;
  checkpoints: { x: number; z: number; labelAr: string }[];
}

export const GOVERNORATE_MISSIONS: MissionDef[] = [];
