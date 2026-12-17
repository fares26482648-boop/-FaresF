/** Egypt-wide road network: curvy highways, mountain switchbacks, and dense winding streets inside every governorate. No three.js. */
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
  /** Radius of the city's outer ring street, 0 when it shares a neighbour's streets. */
  r: number;
}

function makeRoad(id: string, nameAr: string, kind: RoadKind, width: number, pts: [number, number][]): EgyptRoad {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { id, nameAr, kind, width, pts, cum, length: cum[cum.length - 1] };
}

/** A winding line from a to b with multi-harmonic S-bends. Both ends stay fixed so junctions connect cleanly. */
function winding(a: [number, number], b: [number, number], amp: number, waveLen: number, phase: number): [number, number][] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const steps = Math.max(4, Math.ceil(len / 18));
  const waves = Math.max(1, Math.round((len / Math.max(120, waveLen)) * 2) / 2);
  const ramp = Math.min(180, len * 0.22);
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const edge = Math.min(1, (t * len) / ramp, ((1 - t) * len) / ramp);
    const env = edge * edge * (3 - 2 * edge);
    // Multi-harmonic curve so corners vary in radius and tightness.
    const off =
      amp *
      env *
      (0.58 * Math.sin(Math.PI * 2 * waves * t + phase) +
        0.28 * Math.sin(Math.PI * 2 * waves * 2.1 * t + phase * 1.9) +
        0.14 * Math.cos(Math.PI * 2 * waves * 3.4 * t + phase * 0.7));
    out.push([a[0] + dx * t - (dz / len) * off, a[1] + dz * t + (dx / len) * off]);
  }
  return out;
}

export const CITIES: EgyptCity[] = EGYPT_GOVERNORATES.map((g) => {
  const [x, z] = toWorld(g.x, g.z);
  return { id: g.id, nameAr: g.cityAr, hubKind: g.hubKind, x, z, r: 0 };
});

export const ROADS: EgyptRoad[] = [];

// 1. Intercity highways & regional routes with pronounced curves and S-turns.
EGYPT_ROADS.filter((r) => !r.id.startsWith('grid_')).forEach((r, i) => {
  const a = toWorld(r.x1, r.z1);
  const b = toWorld(r.x2, r.z2);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Keep only Qasr El Aini downtown spawn stretch straight so the car spawns aligned.
  const straight = r.id === 'cairo_downtown_ns_w';
  const isDesertOrCoast = r.kind === 'desert' || r.kind === 'coastal';
  const isUrban = r.kind === 'urban' || r.id.startsWith('ring_');
  const amp = straight
    ? 0
    : isUrban
      ? Math.min(72, len * 0.055)
      : isDesertOrCoast
        ? Math.min(290, len * 0.115)
        : Math.min(185, len * 0.082);
  const waveLen = isUrban ? 420 : isDesertOrCoast ? 560 : 680;
  ROADS.push(
    makeRoad(
      r.id,
      r.nameAr,
      'highway',
      Math.max(16, Math.min(34, r.width * 0.75)),
      winding(a, b, amp, waveLen, i * 1.73)
    )
  );
});

// 2. Extra scenic curvy loops & mountain switchbacks across Egypt.
const EXTRA_SCENIC_ROUTES: {
  id: string;
  nameAr: string;
  width: number;
  amp: number;
  waveLen: number;
  from: [number, number];
  to: [number, number];
}[] = [
  { id: 'sinai_switchbacks', nameAr: 'منعطفات جبال سانت كاترين', width: 22, amp: 240, waveLen: 360, from: [3050, -1500], to: [3500, -750] },
  { id: 'dahab_nuweiba_bends', nameAr: 'منعطفات خليج العقبة (دهب - نويبع)', width: 22, amp: 210, waveLen: 380, from: [3420, -1280], to: [3300, -2000] },
  { id: 'gouna_safaga_curves', nameAr: 'منعطفات الجونة - الغردقة الساحلية', width: 24, amp: 190, waveLen: 420, from: [2455, 380], to: [2660, 1000] },
  { id: 'fayoum_qarun_loop', nameAr: 'طريق بحيرة قارون ووادي الريان المتعرج', width: 22, amp: 220, waveLen: 440, from: [-750, -250], to: [-1150, -1350] },
  { id: 'pyramids_saqqara_curve', nameAr: 'طريق سقارة والأهرامات السياحي', width: 22, amp: 145, waveLen: 340, from: [-460, -920], to: [-750, -250] },
  { id: 'delta_tanta_zagazig', nameAr: 'طريق وسط الدلتا المتعرج (طنطا - الزقازيق)', width: 22, amp: 150, waveLen: 420, from: [160, -2380], to: [960, -2000] },
  { id: 'delta_mansoura_portsaid', nameAr: 'طريق المنصورة - بورسعيد الزراعي', width: 22, amp: 170, waveLen: 460, from: [620, -2800], to: [1580, -3500] },
  { id: 'upper_west_bank', nameAr: 'طريق البر الغربي المتعرج (سوهاج - الأقصر)', width: 22, amp: 210, waveLen: 480, from: [160, 1840], to: [320, 3160] },
  { id: 'aswan_corniche_bends', nameAr: 'منعطفات كورنيش النيل بأسوان', width: 22, amp: 175, waveLen: 390, from: [270, 3720], to: [240, 4240] },
  { id: 'alamein_siwa_bends', nameAr: 'منعطفات الصحراء الغربية (العلمين - سيوة)', width: 24, amp: 280, waveLen: 540, from: [-2500, -3530], to: [-4040, -2120] },
];

