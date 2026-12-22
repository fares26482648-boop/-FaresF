export const RACE_MAPS = [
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
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'hongkong';

export const HONG_KONG_SPAWN_RAW = { x: 60, y: 36.07, z: 150 } as const;
export const HONG_KONG_SCALE = 100;

// Raw Hong Kong circuit points at scale 100 before subtracting HONG_KONG_SPAWN_RAW.
const HONG_KONG_RAW_LOOP: ReadonlyArray<{ x: number; y: number; z: number }> = [
  { x: 60, y: 36.07, z: 150 },
  { x: 150, y: 36.07, z: 150 },
  { x: 250, y: 36.05, z: 150 },
  { x: 350, y: 36.07, z: 150 },
  { x: 420, y: 36.05, z: 150 },
  { x: 440, y: 32.48, z: 100 },
  { x: 460, y: 26.05, z: 50 },
  { x: 490, y: 25.3, z: 0 },
  { x: 500, y: 31.12, z: -60 },
  { x: 480, y: 21.38, z: -140 },
  { x: 450, y: 6.06, z: -220 },
  { x: 420, y: 6.2, z: -300 },
  { x: 360, y: 6.07, z: -360 },
  { x: 280, y: 6.07, z: -380 },
  { x: 180, y: 6.07, z: -380 },
  { x: 80, y: 6.09, z: -380 },
  { x: -20, y: 6.07, z: -380 },
  { x: -100, y: 6.07, z: -380 },
  { x: -140, y: 6.73, z: -340 },
  { x: -180, y: 13.39, z: -280 },
  { x: -240, y: 32.08, z: -220 },
  { x: -280, y: 44.34, z: -150 },
  { x: -300, y: 41.25, z: -60 },
  { x: -300, y: 26.22, z: 30 },
  { x: -280, y: 26.22, z: 100 },
  { x: -240, y: 36.07, z: 140 },
  { x: -100, y: 36.07, z: 150 },
  { x: 0, y: 36.07, z: 150 },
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
  return Array.from({ length: 401 }, (_, index) => ({
    x: -40000 + (index / 400) * 80000,
    z: 0,
  }));
}
