export const WORLD_MIN_X = -11400;
export const WORLD_MAX_X = 5200;
export const WORLD_MIN_Z = -5000;
export const WORLD_MAX_Z = 12000;

export const PLAY_MIN_X = -11100;
export const PLAY_MAX_X = 4920;
export const PLAY_MIN_Z = -4860;
export const PLAY_MAX_Z = 11750;

export const MAP_HALF = 5000;
export const MAP_PLAY_LIMIT = 4860;
export const STREET_RACE_X = 160;
export const STREET_RACE_START_Z = 1800;
export const STREET_RACE_END_Z = -1800;

export const BORDER_LINE_Z = 4850;
export const EGYPT_LIBYA_BORDER_X = -4620;

export type HubKind = 'capital' | 'coastal' | 'nile' | 'canal' | 'oasis' | 'sinai' | 'savanna' | 'darfur' | 'sahara';

export interface GovernorateDef {
  id: string;
  country: 'egypt' | 'sudan' | 'libya';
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
 * All 27 Egyptian Governorates + 17 Sudanese Regions + 15 Complete Libyan Cities/Shabiyat
 * connected across open international borders.
 * X: Libya West (-11400) -> Egypt/Libya Border (-4620) -> Nile East (+5200)
 * Z: Mediterranean North (-5000) -> Egypt/Sudan Border (4850) -> South Sudan Frontier (+12000)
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

  // ======================== SUDAN (17 REGIONS — OPEN SOUTHERN & WESTERN BORDERS) ========================
  {
    id: 'wadi_halfa',
    country: 'sudan',
    nameAr: 'ولاية الشمالية — وادي حلفا',
    cityAr: 'وادي حلفا وبوابة السودان الشمالية',
    x: 240,
    z: 5200,
    radius: 230,
    hubKind: 'nile',
    blocks: 11,
    maxHeight: 38,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'dongola',
    country: 'sudan',
    nameAr: 'الولاية الشمالية',
    cityAr: 'دنقلا — ضفاف النيل والنخيل',
    x: -140,
    z: 6040,
    radius: 250,
    hubKind: 'nile',
    blocks: 13,
    maxHeight: 46,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'merowe_karima',
    country: 'sudan',
    nameAr: 'مروي وكريمة',
    cityAr: 'جبل البركل وسد مروي',
    x: 420,
    z: 6760,
    radius: 235,
    hubKind: 'nile',
    blocks: 12,
    maxHeight: 44,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'atbara',
    country: 'sudan',
    nameAr: 'ولاية نهر النيل',
    cityAr: 'عطبرة والدامر — ملتقى نهر عطبرة',
    x: 680,
    z: 7340,
    radius: 260,
    hubKind: 'nile',
    blocks: 15,
    maxHeight: 58,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'port_sudan',
    country: 'sudan',
    nameAr: 'ولاية البحر الأحمر — السودان',
    cityAr: 'بورتسودان وميناء سواكن',
    x: 3180,
    z: 7220,
    radius: 310,
    hubKind: 'coastal',
    blocks: 20,
    maxHeight: 82,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'kassala',
    country: 'sudan',
    nameAr: 'ولاية كسلا',
    cityAr: 'كسلا وجبال التاكا',
    x: 2480,
    z: 8320,
    radius: 250,
    hubKind: 'savanna',
    blocks: 14,
    maxHeight: 54,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'gedaref',
    country: 'sudan',
    nameAr: 'ولاية القضارف',
    cityAr: 'القضارف — سهول الحبوب',
    x: 1860,
    z: 9060,
    radius: 240,
    hubKind: 'savanna',
    blocks: 13,
    maxHeight: 50,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'khartoum',
    country: 'sudan',
    nameAr: 'ولاية الخرطوم',
    cityAr: 'الخرطوم — المقرن وبرج الفاتح',
    x: 420,
    z: 8160,
    radius: 380,
    hubKind: 'capital',
    blocks: 34,
    maxHeight: 165,
    paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'omdurman',
    country: 'sudan',
    nameAr: 'مدينة أم درمان',
    cityAr: 'أم درمان — السوق الكبير والضفة الغربية',
    x: 80,
    z: 8040,
    radius: 320,
    hubKind: 'capital',
    blocks: 24,
    maxHeight: 74,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'wad_madani',
    country: 'sudan',
    nameAr: 'ولاية الجزيرة',
    cityAr: 'ود مدني — عاصمة الجزيرة الخضراء',
    x: 780,
    z: 8920,
    radius: 280,
    hubKind: 'nile',
    blocks: 17,
    maxHeight: 62,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'sennar',
    country: 'sudan',
    nameAr: 'ولاية سنار والنيل الأزرق',
    cityAr: 'سنار وسنجة والدمازين',
    x: 1120,
    z: 9920,
    radius: 260,
    hubKind: 'savanna',
    blocks: 14,
    maxHeight: 48,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'kosti',
    country: 'sudan',
    nameAr: 'ولاية النيل الأبيض',
    cityAr: 'كوستي وربك — كوبري النيل الأبيض',
    x: -140,
    z: 9520,
    radius: 260,
    hubKind: 'nile',
    blocks: 15,
    maxHeight: 54,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'el_obeid',
    country: 'sudan',
    nameAr: 'ولاية شمال كردفان',
    cityAr: 'الأبيض — عروس الرمال',
    x: -1120,
    z: 9420,
    radius: 270,
    hubKind: 'savanna',
    blocks: 15,
    maxHeight: 52,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'kadugli',
    country: 'sudan',
    nameAr: 'ولاية جنوب كردفان',
    cityAr: 'كادوقلي وجبال النوبة',
    x: -1080,
    z: 10820,
    radius: 245,
    hubKind: 'savanna',
    blocks: 12,
    maxHeight: 42,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'el_fasher',
    country: 'sudan',
    nameAr: 'ولاية شمال دارفور',
    cityAr: 'الفاشر — بوابة دارفور التاريخية',
    x: -2820,
    z: 8740,
    radius: 260,
    hubKind: 'darfur',
    blocks: 14,
    maxHeight: 46,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'nyala',
    country: 'sudan',
    nameAr: 'ولاية جنوب دارفور',
    cityAr: 'نيالا وجبل مرة',
    x: -2980,
    z: 10280,
    radius: 275,
    hubKind: 'darfur',
    blocks: 15,
    maxHeight: 52,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'el_geneina',
    country: 'sudan',
    nameAr: 'ولاية غرب ووسط دارفور',
    cityAr: 'الجنينة وزالنجي',
    x: -4060,
    z: 9380,
    radius: 245,
    hubKind: 'darfur',
    blocks: 12,
    maxHeight: 40,
    paletteIndices: [0, 1, 6],
  },

