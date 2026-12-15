import * as THREE from 'three';
import { makeCanvasTex } from './textures';
import {
  EGYPT_GOVERNORATES,
  EGYPT_ROADS,
  getEgyptTerrainHeight,
  getMinRoadDistance,
  isWaterAt,
  STREET_RACE_END_Z,
  STREET_RACE_START_Z,
  STREET_RACE_X,
} from './egyptData';

interface Ctx {
  rand: () => number;
  anisotropy: number;
  lightweight: boolean;
  track: <T extends { dispose: () => void }>(d: T) => T;
  merge: (items: [THREE.BufferGeometry, THREE.Matrix4][]) => THREE.BufferGeometry;
  addToSector: (x: number, z: number, obj: THREE.Object3D) => void;
  addWall: (x: number, z: number, halfAlong: number, halfThick: number, heading: number, h: number) => void;
  reserve: (x: number, z: number, r: number) => void;
  sectorOf: (x: number, z: number) => number;
}

type Items = [THREE.BufferGeometry, THREE.Matrix4][];
type G = CanvasRenderingContext2D;

const BAY = 3.6;
const FLOOR = 3.5;
const GROUND = 4.4;

/** Deterministic grain so the facades look like weathered stone, not flat paint. */
function grain(g: G, w: number, h: number, seed: number) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(60,40,20,0.10)' : 'rgba(255,245,220,0.10)';
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = 'rgba(70,50,30,0.06)';
    g.fillRect(r() * w, r() * h * 0.6, 2 + r() * 5, 20 + r() * 70);
  }
}

function arch(g: G, x: number, y: number, w: number, h: number, pointed: boolean) {
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + w / 2);
  if (pointed) {
    g.quadraticCurveTo(x, y + w * 0.12, x + w / 2, y);
    g.quadraticCurveTo(x + w, y + w * 0.12, x + w, y + w / 2);
  } else {
    g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  }
  g.lineTo(x + w, y + h);
  g.closePath();
}

interface Style {
  wall: string;
  stripe?: string;
  trim: string;
  shutter: string;
  pointed: boolean;
  arched: boolean;
  seed: number;
}

const STYLES: Style[] = [
  { wall: '#f0cf8e', trim: '#fff1cc', shutter: '#1d7a4f', pointed: false, arched: true, seed: 11 }, // Khedival
  { wall: '#e69f4c', trim: '#fae0a8', shutter: '#6e3d19', pointed: false, arched: false, seed: 23 }, // downtown ochre
  { wall: '#f2d9a2', stripe: '#c94524', trim: '#f0d8a1', shutter: '#5c3317', pointed: true, arched: true, seed: 37 }, // Mamluk ablaq
  { wall: '#f7ead2', trim: '#d6ba82', shutter: '#2e7d96', pointed: false, arched: true, seed: 53 }, // belle époque
  { wall: '#db7648', trim: '#fbe4c0', shutter: '#19698f', pointed: false, arched: false, seed: 71 },
];

