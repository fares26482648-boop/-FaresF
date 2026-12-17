/** Egypt-wide road network: curved highways between the governorates and winding streets inside every city. No three.js. */
import { EGYPT_GOVERNORATES, EGYPT_ROADS, isWaterAt } from './egyptData';

export const WORLD_MIN_X = -12000;
export const WORLD_MAX_X = 12000;
export const WORLD_MIN_Z = -12000;
export const WORLD_MAX_Z = 12000;
export const PLAY_MIN_X = -11960;
export const PLAY_MAX_X = 11960;
export const PLAY_MIN_Z = -11960;
export const PLAY_MAX_Z = 11960;

/** World metres per egyptData unit, and the egyptData point that sits at world (0, 0): downtown Cairo. */
export const SCALE = 2;
const ORIGIN = { x: -40, z: -850 };
export const toWorld = (x: number, z: number): [number, number] => [(x - ORIGIN.x) * SCALE, (z - ORIGIN.z) * SCALE];
export const toEgypt = (x: number, z: number): [number, number] => [x / SCALE + ORIGIN.x, z / SCALE + ORIGIN.z];
export const isWaterWorld = (x: number, z: number): boolean => isWaterAt(...toEgypt(x, z));

export type RoadKind = 'highway' | 'avenue' | 'street';

export interface EgyptRoad {
  id: string;
  nameAr: string;
  kind: RoadKind;
  width: number;
  pts: [number, number][];
  /** Distance along the road at each point. */
  cum: number[];
  length: number;
}

export interface EgyptCity {
  id: string;
  nameAr: string;
  hubKind: string;
  x: number;
  z: number;
  /** Radius of the city's ring street, 0 when it shares a neighbour's streets. */
  r: number;
}

function makeRoad(id: string, nameAr: string, kind: RoadKind, width: number, pts: [number, number][]): EgyptRoad {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { id, nameAr, kind, width, pts, cum, length: cum[cum.length - 1] };
}

/** A winding line from a to b. Both ends stay exactly in place so junctions remain connected. */
function winding(a: [number, number], b: [number, number], amp: number, waveLen: number, phase: number): [number, number][] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const steps = Math.max(2, Math.ceil(len / 22));
  const waves = Math.max(0.5, Math.round((len / waveLen) * 2) / 2);
  const ramp = Math.min(220, len * 0.3);
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const edge = Math.min(1, (t * len) / ramp, ((1 - t) * len) / ramp);
    const env = edge * edge * (3 - 2 * edge);
    // Two unequal waves so bends vary instead of repeating like a sine curve.
    const off = amp * env * (0.72 * Math.sin(Math.PI * 2 * waves * t + phase) + 0.28 * Math.sin(Math.PI * 2 * waves * 2.3 * t + phase * 2.1));
    out.push([a[0] + dx * t - (dz / len) * off, a[1] + dz * t + (dx / len) * off]);
  }
  return out;
}

export const CITIES: EgyptCity[] = EGYPT_GOVERNORATES.map((g) => {
  const [x, z] = toWorld(g.x, g.z);
  return { id: g.id, nameAr: g.cityAr, hubKind: g.hubKind, x, z, r: 0 };
});

export const ROADS: EgyptRoad[] = [];

// Highways between cities. The starting boulevard stays straight so the car spawns lined up with it.
EGYPT_ROADS.filter((r) => !r.id.startsWith('grid_')).forEach((r, i) => {
  const a = toWorld(r.x1, r.z1);
  const b = toWorld(r.x2, r.z2);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const straight = r.id === 'cairo_downtown_ns_w';
  const amp = straight ? 0 : r.kind === 'urban' || r.id.startsWith('ring_') ? Math.min(45, len * 0.03) : Math.min(190, len * 0.07);
  ROADS.push(makeRoad(r.id, r.nameAr, 'highway', Math.max(16, Math.min(34, r.width * 0.75)), winding(a, b, amp, 1500, i * 1.7)));
});

