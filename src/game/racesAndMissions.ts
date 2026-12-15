import { AeroKit, HeadlightTint, RaceDifficulty } from './types';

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
  country: 'egypt';
  basePrizeEgp: number;
  startHeading: number;
  waypoints: Waypoint[];
  distanceLabelAr: string;
}

export const RACE_TRACKS: RaceTrackDef[] = [
  {
    id: 'london_bridge_sprint',
    nameAr: 'سبرينت جسر وستمنستر وترافالغار',
    regionAr: 'ووترلو ← وستمنستر ← كناري وورف',
    descAr: 'انطلق من ساحة ووترلو صعوداً عبر المنحدر ثم اعبر جسر وستمنستر فوق نهر التايمز وصولاً لبوليفارد كناري وورف.',
    country: 'egypt',
    basePrizeEgp: 220_000,
    startHeading: 0,
    distanceLabelAr: '1.4 كم',
    waypoints: [
      { x: -5, z: 32 },
      { x: -5, z: -260 },
      { x: -5, z: -555 },
      { x: -5, z: -700 },
      { x: -5, z: -960 },
      { x: 95, z: -960 },
      { x: 300, z: -960 },
    ],
  },
  {
    id: 'canary_wharf_gp',
    nameAr: 'جائزة كناري وورف وسيتي أوف لندن الكبرى',
    regionAr: 'شمال التايمز · حي المال والأبراج',
    descAr: 'حلبة شوارع سريعة تدور حول ناطحات سحاب كناري وورف وشارع بنك وفيكتوريا إمبانكمنت.',
    country: 'egypt',
    basePrizeEgp: 310_000,
    startHeading: -Math.PI / 2,
    distanceLabelAr: '1.8 كم',
    waypoints: [
      { x: -280, z: -960 },
      { x: -5, z: -960 },
      { x: 95, z: -960 },
      { x: 305, z: -960 },
      { x: 305, z: -700 },
      { x: 95, z: -700 },
      { x: -100, z: -700 },
      { x: -285, z: -700 },
      { x: -285, z: -945 },
    ],
  },
  {
    id: 'victoria_embankment_run',
    nameAr: 'سباق كورنيش نهر التايمز — فيكتوريا',
    regionAr: 'تاور هيل ← إمبانكمنت ← مايفير',
    descAr: 'جري سريع على ضفاف نهر التايمز الشمالية عبر فيكتوريا إمبانكمنت ثم الانعطاف شمالاً لبيكاديلي.',
    country: 'egypt',
    basePrizeEgp: 260_000,
    startHeading: Math.PI / 2,
    distanceLabelAr: '1.5 كم',
    waypoints: [
      { x: 300, z: -700 },
      { x: 95, z: -700 },
      { x: -5, z: -700 },
      { x: -100, z: -700 },
      { x: -290, z: -700 },
      { x: -290, z: -960 },
      { x: -100, z: -960 },
      { x: -100, z: -715 },
    ],
  },
  {
    id: 'mayfair_piccadilly_dash',
    nameAr: 'سباق مايفير وبيكاديلي وسوهو',
    regionAr: 'ويست إند ← جسر وستمنستر',
    descAr: 'منافسة منعطفات حادة وسط أضواء سوهو ومايفير قبل العبور جنوباً فوق جسر وستمنستر.',
    country: 'egypt',
    basePrizeEgp: 280_000,
    startHeading: 0,
    distanceLabelAr: '1.6 كم',
    waypoints: [
      { x: -100, z: -710 },
      { x: -100, z: -960 },
      { x: -290, z: -960 },
      { x: -290, z: -700 },
      { x: -5, z: -700 },
      { x: -5, z: -555 },
      { x: -115, z: -555 },
      { x: -115, z: -380 },
    ],
  },
  {
    id: 'south_bank_circuit',
    nameAr: 'حلبة ساوث بانك وبلاكفرايرز',
    regionAr: 'ووترلو ← لامبث ← ساوث بانك',
    descAr: 'تحدي المنحدرات والمنعطفات في الضفة الجنوبية عبر بورو هاي ستريت وساوث بانك.',
    country: 'egypt',
    basePrizeEgp: 245_000,
    startHeading: 0,
    distanceLabelAr: '1.4 كم',
    waypoints: [
      { x: -5, z: 30 },
      { x: -5, z: -485 },
      { x: -270, z: -485 },
      { x: -270, z: -555 },
      { x: -5, z: -555 },
      { x: 95, z: -555 },
      { x: 95, z: -375 },
    ],
  },
  {
    id: 'grand_london_tour',
    nameAr: 'ماراثون لندن الكبرى — ووترلو ← كناري وورف',
    regionAr: 'جنوب لندن ← التايمز ← شمال لندن',
    descAr: 'السباق الأطول عبر قلب العاصمة البريطانية من ساحة ووترلو مروراً بمايفير وحتى شرق كناري وورف.',
    country: 'egypt',
    basePrizeEgp: 390_000,
    startHeading: Math.PI / 2,
    distanceLabelAr: '2.3 كم',
    waypoints: [
      { x: 150, z: 35 },
      { x: -5, z: 35 },
      { x: -5, z: -555 },
      { x: -5, z: -700 },
      { x: -290, z: -700 },
      { x: -290, z: -960 },
      { x: 310, z: -960 },
      { x: 310, z: -700 },
    ],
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
  country: 'egypt';
  rewardEgp: number;
  replayRewardEgp: number;
  timeLimitSec: number;
  startHeading: number;
  checkpoints: { x: number; z: number; labelAr: string }[];
}

export const GOVERNORATE_MISSIONS: MissionDef[] = [
  {
    id: 'waterloo_to_canary',
    titleAr: 'توصيل عاجل: ووترلو ← كناري وورف',
    descAr: 'انطلق من ساحة ووترلو واعبر جسر وستمنستر لتسليم الطرد في قلب كناري وورف قبل انتهاء الوقت!',
    regionAr: 'ووترلو ← كناري وورف',
    country: 'egypt',
    rewardEgp: 320_000,
    replayRewardEgp: 120_000,
    timeLimitSec: 55,
    startHeading: 0,
    checkpoints: [
      { x: -5, z: 28, labelAr: 'الانطلاق: ساحة ووترلو' },
      { x: -5, z: -555, labelAr: 'مدخل ساوث بانك' },
      { x: -5, z: -700, labelAr: 'فيكتوريا إمبانكمنت' },
      { x: 95, z: -960, labelAr: 'الوصول: كناري وورف' },
    ],
  },
  {
    id: 'thames_bridges_tour',
    titleAr: 'دورية ضفتي نهر التايمز',
    descAr: 'مرّ بجميع نقاط التفتيش على طول الضفة الشمالية ثم اعبر جسر وستمنستر للضفة الجنوبية.',
    regionAr: 'ضفتا نهر التايمز',
    country: 'egypt',
    rewardEgp: 260_000,
    replayRewardEgp: 95_000,
    timeLimitSec: 52,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: 290, z: -700, labelAr: 'تاور هيل الشرقي' },
      { x: -5, z: -700, labelAr: 'وستمنستر الشمالي' },
      { x: -5, z: -555, labelAr: 'ساوث بانك' },
      { x: -270, z: -555, labelAr: 'لامبث الغربية' },
    ],
  },
  {
    id: 'west_end_vip',
    titleAr: 'توصيلة VIP: بيكاديلي ← مايفير',
    descAr: 'قد بسرعة ودقة بين شوارع ويست إند ومايفير دون التأخر عن الموعد.',
    regionAr: 'ويست إند ومايفير',
    country: 'egypt',
    rewardEgp: 240_000,
    replayRewardEgp: 90_000,
    timeLimitSec: 48,
    startHeading: 0,
    checkpoints: [
      { x: -100, z: -710, labelAr: 'بداية شارع بيكاديلي' },
      { x: -100, z: -960, labelAr: 'تقاطع سوهو الشمالي' },
      { x: -290, z: -960, labelAr: 'مايفير الشمالي' },
      { x: -290, z: -710, labelAr: 'الوصول: بارك لين' },
    ],
  },
  {
    id: 'city_bank_express',
    titleAr: 'سباق الزمن في حي المال — بنك',
    descAr: 'اقطع شوارع الحي المالي في سيتي أوف لندن وتجاوز نقاط المراقبة في أسرع وقت.',
    regionAr: 'سيتي أوف لندن',
    country: 'egypt',
    rewardEgp: 270_000,
    replayRewardEgp: 105_000,
    timeLimitSec: 46,
    startHeading: 0,
    checkpoints: [
      { x: 95, z: -710, labelAr: 'بوابة بنك الجنوبية' },
      { x: 95, z: -960, labelAr: 'برج كناري وورف' },
      { x: 310, z: -960, labelAr: 'الركن الشرقي' },
      { x: 310, z: -710, labelAr: 'الوصول: تاور هيل' },
    ],
  },
  {
    id: 'southbank_courier',
    titleAr: 'مهمة ساوث بانك وبورو السريعة',
    descAr: 'انزل من ساحة ووترلو واخترق أحياء بورو ولامبث وبلاكفرايرز بسرعة قياسية.',
    regionAr: 'جنوب لندن',
    country: 'egypt',
    rewardEgp: 230_000,
    replayRewardEgp: 85_000,
    timeLimitSec: 45,
    startHeading: 0,
    checkpoints: [
      { x: -5, z: 28, labelAr: 'ساحة ووترلو' },
      { x: -5, z: -485, labelAr: 'شارع بورو هاي' },
      { x: -270, z: -485, labelAr: 'لامبث' },
      { x: -115, z: -555, labelAr: 'الوصول: بلاكفرايرز' },
    ],
  },
  {
    id: 'grand_royal_london',
    titleAr: 'التحدي الملكي: جولة لندن الشاملة',
    descAr: 'رحلة شاملة من بوليفارد ووترلو الجنوبي مروراً بجسر وستمنستر ومايفير حتى شرق كناري وورف.',
    regionAr: 'لندن الكبرى',
    country: 'egypt',
    rewardEgp: 380_000,
    replayRewardEgp: 145_000,
    timeLimitSec: 68,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: -160, z: 35, labelAr: 'غرب ساحة ووترلو' },
      { x: -5, z: 35, labelAr: 'مدخل الجسر المركزي' },
      { x: -5, z: -625, labelAr: 'فوق جسر وستمنستر' },
      { x: -290, z: -700, labelAr: 'كورنيش مايفير' },
      { x: -290, z: -960, labelAr: 'بوليفارد كناري وورف الغربي' },
      { x: 300, z: -960, labelAr: 'الوصول: شرق كناري وورف' },
    ],
  },
];
