import { AeroKit, HeadlightTint, RaceDifficulty } from './types';
import { createMapWaypoints, type RaceMapId } from './raceMaps';

export const STARTER_CAR_ID = 'ford_f150_raptor_2024';
export const INITIAL_MONEY_EGP = 150_000;

export function formatEgp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} عملات`;
}

export const CAR_PRICES_EGP: Record<string, number> = {
  chevrolet_camaro_1le: 0,
  ford_f150_raptor_2024: 0, // Starter car (unlocked)
  tuktuk_classic: 75_000,
  tuktuk_taxi: 120_000,
  tuktuk_detail: 95_000,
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

/** Coin prices of the extra top-speed packs (each stage: +14 km/h and slightly quicker acceleration). */
export const SPEED_STAGE_PRICES: Record<0 | 1 | 2 | 3 | 4 | 5, number> = {
  0: 0,
  1: 40_000,
  2: 100_000,
  3: 220_000,
  4: 450_000,
  5: 900_000,
};
export const SPEED_STAGE_KMH = 14;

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
  y?: number;
}

export interface RaceTrackDef {
  id: string;
  mapId: RaceMapId;
  nameAr: string;
  regionAr: string;
  descAr: string;
  country: 'arena';
  basePrizeEgp: number;
  startHeading: number;
  waypoints: Waypoint[];
  distanceLabelAr: string;
}

function mapTrack(mapId: RaceMapId): { waypoints: Waypoint[]; startHeading: number } {
  const waypoints = createMapWaypoints(mapId);
  const [a, b] = waypoints;
  return { waypoints, startHeading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
}

export const RACE_TRACKS: RaceTrackDef[] = [
  {
    id: 'hongkong_city',
    mapId: 'hongkong',
    nameAr: 'هونج كونج',
    regionAr: 'هونج كونج',
    descAr: 'خريطة مدينة هونج كونج ثلاثية الأبعاد الأصلية بمسارها الجبلي والساحلي الكامل.',
    country: 'arena',
    basePrizeEgp: 350_000,
    distanceLabelAr: '2.4 كم',
    ...mapTrack('hongkong'),
  },
  {
    id: 'extreme_city_loop',
    mapId: 'extreme_city',
    nameAr: 'مدينة القيادة الحرة',
    regionAr: 'مدينة مفتوحة',
    descAr: 'سباق سريع حول شوارع المدينة العريضة والحديقة المركزية وحلبة التجارب.',
    country: 'arena',
    basePrizeEgp: 320_000,
    distanceLabelAr: '2.6 كم',
    ...mapTrack('extreme_city'),
  },
  {
    id: 'practice_oval',
    mapId: 'practice',
    nameAr: 'طريق سباق مستقيم',
    regionAr: 'مسار سباق',
    descAr: 'طريق مستقيم طويل بعرض واسع، أسفلت واقعي وخطوط حارات واضحة.',
    country: 'arena',
    basePrizeEgp: 250_000,
    distanceLabelAr: '80 كم',
    ...mapTrack('practice'),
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


/** Race lengths a room host can pick (km). The distance is stored inside the room's track label. */
export const ROOM_DISTANCE_PRESETS_KM = [1, 2, 5, 10, 20, 40, 80] as const;
export const ROOM_DISTANCE_MAX_KM = 80;

export function withRoomDistance(nameAr: string, km: number): string {
  const clean = Math.max(0.5, Math.min(ROOM_DISTANCE_MAX_KM, Math.round(km * 10) / 10));
  return `${nameAr} · ${clean} كم`;
}

export function parseRoomDistanceKm(nameAr: string | undefined | null): number | null {
  const match = /·\s*(\d+(?:\.\d+)?)\s*كم$/.exec(nameAr ?? '');
  if (!match) return null;
  const km = Number(match[1]);
  return Number.isFinite(km) && km > 0 ? Math.min(ROOM_DISTANCE_MAX_KM, km) : null;
}