// City streets: a wavy ring, four avenues, and cross streets.
CITIES.forEach((c, i) => {
  let nearest = Infinity;
  for (let k = 0; k < i; k++) if (CITIES[k].r > 0) nearest = Math.min(nearest, Math.hypot(c.x - CITIES[k].x, c.z - CITIES[k].z) - CITIES[k].r);
  const big = c.id === 'cairo' || c.id === 'giza' || c.id === 'alexandria';
  const r = Math.min(big ? 620 : 420, nearest * 0.8);
  if (r < 170) return;
  c.r = r;
  const phase = i * 0.9;
  const ring = (scale: number, id: string, name: string, width: number) => {
    const n = Math.max(48, Math.ceil((Math.PI * 2 * r * scale) / 20));
    const pts: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * scale * (1 + 0.11 * Math.sin(3 * a + phase) + 0.06 * Math.sin(5 * a + phase * 2));
      pts.push([c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr]);
    }
    ROADS.push(makeRoad(`${c.id}_${id}`, `${name} — ${c.nameAr}`, 'street', width, pts));
  };
  ring(1, 'ring', 'الطريق الدائري', 18);
  if (r > 300) ring(0.52, 'inner', 'شارع وسط البلد', 14);
  for (let k = 0; k < 4; k++) {
    const a = phase + (k * Math.PI) / 2;
    const end: [number, number] = [c.x + Math.cos(a) * r * 1.05, c.z + Math.sin(a) * r * 1.05];
    ROADS.push(makeRoad(`${c.id}_av${k}`, `شارع رئيسي — ${c.nameAr}`, 'avenue', 18, winding([c.x, c.z], end, r * 0.07, r * 0.9, 0)));
  }
  for (let k = 0; k < 4; k++) {
    const a = phase + Math.PI / 4 + (k * Math.PI) / 2;
    const p = (ang: number): [number, number] => [c.x + Math.cos(ang) * r * 0.9, c.z + Math.sin(ang) * r * 0.9];
    ROADS.push(makeRoad(`${c.id}_x${k}`, `شارع جانبي — ${c.nameAr}`, 'street', 12, winding(p(a - 0.62), p(a + 0.62), r * 0.08, r * 0.7, k)));
  }
});

// --- spatial index -----------------------------------------------------------
const CELL = 128;
const REACH = 70;
interface Seg {
  road: EgyptRoad;
  i: number;
}
const grid = new Map<number, Seg[]>();
const key = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);
for (const road of ROADS) {
  for (let i = 0; i < road.pts.length - 1; i++) {
    const [ax, az] = road.pts[i];
    const [bx, bz] = road.pts[i + 1];
    const pad = road.width / 2 + REACH;
    for (let cx = Math.floor((Math.min(ax, bx) - pad) / CELL); cx <= Math.floor((Math.max(ax, bx) + pad) / CELL); cx++) {
      for (let cz = Math.floor((Math.min(az, bz) - pad) / CELL); cz <= Math.floor((Math.max(az, bz) + pad) / CELL); cz++) {
        const k = key(cx, cz);
        const list = grid.get(k);
        if (list) list.push({ road, i });
        else grid.set(k, [{ road, i }]);
      }
    }
  }
}
const segsAt = (x: number, z: number): Seg[] => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || [];

function project(x: number, z: number, road: EgyptRoad, i: number): { d: number; s: number } {
  const [ax, az] = road.pts[i];
  const [bx, bz] = road.pts[i + 1];
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return { d: Math.hypot(x - ax - dx * t, z - az - dz * t), s: road.cum[i] + (road.cum[i + 1] - road.cum[i]) * t };
}

/** Metres from the asphalt edge (0 on the road, capped at 70 when nothing is near). */
export function getMinRoadDistance(x: number, z: number): { dist: number } {
  let best = REACH;
  for (const { road, i } of segsAt(x, z)) best = Math.min(best, Math.max(0, project(x, z, road, i).d - road.width / 2));
  return { dist: best };
}

export function getRoadSurfaceY(x: number, z: number): number {
  const { dist } = getMinRoadDistance(x, z);
  return dist <= 0 ? 0.12 : dist < 4 ? 0.08 : 0;
}

export function getRoadElevationAt(_x: number, _z: number, _curY = 0): number {
  return 0;
}

export function roadsNear(x: number, z: number): EgyptRoad[] {
  return [...new Set(segsAt(x, z).map((s) => s.road))];
}

/** Position and unit direction at distance s along a road. */
export function pointAt(road: EgyptRoad, s: number): { x: number; z: number; tx: number; tz: number } {
  const v = Math.max(0, Math.min(road.length, s));
  let lo = 0;
  let hi = road.cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (road.cum[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  const [ax, az] = road.pts[lo];
  const [bx, bz] = road.pts[lo + 1];
  const seg = road.cum[lo + 1] - road.cum[lo] || 1;
  const t = (v - road.cum[lo]) / seg;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / seg, tz: (bz - az) / seg };
}

/** Nearest place on any road, with the car heading that follows it. */
export function snapToRoad(x: number, z: number): { x: number; z: number; heading: number; road: EgyptRoad; s: number } {
  let best = { d: Infinity, s: 0, road: ROADS[0] };
  for (const road of ROADS) {
    for (let i = 0; i < road.pts.length - 1; i++) {
      const p = project(x, z, road, i);
      if (p.d < best.d) best = { d: p.d, s: p.s, road };
    }
  }
  const p = pointAt(best.road, best.s);
  return { x: p.x, z: p.z, heading: Math.atan2(-p.tx, -p.tz), road: best.road, s: best.s };
}

export function getLocationLabelAr(x: number, z: number, _y = 0): string {
  const hit = segsAt(x, z).find(({ road, i }) => project(x, z, road, i).d <= road.width / 2);
  let city = CITIES[0];
  let best = Infinity;
  for (const c of CITIES) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < best) {
      best = d;
      city = c;
    }
  }
  if (hit) return hit.road.kind === 'highway' ? hit.road.nameAr : `${hit.road.nameAr}`;
  return best < city.r + 200 ? city.nameAr : 'صحراء مصر';
}
