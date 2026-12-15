import { DUNE_FIELDS, getDuneFieldAt, getDuneMask, getDuneProfile } from './dunes';

export const WORLD_MIN_X = -5000;
export const WORLD_MAX_X = 5200;
export const WORLD_MIN_Z = -5000;
export const WORLD_MAX_Z = 5200;

export const PLAY_MIN_X = -4700;
export const PLAY_MAX_X = 4920;
export const PLAY_MIN_Z = -4860;
export const PLAY_MAX_Z = 4800;

export const MAP_HALF = 5000;
export const MAP_PLAY_LIMIT = 4860;
export const STREET_RACE_X = 160;
export const STREET_RACE_START_Z = 1800;
export const STREET_RACE_END_Z = -1800;

export type HubKind = 'capital' | 'coastal' | 'nile' | 'canal' | 'oasis' | 'sinai';

export interface GovernorateDef {
  id: string;
  country: 'egypt';
  nameAr: string;
  cityAr: string;
  x: number;
  z: number;
  radius: number;
  hubKind: HubKind;
  blocks: number;
  maxHeight: number;
  paletteIndices: number[];
}

export interface RoadDef {
  id: string;
  nameAr: string;
  kind: 'coastal' | 'desert' | 'agri' | 'urban' | 'express';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

/**
 * Egypt: the 27 governorates plus major cities, resorts and oases.
 * X: Western Desert (-4700) -> Sinai (+4920) · Z: Mediterranean (-4860) -> Southern border (+4800)
 */
export const EGYPT_GOVERNORATES: GovernorateDef[] = [
  // ======================== EGYPT (27 GOVERNORATES) ========================
  {
    id: 'cairo',
    country: 'egypt',
    nameAr: 'محافظة القاهرة',
    cityAr: 'القاهرة - وسط البلد',
    x: 160,
    z: -1000,
    radius: 360,
    hubKind: 'capital',
    blocks: 34,
    maxHeight: 195,
    paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'giza',
    country: 'egypt',
    nameAr: 'محافظة الجيزة',
    cityAr: 'الجيزة والأهرامات',
    x: -460,
    z: -920,
    radius: 340,
    hubKind: 'capital',
    blocks: 20,
    maxHeight: 112,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'qalyubia',
    country: 'egypt',
    nameAr: 'محافظة القليوبية',
    cityAr: 'بنها',
    x: 160,
    z: -1620,
    radius: 190,
    hubKind: 'nile',
    blocks: 10,
    maxHeight: 50,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'alexandria',
    country: 'egypt',
    nameAr: 'محافظة الإسكندرية',
    cityAr: 'الإسكندرية - عروس البحر المتوسط',
    x: -1420,
    z: -3580,
    radius: 340,
    hubKind: 'coastal',
    blocks: 28,
    maxHeight: 128,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'matrouh',
    country: 'egypt',
    nameAr: 'محافظة مطروح',
    cityAr: 'مرسى مطروح والساحل الشمالي',
    x: -3580,
    z: -3460,
    radius: 280,
    hubKind: 'coastal',
    blocks: 12,
    maxHeight: 54,
    paletteIndices: [3, 5, 0],
  },
  {
    id: 'beheira',
    country: 'egypt',
    nameAr: 'محافظة البحيرة',
    cityAr: 'دمنهور',
    x: -880,
    z: -2800,
    radius: 210,
    hubKind: 'nile',
    blocks: 11,
    maxHeight: 52,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'kafr_el_sheikh',
    country: 'egypt',
    nameAr: 'محافظة كفر الشيخ',
    cityAr: 'كفر الشيخ وبلطيم',
    x: -200,
    z: -3300,
    radius: 200,
    hubKind: 'nile',
    blocks: 10,
    maxHeight: 46,
    paletteIndices: [0, 3, 6],
  },
  {
    id: 'gharbia',
    country: 'egypt',
    nameAr: 'محافظة الغربية',
    cityAr: 'طنطا',
    x: 160,
    z: -2380,
    radius: 210,
    hubKind: 'nile',
    blocks: 14,
    maxHeight: 62,
    paletteIndices: [0, 1, 2, 3],
  },
  {
    id: 'zefta',
    country: 'egypt',
    nameAr: 'مركز زفتى',
    cityAr: 'مدينة زفتى',
    x: 420,
    z: -2050,
    radius: 125,
    hubKind: 'nile',
    blocks: 9,
    maxHeight: 30,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'monufia',
    country: 'egypt',
    nameAr: 'محافظة المنوفية',
    cityAr: 'شبين الكوم',
    x: -200,
    z: -2000,
    radius: 195,
    hubKind: 'nile',
    blocks: 10,
    maxHeight: 48,
    paletteIndices: [0, 1, 3],
  },
  {
    id: 'dakahlia',
    country: 'egypt',
    nameAr: 'محافظة الدقهلية',
    cityAr: 'المنصورة',
    x: 620,
    z: -2800,
    radius: 225,
    hubKind: 'nile',
    blocks: 15,
    maxHeight: 78,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'damietta',
    country: 'egypt',
    nameAr: 'محافظة دمياط',
    cityAr: 'دمياط ورأس البر',
    x: 920,
    z: -3500,
    radius: 215,
    hubKind: 'coastal',
    blocks: 12,
    maxHeight: 58,
    paletteIndices: [3, 5, 0],
  },
  {
    id: 'sharqia',
    country: 'egypt',
    nameAr: 'محافظة الشرقية',
    cityAr: 'الزقازيق',
    x: 960,
    z: -2000,
    radius: 210,
    hubKind: 'nile',
    blocks: 12,
    maxHeight: 56,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'port_said',
    country: 'egypt',
    nameAr: 'محافظة بورسعيد',
    cityAr: 'بورسعيد - مدخل القناة',
    x: 1580,
    z: -3500,
    radius: 250,
    hubKind: 'canal',
    blocks: 15,
    maxHeight: 72,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'ismailia',
    country: 'egypt',
    nameAr: 'محافظة الإسماعيلية',
    cityAr: 'الإسماعيلية - بحيرة التمساح',
    x: 1740,
    z: -2420,
    radius: 225,
    hubKind: 'canal',
    blocks: 12,
    maxHeight: 56,
    paletteIndices: [3, 5, 0],
  },
  {
    id: 'suez',
    country: 'egypt',
    nameAr: 'محافظة السويس',
    cityAr: 'السويس وخليج السويس',
    x: 1820,
    z: -1340,
    radius: 240,
    hubKind: 'canal',
    blocks: 14,
    maxHeight: 64,
    paletteIndices: [2, 4, 0, 5],
  },
  {
    id: 'north_sinai',
    country: 'egypt',
    nameAr: 'محافظة شمال سيناء',
    cityAr: 'العريش',
    x: 3080,
    z: -3380,
    radius: 250,
    hubKind: 'sinai',
    blocks: 10,
    maxHeight: 42,
    paletteIndices: [0, 3, 1],
  },
  {
    id: 'south_sinai',
    country: 'egypt',
    nameAr: 'محافظة جنوب سيناء',
    cityAr: 'شرم الشيخ وسانت كاترين',
    x: 3500,
    z: -750,
    radius: 280,
    hubKind: 'sinai',
    blocks: 14,
    maxHeight: 48,
    paletteIndices: [3, 6, 5, 0],
  },
  {
    id: 'fayoum',
    country: 'egypt',
    nameAr: 'محافظة الفيوم',
    cityAr: 'الفيوم وبحيرة قارون',
    x: -750,
    z: -250,
    radius: 220,
    hubKind: 'oasis',
    blocks: 11,
    maxHeight: 44,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'beni_suef',
    country: 'egypt',
    nameAr: 'محافظة بني سويف',
    cityAr: 'بني سويف',
    x: 160,
    z: -250,
    radius: 195,
    hubKind: 'nile',
    blocks: 10,
    maxHeight: 48,
    paletteIndices: [0, 1, 3],
  },
  {
    id: 'minya',
    country: 'egypt',
    nameAr: 'محافظة المنيا',
    cityAr: 'المنيا - عروس الصعيد',
    x: 160,
    z: 460,
    radius: 210,
    hubKind: 'nile',
    blocks: 11,
    maxHeight: 52,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'asyut',
    country: 'egypt',
    nameAr: 'محافظة أسيوط',
    cityAr: 'أسيوط',
    x: 160,
    z: 1160,
    radius: 220,
    hubKind: 'nile',
    blocks: 14,
    maxHeight: 62,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'sohag',
    country: 'egypt',
    nameAr: 'محافظة سوهاج',
    cityAr: 'سوهاج',
    x: 160,
    z: 1840,
    radius: 210,
    hubKind: 'nile',
    blocks: 11,
    maxHeight: 48,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'qena',
    country: 'egypt',
    nameAr: 'محافظة قنا',
    cityAr: 'قنا ومعبد دندرة',
    x: 360,
    z: 2500,
    radius: 215,
    hubKind: 'nile',
    blocks: 11,
    maxHeight: 48,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'luxor',
    country: 'egypt',
    nameAr: 'محافظة الأقصر',
    cityAr: 'الأقصر - طيبة ومعبد الكرنك',
    x: 320,
    z: 3160,
    radius: 265,
    hubKind: 'nile',
    blocks: 13,
    maxHeight: 44,
    paletteIndices: [0, 1, 3],
  },
  {
    id: 'aswan',
    country: 'egypt',
    nameAr: 'محافظة أسوان',
    cityAr: 'أسوان والسد العالي',
    x: 240,
    z: 4240,
    radius: 270,
    hubKind: 'nile',
    blocks: 13,
    maxHeight: 42,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'red_sea',
    country: 'egypt',
    nameAr: 'محافظة البحر الأحمر',
    cityAr: 'الغردقة ومرسى علم',
    x: 2660,
    z: 1000,
    radius: 290,
    hubKind: 'coastal',
    blocks: 16,
    maxHeight: 64,
    paletteIndices: [3, 5, 2, 0],
  },
  {
    id: 'new_valley',
    country: 'egypt',
    nameAr: 'محافظة الوادي الجديد',
    cityAr: 'الخارجة والواحات',
    x: -2840,
    z: 2460,
    radius: 260,
    hubKind: 'oasis',
    blocks: 10,
    maxHeight: 38,
    paletteIndices: [0, 1, 6],
  },

  {
    id: 'salloum', country: 'egypt', nameAr: 'مدينة السلوم', cityAr: 'السلوم وهضبتها',
    x: -4400, z: -3460, radius: 150, hubKind: 'coastal', blocks: 7, maxHeight: 26, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'alamein', country: 'egypt', nameAr: 'مدينة العلمين الجديدة', cityAr: 'أبراج العلمين',
    x: -2500, z: -3530, radius: 200, hubKind: 'coastal', blocks: 10, maxHeight: 150, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'borg_arab', country: 'egypt', nameAr: 'مدينة برج العرب', cityAr: 'برج العرب الجديدة',
    x: -1900, z: -3150, radius: 150, hubKind: 'capital', blocks: 7, maxHeight: 40, paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'wadi_natrun', country: 'egypt', nameAr: 'وادي النطرون', cityAr: 'الأديرة والمزارع',
    x: -850, z: -2000, radius: 140, hubKind: 'oasis', blocks: 6, maxHeight: 22, paletteIndices: [0, 1, 6],
  },
  {
    id: 'october', country: 'egypt', nameAr: 'مدينة 6 أكتوبر', cityAr: '6 أكتوبر والشيخ زايد',
    x: -1150, z: -1350, radius: 200, hubKind: 'capital', blocks: 12, maxHeight: 70, paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'new_capital', country: 'egypt', nameAr: 'العاصمة الإدارية الجديدة', cityAr: 'الحي المالي والبرج الأيقوني',
    x: 1150, z: -850, radius: 240, hubKind: 'capital', blocks: 14, maxHeight: 190, paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'tenth_ramadan', country: 'egypt', nameAr: 'مدينة العاشر من رمضان', cityAr: 'المنطقة الصناعية',
    x: 1150, z: -1650, radius: 150, hubKind: 'capital', blocks: 8, maxHeight: 40, paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'helwan', country: 'egypt', nameAr: 'حلوان', cityAr: 'حلوان والمعصرة',
    x: 720, z: -200, radius: 160, hubKind: 'nile', blocks: 9, maxHeight: 42, paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'siwa', country: 'egypt', nameAr: 'واحة سيوة', cityAr: 'شالي القديمة',
    x: -3880, z: -2100, radius: 150, hubKind: 'oasis', blocks: 8, maxHeight: 24, paletteIndices: [0, 1, 6],
  },
  {
    id: 'bahariya', country: 'egypt', nameAr: 'الواحات البحرية', cityAr: 'الباويطي',
    x: -2750, z: -150, radius: 160, hubKind: 'oasis', blocks: 8, maxHeight: 24, paletteIndices: [0, 1, 6],
  },
  {
    id: 'farafra', country: 'egypt', nameAr: 'واحة الفرافرة', cityAr: 'الفرافرة والصحراء البيضاء',
    x: -3400, z: 1100, radius: 150, hubKind: 'oasis', blocks: 7, maxHeight: 22, paletteIndices: [0, 1, 6],
  },
  {
    id: 'dakhla', country: 'egypt', nameAr: 'الواحات الداخلة', cityAr: 'موط والقصر',
    x: -3600, z: 2900, radius: 200, hubKind: 'oasis', blocks: 9, maxHeight: 28, paletteIndices: [0, 1, 6],
  },
  {
    id: 'oweinat', country: 'egypt', nameAr: 'شرق العوينات', cityAr: 'مزارع العوينات',
    x: -2900, z: 4450, radius: 150, hubKind: 'oasis', blocks: 6, maxHeight: 20, paletteIndices: [0, 1, 6],
  },
  {
    id: 'toshka', country: 'egypt', nameAr: 'توشكى', cityAr: 'مشروع توشكى',
    x: -900, z: 3900, radius: 150, hubKind: 'oasis', blocks: 6, maxHeight: 24, paletteIndices: [0, 1, 6],
  },
  {
    id: 'abu_simbel', country: 'egypt', nameAr: 'أبو سمبل', cityAr: 'معبدي أبو سمبل',
    x: -550, z: 4500, radius: 150, hubKind: 'nile', blocks: 7, maxHeight: 24, paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'kom_ombo', country: 'egypt', nameAr: 'كوم أمبو', cityAr: 'كوم أمبو والمعبد',
    x: 270, z: 3720, radius: 130, hubKind: 'nile', blocks: 7, maxHeight: 30, paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'el_gouna', country: 'egypt', nameAr: 'الجونة', cityAr: 'منتجع الجونة',
    x: 2455, z: 380, radius: 130, hubKind: 'coastal', blocks: 8, maxHeight: 34, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'safaga', country: 'egypt', nameAr: 'سفاجا', cityAr: 'ميناء سفاجا',
    x: 2785, z: 1770, radius: 150, hubKind: 'coastal', blocks: 8, maxHeight: 36, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'marsa_alam', country: 'egypt', nameAr: 'مرسى علم', cityAr: 'قرى وشواطئ مرسى علم',
    x: 2975, z: 2900, radius: 140, hubKind: 'coastal', blocks: 7, maxHeight: 30, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'shalateen', country: 'egypt', nameAr: 'الشلاتين', cityAr: 'سوق الشلاتين',
    x: 3050, z: 3900, radius: 130, hubKind: 'coastal', blocks: 6, maxHeight: 20, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'saint_catherine', country: 'egypt', nameAr: 'سانت كاترين', cityAr: 'جبل موسى والدير',
    x: 3050, z: -1500, radius: 140, hubKind: 'sinai', blocks: 6, maxHeight: 20, paletteIndices: [1, 3, 6],
  },
  {
    id: 'dahab', country: 'egypt', nameAr: 'دهب', cityAr: 'كورنيش دهب',
    x: 3420, z: -1280, radius: 130, hubKind: 'coastal', blocks: 7, maxHeight: 24, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'nuweiba', country: 'egypt', nameAr: 'نويبع', cityAr: 'ميناء نويبع',
    x: 3300, z: -2000, radius: 130, hubKind: 'coastal', blocks: 6, maxHeight: 26, paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'taba', country: 'egypt', nameAr: 'طابا', cityAr: 'طابا هايتس',
    x: 3850, z: -2350, radius: 120, hubKind: 'coastal', blocks: 6, maxHeight: 34, paletteIndices: [2, 3, 5, 0],
  },
];

// Every town is drawn bigger than its base size: wider footprint and longer built-up streets
for (const gov of EGYPT_GOVERNORATES) {
  gov.radius = Math.round(gov.radius * 1.3);
}

export interface RingFlyoverDef {
  id: string;
  nameAr: string;
  axis: 'x' | 'z';
  fixedCoord: number;
  start: number;
  end: number;
  rampLen: number;
  deckY: number;
  width: number;
}

export const RING_FLYOVERS: RingFlyoverDef[] = [
  {
    id: 'ring_north_flyover',
    nameAr: 'كوبري الدائري العُلوي (محور النيل — وسط البلد)',
    axis: 'x',
    fixedCoord: -1380,
    start: -180,
    end: 265,
    rampLen: 72,
    deckY: 7.2,
    width: 28,
  },
  {
    id: 'ring_south_flyover',
    nameAr: 'كوبري الدائري الجنوبي العُلوي (المنيب)',
    axis: 'x',
    fixedCoord: -600,
    start: -155,
    end: 255,
    rampLen: 70,
    deckY: 7.0,
    width: 28,
  },
];

export function evalFlyoverDeckY(
  f: RingFlyoverDef,
  x: number,
  z: number
): { onSpan: boolean; y: number; perpDist: number } {
  const along = f.axis === 'x' ? x : z;
  const perpDist = Math.abs((f.axis === 'x' ? z : x) - f.fixedCoord);
  if (along < f.start || along > f.end || perpDist > f.width * 0.5 + 1.5) {
    return { onSpan: false, y: 0, perpDist };
  }
  const dStart = along - f.start;
  const dEnd = f.end - along;
  let factor = 1;
  if (dStart < f.rampLen) {
    const t = Math.max(0, Math.min(1, dStart / f.rampLen));
    factor = t * t * (3 - 2 * t);
  } else if (dEnd < f.rampLen) {
    const t = Math.max(0, Math.min(1, dEnd / f.rampLen));
    factor = t * t * (3 - 2 * t);
  }
  return { onSpan: true, y: f.deckY * factor, perpDist };
}

export function getRoadElevationAt(
  x: number,
  z: number,
  curY: number,
  roadId?: string,
  preferElevated = false
): number {
  for (let i = 0; i < RING_FLYOVERS.length; i++) {
    const f = RING_FLYOVERS[i];
    const res = evalFlyoverDeckY(f, x, z);
    if (!res.onSpan || res.perpDist > f.width * 0.5 + 0.8) continue;
    if (preferElevated) return res.y;
    if (roadId && roadId.startsWith('ring_')) return res.y;
    if (curY > 2.0 || Math.abs(curY - res.y) < 2.2) return res.y;
  }
  return 0;
}

let junctionDiscs: [number, number, number][] | null = null;

/**
 * Height of the painted road surface above the ground, matching the meshes built in cityBuilder:
 * highways 8 cm, village lanes 6 cm, junction caps 10 cm and a sloping shoulder. 0 away from roads.
 */
export function getRoadSurfaceY(x: number, z: number): number {
  const { dist, road } = getMinRoadDistance(x, z);
  if (dist > 3.6) return 0;
  if (!junctionDiscs) {
    junctionDiscs = EGYPT_ROADS.flatMap((r): [number, number, number][] => [
      [r.x1, r.z1, r.width * 0.72],
      [r.x2, r.z2, r.width * 0.72],
    ]);
  }
  for (let i = 0; i < junctionDiscs.length; i++) {
    const [jx, jz, jr] = junctionDiscs[i];
    const dx = x - jx;
    const dz = z - jz;
    if (dx * dx + dz * dz < jr * jr) return 0.1;
  }
  if (dist <= 0) return road.width <= 16 ? 0.06 : 0.08;
  return Math.max(0, 0.055 - (dist + 0.25) * 0.072);
}

/**
 * Egyptian coastal, Nile, desert and city highways
 */
export const EGYPT_ROADS: RoadDef[] = [
  // International Connector Highways linking London (West) directly into Egypt (East)
  { id: 'london_egypt_main', nameAr: 'طريق لندن — مصر الدولي (بوابة ووترلو)', kind: 'express', x1: -6085, z1: -1315, x2: -5000, z2: -1350, width: 38 },
  { id: 'london_egypt_october', nameAr: 'طريق لندن — مصر السريع (إلى 6 أكتوبر والقاهرة)', kind: 'express', x1: -5000, z1: -1350, x2: -1150, z2: -1350, width: 42 },
  { id: 'london_egypt_siwa', nameAr: 'محور لندن — سيوة والسلوم', kind: 'desert', x1: -5000, z1: -1350, x2: -4040, z2: -2120, width: 34 },
  { id: 'london_egypt_bahariya', nameAr: 'طريق لندن — الواحات البحرية', kind: 'desert', x1: -5000, z1: -1350, x2: -2750, z2: -150, width: 34 },
  { id: 'london_canary_ramp', nameAr: 'محور كناري وورف — طريق مصر الشمالي', kind: 'express', x1: -5680, z1: -2310, x2: -5000, z2: -2150, width: 30 },
  // New cross-country links
  { id: 'minya_farafra', nameAr: 'طريق المنيا - الواحات', kind: 'desert', x1: 160, z1: 460, x2: -2750, z2: -150, width: 34 },
  { id: 'dakhla_toshka', nameAr: 'درب الداخلة - توشكى', kind: 'desert', x1: -3600, z1: 2900, x2: -900, z2: 3900, width: 34 },
  { id: 'suez_nakhl_taba', nameAr: 'طريق السويس - نخل - طابا', kind: 'desert', x1: 1820, z1: -1340, x2: 3300, z2: -2000, width: 34 },
  // 1. Mediterranean International Coastal Highway (Egypt)
  { id: 'coast_west', nameAr: 'الطريق الساحلي الدولي (مطروح - السلوم)', kind: 'coastal', x1: -4400, z1: -3460, x2: -3580, z2: -3460, width: 38 },
  { id: 'coast_alamein', nameAr: 'الساحل الشمالي - العلمين', kind: 'coastal', x1: -3580, z1: -3460, x2: -1420, z2: -3580, width: 42 },
  { id: 'coast_delta_w', nameAr: 'الساحلي الدولي (الإسكندرية - بلطيم)', kind: 'coastal', x1: -1420, z1: -3580, x2: -200, z2: -3300, width: 40 },
  { id: 'coast_delta_e', nameAr: 'الساحلي الدولي (كفر الشيخ - دمياط)', kind: 'coastal', x1: -200, z1: -3300, x2: 920, z2: -3500, width: 40 },
  { id: 'coast_portsaid', nameAr: 'محور دمياط - بورسعيد الساحلي', kind: 'coastal', x1: 920, z1: -3500, x2: 1580, z2: -3500, width: 40 },
  { id: 'coast_sinai', nameAr: 'ساحلي شمال سيناء (بورسعيد - العريش)', kind: 'coastal', x1: 1580, z1: -3500, x2: 3080, z2: -3380, width: 36 },
  { id: 'coast_rafah', nameAr: 'طريق العريش - رفح', kind: 'coastal', x1: 3080, z1: -3380, x2: 4320, z2: -3340, width: 34 },

  // 2. Red Sea Coastal Highway & Sinai Peninsula Loop + Halayeb Corridor
  { id: 'redsea_sokhna', nameAr: 'طريق السويس - العين السخنة', kind: 'coastal', x1: 1820, z1: -1340, x2: 2340, z2: -170, width: 40 },
  { id: 'redsea_hurghada', nameAr: 'طريق البحر الأحمر الساحلي (الغردقة)', kind: 'coastal', x1: 2340, z1: -170, x2: 2660, z2: 1000, width: 40 },
  { id: 'redsea_marsa', nameAr: 'ساحلي الغردقة - سفاجا - مرسى علم', kind: 'coastal', x1: 2660, z1: 1000, x2: 3040, z2: 3380, width: 36 },
  { id: 'redsea_border_open', nameAr: 'طريق شلاتين - حلايب الساحلي', kind: 'coastal', x1: 3040, z1: 3380, x2: 3086, z2: 4650, width: 34 },
  { id: 'sinai_south', nameAr: 'نفق الشهيد أحمد حمدي - شرم الشيخ', kind: 'coastal', x1: 1820, z1: -1340, x2: 3500, z2: -750, width: 40 },
  { id: 'sinai_east', nameAr: 'طريق شرم الشيخ - دهب - نويبع - العريش', kind: 'desert', x1: 3500, z1: -750, x2: 3080, z2: -3380, width: 34 },

  // 3. National Nile Expressway
  { id: 'nile_spine_n', nameAr: 'محور الدلتا السريع (القاهرة - طنطا - كفر الشيخ)', kind: 'express', x1: 160, z1: -3300, x2: 160, z2: -1000, width: 48 },
  { id: 'nile_spine_s', nameAr: 'طريق الصعيد السريع (القاهرة - أسيوط - قنا)', kind: 'express', x1: 160, z1: -1000, x2: 160, z2: 2500, width: 48 },
  { id: 'qena_link', nameAr: 'محور قنا - سوهاج', kind: 'express', x1: 160, z1: 2500, x2: 360, z2: 2500, width: 38 },
  { id: 'luxor_aswan_1', nameAr: 'طريق قنا - الأقصر', kind: 'express', x1: 360, z1: 2500, x2: 320, z2: 3160, width: 40 },
  { id: 'luxor_aswan_2', nameAr: 'طريق الأقصر - أسوان والسد العالي', kind: 'express', x1: 320, z1: 3160, x2: 240, z2: 4240, width: 40 },
  { id: 'aswan_south', nameAr: 'طريق بحيرة ناصر الجنوبي', kind: 'express', x1: 240, z1: 4240, x2: 240, z2: 4700, width: 38 },

  // 4. Cairo - Alexandria Desert & Delta Agricultural Highways
  { id: 'cairo_alex_desert', nameAr: 'طريق القاهرة - الإسكندرية الصحراوي', kind: 'desert', x1: -460, z1: -920, x2: -1420, z2: -3580, width: 44 },
  { id: 'pyramids_ave', nameAr: 'شارع الهرم السياحي - هضبة الجيزة', kind: 'urban', x1: -460, z1: -920, x2: -920, z2: -510, width: 36 },
  { id: 'cairo_giza_axis', nameAr: 'محور 26 يوليو وكوبري التحرير', kind: 'urban', x1: -960, z1: -920, x2: 640, z2: -1000, width: 40 },
  { id: 'agri_west_1', nameAr: 'الطريق الزراعي (بنها - شبين الكوم)', kind: 'agri', x1: 160, z1: -1620, x2: -200, z2: -2000, width: 28 },
  { id: 'agri_west_2', nameAr: 'الطريق الزراعي (شبين - دمنهور)', kind: 'agri', x1: -200, z1: -2000, x2: -880, z2: -2800, width: 28 },
  { id: 'agri_west_3', nameAr: 'الطريق الزراعي (دمنهور - الإسكندرية)', kind: 'agri', x1: -880, z1: -2800, x2: -1420, z2: -3580, width: 28 },
  { id: 'agri_east_1', nameAr: 'محور المنصورة (طنطا - المنصورة)', kind: 'agri', x1: 160, z1: -2380, x2: 620, z2: -2800, width: 28 },
  { id: 'agri_east_2', nameAr: 'محور دمياط (المنصورة - دمياط)', kind: 'agri', x1: 620, z1: -2800, x2: 920, z2: -3500, width: 28 },

  // مركز زفتى: الطريق إلى المدينة وطرق القرى
  { id: 'zefta_road', nameAr: 'طريق زفتى', kind: 'urban', x1: 160, z1: -2050, x2: 420, z2: -2050, width: 24 },
  { id: 'zefta_nahtay', nameAr: 'طريق زفتى - نهطاي', kind: 'urban', x1: 420, z1: -2050, x2: 285, z2: -1890, width: 14 },
  { id: 'zefta_kafr_dib', nameAr: 'طريق زفتى - كفر الديب', kind: 'urban', x1: 420, z1: -2050, x2: 462, z2: -1858, width: 14 },
  { id: 'zefta_kafr_shahin', nameAr: 'طريق زفتى - كفر شاهين', kind: 'urban', x1: 420, z1: -2050, x2: 272, z2: -2196, width: 14 },
  { id: 'zefta_aysha', nameAr: 'طريق زفتى - العايشة', kind: 'urban', x1: 420, z1: -2050, x2: 458, z2: -2236, width: 14 },

  // 5. Cairo - Suez Canal Corridor
  { id: 'cairo_suez', nameAr: 'طريق القاهرة - السويس الصحراوي', kind: 'desert', x1: 160, z1: -1000, x2: 1820, z2: -1340, width: 44 },
  { id: 'cairo_ismailia_1', nameAr: 'طريق الزقازيق - القاهرة', kind: 'agri', x1: 160, z1: -1000, x2: 960, z2: -2000, width: 30 },
  { id: 'cairo_ismailia_2', nameAr: 'طريق الزقازيق - الإسماعيلية', kind: 'agri', x1: 960, z1: -2000, x2: 1740, z2: -2420, width: 30 },
  { id: 'canal_axis_n', nameAr: 'محور قناة السويس (الإسماعيلية - بورسعيد)', kind: 'coastal', x1: 1740, z1: -2420, x2: 1580, z2: -3500, width: 38 },
  { id: 'canal_axis_s', nameAr: 'محور قناة السويس (السويس - الإسماعيلية)', kind: 'coastal', x1: 1820, z1: -1340, x2: 1740, z2: -2420, width: 38 },

  // 6. Trans-Desert & Western Oasis Overland Highways
  { id: 'fayoum_desert', nameAr: 'طريق الفيوم الصحراوي (الأهرامات - الفيوم)', kind: 'desert', x1: -460, z1: -920, x2: -750, z2: -250, width: 38 },
  { id: 'fayoum_benisuef', nameAr: 'وصلة الفيوم - بني سويف', kind: 'agri', x1: -750, z1: -250, x2: 160, z2: -250, width: 28 },
  { id: 'oases_kharga', nameAr: 'طريق الواحات (الفيوم - الوادي الجديد)', kind: 'desert', x1: -750, z1: -250, x2: -2840, z2: 2460, width: 34 },
  { id: 'siwa_matrouh', nameAr: 'طريق مطروح - واحة سيوة البري', kind: 'desert', x1: -3580, z1: -3460, x2: -4040, z2: -2120, width: 32 },
  { id: 'siwa_kharga', nameAr: 'درب الصحراء الغربية (سيوة - الخارجة)', kind: 'desert', x1: -4040, z1: -2120, x2: -2840, z2: 2460, width: 30 },
  { id: 'asyut_kharga', nameAr: 'طريق أسيوط - الوادي الجديد', kind: 'desert', x1: 160, z1: 1160, x2: -2840, z2: 2460, width: 34 },
  { id: 'kharga_luxor', nameAr: 'طريق الوادي الجديد - الأقصر', kind: 'desert', x1: -2840, z1: 2460, x2: 320, z2: 3160, width: 32 },
  { id: 'kharga_aswan', nameAr: 'طريق درب الأربعين (الخارجة - أسوان)', kind: 'desert', x1: -2840, z1: 2460, x2: 240, z2: 4240, width: 32 },
  { id: 'qena_safaga', nameAr: 'طريق قنا - سفاجا - الغردقة البري', kind: 'desert', x1: 360, z1: 2500, x2: 2660, z2: 1000, width: 36 },

  // 7. Greater Cairo Ring Road & Downtown Arterials (Widened Boulevards for Multi-Car Street Racing)
  { id: 'ring_north_w', nameAr: 'الطريق الدائري الشمالي (الوراق - محور الضبعة)', kind: 'express', x1: -560, z1: -1380, x2: 160, z2: -1380, width: 46 },
  { id: 'ring_north_e', nameAr: 'الطريق الدائري الشمالي (مسطرد - المرج - السلام)', kind: 'express', x1: 160, z1: -1380, x2: 640, z2: -1380, width: 46 },
  { id: 'ring_east_n', nameAr: 'الطريق الدائري الشرقي (التجمع - المطار)', kind: 'express', x1: 640, z1: -1380, x2: 640, z2: -1000, width: 46 },
  { id: 'ring_east_s', nameAr: 'الطريق الدائري الشرقي (القطامية - المعادي)', kind: 'express', x1: 640, z1: -1000, x2: 640, z2: -600, width: 46 },
  { id: 'ring_south_e', nameAr: 'الطريق الدائري الجنوبي (الأوتوستراد - كوبري المنيب)', kind: 'express', x1: 640, z1: -600, x2: 160, z2: -600, width: 46 },
  { id: 'ring_south_w', nameAr: 'الطريق الدائري الجنوبي (المنيب - المريوطية - الهرم)', kind: 'express', x1: 160, z1: -600, x2: -560, z2: -600, width: 46 },
  { id: 'ring_west_s', nameAr: 'الطريق الدائري الغربي (الرماية - المنصورية)', kind: 'express', x1: -560, z1: -600, x2: -560, z2: -920, width: 46 },
  { id: 'ring_west_n', nameAr: 'الطريق الدائري الغربي (المريوطية - محور 26 يوليو)', kind: 'express', x1: -560, z1: -920, x2: -560, z2: -1380, width: 46 },
  { id: 'ring_giza_link', nameAr: 'وصلة الدائري - ميدان الرماية وطريق الإسكندرية', kind: 'express', x1: -560, z1: -920, x2: -460, z2: -920, width: 42 },
  { id: 'cairo_downtown_ns_w', nameAr: 'شارع القصر العيني والزمالك', kind: 'urban', x1: -40, z1: -1290, x2: -40, z2: -710, width: 38 },
  { id: 'cairo_downtown_ns_e', nameAr: 'شارع صلاح سالم والقاهرة الجديدة', kind: 'urban', x1: 520, z1: -1290, x2: 520, z2: -710, width: 38 },
  { id: 'cairo_downtown_ew_n', nameAr: 'محور روض الفرج', kind: 'urban', x1: -500, z1: -1250, x2: 550, z2: -1250, width: 38 },
  { id: 'cairo_downtown_ew_s', nameAr: 'كورنيش النيل - وسط البلد', kind: 'urban', x1: -500, z1: -750, x2: 550, z2: -750, width: 38 },

  // 8. Alexandria Corniche Promenade
  { id: 'alex_corniche', nameAr: 'كورنيش الإسكندرية', kind: 'coastal', x1: -1800, z1: -3640, x2: -1080, z2: -3640, width: 38 },

  // ======================== 9. NEW CITY, OASIS & RESORT ROADS ========================
  { id: 'october_road', nameAr: 'محور 6 أكتوبر', kind: 'express', x1: -560, z1: -920, x2: -1150, z2: -1350, width: 44 },
  { id: 'october_natrun', nameAr: 'طريق أكتوبر - وادي النطرون', kind: 'desert', x1: -1150, z1: -1350, x2: -850, z2: -2000, width: 36 },
  { id: 'capital_road', nameAr: 'طريق العاصمة الإدارية', kind: 'express', x1: 640, z1: -1000, x2: 1150, z2: -850, width: 44 },
  { id: 'capital_suez', nameAr: 'الدائري الإقليمي (العاصمة - السويس)', kind: 'express', x1: 1150, z1: -850, x2: 1820, z2: -1340, width: 42 },
  { id: 'ramadan_road', nameAr: 'طريق العاشر من رمضان', kind: 'desert', x1: 640, z1: -1380, x2: 1150, z2: -1650, width: 36 },
  { id: 'ramadan_ismailia', nameAr: 'طريق العاشر - الإسماعيلية', kind: 'desert', x1: 1150, z1: -1650, x2: 1740, z2: -2420, width: 36 },
  { id: 'helwan_road', nameAr: 'كورنيش المعادي - حلوان', kind: 'urban', x1: 640, z1: -600, x2: 720, z2: -200, width: 36 },
  { id: 'korimat_road', nameAr: 'طريق الكريمات - العين السخنة', kind: 'desert', x1: 720, z1: -200, x2: 2340, z2: -170, width: 38 },
  { id: 'catherine_road', nameAr: 'طريق سانت كاترين', kind: 'desert', x1: 2660, z1: -1045, x2: 3050, z2: -1500, width: 30 },
  { id: 'catherine_dahab', nameAr: 'طريق كاترين - دهب', kind: 'desert', x1: 3050, z1: -1500, x2: 3420, z2: -1280, width: 30 },
  { id: 'taba_road', nameAr: 'طريق نويبع - طابا', kind: 'coastal', x1: 3300, z1: -2000, x2: 3850, z2: -2350, width: 30 },
  { id: 'bahariya_road', nameAr: 'طريق الواحات البحرية', kind: 'desert', x1: -1150, z1: -1350, x2: -2750, z2: -150, width: 40 },
  { id: 'farafra_road', nameAr: 'طريق البحرية - الفرافرة', kind: 'desert', x1: -2750, z1: -150, x2: -3400, z2: 1100, width: 34 },
  { id: 'dakhla_road', nameAr: 'طريق الفرافرة - الداخلة', kind: 'desert', x1: -3400, z1: 1100, x2: -3600, z2: 2900, width: 34 },
  { id: 'dakhla_kharga', nameAr: 'طريق الداخلة - الخارجة', kind: 'desert', x1: -3600, z1: 2900, x2: -2840, z2: 2460, width: 32 },
  { id: 'oweinat_road', nameAr: 'طريق شرق العوينات', kind: 'desert', x1: -3600, z1: 2900, x2: -2900, z2: 4450, width: 32 },
  { id: 'oweinat_toshka', nameAr: 'طريق العوينات - توشكى', kind: 'desert', x1: -2900, z1: 4450, x2: -900, z2: 3900, width: 34 },
  { id: 'toshka_aswan', nameAr: 'طريق توشكى - أسوان', kind: 'desert', x1: -900, z1: 3900, x2: 240, z2: 4240, width: 34 },
  { id: 'simbel_road', nameAr: 'طريق أبو سمبل', kind: 'desert', x1: -900, z1: 3900, x2: -550, z2: 4500, width: 30 },
  { id: 'salloum_siwa', nameAr: 'طريق السلوم - سيوة', kind: 'desert', x1: -4400, z1: -3460, x2: -4040, z2: -2120, width: 30 },
  { id: 'siwa_bahariya', nameAr: 'درب سيوة - البحرية', kind: 'desert', x1: -4040, z1: -2120, x2: -2750, z2: -150, width: 30 },
  { id: 'borg_alex', nameAr: 'طريق الإسكندرية - برج العرب', kind: 'express', x1: -1420, z1: -3580, x2: -1900, z2: -3150, width: 40 },
  { id: 'borg_alamein', nameAr: 'محور برج العرب - العلمين', kind: 'desert', x1: -1900, z1: -3150, x2: -2500, z2: -3530, width: 38 },
];

// شبكة شوارع داخلية منظمة ومتصلة حول مراكز المدن.
// المسارات ثابتة (بدون عشوائية): شوارع متوازية متقاطعة بتباعد منتظم
// لتكوين بلوكات وأربعيات واضحة، مع إبقاء المحاور الرئيسية خارج قلب الشبكة.
const URBAN_GRID_HUB_IDS = new Set([
  'cairo', 'giza', 'alexandria', 'gharbia', 'zefta', 'dakahlia',
  'port_said', 'suez', 'new_capital', 'fayoum', 'asyut', 'luxor',
  'aswan', 'red_sea',
]);
for (const hub of EGYPT_GOVERNORATES) {
  if (!URBAN_GRID_HUB_IDS.has(hub.id)) continue;

  const streetWidth = hub.id === 'cairo' || hub.id === 'alexandria' ? 14 : 11.5;
  const spacing = Math.max(38, Math.min(58, hub.radius * 0.16));
  const halfLength = Math.max(82, Math.min(150, hub.radius * 0.55));
  const roads: RoadDef[] = [];

  // Five north-south streets and five east-west streets form a connected,
  // deterministic neighborhood grid instead of four isolated random-looking lines.
  for (let i = -2; i <= 2; i++) {
    const x = hub.x + i * spacing;
    const z = hub.z + i * spacing;
    roads.push({
      id: `grid_${hub.id}_ns_${i + 2}`,
      nameAr: `شارع طولي ${i + 3} — ${hub.cityAr}`,
      kind: 'urban',
      x1: x, z1: hub.z - halfLength,
      x2: x, z2: hub.z + halfLength,
      width: streetWidth,
    });
    roads.push({
      id: `grid_${hub.id}_ew_${i + 2}`,
      nameAr: `شارع عرضي ${i + 3} — ${hub.cityAr}`,
      kind: 'urban',
      x1: hub.x - halfLength, z1: z,
      x2: hub.x + halfLength, z2: z,
      width: streetWidth,
    });
  }
  EGYPT_ROADS.push(...roads);
}

export function getMedCoastZ(x: number): number {
  return (
    -3780 +
    Math.sin(x * 0.00105) * 64 +
    Math.cos(x * 0.0026) * 32 -
    (x > -1620 && x < -1120 ? 46 : 0)
  );
}

export function getNileCenterX(z: number): number {
  if (z < -1420) {
    return 395 + Math.sin(z * 0.0015) * 36;
  }
  return (
    405 +
    Math.sin(z * 0.0011) * 68 +
    (z > 2180 && z < 3420 ? Math.sin(((z - 2180) / 1240) * Math.PI) * 195 : 0)
  );
}

export function getDeltaRosettaX(z: number): number {
  const t = Math.max(0, Math.min(1, (-1420 - z) / 2380));
  return 405 - t * 1070 + Math.sin(t * Math.PI * 1.4) * 48;
}

export function getDeltaDamiettaX(z: number): number {
  const t = Math.max(0, Math.min(1, (-1420 - z) / 2380));
  return 405 + t * 550 + Math.sin(t * Math.PI * 1.8) * 40;
}

export function getSuezCanalX(z: number): number {
  return 1940 - (z < -2500 ? (z + 2500) * 0.08 : 0) + Math.sin(z * 0.002) * 24;
}

export function getRedSeaCoastX(z: number): number {
  if (z <= 3600) {
    return (
      2120 +
      Math.max(0, Math.min(1, (z + 1160) / 2080)) * 710 +
      Math.max(0, z - 920) * 0.22 +
      Math.sin(z * 0.0015) * 56
    );
  }
  const base = 2120 + 710 + (3600 - 920) * 0.22;
  const southT = Math.min(1, (z - 3600) / 4800);
  return base + Math.sin(southT * Math.PI * 0.75) * 220 + Math.sin(z * 0.0014) * 54;
}

export function isWaterAt(x: number, z: number): boolean {
  // Mediterranean Sea
  if (z < getMedCoastZ(x)) return true;

  // Suez Canal Channel (Port Said to Suez)
  if (z >= getMedCoastZ(x) - 20 && z <= -1160) {
    if (Math.abs(x - getSuezCanalX(z)) < 42) return true;
  }

  // Gulf of Suez & Red Sea
  if (z > -1160) {
    const redCoast = getRedSeaCoastX(z);
    const inSinaiPeninsula = x > 2740 && x < 3920 && z < -500 - Math.abs(x - 3460) * 0.35;
    if (!inSinaiPeninsula && x > redCoast) return true;
    if (x > 3940 && z > -3020 && z < 200) return true;
  }

  // Nile River, Lake Nasser & Delta branches
  if (z >= -1420) {
    const nw = z > 4320 && z < 5080 ? 96 : 44;
    if (Math.abs(x - getNileCenterX(z)) < nw) return true;
  } else if (z >= getMedCoastZ(x) - 20) {
    if (Math.abs(x - getDeltaRosettaX(z)) < 30) return true;
    if (Math.abs(x - getDeltaDamiettaX(z)) < 30) return true;
  }

  return false;
}

export function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const vx = x2 - x1;
  const vz = z2 - z1;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-4) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (pz - z1) * vz) / lenSq));
  return Math.hypot(px - (x1 + vx * t), pz - (z1 + vz * t));
}

