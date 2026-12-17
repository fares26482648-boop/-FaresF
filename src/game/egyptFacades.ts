/**
 * Hand-drawn Egyptian building textures (plain canvas 2D, no three.js).
 * Atlas layout: the top eighth holds flat colour swatches for roof, balconies and tanks;
 * the rest is one complete facade with shops on the ground floor.
 */
import { FACADE_VARIANTS } from './egyptLayout';

export const SWATCH_BAND = 0.125;
export const SWATCHES = ['roof', 'slab', 'rail', 'tank', 'dish', 'wall', 'awning', 'wood'] as const;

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

const SHOPS = ['فول وطعمية', 'كشري التحرير', 'صيدلية الشفاء', 'سوبر ماركت', 'قهوة بلدي', 'مخبز العيش', 'عصير قصب', 'ملابس الأمل', 'موبايلات', 'حلواني'];
const SHOP_COLORS = ['#8c1c1c', '#0f5c4a', '#173f73', '#7a4a0c', '#4a2466', '#1f1f1f'];

export function drawFacade(ctx: CanvasRenderingContext2D, lit: CanvasRenderingContext2D, size: number, v: number): void {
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

  // swatches
  const sw = size / SWATCHES.length;
  const swatch = { roof: '#8d8172', slab: look.trim, rail: '#2b2b2e', tank: '#d9d6cc', dish: '#c9ccd1', wall: look.wall, awning: SHOP_COLORS[v % SHOP_COLORS.length], wood: look.shutter };
  SWATCHES.forEach((n, i) => rect(i * sw, 0, sw + 1, size * SWATCH_BAND, swatch[n]));

  const top = size * SWATCH_BAND;
  const H = size - top;
  const total = floors * 3.2 + 1;
  const floorPx = (H * 3.2) / total;
  const groundPx = floorPx + H / total;
  const bayPx = size / bays;
  rect(0, top, size, H, look.wall);

  if (style === 'brick') {
    const bh = Math.max(3, floorPx / 16);
    for (let y = top, row = 0; y < size; y += bh, row++) {
      for (let x = -(row % 2) * bh * 1.5; x < size; x += bh * 3) {
        rect(x, y, bh * 3 - 1, bh - 1, `hsl(${12 + rand() * 8},${45 + rand() * 12}%,${38 + rand() * 13}%)`);
      }
    }
  } else {
    // plaster stains and dust
    for (let i = 0; i < 900; i++) rect(rand() * size, top + rand() * H, 2 + rand() * 10, 2 + rand() * 6, rand() < 0.5 ? 'rgba(255,245,220,0.07)' : 'rgba(80,55,30,0.07)');
  }

  for (let f = 0; f < floors - 1; f++) {
    const y = top + f * floorPx;
    // slab line between floors (exposed concrete frame on red-brick blocks)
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
        // wooden louvred shutters, half open or closed
        const sww = open < 0.2 ? ww / 2 : ww * 0.22;
        for (const sx of [wx, wx + ww - sww]) {
          rect(sx, wy, sww, wh, look.shutter);
          for (let ly = wy + 4; ly < wy + wh - 2; ly += 6) rect(sx + 2, ly, sww - 4, 2, 'rgba(0,0,0,0.3)');
        }
      }
      if (rand() < 0.45) rect(wx, wy, ww, wh, `rgba(255,${190 + rand() * 40},${110 + rand() * 50},0.9)`, lit);
      if (style !== 'glass' && rand() < 0.22) {
        const ax = x + bayPx * 0.73;
        const ay = y + floorPx * 0.62;
        rect(ax, ay, bayPx * 0.24, floorPx * 0.17, '#e4e4e0');
        for (let ly = ay + 3; ly < ay + floorPx * 0.16; ly += 4) rect(ax + 3, ly, bayPx * 0.18, 1.5, '#8b8f92');
        rect(ax + 4, ay + floorPx * 0.17, 2, floorPx * 0.2, 'rgba(60,40,20,0.35)');
      }
      if (look.balcony && door && rand() < 0.3) {
        // laundry
        rect(wx - 8, wy + wh * 0.52, ww + 16, 2, '#333');
        for (let lx = wx - 4; lx < wx + ww; lx += ww * 0.24) rect(lx, wy + wh * 0.53, ww * 0.18, wh * (0.2 + rand() * 0.2), `hsl(${rand() * 360},55%,62%)`);
      }
    }
  }

  // ground floor shops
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
    for (let s = 0; s < 24; s++) rect(x + 10 + rand() * (w - 26), gy + groundPx * (0.55 + rand() * 0.35), 7, groundPx * 0.07, `hsl(${rand() * 360},60%,55%)`);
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
    lit.fillStyle = '#7a7060';
    lit.font = ctx.font;
    lit.textAlign = 'center';
    lit.textBaseline = 'middle';
    lit.direction = 'rtl';
    lit.fillText(name, x + w / 2, gy + groundPx * 0.21, w - 12);
  }
  // dirt at street level
  const dirt = ctx.createLinearGradient(0, size - groundPx * 0.3, 0, size);
  dirt.addColorStop(0, 'rgba(70,52,32,0)');
  dirt.addColorStop(1, 'rgba(70,52,32,0.45)');
  ctx.fillStyle = dirt;
  ctx.fillRect(0, size - groundPx * 0.3, size, groundPx * 0.3);
}
