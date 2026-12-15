export const LONDON_OFFSET_X = -6250;
export const LONDON_OFFSET_Z = -1350;

export const LONDON_MIN_X = -430 + LONDON_OFFSET_X; // -6680
export const LONDON_MAX_X = 430 + LONDON_OFFSET_X;  // -5820
export const LONDON_MIN_Z = -1120 + LONDON_OFFSET_Z; // -2470
export const LONDON_MAX_Z = 140 + LONDON_OFFSET_Z;   // -1210

export const LONDON_PLAY_MIN_X = -382 + LONDON_OFFSET_X;
export const LONDON_PLAY_MAX_X = 338 + LONDON_OFFSET_X;
export const LONDON_PLAY_MIN_Z = -978 + LONDON_OFFSET_Z;
export const LONDON_PLAY_MAX_Z = 56 + LONDON_OFFSET_Z;

export const LONDON_START_X = -5 + LONDON_OFFSET_X;  // -6255 (Waterloo Plaza)
export const LONDON_START_Z = 28 + LONDON_OFFSET_Z;  // -1322
export const LONDON_START_HEADING = 0; // Facing straight North toward Westminster Bridge & Big Ben

export type LondonHubKind = 'capital' | 'bridge' | 'financial' | 'westend' | 'southbank';

export interface LondonDistrictDef {
  id: string;
  nameAr: string;
  cityAr: string;
  x: number;
  z: number;
  heading: number;
  radius: number;
  hubKind: LondonHubKind;
}