const ROAD_CELL_SIZE = 400;
const ROAD_SPATIAL_GRID: Map<number, number[]> = (() => {
  const grid = new Map<number, number[]>();
  const pack = (gx: number, gz: number) => ((gx + 256) << 12) | (gz + 256);
  for (let i = 0; i < EGYPT_ROADS.length; i++) {
    const r = EGYPT_ROADS[i];
    const pad = r.width * 0.5 + 48;
    const minGx = Math.floor((Math.min(r.x1, r.x2) - pad) / ROAD_CELL_SIZE);
    const maxGx = Math.floor((Math.max(r.x1, r.x2) + pad) / ROAD_CELL_SIZE);
    const minGz = Math.floor((Math.min(r.z1, r.z2) - pad) / ROAD_CELL_SIZE);
    const maxGz = Math.floor((Math.max(r.z1, r.z2) + pad) / ROAD_CELL_SIZE);
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const key = pack(gx, gz);
        let arr = grid.get(key);
        if (!arr) {
          arr = [];
          grid.set(key, arr);
        }
        arr.push(i);
      }
    }
  }
  return grid;
})();

export function getMinRoadDistance(x: number, z: number): { dist: number; road: RoadDef } {
  let bestDist = Infinity;
  let bestRoad = EGYPT_ROADS[0];
  const gx = Math.floor(x / ROAD_CELL_SIZE);
  const gz = Math.floor(z / ROAD_CELL_SIZE);
  const cellRoads = ROAD_SPATIAL_GRID.get(((gx + 256) << 12) | (gz + 256));

  if (cellRoads && cellRoads.length > 0) {
    for (let k = 0; k < cellRoads.length; k++) {
      const r = EGYPT_ROADS[cellRoads[k]];
      const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) - r.width * 0.5;
      if (d < bestDist) {
        bestDist = d;
        bestRoad = r;
      }
    }
    if (bestDist <= 42) {
      return { dist: bestDist, road: bestRoad };
    }
  }

  for (let i = 0; i < EGYPT_ROADS.length; i++) {
    const r = EGYPT_ROADS[i];
    const minX = (r.x1 < r.x2 ? r.x1 : r.x2) - r.width - 40;
    const maxX = (r.x1 > r.x2 ? r.x1 : r.x2) + r.width + 40;
    const minZ = (r.z1 < r.z2 ? r.z1 : r.z2) - r.width - 40;
    const maxZ = (r.z1 > r.z2 ? r.z1 : r.z2) + r.width + 40;
    if (x < minX || x > maxX || z < minZ || z > maxZ) {
      const quick = Math.max(0, Math.max(minX - x, x - maxX, minZ - z, z - maxZ));
      if (quick > bestDist) continue;
    }
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) - r.width * 0.5;
    if (d < bestDist) {
      bestDist = d;
      bestRoad = r;
    }
  }
  return { dist: bestDist, road: bestRoad };
}

