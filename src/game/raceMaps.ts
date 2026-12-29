export const RACE_MAPS = [
  {
    id: 'hongkong',
    nameAr: 'هونج كونج',
    shortNameAr: 'هونج كونج',
    regionAr: 'هونج كونج',
    descAr: 'خريطة مدينة هونج كونج ثلاثية الأبعاد الأصلية بمسارها الجبلي والساحلي الكامل.',
    file: 'assets/hongkong_city.glb',
    width: 1464,
    depth: 3038,
    distanceLabelAr: '2.4 كم',
  },
  {
    id: 'extreme_city',
    nameAr: 'مدينة القيادة الحرة',
    shortNameAr: 'مدينة حرة',
    regionAr: 'مدينة مفتوحة',
    descAr: 'خريطة المدينة الكاملة بشوارع عريضة جداً وحديقة مركزية وحلبة تجارب ومطبات قفز مع تصادم صلب للمباني.',
    file: 'models/extreme_car_driving_simulator_-_1.0_map.glb',
    width: 1612,
    depth: 1225,
    distanceLabelAr: '2.6 كم',
  },
  {
    id: 'practice',
    nameAr: 'طريق سباق مستقيم',
    shortNameAr: 'طريق مستقيم',
    regionAr: 'مسار سباق',
    descAr: 'طريق مستقيم طويل بعرض واسع، أسفلت واقعي وخطوط حارات واضحة.',
    file: '',
    width: 80000,
    depth: 46,
    distanceLabelAr: '80 كم',
  },
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'hongkong';

export const HONG_KONG_SPAWN_RAW = { x: 60, y: 36.07, z: 150 } as const;
export const HONG_KONG_SCALE = 100;

export const EXTREME_CITY_SPAWN_RAW = { x: -360, y: -5.78, z: 219.1 } as const;
export const EXTREME_CITY_SCALE = 100;
/** Widens all streets & avenues (24.9 m -> 38.6 m, 10 m -> 15.5 m) while keeping curbs & ramps crisp. */
export const EXTREME_CITY_WIDTH_MULT = 1.55;
export const EXTREME_CITY_HEIGHT_MULT = 1.25;

// Clean 24.9 m-wide 4-lane avenue perimeter loop (verified zero building overlaps).
const EXTREME_CITY_CORNERS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -360, z: 219.1 },
  { x: -80.9, z: 219.1 },
  { x: -80.9, z: -150.7 },
  { x: -545.8, z: -150.7 },
  { x: -545.8, z: 219.1 },
];