/** شقة واحدة (فتحة × دور) بحجم 256. variant يغيّر حالة الشباك وما حوله. */
function flat(g: G, st: Style, variant: number) {
  const w = 256;
  const h = 256;
  g.fillStyle = st.wall;
  g.fillRect(0, 0, w, h);
  for (let row = 0; row < 8; row++) {
    const y = (row * h) / 8;
    if (st.stripe && row % 2) {
      g.fillStyle = st.stripe;
      g.fillRect(0, y, w, h / 8);
    }
    g.fillStyle = 'rgba(80,55,30,0.18)';
    g.fillRect(0, y, w, 2);
    g.fillStyle = 'rgba(255,246,222,0.14)';
    g.fillRect(0, y + 2, w, 1);
    for (let x = (row % 2) * 32; x < w; x += 64) {
      g.fillStyle = 'rgba(80,55,30,0.16)';
      g.fillRect(x, y, 2, h / 8);
    }
  }
  grain(g, w, h, st.seed + variant * 7);
  // كرنيشة الدور
  g.fillStyle = st.trim;
  g.fillRect(0, h - 14, w, 9);
  g.fillStyle = 'rgba(45,28,12,0.42)';
  g.fillRect(0, h - 5, w, 5);

  const x = 66;
  const ww = 124;
  const y = 38;
  const hh = 176;
  const shape = (pad: number) => {
    if (st.arched) arch(g, x - pad, y - pad, ww + pad * 2, hh + pad, st.pointed);
    else {
      g.beginPath();
      g.rect(x - pad, y - pad, ww + pad * 2, hh + pad);
    }
  };
  // ظل تحت البرواز ثم البرواز الحجري
  g.fillStyle = 'rgba(50,30,12,0.35)';
  g.save();
  g.translate(4, 5);
  shape(13);
  g.fill();
  g.restore();
  g.fillStyle = st.trim;
  shape(13);
  g.fill();
  g.fillStyle = '#2b1d10';
  shape(3);
  g.fill();
  g.save();
  shape(-3);
  g.clip();
  const glass = g.createLinearGradient(x, y, x + ww, y + hh);
  glass.addColorStop(0, '#6d8aa0');
  glass.addColorStop(0.35, '#1c2935');
  glass.addColorStop(0.7, '#141c24');
  glass.addColorStop(1, '#3a4a58');
  g.fillStyle = glass;
  g.fillRect(x, y, ww, hh);
  if (variant === 2) {
    // ستارة مزاحة
    g.fillStyle = '#e8dcc4';
    g.fillRect(x, y, ww * 0.34, hh);
    g.fillStyle = 'rgba(90,70,40,0.25)';
    for (let k = x + 8; k < x + ww * 0.34; k += 11) g.fillRect(k, y, 3, hh);
  }
  g.fillStyle = st.trim;
  g.fillRect(x + ww / 2 - 2, y, 4, hh);
  g.fillRect(x, y + hh * 0.34, ww, 4);
  // الشيش: مقفول / موارب / مفتوح
  const leaf = variant === 1 ? ww / 2 - 1 : variant === 3 ? ww * 0.3 : ww * 0.22;
  for (const sx of [x, x + ww - leaf]) {
    g.fillStyle = st.shutter;
    g.fillRect(sx, y, leaf, hh);
    for (let ly = y + 8; ly < y + hh - 4; ly += 9) {
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fillRect(sx + 4, ly, leaf - 8, 3);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(sx + 4, ly + 3, leaf - 8, 1.5);
    }
    g.strokeStyle = 'rgba(20,10,4,0.6)';
    g.lineWidth = 2;
    g.strokeRect(sx + 1, y + 1, leaf - 2, hh - 2);
  }
  g.restore();

  // مفتاح العقد والجلسة وظلها وآثار المطر تحتها
  g.fillStyle = st.trim;
  g.fillRect(120, y - 24, 16, 22);
  g.fillRect(x - 18, y + hh, ww + 36, 11);
  g.fillStyle = 'rgba(45,28,12,0.4)';
  g.fillRect(x - 14, y + hh + 11, ww + 28, 7);
  const drip = g.createLinearGradient(0, y + hh + 16, 0, h - 14);
  drip.addColorStop(0, 'rgba(70,48,28,0.3)');
  drip.addColorStop(1, 'rgba(70,48,28,0)');
  g.fillStyle = drip;
  g.fillRect(x - 10, y + hh + 16, 9, 26);
  g.fillRect(x + ww + 2, y + hh + 16, 7, 22);

  if (variant === 3) {
    // تكييف
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(202, 176, 46, 34);
    g.fillStyle = '#e6e3da';
    g.fillRect(198, 170, 46, 34);
    g.fillStyle = '#77756f';
    for (let k = 176; k < 200; k += 5) g.fillRect(202, k, 30, 2);
  }
}