  // ======================== LIBYA (15 COMPLETE REGIONS — CYRENAICA, TRIPOLITANIA & FEZZAN) ========================
  {
    id: 'tubruq',
    country: 'libya',
    nameAr: 'مدينة طبرق',
    cityAr: 'طبرق — بوابة ليبيا الشرقية وميناء البطنان',
    x: -5050,
    z: -3420,
    radius: 255,
    hubKind: 'coastal',
    blocks: 15,
    maxHeight: 62,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'derna',
    country: 'libya',
    nameAr: 'مدينة درنة',
    cityAr: 'درنة — شلالات الجبل الأخضر والساحل',
    x: -5950,
    z: -3520,
    radius: 230,
    hubKind: 'coastal',
    blocks: 13,
    maxHeight: 54,
    paletteIndices: [0, 3, 5, 6],
  },
  {
    id: 'al_bayda',
    country: 'libya',
    nameAr: 'البيضاء وشحات',
    cityAr: 'البيضاء وقورينا الأثرية — الجبل الأخضر',
    x: -6420,
    z: -3480,
    radius: 235,
    hubKind: 'coastal',
    blocks: 14,
    maxHeight: 58,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'benghazi',
    country: 'libya',
    nameAr: 'مدينة بنغازي',
    cityAr: 'بنغازي — عاصمة برقة وكورنيش جليانة',
    x: -6950,
    z: -3280,
    radius: 340,
    hubKind: 'capital',
    blocks: 28,
    maxHeight: 138,
    paletteIndices: [2, 3, 4, 5, 0],
  },
  {
    id: 'ajdabiya',
    country: 'libya',
    nameAr: 'مدينة أجدابيا والبريقة',
    cityAr: 'أجدابيا — ملتقى الواحات وخليج سرت',
    x: -6980,
    z: -2520,
    radius: 240,
    hubKind: 'sahara',
    blocks: 14,
    maxHeight: 54,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'sirte',
    country: 'libya',
    nameAr: 'مدينة سرت',
    cityAr: 'سرت — قلب خليج سرت والطريق الساحلي',
    x: -8050,
    z: -2780,
    radius: 265,
    hubKind: 'coastal',
    blocks: 17,
    maxHeight: 74,
    paletteIndices: [0, 2, 3, 5],
  },
  {
    id: 'misrata',
    country: 'libya',
    nameAr: 'مدينة مصراتة',
    cityAr: 'مصراتة — المدينة التجارية والميناء الحر',
    x: -9020,
    z: -3260,
    radius: 295,
    hubKind: 'coastal',
    blocks: 22,
    maxHeight: 96,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'khoms',
    country: 'libya',
    nameAr: 'الخمس ولبدة الكبرى',
    cityAr: 'الخمس — آثار لبدة الكبرى الرومانية',
    x: -9520,
    z: -3420,
    radius: 245,
    hubKind: 'coastal',
    blocks: 14,
    maxHeight: 56,
    paletteIndices: [0, 1, 3, 5],
  },
  {
    id: 'tripoli',
    country: 'libya',
    nameAr: 'العاصمة طرابلس',
    cityAr: 'طرابلس الغرب — السرايا الحمراء وميدان الشهداء',
    x: -9980,
    z: -3540,
    radius: 380,
    hubKind: 'capital',
    blocks: 34,
    maxHeight: 168,
    paletteIndices: [0, 2, 3, 4, 5],
  },
  {
    id: 'zuwara',
    country: 'libya',
    nameAr: 'الزاوية وزوارة',
    cityAr: 'الساحل الغربي ورأس جدير',
    x: -10680,
    z: -3480,
    radius: 250,
    hubKind: 'coastal',
    blocks: 15,
    maxHeight: 62,
    paletteIndices: [2, 3, 5, 0],
  },
  {
    id: 'gharyan',
    country: 'libya',
    nameAr: 'غريان — جبل نفوسة',
    cityAr: 'غريان ومرتفعات الجبل الغربي',
    x: -9940,
    z: -2640,
    radius: 240,
    hubKind: 'sahara',
    blocks: 14,
    maxHeight: 56,
    paletteIndices: [0, 1, 6, 3],
  },
  {
    id: 'nalut',
    country: 'libya',
    nameAr: 'نالوت وغدامس',
    cityAr: 'نالوت ومدينة غدامس التاريخية — لؤلؤة الصحراء',
    x: -10720,
    z: -1420,
    radius: 245,
    hubKind: 'oasis',
    blocks: 13,
    maxHeight: 46,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'sebha',
    country: 'libya',
    nameAr: 'مدينة سبها',
    cityAr: 'سبها — عاصمة فزان وقلب الجنوب الليبي',
    x: -8450,
    z: 920,
    radius: 290,
    hubKind: 'sahara',
    blocks: 19,
    maxHeight: 72,
    paletteIndices: [0, 1, 3, 6],
  },
  {
    id: 'ubari',
    country: 'libya',
    nameAr: 'أوباري وبحيرات قبرعون',
    cityAr: 'أوباري — واحات وكثبان رمال فزان الذهبية',
    x: -9480,
    z: 1740,
    radius: 240,
    hubKind: 'oasis',
    blocks: 12,
    maxHeight: 44,
    paletteIndices: [0, 1, 6],
  },
  {
    id: 'kufra',
    country: 'libya',
    nameAr: 'واحة الكفرة',
    cityAr: 'الكفرة — بوابة الصحراء الكبرى نحو دارفور ومصر',
    x: -6250,
    z: 2950,
    radius: 255,
    hubKind: 'oasis',
    blocks: 13,
    maxHeight: 46,
    paletteIndices: [0, 1, 6],
  },
];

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

/**
 * Multi-Lane Egyptian, Sudanese & Libyan Coastal, Nile, Open-Border, Savanna & Sahara Highways
 */
