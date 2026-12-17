/**
 * Realistic Egyptian building textures backed by AI-generated architectural photos
 * with a fallback procedural canvas painter (plain canvas 2D, no three.js).
 * Atlas layout: the top eighth holds flat colour swatches for roof, balconies and tanks;
 * the rest is one complete facade with shops on the ground floor.
 */
import { FACADE_VARIANTS } from './egyptLayout';
import downtownPhotoUrl from '../assets/images/egypt_facade_downtown_1797517468346.jpg';
import residentialPhotoUrl from '../assets/images/egypt_facade_residential_1797517468529.jpg';
import alexandriaPhotoUrl from '../assets/images/egypt_facade_alexandria_1797517469061.jpg';
import nubianPhotoUrl from '../assets/images/egypt_facade_nubian_1797517471862.jpg';
import capitalPhotoUrl from '../assets/images/egypt_facade_capital_1797517473792.jpg';
import islamicHaraPhotoUrl from '../assets/images/egypt_facade_islamic_hara_1797517470329.jpg';

export const SWATCH_BAND = 0.125;
export const SWATCHES = ['roof', 'slab', 'rail', 'tank', 'dish', 'wall', 'awning', 'wood'] as const;

export type FacadeStyle = (typeof FACADE_VARIANTS)[number]['style'];

const LOOK = {
  downtown: { wall: '#d8c6a0', trim: '#f0e4c8', frame: '#5a4632', shutter: '#6d7f5a', balcony: true },
  brick: { wall: '#a8553a', trim: '#b9b0a2', frame: '#3a302a', shutter: '#7a5a3a', balcony: true },
  ochre: { wall: '#c99a5b', trim: '#e8cfa0', frame: '#4b3a2a', shutter: '#4f6f6a', balcony: true },
  coast: { wall: '#eee9dd', trim: '#ffffff', frame: '#2c5f86', shutter: '#3b7ca8', balcony: true },
  nubian: { wall: '#e0a24a', trim: '#f4f0e4', frame: '#1f5f8b', shutter: '#2a8a78', balcony: false },
  glass: { wall: '#5d7688', trim: '#c9d2d8', frame: '#3f4a52', shutter: '#7fa7c0', balcony: false },
  sand: { wall: '#cdb286', trim: '#e2cfa8', frame: '#5b4128', shutter: '#8a6a45', balcony: false },
} as const;
export const lookOf = (v: number) => LOOK[FACADE_VARIANTS[v].style];

export const STYLE_PHOTO_URL: Record<FacadeStyle, string> = {
  downtown: downtownPhotoUrl,
  brick: residentialPhotoUrl,
  ochre: residentialPhotoUrl,
  coast: alexandriaPhotoUrl,
  nubian: nubianPhotoUrl,
  glass: capitalPhotoUrl,
  sand: islamicHaraPhotoUrl,
};