/**
 * Finds the safest drivable coordinates near a clicked world-map point (snaps off water onto nearest highway).
 */
export function findSafeTeleportPoint(
  x: number,
  z: number
): { x: number; z: number; heading: number; labelAr: string } {
  const clampedX = Math.max(PLAY_MIN_X + 60, Math.min(PLAY_MAX_X - 60, x));
  const clampedZ = Math.max(PLAY_MIN_Z + 60, Math.min(PLAY_MAX_Z - 60, z));
  const { dist, road } = getMinRoadDistance(clampedX, clampedZ);
  if (dist < 140 || isWaterAt(clampedX, clampedZ)) {
    const vx = road.x2 - road.x1;
    const vz = road.z2 - road.z1;
    const lenSq = Math.max(1, vx * vx + vz * vz);
    const t = Math.max(0, Math.min(1, ((clampedX - road.x1) * vx + (clampedZ - road.z1) * vz) / lenSq));
    const sx = road.x1 + vx * t;
    const sz = road.z1 + vz * t;
    const heading = Math.atan2(-vx, -vz);
    return { x: sx, z: sz, heading, labelAr: getLocationLabelAr(sx, sz, 0) };
  }
  return {
    x: clampedX,
    z: clampedZ,
    heading: 0,
    labelAr: getLocationLabelAr(clampedX, clampedZ, 0),
  };
}

