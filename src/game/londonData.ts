export const LONDON_MIN_X = -430;
export const LONDON_MAX_X = 430;
export const LONDON_MIN_Z = -1120;
export const LONDON_MAX_Z = 140;

export const LONDON_PLAY_MIN_X = -382;
export const LONDON_PLAY_MAX_X = 338;
export const LONDON_PLAY_MIN_Z = -978;
export const LONDON_PLAY_MAX_Z = 56;

export const LONDON_START_X = -5;
export const LONDON_START_Z = 28;
export const LONDON_START_HEADING = 0; // Facing straight North toward Westminster Bridge & City of London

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

/**
 * Verified clear districts & landmarks mapped directly from assets/london_city.glb.
 * North-South Z range: -978 (Canary Wharf / Financial) -> -625 (Thames Bridge) -> +56 (Waterloo Plaza).
 */
export const LONDON_DISTRICTS: LondonDistrictDef[] = [
  {
    id: 'waterloo_plaza',
    nameAr: 'ساحة ووترلو',
    cityAr: 'جنوب لندن — نقطة الانطلاق',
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

/**
 * All verified drivable, building-free road segments inside london_city.glb.
 * Endpoints snap cleanly at intersections so AI traffic navigates London smoothly without hitting buildings.
 */
export const LONDON_ROADS: LondonRoadDef[] = [
  // Central Spine: Waterloo Plaza -> South Bank -> Westminster Bridge -> Victoria Embankment -> Canary Wharf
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

  // East-West Major Boulevards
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

  // North London North-South Avenues (Z = -960 .. -700)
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

  // South Bank North-South Avenues (Z = -555 .. -350 / -485)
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

export const LONDON_CONGESTION_ZONES: LondonCongestionZone[] = [
  { id: 'cz_waterloo', nameAr: 'تقاطع ووترلو المزدحم', x: -5, z: 25, radius: 55, maxSpeedMs: 11.5 },
  { id: 'cz_westminster', nameAr: 'جسر وستمنستر', x: -5, z: -625, radius: 48, maxSpeedMs: 12.0 },
  { id: 'cz_piccadilly', nameAr: 'ميدان بيكاديلي وسوهو', x: -100, z: -700, radius: 58, maxSpeedMs: 11.0 },
  { id: 'cz_bank', nameAr: 'الحي المالي — بنك', x: 95, z: -960, radius: 62, maxSpeedMs: 12.5 },
];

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
 * True when (x, z) is over the River Thames channel and NOT on the Westminster Bridge span.
 */
export function isLondonWaterAt(x: number, z: number): boolean {
  if (z < -672 || z > -576) return false;
  // Westminster / London Bridge road span X in [-16, +8]
  if (x >= -16 && x <= 8) return false;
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
  const cz = getLondonCongestionAt(x, z);
  const jamTag = cz ? ' · حركة مرور مزدحمة' : '';

  if (z >= -672 && z <= -576 && x >= -24 && x <= 14) {
    return 'جسر وستمنستر — نهر التايمز' + jamTag;
  }

  const { district, dist } = getNearestLondonDistrict(x, z);
  if (dist < district.radius) {
    return `${district.nameAr} · ${district.cityAr}${jamTag}`;
  }

  const { dist: roadDist, road } = getLondonMinRoadDistance(x, z);
  if (roadDist < 24) {
    return road.nameAr + jamTag;
  }

  if (z < -672) return 'شمال لندن — سيتي ووست إند' + jamTag;
  if (z > -340) return 'جنوب لندن — ووترلو' + jamTag;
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
