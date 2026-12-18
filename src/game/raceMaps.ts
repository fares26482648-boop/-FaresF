export const RACE_MAPS = [
  {
    id: 'highway',
    nameAr: 'طريق السباق السريع',
    regionAr: 'ساحة مفتوحة',
    descAr: 'طريق سريع واسع مناسب للسرعات العالية.',
    file: 'assets/nfs_undercover_ds_-_highway_battle.glb',
    width: 1819,
    depth: 2400,
  },
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'highway';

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