function buildExtremeCityRawLoop(): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  const step = 28;
  const n = EXTREME_CITY_CORNERS.length;
  for (let i = 0; i < n; i++) {
    const a = EXTREME_CITY_CORNERS[i];
    const b = EXTREME_CITY_CORNERS[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const segs = Math.max(1, Math.round(len / step));
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: EXTREME_CITY_SPAWN_RAW.y,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return out;
}

const EXTREME_CITY_RAW_LOOP = buildExtremeCityRawLoop();

// Raw Hong Kong circuit points at scale 100 before subtracting HONG_KONG_SPAWN_RAW.
// Centreline of the real GLB road loop (extracted from the map geometry), counter-clockwise from the start.
const HONG_KONG_RAW_LOOP: ReadonlyArray<{ x: number; y: number; z: number }> = [
  { x: 59.4, y: 36.07, z: 148.8 },
  { x: 87.6, y: 36.07, z: 149.1 },
  { x: 115.7, y: 36.07, z: 149.7 },
  { x: 143.9, y: 36.07, z: 150.7 },
  { x: 172.0, y: 36.06, z: 151.7 },
  { x: 200.1, y: 36.06, z: 152.8 },
  { x: 228.3, y: 36.06, z: 153.8 },
  { x: 256.4, y: 36.06, z: 154.6 },
  { x: 284.6, y: 36.06, z: 155.0 },
  { x: 312.8, y: 36.06, z: 154.9 },
  { x: 340.9, y: 36.06, z: 154.2 },
  { x: 369.0, y: 36.06, z: 152.8 },
  { x: 397.1, y: 36.03, z: 150.5 },
  { x: 424.7, y: 35.80, z: 145.1 },
  { x: 447.1, y: 35.01, z: 128.9 },
  { x: 459.7, y: 33.38, z: 103.8 },
  { x: 465.7, y: 31.20, z: 76.4 },
  { x: 467.4, y: 28.98, z: 48.3 },
  { x: 466.4, y: 26.74, z: 20.1 },
  { x: 464.0, y: 24.16, z: -7.9 },
  { x: 461.2, y: 21.37, z: -35.9 },
  { x: 458.9, y: 18.85, z: -64.0 },
  { x: 457.7, y: 16.79, z: -92.1 },
  { x: 456.6, y: 14.80, z: -120.3 },
  { x: 454.6, y: 12.45, z: -148.4 },
  { x: 450.9, y: 9.89, z: -176.3 },
  { x: 444.8, y: 7.81, z: -203.8 },
  { x: 436.4, y: 6.62, z: -230.6 },
  { x: 425.5, y: 6.18, z: -256.6 },
  { x: 412.0, y: 6.07, z: -281.3 },
  { x: 395.5, y: 6.05, z: -304.1 },
  { x: 375.6, y: 6.05, z: -323.9 },
  { x: 352.1, y: 6.06, z: -339.4 },
  { x: 325.7, y: 6.06, z: -349.1 },
  { x: 298.2, y: 6.06, z: -355.1 },
  { x: 270.6, y: 6.06, z: -360.3 },
  { x: 243.1, y: 6.07, z: -366.5 },
  { x: 215.6, y: 6.07, z: -372.8 },
  { x: 187.9, y: 6.07, z: -377.9 },
  { x: 159.9, y: 6.07, z: -380.8 },
  { x: 131.8, y: 6.07, z: -381.7 },
  { x: 103.7, y: 6.07, z: -380.9 },
  { x: 75.6, y: 6.08, z: -378.6 },
  { x: 47.6, y: 6.03, z: -375.3 },
  { x: 19.8, y: 5.70, z: -371.0 },
  { x: -11.8, y: 6.07, z: -385.7 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -41.4, y: 6.07, z: -386.9 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -71.7, y: 6.07, z: -383.1 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -101.7, y: 6.07, z: -375.2 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -128.7, y: 5.97, z: -363.6 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -151.1, y: 6.97, z: -353.3 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -180.3, y: 9.17, z: -346.1 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -210.8, y: 12.77, z: -335.7 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -236.9, y: 15.97, z: -317.6 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -243.5, y: 16.07, z: -281.2 },  // street-level deck, offset clear of the sunken tunnel/ramp
  { x: -264.7, y: 19.37, z: -262.6 },
  { x: -287.0, y: 24.07, z: -245.5 },
  { x: -310.1, y: 26.07, z: -229.3 },
  { x: -333.0, y: 27.17, z: -213.0 },
  { x: -355.0, y: 31.37, z: -195.4 },
  { x: -374.9, y: 35.07, z: -175.5 },
  { x: -392.1, y: 36.07, z: -153.2 },
  { x: -406.1, y: 36.17, z: -128.8 },
  { x: -416.5, y: 36.07, z: -102.7 },
  { x: -422.6, y: 37.87, z: -75.2 },  // y matched to the real road deck
  { x: -424.0, y: 40.07, z: -47.1 },
  { x: -421.0, y: 41.97, z: -19.2 },
  { x: -413.9, y: 43.47, z: 8.1 },
  { x: -403.2, y: 44.47, z: 34.1 },
  { x: -389.1, y: 44.97, z: 58.4 },
  { x: -371.9, y: 45.07, z: 80.7 },
  { x: -351.8, y: 44.77, z: 100.4 },
  { x: -329.0, y: 44.37, z: 116.9 },
  { x: -304.0, y: 43.27, z: 129.7 },
  { x: -277.4, y: 36.07, z: 138.9 },
  { x: -249.9, y: 36.07, z: 145.1 },
  { x: -222.0, y: 36.07, z: 149.0 },
  { x: -194.0, y: 36.07, z: 151.2 },
  { x: -165.8, y: 36.07, z: 152.3 },
  { x: -137.7, y: 36.07, z: 152.8 },
  { x: -109.5, y: 36.07, z: 152.6 },
  { x: -81.4, y: 36.07, z: 152.1 },
  { x: -53.2, y: 36.07, z: 151.3 },
  { x: -25.1, y: 36.07, z: 150.4 },
  { x: 3.1, y: 36.07, z: 149.6 },
  { x: 31.2, y: 36.07, z: 149.0 },
];

export function isRaceMapId(value: unknown): value is RaceMapId {
  return typeof value === 'string' && RACE_MAPS.some((map) => map.id === value);
}

export function getRaceMap(mapId: string) {
  return RACE_MAPS.find((map) => map.id === mapId) ?? RACE_MAPS[0];
}

export function createMapWaypoints(mapId: RaceMapId): { x: number; z: number; y?: number }[] {
  if (mapId === 'hongkong') {
    return HONG_KONG_RAW_LOOP.map((p) => ({
      x: p.x - HONG_KONG_SPAWN_RAW.x,
      y: p.y - HONG_KONG_SPAWN_RAW.y,
      z: p.z - HONG_KONG_SPAWN_RAW.z,
    }));
  }
  if (mapId === 'extreme_city') {
    return EXTREME_CITY_RAW_LOOP.map((p) => ({
      x: (p.x - EXTREME_CITY_SPAWN_RAW.x) * EXTREME_CITY_WIDTH_MULT,
      y: (p.y - EXTREME_CITY_SPAWN_RAW.y) * EXTREME_CITY_HEIGHT_MULT,
      z: (p.z - EXTREME_CITY_SPAWN_RAW.z) * EXTREME_CITY_WIDTH_MULT,
    }));
  }
  return Array.from({ length: 401 }, (_, index) => ({
    x: -40000 + (index / 400) * 80000,
    z: 0,
  }));
}
