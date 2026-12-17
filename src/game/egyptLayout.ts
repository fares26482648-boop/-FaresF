/** Where every building stands. Pure maths, no three.js. */
import { CITIES, ROADS, getMinRoadDistance, isWaterWorld, pointAt, type EgyptCity } from './egyptRoads';
import { CITY_BUILDINGS } from './cityModels';

/** Drawn facade types; see egyptFacades.ts. */
export const FACADE_VARIANTS = [
  { style: 'downtown', bays: 6, floors: 6 },
  { style: 'downtown', bays: 4, floors: 5 },
  { style: 'brick', bays: 4, floors: 5 },
  { style: 'brick', bays: 3, floors: 7 },
  { style: 'ochre', bays: 5, floors: 8 },
  { style: 'ochre', bays: 3, floors: 4 },
  { style: 'coast', bays: 5, floors: 6 },
  { style: 'coast', bays: 3, floors: 3 },
  { style: 'nubian', bays: 4, floors: 2 },
  { style: 'nubian', bays: 3, floors: 3 },
  { style: 'glass', bays: 5, floors: 12 },
  { style: 'sand', bays: 4, floors: 3 },
  { style: 'downtown', bays: 5, floors: 10 },
  { style: 'brick', bays: 4, floors: 9 },
  { style: 'coast', bays: 6, floors: 7 },
  { style: 'glass', bays: 4, floors: 18 },
] as const;

export const BAY = 3.4;
export const FLOOR = 3.2;
export const DEPTH = 12;
export const facadeSize = (v: number) => ({
  w: FACADE_VARIANTS[v].bays * BAY,
  d: DEPTH,
  h: FACADE_VARIANTS[v].floors * FLOOR + 1,
});

export interface Building {
  /** Index into FACADE_VARIANTS, or -1 when `model` is used. */
  variant: number;
  /** Index into CITY_BUILDINGS, or -1. */
  model: number;
  x: number;
  z: number;
  yaw: number;
  /** Footprint in the building's own axes: w runs along the street. */
  w: number;
  d: number;
  h: number;
  /** Uniform scale for imported models, and the yaw that turns their long side to the street. */
  size: number;
  modelYaw: number;
}

export function variantsFor(city: EgyptCity): number[] {
  if (city.id === 'cairo') return [0, 1, 0, 2, 4, 12, 13, 1];
  if (city.id === 'giza') return [2, 4, 3, 5, 0, 12, 13, 2];
  if (city.id === 'new_capital') return [10, 10, 15, 10, 6, 15, 12];
  if (city.id === 'aswan' || city.id === 'luxor') return [8, 9, 5, 11, 8, 13, 2];
  if (city.hubKind === 'coastal') return [6, 7, 14, 6, 4, 1, 14];
  if (city.hubKind === 'oasis' || city.hubKind === 'sinai') return [11, 7, 11, 5, 13, 12];
  return [2, 3, 5, 4, 13, 12, 2, 1];
}

export function overlap(a: Building, b: Building): boolean {
  const axes = [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2];
  const radius = (p: Building, ang: number) =>
    (p.w / 2) * Math.abs(Math.cos(ang - p.yaw)) + (p.d / 2) * Math.abs(Math.sin(ang - p.yaw));
  return axes.every((ang) => {
    // yaw turns local +x towards (cos, -sin) on the ground plane
    const dist = Math.abs((b.x - a.x) * Math.cos(ang) - (b.z - a.z) * Math.sin(ang));
    return dist < radius(a, ang) + radius(b, ang) + 0.6;
  });
}

export function footprintPoints(b: Building): [number, number][] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const out: [number, number][] = [];
  for (const i of [-1, -0.5, 0, 0.5, 1])
    for (const k of [-1, 0, 1]) {
      const lx = (i * b.w) / 2;
      const lz = (k * b.d) / 2;
      out.push([b.x + lx * c + lz * s, b.z - lx * s + lz * c]);
    }
  return out;
}