export const EGYPT_ROADS: RoadDef[] = [
  // 1. Mediterranean International Coastal Highway (Egypt)
  { id: 'coast_west', nameAr: 'الطريق الساحلي الدولي (مطروح - السلوم)', kind: 'coastal', x1: -4680, z1: -3460, x2: -3580, z2: -3460, width: 28 },
  { id: 'coast_alamein', nameAr: 'الساحل الشمالي - العلمين', kind: 'coastal', x1: -3580, z1: -3460, x2: -1420, z2: -3580, width: 30 },
  { id: 'coast_delta_w', nameAr: 'الساحلي الدولي (الإسكندرية - بلطيم)', kind: 'coastal', x1: -1420, z1: -3580, x2: -200, z2: -3300, width: 28 },
  { id: 'coast_delta_e', nameAr: 'الساحلي الدولي (كفر الشيخ - دمياط)', kind: 'coastal', x1: -200, z1: -3300, x2: 920, z2: -3500, width: 28 },
  { id: 'coast_portsaid', nameAr: 'محور دمياط - بورسعيد الساحلي', kind: 'coastal', x1: 920, z1: -3500, x2: 1580, z2: -3500, width: 28 },
  { id: 'coast_sinai', nameAr: 'ساحلي شمال سيناء (بورسعيد - العريش)', kind: 'coastal', x1: 1580, z1: -3500, x2: 3080, z2: -3380, width: 26 },
  { id: 'coast_rafah', nameAr: 'طريق العريش - رفح', kind: 'coastal', x1: 3080, z1: -3380, x2: 4320, z2: -3340, width: 24 },

  // 2. Red Sea Coastal Highway & Sinai Peninsula Loop + Open Halayeb - Port Sudan Corridor
  { id: 'redsea_sokhna', nameAr: 'طريق السويس - العين السخنة', kind: 'coastal', x1: 1820, z1: -1340, x2: 2340, z2: -170, width: 28 },
  { id: 'redsea_hurghada', nameAr: 'طريق البحر الأحمر الساحلي (الغردقة)', kind: 'coastal', x1: 2340, z1: -170, x2: 2660, z2: 1000, width: 28 },
  { id: 'redsea_marsa', nameAr: 'ساحلي الغردقة - سفاجا - مرسى علم', kind: 'coastal', x1: 2660, z1: 1000, x2: 3040, z2: 3380, width: 26 },
  { id: 'redsea_border_open', nameAr: 'طريق شلاتين - حلايب - بورتسودان الساحلي المفتوح', kind: 'coastal', x1: 3040, z1: 3380, x2: 3180, z2: 7220, width: 26 },
  { id: 'sinai_south', nameAr: 'نفق الشهيد أحمد حمدي - شرم الشيخ', kind: 'coastal', x1: 1820, z1: -1340, x2: 3500, z2: -750, width: 28 },
  { id: 'sinai_east', nameAr: 'طريق شرم الشيخ - دهب - نويبع - العريش', kind: 'desert', x1: 3500, z1: -750, x2: 3080, z2: -3380, width: 26 },

  // 3. National Nile Expressway
  { id: 'nile_spine_n', nameAr: 'محور الدلتا السريع (القاهرة - طنطا - كفر الشيخ)', kind: 'express', x1: 160, z1: -3300, x2: 160, z2: -1000, width: 34 },
  { id: 'nile_spine_s', nameAr: 'طريق الصعيد السريع (القاهرة - أسيوط - قنا)', kind: 'express', x1: 160, z1: -1000, x2: 160, z2: 2500, width: 34 },
  { id: 'qena_link', nameAr: 'محور قنا - سوهاج', kind: 'express', x1: 160, z1: 2500, x2: 360, z2: 2500, width: 28 },
  { id: 'luxor_aswan_1', nameAr: 'طريق قنا - الأقصر', kind: 'express', x1: 360, z1: 2500, x2: 320, z2: 3160, width: 28 },
  { id: 'luxor_aswan_2', nameAr: 'طريق الأقصر - أسوان والسد العالي', kind: 'express', x1: 320, z1: 3160, x2: 240, z2: 4240, width: 28 },
  { id: 'border_qastal_halfa', nameAr: 'طريق ومعبر قسطل - وادي حلفا الحدودي المفتوح', kind: 'express', x1: 240, z1: 4240, x2: 240, z2: 5200, width: 28 },

  // 4. Cairo - Alexandria Desert & Delta Agricultural Highways
  { id: 'cairo_alex_desert', nameAr: 'طريق القاهرة - الإسكندرية الصحراوي', kind: 'desert', x1: -460, z1: -920, x2: -1420, z2: -3580, width: 32 },
  { id: 'pyramids_ave', nameAr: 'شارع الهرم السياحي - هضبة الجيزة', kind: 'urban', x1: -460, z1: -920, x2: -920, z2: -510, width: 24 },
  { id: 'cairo_giza_axis', nameAr: 'محور 26 يوليو وكوبري التحرير', kind: 'urban', x1: -960, z1: -920, x2: 640, z2: -1000, width: 24 },
  { id: 'agri_west_1', nameAr: 'الطريق الزراعي (بنها - شبين الكوم)', kind: 'agri', x1: 160, z1: -1620, x2: -200, z2: -2000, width: 20 },
  { id: 'agri_west_2', nameAr: 'الطريق الزراعي (شبين - دمنهور)', kind: 'agri', x1: -200, z1: -2000, x2: -880, z2: -2800, width: 20 },
  { id: 'agri_west_3', nameAr: 'الطريق الزراعي (دمنهور - الإسكندرية)', kind: 'agri', x1: -880, z1: -2800, x2: -1420, z2: -3580, width: 20 },
  { id: 'agri_east_1', nameAr: 'محور المنصورة (طنطا - المنصورة)', kind: 'agri', x1: 160, z1: -2380, x2: 620, z2: -2800, width: 20 },
  { id: 'agri_east_2', nameAr: 'محور دمياط (المنصورة - دمياط)', kind: 'agri', x1: 620, z1: -2800, x2: 920, z2: -3500, width: 20 },

  // 5. Cairo - Suez Canal Corridor
  { id: 'cairo_suez', nameAr: 'طريق القاهرة - السويس الصحراوي', kind: 'desert', x1: 160, z1: -1000, x2: 1820, z2: -1340, width: 32 },
  { id: 'cairo_ismailia_1', nameAr: 'طريق الزقازيق - القاهرة', kind: 'agri', x1: 160, z1: -1000, x2: 960, z2: -2000, width: 22 },
  { id: 'cairo_ismailia_2', nameAr: 'طريق الزقازيق - الإسماعيلية', kind: 'agri', x1: 960, z1: -2000, x2: 1740, z2: -2420, width: 22 },
  { id: 'canal_axis_n', nameAr: 'محور قناة السويس (الإسماعيلية - بورسعيد)', kind: 'coastal', x1: 1740, z1: -2420, x2: 1580, z2: -3500, width: 26 },
  { id: 'canal_axis_s', nameAr: 'محور قناة السويس (السويس - الإسماعيلية)', kind: 'coastal', x1: 1820, z1: -1340, x2: 1740, z2: -2420, width: 26 },

  // 6. Trans-Desert & Western Oasis Overland Highways
  { id: 'fayoum_desert', nameAr: 'طريق الفيوم الصحراوي (الأهرامات - الفيوم)', kind: 'desert', x1: -460, z1: -920, x2: -750, z2: -250, width: 26 },
  { id: 'fayoum_benisuef', nameAr: 'وصلة الفيوم - بني سويف', kind: 'agri', x1: -750, z1: -250, x2: 160, z2: -250, width: 20 },
  { id: 'oases_kharga', nameAr: 'طريق الواحات (الفيوم - الوادي الجديد)', kind: 'desert', x1: -750, z1: -250, x2: -2840, z2: 2460, width: 26 },
  { id: 'siwa_matrouh', nameAr: 'طريق مطروح - واحة سيوة البري', kind: 'desert', x1: -3580, z1: -3460, x2: -4040, z2: -2120, width: 24 },
  { id: 'siwa_kharga', nameAr: 'درب الصحراء الغربية (سيوة - الخارجة)', kind: 'desert', x1: -4040, z1: -2120, x2: -2840, z2: 2460, width: 24 },
  { id: 'asyut_kharga', nameAr: 'طريق أسيوط - الوادي الجديد', kind: 'desert', x1: 160, z1: 1160, x2: -2840, z2: 2460, width: 26 },
  { id: 'kharga_luxor', nameAr: 'طريق الوادي الجديد - الأقصر', kind: 'desert', x1: -2840, z1: 2460, x2: 320, z2: 3160, width: 24 },
  { id: 'kharga_aswan', nameAr: 'طريق درب الأربعين (الخارجة - أسوان)', kind: 'desert', x1: -2840, z1: 2460, x2: 240, z2: 4240, width: 24 },
  { id: 'qena_safaga', nameAr: 'طريق قنا - سفاجا - الغردقة البري', kind: 'desert', x1: 360, z1: 2500, x2: 2660, z2: 1000, width: 28 },

  // 7. Greater Cairo Ring Road & Downtown Arterials
  { id: 'ring_north_w', nameAr: 'الطريق الدائري الشمالي (الوراق - محور الضبعة)', kind: 'express', x1: -560, z1: -1380, x2: 160, z2: -1380, width: 32 },
  { id: 'ring_north_e', nameAr: 'الطريق الدائري الشمالي (مسطرد - المرج - السلام)', kind: 'express', x1: 160, z1: -1380, x2: 640, z2: -1380, width: 32 },
  { id: 'ring_east_n', nameAr: 'الطريق الدائري الشرقي (التجمع - المطار)', kind: 'express', x1: 640, z1: -1380, x2: 640, z2: -1000, width: 32 },
  { id: 'ring_east_s', nameAr: 'الطريق الدائري الشرقي (القطامية - المعادي)', kind: 'express', x1: 640, z1: -1000, x2: 640, z2: -600, width: 32 },
  { id: 'ring_south_e', nameAr: 'الطريق الدائري الجنوبي (الأوتوستراد - كوبري المنيب)', kind: 'express', x1: 640, z1: -600, x2: 160, z2: -600, width: 32 },
  { id: 'ring_south_w', nameAr: 'الطريق الدائري الجنوبي (المنيب - المريوطية - الهرم)', kind: 'express', x1: 160, z1: -600, x2: -560, z2: -600, width: 32 },
  { id: 'ring_west_s', nameAr: 'الطريق الدائري الغربي (الرماية - المنصورية)', kind: 'express', x1: -560, z1: -600, x2: -560, z2: -920, width: 32 },
  { id: 'ring_west_n', nameAr: 'الطريق الدائري الغربي (المريوطية - محور 26 يوليو)', kind: 'express', x1: -560, z1: -920, x2: -560, z2: -1380, width: 32 },
  { id: 'ring_giza_link', nameAr: 'وصلة الدائري - ميدان الرماية وطريق الإسكندرية', kind: 'express', x1: -560, z1: -920, x2: -460, z2: -920, width: 28 },
  { id: 'cairo_downtown_ns_w', nameAr: 'شارع القصر العيني والزمالك', kind: 'urban', x1: -40, z1: -1290, x2: -40, z2: -710, width: 22 },
  { id: 'cairo_downtown_ns_e', nameAr: 'شارع صلاح سالم والقاهرة الجديدة', kind: 'urban', x1: 520, z1: -1290, x2: 520, z2: -710, width: 22 },
  { id: 'cairo_downtown_ew_n', nameAr: 'محور روض الفرج', kind: 'urban', x1: -500, z1: -1250, x2: 550, z2: -1250, width: 22 },
  { id: 'cairo_downtown_ew_s', nameAr: 'كورنيش النيل - وسط البلد', kind: 'urban', x1: -500, z1: -750, x2: 550, z2: -750, width: 22 },

  // 8. Alexandria Corniche Promenade
  { id: 'alex_corniche', nameAr: 'كورنيش الإسكندرية', kind: 'coastal', x1: -1800, z1: -3640, x2: -1080, z2: -3640, width: 24 },

  // ======================== 9. SUDAN NATIONAL & BORDER HIGHWAYS ========================
  { id: 'aswan_argeen_link', nameAr: 'محور أسوان الغربي — معبر أرقين المفتوح', kind: 'express', x1: 240, z1: 4240, x2: -140, z2: 4680, width: 28 },
  { id: 'border_argeen_south', nameAr: 'معبر أرقين الحدودي — طريق شريان الشمال', kind: 'express', x1: -140, z1: 4680, x2: -140, z2: 6040, width: 28 },
  { id: 'halfa_dongola_bridge', nameAr: 'طريق وادي حلفا — دنقلا عبر النيل', kind: 'desert', x1: 240, z1: 5200, x2: -140, z2: 6040, width: 24 },
  { id: 'sheryan_shamal_s', nameAr: 'طريق شريان الشمال السريع (دنقلا - أم درمان)', kind: 'express', x1: -140, z1: 6040, x2: 80, z2: 8040, width: 32 },
  { id: 'dongola_merowe', nameAr: 'طريق دنقلا — كريمة ومروي', kind: 'desert', x1: -140, z1: 6040, x2: 420, z2: 6760, width: 26 },
  { id: 'merowe_atbara', nameAr: 'طريق مروي — البجراوية — عطبرة', kind: 'desert', x1: 420, z1: 6760, x2: 680, z2: 7340, width: 28 },
  { id: 'tahaddi_khartoum', nameAr: 'طريق التحدي السريع (عطبرة - الخرطوم)', kind: 'express', x1: 680, z1: 7340, x2: 420, z2: 8160, width: 32 },

  { id: 'khartoum_mogran_bridge', nameAr: 'كوبري النيل الأبيض والمقرن (الخرطوم - أم درمان)', kind: 'urban', x1: 80, z1: 8040, x2: 420, z2: 8160, width: 28 },
  { id: 'khartoum_bahri_axis', nameAr: 'شارع النيل وكوبري المك نمر (الخرطوم - بحري)', kind: 'urban', x1: 420, z1: 7860, x2: 420, z2: 8480, width: 26 },
  { id: 'khartoum_ring_east', nameAr: 'طريق الخرطوم الدائري الشرقي (السجانة - أركويت)', kind: 'express', x1: 420, z1: 7860, x2: 760, z2: 8160, width: 26 },
  { id: 'khartoum_ring_south', nameAr: 'الدائري الجنوبي — الخرطوم', kind: 'express', x1: 760, z1: 8160, x2: 420, z2: 8480, width: 26 },
  { id: 'omdurman_west_ring', nameAr: 'شارع الأربعين والطريق الدائري — أم درمان', kind: 'urban', x1: -180, z1: 7920, x2: 80, z2: 8220, width: 24 },

  { id: 'atbara_portsudan', nameAr: 'طريق التحدي القاري (عطبرة - هيا - بورتسودان)', kind: 'express', x1: 680, z1: 7340, x2: 3180, z2: 7220, width: 30 },
  { id: 'portsudan_corniche', nameAr: 'كورنيش وميناء بورتسودان — سواكن', kind: 'coastal', x1: 3180, z1: 7220, x2: 3240, z2: 7740, width: 26 },
  { id: 'portsudan_kassala', nameAr: 'طريق بورتسودان — كسلا السريع', kind: 'desert', x1: 3180, z1: 7220, x2: 2480, z2: 8320, width: 28 },
  { id: 'kassala_gedaref', nameAr: 'طريق كسلا — القضارف القومي', kind: 'agri', x1: 2480, z1: 8320, x2: 1860, z2: 9060, width: 26 },
  { id: 'gedaref_madani', nameAr: 'طريق القضارف — ود مدني', kind: 'agri', x1: 1860, z1: 9060, x2: 780, z2: 8920, width: 26 },
  { id: 'khartoum_kassala_express', nameAr: 'محور الخرطوم — كسلا البري', kind: 'desert', x1: 760, z1: 8160, x2: 2480, z2: 8320, width: 24 },

  { id: 'khartoum_madani', nameAr: 'طريق الخرطوم — ود مدني السريع', kind: 'express', x1: 420, z1: 8160, x2: 780, z2: 8920, width: 30 },
  { id: 'madani_sennar', nameAr: 'طريق ود مدني — سنار والنيل الأزرق', kind: 'agri', x1: 780, z1: 8920, x2: 1120, z2: 9920, width: 26 },
  { id: 'sennar_damazin', nameAr: 'امتداد سنار — سنجة — الدمازين', kind: 'agri', x1: 1120, z1: 9920, x2: 1320, z2: 10980, width: 24 },
  { id: 'khartoum_kosti', nameAr: 'طريق الخرطوم — جبل أولياء — كوستي', kind: 'express', x1: 80, z1: 8040, x2: -140, z2: 9520, width: 28 },
  { id: 'madani_kosti_link', nameAr: 'محور المناقل — ود مدني — كوستي', kind: 'agri', x1: 780, z1: 8920, x2: -140, z2: 9520, width: 24 },
  { id: 'sennar_kosti', nameAr: 'طريق سنار — ربك — كوستي', kind: 'agri', x1: 1120, z1: 9920, x2: -140, z2: 9520, width: 24 },

  { id: 'omdurman_obeid', nameAr: 'طريق الصادرات (أم درمان - بارا - الأبيض)', kind: 'desert', x1: 80, z1: 8040, x2: -1120, z2: 9420, width: 28 },
  { id: 'kosti_obeid', nameAr: 'طريق كوستي — أم روابة — الأبيض', kind: 'desert', x1: -140, z1: 9520, x2: -1120, z2: 9420, width: 26 },
  { id: 'obeid_kadugli', nameAr: 'طريق الأبيض — الدلنج — كادوقلي', kind: 'desert', x1: -1120, z1: 9420, x2: -1080, z2: 10820, width: 24 },
  { id: 'kosti_south_juba', nameAr: 'طريق النيل الأبيض الجنوبي (كوستي - الرنك)', kind: 'agri', x1: -140, z1: 9520, x2: -180, z2: 11380, width: 24 },
  { id: 'obeid_fasher', nameAr: 'طريق الإنقاذ الغربي (الأبيض - النهود - الفاشر)', kind: 'desert', x1: -1120, z1: 9420, x2: -2820, z2: 8740, width: 28 },
  { id: 'fasher_nyala', nameAr: 'طريق الفاشر — نيالا (سلسلة جبل مرة)', kind: 'desert', x1: -2820, z1: 8740, x2: -2980, z2: 10280, width: 26 },
  { id: 'fasher_geneina', nameAr: 'طريق الفاشر — كتم — الجنينة', kind: 'desert', x1: -2820, z1: 8740, x2: -4060, z2: 9380, width: 24 },
  { id: 'nyala_geneina', nameAr: 'طريق نيالا — زالنجي — الجنينة', kind: 'desert', x1: -2980, z1: 10280, x2: -4060, z2: 9380, width: 24 },
  { id: 'nyala_kadugli', nameAr: 'طريق جنوب دارفور — جنوب كردفان (الضعين - كادوقلي)', kind: 'desert', x1: -2980, z1: 10280, x2: -1080, z2: 10820, width: 24 },

  // ======================== 10. LIBYA NATIONAL, COASTAL & TRANS-SAHARAN HIGHWAYS ========================
  // Open Egypt-Libya Coastal Crossing (معبر السلوم - مساعد -> طبرق -> درنة -> البيضاء -> بنغازي -> سرت -> مصراتة -> الخمس -> طرابلس -> زوارة)
  { id: 'coast_lby_salloum', nameAr: 'معبر السلوم - امساعد الحدودي المفتوح (مصر ⇄ ليبيا)', kind: 'express', x1: -4680, z1: -3460, x2: -5050, z2: -3420, width: 28 },
  { id: 'coast_lby_derna', nameAr: 'الطريق الساحلي الليبي (طبرق - درنة)', kind: 'coastal', x1: -5050, z1: -3420, x2: -5950, z2: -3520, width: 28 },
  { id: 'coast_lby_bayda', nameAr: 'طريق الجبل الأخضر (درنة - البيضاء وشحات)', kind: 'coastal', x1: -5950, z1: -3520, x2: -6420, z2: -3480, width: 26 },
  { id: 'coast_lby_benghazi', nameAr: 'طريق المرج — بنغازي السريع', kind: 'express', x1: -6420, z1: -3480, x2: -6950, z2: -3280, width: 30 },
  { id: 'lby_benghazi_ajdabiya', nameAr: 'طريق بنغازي — أجدابيا السريع', kind: 'express', x1: -6950, z1: -3280, x2: -6980, z2: -2520, width: 30 },
  { id: 'coast_lby_sirte', nameAr: 'الطريق الساحلي — خليج سرت (أجدابيا - البريقة - سرت)', kind: 'coastal', x1: -6980, z1: -2520, x2: -8050, z2: -2780, width: 30 },
  { id: 'coast_lby_misrata', nameAr: 'الساحلي السريع (سرت - مصراتة)', kind: 'express', x1: -8050, z1: -2780, x2: -9020, z2: -3260, width: 30 },
  { id: 'coast_lby_khoms', nameAr: 'محور مصراتة — زليتن — الخمس ولبدة الكبرى', kind: 'coastal', x1: -9020, z1: -3260, x2: -9520, z2: -3420, width: 30 },
  { id: 'coast_lby_tripoli', nameAr: 'طريق الخمس — القره بوللي — طرابلس السريع', kind: 'express', x1: -9520, z1: -3420, x2: -9980, z2: -3540, width: 34 },
  { id: 'coast_lby_zuwara', nameAr: 'طريق طرابلس — الزاوية — زوارة ورأس جدير', kind: 'coastal', x1: -9980, z1: -3540, x2: -10680, z2: -3480, width: 28 },

  // Urban Corniches (Tripoli & Benghazi)
  { id: 'tripoli_corniche', nameAr: 'طريق الشط وكورنيش طرابلس', kind: 'urban', x1: -10260, z1: -3610, x2: -9700, z2: -3610, width: 24 },
  { id: 'benghazi_corniche', nameAr: 'كورنيش بنغازي وشارع جمال عبد الناصر', kind: 'urban', x1: -7180, z1: -3330, x2: -6720, z2: -3330, width: 24 },

  // Western Mountain, Fezzan & Cross-Border Desert Highways
  { id: 'tripoli_gharyan', nameAr: 'طريق طرابلس — العزيزية — غريان (الجبل الغربي)', kind: 'express', x1: -9980, z1: -3540, x2: -9940, z2: -2640, width: 28 },
  { id: 'gharyan_nalut', nameAr: 'طريق جبل نفوسة (غريان - يفرن - نالوت)', kind: 'desert', x1: -9940, z1: -2640, x2: -10720, z2: -1420, width: 24 },
  { id: 'zuwara_nalut', nameAr: 'طريق زوارة — نالوت', kind: 'desert', x1: -10680, z1: -3480, x2: -10720, z2: -1420, width: 24 },
  { id: 'gharyan_sebha', nameAr: 'طريق الجنوب السريع (غريان - الشويرف - سبها)', kind: 'express', x1: -9940, z1: -2640, x2: -8450, z2: 920, width: 28 },
  { id: 'sirte_sebha', nameAr: 'طريق فزان الأوسط (سرت - الجفرة - سبها)', kind: 'desert', x1: -8050, z1: -2780, x2: -8450, z2: 920, width: 26 },
  { id: 'nalut_ubari', nameAr: 'طريق غدامس — درج — أوباري الصحراوي', kind: 'desert', x1: -10720, z1: -1420, x2: -9480, z2: 1740, width: 24 },
  { id: 'sebha_ubari', nameAr: 'طريق سبها — أوباري وبحيرات قبرعون', kind: 'desert', x1: -8450, z1: 920, x2: -9480, z2: 1740, width: 26 },
  { id: 'ajdabiya_kufra', nameAr: 'طريق أجدابيا — جالو — الكفرة السريع', kind: 'desert', x1: -6980, z1: -2520, x2: -6250, z2: 2950, width: 26 },
  { id: 'sebha_kufra', nameAr: 'محور فزان — الكفرة الجنوبي', kind: 'desert', x1: -8450, z1: 920, x2: -6250, z2: 2950, width: 24 },
  { id: 'siwa_jaghbub_lby', nameAr: 'معبر سيوة - الجغبوب الصحراوي المفتوح (مصر ⇄ ليبيا)', kind: 'desert', x1: -4040, z1: -2120, x2: -6980, z2: -2520, width: 24 },
  { id: 'kufra_el_fasher', nameAr: 'طريق ومعبر الكفرة - جبل العوينات - الفاشر المفتوح (ليبيا ⇄ السودان)', kind: 'desert', x1: -6250, z1: 2950, x2: -2820, z2: 8740, width: 26 },
];

