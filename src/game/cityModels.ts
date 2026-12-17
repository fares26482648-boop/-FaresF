/** Every building model in the repository. `ext` is its measured [x, y, z] size, largest side = 1. */
export const CITY_BUILDINGS = [
  { id: 'brooklyn', file: 'assets/brooklyn_street_building_low_poly.glb', ext: [0.97, 0.82, 1], height: 24 },
  { id: 'apartment', file: 'assets/building_apartment_13.glb', ext: [0.96, 0.94, 1], height: 30 },
  { id: 'chicago', file: 'assets/chicago_buildings.glb', ext: [1, 0.54, 0.64], height: 32 },
  { id: 'panelka', file: 'assets/panelka.glb', ext: [0.73, 0.47, 1], height: 28 },
  { id: 'realistic', file: 'assets/realistic_building.glb', ext: [0.54, 0.86, 1], height: 34, heavy: true },
  { id: 'chicago2', file: 'assets/realistic_chicago_buildings%20(1).glb', ext: [1, 0.36, 0.34], height: 24 },
  { id: 'brick', file: 'models/brick-building.glb', ext: [1, 0.44, 0.76], height: 15 },
] as const;