export interface LondonRoadDef {
  id: string;
  nameAr: string;
  kind: 'express' | 'bridge' | 'embankment' | 'urban';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

export interface LondonCongestionZone {
  id: string;
  nameAr: string;
  x: number;
  z: number;
  radius: number;
  maxSpeedMs: number;
}

export function isInsideLondonZone(x: number, z: number): boolean {
  return (
    x >= LONDON_MIN_X - 35 &&
    x <= LONDON_MAX_X + 35 &&
    z >= LONDON_MIN_Z - 35 &&
    z <= LONDON_MAX_Z + 35
  );
}

const RAW_LONDON_DISTRICTS: LondonDistrictDef[] = [
  {
    id: 'waterloo_plaza',
    nameAr: 'ساحة ووترلو',
    cityAr: 'جنوب لندن — مخرج طريق مصر',
    x: -5,
    z: 28,
    heading: 0,
    radius: 130,
    hubKind: 'southbank',
  },
  {
    id: 'south_bank',
    nameAr: 'ساوث بانك',
    cityAr: 'الضفة الجنوبية لنهر التايمز',
    x: -5,
    z: -555,
    heading: 0,
    radius: 110,
    hubKind: 'southbank',
  },
  {
    id: 'westminster_bridge',
    nameAr: 'جسر وستمنستر',
    cityAr: 'معبر نهر التايمز الرئيسي',
    x: -4,
    z: -625,
    heading: 0,
    radius: 75,
    hubKind: 'bridge',
  },
  {
    id: 'victoria_embankment',
    nameAr: 'فيكتوريا إمبانكمنت',
    cityAr: 'كورنيش التايمز الشمالي — وسط لندن',
    x: -5,
    z: -700,
    heading: Math.PI / 2,
    radius: 120,
    hubKind: 'capital',
  },
  {
    id: 'piccadilly_soho',
    nameAr: 'بيكاديلي وسوهو',
    cityAr: 'حي المسارح والأضواء — ويست إند',
    x: -100,
    z: -830,
    heading: 0,
    radius: 105,
    hubKind: 'westend',
  },
  {
    id: 'mayfair_west',
    nameAr: 'مايفير وبارك لين',
    cityAr: 'غرب لندن',
    x: -290,
    z: -830,
    heading: 0,
    radius: 125,
    hubKind: 'westend',
  },
  {
    id: 'city_of_london',
    nameAr: 'سيتي أوف لندن',
    cityAr: 'حي المال والأبراج — بنك',
    x: 95,
    z: -830,
    heading: 0,
    radius: 115,
    hubKind: 'financial',
  },
  {
    id: 'canary_wharf_blvd',
    nameAr: 'شارع كناري وورف',
    cityAr: 'البوليفارد الشمالي وناطحات السحاب',
    x: 110,
    z: -960,
    heading: Math.PI / 2,
    radius: 140,
    hubKind: 'financial',
  },
  {
    id: 'borough_high',
    nameAr: 'بورو هاي ستريت',
    cityAr: 'بلاكفرايرز — الضفة الجنوبية',
    x: -115,
    z: -485,
    heading: -Math.PI / 2,
    radius: 95,
    hubKind: 'southbank',
  },
  {
    id: 'lambeth_west',
    nameAr: 'لامبث الغربية',
    cityAr: 'جنوب غرب التايمز',
    x: -270,
    z: -450,
    heading: 0,
    radius: 110,
    hubKind: 'southbank',
  },
  {
    id: 'tower_hill_east',
    nameAr: 'تاور هيل الشرقي',
    cityAr: 'شرق سيتي أوف لندن',
    x: 245,
    z: -700,
    heading: Math.PI / 2,
    radius: 100,
    hubKind: 'financial',
  },
];

export const LONDON_DISTRICTS: LondonDistrictDef[] = RAW_LONDON_DISTRICTS.map((d) => ({
  ...d,
  x: d.x + LONDON_OFFSET_X,
  z: d.z + LONDON_OFFSET_Z,
}));

const RAW_LONDON_ROADS: LondonRoadDef[] = [
  {
    id: 'westminster_south_spine',
    nameAr: 'طريق ووترلو — المنحدر المركزي',
    kind: 'express',
    x1: -5,
    z1: 35,
    x2: -5,
    z2: -555,
    width: 24,
  },
  {
    id: 'westminster_bridge_span',
    nameAr: 'جسر وستمنستر فوق نهر التايمز',
    kind: 'bridge',
    x1: -5,
    z1: -555,
    x2: -5,
    z2: -700,
    width: 18,
  },
  {
    id: 'westminster_north_spine',
    nameAr: 'شارع وايتهول وترافالغار',
    kind: 'express',
    x1: -5,
    z1: -700,
    x2: -5,
    z2: -960,
    width: 24,
  },
  {
    id: 'canary_wharf_ew',
    nameAr: 'بوليفارد كناري وورف الشمالي',
    kind: 'express',
    x1: -290,
    z1: -960,
    x2: 310,
    z2: -960,
    width: 30,
  },
  {
    id: 'victoria_embankment_ew',
    nameAr: 'كورنيش فيكتوريا إمبانكمنت',
    kind: 'embankment',
    x1: -290,
    z1: -700,
    x2: 310,
    z2: -700,
    width: 28,
  },
  {
    id: 'south_bank_ew',
    nameAr: 'كورنيش ساوث بانك الجنوبي',
    kind: 'embankment',
    x1: -290,
    z1: -555,
    x2: 310,
    z2: -555,
    width: 28,
  },
  {
    id: 'waterloo_plaza_ew',
    nameAr: 'بوليفارد ساحة ووترلو الجنوبي',
    kind: 'express',
    x1: -200,
    z1: 35,
    x2: 165,
    z2: 35,
    width: 34,
  },
  {
    id: 'mayfair_ns',
    nameAr: 'شارع مايفير — بارك لين',
    kind: 'urban',
    x1: -290,
    z1: -960,
    x2: -290,
    z2: -700,
    width: 26,
  },
  {
    id: 'piccadilly_ns',
    nameAr: 'شارع بيكاديلي وسوهو',
    kind: 'urban',
    x1: -100,
    z1: -960,
    x2: -100,
    z2: -700,
    width: 20,
  },
  {
    id: 'bank_city_ns',
    nameAr: 'شارع بنك — سيتي أوف لندن',
    kind: 'urban',
    x1: 95,
    z1: -960,
    x2: 95,
    z2: -700,
    width: 20,
  },
  {
    id: 'tower_east_ns',
    nameAr: 'محور تاور هيل الشرقي',
    kind: 'urban',
    x1: 310,
    z1: -960,
    x2: 310,
    z2: -700,
    width: 18,
  },
  {
    id: 'lambeth_ns',
    nameAr: 'محور لامبث الغربي',
    kind: 'urban',
    x1: -270,
    z1: -555,
    x2: -270,
    z2: -360,
    width: 26,
  },
  {
    id: 'blackfriars_ns',
    nameAr: 'شارع بلاكفرايرز',
    kind: 'urban',
    x1: -115,
    z1: -555,
    x2: -115,
    z2: -360,
    width: 22,
  },
  {
    id: 'borough_mid_ew',
    nameAr: 'شارع بورو هاي ستريت',
    kind: 'urban',
    x1: -270,
    z1: -485,
    x2: -5,
    z2: -485,
    width: 18,
  },
  {
    id: 'tower_south_ns',
    nameAr: 'شارع ساوثوورك الشرقي',
    kind: 'urban',
    x1: 95,
    z1: -555,
    x2: 95,
    z2: -360,
    width: 20,
  },
];

export const LONDON_ROADS: LondonRoadDef[] = RAW_LONDON_ROADS.map((r) => ({
  ...r,
  x1: r.x1 + LONDON_OFFSET_X,
  z1: r.z1 + LONDON_OFFSET_Z,
  x2: r.x2 + LONDON_OFFSET_X,
  z2: r.z2 + LONDON_OFFSET_Z,
}));

const RAW_LONDON_CONGESTION: LondonCongestionZone[] = [
  { id: 'cz_waterloo', nameAr: 'تقاطع ووترلو المزدحم', x: -5, z: 25, radius: 55, maxSpeedMs: 11.5 },
  { id: 'cz_westminster', nameAr: 'جسر وستمنستر', x: -5, z: -625, radius: 48, maxSpeedMs: 12.0 },
  { id: 'cz_piccadilly', nameAr: 'ميدان بيكاديلي وسوهو', x: -100, z: -700, radius: 58, maxSpeedMs: 11.0 },
  { id: 'cz_bank', nameAr: 'الحي المالي — بنك', x: 95, z: -960, radius: 62, maxSpeedMs: 12.5 },
];

export const LONDON_CONGESTION_ZONES: LondonCongestionZone[] = RAW_LONDON_CONGESTION.map((cz) => ({
  ...cz,
  x: cz.x + LONDON_OFFSET_X,
  z: cz.z + LONDON_OFFSET_Z,
}));

export function getLondonCongestionAt(x: number, z: number): LondonCongestionZone | null {
  for (let i = 0; i < LONDON_CONGESTION_ZONES.length; i++) {
    const cz = LONDON_CONGESTION_ZONES[i];
    const dx = x - cz.x;
    const dz = z - cz.z;
    if (dx * dx + dz * dz <= cz.radius * cz.radius) return cz;
  }
  return null;
}

export function distToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const vx = x2 - x1;
  const vz = z2 - z1;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-4) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (pz - z1) * vz) / lenSq));
  return Math.hypot(px - (x1 + vx * t), pz - (z1 + vz * t));
}