export function layoutBuildings(mobile: boolean, blocked: (x: number, z: number) => boolean): Building[] {
  const out: Building[] = [];
  const cells = new Map<string, Building[]>();
  const cityCounts = new Map<string, number>();
  let seed = 20261217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const collides = (b: Building) => {
    const cx = Math.floor(b.x / 90);
    const cz = Math.floor(b.z / 90);
    for (let i = -1; i <= 1; i++)
      for (let k = -1; k <= 1; k++)
        for (const o of cells.get(`${cx + i},${cz + k}`) || []) {
          if (Math.abs(o.x - b.x) < 80 && Math.abs(o.z - b.z) < 80 && overlap(b, o)) return true;
        }
    return false;
  };
  const cityOf = (x: number, z: number) => CITIES.find((c) => c.r > 0 && Math.hypot(x - c.x, z - c.z) < c.r * 1.3);
  const maxPerCity = (city: EgyptCity) => {
    const major = city.id === 'cairo' || city.id === 'giza' || city.id === 'alexandria' || city.id === 'new_capital';
    if (mobile) return major ? 96 : 58;
    return major ? 520 : 260;
  };
  let count = 0;

  for (const road of ROADS) {
    for (const side of [-1, 1]) {
      let s = 6 + rand() * 8;
      while (s < road.length - 6) {
        const here = pointAt(road, s);
        const city = cityOf(here.x, here.z);
        if (!city) {
          s += 30;
          continue;
        }
        const curCityCount = cityCounts.get(city.id) || 0;
        if (curCityCount >= maxPerCity(city)) {
          s += 42;
          continue;
        }
        const list = variantsFor(city);
        const useModel = count % 7 === 3;
        let b: Building;
        if (useModel) {
          const model = Math.floor(count / 7) % CITY_BUILDINGS.length;
          const m = CITY_BUILDINGS[model];
          const size = m.height / m.ext[1];
          const longIsX = m.ext[0] >= m.ext[2];
          b = {
            variant: -1, model, size, modelYaw: longIsX ? 0 : Math.PI / 2,
            w: (longIsX ? m.ext[0] : m.ext[2]) * size, d: (longIsX ? m.ext[2] : m.ext[0]) * size, h: m.height,
            x: 0, z: 0, yaw: 0,
          };
        } else {
          const variant = list[Math.floor(rand() * list.length)];
          b = { variant, model: -1, size: 1, modelYaw: 0, ...facadeSize(variant), x: 0, z: 0, yaw: 0 };
        }
        const at = pointAt(road, s + b.w / 2);
        const nx = -at.tz * side;
        const nz = at.tx * side;
        const off = road.width / 2 + 6 + b.d / 2;
        b.x = at.x + nx * off;
        b.z = at.z + nz * off;
        // local +z (the front) faces the road
        b.yaw = Math.atan2(-nx, -nz);
        const fits =
          s + b.w < road.length &&
          footprintPoints(b).every(([x, z]) => getMinRoadDistance(x, z).dist > 4.5 && !isWaterWorld(x, z) && !blocked(x, z)) &&
          !collides(b);
        if (!fits) {
          s += 7;
          continue;
        }
        out.push(b);
        cityCounts.set(city.id, curCityCount + 1);
        count++;
        const k = `${Math.floor(b.x / 90)},${Math.floor(b.z / 90)}`;
        const cell = cells.get(k);
        if (cell) cell.push(b);
        else cells.set(k, [b]);
        s += b.w + (mobile ? 24 : 2.2) + rand() * (mobile ? 10 : 2.4);
      }
    }
  }
  return out;
}

export type LandmarkKind = 'mosque-grand' | 'mosque-city' | 'cairo-tower' | 'obelisks' | 'qaitbay';
export interface Landmark {
  kind: LandmarkKind;
  x: number;
  z: number;
  radius: number;
}

/** A road-free, dry spot for one mosque per city plus a few famous landmarks. */
export function layoutLandmarks(): Landmark[] {
  const out: Landmark[] = [];
  const place = (kind: LandmarkKind, city: EgyptCity, radius: number) => {
    for (let ring = 0.2; ring < 2; ring += 0.07) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2 + 0.4;
        const x = city.x + Math.cos(a) * city.r * ring;
        const z = city.z + Math.sin(a) * city.r * ring;
        let clear = !isWaterWorld(x, z) && !out.some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + radius);
        for (let i = 0; clear && i < 17; i++) {
          const rr = i === 0 ? 0 : radius * (i > 8 ? 1 : 0.55);
          const aa = (i / 8) * Math.PI * 2;
          clear = getMinRoadDistance(x + Math.cos(aa) * rr, z + Math.sin(aa) * rr).dist > 6;
        }
        if (clear) {
          out.push({ kind, x, z, radius });
          return;
        }
      }
    }
  };
  const city = (id: string) => CITIES.find((c) => c.id === id && c.r > 0);
  const cairo = city('cairo');
  if (cairo) place('cairo-tower', cairo, 16);
  const luxor = city('luxor');
  if (luxor) place('obelisks', luxor, 24);
  const alex = city('alexandria');
  if (alex) place('qaitbay', alex, 30);
  CITIES.filter((c) => c.r > 0).forEach((c, i) => place(i % 2 ? 'mosque-city' : 'mosque-grand', c, 28));
  return out;
}