export function getMedCoastZ(x: number): number {
  const base =
    -3780 +
    Math.sin(x * 0.00105) * 64 +
    Math.cos(x * 0.0026) * 32 -
    (x > -1620 && x < -1120 ? 46 : 0);

  if (x >= EGYPT_LIBYA_BORDER_X) {
    return base;
  }
  // Gulf of Sidra (خليج سرت) sweeping south along Benghazi - Sirte - Misrata coast
  const edgeRamp = Math.min(1, (EGYPT_LIBYA_BORDER_X - x) / 320);
  const gulfSidra = Math.exp(-Math.pow((x + 7950) / 960, 2)) * 740;
  return base + gulfSidra * edgeRamp;
}

export function getNileCenterX(z: number): number {
  if (z < -1420) {
    return 395 + Math.sin(z * 0.0015) * 36;
  }
  if (z <= 4750) {
    return (
      405 +
      Math.sin(z * 0.0011) * 68 +
      (z > 2180 && z < 3420 ? Math.sin(((z - 2180) / 1240) * Math.PI) * 195 : 0)
    );
  }
  const baseHalfa = 405 + Math.sin(4750 * 0.0011) * 68;
  const dongolaDip = z > 5300 && z < 7100 ? -Math.sin(((z - 5300) / 1800) * Math.PI) * 390 : 0;
  const atbaraLoop = z > 6700 && z <= 8100 ? Math.sin(((z - 6700) / 1400) * Math.PI) * 230 : 0;
  const khartoumPull = Math.max(0, Math.min(1, (z - 4750) / 3350));
  return baseHalfa * (1 - khartoumPull) + 275 * khartoumPull + dongolaDip + atbaraLoop + Math.sin(z * 0.0018) * 32;
}