function facadeTexture(st: Style, anisotropy: number) {
  const tex = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.save();
      g.scale(w / 512, h / 512);
      [0, 1, 2, 3].forEach((v) => {
        g.save();
        g.translate((v % 2) * 256, Math.floor(v / 2) * 256);
        g.beginPath();
        g.rect(0, 0, 256, 256);
        g.clip();
        flat(g, st, v);
        g.restore();
      });
      g.restore();
    },
    { repeatX: 0.5, repeatY: 0.5, anisotropy }
  );
  return tex;
}

const SHOP_SIGNS = ['بقالة الأمانة', 'عطارة البركة', 'فول وطعمية', 'مكوجي النصر'];

function groundTexture(anisotropy: number) {
  return makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      g.save();
      g.scale(w / 1024, h / 256);
      g.fillStyle = '#b39a72';
      g.fillRect(0, 0, 1024, 256);
      for (let row = 0; row < 6; row++) {
        const y = (row * 256) / 6;
        g.fillStyle = 'rgba(70,48,25,0.3)';
        g.fillRect(0, y, 1024, 3);
        for (let x = (row % 2) * 40; x < 1024; x += 80) g.fillRect(x, y, 3, 256 / 6);
      }
      grain(g, 1024, 256, 91);
      for (let bay = 0; bay < 4; bay++) {
        const o = bay * 256;
        if (bay % 2 === 0) {
          // بوابة خشب بعقد
          g.fillStyle = '#e2cfa6';
          arch(g, o + 40, 24, 176, 232, false);
          g.fill();
          g.fillStyle = bay ? '#2f4f3a' : '#4a2f1b';
          arch(g, o + 56, 42, 144, 214, false);
          g.fill();
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.fillRect(o + 126, 80, 4, 176);
          for (const px of [72, 140]) {
            g.strokeStyle = 'rgba(255,225,180,0.28)';
            g.lineWidth = 3;
            g.strokeRect(o + px, 128, 44, 46);
            g.strokeRect(o + px, 188, 44, 52);
          }
          g.fillStyle = '#d9a441';
          g.fillRect(o + 116, 176, 6, 16);
          g.fillRect(o + 134, 176, 6, 16);
        } else {
          // محل بيافطة عربي وتندة
          g.fillStyle = '#1b2328';
          g.fillRect(o + 24, 76, 208, 180);
          g.fillStyle = '#e9b96a';
          g.fillRect(o + 34, 122, 188, 96);
          g.fillStyle = 'rgba(60,30,10,0.55)';
          for (let sy = 150; sy < 218; sy += 30) {
            g.fillRect(o + 34, sy, 188, 5);
            for (let sx = 42; sx < 214; sx += 22) g.fillRect(o + sx, sy - 18, 14, 18);
          }
          for (let ax = 0; ax < 208; ax += 26) {
            g.fillStyle = ax % 52 ? '#f4ead2' : bay === 1 ? '#a8321f' : '#1d6a4a';
            g.fillRect(o + 24 + ax, 82, 26, 36);
          }
          g.fillStyle = bay === 1 ? '#0f4a38' : '#7a1f16';
          g.fillRect(o + 20, 22, 216, 52);
          g.strokeStyle = '#f3d27a';
          g.lineWidth = 3;
          g.strokeRect(o + 24, 26, 208, 44);
          g.fillStyle = '#fff4d6';
          g.font = 'bold 30px sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(SHOP_SIGNS[(bay + 1) % SHOP_SIGNS.length], o + 128, 50);
        }
      }
      g.fillStyle = 'rgba(30,20,10,0.35)';
      g.fillRect(0, 243, 1024, 13);
      g.restore();
    },
    { repeatX: 0.25, repeatY: 1, anisotropy }
  );
}

/** Wrought-iron / turned-wood lattice with real see-through gaps. */
function latticeTexture(color: string, dense: boolean) {
  return makeCanvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = color;
    g.lineWidth = dense ? 6 : 5;
    const step = dense ? 16 : 22;
    for (let k = -h; k < w + h; k += step) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k + h, h);
      if (dense) {
        g.moveTo(k, 0);
        g.lineTo(k - h, h);
      }
      g.stroke();
    }
    if (!dense) for (let x = 4; x < w; x += step) g.strokeRect(x, 0, 1, h);
    g.fillStyle = color;
    g.fillRect(0, 0, w, 12);
    g.fillRect(0, h - 10, w, 10);
    g.fillRect(0, 0, 6, h);
    g.fillRect(w - 6, 0, 6, h);
  });
}

