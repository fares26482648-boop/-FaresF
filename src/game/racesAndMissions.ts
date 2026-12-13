import { AeroKit, HeadlightTint, RaceDifficulty } from './types';

export const STARTER_CAR_ID = 'chevrolet_camaro_1le';
export const INITIAL_MONEY_EGP = 150_000;

export function formatEgp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ج.م`;
}

export const CAR_PRICES_EGP: Record<string, number> = {
  toyota_supra: 350_000,
  bedouin_shas_pickup: 450_000,
  bmw_m4: 650_000,
  bedouin_patrol_safari: 850_000,
  nissan_gtr: 1_100_000,
  dodge_hellcat: 1_450_000,
  porsche_gt3rs: 1_950_000,
  chevrolet_camaro_1le: 0, // Starter car (unlocked)
  mercedes_amg_gt: 2_500_000,
  audi_r8: 3_200_000,
  ferrari_458: 4_500_000,
  mclaren_765lt: 6_200_000,
  lambo_svj: 8_500_000,
  ferrari_sf90: 12_000_000,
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
    id: 'cairo_downtown',
    nameAr: 'سباق شوارع وسط البلد الكبرى — القاهرة',
    regionAr: 'القاهرة الكبرى · شوارع واسعة',
    descAr: 'جري شوارع مفتوح على كورنيش النيل وصلاح سالم ومحور روض الفرج والزمالك والدائري بعرض 40+ متر.',
    country: 'egypt',
    basePrizeEgp: 180_000,
    startHeading: 0,
    distanceLabelAr: '5.5 كم',
    waypoints: [
      { x: 160, z: 400 },
      { x: 160, z: -300 },
      { x: 160, z: -750 },
      { x: 520, z: -750 },
      { x: 520, z: -1250 },
      { x: -40, z: -1250 },
      { x: -40, z: -966 },
      { x: -560, z: -940 },
      { x: -560, z: -1380 },
      { x: 160, z: -1380 },
      { x: 160, z: -1950 },
    ],
  },
  {
    id: 'cairo_ring_grand_prix',
    nameAr: 'جائزة الدائري الكبرى ومحور 26 يوليو',
    regionAr: 'القاهرة والجيزة · شوارع الدائري',
    descAr: 'حلبة شوارع عملاقة تحيط بالقاهرة عبر الطريق الدائري الواسع وشارع التحرير بعرض 46 متر.',
    country: 'egypt',
    basePrizeEgp: 290_000,
    startHeading: Math.atan2(-(160 - -560), 0),
    distanceLabelAr: '8.2 كم',
    waypoints: [
      { x: -560, z: -1380 },
      { x: 160, z: -1380 },
      { x: 640, z: -1380 },
      { x: 640, z: -1000 },
      { x: 640, z: -600 },
      { x: 160, z: -600 },
      { x: -560, z: -600 },
      { x: -560, z: -940 },
      { x: 160, z: -976 },
      { x: 640, z: -1000 },
    ],
  },
  {
    id: 'giza_pyramids_streets',
    nameAr: 'سباق شوارع الجيزة والأهرامات',
    regionAr: 'الهرم ← الدائري ← الفيوم',
    descAr: 'انطلق في شوارع الهرم والمريوطية والدائري الغربي وسط أضواء الجيزة وأهراماتها.',
    country: 'egypt',
    basePrizeEgp: 240_000,
    startHeading: Math.atan2(-(-460 - -920), -(-920 - -510)),
    distanceLabelAr: '5.8 كم',
    waypoints: [
      { x: -920, z: -510 },
      { x: -460, z: -920 },
      { x: -560, z: -920 },
      { x: -560, z: -1380 },
      { x: 160, z: -1380 },
      { x: 160, z: -976 },
      { x: -460, z: -920 },
      { x: -750, z: -250 },
    ],
  },
  {
    id: 'cairo_alex_desert',
    nameAr: 'سباق القاهرة — الإسكندرية الصحراوي والكرنيش',
    regionAr: 'الجيزة ← الإسكندرية',
    descAr: 'سباق سرعة قصوى طويل على الصحراوي العريض وصولاً لكورنيش عروس البحر المتوسط.',
    country: 'egypt',
    basePrizeEgp: 320_000,
    startHeading: Math.atan2(-(-1420 - -460), -(-3580 - -920)),
    distanceLabelAr: '6.4 كم',
    waypoints: [
      { x: -460, z: -920 },
      { x: -700, z: -1580 },
      { x: -940, z: -2250 },
      { x: -1180, z: -2920 },
      { x: -1420, z: -3580 },
      { x: -1420, z: -3640 },
      { x: -1080, z: -3640 },
      { x: -1800, z: -3640 },
    ],
  },
  {
    id: 'med_coastal',
    nameAr: 'سباق الساحل الشمالي — الإسكندرية ← مطروح',
    regionAr: 'الإسكندرية ← العلمين ← مطروح',
    descAr: 'ماراثون سريع بمحاذاة البحر المتوسط عبر برج العرب والعلمين حتى مرسى مطروح.',
    country: 'egypt',
    basePrizeEgp: 280_000,
    startHeading: Math.atan2(-(-1900 - -1420), -(-3150 - -3580)),
    distanceLabelAr: '6.8 كم',
    waypoints: [
      { x: -1420, z: -3580 },
      { x: -1900, z: -3150 },
      { x: -2500, z: -3530 },
      { x: -3040, z: -3490 },
      { x: -3580, z: -3460 },
      { x: -4400, z: -3460 },
    ],
  },
  {
    id: 'nile_luxor_aswan',
    nameAr: 'سباق الصعيد الكبير — أسيوط ← الأقصر ← أسوان',
    regionAr: 'أسيوط ← قنا ← الأقصر ← أسوان',
    descAr: 'سباق طويل على ضفاف النيل من أسيوط وقنا والأقصر حتى السد العالي.',
    country: 'egypt',
    basePrizeEgp: 310_000,
    startHeading: Math.atan2(0, -1),
    distanceLabelAr: '7.5 كم',
    waypoints: [
      { x: 160, z: 1200 },
      { x: 160, z: 1850 },
      { x: 160, z: 2500 },
      { x: 360, z: 2500 },
      { x: 320, z: 3160 },
      { x: 280, z: 3700 },
      { x: 240, z: 4240 },
      { x: 240, z: 4650 },
    ],
  },
  {
    id: 'oasis_run',
    nameAr: 'سباق الواحات الكبرى — الجيزة ← أكتوبر ← البحرية',
    regionAr: 'الجيزة ← 6 أكتوبر ← الفرافرة',
    descAr: 'طريق صحراوي مفتوح وعريض من قلب الجيزة و6 أكتوبر حتى الواحات البحرية.',
    country: 'egypt',
    basePrizeEgp: 340_000,
    startHeading: Math.atan2(-(-1150 - -560), -(-1350 - -920)),
    distanceLabelAr: '6.9 كم',
    waypoints: [
      { x: -560, z: -920 },
      { x: -1150, z: -1350 },
      { x: -1550, z: -1050 },
      { x: -1950, z: -750 },
      { x: -2350, z: -450 },
      { x: -2750, z: -150 },
      { x: -3080, z: 480 },
      { x: -3400, z: 1100 },
    ],
  },
  {
    id: 'new_capital_express',
    nameAr: 'سباق شوارع القاهرة الجديدة والعاصمة الإدارية',
    regionAr: 'وسط البلد ← الدائري ← العاصمة ← السويس',
    descAr: 'انطلاق من قلب القاهرة عبر التجمع والبرج الأيقوني بالعاصمة حتى السويس.',
    country: 'egypt',
    basePrizeEgp: 330_000,
    startHeading: Math.atan2(-(640 - 160), -(-1000 - -976)),
    distanceLabelAr: '6.2 كم',
    waypoints: [
      { x: 160, z: -976 },
      { x: 640, z: -1000 },
      { x: 895, z: -925 },
      { x: 1150, z: -850 },
      { x: 1485, z: -1095 },
      { x: 1820, z: -1340 },
      { x: 1150, z: -1205 },
      { x: 640, z: -1000 },
    ],
  },
  {
    id: 'redsea_hurghada_sprint',
    nameAr: 'سباق ساحل البحر الأحمر — السويس ← الغردقة ← مرسى علم',
    regionAr: 'السويس ← السخنة ← الغردقة',
    descAr: 'انطلاق ساحلي مذهل بمحاذاة جبال البحر الأحمر والمياه الفيروزية.',
    country: 'egypt',
    basePrizeEgp: 380_000,
    startHeading: Math.atan2(-(2340 - 1820), -(-170 - -1340)),
    distanceLabelAr: '6.6 كم',
    waypoints: [
      { x: 1820, z: -1340 },
      { x: 2080, z: -755 },
      { x: 2340, z: -170 },
      { x: 2500, z: 415 },
      { x: 2660, z: 1000 },
      { x: 2840, z: 2120 },
      { x: 3040, z: 3380 },
    ],
  },
  {
    id: 'sinai_sharm_run',
    nameAr: 'سباق سيناء الكبير — السويس ← شرم الشيخ ← طابا',
    regionAr: 'قناة السويس ← جنوب سيناء',
    descAr: 'سباق سرعات عالية عبر النفق وشرم الشيخ وحتى خليج العقبة.',
    country: 'egypt',
    basePrizeEgp: 420_000,
    startHeading: Math.atan2(-(3500 - 1820), -(-750 - -1340)),
    distanceLabelAr: '5.9 كم',
    waypoints: [
      { x: 1820, z: -1340 },
      { x: 2240, z: -1192 },
      { x: 2660, z: -1045 },
      { x: 3080, z: -898 },
      { x: 3500, z: -750 },
      { x: 3420, z: -1280 },
      { x: 3300, z: -2000 },
    ],
  },
  {
    id: 'suez_canal_sprint',
    nameAr: 'سباق قناة السويس — السويس ← الإسماعيلية ← بورسعيد',
    regionAr: 'محور قناة السويس',
    descAr: 'سباق شارع واسع بمحاذاة القناة من السويس مروراً بالإسماعيلية حتى بورسعيد والعريش.',
    country: 'egypt',
    basePrizeEgp: 350_000,
    startHeading: Math.atan2(-(1740 - 1820), -(-2420 - -1340)),
    distanceLabelAr: '5.4 كم',
    waypoints: [
      { x: 1820, z: -1340 },
      { x: 1780, z: -1880 },
      { x: 1740, z: -2420 },
      { x: 1660, z: -2960 },
      { x: 1580, z: -3500 },
      { x: 2330, z: -3440 },
      { x: 3080, z: -3380 },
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
    id: 'cairo_to_alex',
    titleAr: 'توصيل عاجل: القاهرة ← الإسكندرية',
    descAr: 'انطلق من القاهرة عبر الجيزة والطريق الصحراوي ووصّل الشحنة لإسكندرية قبل انتهاء الوقت!',
    regionAr: 'القاهرة ← الإسكندرية',
    country: 'egypt',
    rewardEgp: 320_000,
    replayRewardEgp: 120_000,
    timeLimitSec: 95,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: 160, z: -1000, labelAr: 'نقطة الانطلاق: القاهرة' },
      { x: -460, z: -920, labelAr: 'مدخل الجيزة والصحراوي' },
      { x: -940, z: -2250, labelAr: 'منتصف الطريق الصحراوي' },
      { x: -1420, z: -3580, labelAr: 'الوصول: الإسكندرية' },
    ],
  },
  {
    id: 'around_pyramids',
    titleAr: 'جولة حول الأهرامات الثلاثة',
    descAr: 'لف دورة كاملة حول هضبة أهرامات الجيزة ومرّ بكل نقاط التفتيش السياحية.',
    regionAr: 'محافظة الجيزة',
    country: 'egypt',
    rewardEgp: 220_000,
    replayRewardEgp: 85_000,
    timeLimitSec: 70,
    startHeading: 2.0,
    checkpoints: [
      { x: -930, z: -475, labelAr: 'مدخل شارع الهرم' },
      { x: -1350, z: -120, labelAr: 'جانب الهرم الأكبر' },
      { x: -1850, z: -120, labelAr: 'هضبة خفرع' },
      { x: -1900, z: -620, labelAr: 'منطقة البانوراما' },
      { x: -1280, z: -760, labelAr: 'العودة لمدخل الهرم' },
    ],
  },
  {
    id: 'cairo_ring_lap',
    titleAr: 'لفة الطريق الدائري الكاملة',
    descAr: 'اقطع لفة كاملة حول القاهرة الكبرى على الطريق الدائري بأقصى سرعة.',
    regionAr: 'القاهرة الكبرى',
    country: 'egypt',
    rewardEgp: 280_000,
    replayRewardEgp: 110_000,
    timeLimitSec: 90,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: 160, z: -1380, labelAr: 'الدائري الشمالي' },
      { x: -560, z: -1380, labelAr: 'الوراق والمريوطية' },
      { x: -560, z: -600, labelAr: 'الرماية والمنيب' },
      { x: 640, z: -600, labelAr: 'المعادي والقطامية' },
      { x: 640, z: -1380, labelAr: 'التجمع والمطار' },
    ],
  },
  {
    id: 'cairo_to_portsaid',
    titleAr: 'شحنة قناة السويس: القاهرة ← بورسعيد',
    descAr: 'سافر عبر الزقازيق والإسماعيلية وسلّم الشحنة على مدخل قناة السويس.',
    regionAr: 'القاهرة ← بورسعيد',
    country: 'egypt',
    rewardEgp: 360_000,
    replayRewardEgp: 140_000,
    timeLimitSec: 105,
    startHeading: -0.7,
    checkpoints: [
      { x: 160, z: -1000, labelAr: 'القاهرة' },
      { x: 960, z: -2000, labelAr: 'الزقازيق' },
      { x: 1740, z: -2420, labelAr: 'الإسماعيلية' },
      { x: 1580, z: -3500, labelAr: 'بورسعيد - مدخل القناة' },
    ],
  },
  {
    id: 'upper_egypt_run',
    titleAr: 'رحلة الصعيد: أسيوط ← الأقصر',
    descAr: 'انطلق جنوباً عبر سوهاج وقنا للوصول إلى معبد الكرنك في الأقصر.',
    regionAr: 'أسيوط ← الأقصر',
    country: 'egypt',
    rewardEgp: 340_000,
    replayRewardEgp: 130_000,
    timeLimitSec: 95,
    startHeading: Math.PI,
    checkpoints: [
      { x: 160, z: 1160, labelAr: 'أسيوط' },
      { x: 160, z: 1840, labelAr: 'سوهاج' },
      { x: 360, z: 2500, labelAr: 'قنا' },
      { x: 320, z: 3160, labelAr: 'الأقصر - الكرنك' },
    ],
  },
  {
    id: 'bedouin_siwa_matrouh',
    titleAr: 'تحدي البدو: سيوة ← مرسى مطروح',
    descAr: 'عبور صحراوي ممتع من واحة سيوة حتى الساحل الشمالي (يفضّل 4×4!).',
    regionAr: 'مطروح وسيوة',
    country: 'egypt',
    rewardEgp: 300_000,
    replayRewardEgp: 115_000,
    timeLimitSec: 80,
    startHeading: 0.35,
    checkpoints: [
      { x: -4040, z: -2120, labelAr: 'واحة سيوة' },
      { x: -3820, z: -2780, labelAr: 'عمق الصحراء الغربية' },
      { x: -3580, z: -3460, labelAr: 'مرسى مطروح' },
    ],
  },
  {
    id: 'simbel_trip',
    titleAr: 'رحلة المعابد: أسوان ← أبو سمبل',
    descAr: 'اعبر الصحراء الجنوبية من أسوان إلى توشكى ثم معبد أبو سمبل.',
    regionAr: 'مصر — النوبة',
    country: 'egypt',
    rewardEgp: 380_000,
    replayRewardEgp: 150_000,
    timeLimitSec: 110,
    startHeading: 1.29,
    checkpoints: [
      { x: 240, z: 4240, labelAr: 'أسوان' },
      { x: -900, z: 3900, labelAr: 'توشكى' },
      { x: -550, z: 4500, labelAr: 'الوصول: أبو سمبل' },
    ],
  },
];