export function getBlueNileCenterX(z: number): number {
  if (z < 8100) return getNileCenterX(z);
  const t = Math.max(0, (z - 8100) / 3300);
  return 275 + t * 1160 + Math.sin(z * 0.0024) * 58;
}

export function getWhiteNileCenterX(z: number): number {
  if (z < 8100) return getNileCenterX(z);
  const t = Math.max(0, (z - 8100) / 3400);
  return 275 - Math.min(1, t * 1.45) * 365 + Math.sin(z * 0.0019) * 44;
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
  // Mediterranean Sea (Egypt + Libya + Gulf of Sidra)
  if (z < getMedCoastZ(x)) return true;

  // Ubari Sahara Oasis Lake (بحيرة قبرعون - أوباري)
  if (Math.hypot((x + 9860) * 0.78, z - 1780) < 76) return true;

  // Suez Canal Channel (Port Said to Suez)
  if (z >= getMedCoastZ(x) - 20 && z <= -1160) {
    if (Math.abs(x - getSuezCanalX(z)) < 42) return true;
  }

  // Gulf of Suez & Red Sea (Egypt + Sudan Port Sudan/Suakin coast down to z = 8450)
  if (z > -1160 && z < 8450) {
    const redCoast = getRedSeaCoastX(z);
    const inSinaiPeninsula = x > 2740 && x < 3920 && z < -500 - Math.abs(x - 3460) * 0.35;
    if (!inSinaiPeninsula && x > redCoast) return true;
    if (x > 3940 && z > -3020 && z < 200) return true;
  }

  // Nile River, Lake Nasser, Sudan Nile & Blue/White Nile Confluence
  if (z >= -1420 && z <= 8100) {
    const nw = z > 4320 && z < 5080 ? 96 : 44;
    if (Math.abs(x - getNileCenterX(z)) < nw) return true;
  } else if (z > 8100 && z <= 11650) {
    if (Math.abs(x - getBlueNileCenterX(z)) < 36) return true;
    if (Math.abs(x - getWhiteNileCenterX(z)) < 42) return true;
  } else if (z < -1420 && z >= getMedCoastZ(x) - 20) {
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
  // Sudan Urban Congestion Zones
  { id: 'khartoum_center', nameAr: 'وسط الخرطوم والسوق العربي', x: 420, z: 8160, radius: 210, maxSpeedMs: 7.6 },
  { id: 'omdurman_market', nameAr: 'سوق أم درمان وميدان المقرن', x: 80, z: 8040, radius: 185, maxSpeedMs: 8.2 },
  { id: 'portsudan_harbor', nameAr: 'ميناء بورتسودان ووسط المدينة', x: 3180, z: 7220, radius: 175, maxSpeedMs: 8.5 },
  { id: 'madani_center', nameAr: 'وسط ود مدني — الجزيرة', x: 780, z: 8920, radius: 160, maxSpeedMs: 8.6 },
  // Libya Urban Congestion Zones
  { id: 'tripoli_martyrs', nameAr: 'طرابلس — ميدان الشهداء وطريق الشط', x: -9980, z: -3540, radius: 215, maxSpeedMs: 7.6 },
  { id: 'benghazi_center', nameAr: 'بنغازي — وسط المدينة والكورنيش', x: -6950, z: -3280, radius: 195, maxSpeedMs: 8.0 },
  { id: 'misrata_center', nameAr: 'مصراتة — وسط المدينة والميناء', x: -9020, z: -3260, radius: 175, maxSpeedMs: 8.4 },
  { id: 'sebha_center', nameAr: 'سبها — وسط المدينة وسوق المنشية', x: -8450, z: 920, radius: 160, maxSpeedMs: 8.8 },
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

  // Open Egypt <-> Libya Border Crossing Callout
  if (Math.abs(x - EGYPT_LIBYA_BORDER_X) < 190 && z < 1000) {
    if (Math.abs(z + 3460) < 240) return 'معبر السلوم - امساعد الحدودي المفتوح (مصر ⇄ ليبيا)';
    if (Math.abs(z + 2199) < 240) return 'منفذ سيوة - الجغبوب الصحراوي المفتوح (مصر ⇄ ليبيا)';
  }

  // Open Libya <-> Sudan & Egypt <-> Sudan Border Crossings
  if (Math.abs(z - BORDER_LINE_Z) < 185) {
    if (x < -4600) return 'معبر الكفرة - جبل العوينات - الفاشر المفتوح (ليبيا ⇄ السودان)';
    if (Math.abs(x - 240) < 220) return 'معبر قسطل - وادي حلفا الحدودي المفتوح (مصر ⇄ السودان)';
    if (Math.abs(x + 140) < 220) return 'معبر أرقين الحدودي الدولي المفتوح (مصر ⇄ السودان)';
    if (x > 2800) return 'منفذ حلايب - بورتسودان الساحلي المفتوح (مصر ⇄ السودان)';
  }

  // Iconic nearby landmarks (Egypt + Sudan + Libya)
  if (Math.hypot(x + 1540, z + 20) < 840) return 'هضبة أهرامات الجيزة وأبو الهول' + jamTag;
  if (Math.hypot(x - 320, z - 3160) < 340) return 'الأقصر — معبد الكرنك وطريق الكباش' + jamTag;
  if (Math.hypot(x - 240, z - 4320) < 350) return 'أسوان — السد العالي وبحيرة ناصر' + jamTag;
  if (Math.hypot(x - 160, z + 1000) < 280) return 'القاهرة — برج القاهرة وميدان التحرير' + jamTag;
  if (Math.hypot(x + 1420, z + 3580) < 320) return 'الإسكندرية — مكتبة الإسكندرية وقلعة قايتباي' + jamTag;
  if (Math.hypot(x - 585, z - 6890) < 340) return 'السودان — أهرامات مروي البجراوية الملكية' + jamTag;
  if (Math.hypot(x - 420, z - 8160) < 340) return 'الخرطوم — المقرن وبرج الفاتح' + jamTag;
  if (Math.hypot(x - 3180, z - 7220) < 330) return 'بورتسودان — ميناء البحر الأحمر ومنارة سواكن' + jamTag;
  if (Math.hypot(x + 9980, z + 3540) < 350) return 'ليبيا — العاصمة طرابلس والسرايا الحمراء' + jamTag;
  if (Math.hypot(x + 9390, z + 3320) < 310) return 'ليبيا — آثار لبدة الكبرى الرومانية (ليبتس ماغنا)' + jamTag;
  if (Math.hypot(x + 6950, z + 3280) < 340) return 'ليبيا — مدينة بنغازي ومنارة جليانة' + jamTag;
  if (Math.hypot(x + 9620, z - 1760) < 340) return 'ليبيا — بحيرة قبرعون وصحراء أوباري' + jamTag;

  const { gov, dist } = getNearestGovernorate(x, z);
  if (dist < gov.radius * 1.15) {
    return `${gov.nameAr} · ${gov.cityAr}${jamTag}`;
  }

  const { dist: roadDist, road } = getMinRoadDistance(x, z);
  if (roadDist < 36) {
    return road.nameAr + jamTag;
  }

  if (x < EGYPT_LIBYA_BORDER_X && z < 4950) {
    if (z < -2650 && x > -6800 && x < -5400) return 'ليبيا — مرتفعات الجبل الأخضر الخضراء';
    if (z < -1600 && x < -9200) return 'ليبيا — جبل نفوسة والسهل الساحلي';
    if (x < -7600 && z > 150) return 'ليبيا — إقليم فزان وكثبان أوباري الكبرى';
    if (z > -2200) return 'ليبيا — الصحراء الليبية الكبرى وواحات الجفرة والكفرة';
    return 'ليبيا — خليج سرت وساحل المتوسط';
  }

  if (z > BORDER_LINE_Z) {
    if (x < -1900) return 'السودان — إقليم دارفور وجبل مرة';
    if (x > 2100 && z < 8400) return 'السودان — جبال البحر الأحمر وساحل بورتسودان';
    if (z > 9000 && x > 400) return 'السودان — سهول الجزيرة والنيل الأزرق';
    if (z > 8800 && x < 400) return 'السودان — سهول السافانا وكردفان';
    return 'السودان — وادي النيل وصحراء النوبة';
  }

  if (x > 2000 && z < -460) return 'صحراء وجبال سيناء';
  if (x > 960 && z > -420) return 'الصحراء الشرقية والبحر الأحمر';
  if (z < -1450 && x > -960 && x < 1120) return 'دلتا النيل الخضراء';
  if (x < -960) return 'الصحراء الغربية والواحات';
  return 'صعيد مصر — وادي النيل';
}

/**
 * Procedural geographic height of Egypt + Sudan + Libya open-world terrain (strictly 0 on roads, bridges, lakes & urban hubs).
 */
export function getEgyptTerrainHeight(x: number, z: number): number {
  if (isWaterAt(x, z)) return -3.2;

  const { dist: roadDist } = getMinRoadDistance(x, z);
  if (roadDist < 18) return 0;

  if (Math.hypot(x + 1540, z + 20) < 840) return 0; // Giza Plateau
  if (Math.hypot(x - 585, z - 6890) < 280) return 0; // Meroe Pyramids
  if (Math.hypot(x + 9390, z + 3320) < 240) return 0; // Leptis Magna Archaeological Park

  for (let i = 0; i < EGYPT_GOVERNORATES.length; i++) {
    const g = EGYPT_GOVERNORATES[i];
    if (Math.hypot(x - g.x, z - g.z) < g.radius * 0.94) return 0;
  }

  let blend = Math.min(1, (roadDist - 18) / 110);
  if (z >= -1420 && z <= 8100 && x > -1500) {
    const nileBankDist = Math.abs(x - getNileCenterX(z)) - 64;
    if (nileBankDist < 80) blend *= Math.max(0, nileBankDist / 80);
  } else if (z > 8100 && x > -1500) {
    const blueDist = Math.abs(x - getBlueNileCenterX(z)) - 54;
    const whiteDist = Math.abs(x - getWhiteNileCenterX(z)) - 58;
    const minBank = Math.min(blueDist, whiteDist);
    if (minBank < 75) blend *= Math.max(0, minBank / 75);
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

  // Red Sea Mountain Range (Egypt + Sudan Red Sea Hills)
  if (x > 1100 && x < 2920 && z > -460 && z < 8450) {
    const rMask = Math.sin(Math.max(0, Math.min(1, (x - 1100) / 1820)) * Math.PI);
    const peak =
      Math.abs(Math.sin(x * 0.0036 + z * 0.0028)) * 0.65 +
      Math.abs(Math.cos(x * 0.0075 - z * 0.006)) * 0.35;
    rawH = Math.max(rawH, peak * 190 * rMask);
  }

  // Western Desert, Nubian Desert & Eastern Sahara Dunes
  if (x < -960 && x > -5600 && z > -3120 && z < 7900) {
    const wFade = Math.min(1, (-960 - x) / 760);
    const dune =
      (Math.sin(x * 0.0045 + z * 0.002) * 0.5 + 0.5) * 24 +
      (Math.cos(x * 0.0105 - z * 0.007) * 0.5 + 0.5) * 12;
    rawH = Math.max(rawH, dune * wFade);
  }

  // Libya: Jebel Akhdar Green Highlands (Cyrenaica)
  if (x > -6750 && x < -5450 && z > -3400 && z < -2550) {
    const aMask =
      Math.sin(Math.max(0, Math.min(1, (x + 6750) / 1300)) * Math.PI) *
      Math.sin(Math.max(0, Math.min(1, (z + 3400) / 850)) * Math.PI);
    const ridge = 0.52 + 0.48 * Math.abs(Math.sin(x * 0.0055 - z * 0.0042));
    rawH = Math.max(rawH, 105 * ridge * aMask);
  }

  // Libya: Jebel Nafusa Limestone Escarpment (Tripolitania)
  if (x > -10850 && x < -9200 && z > -2780 && z < -1700) {
    const nMask =
      Math.sin(Math.max(0, Math.min(1, (x + 10850) / 1650)) * Math.PI) *
      Math.sin(Math.max(0, Math.min(1, (z + 2780) / 1080)) * Math.PI);
    const ridge = 0.55 + 0.45 * Math.abs(Math.cos(x * 0.0048 + z * 0.0052));
    rawH = Math.max(rawH, 118 * ridge * nMask);
  }

  // Libya: Fezzan, Ubari & Murzuq Great Sand Sea Dunes
  if (x < -5600 && z > -2100 && z < 4600) {
    const fFade = Math.min(1, (-5600 - x) / 900) * Math.min(1, (4600 - z) / 800);
    const megaDune =
      (Math.sin(x * 0.0038 + z * 0.0024) * 0.5 + 0.5) * 32 +
      (Math.cos(x * 0.0092 - z * 0.0068) * 0.5 + 0.5) * 14;
    rawH = Math.max(rawH, megaDune * Math.max(0, fFade));
  }

  // Sudan Jebel Marra Volcanic Highlands (Darfur)
  if (x > -3900 && x < -2650 && z > 8950 && z < 10350) {
    const dMask =
      Math.sin(Math.max(0, Math.min(1, (x + 3900) / 1250)) * Math.PI) *
      Math.sin(Math.max(0, Math.min(1, (z - 8950) / 1400)) * Math.PI);
    const crag =
      0.5 +
      0.35 * Math.abs(Math.sin(x * 0.0045 - z * 0.004)) +
      0.25 * Math.cos(x * 0.009 + z * 0.0075);
    rawH = Math.max(rawH, 165 * crag * dMask);
  }

  // Sudan Nuba Mountains (South Kordofan)
  if (x > -1750 && x < -650 && z > 10100 && z < 11400) {
    const nMask =
      Math.sin(Math.max(0, Math.min(1, (x + 1750) / 1100)) * Math.PI) *
      Math.sin(Math.max(0, Math.min(1, (z - 10100) / 1300)) * Math.PI);
    const hill = 0.55 + 0.45 * Math.abs(Math.sin(x * 0.005 + z * 0.0042));
    rawH = Math.max(rawH, 115 * hill * nMask);
  }

  // Outer Horizon Mountain Rim outside Egypt + Sudan + Libya perimeter
  const edgeX = Math.max(0, Math.max(x - 4960, -11150 - x));
  const edgeNorth = Math.max(0, -4900 - z);
  const edgeSouth = Math.max(0, z - 11800);
  const edgeDist = Math.max(edgeX, edgeNorth, edgeSouth);
  if (edgeDist > 0) {
    const rimT = Math.min(1, edgeDist / 900);
    const rimNoise = 0.6 + 0.4 * Math.abs(Math.sin(x * 0.003 + z * 0.0025));
    rawH = Math.max(rawH, rimT * 240 * rimNoise);
  }

  return rawH * blend;
}
