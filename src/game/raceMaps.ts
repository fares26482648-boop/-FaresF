export const RACE_MAPS = [
  {
    id: 'detroit',
    nameAr: 'حلبة ديترويت',
    regionAr: 'الولايات المتحدة',
    descAr: 'حلبة سباق حضرية بتفاصيل واقعية.',
    file: 'assets/detroit_circuit_-_race_driver_grid_ds.glb',
    width: 2400,
    depth: 1930,
  },
  {
    id: 'highway',
    nameAr: 'طريق السباق السريع',
    regionAr: 'ساحة مفتوحة',
    descAr: 'طريق سريع واسع مناسب للسرعات العالية.',
    file: 'assets/nfs_undercover_ds_-_highway_battle.glb',
    width: 1819,
    depth: 2400,
  },
  {
    id: 'paris',
    nameAr: 'شوارع باريس',
    regionAr: 'فرنسا',
    descAr: 'مسار حضري يمر بين مباني المدينة.',
    file: 'assets/sports_car_racing_paris.glb',
    width: 2400,
    depth: 1973,
  },
  {
    id: 'rio',
    nameAr: 'سواحل ريو',
    regionAr: 'البرازيل',
    descAr: 'حلبة ساحلية بإطلالة على المدينة.',
    file: 'assets/sports_car_racing_rio_de_janiero.glb',
    width: 2400,
    depth: 2303,
  },
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'detroit';

export function getRaceMap(mapId: string) {
  return RACE_MAPS.find((map) => map.id === mapId) ?? RACE_MAPS[0];
}

export function createMapWaypoints(mapId: RaceMapId): { x: number; z: number }[] {
  const map = getRaceMap(mapId);
  const radiusX = Math.min(map.width * 0.17, 430);
  const radiusZ = Math.min(map.depth * 0.17, 430);
  return Array.from({ length: 20 }, (_, index) => {
    const angle = -Math.PI / 2 + (index / 20) * Math.PI * 2;
    return {
      x: Math.cos(angle) * radiusX,
      z: Math.sin(angle) * radiusZ,
    };
  });
}
