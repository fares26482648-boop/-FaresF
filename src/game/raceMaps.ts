export const RACE_MAPS = [
  {
    id: 'practice',
    nameAr: 'ساحة تدريب مولّدة',
    regionAr: 'مسار افتراضي',
    descAr: 'مسار بيضاوي بسيط يتم توليده برمجيًا، دون ملفات خرائط مستوردة.',
    file: '',
    width: 520,
    depth: 330,
  },
] as const;

export type RaceMapId = (typeof RACE_MAPS)[number]['id'];

export const DEFAULT_RACE_MAP_ID: RaceMapId = 'practice';

export function getRaceMap(mapId: string) {
  return RACE_MAPS.find((map) => map.id === mapId) ?? RACE_MAPS[0];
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