export function getNearestGovernorate(x: number, z: number): { gov: GovernorateDef; dist: number } {
  let best = EGYPT_GOVERNORATES[0];
  let bestD = Infinity;
  for (let i = 0; i < EGYPT_GOVERNORATES.length; i++) {
    const g = EGYPT_GOVERNORATES[i];
    const d = Math.hypot(x - g.x, z - g.z);
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return { gov: best, dist: bestD };
}

export interface CongestionZone {
  id: string;
  nameAr: string;
  x: number;
  z: number;
  radius: number;
  maxSpeedMs: number;
}

export const CONGESTION_ZONES: CongestionZone[] = [
  { id: 'tahrir_downtown', nameAr: 'وسط البلد وميدان التحرير', x: 160, z: -960, radius: 190, maxSpeedMs: 7.5 },
  { id: 'moneeb_ring', nameAr: 'كوبري المنيب والدائري', x: 160, z: -600, radius: 165, maxSpeedMs: 8.5 },
  { id: 'corridor_giza', nameAr: 'محور 26 يوليو والمهندسين', x: -460, z: -920, radius: 175, maxSpeedMs: 9.0 },
  { id: 'shubra_north', nameAr: 'شبرا والدائري الشمالي', x: 160, z: -1380, radius: 170, maxSpeedMs: 8.2 },
  { id: 'ramses_nasr', nameAr: 'صلاح سالم ومدخل رمسيس', x: 520, z: -1000, radius: 165, maxSpeedMs: 8.5 },
  { id: 'giza_haram', nameAr: 'شارع الهرم وبوابة الأهرامات', x: -920, z: -510, radius: 145, maxSpeedMs: 7.8 },
  { id: 'alex_corniche', nameAr: 'كورنيش الإسكندرية المزدحم', x: -1420, z: -3600, radius: 195, maxSpeedMs: 8.4 },
  { id: 'october_center', nameAr: 'ميدان الحصري — 6 أكتوبر', x: -1150, z: -1350, radius: 160, maxSpeedMs: 8.6 },
  { id: 'aswan_souq', nameAr: 'سوق أسوان السياحي', x: 240, z: 4240, radius: 150, maxSpeedMs: 8.4 },
];

export function getCongestionAt(x: number, z: number): CongestionZone | null {
  for (let i = 0; i < CONGESTION_ZONES.length; i++) {
    const cz = CONGESTION_ZONES[i];
    const dx = x - cz.x;
    const dz = z - cz.z;
    if (Math.abs(dx) <= cz.radius && Math.abs(dz) <= cz.radius && dx * dx + dz * dz <= cz.radius * cz.radius) {
      return cz;
    }
  }
  return null;
}

export function getLocationLabelAr(x: number, z: number, y = 0): string {
  const cz = getCongestionAt(x, z);
  const jamTag = cz ? ' · منطقة ازدحام مروري' : '';

  if (y > 2.2) {
    for (let i = 0; i < RING_FLYOVERS.length; i++) {
      const f = RING_FLYOVERS[i];
      const res = evalFlyoverDeckY(f, x, z);
      if (res.onSpan && res.y > 2.0) {
        return f.nameAr + jamTag;
      }
    }
  }

  // Iconic nearby landmarks
  for (const m of NEW_LANDMARKS) {
    if (Math.hypot(x - m.x, z - m.z) < m.radius + 30) return m.nameAr + jamTag;
  }
  for (const f of DUNE_FIELDS) {
    if (Math.hypot(x - f.x, z - f.z) < f.radius * 0.85) return f.nameAr + jamTag;
  }
  for (const h of HARAS) {
    if (Math.hypot(x - h.x, z - h.z) < 80) return h.nameAr + jamTag;
  }
  for (const v of ZEFTA_VILLAGES) {
    if (Math.hypot(x - v.x, z - v.z) < 85) return `${v.nameAr} · مركز زفتى${jamTag}`;
  }
  if (Math.hypot(x + 1540, z + 20) < 840) return 'هضبة أهرامات الجيزة وأبو الهول' + jamTag;
  if (Math.hypot(x - 320, z - 3160) < 340) return 'الأقصر — معبد الكرنك وطريق الكباش' + jamTag;
  if (Math.hypot(x - 240, z - 4320) < 350) return 'أسوان — السد العالي وبحيرة ناصر' + jamTag;
  if (Math.hypot(x - 160, z + 1000) < 280) return 'القاهرة — برج القاهرة وميدان التحرير' + jamTag;
  if (Math.hypot(x + 1420, z + 3580) < 320) return 'الإسكندرية — مكتبة الإسكندرية وقلعة قايتباي' + jamTag;

  const { gov, dist } = getNearestGovernorate(x, z);
  if (dist < gov.radius * 1.15) {
    return `${gov.nameAr} · ${gov.cityAr}${jamTag}`;
  }

  const { dist: roadDist, road } = getMinRoadDistance(x, z);
  if (roadDist < 36) {
    return road.nameAr + jamTag;
  }

  if (x < -4950 && x >= -6120 && z >= -2480 && z <= -1150) {
    return 'طريق لندن — مصر الدولي السريع' + jamTag;
  }
  if (x > 2000 && z < -460) return 'صحراء وجبال سيناء';
  if (x > 960 && z > -420) return 'الصحراء الشرقية والبحر الأحمر';
  if (z < -1450 && x > -960 && x < 1120) return 'دلتا النيل الخضراء';
  if (x < -960) return 'الصحراء الغربية والواحات';
  return 'صعيد مصر — وادي النيل';
}

/**
 * Procedural geographic height of Egypt open-world terrain (strictly 0 on roads, bridges, lakes & urban hubs).
 */
export function getEgyptTerrainHeight(x: number, z: number): number {
  if (isWaterAt(x, z)) return -3.2;

  const { dist: roadDist } = getMinRoadDistance(x, z);
  if (roadDist < 18) return 0;

  if (Math.hypot(x + 1540, z + 20) < 840) return 0; // Giza Plateau

  for (let i = 0; i < EGYPT_GOVERNORATES.length; i++) {
    const g = EGYPT_GOVERNORATES[i];
    if (Math.hypot(x - g.x, z - g.z) < g.radius * 0.94) return 0;
  }

  let blend = Math.min(1, (roadDist - 18) / 110);
  if (z >= -1420 && x > -1500) {
    const nileBankDist = Math.abs(x - getNileCenterX(z)) - 64;
    if (nileBankDist < 80) blend *= Math.max(0, nileBankDist / 80);
  }

  let rawH = 0;

  // Sinai Mountains
  if (x > 2540 && x < 3880 && z > -2820 && z < -660) {
    const sMask =
      Math.sin(Math.max(0, Math.min(1, (x - 2540) / 1340)) * Math.PI) *
      Math.sin(Math.max(0, Math.min(1, (z + 2820) / 2160)) * Math.PI);
    const ridge =
      1.0 -
      Math.abs(Math.sin(x * 0.0042 + z * 0.003)) * 0.65 -
      Math.abs(Math.cos(x * 0.0085 - z * 0.0065)) * 0.35;
    rawH = Math.max(rawH, (64 + ridge * 240) * sMask);
  }

  // Red Sea Mountain Range 
  if (x > 1100 && x < 2920 && z > -460) {
    const rMask = Math.sin(Math.max(0, Math.min(1, (x - 1100) / 1820)) * Math.PI);
    const peak =
      Math.abs(Math.sin(x * 0.0036 + z * 0.0028)) * 0.65 +
      Math.abs(Math.cos(x * 0.0075 - z * 0.006)) * 0.35;
    rawH = Math.max(rawH, peak * 190 * rMask);
  }

  // Western Desert, Nubian Desert & Eastern Sahara Dunes
  if (x < -960 && z > -3120) {
    const wFade = Math.min(1, (-960 - x) / 760);
    const dune =
      (Math.sin(x * 0.0045 + z * 0.002) * 0.5 + 0.5) * 24 +
      (Math.cos(x * 0.0105 - z * 0.007) * 0.5 + 0.5) * 12;
    rawH = Math.max(rawH, dune * wFade);
  }

  // Outer Horizon Mountain Rim outside the Egyptian perimeter (kept flat along the London-Egypt connector corridor)
  const inLondonCorridor = x < -4700 && z >= -2520 && z <= -1080;
  const edgeX = Math.max(0, Math.max(x - 4960, inLondonCorridor ? 0 : -4760 - x));
  const edgeNorth = Math.max(0, -4900 - z);
  const edgeSouth = Math.max(0, z - 4950);
  const edgeDist = Math.max(edgeX, edgeNorth, edgeSouth);
  if (edgeDist > 0) {
    const rimT = Math.min(1, edgeDist / 900);
    const rimNoise = 0.6 + 0.4 * Math.abs(Math.sin(x * 0.003 + z * 0.0025));
    rawH = Math.max(rawH, rimT * 240 * rimNoise);
  }

  // تسطيح تدريجي عند أطراف المدن وهضبة الجيزة حتى لا تظهر حواف رأسية
  let edge = Math.max(0, Math.min(1, (Math.hypot(x + 1540, z + 20) - 840) / 120));
  for (let i = 0; i < EGYPT_GOVERNORATES.length && edge > 0; i++) {
    const g = EGYPT_GOVERNORATES[i];
    edge = Math.min(edge, Math.max(0, (Math.hypot(x - g.x, z - g.z) - g.radius * 0.94) / 120));
  }

  const baseH = rawH * blend * edge;
  const field = getDuneFieldAt(x, z);
  if (!field) return baseH;

  const duneH = getDuneProfile(x, z) * field.height * edge * Math.min(1, (roadDist - 18) / 70);
  const mask = getDuneMask(field, x, z);
  return baseH + (duneH - baseH) * mask;
}

/** قرى مركز زفتى (أماكنها داخل اللعبة تقريبية). */
export const ZEFTA_VILLAGES: { id: string; nameAr: string; x: number; z: number }[] = [
  { id: 'nahtay', nameAr: 'قرية نهطاي', x: 285, z: -1890 },
  { id: 'kafr_el_dib', nameAr: 'قرية كفر الديب', x: 462, z: -1858 },
  { id: 'kafr_shahin', nameAr: 'قرية كفر شاهين', x: 272, z: -2196 },
  { id: 'el_aysha', nameAr: 'قرية العايشة', x: 458, z: -2236 },
];

/** Popular Egyptian quarters (حارات شعبية) — each spot is clear of highways and water. */
export const HARAS: { id: string; nameAr: string; x: number; z: number }[] = [
  { id: 'hara_sakkayin', nameAr: 'حارة السقايين — القاهرة', x: -154, z: -1101 },
  { id: 'hara_shubra', nameAr: 'حارة شبرا — القليوبية', x: 50, z: -1575 },
  { id: 'hara_bulaq', nameAr: 'حارة بولاق الدكرور — الجيزة', x: -386, z: -1077 },
  { id: 'hara_anfoushi', nameAr: 'حارة الأنفوشي — الإسكندرية', x: -1448, z: -3798 },
  { id: 'hara_tanta', nameAr: 'حارة السيد البدوي — طنطا', x: 273, z: -2339 },
  { id: 'hara_portsaid', nameAr: 'حي العرب — بورسعيد', x: 1523, z: -3610 },
  { id: 'hara_suez', nameAr: 'حارة الأربعين — السويس', x: 1689, z: -1416 },
  { id: 'hara_asyut', nameAr: 'حارة القيسارية — أسيوط', x: 275, z: 1202 },
  { id: 'hara_luxor', nameAr: 'حارة البلد — الأقصر', x: 181, z: 2994 },
  { id: 'hara_aswan', nameAr: 'حارة النوبة — أسوان', x: 138, z: 4386 },
];

/** Landmarks built in landmarks.ts — each spot is clear of roads, water and popular quarters. */
export const NEW_LANDMARKS: { id: string; nameAr: string; x: number; z: number; radius: number }[] = [
  { id: 'saladin_citadel', nameAr: 'قلعة صلاح الدين ومسجد محمد علي', x: 66, z: -852, radius: 58 },
  { id: 'iconic_tower', nameAr: 'البرج الأيقوني — العاصمة الإدارية', x: 1224, z: -819, radius: 34 },
  { id: 'st_catherine', nameAr: 'دير سانت كاترين وجبل موسى', x: 2978, z: -1535, radius: 52 },
  { id: 'shali_fortress', nameAr: 'قلعة شالي — سيوة', x: -3880, z: -2100, radius: 34 },
  { id: 'abu_simbel_temple', nameAr: 'معبد أبو سمبل', x: -470, z: 4500, radius: 48 },
  { id: 'white_desert', nameAr: 'الصحراء البيضاء — الفرافرة', x: -3280, z: 1450, radius: 110 },
];
