export const RACE_MAPS = [] as const;

export type RaceMapId = 'detroit' | 'highway' | 'paris' | 'rio' | 'practice';

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'practice';

export function getRaceMap(mapId: string) {
  return {
    id: mapId,
    nameAr: 'ساحة تدريب مولّدة',
    regionAr: 'بدون خرائط مستوردة',
    descAr: 'مسار تدريبي مولّد داخل اللعبة.',
    file: '',
    width: 520,
    depth: 330,
  };
}

export function createMapWaypoints(_mapId: RaceMapId): { x: number; z: number }[] {
  const radiusX = 260;
  const radiusZ = 165;
  return Array.from({ length: 24 }, (_, index) => {
    const angle = -Math.PI / 2 + (index / 24) * Math.PI * 2;
    return {
      x: Math.cos(angle) * radiusX,
      z: Math.sin(angle) * radiusZ,
    };
  });
}