/** Box whose texture repeats once per bay and once per floor. */
function wallBox(w: number, h: number, d: number, floorH: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < 24; i++) {
    const face = i >> 2;
    const flat = face === 2 || face === 3;
    const ru = flat ? 0.04 : Math.max(1, Math.round((face < 2 ? d : w) / BAY));
    const rv = flat ? 0.04 : Math.max(1, Math.round(h / floorH));
    uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
  }
  return g;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

interface Lot {
  x: number;
  z: number;
  ux: number;
  uz: number;
  hw: number;
  hd: number;
}

/** Separating-axis overlap test for two street-aligned footprints. */
function overlaps(a: Lot, b: Lot) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [x, z] of [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]]) {
    const ra = a.hw * Math.abs(a.ux * x + a.uz * z) + a.hd * Math.abs(-a.uz * x + a.ux * z);
    const rb = b.hw * Math.abs(b.ux * x + b.uz * z) + b.hd * Math.abs(-b.uz * x + b.ux * z);
    if (Math.abs(dx * x + dz * z) > ra + rb) return false;
  }
  return true;
}

/**
 * Lines the city roads with continuous rows of old Egyptian architecture.
 * Returns the materials that glow at night.
 */
export function buildHeritageCities(
  ctx: Ctx,
  taken: { x: number; z: number; r: number }[],
  keepClear: [number, number, number][]
): THREE.MeshStandardMaterial[] {
  const { rand, track, merge } = ctx;
  const std = (p: THREE.MeshStandardMaterialParameters) =>
    track(new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.03, ...p }));

  const facades = STYLES.map((s) => std({ map: track(facadeTexture(s, ctx.anisotropy)) }));
  const ground = std({ map: track(groundTexture(ctx.anisotropy)) });
  const stone = std({ color: 0xf7e0af });
  const dome = std({ color: 0x1b8f6e, roughness: 0.42, metalness: 0.35 });
  const gold = std({ color: 0xf5c527, roughness: 0.28, metalness: 0.85 });
  const iron = std({ map: track(latticeTexture('#23252a', false)), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 });
  const wood = std({ map: track(latticeTexture('#6b4224', true)), alphaTest: 0.5, side: THREE.DoubleSide });
  const inside = std({ color: 0x1b1410 });
  const awnings = [std({ color: 0xc93224 }), std({ color: 0x168556 }), std({ color: 0x1868b0 })];
  const dishMat = std({ color: 0xe9e9e4, roughness: 0.45, side: THREE.DoubleSide });
  const tankMat = std({ color: 0x2b5f8a, roughness: 0.55 });
  const lantern = std({ color: 0xffdf9e, emissive: 0xffb04f, emissiveIntensity: 0.15 });

  const sectors = new Map<number, { x: number; z: number; bins: Map<THREE.Material, Items> }>();
  const lots = new Map<string, Lot[]>();
  const CELL = 60;

  const fits = (lot: Lot) => {
    const { x, z, ux, uz, hw, hd } = lot;
    for (const a of [-1, 0, 1]) {
      for (const b of [-1, 0, 1]) {
        const px = x + ux * hw * a - uz * hd * b;
        const pz = z + uz * hw * a + ux * hd * b;
        if (getMinRoadDistance(px, pz).dist < 4.6 || isWaterAt(px, pz) || getEgyptTerrainHeight(px, pz) > 0.6) return false;
      }
    }
    const reach = Math.hypot(hw, hd);
    if (Math.hypot(x + 1540, z + 20) < 840 + reach) return false; // Giza plateau
    if (Math.abs(x - STREET_RACE_X) < 34 + reach && z > STREET_RACE_END_Z - 60 && z < STREET_RACE_START_Z + 60) return false;
    for (const [kx, kz, kr] of keepClear) if (Math.hypot(x - kx, z - kz) < kr + reach) return false;
    for (const p of taken) {
      const dx = p.x - x;
      const dz = p.z - z;
      const r = p.r <= 3.5 ? 0.6 : p.r;
      if (Math.abs(dx) > r + reach || Math.abs(dz) > r + reach) continue;
      const along = Math.max(0, Math.abs(dx * ux + dz * uz) - hw);
      const across = Math.max(0, Math.abs(-dx * uz + dz * ux) - hd);
      if (Math.hypot(along, across) < r) return false;
    }
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const o of lots.get(`${cx + i},${cz + j}`) ?? []) if (overlaps(lot, o)) return false;
      }
    }
    return true;
  };

  /** Draws one building. Local +z is the street front. */
  const build = (lot: Lot, frontX: number, frontZ: number, floors: number, style: number, mosque: boolean, detail: boolean) => {
    const w = lot.hw * 2 - 0.3;
    const d = lot.hd * 2;
    const sec = ctx.sectorOf(lot.x, lot.z);
    let s = sectors.get(sec);
    if (!s) sectors.set(sec, (s = { x: lot.x, z: lot.z, bins: new Map() }));
    const bins = s.bins;
    const base = new THREE.Matrix4().compose(
      new THREE.Vector3(lot.x, 0, lot.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(frontX, frontZ)),
      new THREE.Vector3(1, 1, 1)
    );
    const put = (m: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0) => {
      let list = bins.get(m);
      if (!list) bins.set(m, (list = []));
      const local = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0)).setPosition(x, y, z);
      list.push([g, new THREE.Matrix4().multiplyMatrices(base, local)]);
    };

    const face = facades[mosque ? 2 : style];
    const upper = (mosque ? 2 : floors) * FLOOR;
    const top = GROUND + upper;
    put(ground, wallBox(w, GROUND, d, GROUND), 0, GROUND / 2, 0);
    put(face, wallBox(w, upper, d, FLOOR), 0, GROUND + upper / 2, 0);
    put(stone, box(w + 0.7, 0.35, d + 0.7), 0, GROUND + 0.1, 0);
    put(stone, box(w + 1.0, 0.45, d + 1.0), 0, top + 0.1, 0);
    put(stone, box(w + 0.5, 0.3, d + 0.5), 0, top - 0.3, 0);
    const front = d / 2;
    const bays = Math.max(1, Math.round(w / BAY));
    const bayW = w / bays;

    if (mosque) {
      for (let i = 0; i < w / 1.6 - 0.5; i++) put(stone, new THREE.ConeGeometry(0.55, 1.2, 4), -w / 2 + 0.8 + i * 1.6, top + 0.9, front);
      const r = Math.min(w, d) * 0.28;
      put(stone, new THREE.CylinderGeometry(r, r, 2.6, 20), 0, top + 1.3, 0);
      put(dome, new THREE.SphereGeometry(r, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, top + 2.6, 0);
      put(gold, new THREE.ConeGeometry(0.2, 2.4, 8), 0, top + 3.8 + r, 0);
      // Tiered Mamluk minaret
      const mx = w / 2 - 1.5;
      const mz = front - 1.5;
      put(stone, box(2.8, top + 6, 2.8), mx, (top + 6) / 2, mz);
      put(stone, new THREE.CylinderGeometry(2.3, 1.5, 1, 8), mx, top + 6.5, mz);
      put(face, new THREE.CylinderGeometry(1.15, 1.3, 9, 8), mx, top + 11.5, mz);
      put(stone, new THREE.CylinderGeometry(1.9, 1.15, 0.9, 8), mx, top + 16.4, mz);
      put(stone, new THREE.CylinderGeometry(0.7, 0.8, 4.5, 8), mx, top + 19, mz);
      put(dome, new THREE.SphereGeometry(0.95, 12, 8), mx, top + 21.9, mz);
      put(gold, new THREE.ConeGeometry(0.14, 1.8, 6), mx, top + 23.5, mz);
      for (const y of [top + 7.3, top + 17.2]) put(lantern, new THREE.TorusGeometry(1.75, 0.12, 5, 16), mx, y, mz, Math.PI / 2);
      return;
    }

    // Rooftop: parapet, crenellations or a corner cupola
    put(stone, box(w, 0.9, 0.3), 0, top + 0.75, front - 0.2);
    put(stone, box(w, 0.9, 0.3), 0, top + 0.75, -front + 0.2);
    for (const sx of [-1, 1]) put(stone, box(0.3, 0.9, d), sx * (w / 2 - 0.2), top + 0.75, 0);
    if (style === 2) {
      for (let i = 0; i < bays * 2; i++) put(stone, new THREE.ConeGeometry(0.5, 1, 4), -w / 2 + (i + 0.5) * (bayW / 2), top + 1.6, front - 0.2);
    } else {
      for (let i = 0; i <= bays; i++) put(stone, box(0.5, 1.3, 0.5), -w / 2 + i * bayW * 0.98 + 0.1, top + 0.95, front - 0.2);
    }
    if (rand() < 0.16) {
      const cx = (rand() < 0.5 ? -1 : 1) * (w / 2 - 2.2);
      put(stone, new THREE.CylinderGeometry(1.8, 1.8, 2.4, 12), cx, top + 1.5, front - 2.2);
      put(dome, new THREE.SphereGeometry(1.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), cx, top + 2.7, front - 2.2);
    }
    // سطح مصري: أطباق دش وخزان مياه
    const dishes = Math.floor(rand() * 3);
    for (let k = 0; k < dishes; k++) {
      const dx = (rand() - 0.5) * (w - 2);
      const dz = (rand() - 0.5) * (d - 3);
      put(stone, box(0.1, 1.1, 0.1), dx, top + 0.85, dz);
      put(dishMat, new THREE.SphereGeometry(0.75, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.3), dx, top + 1.9, dz, -2.1);
    }
    if (rand() < 0.45) put(tankMat, new THREE.CylinderGeometry(0.75, 0.75, 1.6, 10), (rand() - 0.5) * (w - 3), top + 1.1, -d / 4);
    if (!detail) return;

    for (let f = 0; f < floors; f++) {
      const y = GROUND + f * FLOOR;
      for (let i = 0; i < bays; i++) {
        const x = -w / 2 + (i + 0.5) * bayW;
        if (style === 2 && f === 1 && i % 2 === 0) {
          // Mashrabiya: projecting turned-wood oriel on stone corbels
          const bw = bayW * 0.82;
          put(inside, box(bw - 0.2, 2.5, 0.5), x, y + 1.6, front + 0.25);
          put(wood, new THREE.PlaneGeometry(bw, 2.7), x, y + 1.65, front + 0.82);
          for (const sx of [-1, 1]) put(wood, new THREE.PlaneGeometry(0.8, 2.7), x + (sx * bw) / 2, y + 1.65, front + 0.42, 0, Math.PI / 2);
          put(stone, box(bw + 0.25, 0.22, 1), x, y + 0.2, front + 0.45);
          put(stone, box(bw + 0.25, 0.22, 1), x, y + 3.1, front + 0.45);
          put(stone, box(0.35, 0.6, 0.6), x, y - 0.15, front + 0.25);
        } else if (style !== 2 && f < 3 && (i + f + style) % 2 === 0) {
          const bw = bayW * 0.9;
          put(stone, box(bw, 0.18, 1.1), x, y + 0.35, front + 0.55);
          put(iron, new THREE.PlaneGeometry(bw, 1), x, y + 0.94, front + 1.08);
          if (rand() < 0.3) {
            // غسيل منشور على البلكونة
            for (let k = 0; k < 3; k++) {
              put(awnings[Math.floor(rand() * 3)], box(bw * 0.22, 0.55 + rand() * 0.35, 0.05), x + (k - 1) * bw * 0.28, y + 0.85, front + 1.16);
            }
          }
          for (const sx of [-1, 1]) {
            put(iron, new THREE.PlaneGeometry(1.05, 1), x + (sx * bw) / 2, y + 0.94, front + 0.55, 0, Math.PI / 2);
            put(stone, box(0.22, 0.45, 0.7), x + sx * bw * 0.36, y + 0.05, front + 0.3);
          }
        }
      }
    }
    // Pilasters framing the facade, shop awnings and doorway lanterns
    for (const sx of [-1, 1]) put(stone, box(0.45, top, 0.3), sx * (w / 2 - 0.22), top / 2, front + 0.08);
    for (let i = 0; i < bays; i++) {
      const x = -w / 2 + (i + 0.5) * bayW;
      if (rand() < 0.35) put(awnings[Math.floor(rand() * 3)], box(bayW * 0.85, 0.1, 1.5), x, GROUND - 0.75, front + 0.65, 0.32);
      else if (rand() < 0.3) put(lantern, box(0.3, 0.55, 0.3), x + bayW * 0.45, 3, front + 0.35);
    }
  };

  let mosqueCount = 0;
  for (const gov of EGYPT_GOVERNORATES) {
    const capital = gov.hubKind === 'capital';
    const budget = Math.round((ctx.lightweight ? 34 : 54) * (capital ? 1.5 : 1));
    let placed = 0;
    const style0 = Math.floor(rand() * STYLES.length);

    // Front rows facing the street first, then a second row behind them
    for (const row of [0, 1, 2]) {
      for (const r of EGYPT_ROADS) {
        if (placed >= budget) break;
        const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1) || 1;
        const ux = (r.x2 - r.x1) / len;
        const uz = (r.z2 - r.z1) / len;
        const mid = (gov.x - r.x1) * ux + (gov.z - r.z1) * uz;
        const off = Math.abs((gov.x - r.x1) * uz - (gov.z - r.z1) * ux);
        const reach = gov.radius * 1.15;
        if (off > reach) continue;
        const chord = Math.sqrt(reach * reach - off * off);
        const from = Math.max(6, mid - chord);
        const to = Math.min(len - 6, mid + chord);
        for (const side of [-1, 1]) {
          let s = from + rand() * 6;
          while (s < to && placed < budget) {
            const w = 12 + rand() * 7;
            const d = 11 + rand() * 3;
            const dist = r.width * 0.5 + 6 + row * 18 + d / 2;
            const x = r.x1 + ux * (s + w / 2) + uz * side * dist;
            const z = r.z1 + uz * (s + w / 2) - ux * side * dist;
            const lot: Lot = { x, z, ux, uz, hw: w / 2, hd: d / 2 };
            if (!fits(lot)) {
              s += 5;
              continue;
            }
            const mosque = row === 0 && w > 15 && ++mosqueCount % 9 === 0;
            const floors = 2 + Math.floor(rand() * (capital ? 4 : 3));
            const style = rand() < 0.55 ? style0 : Math.floor(rand() * STYLES.length);
            const detailedFacade = row === 0 || (row === 1 && rand() < (capital ? 0.42 : 0.28));
            build(lot, -uz * side, ux * side, floors, style, mosque, detailedFacade);
            const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
            let cell = lots.get(key);
            if (!cell) lots.set(key, (cell = []));
            cell.push(lot);
            ctx.addWall(x, z, w / 2, d / 2, Math.atan2(-ux, -uz), GROUND + floors * FLOOR);
            placed++;
            s += w + (rand() < 0.14 ? 8 : 0.35);
          }
        }
      }
    }
  }

  // Reserve afterwards so the lot tests above stay street-aligned
  lots.forEach((cell) => cell.forEach((l) => ctx.reserve(l.x, l.z, Math.min(l.hw, l.hd) + 1.5)));

  sectors.forEach((s) => {
    s.bins.forEach((items, mat) => {
      const mesh = new THREE.Mesh(track(merge(items)), mat);
      mesh.receiveShadow = false;
      mesh.castShadow = false;
      ctx.addToSector(s.x, s.z, mesh);
    });
  });

  return [lantern];
}