export const EGYPT_ARCHITECTURE_GALLERY: {
  id: FacadeStyle;
  titleAr: string;
  regionAr: string;
  imageUrl: string;
}[] = [
  { id: 'downtown', titleAr: 'عمارات وسط البلد الخديوية', regionAr: 'القاهرة', imageUrl: downtownPhotoUrl },
  { id: 'brick', titleAr: 'العمارات السكنية المصرية', regionAr: 'القاهرة والجيزة والدلتا', imageUrl: residentialPhotoUrl },
  { id: 'coast', titleAr: 'واجهات كورنيش الإسكندرية', regionAr: 'الإسكندرية والساحل', imageUrl: alexandriaPhotoUrl },
  { id: 'nubian', titleAr: 'البيوت النوبية والصعيدية', regionAr: 'أسوان والأقصر', imageUrl: nubianPhotoUrl },
  { id: 'glass', titleAr: 'أبراج العاصمة الإدارية', regionAr: 'العاصمة الجديدة والعلمين', imageUrl: capitalPhotoUrl },
  { id: 'sand', titleAr: 'حارات القاهرة التاريخية والمشربيات', regionAr: 'القاهرة القديمة والواحات', imageUrl: islamicHaraPhotoUrl },
];

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadFacadePhoto(style: FacadeStyle): Promise<HTMLImageElement | null> {
  const url = STYLE_PHOTO_URL[style];
  const cached = imageCache.get(url);
  if (cached) return cached;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

const SHOPS = ['فول وطعمية', 'كشري التحرير', 'صيدلية الشفاء', 'سوبر ماركت', 'قهوة بلدي', 'مخبز العيش', 'عصير قصب', 'ملابس الأمل', 'موبايلات', 'حلواني'];
const SHOP_COLORS = ['#8c1c1c', '#0f5c4a', '#173f73', '#7a4a0c', '#4a2466', '#1f1f1f'];

export function drawFacade(
  ctx: CanvasRenderingContext2D,
  lit: CanvasRenderingContext2D,
  size: number,
  v: number,
  photoImg?: HTMLImageElement | null
): void {
  const { bays, floors, style } = FACADE_VARIANTS[v];
  const look = LOOK[style];
  let seed = 97 + v * 131;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rect = (x: number, y: number, w: number, h: number, c: string, g = ctx) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };

  lit.fillStyle = '#000';
  lit.fillRect(0, 0, size, size);

  // Top 12.5% swatches for roof, balconies, dishes, water tank, shop awning
  const sw = size / SWATCHES.length;
  const swatch = {
    roof: '#8d8172',
    slab: look.trim,
    rail: '#2b2b2e',
    tank: '#d9d6cc',
    dish: '#c9ccd1',
    wall: look.wall,
    awning: SHOP_COLORS[v % SHOP_COLORS.length],
    wood: look.shutter,
  };
  SWATCHES.forEach((n, i) => rect(i * sw, 0, sw + 1, size * SWATCH_BAND, swatch[n]));

  const top = size * SWATCH_BAND;
  const H = size - top;
  const total = floors * 3.2 + 1;
  const floorPx = (H * 3.2) / total;
  const groundPx = floorPx + H / total;
  const bayPx = size / bays;

  // Use the realistic generated Egyptian architectural photograph when loaded
  if (photoImg && photoImg.complete && photoImg.naturalWidth > 0) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photoImg, 0, top, size, H);
    ctx.restore();
    // Subtle street-level dust gradient so ground floor meets pavement naturally
    const dirt = ctx.createLinearGradient(0, size - groundPx * 0.25, 0, size);
    dirt.addColorStop(0, 'rgba(65, 48, 28, 0)');
    dirt.addColorStop(1, 'rgba(65, 48, 28, 0.35)');
    ctx.fillStyle = dirt;
    ctx.fillRect(0, size - groundPx * 0.25, size, groundPx * 0.25);

    // Night emissive window & storefront glow aligned to typical facade bays
    const rows = Math.max(3, Math.min(8, floors - 1));
    const cols = Math.max(3, Math.min(6, bays));
    const rowH = (H - groundPx) / rows;
    const colW = size / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < 0.44) {
          const wx = c * colW + colW * 0.24;
          const wy = top + r * rowH + rowH * 0.2;
          rect(wx, wy, colW * 0.52, rowH * 0.52, `rgba(255,${188 + rand() * 44},${108 + rand() * 52},0.72)`, lit);
        }
      }
    }
    const gy = size - groundPx;
    const shops = Math.max(2, Math.round(cols / 2));
    const shopW = size / shops;
    for (let i = 0; i < shops; i++) {
      rect(i * shopW + 10, gy + groundPx * 0.38, shopW - 20, groundPx * 0.54, 'rgba(255,205,130,0.68)', lit);
    }
    return;
  }

  // Fallback painted Egyptian facade while image finishes decoding
  rect(0, top, size, H, look.wall);

  if (style === 'brick') {
    const bh = Math.max(3, floorPx / 16);
    for (let y = top, row = 0; y < size; y += bh, row++) {
      for (let x = -(row % 2) * bh * 1.5; x < size; x += bh * 3) {
        rect(x, y, bh * 3 - 1, bh - 1, `hsl(${12 + rand() * 8},${45 + rand() * 12}%,${38 + rand() * 13}%)`);
      }
    }
  } else {
    for (let i = 0; i < 900; i++) {
      rect(rand() * size, top + rand() * H, 2 + rand() * 10, 2 + rand() * 6, rand() < 0.5 ? 'rgba(255,245,220,0.07)' : 'rgba(80,55,30,0.07)');
    }
  }

  for (let f = 0; f < floors - 1; f++) {
    const y = top + f * floorPx;
    rect(0, y + floorPx - floorPx * 0.09, size, floorPx * 0.09, look.trim);
    for (let b = 0; b < bays; b++) {
      const x = b * bayPx;
      const door = look.balcony && b % 2 === 1;
      const ww = bayPx * (style === 'glass' ? 0.9 : 0.5);
      const wh = floorPx * (style === 'glass' ? 0.82 : door ? 0.74 : 0.52);
      const wx = x + (bayPx - ww) / 2;
      const wy = y + floorPx * (style === 'glass' ? 0.06 : 0.15);
      rect(wx - 4, wy - 4, ww + 8, wh + 8, look.trim);
      const grad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      grad.addColorStop(0, style === 'glass' ? '#9ec3da' : '#4c6274');
      grad.addColorStop(1, '#141c24');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      rect(wx + ww / 2 - 1.5, wy, 3, wh, look.frame);
      if (style === 'downtown' || style === 'nubian' || style === 'sand') {
        ctx.fillStyle = look.trim;
        ctx.beginPath();
        ctx.ellipse(wx + ww / 2, wy - 3, ww * 0.6, floorPx * 0.09, 0, Math.PI, 0);
        ctx.fill();
      }
      const open = rand();
      if (style !== 'glass' && open < 0.55) {
        const sww = open < 0.2 ? ww / 2 : ww * 0.22;
        for (const sx of [wx, wx + ww - sww]) {
          rect(sx, wy, sww, wh, look.shutter);
          for (let ly = wy + 4; ly < wy + wh - 2; ly += 6) rect(sx + 2, ly, sww - 4, 2, 'rgba(0,0,0,0.3)');
        }
      }
      if (rand() < 0.45) rect(wx, wy, ww, wh, `rgba(255,${190 + rand() * 40},${110 + rand() * 50},0.9)`, lit);
    }
  }

  const gy = size - groundPx;
  rect(0, gy, size, groundPx, '#6f6250');
  rect(0, gy, size, groundPx * 0.05, look.trim);
  const shops = Math.max(2, Math.round(bays / 2));
  const shopW = size / shops;
  for (let i = 0; i < shops; i++) {
    const x = i * shopW + 6;
    const w = shopW - 12;
    rect(x, gy + groundPx * 0.34, w, groundPx * 0.66, '#20252b');
    rect(x + 6, gy + groundPx * 0.4, w - 12, groundPx * 0.55, 'rgba(255,214,140,0.28)');
    rect(x + 6, gy + groundPx * 0.4, w - 12, groundPx * 0.55, 'rgba(255,205,130,0.75)', lit);
    const color = SHOP_COLORS[Math.floor(rand() * SHOP_COLORS.length)];
    rect(x, gy + groundPx * 0.08, w, groundPx * 0.25, color);
    ctx.fillStyle = '#fff6dc';
    ctx.font = `bold ${Math.floor(Math.min(groundPx * 0.19, w * 0.13))}px Cairo, Tahoma, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    const name = SHOPS[Math.floor(rand() * SHOPS.length)];
    ctx.fillText(name, x + w / 2, gy + groundPx * 0.21, w - 12);
  }
}