export function getLondonMinRoadDistance(x: number, z: number): { dist: number; road: LondonRoadDef } {
  let bestDist = Infinity;
  let bestRoad = LONDON_ROADS[0];
  for (let i = 0; i < LONDON_ROADS.length; i++) {
    const r = LONDON_ROADS[i];
    const d = distToSegment(x, z, r.x1, r.z1, r.x2, r.z2) - r.width * 0.5;
    if (d < bestDist) {
      bestDist = d;
      bestRoad = r;
    }
  }
  return { dist: bestDist, road: bestRoad };
}

/**
 * True when (x, z) is over the River Thames channel inside London and NOT on the Westminster Bridge span.
 */
export function isLondonWaterAt(x: number, z: number): boolean {
  const lx = x - LONDON_OFFSET_X;
  const lz = z - LONDON_OFFSET_Z;
  if (lx < -440 || lx > 440) return false;
  if (lz < -672 || lz > -576) return false;
  if (lx >= -16 && lx <= 8) return false;
  return true;
}

export function getNearestLondonDistrict(x: number, z: number): { district: LondonDistrictDef; dist: number } {
  let best = LONDON_DISTRICTS[0];
  let bestD = Infinity;
  for (let i = 0; i < LONDON_DISTRICTS.length; i++) {
    const d = Math.hypot(x - LONDON_DISTRICTS[i].x, z - LONDON_DISTRICTS[i].z);
    if (d < bestD) {
      bestD = d;
      best = LONDON_DISTRICTS[i];
    }
  }
  return { district: best, dist: bestD };
}

export function getLondonLocationLabelAr(x: number, z: number): string {
  const lx = x - LONDON_OFFSET_X;
  const lz = z - LONDON_OFFSET_Z;
  const cz = getLondonCongestionAt(x, z);
  const jamTag = cz ? ' · حركة مرور مزدحمة' : '';

  if (lz >= -672 && lz <= -576 && lx >= -24 && lx <= 14) {
    return 'لندن · جسر وستمنستر — نهر التايمز' + jamTag;
  }

  const { district, dist } = getNearestLondonDistrict(x, z);
  if (dist < district.radius) {
    return `لندن · ${district.nameAr} (${district.cityAr})${jamTag}`;
  }

  const { dist: roadDist, road } = getLondonMinRoadDistance(x, z);
  if (roadDist < 24) {
    return `لندن · ${road.nameAr}${jamTag}`;
  }

  if (lz < -672) return 'شمال لندن — سيتي ووست إند' + jamTag;
  if (lz > -340) return 'جنوب لندن — ووترلو وطريق مصر' + jamTag;
  return 'ساوث بانك — الضفة الجنوبية' + jamTag;
}

export function findSafeLondonTeleportPoint(
  x: number,
  z: number
): { x: number; z: number; heading: number; labelAr: string } {
  const cx = Math.max(LONDON_PLAY_MIN_X + 20, Math.min(LONDON_PLAY_MAX_X - 20, x));
  const cz = Math.max(LONDON_PLAY_MIN_Z + 12, Math.min(LONDON_PLAY_MAX_Z - 12, z));
  const { road } = getLondonMinRoadDistance(cx, cz);
  const vx = road.x2 - road.x1;
  const vz = road.z2 - road.z1;
  const lenSq = Math.max(1, vx * vx + vz * vz);
  const t = Math.max(0.03, Math.min(0.97, ((cx - road.x1) * vx + (cz - road.z1) * vz) / lenSq));
  const sx = road.x1 + vx * t;
  const sz = road.z1 + vz * t;
  const heading = Math.atan2(-vx, -vz);
  return {
    x: sx,
    z: sz,
    heading,
    labelAr: getLondonLocationLabelAr(sx, sz),
  };
}
