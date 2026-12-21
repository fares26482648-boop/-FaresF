export const RACE_MAPS = [
  {
    id: 'practice',
    nameAr: 'طريق سباق مستقيم',
    regionAr: 'مسار سباق',
    descAr: 'طريق مستقيم طويل بعرض واسع، أسفلت واقعي وخطوط حارات واضحة.',
    file: '',
    width: 80000,
    depth: 46,
  },
  {
    id: 'hongkong',
    nameAr: 'هونج كونج',
    regionAr: 'هونج كونج',
    descAr: 'مدينة هونج كونج ثلاثية الأبعاد مع مسار قيادة مستقيم.',
    file: 'assets/hongkong_city.glb',
    width: 80000,
    depth: 46,
  },
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'practice';

export function getRaceMap(mapId: string) {
  return RACE_MAPS.find((map) => map.id === mapId) ?? RACE_MAPS[0];
}

export function createMapWaypoints(_mapId: RaceMapId): { x: number; z: number }[] {
  return Array.from({ length: 401 }, (_, index) => ({
    x: -40000 + (index / 400) * 80000,
    z: 0,
  }));
}
