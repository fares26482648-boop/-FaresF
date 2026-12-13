import { AeroKit, HeadlightTint, RaceDifficulty } from './types';

export const STARTER_CAR_ID = 'toyota_supra';
export const INITIAL_MONEY_EGP = 150_000;

export function formatEgp(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ج.م`;
}

export const CAR_PRICES_EGP: Record<string, number> = {
  toyota_supra: 0, // Starter car (unlocked)
  bedouin_shas_pickup: 450_000,
  bmw_m4: 650_000,
  bedouin_patrol_safari: 850_000,
  nissan_gtr: 1_100_000,
  dodge_hellcat: 1_450_000,
  porsche_gt3rs: 1_950_000,
  chevrolet_camaro_1le: 2_000_000,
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
  country: 'egypt' | 'libya' | 'sudan';
  basePrizeEgp: number;
  startHeading: number;
  waypoints: Waypoint[];
  distanceLabelAr: string;
}

export const RACE_TRACKS: RaceTrackDef[] = [
  {
    id: 'cairo_downtown',
    nameAr: 'سباق وسط البلد — القاهرة',
    regionAr: 'محافظة القاهرة',
    descAr: 'سباق شوارع سريع في قلب القاهرة على المحور الرئيسي.',
    country: 'egypt',
    basePrizeEgp: 120_000,
    startHeading: 0,
    distanceLabelAr: '3.6 كم',
    waypoints: [
      { x: 160, z: 1800 },
      { x: 160, z: 1000 },
      { x: 160, z: 200 },
      { x: 160, z: -600 },
      { x: 160, z: -1200 },
      { x: 160, z: -1800 },
    ],
  },
  {
    id: 'cairo_alex_desert',
    nameAr: 'سباق القاهرة — الإسكندرية الصحراوي',
    regionAr: 'الجيزة ← الإسكندرية',
    descAr: 'سباق سرعة قصوى على الطريق الصحراوي وصولاً لعروس البحر.',
    country: 'egypt',
    basePrizeEgp: 260_000,
    startHeading: Math.atan2(960, 2660),
    distanceLabelAr: '2.8 كم',
    waypoints: [
      { x: -460, z: -920 },
      { x: -700, z: -1580 },
      { x: -940, z: -2250 },
      { x: -1180, z: -2920 },
      { x: -1420, z: -3580 },
    ],
  },
  {
    id: 'med_coastal',
    nameAr: 'سباق الساحل الشمالي — العلمين',
    regionAr: 'الإسكندرية ← مطروح',
    descAr: 'منافسة مفتوحة بمحاذاة البحر المتوسط وسرعات عالية جداً.',
    country: 'egypt',
    basePrizeEgp: 210_000,
    startHeading: Math.atan2(2160, -120),
    distanceLabelAr: '2.2 كم',
    waypoints: [
      { x: -1420, z: -3580 },
      { x: -1960, z: -3550 },
      { x: -2500, z: -3520 },
      { x: -3040, z: -3490 },
      { x: -3580, z: -3460 },
    ],
  },
  {
    id: 'nile_luxor_aswan',
    nameAr: 'سباق الصعيد — الأقصر ← أسوان',
    regionAr: 'الأقصر ← أسوان',
    descAr: 'سباق ساحر على ضفاف النيل من معبد الكرنك حتى السد العالي.',
    country: 'egypt',
    basePrizeEgp: 200_000,
    startHeading: Math.PI,
    distanceLabelAr: '1.1 كم',
    waypoints: [
      { x: 320, z: 3160 },
      { x: 295, z: 3500 },
      { x: 270, z: 3860 },
      { x: 240, z: 4240 },
    ],
  },
  {
    id: 'libya_coastal_run',
    nameAr: 'سباق الساحل الليبي — بنغازي ← أجدابيا',
    regionAr: 'ليبيا — برقة',
    descAr: 'سباق دولي مفتوح على الطريق السريع بين بنغازي وأجدابيا.',
    country: 'libya',
    basePrizeEgp: 300_000,
    startHeading: Math.PI,
    distanceLabelAr: '1.6 كم',
    waypoints: [
      { x: -6950, z: -3280 },
      { x: -6960, z: -2920 },
      { x: -6980, z: -2520 },
      { x: -7515, z: -2650 },
      { x: -8050, z: -2780 },
    ],
  },
  {
    id: 'sudan_tahaddi_run',
    nameAr: 'سباق طريق التحدي — عطبرة ← الخرطوم',
    regionAr: 'السودان — نهر النيل',
    descAr: 'تحدي سرعة مفتوح من عطبرة وصولاً لقلب العاصمة الخرطوم.',
    country: 'sudan',
    basePrizeEgp: 280_000,
    startHeading: Math.PI,
    distanceLabelAr: '1.2 كم',
    waypoints: [
      { x: 680, z: 7340 },
      { x: 600, z: 7600 },
      { x: 510, z: 7880 },
      { x: 420, z: 8160 },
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
  country: 'egypt' | 'libya' | 'sudan';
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
    id: 'border_aswan_halfa',
    titleAr: 'عابر الحدود: أسوان ← وادي حلفا',
    descAr: 'انطلق من أسوان واعبر معبر قسطل المفتوح نحو جمهورية السودان.',
    regionAr: 'مصر ⇄ السودان',
    country: 'sudan',
    rewardEgp: 380_000,
    replayRewardEgp: 150_000,
    timeLimitSec: 75,
    startHeading: Math.PI,
    checkpoints: [
      { x: 240, z: 4240, labelAr: 'أسوان' },
      { x: 240, z: 4820, labelAr: 'معبر قسطل الحدودي' },
      { x: 240, z: 5200, labelAr: 'وادي حلفا — السودان' },
    ],
  },
  {
    id: 'border_salloum_derna',
    titleAr: 'طريق الساحل الليبي: السلوم ← درنة',
    descAr: 'اعبر معبر السلوم/امساعد ومُر بطبرق حتى درنة على الجبل الأخضر.',
    regionAr: 'مصر ⇄ ليبيا',
    country: 'libya',
    rewardEgp: 420_000,
    replayRewardEgp: 160_000,
    timeLimitSec: 90,
    startHeading: Math.PI / 2,
    checkpoints: [
      { x: -4680, z: -3460, labelAr: 'معبر السلوم - امساعد' },
      { x: -5050, z: -3420, labelAr: 'مدينة طبرق' },
      { x: -5950, z: -3520, labelAr: 'الوصول: درنة' },
    ],
  },
];