EXTRA_SCENIC_ROUTES.forEach((sc, i) => {
  const a = toWorld(sc.from[0], sc.from[1]);
  const b = toWorld(sc.to[0], sc.to[1]);
  ROADS.push(makeRoad(sc.id, sc.nameAr, 'highway', sc.width, winding(a, b, sc.amp, sc.waveLen, 4.1 + i * 1.3)));
});

// 3. Dense city street networks with wavy rings, curved boulevards, and corner chicanes.
CITIES.forEach((c, i) => {
  let nearest = Infinity;
  for (let k = 0; k < i; k++) {
    if (CITIES[k].r > 0) nearest = Math.min(nearest, Math.hypot(c.x - CITIES[k].x, c.z - CITIES[k].z) - CITIES[k].r);
  }
  const big = c.id === 'cairo' || c.id === 'giza' || c.id === 'alexandria' || c.id === 'new_capital';
  const r = Math.min(big ? 680 : 450, nearest * 0.82);
  if (r < 115) return;
  c.r = r;
  const phase = i * 0.9;

  const ring = (scale: number, id: string, name: string, width: number, wobble = 0.14) => {
    const n = Math.max(48, Math.ceil((Math.PI * 2 * r * scale) / 18));
    const pts: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr =
        r *
        scale *
        (1 +
          wobble * Math.sin(3 * a + phase) +
          wobble * 0.58 * Math.sin(5 * a + phase * 2) +
          wobble * 0.34 * Math.cos(7 * a - phase));
      pts.push([c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr]);
    }
    ROADS.push(makeRoad(`${c.id}_${id}`, `${name} — ${c.nameAr}`, 'street', width, pts));
  };

  ring(1, 'ring', 'الطريق الدائري', 18, 0.14);
  if (r >= 220) ring(0.66, 'mid', 'شارع الحي الرئيسي', 15, 0.12);
  if (r >= 290) ring(0.36, 'inner', 'ميدان وسط البلد', 13.5, 0.1);

  const spokeCount = r >= 250 ? 6 : 4;
  for (let k = 0; k < spokeCount; k++) {
    const a = phase + (k * Math.PI * 2) / spokeCount;
    const end: [number, number] = [c.x + Math.cos(a) * r * 1.06, c.z + Math.sin(a) * r * 1.06];
    ROADS.push(
      makeRoad(
        `${c.id}_av${k}`,
        `شارع رئيسي — ${c.nameAr}`,
        'avenue',
        16.5,
        winding([c.x, c.z], end, r * 0.11, r * 0.55, k * 1.2)
      )
    );
  }

  const crossCount = r >= 250 ? 6 : 4;
  for (let k = 0; k < crossCount; k++) {
    const a = phase + Math.PI / crossCount + (k * Math.PI * 2) / crossCount;
    const p = (ang: number, radScale: number): [number, number] => [
      c.x + Math.cos(ang) * r * radScale,
      c.z + Math.sin(ang) * r * radScale,
    ];
    ROADS.push(
      makeRoad(
        `${c.id}_x${k}`,
        `شارع فرعي — ${c.nameAr}`,
        'street',
        12,
        winding(p(a - 0.58, 0.92), p(a + 0.58, 0.78), r * 0.12, r * 0.48, k * 1.7)
      )
    );
  }

  // Additional tight corner connectors / drift loops on larger hubs
  if (r >= 280) {
    for (let k = 0; k < 4; k++) {
      const a = phase + (k * Math.PI) / 2;
      const p1: [number, number] = [c.x + Math.cos(a) * r * 0.42, c.z + Math.sin(a) * r * 0.42];
      const p2: [number, number] = [c.x + Math.cos(a + 0.78) * r * 0.96, c.z + Math.sin(a + 0.78) * r * 0.96];
      ROADS.push(
        makeRoad(
          `${c.id}_c${k}`,
          `منعطف الحي — ${c.nameAr}`,
          'street',
          11.5,
          winding(p1, p2, r * 0.11, r * 0.4, k + 0.6)
        )
      );
    }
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
