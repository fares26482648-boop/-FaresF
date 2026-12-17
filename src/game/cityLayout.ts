/** Pure placement maths for the city blocks (no three.js here, so it can be checked on its own). */

export interface LayoutRoad {
  orientation: 'ns' | 'ew';
  coord: number;
  min: number;
  max: number;
  width: number;
}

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

export interface BuildingPlacement {
  model: number;
  x: number;
  z: number;
  yaw: number;
  /** Length of the model's largest side, in metres. */
  size: number;
  /** World-axis half extents of the footprint, used for collision. */
  halfX: number;
  halfZ: number;
  height: number;
}

/** Metres between the asphalt edge and a building front (sidewalk plus a small forecourt). */
const SETBACK = 13;

export const cityHalfSize = (mobile: boolean): number => (mobile ? 2500 : 3700);

export function isInsideCity(x: number, z: number, mobile: boolean): boolean {
  const h = cityHalfSize(mobile) + 100;
  return Math.abs(x) < h && Math.abs(z) < h;
}

export function layoutCity(roads: LayoutRoad[], mobile: boolean): BuildingPlacement[] {
  const half = cityHalfSize(mobile);
  const gap = mobile ? 48 : 12;
  const out: BuildingPlacement[] = [];
  const grid = new Map<string, BuildingPlacement[]>();
  const CELL = 100;
  let seed = 20261217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cellsOf = (p: BuildingPlacement): string[] => {
    const keys: string[] = [];
    for (let i = Math.floor((p.x - p.halfX) / CELL); i <= Math.floor((p.x + p.halfX) / CELL); i++)
      for (let k = Math.floor((p.z - p.halfZ) / CELL); k <= Math.floor((p.z + p.halfZ) / CELL); k++) keys.push(`${i},${k}`);
    return keys;
  };
  const overlaps = (p: BuildingPlacement) =>
    cellsOf(p).some((k) =>
      grid.get(k)?.some((q) => Math.abs(p.x - q.x) < p.halfX + q.halfX + 3 && Math.abs(p.z - q.z) < p.halfZ + q.halfZ + 3)
    );
  const blocksRoad = (p: BuildingPlacement) =>
    roads.some((r) => {
      const alongHalf = r.orientation === 'ns' ? p.halfZ : p.halfX;
      const acrossHalf = r.orientation === 'ns' ? p.halfX : p.halfZ;
      const along = r.orientation === 'ns' ? p.z : p.x;
      const across = r.orientation === 'ns' ? p.x : p.z;
      if (along + alongHalf < r.min || along - alongHalf > r.max) return false;
      return Math.abs(across - r.coord) - acrossHalf < r.width / 2 + SETBACK - 0.5;
    });

  let next = 0;
  for (const r of roads) {
    if (Math.abs(r.coord) > half) continue;
    const from = Math.max(r.min, -half);
    const to = Math.min(r.max, half);
    for (const side of [-1, 1]) {
      let d = from + rand() * 30;
      while (d < to) {
        const model = next % CITY_BUILDINGS.length;
        const b = CITY_BUILDINGS[model];
        const size = (b.height / b.ext[1]) * (0.88 + rand() * 0.26);
        // Turn the longer side of the footprint to run along the road.
        const longIsX = b.ext[0] >= b.ext[2];
        const alongLen = (longIsX ? b.ext[0] : b.ext[2]) * size;
        const depth = (longIsX ? b.ext[2] : b.ext[0]) * size;
        const along = d + alongLen / 2;
        const across = r.coord + side * (r.width / 2 + SETBACK + depth / 2 + rand() * 3);
        const ns = r.orientation === 'ns';
        // yaw 0 keeps model x on world x
        const wantX = !ns;
        const turned = longIsX !== wantX;
        const flip = side > 0 ? Math.PI : 0;
        const p: BuildingPlacement = {
          model,
          x: ns ? across : along,
          z: ns ? along : across,
          yaw: (turned ? Math.PI / 2 : 0) + flip,
          size,
          halfX: (ns ? depth : alongLen) / 2,
          halfZ: (ns ? alongLen : depth) / 2,
          height: b.ext[1] * size,
        };
        if (along + alongLen / 2 <= to && !blocksRoad(p) && !overlaps(p)) {
          out.push(p);
          for (const k of cellsOf(p)) {
            const list = grid.get(k);
            if (list) list.push(p);
            else grid.set(k, [p]);
          }
          next++;
          d += alongLen + gap + rand() * 8;
        } else {
          d += 14;
        }
      }
    }
  }
  return out;
}
