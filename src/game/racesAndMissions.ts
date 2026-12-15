import { LONDON_OFFSET_X, LONDON_OFFSET_Z } from './londonData';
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
  country: 'london' | 'egypt' | 'international';
  basePrizeEgp: number;
  startHeading: number;
  waypoints: Waypoint[];
  distanceLabelAr: string;
}

const lx = (x: number) => x + LONDON_OFFSET_X;
const lz = (z: number) => z + LONDON_OFFSET_Z;

export const RACE_TRACKS: RaceTrackDef[] = [
  {
    id: 'london_bridge_sprint',
    nameAr: 'سبرينت جسر وستمنستر وترافالغار',
    regionAr: 'لندن · ووترلو ← وستمنستر ← كناري وورف',
    descAr: 'انطلق من ساحة ووترلو صعوداً عبر المنحدر ثم اعبر جسر وستمنستر فوق نهر التايمز وصولاً لبوليفارد كناري وورف.',
    country: 'london',
    basePrizeEgp: 220_000,
    startHeading: 0,
    distanceLabelAr: '1.4 كم',
    waypoints: [
      { x: lx(-5), z: lz(32) },
      { x: lx(-5), z: lz(-260) },
      { x: lx(-5), z: lz(-555) },
      { x: lx(-5), z: lz(-700) },
      { x: lx(-5), z: lz(-960) },
      { x: lx(95), z: lz(-960) },
      { x: lx(300), z: lz(-960) },
    ],
  },
  {
    id: 'london_to_egypt_grand',
    nameAr: 'رالي العبور الدولي: لندن ← أهرامات الجيزة',
    regionAr: 'دولي · لندن ← البوابة الدولية ← 6 أكتوبر ← الجيزة',
    descAr: 'سباق تاريخي عابر للقارات يبدأ من ساحة ووترلو في لندن ويعبر البوابة الدولية وصولاً إلى هضبة أهرامات الجيزة في مصر!',
    country: 'international',
    basePrizeEgp: 650_000,
    startHeading: -Math.PI / 2,
    distanceLabelAr: '6.2 كم',
    waypoints: [
      { x: lx(-5), z: lz(32) },
      { x: lx(165), z: lz(32) },
      { x: -5760, z: -1322 },
      { x: -5000, z: -1350 },
      { x: -3000, z: -1350 },
      { x: -1150, z: -1350 },
      { x: -560, z: -920 },
      { x: -920, z: -510 },
    ],
  },
  {
    id: 'canary_wharf_gp',
    nameAr: 'جائزة كناري وورف وسيتي أوف لندن الكبرى',
    regionAr: 'لندن · شمال التايمز وحي المال',
    descAr: 'حلبة شوارع سريعة تدور حول ناطحات سحاب كناري وورف وشارع بنك وفيكتوريا إمبانكمنت.',
    country: 'london',
    basePrizeEgp: 310_000,
    startHeading: -Math.PI / 2,
    distanceLabelAr: '1.8 كم',
    waypoints: [
      { x: lx(-280), z: lz(-960) },
      { x: lx(-5), z: lz(-960) },
      { x: lx(95), z: lz(-960) },
      { x: lx(305), z: lz(-960) },
      { x: lx(305), z: lz(-700) },
      { x: lx(95), z: lz(-700) },
      { x: lx(-100), z: lz(-700) },
      { x: lx(-285), z: lz(-700) },
      { x: lx(-285), z: lz(-945) },
    ],
  },
  {
    id: 'cairo_downtown_ring',
    nameAr: 'جائزة القاهرة الكبرى — الدائري والتحرير',
    regionAr: 'مصر · القاهرة والزمالك',
    descAr: 'تحدى أسرع السائقين على الدائري ومحور 26 يوليو ووسط البلد فوق كوبري النيل.',
    country: 'egypt',
    basePrizeEgp: 360_000,
    startHeading: 0,
    distanceLabelAr: '3.2 كم',
    waypoints: [
      { x: -40, z: -740 },
      { x: -40, z: -1250 },
      { x: 520, z: -1250 },
      { x: 520, z: -750 },
      { x: 160, z: -750 },
      { x: 160, z: -1380 },
      { x: -560, z: -1380 },
      { x: -560, z: -600 },
    ],
  },
  {
    id: 'giza_pyramids_desert',
    nameAr: 'رالي الأهرامات والفيوم الصحراوي',
    regionAr: 'مصر · هضبة الجيزة ← الفيوم',
    descAr: 'سرعة قصوى بمحاذاة أهرامات الجيزة العظيمة وصولاً عبر الطريق الصحراوي إلى واحة الفيوم.',
    country: 'egypt',
    basePrizeEgp: 340_000,
    startHeading: 0.72,
    distanceLabelAr: '2.6 كم',
    waypoints: [
      { x: -900, z: -530 },
      { x: -460, z: -920 },
      { x: -560, z: -920 },
      { x: -750, z: -250 },
      { x: 160, z: -250 },
    ],
  },
  {
    id: 'alex_med_corniche',
    nameAr: 'سباق كورنيش الإسكندرية والعلمين',
    regionAr: 'مصر · البحر المتوسط والساحل الشمالي',
    descAr: 'جري مفتوح على نسيم البحر المتوسط من العلمين مروراً بسيدي كرير وحتى قلعة قايتباي بالإسكندرية.',
    country: 'egypt',
    basePrizeEgp: 420_000,
    startHeading: -Math.PI / 2,
    distanceLabelAr: '3.4 كم',
    waypoints: [
      { x: -3500, z: -3460 },
      { x: -2500, z: -3530 },
      { x: -1900, z: -3150 },
      { x: -1420, z: -3580 },
      { x: -1100, z: -3640 },
    ],
  },
  {
    id: 'victoria_embankment_run',
    nameAr: 'سباق كورنيش نهر التايمز — فيكتوريا',
    regionAr: 'لندن · تاور هيل ← إمبانكمنت ← مايفير',
    descAr: 'جري سريع على ضفاف نهر التايمز الشمالية عبر فيكتوريا إمبانكمنت ثم الانعطاف شمالاً لبيكاديلي.',
    country: 'london',
    basePrizeEgp: 260_000,
    startHeading: Math.PI / 2,
    distanceLabelAr: '1.5 كم',
    waypoints: [
      { x: lx(300), z: lz(-700) },
      { x: lx(95), z: lz(-700) },
      { x: lx(-5), z: lz(-700) },
      { x: lx(-100), z: lz(-700) },
      { x: lx(-290), z: lz(-700) },
      { x: lx(-290), z: lz(-960) },
      { x: lx(-100), z: lz(-960) },
      { x: lx(-100), z: lz(-715) },
    ],
  },
  {
    id: 'mayfair_piccadilly_dash',
    nameAr: 'سباق مايفير وبيكاديلي وسوهو',
    regionAr: 'لندن · ويست إند ← جسر وستمنستر',
    descAr: 'منافسة منعطفات حادة وسط أضواء سوهو ومايفير قبل العبور جنوباً فوق جسر وستمنستر.',
    country: 'london',
    basePrizeEgp: 280_000,
    startHeading: 0,
    distanceLabelAr: '1.6 كم',
    waypoints: [
      { x: lx(-100), z: lz(-710) },
      { x: lx(-100), z: lz(-960) },
      { x: lx(-290), z: lz(-960) },
      { x: lx(-290), z: lz(-700) },
      { x: lx(-5), z: lz(-700) },
      { x: lx(-5), z: lz(-555) },
      { x: lx(-115), z: lz(-555) },
      { x: lx(-115), z: lz(-380) },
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
  country: 'london' | 'egypt' | 'international';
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
    regionAr: 'لندن · ووترلو ← كناري وورف',
    country: 'london',
    rewardEgp: 320_000,
    replayRewardEgp: 120_000,
    timeLimitSec: 55,
    startHeading: 0,
    checkpoints: [
      { x: lx(-5), z: lz(28), labelAr: 'الانطلاق: ساحة ووترلو' },
      { x: lx(-5), z: lz(-555), labelAr: 'مدخل ساوث بانك' },
      { x: lx(-5), z: lz(-700), labelAr: 'فيكتوريا إمبانكمنت' },
      { x: lx(95), z: lz(-960), labelAr: 'الوصول: كناري وورف' },
    ],
  },
  {
    id: 'london_to_cairo_express',
    titleAr: 'مهمة دبلوماسية: لندن ← القاهرة',
    descAr: 'انطلق من ساحة ووترلو في لندن واعبر بوابة الحدود الدولية وصولاً عبر 6 أكتوبر إلى قلب القاهرة!',
    regionAr: 'دولي · لندن ← مصر',
    country: 'international',
    rewardEgp: 750_000,
    replayRewardEgp: 280_000,
    timeLimitSec: 135,
    startHeading: -Math.PI / 2,
    checkpoints: [
      { x: lx(-5), z: lz(28), labelAr: 'ساحة ووترلو — لندن' },
      { x: -5760, z: -1322, labelAr: 'بوابة العبور الدولية (لندن — مصر)' },
      { x: -5000, z: -1350, labelAr: 'الطريق الصحراوي الغربي' },
      { x: -1150, z: -1350, labelAr: 'مدينة 6 أكتوبر' },
      { x: 160, z: -1000, labelAr: 'الوصول: وسط القاهرة' },
    ],
  },
  {
    id: 'thames_bridges_tour',
    titleAr: 'دورية ضفتي نهر التايمز',
    descAr: 'مرّ بجميع نقاط التفتيش على طول الضفة الشمالية ثم اعبر جسر وستمنستر للضفة الجنوبية.',
    regionAr: 'لندن · ضفتا نهر التايمز',
    country: 'london',
    rewardEgp: 260_000,
    replayRewardEgp: 95_000,
    timeLimitSec: 52,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: lx(290), z: lz(-700), labelAr: 'تاور هيل الشرقي' },
      { x: lx(-5), z: lz(-700), labelAr: 'وستمنستر الشمالي' },
      { x: lx(-5), z: lz(-555), labelAr: 'ساوث بانك' },
      { x: lx(-270), z: lz(-555), labelAr: 'لامبث الغربية' },
    ],
  },
  {
    id: 'cairo_pyramids_vip',
    titleAr: 'توصيلة VIP: التحرير ← أهرامات الجيزة',
    descAr: 'قد بسرعة عبر كوبري النيل ومحور 26 يوليو لتسليم الشحنة عند بوابة الأهرامات.',
    regionAr: 'مصر · القاهرة ← الجيزة',
    country: 'egypt',
    rewardEgp: 340_000,
    replayRewardEgp: 130_000,
    timeLimitSec: 58,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: 160, z: -980, labelAr: 'ميدان التحرير — القاهرة' },
      { x: -460, z: -920, labelAr: 'المهندسين ومحور 26 يوليو' },
      { x: -920, z: -510, labelAr: 'الوصول: بوابة الأهرامات' },
    ],
  },
  {
    id: 'west_end_vip',
    titleAr: 'توصيلة VIP: بيكاديلي ← مايفير',
    descAr: 'قد بسرعة ودقة بين شوارع ويست إند ومايفير دون التأخر عن الموعد.',
    regionAr: 'لندن · ويست إند ومايفير',
    country: 'london',
    rewardEgp: 240_000,
    replayRewardEgp: 90_000,
    timeLimitSec: 48,
    startHeading: 0,
    checkpoints: [
      { x: lx(-100), z: lz(-710), labelAr: 'بداية شارع بيكاديلي' },
      { x: lx(-100), z: lz(-960), labelAr: 'تقاطع سوهو الشمالي' },
      { x: lx(-290), z: lz(-960), labelAr: 'مايفير الشمالي' },
      { x: lx(-290), z: lz(-710), labelAr: 'الوصول: بارك لين' },
    ],
  },
  {
    id: 'alex_coastal_rush',
    titleAr: 'سباق الزمن: العلمين ← الإسكندرية',
    descAr: 'انطلق على الطريق الساحلي الدولي بمحاذاة البحر المتوسط قبل نفاد الوقت.',
    regionAr: 'مصر · الساحل الشمالي',
    country: 'egypt',
    rewardEgp: 390_000,
    replayRewardEgp: 150_000,
    timeLimitSec: 66,
    startHeading: -Math.PI / 2,
    checkpoints: [
      { x: -2500, z: -3530, labelAr: 'العلمين الجديدة' },
      { x: -1900, z: -3150, labelAr: 'برج العرب' },
      { x: -1420, z: -3580, labelAr: 'الوصول: كورنيش الإسكندرية' },
    ],
  },
  {
    id: 'city_bank_express',
    titleAr: 'تحدي حي المال — سيتي أوف لندن',
    descAr: 'اقطع شوارع الحي المالي في سيتي أوف لندن وتجاوز نقاط المراقبة في أسرع وقت.',
    regionAr: 'لندن · سيتي أوف لندن',
    country: 'london',
    rewardEgp: 270_000,
    replayRewardEgp: 105_000,
    timeLimitSec: 46,
    startHeading: 0,
    checkpoints: [
      { x: lx(95), z: lz(-710), labelAr: 'بوابة بنك الجنوبية' },
      { x: lx(95), z: lz(-960), labelAr: 'برج كناري وورف' },
      { x: lx(310), z: lz(-960), labelAr: 'الركن الشرقي' },
      { x: lx(310), z: lz(-710), labelAr: 'الوصول: تاور هيل' },
    ],
  },
  {
    id: 'luxor_aswan_expedition',
    titleAr: 'قافلة الصعيد: الأقصر ← أسوان',
    descAr: 'اقطع طريق الصعيد السريع بمحاذاة نهر النيل من معابد الأقصر حتى السد العالي بأسوان.',
    regionAr: 'مصر · الأقصر وأسوان',
    country: 'egypt',
    rewardEgp: 460_000,
    replayRewardEgp: 180_000,
    timeLimitSec: 64,
    startHeading: Math.PI,
    checkpoints: [
      { x: 320, z: 3160, labelAr: 'الأقصر — معبد الكرنك' },
      { x: 280, z: 3700, labelAr: 'إدفو — وادي النيل' },
      { x: 240, z: 4240, labelAr: 'الوصول: السد العالي بأسوان' },
    ],
  },
];
