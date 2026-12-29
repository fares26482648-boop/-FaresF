import * as THREE from 'three';
import { TimeOfDay } from './types';

let _textureDetailScale = 1.0;
let _maxTextureSize = 1024;

export function setTextureDetailScale(scale: number) {
  _textureDetailScale = Math.max(0.35, Math.min(1.0, scale));
}

export function setMaxTextureSize(maxSize: number) {
  if (Number.isFinite(maxSize) && maxSize >= 256) {
    _maxTextureSize = Math.min(2048, Math.max(256, Math.floor(maxSize)));
  }
}

export function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    clamp?: boolean;
    willReadFrequently?: boolean;
  } = {}
): THREE.CanvasTexture {
  const scale = w >= 256 && h >= 256 ? _textureDetailScale : 1;
  let cw = Math.max(32, Math.min(_maxTextureSize, Math.round(w * scale)));
  let ch = Math.max(32, Math.min(_maxTextureSize, Math.round(h * scale)));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  let ctx = c.getContext(
    '2d',
    opts.willReadFrequently === false ? undefined : { willReadFrequently: true }
  );
  if (!ctx && (cw > 512 || ch > 512)) {
    cw = Math.max(32, Math.floor(cw * 0.5));
    ch = Math.max(32, Math.floor(ch * 0.5));
    c.width = cw;
    c.height = ch;
    ctx = c.getContext('2d');
  }
  if (ctx) {
    ctx.save();
    ctx.scale(cw / w, ch / h);
    draw(ctx, w, h);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (opts.repeatX && opts.repeatY) tex.repeat.set(opts.repeatX, opts.repeatY);
  if (opts.anisotropy) tex.anisotropy = opts.anisotropy;
  return tex;
}

export function addMicroNoise(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  alpha: number,
  size = 2
) {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const effCount = Math.max(1, Math.min(24000, Math.round(count * 0.18 * ((cw * ch) / Math.max(1, w * h)))));
  const img = ctx.getImageData(0, 0, cw, ch);
  const d = img.data;
  const invA = 1 - alpha;
  // Deterministic fast LCG PRNG avoids per-iteration Math.random & CSS string allocation
  let seed = (cw * 73856093) ^ (ch * 19349663) ^ effCount;
  for (let i = 0; i < effCount; i++) {
    seed = (seed * 1664525 + 1013904223) | 0;
    const x = ((seed >>> 16) & 0x7fff) % cw;
    seed = (seed * 1664525 + 1013904223) | 0;
    const y = ((seed >>> 16) & 0x7fff) % ch;
    seed = (seed * 1664525 + 1013904223) | 0;
    const v = (seed >>> 24) & 0xff;
    const va = v * alpha;
    if (size <= 1) {
      const idx = (y * cw + x) * 4;
      d[idx] = d[idx] * invA + va;
      d[idx + 1] = d[idx + 1] * invA + va;
      d[idx + 2] = d[idx + 2] * invA + va;
    } else {
      const maxDy = Math.min(size, ch - y);
      const maxDx = Math.min(size, cw - x);
      for (let dy = 0; dy < maxDy; dy++) {
        let idx = ((y + dy) * cw + x) * 4;
        for (let dx = 0; dx < maxDx; dx++) {
          d[idx] = d[idx] * invA + va;
          d[idx + 1] = d[idx + 1] * invA + va;
          d[idx + 2] = d[idx + 2] * invA + va;
          idx += 4;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates a Tangent-Space Normal Map from a grayscale height function on canvas.
 */
export function makeNormalMapFromHeight(
  w: number,
  h: number,
  drawHeight: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  strength = 2.0,
  opts: { repeatX?: number; repeatY?: number; anisotropy?: number } = {}
): THREE.DataTexture {
  const texScale = w >= 256 && h >= 256 ? _textureDetailScale : 1;
  const maxNormalSize = Math.min(_maxTextureSize, 512);
  const cw = Math.max(32, Math.min(maxNormalSize, Math.round(w * texScale)));
  const ch = Math.max(32, Math.min(maxNormalSize, Math.round(h * texScale)));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true }) || c.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.scale(cw / w, ch / h);
    drawHeight(ctx, w, h);
    ctx.restore();
  }
  const src = ctx ? ctx.getImageData(0, 0, cw, ch).data : new Uint8ClampedArray(cw * ch * 4);
  const out = new Uint8Array(cw * ch * 4);
  const scale = strength / 255;

  for (let y = 0; y < ch; y++) {
    const yUp = (y === 0 ? ch - 1 : y - 1) * cw;
    const yMid = y * cw;
    const yDn = (y === ch - 1 ? 0 : y + 1) * cw;
    for (let x = 0; x < cw; x++) {
      const xL = x === 0 ? cw - 1 : x - 1;
      const xR = x === cw - 1 ? 0 : x + 1;
      const hL = src[(yMid + xL) * 4];
      const hR = src[(yMid + xR) * 4];
      const hD = src[(yDn + x) * 4];
      const hU = src[(yUp + x) * 4];
      const nx = (hL - hR) * scale;
      const ny = (hU - hD) * scale;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1.0);
      const idx = (yMid + x) * 4;
      out[idx] = ((nx * invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 1] = ((ny * invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, cw, ch, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (opts.repeatX && opts.repeatY) tex.repeat.set(opts.repeatX, opts.repeatY);
  if (opts.anisotropy) tex.anisotropy = opts.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createSkyTexture(tod: TimeOfDay, anisotropy: number): THREE.CanvasTexture {
  const tex = makeCanvasTex(
    1024,
    512,
    (g, w, h) => {
      const horizonY = h * 0.52;
      const skyGrad = g.createLinearGradient(0, 0, 0, horizonY + 12);
      if (tod === 'golden') {
        skyGrad.addColorStop(0.0, '#0d2658');
        skyGrad.addColorStop(0.28, '#2f5898');
        skyGrad.addColorStop(0.56, '#907898');
        skyGrad.addColorStop(0.79, '#f09456');
        skyGrad.addColorStop(0.95, '#ffdc96');
        skyGrad.addColorStop(1.0, '#ecc296');
        g.fillStyle = skyGrad;
        g.fillRect(0, 0, w, horizonY + 12);
        const grd = g.createLinearGradient(0, horizonY, 0, h);
        grd.addColorStop(0.0, '#e3ba92');
        grd.addColorStop(0.35, '#9d8068');
        grd.addColorStop(1.0, '#4c3e33');
        g.fillStyle = grd;
        g.fillRect(0, horizonY, w, h - horizonY);
      } else if (tod === 'night') {
        skyGrad.addColorStop(0.0, '#020816');
        skyGrad.addColorStop(0.45, '#091832');
        skyGrad.addColorStop(0.82, '#162f56');
        skyGrad.addColorStop(1.0, '#26446e');
        g.fillStyle = skyGrad;
        g.fillRect(0, 0, w, horizonY + 12);
        const grd = g.createLinearGradient(0, horizonY, 0, h);
        grd.addColorStop(0.0, '#182a46');
        grd.addColorStop(0.4, '#0c1628');
        grd.addColorStop(1.0, '#050a12');
        g.fillStyle = grd;
        g.fillRect(0, horizonY, w, h - horizonY);
        for (let i = 0; i < 520; i++) {
          const sx = Math.random() * w;
          const sy = Math.random() * h * 0.44;
          const sr = 0.5 + Math.random() * 1.45;
          g.fillStyle = `rgba(230,242,255,${0.25 + Math.random() * 0.72})`;
          g.beginPath();
          g.arc(sx, sy, sr, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        skyGrad.addColorStop(0.0, '#0d4aa8');
        skyGrad.addColorStop(0.34, '#2d82dc');
        skyGrad.addColorStop(0.72, '#82c8f5');
        skyGrad.addColorStop(0.93, '#cae8fa');
        skyGrad.addColorStop(1.0, '#dcecf7');
        g.fillStyle = skyGrad;
        g.fillRect(0, 0, w, horizonY + 12);
        const grd = g.createLinearGradient(0, horizonY, 0, h);
        grd.addColorStop(0.0, '#cde5f5');
        grd.addColorStop(0.35, '#88a4bc');
        grd.addColorStop(1.0, '#4e6272');
        g.fillStyle = grd;
        g.fillRect(0, horizonY, w, h - horizonY);
      }

      // Natural wispy high-altitude cirrus streaks
      const cirrusCount = tod === 'night' ? 18 : 42;
      for (let i = 0; i < cirrusCount; i++) {
        const cx = Math.random() * w;
        const cy = h * (0.06 + Math.random() * 0.22);
        const rx = 80 + Math.random() * 210;
        const ry = 3 + Math.random() * 8;
        const cg = g.createRadialGradient(cx, cy, 2, cx, cy, rx);
        const alpha = tod === 'night' ? 0.08 : tod === 'golden' ? 0.22 : 0.3;
        const tint = tod === 'golden' ? '255,222,188' : tod === 'night' ? '120,155,205' : '255,255,255';
        cg.addColorStop(0, `rgba(${tint},${alpha})`);
        cg.addColorStop(1, `rgba(${tint},0)`);
        g.save();
        g.translate(cx, cy);
        g.scale(1, ry / rx);
        g.translate(-cx, -cy);
        g.fillStyle = cg;
        g.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
        g.restore();
      }

      // Organic multi-puff volumetric cumulus cloud banks (sunlit crest + cool shaded underside)
      const bankCount = tod === 'night' ? 16 : 38;
      for (let i = 0; i < bankCount; i++) {
        const bx = Math.random() * w;
        const by = h * (0.19 + Math.random() * 0.24);
        const scale = 0.65 + Math.random() * 1.1;
        const puffs = 5 + ((Math.random() * 5) | 0);
        for (let p = 0; p < puffs; p++) {
          const px = bx + (p - puffs * 0.5) * 38 * scale + (Math.random() - 0.5) * 18;
          const py = by - Math.sin((p / Math.max(1, puffs - 1)) * Math.PI) * 16 * scale + (Math.random() - 0.5) * 8;
          const pr = (26 + Math.random() * 34) * scale;
          const cg = g.createRadialGradient(px, py - pr * 0.28, pr * 0.08, px, py, pr);
          if (tod === 'golden') {
            cg.addColorStop(0.0, 'rgba(255, 240, 212, 0.42)');
            cg.addColorStop(0.52, 'rgba(252, 185, 138, 0.22)');
            cg.addColorStop(1.0, 'rgba(135, 92, 108, 0)');
          } else if (tod === 'night') {
            cg.addColorStop(0.0, 'rgba(54, 84, 130, 0.24)');
            cg.addColorStop(0.6, 'rgba(24, 42, 72, 0.10)');
            cg.addColorStop(1.0, 'rgba(12, 24, 42, 0)');
          } else {
            cg.addColorStop(0.0, 'rgba(255, 255, 255, 0.72)');
            cg.addColorStop(0.55, 'rgba(226, 238, 250, 0.34)');
            cg.addColorStop(1.0, 'rgba(182, 206, 232, 0)');
          }
          g.save();
          g.translate(px, py);
          g.scale(1.45, 0.54);
          g.translate(-px, -py);
          g.fillStyle = cg;
          g.beginPath();
          g.arc(px, py, pr, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }

      // Soft atmospheric horizon scattering veil (seamless ground-to-sky transition)
      const haze = g.createLinearGradient(0, horizonY - h * 0.1, 0, horizonY + h * 0.04);
      const hazeRgb = tod === 'golden' ? '235,190,150' : tod === 'night' ? '26,44,72' : '212,232,246';
      haze.addColorStop(0, `rgba(${hazeRgb},0)`);
      haze.addColorStop(0.72, `rgba(${hazeRgb},0.48)`);
      haze.addColorStop(1, `rgba(${hazeRgb},0)`);
      g.fillStyle = haze;
      g.fillRect(0, horizonY - h * 0.1, w, h * 0.14);

      // Sun / Moon Disc + Natural Corona Halo
      const sunX = w * 0.5;
      const sunY = tod === 'day' ? h * 0.23 : h * 0.405;
      const sunR = tod === 'night' ? 140 : 360;
      const halo = g.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
      if (tod === 'golden') {
        halo.addColorStop(0.0, 'rgba(255, 254, 242, 1.0)');
        halo.addColorStop(0.05, 'rgba(255, 238, 184, 0.96)');
        halo.addColorStop(0.22, 'rgba(255, 182, 112, 0.44)');
        halo.addColorStop(0.55, 'rgba(255, 140, 88, 0.14)');
        halo.addColorStop(1.0, 'rgba(255, 130, 80, 0)');
      } else if (tod === 'night') {
        halo.addColorStop(0.0, 'rgba(240, 248, 255, 0.98)');
        halo.addColorStop(0.11, 'rgba(208, 228, 255, 0.85)');
        halo.addColorStop(0.32, 'rgba(110, 155, 220, 0.22)');
        halo.addColorStop(1.0, 'rgba(80, 120, 180, 0)');
      } else {
        halo.addColorStop(0.0, 'rgba(255, 255, 248, 1.0)');
        halo.addColorStop(0.075, 'rgba(255, 250, 226, 0.94)');
        halo.addColorStop(0.3, 'rgba(222, 242, 255, 0.36)');
        halo.addColorStop(1.0, 'rgba(220, 240, 255, 0)');
      }
      g.fillStyle = halo;
      g.fillRect(0, 0, w, horizonY);
    },
    { srgb: true, anisotropy, clamp: true }
  );
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/**
 * Generates a clean, natural outdoor reflection environment with sky/cloud highlights,
 * crisp horizon glow, coastal skyline reflections, and warm asphalt bounce for
 * natural photographic clearcoat reflections on sculpted car bodywork.
 */
export function createReflectionEnvTexture(
  tod: TimeOfDay,
  anisotropy: number,
  compact = false,
  highRes = false
): THREE.CanvasTexture {
  const rw = compact ? 512 : highRes ? 2048 : 1024;
  const rh = compact ? 256 : highRes ? 1024 : 512;
  const tex = makeCanvasTex(
    rw,
    rh,
    (g, actualW, actualH) => {
      g.save();
      g.scale(actualW / 4096, actualH / 2048);
      const w = 4096;
      const h = 2048;
      const horizonY = h * 0.52;

      const sky = g.createLinearGradient(0, 0, 0, horizonY);
      if (tod === 'golden') {
        sky.addColorStop(0.0, '#0a2254');
        sky.addColorStop(0.36, '#43649e');
        sky.addColorStop(0.72, '#f4904c');
        sky.addColorStop(0.93, '#ffe4a6');
        sky.addColorStop(1.0, '#fffcf5');
      } else if (tod === 'night') {
        sky.addColorStop(0.0, '#020816');
        sky.addColorStop(0.5, '#0a2045');
        sky.addColorStop(0.86, '#234c8a');
        sky.addColorStop(1.0, '#78b4ff');
      } else {
        sky.addColorStop(0.0, '#0943ad');
        sky.addColorStop(0.48, '#4ba8f2');
        sky.addColorStop(0.86, '#d6f0ff');
        sky.addColorStop(1.0, '#ffffff');
      }
      g.fillStyle = sky;
      g.fillRect(0, 0, w, horizonY);

      // Natural sunlit volumetric cumulus clouds reflected sharply on hood & wet asphalt puddles
      for (let i = 0; i < 42; i++) {
        const bx = (i / 42) * w + ((i * 53) % 70);
        const by = h * (0.14 + ((i * 23) % 26) * 0.01);
        const sc = 0.75 + ((i * 13) % 10) * 0.07;
        for (let p = 0; p < 3; p++) {
          const cx = bx + (p - 1) * 68 * sc;
          const cy = by - (p === 1 ? 26 : 0) * sc;
          const rx = (65 + ((i * 29 + p * 17) % 90)) * sc;
          const cg = g.createRadialGradient(cx, cy - rx * 0.16, 4, cx, cy, rx);
          const colLit = tod === 'night' ? '150,210,255' : tod === 'golden' ? '255,238,200' : '255,255,255';
          const colMid = tod === 'night' ? '70,115,175' : tod === 'golden' ? '235,170,120' : '195,220,245';
          const op = tod === 'night' ? 0.30 : 0.82;
          cg.addColorStop(0, `rgba(${colLit},${op})`);
          cg.addColorStop(0.52, `rgba(${colMid},${op * 0.52})`);
          cg.addColorStop(1, `rgba(${colMid},0)`);
          g.save();
          g.translate(cx, cy);
          g.scale(1.65, 0.44);
          g.translate(-cx, -cy);
          g.fillStyle = cg;
          g.beginPath();
          g.arc(cx, cy, rx, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }

      // Soft zenith sky luster (not overblown white) for natural automotive clearcoat specular flow
      const ribbon = g.createLinearGradient(0, h * 0.02, 0, h * 0.16);
      ribbon.addColorStop(0, 'rgba(255,255,255,0)');
      ribbon.addColorStop(0.45, tod === 'night' ? 'rgba(182,232,255,0.68)' : 'rgba(255,255,255,0.52)');
      ribbon.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ribbon;
      g.fillRect(0, h * 0.02, w, h * 0.14);

      // Crisp horizon atmospheric bounce line for clean fender & puddle grazing contrast
      const horizonRibbon = g.createLinearGradient(0, horizonY - 12, 0, horizonY + 14);
      horizonRibbon.addColorStop(0, 'rgba(255,255,255,0)');
      horizonRibbon.addColorStop(0.45, tod === 'night' ? 'rgba(155,222,255,0.72)' : 'rgba(248,252,255,0.78)');
      horizonRibbon.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = horizonRibbon;
      g.fillRect(0, horizonY - 12, w, 26);

      // Deep dark basalt asphalt reflection floor below horizon for crisp car flank contrast
      const grd = g.createLinearGradient(0, horizonY, 0, h);
      grd.addColorStop(0.0, tod === 'night' ? '#1e304e' : '#3a424c');
      grd.addColorStop(0.24, '#11161e');
      grd.addColorStop(1.0, '#04060a');
      g.fillStyle = grd;
      g.fillRect(0, horizonY, w, h - horizonY);

      // Glass skyscraper skyline + centerpiece spire reflected in wet puddles & clearcoat doors
      let x = 0;
      let step = 0;
      while (x < w) {
        const bw = 34 + ((step * 19) % 46);
        const bh = step % 17 === 4 ? 235 : 52 + ((step * 47) % 155);
        if (tod === 'day') {
          const bGrad = g.createLinearGradient(x, horizonY - bh, x + bw, horizonY);
          bGrad.addColorStop(0, '#5a9be0');
          bGrad.addColorStop(0.45, '#255285');
          bGrad.addColorStop(1, '#152944');
          g.fillStyle = bGrad;
          g.fillRect(x, horizonY - bh, bw - 5, bh);
          // Crisp curtain-glass vertical mullion glints
          g.fillStyle = 'rgba(220,242,255,0.48)';
          g.fillRect(x + 3, horizonY - bh + 4, 4, bh - 8);
          for (let wy = horizonY - bh + 8; wy < horizonY - 10; wy += 12) {
            g.fillStyle = (wy + step) % 3 === 0 ? 'rgba(255,244,218,0.42)' : 'rgba(195,232,255,0.42)';
            g.fillRect(x + 4, wy, bw - 12, 3);
          }
          // Verdant palm crowns along the lower skyline boulevard
          if (step % 2 === 0) {
            g.fillStyle = 'rgba(28,86,36,0.78)';
            g.beginPath();
            g.arc(x + bw * 0.5, horizonY - 16, 18, 0, Math.PI * 2);
            g.fill();
          }
        } else {
          g.fillStyle = 'rgba(6,12,22,0.92)';
          g.fillRect(x, horizonY - bh, bw - 4, bh);
          g.fillStyle = tod === 'night' ? 'rgba(150,232,255,0.72)' : 'rgba(255,228,168,0.62)';
          for (let wy = horizonY - bh + 6; wy < horizonY - 8; wy += 13) {
            g.fillRect(x + 3, wy, bw - 10, 3);
          }
        }
        x += bw;
        step++;
      }

      // Warm golden luxury retail arcade lights along horizon boardwalk edge
      for (let lx = 36; lx < w; lx += 78) {
        const lg = g.createRadialGradient(lx, horizonY + 8, 2, lx, horizonY + 8, 34);
        lg.addColorStop(0, tod === 'day' ? 'rgba(255,214,132,0.62)' : 'rgba(255,226,156,0.96)');
        lg.addColorStop(1, 'rgba(255,190,110,0)');
        g.fillStyle = lg;
        g.fillRect(lx - 34, horizonY - 26, 68, 68);
      }

      const sx = w * 0.5;
      const sy = tod === 'day' ? h * 0.22 : h * 0.4;
      const sun = g.createRadialGradient(sx, sy, 0, sx, sy, 310);
      sun.addColorStop(0, 'rgba(255,255,254,1)');
      sun.addColorStop(0.2, tod === 'night' ? 'rgba(205,238,255,0.94)' : 'rgba(255,242,198,1)');
      sun.addColorStop(1, 'rgba(255,190,110,0)');
      g.fillStyle = sun;
      g.fillRect(0, 0, w, h * 0.58);
      g.restore();
    },
    { srgb: true, anisotropy, clamp: true }
  );
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export function createSoftGlowTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    128,
    (g, w, h) => {
      const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.22, 'rgba(255,255,255,0.58)');
      r.addColorStop(0.6, 'rgba(255,255,255,0.12)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, w, h);
    },
    { srgb: true, clamp: true }
  );
}

export function createSmokePuffTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const puffs: [number, number, number, number][] = [
        [w * 0.5, h * 0.5, w * 0.36, 0.36],
        [w * 0.38, h * 0.45, w * 0.26, 0.28],
        [w * 0.62, h * 0.53, w * 0.25, 0.26],
        [w * 0.47, h * 0.35, w * 0.23, 0.24],
        [w * 0.53, h * 0.63, w * 0.23, 0.22],
        [w * 0.32, h * 0.57, w * 0.19, 0.18],
        [w * 0.67, h * 0.38, w * 0.18, 0.18],
        [w * 0.42, h * 0.58, w * 0.16, 0.16],
        [w * 0.58, h * 0.42, w * 0.15, 0.16],
      ];
      for (let i = 0; i < puffs.length; i++) {
        const [cx, cy, rad, alpha] = puffs[i];
        const grad = g.createRadialGradient(cx - rad * 0.12, cy - rad * 0.14, rad * 0.06, cx, cy, rad);
        grad.addColorStop(0, `rgba(248,250,255,${alpha})`);
        grad.addColorStop(0.42, `rgba(224,230,238,${alpha * 0.58})`);
        grad.addColorStop(0.75, `rgba(202,210,220,${alpha * 0.2})`);
        grad.addColorStop(1, 'rgba(190,198,208,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(cx, cy, rad, 0, Math.PI * 2);
        g.fill();
      }
      // Subtle wispy smoke turbulence filaments around core
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        const wx = w * 0.5 + Math.cos(a) * w * 0.22;
        const wy = h * 0.5 + Math.sin(a) * h * 0.22;
        const wr = w * 0.16;
        const wg = g.createRadialGradient(wx, wy, 2, wx, wy, wr);
        wg.addColorStop(0, 'rgba(235,240,248,0.14)');
        wg.addColorStop(1, 'rgba(205,212,222,0)');
        g.fillStyle = wg;
        g.beginPath();
        g.arc(wx, wy, wr, 0, Math.PI * 2);
        g.fill();
      }
    },
    { srgb: true, clamp: true }
  );
}

export function createVolumetricBeamTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    512,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);

      // Wide fan low-beam apron along the asphalt from lamp base (y=h) outward to far edge (y=0)
      const mainFan = g.createRadialGradient(w * 0.5, h * 0.88, 6, w * 0.5, h * 0.54, w * 0.56);
      mainFan.addColorStop(0.0, 'rgba(255,255,255,0.92)');
      mainFan.addColorStop(0.18, 'rgba(255,255,255,0.68)');
      mainFan.addColorStop(0.45, 'rgba(238,246,255,0.34)');
      mainFan.addColorStop(0.76, 'rgba(210,230,255,0.10)');
      mainFan.addColorStop(1.0, 'rgba(200,225,255,0)');

      g.fillStyle = mainFan;
      g.fillRect(0, 0, w, h);

      // Crisp focused automotive LED hot-spot core concentrated 8-22m downrange
      const hotspot = g.createRadialGradient(w * 0.5, h * 0.66, 2, w * 0.5, h * 0.56, w * 0.28);
      hotspot.addColorStop(0.0, 'rgba(255,255,255,0.85)');
      hotspot.addColorStop(0.42, 'rgba(255,255,255,0.40)');
      hotspot.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = hotspot;
      g.fillRect(0, 0, w, h);

      // Subtle elongated far-throw ribbon slicing down the lane
      const farThrow = g.createRadialGradient(w * 0.5, h * 0.34, 4, w * 0.5, h * 0.34, w * 0.34);
      farThrow.addColorStop(0.0, 'rgba(235,244,255,0.34)');
      farThrow.addColorStop(0.55, 'rgba(215,232,255,0.12)');
      farThrow.addColorStop(1.0, 'rgba(215,232,255,0)');
      g.fillStyle = farThrow;
      g.fillRect(0, 0, w, h);

      // Mask cleanly at the bumper edge (bottom) and feather smoothly at far distance (top) & left/right sides
      g.globalCompositeOperation = 'destination-in';
      const verticalMask = g.createLinearGradient(0, 0, 0, h);
      verticalMask.addColorStop(0.0, 'rgba(255,255,255,0)');
      verticalMask.addColorStop(0.18, 'rgba(255,255,255,0.42)');
      verticalMask.addColorStop(0.58, 'rgba(255,255,255,1.0)');
      verticalMask.addColorStop(0.90, 'rgba(255,255,255,0.92)');
      verticalMask.addColorStop(0.99, 'rgba(255,255,255,0)');
      g.fillStyle = verticalMask;
      g.fillRect(0, 0, w, h);

      const sideMask = g.createLinearGradient(0, 0, w, 0);
      sideMask.addColorStop(0.0, 'rgba(255,255,255,0)');
      sideMask.addColorStop(0.16, 'rgba(255,255,255,0.75)');
      sideMask.addColorStop(0.5, 'rgba(255,255,255,1.0)');
      sideMask.addColorStop(0.84, 'rgba(255,255,255,0.75)');
      sideMask.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = sideMask;
      g.fillRect(0, 0, w, h);

      g.globalCompositeOperation = 'source-over';
    },
    { srgb: true, clamp: true }
  );
}

export function createTerrainNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);

      // Multi-octave directional wind-sculpted Saharan sand ripples & asymmetric ridges
      const cw = g.canvas.width;
      const ch = g.canvas.height;
      const img = g.getImageData(0, 0, cw, ch);
      const d = img.data;
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const u = (x / cw) * Math.PI * 2;
          const v = (y / ch) * Math.PI * 2;
          const warp =
            Math.sin(u * 2 + v * 3) * 0.55 +
            Math.cos(u * 5 - v * 2) * 0.28 +
            Math.sin(u * 9 + v * 7) * 0.12;
          const ripple1 = Math.sin(v * 20 + u * 4 + warp * 2.5);
          const ripple2 = Math.sin(v * 42 - u * 5 + warp * 1.6) * 0.48;
          const ripple3 = Math.sin(v * 84 + u * 8 + warp * 0.9) * 0.22;
          const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
          const gNorm = grain - Math.floor(grain) - 0.5;
          // Sharp asymmetric windward slope + steeper leeward slip-face
          const asym = Math.pow(ripple1 * 0.5 + 0.5, 1.5) * 2 - 1;
          const val = 128 + asym * 44 + ripple2 * 22 + ripple3 * 12 + gNorm * 24;
          const c = Math.max(0, Math.min(255, val | 0));
          const idx = (y * cw + x) * 4;
          d[idx] = c;
          d[idx + 1] = c;
          d[idx + 2] = c;
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);

      // Wind-eroded hollows & crisp crest ridges
      for (let i = 0; i < 110; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const r = 8 + Math.random() * 22;
        const gr = g.createRadialGradient(x, y, 1, x, y, r);
        const shade = Math.random() < 0.5 ? 'rgba(226,226,226,0.22)' : 'rgba(36,36,36,0.22)';
        gr.addColorStop(0, shade);
        gr.addColorStop(1, 'rgba(128,128,128,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    3.2,
    { repeatX: 280, repeatY: 280, anisotropy }
  );
}

export function createDesertTerrainTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#efc880';
      g.fillRect(0, 0, w, h);

      // Rich wind-swept Saharan ripple shading (warm ochre troughs + sunlit cream-gold crests)
      for (let y = 0; y < h; y += 16) {
        g.strokeStyle = 'rgba(196,134,46,0.28)';
        g.lineWidth = 6;
        g.beginPath();
        for (let x = 0; x <= w; x += 20) {
          const u = (x / w) * Math.PI * 2;
          const wy = y + Math.sin(u * 2 + y * 0.05) * 4.5 + Math.cos(u * 5) * 2.2;
          if (x === 0) g.moveTo(x, wy);
          else g.lineTo(x, wy);
        }
        g.stroke();

        g.strokeStyle = 'rgba(255,244,214,0.26)';
        g.lineWidth = 2.5;
        g.beginPath();
        for (let x = 0; x <= w; x += 20) {
          const u = (x / w) * Math.PI * 2;
          const wy = y - 3.2 + Math.sin(u * 2 + y * 0.05) * 4.5 + Math.cos(u * 5) * 2.2;
          if (x === 0) g.moveTo(x, wy);
          else g.lineTo(x, wy);
        }
        g.stroke();
      }

      // Fine silica & desert quartz sparkle + scattered mineral gravel specks
      addMicroNoise(g, w, h, 42000, 0.13, 1);
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const sz = 1.0 + Math.random() * 2.1;
        g.fillStyle =
          Math.random() < 0.36
            ? 'rgba(255,248,224,0.32)'
            : Math.random() < 0.72
            ? 'rgba(146,98,46,0.26)'
            : 'rgba(92,62,32,0.22)';
        g.fillRect(x, y, sz, sz);
      }
    },
    { srgb: true, repeatX: 280, repeatY: 280, anisotropy, willReadFrequently: true }
  );
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    256,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const outer = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w * 0.49);
      outer.addColorStop(0, 'rgba(0,0,0,0.98)');
      outer.addColorStop(0.45, 'rgba(0,0,0,0.84)');
      outer.addColorStop(0.78, 'rgba(0,0,0,0.34)');
      outer.addColorStop(1, 'rgba(0,0,0,0)');
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(0.95, 1.88);
      g.translate(-w / 2, -h / 2);
      g.fillStyle = outer;
      g.fillRect(0, 0, w, h);
      g.restore();

      for (const [wx, wy] of [
        [w * 0.24, h * 0.24],
        [w * 0.76, h * 0.24],
        [w * 0.24, h * 0.76],
        [w * 0.76, h * 0.76],
      ]) {
        const wg = g.createRadialGradient(wx, wy, 2, wx, wy, 26);
        wg.addColorStop(0, 'rgba(0,0,0,0.92)');
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = wg;
        g.fillRect(wx - 26, wy - 26, 52, 52);
      }
    },
    { srgb: true, clamp: true }
  );
}

export function createAsphaltTextures(anisotropy: number) {
  const repeatY = 1960 / 11;
  const map = makeCanvasTex(
    1024,
    1024,
    (g, actualW, actualH) => {
      // Rich crisp dark asphalt base
      g.fillStyle = '#303237';
      g.fillRect(0, 0, actualW, actualH);
      addMicroNoise(g, actualW, actualH, 72000, 0.14, 1);

      // Sharp quartz, calcite & basalt mineral flecks embedded across surface
      for (let i = 0; i < 2600; i++) {
        const fx = (i * 7919) % actualW;
        const fy = (i * 6271) % actualH;
        const mod = i % 7;
        g.fillStyle =
          mod === 0
            ? 'rgba(206,202,192,0.18)'
            : mod === 1
            ? 'rgba(155,148,136,0.14)'
            : mod === 2
            ? 'rgba(120,126,138,0.14)'
            : 'rgba(12,14,17,0.22)';
        const s = mod === 0 ? 1.5 : 2.0;
        g.fillRect(fx, fy, s, s);
      }

      g.save();
      g.scale(actualW / 2048, actualH / 2048);
      const w = 2048;
      const h = 2048;

      // Subtle bitumen asphalt mottling blotches for realistic aged road surface
      for (let bi = 0; bi < 42; bi++) {
        const bx = (bi * 467) % w;
        const by = (bi * 613) % h;
        const br = 80 + ((bi * 37) % 150);
        const bg = g.createRadialGradient(bx, by, 8, bx, by, br);
        const dark = bi % 2 === 0;
        bg.addColorStop(0, dark ? 'rgba(16,18,22,0.22)' : 'rgba(56,59,64,0.18)');
        bg.addColorStop(1, 'rgba(38,41,46,0)');
        g.fillStyle = bg;
        g.fillRect(bx - br, by - br, br * 2, br * 2);
      }

      // Weathered asphalt resurfacing patches: shallow irregular overlays with tar-sealed edges.
      // Kept subtle so lane paint and existing road markings remain fully readable.
      for (let pi = 0; pi < 18; pi++) {
        const px = 190 + ((pi * 379) % 1660);
        const py = 150 + ((pi * 557) % 1720);
        const pw = 54 + ((pi * 47) % 86);
        const ph = 72 + ((pi * 61) % 118);
        const rot = ((pi % 5) - 2) * 0.035;
        g.save();
        g.translate(px, py);
        g.rotate(rot);
        const patch = new Path2D();
        patch.moveTo(-pw * 0.48, -ph * 0.36);
        patch.lineTo(-pw * 0.30, -ph * 0.51);
        patch.lineTo(pw * 0.28, -ph * 0.47);
        patch.lineTo(pw * 0.49, -ph * 0.22);
        patch.lineTo(pw * 0.45, ph * 0.31);
        patch.lineTo(pw * 0.19, ph * 0.49);
        patch.lineTo(-pw * 0.34, ph * 0.43);
        patch.lineTo(-pw * 0.50, ph * 0.12);
        patch.closePath();
        g.fillStyle = 'rgba(7,9,13,0.24)';
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(8,9,12,0.34)';
        g.stroke(patch);
        g.fillStyle = pi % 3 === 0 ? 'rgba(66,69,73,0.20)' : 'rgba(13,16,20,0.19)';
        g.fill(patch);
        g.strokeStyle = 'rgba(132,126,111,0.10)';
        g.lineWidth = 1.4;
        g.stroke(patch);
        g.restore();
      }

      // Subtle longitudinal paving machine seam & bitumen expansion joints
      g.fillStyle = 'rgba(8,9,12,0.22)';
      g.fillRect(0, 1021, w, 6);
      g.fillRect(w * 0.5 - 3, 0, 6, h);
      g.fillStyle = 'rgba(64,67,72,0.22)';
      g.fillRect(0, 1027, w, 2);

      // Realistic tar-sealed alligator & branching longitudinal asphalt cracks
      for (let ci = 0; ci < 4; ci++) {
        let cx = 180 + ((ci * 239) % (w - 360));
        let cy = (ci * 197) % h;
        // Soft weathered crack shoulder darkening
        g.strokeStyle = 'rgba(15,16,20,0.14)';
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(cx, cy);
        const pts: [number, number][] = [[cx, cy]];
        for (let s = 0; s < 7; s++) {
          cx += ((ci + s) % 2 === 0 ? 1 : -1) * (16 + ((s * 29 + ci * 7) % 44));
          cy += 34 + ((ci * 17 + s * 31) % 58);
          g.lineTo(cx, cy);
          pts.push([cx, cy]);
        }
        g.stroke();

        // Glossy black poured-bitumen tar seal core
        g.strokeStyle = 'rgba(7,8,10,0.45)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let p = 1; p < pts.length; p++) g.lineTo(pts[p][0], pts[p][1]);
        g.stroke();

        // Fine hairline secondary branch cracks
        g.strokeStyle = 'rgba(10,11,14,0.3)';
        g.lineWidth = 1.2;
        for (let p = 1; p < pts.length - 1; p += 2) {
          const [px, py] = pts[p];
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + ((ci + p) % 2 === 0 ? 28 : -28), py + 22);
          g.stroke();
        }
      }

      // Dusty Saharan sand drift & gutter darkening along outer shoulder margins
      const leftShoulder = g.createLinearGradient(0, 0, 132, 0);
      leftShoulder.addColorStop(0, 'rgba(164,138,98,0.62)');
      leftShoulder.addColorStop(0.28, 'rgba(122,102,74,0.34)');
      leftShoulder.addColorStop(0.52, 'rgba(28,27,26,0.44)');
      leftShoulder.addColorStop(1, 'rgba(10,12,16,0)');
      g.fillStyle = leftShoulder;
      g.fillRect(0, 0, 132, h);

      const rightShoulder = g.createLinearGradient(w - 132, 0, w, 0);
      rightShoulder.addColorStop(0, 'rgba(10,12,16,0)');
      rightShoulder.addColorStop(0.48, 'rgba(28,27,26,0.44)');
      rightShoulder.addColorStop(0.72, 'rgba(122,102,74,0.34)');
      rightShoulder.addColorStop(1, 'rgba(164,138,98,0.62)');
      g.fillStyle = rightShoulder;
      g.fillRect(w - 132, 0, 132, h);

      // Subtle dark oil-drip strips along lane centers between wheel tracks
      for (const ox of [238, 468, 698, 925, 1125, 1352, 1582, 1812]) {
        const og = g.createLinearGradient(ox - 24, 0, ox + 24, 0);
        og.addColorStop(0, 'rgba(8,9,11,0)');
        og.addColorStop(0.5, 'rgba(8,9,11,0.22)');
        og.addColorStop(1, 'rgba(8,9,11,0)');
        g.fillStyle = og;
        g.fillRect(ox - 24, 0, 48, h);
      }

      // Polished dark rubber tire tracks down every lane
      for (const tx of [185, 290, 415, 520, 645, 750, 875, 975, 1075, 1175, 1300, 1405, 1530, 1635, 1760, 1865]) {
        const wg = g.createLinearGradient(tx - 40, 0, tx + 40, 0);
        wg.addColorStop(0, 'rgba(7,9,12,0)');
        wg.addColorStop(0.5, 'rgba(7,9,12,0.22)');
        wg.addColorStop(1, 'rgba(7,9,12,0)');
        g.fillStyle = wg;
        g.fillRect(tx - 40, 0, 80, h);
      }

      // Cast-iron storm drain grates along outer gutters with crisp recessed slots
      for (const gyBase of [480, 1510]) {
        for (const mx of [94, w - 94]) {
          g.fillStyle = '#181c22';
          g.fillRect(mx - 22, gyBase, 44, 62);
          g.strokeStyle = '#090b0e';
          g.lineWidth = 4;
          g.strokeRect(mx - 22, gyBase, 44, 62);
          for (let gy = gyBase + 7; gy <= gyBase + 52; gy += 9) {
            g.fillStyle = '#050608';
            g.fillRect(mx - 15, gy, 30, 5);
            g.fillStyle = 'rgba(130,138,148,0.22)';
            g.fillRect(mx - 15, gy + 5, 30, 1.5);
          }
        }
      }

      // Crisp Milled Rumble Strips on both shoulders
      for (let ry = 0; ry < h; ry += 52) {
        g.fillStyle = 'rgba(12,14,18,0.62)';
        g.fillRect(20, ry, 24, 22);
        g.fillRect(w - 44, ry, 24, 22);
        g.fillStyle = 'rgba(140,135,126,0.22)';
        g.fillRect(20, ry + 22, 24, 3);
        g.fillRect(w - 44, ry + 22, 24, 3);
      }

      // Thermoplastic painted lines (sharp pure white & vivid amber)
      g.fillStyle = 'rgba(206,204,195,0.82)';
      g.fillRect(52, 0, 22, h);
      g.fillRect(w - 74, 0, 22, h);

      g.fillStyle = 'rgba(206,204,195,0.82)';
      for (let dy = 60; dy < h; dy += 512) {
        g.fillRect(344, dy, 22, 270);
        g.fillRect(574, dy, 22, 270);
        g.fillRect(804, dy, 22, 270);
        g.fillRect(w - 360, dy, 22, 270);
        g.fillRect(w - 590, dy, 22, 270);
        g.fillRect(w - 820, dy, 22, 270);
      }

      // Vivid double amber/yellow median lines
      g.fillStyle = 'rgba(198,152,42,0.86)';
      g.fillRect(w / 2 - 24, 0, 15, h);
      g.fillRect(w / 2 + 9, 0, 15, h);

      for (let sy = 40; sy < h; sy += 128) {
        for (const sx of [w / 2 - 44, w / 2 + 34]) {
          g.fillStyle = '#ffe040';
          g.fillRect(sx, sy, 10, 16);
          g.fillStyle = 'rgba(255,255,255,0.9)';
          g.fillRect(sx + 2, sy + 2, 6, 4);
        }
      }

      // Subtle painted directional lane chevrons on inner fast lanes
      g.fillStyle = 'rgba(226,230,235,0.24)';
      for (const arrowX of [468, 698, 1352, 1582]) {
        const up = arrowX < w / 2;
        const ay = 1024;
        g.beginPath();
        if (up) {
          g.moveTo(arrowX, ay - 62);
          g.lineTo(arrowX + 26, ay - 12);
          g.lineTo(arrowX + 9, ay - 12);
          g.lineTo(arrowX + 9, ay + 58);
          g.lineTo(arrowX - 9, ay + 58);
          g.lineTo(arrowX - 9, ay - 12);
          g.lineTo(arrowX - 26, ay - 12);
        } else {
          g.moveTo(arrowX, ay + 62);
          g.lineTo(arrowX + 26, ay + 12);
          g.lineTo(arrowX + 9, ay + 12);
          g.lineTo(arrowX + 9, ay - 58);
          g.lineTo(arrowX - 9, ay - 58);
          g.lineTo(arrowX - 9, ay + 12);
          g.lineTo(arrowX - 26, ay + 12);
        }
        g.closePath();
        g.fill();
      }

      // Micro glass-bead retroreflective glint specks inside thermoplastic paint
      g.fillStyle = 'rgba(255,255,255,0.34)';
      const laneXs = [58, 350, 580, 810, w / 2 - 18, w / 2 + 14, w - 814, w - 584, w - 354, w - 66];
      for (let wi = 0; wi < 1200; wi++) {
        const wy = (wi * 41) % h;
        const wx = laneXs[wi % laneXs.length] + ((wi * 7) % 10);
        g.fillRect(wx, wy, 2, 2);
      }

      // Realistic asphalt stone grit chipping through thermoplastic line edges
      g.fillStyle = 'rgba(43,43,45,0.55)';
      for (let wi = 0; wi < 3200; wi++) {
        const wy = (wi * 53) % h;
        const wx = laneXs[wi % laneXs.length] + ((wi * 11) % 14) - 2;
        g.fillRect(wx, wy, 3 + (wi % 5), 5 + (wi % 10));
      }
      g.restore();
    },
    { srgb: true, repeatX: 1, repeatY, anisotropy, willReadFrequently: true }
  );

  const roughnessMap = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      // High-contrast PBR roughness: matte basalt (0.86), rubber-polished tire tracks (0.36), glossy tar cracks (0.18), satin paint (0.48)
      g.fillStyle = '#dadada';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 68000, 0.14, 1);
      addMicroNoise(g, w, h, 16000, 0.08, 2);

      // Matte sandy shoulders
      const ls = g.createLinearGradient(0, 0, 66, 0);
      ls.addColorStop(0, 'rgba(248,248,248,0.85)');
      ls.addColorStop(1, 'rgba(248,248,248,0)');
      g.fillStyle = ls;
      g.fillRect(0, 0, 66, h);
      const rs = g.createLinearGradient(w - 66, 0, w, 0);
      rs.addColorStop(0, 'rgba(248,248,248,0)');
      rs.addColorStop(1, 'rgba(248,248,248,0.85)');
      g.fillStyle = rs;
      g.fillRect(w - 66, 0, 66, h);

      // Smooth rubber-polished tire tracks (catch grazing sunlight & headlights!)
      for (const tx of [92, 145, 207, 260, 322, 375, 437, 487, 537, 587, 650, 702, 765, 817, 880, 932]) {
        const wg = g.createLinearGradient(tx - 22, 0, tx + 22, 0);
        wg.addColorStop(0, 'rgba(84,84,84,0)');
        wg.addColorStop(0.5, 'rgba(160,160,160,0.55)');
        wg.addColorStop(1, 'rgba(84,84,84,0)');
        g.fillStyle = wg;
        g.fillRect(tx - 22, 0, 44, h);
      }

      // Glossy tar-sealed cracks (low roughness catches crisp sun streaks)
      g.strokeStyle = 'rgba(42,42,42,0.92)';
      g.lineWidth = 2.4;
      for (let ci = 0; ci < 4; ci++) {
        let cx = (180 + ((ci * 239) % (2048 - 360))) * 0.5;
        let cy = ((ci * 197) % 2048) * 0.5;
        g.beginPath();
        g.moveTo(cx, cy);
        for (let s = 0; s < 7; s++) {
          cx += (((ci + s) % 2 === 0 ? 1 : -1) * (16 + ((s * 29 + ci * 7) % 44))) * 0.5;
          cy += (34 + ((ci * 17 + s * 31) % 58)) * 0.5;
          g.lineTo(cx, cy);
        }
        g.stroke();
      }

      // Slightly glossier satin thermoplastic lane markings
      g.fillStyle = 'rgba(118,118,118,0.75)';
      g.fillRect(26, 0, 10, h);
      g.fillRect(w - 36, 0, 10, h);
      g.fillRect(w / 2 - 12, 0, 8, h);
      g.fillRect(w / 2 + 4, 0, 8, h);
      for (let dy = 30; dy < h; dy += 256) {
        g.fillRect(172, dy, 8, 130);
        g.fillRect(287, dy, 8, 130);
        g.fillRect(402, dy, 8, 130);
        g.fillRect(w - 180, dy, 8, 130);
        g.fillRect(w - 295, dy, 8, 130);
        g.fillRect(w - 410, dy, 8, 130);
      }
    },
    { srgb: false, repeatX: 1, repeatY, anisotropy, willReadFrequently: true }
  );

  const normalMap = makeNormalMapFromHeight(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      // Multi-scale crushed stone aggregate bump relief
      addMicroNoise(g, w, h, 145000, 0.30, 1);
      addMicroNoise(g, w, h, 38000, 0.16, 2);
      addMicroNoise(g, w, h, 9000, 0.08, 3);

      // Subtle shallow rut depressions along wheel tracks
      for (const tx of [92, 145, 207, 260, 322, 375, 437, 487, 537, 587, 650, 702, 765, 817, 880, 932]) {
        const rg = g.createLinearGradient(tx - 20, 0, tx + 20, 0);
        rg.addColorStop(0, 'rgba(128,128,128,0)');
        rg.addColorStop(0.5, 'rgba(92,92,92,0.45)');
        rg.addColorStop(1, 'rgba(128,128,128,0)');
        g.fillStyle = rg;
        g.fillRect(tx - 20, 0, 40, h);
      }

      // Recessed milled rumble-strip grooves along outer shoulders
      g.fillStyle = '#262626';
      for (let ry = 0; ry < h; ry += 26) {
        g.fillRect(10, ry, 12, 11);
        g.fillRect(w - 22, ry, 12, 11);
      }

      // Recessed longitudinal paving joint & crack valleys
      g.fillStyle = '#222222';
      g.fillRect(0, 510, w, 3);
      g.fillRect(w * 0.5 - 1, 0, 3, h);
      g.strokeStyle = '#181818';
      g.lineWidth = 2.6;
      for (let ci = 0; ci < 4; ci++) {
        let cx = (180 + ((ci * 239) % (2048 - 360))) * 0.5;
        let cy = ((ci * 197) % 2048) * 0.5;
        g.beginPath();
        g.moveTo(cx, cy);
        for (let s = 0; s < 7; s++) {
          cx += (((ci + s) % 2 === 0 ? 1 : -1) * (16 + ((s * 29 + ci * 7) % 44))) * 0.5;
          cy += (34 + ((ci * 17 + s * 31) % 58)) * 0.5;
          g.lineTo(cx, cy);
        }
        g.stroke();
      }

      // Recessed storm drain grate bars
      for (const gyBase of [240, 755]) {
        for (const mx of [47, w - 47]) {
          g.fillStyle = '#383838';
          g.fillRect(mx - 11, gyBase, 22, 31);
          for (let gy = gyBase + 4; gy <= gyBase + 26; gy += 5) {
            g.fillStyle = '#080808';
            g.fillRect(mx - 8, gy, 16, 2.5);
          }
        }
      }

      // Slightly raised thermoplastic paint thickness
      g.fillStyle = '#b4b4b4';
      g.fillRect(26, 0, 10, h);
      g.fillRect(w - 36, 0, 10, h);
      g.fillRect(w / 2 - 12, 0, 8, h);
      g.fillRect(w / 2 + 4, 0, 8, h);
      for (let dy = 30; dy < h; dy += 256) {
        g.fillRect(172, dy, 8, 130);
        g.fillRect(287, dy, 8, 130);
        g.fillRect(402, dy, 8, 130);
        g.fillRect(w - 180, dy, 8, 130);
        g.fillRect(w - 295, dy, 8, 130);
        g.fillRect(w - 410, dy, 8, 130);
      }
    },
    3.2,
    { repeatX: 1, repeatY, anisotropy }
  );

  const intersectionMap = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#24272c';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 72000, 0.115, 1);
      addMicroNoise(g, w, h, 18000, 0.065, 2);

      // Subtle central tire wear & oil darkening at busy junctions
      const hubWear = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.42);
      hubWear.addColorStop(0, 'rgba(10,11,14,0.34)');
      hubWear.addColorStop(1, 'rgba(10,11,14,0)');
      g.fillStyle = hubWear;
      g.fillRect(0, 0, w, h);

      // Crisp zebra crosswalk bars
      g.fillStyle = 'rgba(236,238,240,0.92)';
      for (let a = 72; a < w - 90; a += 86) {
        g.fillRect(a, 18, 48, 120);
        g.fillRect(a, h - 138, 48, 120);
        g.fillRect(18, a, 120, 48);
        g.fillRect(w - 138, a, 120, 48);
      }

      // Stop bars
      g.fillStyle = 'rgba(236,238,240,0.88)';
      g.fillRect(52, 4, w - 104, 10);
      g.fillRect(52, h - 14, w - 104, 10);
      g.fillRect(4, 52, 10, h - 104);
      g.fillRect(w - 14, 52, 10, h - 104);

      // Amber hatched box-junction border & subtle diagonals
      g.strokeStyle = 'rgba(232, 176, 42, 0.44)';
      g.lineWidth = 6;
      g.strokeRect(180, 180, w - 360, h - 360);
      g.save();
      g.beginPath();
      g.rect(180, 180, w - 360, h - 360);
      g.clip();
      g.strokeStyle = 'rgba(232, 176, 42, 0.22)';
      g.lineWidth = 4;
      for (let d = -w; d < w * 2; d += 84) {
        g.beginPath();
        g.moveTo(d, 180);
        g.lineTo(d + (h - 360), h - 180);
        g.stroke();
      }
      g.restore();
    },
    { srgb: true, anisotropy, willReadFrequently: true }
  );

  return { map, roughnessMap, normalMap, intersectionMap };
}

export function createHighwaySignTexture(
  anisotropy: number,
  arText = 'المسار الأيسر ◄   الساحة المفتوحة ▲   المسار الأيمن ►',
  enText = 'WEST LOOP  ·  OPEN ARENA  ·  EAST LOOP'
): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#07684b');
      bg.addColorStop(1, '#044732');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#f4faf7';
      g.lineWidth = 6;
      g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#ffffff';
      g.font = 'bold 25px sans-serif';
      g.textAlign = 'center';
      g.fillText(arText, w / 2, 54);
      g.fillStyle = '#ffd24a';
      g.font = 'bold 18px monospace';
      g.fillText(enText, w / 2, 96);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createGovernorateSignTexture(
  govName: string,
  subtitle: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#09243b');
      bg.addColorStop(1, '#0d3b5c');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#eab308';
      g.lineWidth = 5;
      g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = '#fde047';
      g.font = 'bold 30px sans-serif';
      g.textAlign = 'center';
      g.fillText(govName, w / 2, 56);
      g.fillStyle = '#e2f1ff';
      g.font = 'bold 19px sans-serif';
      g.fillText(subtitle, w / 2, 96);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createTollSignTexture(titleAr: string, subEn: string, anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0c2742');
      bg.addColorStop(1, '#071728');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#eab308';
      g.fillRect(0, 0, w, 10);
      g.fillRect(0, h - 10, w, 10);
      g.fillStyle = '#ffffff';
      g.font = 'bold 30px sans-serif';
      g.textAlign = 'center';
      g.fillText(titleAr, w / 2, 56);
      g.fillStyle = '#38bdf8';
      g.font = 'bold 18px monospace';
      g.fillText(subEn, w / 2, 96);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createBillboardTexture(
  headlineAr: string,
  subAr: string,
  bgHex1: string,
  bgHex2: string,
  accentHex: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    192,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, bgHex1);
      bg.addColorStop(1, bgHex2);
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = accentHex;
      g.lineWidth = 6;
      g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = accentHex;
      g.fillRect(24, 24, 18, h - 48);
      g.fillStyle = '#ffffff';
      g.font = 'bold 38px sans-serif';
      g.textAlign = 'center';
      g.fillText(headlineAr, w / 2 + 10, 88);
      g.fillStyle = '#fde68a';
      g.font = 'bold 24px sans-serif';
      g.fillText(subAr, w / 2 + 10, 140);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createCheckpointSignTexture(
  titleAr: string,
  subEn: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTex(
    640,
    160,
    (g, cw, ch) => {
      g.save();
      g.scale(0.5, 0.5);
      const w = 1280;
      const h = 320;
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#04122b');
      bg.addColorStop(0.5, '#0c2f6b');
      bg.addColorStop(1, '#04122b');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      // Brushed horizontal aluminum sheen lines
      g.fillStyle = 'rgba(255,255,255,0.03)';
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);

      // Red & Blue warning chevron sidebars
      for (let side = 0; side < 2; side++) {
        const sx = side === 0 ? 0 : w - 76;
        g.save();
        g.beginPath();
        g.rect(sx, 0, 76, h);
        g.clip();
        g.fillStyle = side === 0 ? '#dc2626' : '#1d4ed8';
        g.fillRect(sx, 0, 76, h);
        g.fillStyle = '#f8fafc';
        for (let cy = -64; cy < h + 64; cy += 48) {
          g.beginPath();
          g.moveTo(sx - 10, cy);
          g.lineTo(sx + 86, cy + (side === 0 ? 36 : -36));
          g.lineTo(sx + 86, cy + (side === 0 ? 56 : -16));
          g.lineTo(sx - 10, cy + 20);
          g.closePath();
          g.fill();
        }
        g.restore();
      }

      // Egyptian Eagle Crest Badge on left & Radar Speed Icon on right
      const drawBadge = (cx: number, cy: number, isRadar: boolean) => {
        g.save();
        g.beginPath();
        g.arc(cx, cy, 48, 0, Math.PI * 2);
        g.fillStyle = '#0f172a';
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = isRadar ? '#38bdf8' : '#facc15';
        g.stroke();
        if (isRadar) {
          g.strokeStyle = '#38bdf8';
          g.lineWidth = 4;
          for (const r of [14, 26, 36]) {
            g.beginPath();
            g.arc(cx, cy + 8, r, Math.PI * 1.15, Math.PI * 1.85);
            g.stroke();
          }
          g.fillStyle = '#ef4444';
          g.beginPath();
          g.arc(cx, cy + 12, 7, 0, Math.PI * 2);
          g.fill();
        } else {
          // Stylized Police Shield Star
          g.fillStyle = '#facc15';
          g.beginPath();
          g.moveTo(cx, cy - 30);
          g.lineTo(cx + 26, cy - 16);
          g.lineTo(cx + 22, cy + 14);
          g.lineTo(cx, cy + 32);
          g.lineTo(cx - 22, cy + 14);
          g.lineTo(cx - 26, cy - 16);
          g.closePath();
          g.fill();
          g.fillStyle = '#0c2f6b';
          g.font = 'bold 24px sans-serif';
          g.textAlign = 'center';
          g.fillText('★', cx, cy + 10);
        }
        g.restore();
      };
      drawBadge(148, h / 2, false);
      drawBadge(w - 148, h / 2, true);

      // Gold double-frame border + corner rivets
      g.strokeStyle = '#facc15';
      g.lineWidth = 7;
      g.strokeRect(86, 14, w - 172, h - 28);
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.lineWidth = 2;
      g.strokeRect(98, 24, w - 196, h - 48);

      g.fillStyle = '#ffffff';
      g.shadowColor = 'rgba(0,0,0,0.65)';
      g.shadowBlur = 10;
      g.font = 'bold 62px sans-serif';
      g.textAlign = 'center';
      g.fillText(titleAr, w / 2, 134);

      g.fillStyle = '#fde047';
      g.font = 'bold 36px monospace';
      g.fillText(subEn, w / 2, 218);
      g.shadowBlur = 0;
      g.restore();

      // Subtle weathered metal surface grain
      addMicroNoise(g, cw, ch, 1800, 0.08, 1);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createFuelBrandTexture(
  titleAr: string,
  subAr: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#064e3b');
      bg.addColorStop(1, '#022c22');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#10b981';
      g.fillRect(0, 0, w, 24);
      g.fillRect(0, h - 24, w, 24);
      g.fillStyle = '#ffffff';
      g.font = 'bold 58px sans-serif';
      g.textAlign = 'center';
      g.fillText(titleAr, w / 2, 118);
      g.fillStyle = '#a7f3d0';
      g.font = 'bold 36px sans-serif';
      g.fillText(subAr, w / 2, 194);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createSidewalkTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#8b8880';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 36000, 0.085, 1);
      addMicroNoise(g, w, h, 8000, 0.05, 2);

      // Interlocking granite paving slabs with subtle sand-filled mortar joints
      g.strokeStyle = 'rgba(38,35,30,0.62)';
      g.lineWidth = 4;
      for (let i = 0; i <= w; i += 128) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, h);
        g.moveTo(0, i);
        g.lineTo(w, i);
        g.stroke();
      }
      g.strokeStyle = 'rgba(255,250,238,0.22)';
      g.lineWidth = 2.5;
      for (let x = 6; x < w; x += 128) {
        for (let y = 6; y < h; y += 128) {
          g.strokeRect(x, y, 116, 116);
        }
      }
    },
    { srgb: true, repeatX: 12, repeatY: 12, anisotropy }
  );
}

export function createCarbonTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#090b0f';
      g.fillRect(0, 0, w, h);
      const cell = 16;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const diag = (((x / cell) + (y / cell)) % 4 + 4) % 4;
          const over = diag < 2;
          const gr = over
            ? g.createLinearGradient(x, y, x, y + cell)
            : g.createLinearGradient(x, y, x + cell, y);
          if (over) {
            gr.addColorStop(0.0, '#10141b');
            gr.addColorStop(0.28, '#2d3542');
            gr.addColorStop(0.5, '#465164');
            gr.addColorStop(0.72, '#242b36');
            gr.addColorStop(1.0, '#0a0d12');
          } else {
            gr.addColorStop(0.0, '#080a0e');
            gr.addColorStop(0.32, '#1d222c');
            gr.addColorStop(0.52, '#2c3442');
            gr.addColorStop(0.76, '#141820');
            gr.addColorStop(1.0, '#07090c');
          }
          g.fillStyle = gr;
          g.fillRect(x, y, cell, cell);
          // Fine individual carbon filaments inside each tow bundle
          g.fillStyle = over ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.035)';
          for (let f = 2; f < cell - 1; f += 3) {
            if (over) g.fillRect(x + f, y + 1, 1, cell - 2);
            else g.fillRect(x + 1, y + f, cell - 2, 1);
          }
          g.strokeStyle = 'rgba(0,0,0,0.45)';
          g.lineWidth = 1;
          g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        }
      }
    },
    { srgb: true, repeatX: 8, repeatY: 8, anisotropy }
  );
}

export function createCarbonNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#404040';
      g.fillRect(0, 0, w, h);
      const cell = 16;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const diag = (((x / cell) + (y / cell)) % 4 + 4) % 4;
          const over = diag < 2;
          const gr = over
            ? g.createLinearGradient(x, y, x, y + cell)
            : g.createLinearGradient(x, y, x + cell, y);
          gr.addColorStop(0.0, '#505050');
          gr.addColorStop(0.5, over ? '#e8e8e8' : '#b8b8b8');
          gr.addColorStop(1.0, '#505050');
          g.fillStyle = gr;
          g.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
          g.fillStyle = 'rgba(255,255,255,0.12)';
          for (let f = 2; f < cell - 1; f += 3) {
            if (over) g.fillRect(x + f, y + 1, 1, cell - 2);
            else g.fillRect(x + 1, y + f, cell - 2, 1);
          }
        }
      }
    },
    1.55,
    { repeatX: 8, repeatY: 8, anisotropy }
  );
}

export function createTireTreadTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      // Rich vulcanized carbon-black sidewall rubber vs road-scrubbed matte charcoal silica tread
      g.fillStyle = '#171a20';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 22000, 0.042, 1);

      const swTop = Math.round(h * 0.22);
      const swBot = Math.round(h * 0.78);
      g.fillStyle = '#14171c';
      g.fillRect(0, swTop, w, swBot - swTop);

      // Subtle silica road-contact sheen (realistic warm-cool dusty charcoal across rolling tread crown)
      const crownGrad = g.createLinearGradient(0, swTop, 0, swBot);
      crownGrad.addColorStop(0.0, 'rgba(32,36,44,0.0)');
      crownGrad.addColorStop(0.11, 'rgba(130,136,146,0.12)');
      crownGrad.addColorStop(0.32, 'rgba(155,160,168,0.17)');
      crownGrad.addColorStop(0.5, 'rgba(168,172,180,0.20)');
      crownGrad.addColorStop(0.68, 'rgba(155,160,168,0.17)');
      crownGrad.addColorStop(0.89, 'rgba(130,136,146,0.12)');
      crownGrad.addColorStop(1.0, 'rgba(32,36,44,0.0)');
      g.fillStyle = crownGrad;
      g.fillRect(0, swTop, w, swBot - swTop);

      // Ultra-fine radial velvet sidewall micro-ribs (real Michelin/Pirelli sidewall texture)
      for (let x = 0; x < w; x += 4) {
        g.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.20)';
        g.fillRect(x, h * 0.045, 1.5, h * 0.165);
        g.fillRect(x, h * 0.79, 1.5, h * 0.165);
      }

      // Soft concentric sidewall rim-protector & shoulder bevel bands
      for (const sy of [h * 0.032, h * 0.072, h * 0.132, h * 0.195, h * 0.805, h * 0.868, h * 0.928, h * 0.968]) {
        g.fillStyle = 'rgba(255,255,255,0.075)';
        g.fillRect(0, sy, w, 3);
        g.fillStyle = 'rgba(0,0,0,0.48)';
        g.fillRect(0, sy + 3, w, 4);
      }

      // Sculpted staggered asymmetric shoulder blocks with chamfered corners
      const blockStep = 64;
      for (let x = -blockStep; x < w + blockStep; x += blockStep) {
        // Raised shoulder lug slight top highlight
        g.fillStyle = 'rgba(210,218,228,0.045)';
        g.beginPath();
        g.moveTo(x + 18, swTop + 4);
        g.lineTo(x + 54, swTop + 4);
        g.lineTo(x + 60, swTop + 86);
        g.lineTo(x + 26, swTop + 86);
        g.closePath();
        g.fill();

        g.beginPath();
        g.moveTo(x + 6, swBot - 86);
        g.lineTo(x + 42, swBot - 86);
        g.lineTo(x + 36, swBot - 4);
        g.lineTo(x + 0, swBot - 4);
        g.closePath();
        g.fill();

        // Deep tapered lateral shoulder drainage slots
        g.strokeStyle = '#07090c';
        g.lineWidth = 10;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x + 8, swTop - 2);
        g.lineTo(x + 24, swTop + 88);
        g.moveTo(x + 44, swBot - 88);
        g.lineTo(x + 34, swBot + 2);
        g.stroke();

        // Fine outer-shoulder grip chamfer siping
        g.strokeStyle = 'rgba(7,9,12,0.88)';
        g.lineWidth = 3.5;
        g.beginPath();
        g.moveTo(x + 34, swTop + 14);
        g.lineTo(x + 46, swTop + 68);
        g.moveTo(x + 18, swBot - 68);
        g.lineTo(x + 12, swBot - 14);
        g.stroke();
      }

      // 4 deep circumferential rain drainage channels with subtle beveled lips & TWI wear bars
      for (const gy of [0.322, 0.432, 0.568, 0.678]) {
        const cy = h * gy;
        g.fillStyle = '#06080b';
        g.fillRect(0, cy - 12, w, 24);
        g.fillStyle = 'rgba(180,190,205,0.065)';
        g.fillRect(0, cy - 14, w, 2);
        g.fillRect(0, cy + 12, w, 2);
        // Molded tread-wear indicator bridges inside grooves
        g.fillStyle = '#181c22';
        for (let bx = 96; bx < w; bx += 256) {
          g.fillRect(bx, cy - 9, 10, 18);
        }
      }

      // Continuous stiff center handling rib subtle road-worn shine
      g.fillStyle = 'rgba(195,204,218,0.06)';
      g.fillRect(0, h * 0.456, w, h * 0.088);

      // Swept asymmetric water-evacuation grooves across intermediate ribs
      g.strokeStyle = '#07090c';
      g.lineWidth = 9;
      g.lineCap = 'round';
      for (let x = -w; x < w * 2; x += 64) {
        g.beginPath();
        g.moveTo(x + 4, h * 0.336);
        g.lineTo(x + 34, h * 0.422);
        g.moveTo(x + 18, h * 0.664);
        g.lineTo(x + 48, h * 0.578);
        g.stroke();
      }
      // Fine micro-sipes for authentic close-up rubber tread detail
      g.strokeStyle = 'rgba(6,8,11,0.85)';
      g.lineWidth = 3;
      for (let x = -w; x < w * 2; x += 32) {
        g.beginPath();
        g.moveTo(x + 14, h * 0.352);
        g.lineTo(x + 28, h * 0.408);
        g.moveTo(x + 6, h * 0.648);
        g.lineTo(x + 20, h * 0.592);
        g.stroke();
      }
      // Subtle center-rib alternating bite notches
      g.fillStyle = '#090b0f';
      for (let x = 0; x < w; x += 64) {
        g.beginPath();
        g.moveTo(x + 10, h * 0.456);
        g.lineTo(x + 18, h * 0.456);
        g.lineTo(x + 24, h * 0.486);
        g.lineTo(x + 16, h * 0.486);
        g.closePath();
        g.fill();

        g.beginPath();
        g.moveTo(x + 42, h * 0.544);
        g.lineTo(x + 50, h * 0.544);
        g.lineTo(x + 56, h * 0.514);
        g.lineTo(x + 48, h * 0.514);
        g.closePath();
        g.fill();
      }
    },
    { srgb: true, repeatX: 4, repeatY: 1, anisotropy }
  );
}

export function createTireTreadNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#dcdcdc';
      g.fillRect(0, 0, w, h);
      const swTop = Math.round(h * 0.22);
      const swBot = Math.round(h * 0.78);

      // Fine molded radial sidewall velvet ridges
      for (let x = 0; x < w; x += 4) {
        g.fillStyle = x % 8 === 0 ? '#e6e6e6' : '#c0c0c0';
        g.fillRect(x, h * 0.045, 1.5, h * 0.165);
        g.fillRect(x, h * 0.79, 1.5, h * 0.165);
      }

      // Soft concentric sidewall rim-protector & shoulder bevels
      for (const sy of [h * 0.032, h * 0.072, h * 0.132, h * 0.195, h * 0.805, h * 0.868, h * 0.928, h * 0.968]) {
        g.fillStyle = '#969696';
        g.fillRect(0, sy, w, 6);
      }

      // Tapered lateral shoulder drainage slots matching albedo exactly
      const blockStep = 64;
      g.strokeStyle = '#323232';
      g.lineWidth = 10;
      g.lineCap = 'round';
      for (let x = -blockStep; x < w + blockStep; x += blockStep) {
        g.beginPath();
        g.moveTo(x + 8, swTop - 2);
        g.lineTo(x + 24, swTop + 88);
        g.moveTo(x + 44, swBot - 88);
        g.lineTo(x + 34, swBot + 2);
        g.stroke();
      }
      g.strokeStyle = '#606060';
      g.lineWidth = 3.5;
      for (let x = -blockStep; x < w + blockStep; x += blockStep) {
        g.beginPath();
        g.moveTo(x + 34, swTop + 14);
        g.lineTo(x + 46, swTop + 68);
        g.moveTo(x + 18, swBot - 68);
        g.lineTo(x + 12, swBot - 14);
        g.stroke();
      }

      // 4 deep circumferential rain drainage grooves with soft chamfered shoulders
      for (const gy of [0.322, 0.432, 0.568, 0.678]) {
        const cy = h * gy;
        g.fillStyle = '#7a7a7a';
        g.fillRect(0, cy - 15, w, 30);
        g.fillStyle = '#242424';
        g.fillRect(0, cy - 11, w, 22);
        g.fillStyle = '#787878';
        for (let bx = 96; bx < w; bx += 256) {
          g.fillRect(bx, cy - 9, 10, 18);
        }
      }

      // Swept asymmetric drainage grooves & micro-sipes
      g.strokeStyle = '#2c2c2c';
      g.lineWidth = 9;
      g.lineCap = 'round';
      for (let x = -w; x < w * 2; x += 64) {
        g.beginPath();
        g.moveTo(x + 4, h * 0.336);
        g.lineTo(x + 34, h * 0.422);
        g.moveTo(x + 18, h * 0.664);
        g.lineTo(x + 48, h * 0.578);
        g.stroke();
      }
      g.strokeStyle = '#585858';
      g.lineWidth = 3;
      for (let x = -w; x < w * 2; x += 32) {
        g.beginPath();
        g.moveTo(x + 14, h * 0.352);
        g.lineTo(x + 28, h * 0.408);
        g.moveTo(x + 6, h * 0.648);
        g.lineTo(x + 20, h * 0.592);
        g.stroke();
      }
      g.fillStyle = '#484848';
      for (let x = 0; x < w; x += 64) {
        g.fillRect(x + 10, h * 0.456, 9, h * 0.030);
        g.fillRect(x + 42, h * 0.514, 9, h * 0.030);
      }
    },
    2.8,
    { repeatX: 4, repeatY: 1, anisotropy }
  );
}

/** Isotropic molded carbon-black rubber micro-stipple normal map (zero fake wavy banding). */
export function createTireRubberGrainNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      const img = g.createImageData(w, h);
      const d = img.data;
      let seed = 0x3b91f427;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const fine = ((seed >>> 24) & 0x3f) - 32;
          // Subtle isotropic molded micro-pore cluster without horizontal stripes
          const pore = Math.sin(x * 0.62 + y * 0.37) * Math.cos(y * 0.58 - x * 0.29) * 5;
          const val = Math.max(0, Math.min(255, Math.round(128 + fine * 0.72 + pore)));
          const idx = (y * w + x) * 4;
          d[idx] = val;
          d[idx + 1] = val;
          d[idx + 2] = val;
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    },
    0.65,
    { repeatX: 8, repeatY: 8, anisotropy }
  );
}

export function createTireRoughnessMap(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      // Calibrated dry vulcanized rubber (paired with material roughness = 1.0):
      // sidewall ~0.70..0.79 (velvet-satin rubber, zero plastic shine), tread crown ~0.85..0.93, grooves ~0.97
      g.fillStyle = '#bcbcbc';
      g.fillRect(0, 0, w, h);
      const swTop = Math.round(h * 0.22);
      const swBot = Math.round(h * 0.78);
      g.fillStyle = '#e2e2e2';
      g.fillRect(0, swTop, w, swBot - swTop);

      // Subtle scrubbed silica contact patch variation along center handling ribs
      const crownRough = g.createLinearGradient(0, swTop, 0, swBot);
      crownRough.addColorStop(0.0, 'rgba(232,232,232,0.35)');
      crownRough.addColorStop(0.28, 'rgba(208,208,208,0.28)');
      crownRough.addColorStop(0.5, 'rgba(196,196,196,0.34)');
      crownRough.addColorStop(0.72, 'rgba(208,208,208,0.28)');
      crownRough.addColorStop(1.0, 'rgba(232,232,232,0.35)');
      g.fillStyle = crownRough;
      g.fillRect(0, swTop, w, swBot - swTop);

      // Fine matte radial sidewall micro-ribs alternating against satin rubber
      for (let x = 0; x < w; x += 4) {
        g.fillStyle = x % 8 === 0 ? 'rgba(164,164,164,0.40)' : 'rgba(220,220,220,0.40)';
        g.fillRect(x, h * 0.045, 1.5, h * 0.165);
        g.fillRect(x, h * 0.79, 1.5, h * 0.165);
      }

      // Dead-matte recessed drainage grooves
      g.fillStyle = '#f8f8f8';
      for (const gy of [0.322, 0.432, 0.568, 0.678]) {
        g.fillRect(0, h * gy - 12, w, 24);
      }
      // Matte lateral shoulder slots matching tire tread texture
      const blockStep = 64;
      g.strokeStyle = '#f6f6f6';
      g.lineWidth = 10;
      g.lineCap = 'round';
      for (let x = -blockStep; x < w + blockStep; x += blockStep) {
        g.beginPath();
        g.moveTo(x + 8, swTop - 2);
        g.lineTo(x + 24, swTop + 88);
        g.moveTo(x + 44, swBot - 88);
        g.lineTo(x + 34, swBot + 2);
        g.stroke();
      }
      // Subtle satin bead rim-protector lip & outer sidewall shoulder band (never glossy plastic)
      g.fillStyle = '#a8a8a8';
      g.fillRect(0, h * 0.032, w, 20);
      g.fillRect(0, h * 0.946, w, 20);
      g.fillStyle = '#b4b4b4';
      g.fillRect(0, h * 0.088, w, 48);
      g.fillRect(0, h * 0.858, w, 48);
    },
    { srgb: false, repeatX: 4, repeatY: 1, anisotropy }
  );
}

export function createWheelBlurTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      g.clearRect(0, 0, w, h);
      const rad = g.createRadialGradient(cx, cy, 42, cx, cy, 246);
      rad.addColorStop(0.0, 'rgba(255,255,255,0)');
      rad.addColorStop(0.24, 'rgba(232,238,248,0.28)');
      rad.addColorStop(0.68, 'rgba(218,226,238,0.34)');
      rad.addColorStop(0.92, 'rgba(205,215,228,0.18)');
      rad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = rad;
      g.beginPath();
      g.arc(cx, cy, 246, 0, Math.PI * 2);
      g.fill();

      // Machined spun-metal concentric motion-blur streaks
      for (let r = 64; r < 236; r += 6) {
        g.strokeStyle = r % 12 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(18,22,28,0.18)';
        g.lineWidth = 2.2;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      // Crisp outer machined lip streak
      g.strokeStyle = 'rgba(255,255,255,0.44)';
      g.lineWidth = 4.5;
      g.beginPath();
      g.arc(cx, cy, 238, 0, Math.PI * 2);
      g.stroke();
    },
    { srgb: true, clamp: true }
  );
}

export function createWaterNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    256,
    256,
    (g) => {
      const cw = g.canvas.width;
      const ch = g.canvas.height;
      const img = g.createImageData(cw, ch);
      const d = img.data;
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const u = (x / cw) * Math.PI * 2;
          const v = (y / ch) * Math.PI * 2;
          const hVal =
            Math.sin(u * 3 + v * 2) * 0.25 +
            Math.cos(u * 5 - v * 4) * 0.2 +
            Math.sin(u * 9 + v * 7) * 0.12 +
            Math.cos(u * 13 - v * 11) * 0.08 +
            Math.sin(u * 17 + v * 3 + Math.sin(v * 2)) * 0.06 +
            Math.cos(u * 4 - v * 19 + Math.sin(u * 3)) * 0.06 +
            Math.sin(u * 23 + v * 29) * 0.035;
          const gray = Math.max(0, Math.min(255, Math.round((hVal * 0.5 + 0.5) * 255)));
          const idx = (y * cw + x) * 4;
          d[idx] = gray;
          d[idx + 1] = gray;
          d[idx + 2] = gray;
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    },
    1.9,
    { repeatX: 48, repeatY: 24, anisotropy }
  );
}

export function createSandTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#d7be91';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 14000, 0.05, 1);
      g.strokeStyle = 'rgba(176,148,104,0.22)';
      g.lineWidth = 4;
      for (let y = 12; y < h; y += 26) {
        g.beginPath();
        for (let x = 0; x <= w; x += 32) {
          const wy = y + Math.sin((x / w) * Math.PI * 4 + y * 0.1) * 4;
          if (x === 0) g.moveTo(x, wy);
          else g.lineTo(x, wy);
        }
        g.stroke();
      }
    },
    { srgb: true, repeatX: 80, repeatY: 3, anisotropy }
  );
}

export function createMetallicFlakeNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      const img = g.createImageData(w, h);
      const d = img.data;
      let seed = 0x51a7c93d;
      for (let y = 0; y < h; y++) {
        const yOff = y * w;
        for (let x = 0; x < w; x++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const rnd = ((seed >>> 24) & 0xff) / 255;
          // Ultra-subtle isotropic micro-flake variance (never distorts clearcoat mirror reflections)
          const flake = rnd > 0.84 ? (rnd - 0.84) * 42 : (rnd - 0.5) * 6;
          const val = Math.max(114, Math.min(142, Math.round(128 + flake)));
          const idx = (yOff + x) * 4;
          d[idx] = val;
          d[idx + 1] = val;
          d[idx + 2] = val;
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    },
    0.16,
    { repeatX: 28, repeatY: 28, anisotropy }
  );
}

export function createBrakeRotorTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const rad = g.createRadialGradient(cx, cy, 74, cx, cy, 250);
      rad.addColorStop(0.0, '#3a414c');
      rad.addColorStop(0.24, '#9ea7b3');
      rad.addColorStop(0.54, '#ccd4de');
      rad.addColorStop(0.82, '#9ca5b2');
      rad.addColorStop(0.95, '#6c7280');
      rad.addColorStop(1.0, '#444b57');
      g.fillStyle = rad;
      g.fillRect(0, 0, w, h);

      // Subtle heat-tempered blue-bronze swept ring along outer friction edge
      const heat = g.createRadialGradient(cx, cy, 198, cx, cy, 250);
      heat.addColorStop(0.0, 'rgba(110,130,175,0)');
      heat.addColorStop(0.55, 'rgba(128,118,148,0.16)');
      heat.addColorStop(0.85, 'rgba(92,118,162,0.22)');
      heat.addColorStop(1.0, 'rgba(40,46,58,0.38)');
      g.fillStyle = heat;
      g.fillRect(0, 0, w, h);

      // Fine lathe-turned concentric pad-swept steel micro-grooves
      for (let r = 88; r < 246; r += 2) {
        g.strokeStyle = r % 4 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(12,15,20,0.20)';
        g.lineWidth = 1.1;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }

      // Swept J-hook & curved motorsport gas-evacuation cooling slots
      g.lineCap = 'round';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        g.strokeStyle = 'rgba(232,238,248,0.32)';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102);
        g.quadraticCurveTo(
          cx + Math.cos(a + 0.14) * 172,
          cy + Math.sin(a + 0.14) * 172,
          cx + Math.cos(a + 0.28) * 234,
          cy + Math.sin(a + 0.28) * 234
        );
        g.stroke();

        g.strokeStyle = '#0e1116';
        g.lineWidth = 4.6;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102);
        g.quadraticCurveTo(
          cx + Math.cos(a + 0.14) * 172,
          cy + Math.sin(a + 0.14) * 172,
          cx + Math.cos(a + 0.28) * 234,
          cy + Math.sin(a + 0.28) * 234
        );
        g.stroke();
      }

      // Beveled cross-drilled cooling holes with machined countersink rims
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
        for (let k = 0; k < 4; k++) {
          const r = 112 + k * 31;
          const ang = a + k * 0.11 + 0.08;
          const hx = cx + Math.cos(ang) * r;
          const hy = cy + Math.sin(ang) * r;
          g.fillStyle = 'rgba(238,244,252,0.58)';
          g.beginPath();
          g.arc(hx, hy, 7.6, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#0c0f14';
          g.beginPath();
          g.arc(hx, hy, 5.2, 0, Math.PI * 2);
          g.fill();
        }
      }

      // Anodized gunmetal 2-piece floating rotor hat bell
      const hatGrad = g.createRadialGradient(cx, cy, 16, cx, cy, 88);
      hatGrad.addColorStop(0, '#141820');
      hatGrad.addColorStop(0.66, '#262d38');
      hatGrad.addColorStop(1, '#161b22');
      g.fillStyle = hatGrad;
      g.beginPath();
      g.arc(cx, cy, 88, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#737d8e';
      g.lineWidth = 4;
      g.stroke();

      // 10 stainless 2-piece floating rotor bobbin bolts around anodized aluminum hat
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        const bx = cx + Math.cos(a) * 95;
        const by = cy + Math.sin(a) * 95;
        g.fillStyle = '#e8eff8';
        g.beginPath();
        g.arc(bx, by, 5.6, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#0f1217';
        g.lineWidth = 1.6;
        g.stroke();
      }
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createBrakeRotorNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      g.fillStyle = '#d4d4d4';
      g.fillRect(0, 0, w, h);
      for (let r = 88; r < 246; r += 2) {
        g.strokeStyle = r % 4 === 0 ? '#f0f0f0' : '#a8a8a8';
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.strokeStyle = '#141414';
      g.lineWidth = 5.2;
      g.lineCap = 'round';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102);
        g.quadraticCurveTo(
          cx + Math.cos(a + 0.14) * 172,
          cy + Math.sin(a + 0.14) * 172,
          cx + Math.cos(a + 0.28) * 234,
          cy + Math.sin(a + 0.28) * 234
        );
        g.stroke();
      }
      g.fillStyle = '#101010';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
        for (let k = 0; k < 4; k++) {
          const r = 112 + k * 31;
          const ang = a + k * 0.11 + 0.08;
          g.beginPath();
          g.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 6.2, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Hat recess & stainless floating bobbin bolt heads
      g.strokeStyle = '#565656';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy, 88, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#f8f8f8';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        g.beginPath();
        g.arc(cx + Math.cos(a) * 95, cy + Math.sin(a) * 95, 5.8, 0, Math.PI * 2);
        g.fill();
      }
    },
    3.1,
    { anisotropy }
  );
}

export function createHoneycombGrilleTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#040608';
      g.fillRect(0, 0, w, h);
      const step = 16;
      for (let y = 0; y <= h + step; y += step * 0.75) {
        const row = Math.round(y / (step * 0.75));
        const ox = row % 2 === 0 ? 0 : step * 0.5;
        for (let x = -step; x <= w + step; x += step) {
          g.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + Math.PI / 6;
            const px = x + ox + Math.cos(a) * (step * 0.52);
            const py = y + Math.sin(a) * (step * 0.52);
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.closePath();
          g.strokeStyle = '#485264';
          g.lineWidth = 3.0;
          g.stroke();
          g.strokeStyle = '#1c222b';
          g.lineWidth = 1.2;
          g.stroke();
        }
      }
    },
    { srgb: true, repeatX: 5, repeatY: 2.5, anisotropy }
  );
}

export function createTireSidewallTexture(anisotropy: number): THREE.CanvasTexture {
  const drawEmbossedArcText = (
    g: CanvasRenderingContext2D,
    text: string,
    cx: number,
    cy: number,
    radius: number,
    centerAngle: number,
    charStep: number,
    faceColor = 'rgba(78,86,98,0.94)'
  ) => {
    const startAngle = centerAngle - ((text.length - 1) * charStep) / 2;
    for (let i = 0; i < text.length; i++) {
      const a = startAngle + i * charStep;
      g.save();
      g.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      g.rotate(a + Math.PI / 2);
      // Molded rubber drop shadow + subtle top bevel highlight for authentic 3D sidewall lettering
      g.fillStyle = 'rgba(0,0,0,0.68)';
      g.fillText(text[i], 1.4, 1.8);
      g.fillStyle = 'rgba(130,140,154,0.22)';
      g.fillText(text[i], -0.6, -0.7);
      g.fillStyle = faceColor;
      g.fillText(text[i], 0, 0);
      g.restore();
    }
  };

  return makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      g.clearRect(0, 0, w, h);

      // Rich carbon-black radial vulcanized rubber ring matching the contoured sidewall geometry
      const rubberRing = g.createRadialGradient(cx, cy, 288, cx, cy, 510);
      rubberRing.addColorStop(0.0, 'rgba(11,13,17,0.99)');
      rubberRing.addColorStop(0.14, 'rgba(18,21,27,0.99)');
      rubberRing.addColorStop(0.45, 'rgba(16,19,24,0.99)');
      rubberRing.addColorStop(0.84, 'rgba(13,16,21,0.97)');
      rubberRing.addColorStop(0.95, 'rgba(13,16,21,0.52)');
      rubberRing.addColorStop(1.0, 'rgba(13,16,21,0)');
      g.fillStyle = rubberRing;
      g.beginPath();
      g.arc(cx, cy, 510, 0, Math.PI * 2);
      g.arc(cx, cy, 288, 0, Math.PI * 2, true);
      g.fill();

      // Subtle molded rubber stipple around the sidewall face
      g.fillStyle = 'rgba(255,255,255,0.022)';
      let seed = 0x51a7c3d9;
      for (let i = 0; i < 6000; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const ang = ((seed >>> 16) / 65536) * Math.PI * 2;
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const rad = 300 + ((seed >>> 16) / 65536) * 195;
        g.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 1.8, 1.8);
      }

      // Delicate molded radial velvet sidewall ridges (authentic Michelin/Pirelli premium band)
      for (let i = 0; i < 480; i++) {
        const a = (i / 480) * Math.PI * 2;
        g.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.34)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 364, cy + Math.sin(a) * 364);
        g.lineTo(cx + Math.cos(a) * 488, cy + Math.sin(a) * 488);
        g.stroke();
      }

      // Raised outer shoulder tread wrap-around lugs for realistic 3/4 & side views
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        g.save();
        g.translate(cx + Math.cos(a) * 494, cy + Math.sin(a) * 494);
        g.rotate(a);
        g.fillStyle = 'rgba(0,0,0,0.62)';
        g.fillRect(-10, -8, 22, 16);
        g.fillStyle = 'rgba(38,44,54,0.88)';
        g.fillRect(-8, -6, 16, 12);
        g.restore();
      }

      // Soft concentric bead seat, rim-protector flange, and shoulder contour highlights
      for (const [r, lw, alpha] of [
        [352, 5.6, 0.17],
        [382, 3.4, 0.13],
        [474, 4.4, 0.16],
        [490, 2.6, 0.10],
      ] as const) {
        g.strokeStyle = `rgba(215,225,240,${alpha})`;
        g.lineWidth = lw;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }

      // Molded inner sidewall shadow groove between bead and lettering band
      g.strokeStyle = 'rgba(0,0,0,0.62)';
      g.lineWidth = 5.5;
      g.beginPath();
      g.arc(cx, cy, 376, 0, Math.PI * 2);
      g.stroke();

      // Crisp embossed raised-rubber brand & tire specification arcs
      g.font = 'bold 35px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      drawEmbossedArcText(g, 'PILOT SPORT 4S', cx, cy, 434, -Math.PI / 2, 0.064, 'rgba(104,114,128,0.97)');
      drawEmbossedArcText(g, 'PILOT SPORT 4S', cx, cy, 434, Math.PI / 2, 0.064, 'rgba(104,114,128,0.97)');

      g.font = 'bold 25px sans-serif';
      drawEmbossedArcText(g, '305/30 ZR20 103Y', cx, cy, 434, 0, 0.052, 'rgba(86,96,110,0.95)');
      drawEmbossedArcText(g, '305/30 ZR20 103Y', cx, cy, 434, Math.PI, 0.052, 'rgba(86,96,110,0.95)');

      // Crisp performance accent bars framing the brand lettering
      for (const baseAngle of [-Math.PI / 2, Math.PI / 2]) {
        for (const offset of [-0.54, 0.54]) {
          const a = baseAngle + offset;
          g.save();
          g.translate(cx + Math.cos(a) * 434, cy + Math.sin(a) * 434);
          g.rotate(a + Math.PI / 2);
          g.fillStyle = 'rgba(122,132,146,0.56)';
          g.fillRect(-14, -4, 28, 8);
          g.restore();
        }
      }

      // Authentic subtle UTQG spec stampings in inner band
      g.font = 'bold 17px sans-serif';
      drawEmbossedArcText(g, 'TREADWEAR 300  TRACTION AA  TEMP A', cx, cy, 398, -Math.PI / 4, 0.032, 'rgba(68,76,88,0.88)');
      drawEmbossedArcText(g, 'DOT  EXTRA LOAD  RADIAL TUBELESS', cx, cy, 398, (3 * Math.PI) / 4, 0.032, 'rgba(68,76,88,0.88)');
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createLicensePlateTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      // Embossed aluminum reflective plate base
      const plateGrad = g.createLinearGradient(0, 0, 0, h);
      plateGrad.addColorStop(0, '#f8fafc');
      plateGrad.addColorStop(0.5, '#eef2f6');
      plateGrad.addColorStop(1, '#dce3ec');
      g.fillStyle = plateGrad;
      g.fillRect(0, 0, w, h);

      // Top international sky-blue band
      const topGrad = g.createLinearGradient(0, 0, w, 0);
      topGrad.addColorStop(0, '#0a4a99');
      topGrad.addColorStop(0.5, '#0f5ec2');
      topGrad.addColorStop(1, '#0a4a99');
      g.fillStyle = topGrad;
      g.fillRect(0, 0, w, 36);

      g.fillStyle = '#ffffff';
      g.font = 'bold 21px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FARES   ·   RACING   ·   01', w * 0.5, 19);

      // Brushed border frame & corner mounting screws
      g.strokeStyle = '#181c22';
      g.lineWidth = 7;
      g.strokeRect(3.5, 3.5, w - 7, h - 7);
      g.strokeStyle = '#94a3b8';
      g.lineWidth = 2;
      g.strokeRect(9, 9, w - 18, h - 18);

      for (const [sx, sy] of [
        [24, 24],
        [w - 24, 24],
        [24, h - 24],
        [w - 24, h - 24],
      ]) {
        g.fillStyle = '#64748b';
        g.beginPath();
        g.arc(sx, sy, 4.5, 0, Math.PI * 2);
        g.fill();
      }

      // Crisp stamped plate serial with subtle drop embossing
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.font = 'bold 58px monospace';
      g.fillText('FARES 01', w * 0.5 + 2, 86 + 2);
      g.fillStyle = '#0f172a';
      g.fillText('FARES 01', w * 0.5, 86);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createCustomPlateTexture(text: string, anisotropy: number): THREE.CanvasTexture {
  const clean = (text || 'FARES 01').trim().toUpperCase().slice(0, 10) || 'FARES 01';
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      const plateGrad = g.createLinearGradient(0, 0, 0, h);
      plateGrad.addColorStop(0, '#f8fafc');
      plateGrad.addColorStop(0.5, '#eef2f6');
      plateGrad.addColorStop(1, '#dce3ec');
      g.fillStyle = plateGrad;
      g.fillRect(0, 0, w, h);

      const topGrad = g.createLinearGradient(0, 0, w, 0);
      topGrad.addColorStop(0, '#0a4a99');
      topGrad.addColorStop(0.5, '#0f5ec2');
      topGrad.addColorStop(1, '#0a4a99');
      g.fillStyle = topGrad;
      g.fillRect(0, 0, w, 36);

      g.fillStyle = '#ffffff';
      g.font = 'bold 21px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FARES   ·   VIP   ·   01', w * 0.5, 19);

      g.strokeStyle = '#181c22';
      g.lineWidth = 7;
      g.strokeRect(3.5, 3.5, w - 7, h - 7);
      g.strokeStyle = '#94a3b8';
      g.lineWidth = 2;
      g.strokeRect(9, 9, w - 18, h - 18);

      for (const [sx, sy] of [
        [24, 24],
        [w - 24, 24],
        [24, h - 24],
        [w - 24, h - 24],
      ]) {
        g.fillStyle = '#64748b';
        g.beginPath();
        g.arc(sx, sy, 4.5, 0, Math.PI * 2);
        g.fill();
      }

      const fontSize = clean.length > 8 ? 46 : clean.length > 6 ? 52 : 58;
      g.font = `bold ${fontSize}px monospace`;
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillText(clean, w * 0.5 + 2, 86 + 2);
      g.fillStyle = '#0f172a';
      g.fillText(clean, w * 0.5, 86);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createPyramidStoneTextures(anisotropy: number) {
  const rows = 32;
  const cols = 16;

  const map = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#c89b5d';
      g.fillRect(0, 0, w, h);

      const rh = h / rows;
      const cw = w / cols;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const offset = (r % 2) * (cw * 0.5);
        const strataTint = Math.sin(r * 0.52) * 11;
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offset;
          const hash = ((r * 37 + c * 73) ^ (r * 13)) & 31;
          const shade = 186 + (hash - 15) * 1.9 + strataTint;
          const rCol = Math.min(248, Math.max(130, Math.round(shade * 1.12)));
          const gCol = Math.min(226, Math.max(105, Math.round(shade * 0.89)));
          const bCol = Math.min(182, Math.max(66, Math.round(shade * 0.56)));
          g.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
          g.fillRect(x + 1.5, y + 1.5, cw - 3, rh - 3);

          g.fillStyle = 'rgba(255,244,218,0.3)';
          g.fillRect(x + 2, y + 2, cw - 4, 3);
          g.fillStyle = 'rgba(68,44,18,0.36)';
          g.fillRect(x + 2, y + rh - 4, cw - 4, 3);

          if ((hash & 3) === 0) {
            g.fillStyle = 'rgba(90,60,28,0.28)';
            g.fillRect(x + 3, y + 4, 8, 5);
          }
        }
        g.fillStyle = 'rgba(54,34,14,0.65)';
        g.fillRect(0, y, w, 3);
      }

      // Broad sun-bleached and weather-darkened patches across many courses
      for (let i = 0; i < 70; i++) {
        const cx = Math.random() * w;
        const cy = Math.random() * h;
        const r = 40 + Math.random() * 130;
        const tone = i % 3 === 0 ? '255,236,200' : '92,62,34';
        const patch = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        patch.addColorStop(0, `rgba(${tone},0.3)`);
        patch.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = patch;
        g.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      // Broken block corners and missing stones along the courses
      g.fillStyle = 'rgba(58,38,18,0.55)';
      for (let i = 0; i < 260; i++) {
        const x = Math.random() * w;
        const y = Math.floor(Math.random() * rows) * (h / rows) + 2;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 6 + Math.random() * 22, y + 2);
        g.lineTo(x + 4 + Math.random() * 10, y + 8 + Math.random() * 18);
        g.fill();
      }

      addMicroNoise(g, w, h, 24000, 0.09, 1);
      for (let i = 0; i < 420; i++) {
        const sx = Math.random() * w;
        const sy = Math.random() * h;
        g.fillStyle = 'rgba(242,216,170,0.18)';
        g.fillRect(sx, sy, 5 + Math.random() * 12, 2);
      }
    },
    { srgb: true, repeatX: 16, repeatY: 16, anisotropy, willReadFrequently: true }
  );

  const normalMap = makeNormalMapFromHeight(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#cfcfcf';
      g.fillRect(0, 0, w, h);
      const rh = h / rows;
      const cw = w / cols;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offset;
          const hVar = 185 + ((((r * 19 + c * 43) & 15) - 7) * 4);
          g.fillStyle = `rgb(${hVar},${hVar},${hVar})`;
          g.fillRect(x + 1.5, y + 1.5, cw - 3, rh - 3);
          g.fillStyle = '#f2f2f2';
          g.fillRect(x + 1.5, y + 1.5, cw - 3, 3);
        }
        g.fillStyle = '#202020';
        g.fillRect(0, y - 1, w, 4);
        for (let c = -1; c <= cols; c++) {
          g.fillRect(c * cw + offset - 1, y, 3, rh);
        }
      }
      addMicroNoise(g, w, h, 20000, 0.16, 1);
    },
    3.5,
    { repeatX: 16, repeatY: 16, anisotropy }
  );

  return { map, normalMap };
}

export function createTempleSandstoneTextures(anisotropy: number) {
  const map = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#d4aa74';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 8000, 0.07, 2);
      for (let y = 0; y < h; y += 48) {
        g.fillStyle = 'rgba(85,54,26,0.34)';
        g.fillRect(0, y, w, 3);
        for (let x = ((y / 48) % 2) * 32; x < w; x += 64) {
          g.fillRect(x, y, 2, 48);
        }
      }
      g.fillStyle = 'rgba(182,118,52,0.22)';
      g.fillRect(0, 140, w, 34);
      g.fillRect(0, 320, w, 34);
    },
    { srgb: true, repeatX: 4, repeatY: 4, anisotropy }
  );
  return { map };
}

export function createCockpitLeatherTextures(anisotropy: number) {
  const makeLeatherAlbedo = (baseHex: string, poreAlpha: number) =>
    makeCanvasTex(
      256,
      256,
      (g, w, h) => {
        g.fillStyle = baseHex;
        g.fillRect(0, 0, w, h);
        addMicroNoise(g, w, h, 4800, 0.055, 1);
        // Fine perforated automotive leather dimples
        g.fillStyle = `rgba(0,0,0,${poreAlpha})`;
        for (let y = 4; y < h; y += 8) {
          const ox = ((y / 8) % 2) * 4;
          for (let x = 4 + ox; x < w; x += 8) {
            g.beginPath();
            g.arc(x, y, 1.35, 0, Math.PI * 2);
            g.fill();
          }
        }
      },
      { srgb: true, repeatX: 6, repeatY: 6, anisotropy }
    );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#909090';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 5400, 0.18, 1);
      g.fillStyle = '#303030';
      for (let y = 4; y < h; y += 8) {
        const ox = ((y / 8) % 2) * 4;
        for (let x = 4 + ox; x < w; x += 8) {
          g.beginPath();
          g.arc(x, y, 1.4, 0, Math.PI * 2);
          g.fill();
        }
      }
    },
    1.8,
    { repeatX: 6, repeatY: 6, anisotropy }
  );

  return {
    darkMap: makeLeatherAlbedo('#181b21', 0.36),
    tanMap: makeLeatherAlbedo('#9a582b', 0.24),
    normalMap,
  };
}

export function createPaintFlakeNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 36000, 0.16, 1);
      addMicroNoise(g, w, h, 10000, 0.08, 2);
    },
    0.19,
    { repeatX: 34, repeatY: 34, anisotropy }
  );
}

export function createBuildingMaterial(
  baseHex: string,
  style: number,
  anisotropy: number
): THREE.MeshStandardMaterial {
  const cols = 4;
  const rows = 6;
  const total = cols * rows;
  const lit = Array.from({ length: total }, () => Math.random() < 0.5);
  const coolOffice = Array.from({ length: total }, () => Math.random() < 0.46);
  const acUnit = Array.from({ length: total }, () => Math.random() < 0.28);
  const blindDrop = Array.from({ length: total }, () => 0.12 + Math.random() * 0.44);
  const paneTone = Array.from({ length: total }, () => Math.random());
  const isGlassTower = style === 1;
  const isHeritage = style === 2;

  const mk = (mode: 0 | 1) =>
    makeCanvasTex(
      768,
      960,
      (g, actualW, actualH) => {
        g.fillStyle = mode === 0 ? baseHex : '#000000';
        g.fillRect(0, 0, actualW, actualH);
        if (mode === 0) {
          addMicroNoise(g, actualW, actualH, 24000, 0.042, 1);
          addMicroNoise(g, actualW, actualH, 6000, 0.025, 2);
        }
        g.save();
        g.scale(actualW / 1024, actualH / 1280);
        const w = 1024;
        const h = 1280;
        const cellW = w / cols;
        const cellH = h / rows;

        if (mode === 0) {
          if (isHeritage) {
            // Ashlar limestone blocks with staggered mortar joints & warm sun weathering
            for (let y = 0; y < h; y += 26) {
              const rowIdx = Math.floor(y / 26);
              const shift = (rowIdx % 2) * 32;
              g.fillStyle = 'rgba(255,248,236,0.16)';
              g.fillRect(0, y, w, 2);
              g.fillStyle = 'rgba(42,30,18,0.18)';
              g.fillRect(0, y + 24, w, 2);
              for (let x = shift; x < w; x += 64) {
                if (((rowIdx * 13 + x) & 7) < 2) {
                  g.fillStyle = 'rgba(0,0,0,0.045)';
                  g.fillRect(x + 2, y + 2, 60, 22);
                }
                g.fillStyle = 'rgba(46,34,22,0.18)';
                g.fillRect(x, y, 2, 26);
              }
            }
          } else if (isGlassTower) {
            // Anodized curtain-wall spandrel bands & structural steel mullions
            g.fillStyle = 'rgba(8,14,22,0.38)';
            for (let r = 0; r < rows; r++) {
              const fy = Math.round(r * cellH);
              g.fillRect(0, fy, w, 20);
              g.fillStyle = 'rgba(180,218,255,0.22)';
              g.fillRect(0, fy + 20, w, 3);
              g.fillStyle = 'rgba(8,14,22,0.38)';
            }
            for (let q = 0; q < cols; q++) {
              g.fillStyle = '#182230';
              g.fillRect(q * cellW - 4, 0, 8, h);
              g.fillStyle = 'rgba(255,255,255,0.16)';
              g.fillRect(q * cellW + 4, 0, 2, h);
            }
          } else {
            // Architectural travertine / precast concrete cladding seams
            for (let y = 0; y < h; y += 54) {
              g.fillStyle = 'rgba(0,0,0,0.10)';
              g.fillRect(0, y, w, 2);
              g.fillStyle = 'rgba(255,255,255,0.11)';
              g.fillRect(0, y + 2, w, 2);
            }
            for (let x = 0; x < w; x += 64) {
              g.fillStyle = 'rgba(0,0,0,0.09)';
              g.fillRect(x, 0, 2, h);
              g.fillStyle = 'rgba(255,255,255,0.09)';
              g.fillRect(x + 2, 0, 2, h);
            }
          }

          if (!isGlassTower) {
            // Pronounced floor slab stringcourses with top highlight & underside shadow
            for (let r = 0; r < rows; r++) {
              const fy = Math.round(r * cellH);
              g.fillStyle = 'rgba(12,16,22,0.34)';
              g.fillRect(0, fy, w, 11);
              g.fillStyle = isHeritage ? 'rgba(255,244,226,0.34)' : 'rgba(255,255,255,0.26)';
              g.fillRect(0, fy + 11, w, 6);
            }
          }
        }

        for (let r = 0; r < rows; r++) {
          for (let q = 0; q < cols; q++) {
            const idx = r * cols + q;
            const isLit = lit[idx];
            const isCool = coolOffice[idx];
            const x = isGlassTower ? 8 + q * cellW : 28 + q * cellW;
            const y = isGlassTower ? 18 + r * cellH : 32 + r * cellH;
            const ww = isGlassTower ? cellW - 16 : cellW - 56;
            const hh = isGlassTower ? cellH - 32 : cellH - 60;

            if (mode === 0) {
              // Deep architectural shadow reveal + anodized/painted frame
              g.fillStyle = isHeritage ? '#2a1f15' : '#0b1118';
              g.fillRect(x - 8, y - 8, ww + 16, hh + 16);
              g.fillStyle = isHeritage ? '#6c533c' : '#2a3442';
              g.fillRect(x - 4, y - 4, ww + 8, hh + 8);

              if (isHeritage) {
                // Carved stone window lintel pediment & keystone
                g.fillStyle = '#d9cbb6';
                g.fillRect(x - 12, y - 16, ww + 24, 10);
                g.fillStyle = 'rgba(30,22,14,0.36)';
                g.fillRect(x - 10, y - 6, ww + 20, 4);
              }

              // Multi-depth interior sky/room gradient per pane
              const toneShift = (paneTone[idx] - 0.5) * 18;
              const gr = g.createLinearGradient(x, y, x + ww * 0.25, y + hh);
              if (isLit) {
                if (isCool) {
                  gr.addColorStop(0, '#e6f5ff');
                  gr.addColorStop(0.42, '#8ec0e4');
                  gr.addColorStop(1, '#2b4a66');
                } else {
                  gr.addColorStop(0, '#ffedc6');
                  gr.addColorStop(0.42, '#d9a264');
                  gr.addColorStop(1, '#553820');
                }
              } else {
                const topBlue = Math.round((isGlassTower ? 118 : 82) + toneShift);
                gr.addColorStop(0, `rgb(${Math.round(topBlue * 0.68)},${Math.round(topBlue * 0.9)},${Math.min(220, topBlue + 56)})`);
                gr.addColorStop(0.48, isGlassTower ? '#223b54' : '#1b2d40');
                gr.addColorStop(1, '#080e15');
              }
              g.fillStyle = gr;
              g.fillRect(x, y, ww, hh);

              // Interior ceiling fixture & Venetian blinds / drapes
              if (isLit) {
                g.fillStyle = 'rgba(255,252,240,0.46)';
                g.fillRect(x + 8, y + 6, ww - 16, 8);
              }
              g.fillStyle = 'rgba(8,14,22,0.44)';
              g.fillRect(x, y, ww, hh * blindDrop[idx] * 0.42);
              for (let sl = y + 8; sl < y + hh * blindDrop[idx] * 0.42; sl += 7) {
                g.fillStyle = 'rgba(220,232,245,0.16)';
                g.fillRect(x + 4, sl, ww - 8, 2);
              }
              g.fillStyle = 'rgba(10,16,24,0.28)';
              g.fillRect(x, y, ww * 0.13, hh);
              g.fillRect(x + ww * 0.87, y, ww * 0.13, hh);

              // Crisp diagonal outdoor sky reflection sheen across glass
              const sheen = g.createLinearGradient(x, y, x + ww, y + hh);
              sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
              sheen.addColorStop(0.32, 'rgba(255,255,255,0.06)');
              sheen.addColorStop(1, 'rgba(255,255,255,0)');
              g.fillStyle = sheen;
              g.fillRect(x, y, ww, hh);

              // Double-pane window mullions + stone sill highlight
              g.fillStyle = isHeritage ? '#3d2c1e' : '#18222e';
              g.fillRect(x + ww / 2 - 3, y, 6, hh);
              g.fillRect(x, y + hh * 0.42, ww, 5);
              g.fillStyle = isHeritage ? 'rgba(255,244,224,0.42)' : 'rgba(255,255,255,0.36)';
              g.fillRect(x - 8, y + hh + 4, ww + 16, 7);

              if (!isGlassTower) {
                // شيش خشب مفتوح على الجانبين
                const wood = ['#1f6b4a', '#6b3f1f', '#2d6478'][(idx + style) % 3];
                const sw = ww * (paneTone[idx] < 0.3 ? 0.5 : 0.2);
                for (const sx of [x, x + ww - sw]) {
                  g.fillStyle = wood;
                  g.fillRect(sx, y, sw, hh);
                  g.fillStyle = 'rgba(0,0,0,0.35)';
                  for (let ly = y + 6; ly < y + hh - 4; ly += 11) g.fillRect(sx + 3, ly, sw - 6, 3);
                }
                if ((r + q) % 2 === 0) {
                  // درابزين حديد مشغول
                  g.fillStyle = 'rgba(30,26,24,0.92)';
                  g.fillRect(x - 16, y + hh * 0.66, ww + 32, 6);
                  g.fillRect(x - 16, y + hh + 2, ww + 32, 8);
                  for (let bx = x - 14; bx <= x + ww + 12; bx += 13) g.fillRect(bx, y + hh * 0.66, 3, hh * 0.34 + 4);
                }
              }

              if (!isGlassTower && acUnit[idx]) {
                // Subtle exterior AC louver grille beneath select apartment windows
                const ax = x + ww - 58;
                const ay = y + hh + 12;
                g.fillStyle = 'rgba(0,0,0,0.32)';
                g.fillRect(ax + 4, ay + 6, 56, 30);
                g.fillStyle = '#d4d8dc';
                g.fillRect(ax, ay, 56, 30);
                g.fillStyle = '#5c646c';
                for (let k = 5; k < 26; k += 5) g.fillRect(ax + 6, ay + k, 32, 2.5);
              }
            } else {
              if (isLit) {
                const gr = g.createLinearGradient(0, y, 0, y + hh);
                if (isCool) {
                  gr.addColorStop(0, '#daf2ff');
                  gr.addColorStop(1, '#7ab0dd');
                } else {
                  gr.addColorStop(0, '#ffe4ae');
                  gr.addColorStop(1, '#ed9248');
                }
                g.fillStyle = gr;
                g.fillRect(x, y, ww, hh);
                g.fillStyle = '#000000';
                g.fillRect(x, y, ww, hh * blindDrop[idx] * 0.4);
                g.fillRect(x + ww / 2 - 3, y, 6, hh);
                g.fillRect(x, y + hh * 0.42, ww, 5);
              }
            }
          }
        }
        g.restore();
      },
      { srgb: true, anisotropy, willReadFrequently: mode === 0 }
    );

  const normalMap = makeNormalMapFromHeight(
    512,
    640,
    (g, nw, nh) => {
      g.fillStyle = '#9c9c9c';
      g.fillRect(0, 0, nw, nh);
      g.save();
      g.scale(nw / 1024, nh / 1280);
      const w = 1024;
      const h = 1280;
      const cellW = w / cols;
      const cellH = h / rows;

      if (isHeritage) {
        // Carved ashlar stone mortar grooves
        g.fillStyle = '#686868';
        for (let y = 0; y < h; y += 26) {
          const rowIdx = Math.floor(y / 26);
          const shift = (rowIdx % 2) * 32;
          g.fillRect(0, y + 24, w, 2);
          for (let x = shift; x < w; x += 64) {
            g.fillRect(x, y, 2, 26);
          }
        }
      } else if (isGlassTower) {
        // Protruding aluminum curtain-wall mullions & spandrel caps
        g.fillStyle = '#dedede';
        for (let r = 0; r < rows; r++) {
          g.fillRect(0, Math.round(r * cellH), w, 20);
        }
        for (let q = 0; q < cols; q++) {
          g.fillRect(q * cellW - 4, 0, 8, h);
        }
      } else {
        // Precast concrete panel seams
        g.fillStyle = '#707070';
        for (let y = 0; y < h; y += 54) g.fillRect(0, y, w, 3);
        for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 3, h);
      }

      if (!isGlassTower) {
        // Raised floor slab stringcourses
        for (let r = 0; r < rows; r++) {
          const fy = Math.round(r * cellH);
          g.fillStyle = '#ebebeb';
          g.fillRect(0, fy + 4, w, 12);
          g.fillStyle = '#626262';
          g.fillRect(0, fy, w, 4);
        }
      }

      for (let r = 0; r < rows; r++) {
        for (let q = 0; q < cols; q++) {
          const idx = r * cols + q;
          const x = isGlassTower ? 8 + q * cellW : 28 + q * cellW;
          const y = isGlassTower ? 18 + r * cellH : 32 + r * cellH;
          const ww = isGlassTower ? cellW - 16 : cellW - 56;
          const hh = isGlassTower ? cellH - 32 : cellH - 60;

          // Deeply recessed window panes + raised frame/sill/lintel
          g.fillStyle = '#505050';
          g.fillRect(x - 6, y - 6, ww + 12, hh + 12);
          g.fillStyle = '#242424';
          g.fillRect(x, y, ww, hh);
          g.fillStyle = '#d0d0d0';
          g.fillRect(x + ww / 2 - 3, y, 6, hh);
          g.fillRect(x, y + hh * 0.42, ww, 5);
          if (isHeritage) {
            g.fillStyle = '#fafafa';
            g.fillRect(x - 12, y - 16, ww + 24, 10);
          }
          g.fillStyle = '#f2f2f2';
          g.fillRect(x - 8, y + hh + 3, ww + 16, 8);
          if (!isGlassTower && acUnit[idx]) {
            g.fillStyle = '#ffffff';
            g.fillRect(x + ww - 58, y + hh + 12, 56, 30);
          }
        }
      }
      g.restore();
    },
    isGlassTower ? 1.25 : 2.35,
    { anisotropy }
  );

  return new THREE.MeshStandardMaterial({
    map: mk(0),
    normalMap,
    normalScale: new THREE.Vector2(isGlassTower ? 0.52 : 1.15, isGlassTower ? 0.52 : 1.15),
    emissiveMap: mk(1),
    emissive: 0xffffff,
    emissiveIntensity: 1.45,
    roughness: isGlassTower ? 0.14 : isHeritage ? 0.78 : 0.62,
    metalness: isGlassTower ? 0.68 : 0.1,
    envMapIntensity: isGlassTower ? 1.5 : 0.68,
  });
}

export function createShopMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const shopBays: { label: string; bg: string; acc: string; kind: 'cafe' | 'market' | 'pharmacy' | 'lobby' }[] = [
    { label: 'كافيه الساحة', bg: '#0c4a6e', acc: '#38bdf8', kind: 'cafe' },
    { label: 'سوبرماركت الفارس', bg: '#14532d', acc: '#4ade80', kind: 'market' },
    { label: 'صيدلية المدينة', bg: '#7f1d1d', acc: '#fca5a5', kind: 'pharmacy' },
    { label: 'برج الأعمال · بنك', bg: '#111827', acc: '#eab308', kind: 'lobby' },
  ];
  const mk = (mode: 0 | 1 | 2) =>
    makeCanvasTex(
      1024,
      768,
      (g, w, h) => {
        g.fillStyle = mode === 0 ? '#1e242c' : mode === 1 ? '#000000' : 'rgb(255,195,18)';
        g.fillRect(0, 0, w, h);
        if (mode === 0) {
          // Polished granite pilasters & architectural entablature cornice
          const fGrad = g.createLinearGradient(0, 0, 0, h);
          fGrad.addColorStop(0, '#3a424e');
          fGrad.addColorStop(0.24, '#242933');
          fGrad.addColorStop(1, '#181c24');
          g.fillStyle = fGrad;
          g.fillRect(0, 0, w, h);
          // Stone plinth base & stainless kickplate
          g.fillStyle = '#474f5c';
          g.fillRect(0, h - 52, w, 52);
          g.fillStyle = '#2d333d';
          g.fillRect(0, 0, w, 26);
          addMicroNoise(g, w, h, 8000, 0.055, 1);
        }

        for (let q = 0; q < 4; q++) {
          const x = 16 + q * 252;
          const bw = 232;
          const bay = shopBays[q];

          if (mode === 0) {
            // Granite pilaster frame around bay
            g.fillStyle = '#333b48';
            g.fillRect(x - 8, 26, 8, h - 78);
            g.fillRect(x + bw, 26, 8, h - 78);

            // Illuminated storefront signage fascia
            g.fillStyle = bay.bg;
            g.fillRect(x, 38, bw, 122);
            g.strokeStyle = bay.acc;
            g.lineWidth = 5;
            g.strokeRect(x + 5, 43, bw - 10, 112);
            g.fillStyle = '#f8fafc';
            g.font = 'bold 28px sans-serif';
            g.textAlign = 'center';
            g.fillText(bay.label, x + bw / 2, 108);

            if (bay.kind === 'lobby') {
              // Sleek brushed-steel & glass corporate canopy
              g.fillStyle = '#475569';
              g.fillRect(x, 166, bw, 22);
              g.fillStyle = '#eab308';
              g.fillRect(x, 188, bw, 6);
              g.fillStyle = 'rgba(0,0,0,0.48)';
              g.fillRect(x, 194, bw, 16);
            } else {
              // Striped commercial cloth awning projection
              for (let ax = 0; ax < bw; ax += 20) {
                g.fillStyle = (ax / 20) % 2 === 0 ? bay.bg : '#f1f5f9';
                g.fillRect(x + ax, 164, Math.min(20, bw - ax), 40);
              }
              g.fillStyle = 'rgba(0,0,0,0.45)';
              g.fillRect(x, 204, bw, 16);
            }
          } else if (mode === 1) {
            g.fillStyle = bay.bg;
            g.fillRect(x, 38, bw, 122);
            g.strokeStyle = bay.acc;
            g.lineWidth = 5;
            g.strokeRect(x + 5, 43, bw - 10, 112);
            g.fillStyle = '#ffffff';
            g.font = 'bold 28px sans-serif';
            g.textAlign = 'center';
            g.fillText(bay.label, x + bw / 2, 108);
          } else {
            g.fillStyle = bay.kind === 'lobby' ? 'rgb(255,48,190)' : 'rgb(255,90,40)';
            g.fillRect(x, 38, bw, 122);
          }

          // Recessed warm showcase window / corporate lobby glass
          const y = 236;
          const hh = 468;
          if (mode === 0) {
            g.fillStyle = '#0d1117';
            g.fillRect(x - 6, y - 6, bw + 12, hh + 12);
            const gr = g.createLinearGradient(0, y, 0, y + hh);
            if (bay.kind === 'lobby') {
              gr.addColorStop(0, '#eef6ff');
              gr.addColorStop(0.45, '#b8d0e8');
              gr.addColorStop(1, '#314358');
            } else if (bay.kind === 'pharmacy') {
              gr.addColorStop(0, '#f4fbff');
              gr.addColorStop(0.5, '#cfe8f5');
              gr.addColorStop(1, '#476a7d');
            } else {
              gr.addColorStop(0, '#fff4dc');
              gr.addColorStop(0.5, '#f2b86d');
              gr.addColorStop(1, '#7c4e24');
            }
            g.fillStyle = gr;
            g.fillRect(x, y, bw, hh);

            if (bay.kind === 'lobby') {
              // Marble lobby columns & revolving/double glass entrance doors
              g.fillStyle = 'rgba(255,236,192,0.55)';
              g.fillRect(x + 28, y + 18, bw - 56, 16);
              g.fillStyle = 'rgba(30,41,59,0.58)';
              g.fillRect(x + 22, y + 60, 22, hh - 60);
              g.fillRect(x + bw - 44, y + 60, 22, hh - 60);
              g.strokeStyle = '#d4af37';
              g.lineWidth = 4;
              g.strokeRect(x + bw * 0.24, y + 140, bw * 0.52, hh - 140);
            } else {
              // Display shelves & merchandise silhouettes inside
              g.fillStyle = 'rgba(32,20,12,0.48)';
              for (let sh = 0; sh < 3; sh++) {
                const sy = y + 112 + sh * 106;
                g.fillRect(x + 14, sy, bw - 28, 10);
                for (let it = 0; it < 4; it++) {
                  const ih = 32 + ((q * 11 + sh * 7 + it * 13) % 34);
                  g.fillRect(x + 24 + it * 46, sy - ih, 26, ih);
                }
              }
            }

            // Diagonal glass sky reflection streak
            g.fillStyle = 'rgba(255,255,255,0.22)';
            g.beginPath();
            g.moveTo(x + 16, y);
            g.lineTo(x + 82, y);
            g.lineTo(x + 24, y + hh);
            g.lineTo(x - 16, y + hh);
            g.closePath();
            g.fill();

            // Aluminum window frame mullions & door handles
            g.fillStyle = '#181e26';
            g.fillRect(x + bw / 2 - 4, y, 8, hh);
            g.fillRect(x, y + 64, bw, 6);
            g.fillStyle = '#cbd5e1';
            g.fillRect(x + bw / 2 + 12, y + hh * 0.56, 5, 48);
          } else if (mode === 1) {
            const gr = g.createLinearGradient(0, y, 0, y + hh);
            if (bay.kind === 'lobby' || bay.kind === 'pharmacy') {
              gr.addColorStop(0, '#e6f5ff');
              gr.addColorStop(1, '#79b2dc');
            } else {
              gr.addColorStop(0, '#ffe8b8');
              gr.addColorStop(1, '#ff9c42');
            }
            g.fillStyle = gr;
            g.fillRect(x, y, bw, hh);
            g.fillStyle = '#000000';
            g.fillRect(x + bw / 2 - 4, y, 8, hh);
          } else {
            // Smooth reflective glass roughness & slight metalness
            g.fillStyle = 'rgb(255,28,228)';
            g.fillRect(x, y, bw, hh);
          }
        }
      },
      { srgb: mode !== 2, anisotropy }
    );

  const normalMap = makeNormalMapFromHeight(
    512,
    384,
    (g, w, h) => {
      g.fillStyle = '#909090';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c8c8c8';
      g.fillRect(0, h - 26, w, 26);
      for (let q = 0; q < 4; q++) {
        const x = (16 + q * 252) * 0.5;
        const bw = 116;
        // Raised sign box
        g.fillStyle = '#d8d8d8';
        g.fillRect(x, 19, bw, 61);
        // Protruding awning canopy
        g.fillStyle = '#f8f8f8';
        g.fillRect(x, 82, bw, 20);
        // Deeply recessed glass bay
        g.fillStyle = '#202020';
        g.fillRect(x, 118, bw, 234);
        // Mullion ridge
        g.fillStyle = '#b0b0b0';
        g.fillRect(x + bw / 2 - 2, 118, 4, 234);
      }
    },
    3.8,
    { anisotropy }
  );

  const dataMap = mk(2);
  return new THREE.MeshStandardMaterial({
    map: mk(0),
    emissiveMap: mk(1),
    emissive: 0xffffff,
    emissiveIntensity: 1.18,
    normalMap,
    normalScale: new THREE.Vector2(1.9, 1.9),
    roughnessMap: dataMap,
    metalnessMap: dataMap,
    roughness: 1,
    metalness: 1,
  });
}

export class DynamicDashboardCluster {
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;
  private lastDraw = 0;

  constructor(anisotropy: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.update(0, 900, 8500, '1', true);
  }

  update(speedKmh: number, rpm: number, redline: number, gear: string | number, force = false) {
    const now = performance.now();
    if (!force && now - this.lastDraw < 100) return;
    this.lastDraw = now;

    const g = this.ctx;
    const w = 512;
    const h = 160;
    g.fillStyle = '#050a11';
    g.fillRect(0, 0, w, h);

    g.strokeStyle = '#1b3852';
    g.lineWidth = 4;
    g.strokeRect(4, 4, w - 8, h - 8);

    const rpmFrac = Math.min(1, Math.max(0, rpm / redline));
    g.lineWidth = 10;
    g.strokeStyle = '#152536';
    g.beginPath();
    g.arc(110, 92, 54, Math.PI * 0.78, Math.PI * 2.22);
    g.stroke();

    g.strokeStyle = rpmFrac > 0.85 ? '#ff2c3b' : '#26d4ff';
    g.beginPath();
    g.arc(110, 92, 54, Math.PI * 0.78, Math.PI * (0.78 + rpmFrac * 1.44));
    g.stroke();

    g.fillStyle = '#dff6ff';
    g.font = 'bold 26px monospace';
    g.textAlign = 'center';
    g.fillText(String(Math.round(rpm / 100) * 100), 110, 98);
    g.fillStyle = '#739bb5';
    g.font = '12px sans-serif';
    g.fillText('RPM', 110, 118);

    g.fillStyle = '#ffd24a';
    g.font = 'bold 34px monospace';
    g.fillText(String(gear), 256, 52);

    g.fillStyle = '#ffffff';
    g.font = 'bold 54px monospace';
    g.fillText(String(Math.round(speedKmh)).padStart(3, '0'), 256, 114);
    g.fillStyle = '#7ea6bf';
    g.font = '13px sans-serif';
    g.fillText('KM/H', 256, 136);

    const spdFrac = Math.min(1, speedKmh / 350);
    g.lineWidth = 10;
    g.strokeStyle = '#152536';
    g.beginPath();
    g.arc(402, 92, 54, Math.PI * 0.78, Math.PI * 2.22);
    g.stroke();
    g.strokeStyle = '#f59e0b';
    g.beginPath();
    g.arc(402, 92, 54, Math.PI * 0.78, Math.PI * (0.78 + spdFrac * 1.44));
    g.stroke();

    g.fillStyle = '#fde68a';
    g.font = 'bold 20px monospace';
    g.fillText('SPORT+', 402, 96);

    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}

export function createPoliceDoorCrestTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, '#071b40');
      bg.addColorStop(0.5, '#0d2b66');
      bg.addColorStop(1, '#071b40');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#facc15';
      g.fillRect(0, 0, w, 10);
      g.fillRect(0, h - 10, w, 10);
      g.fillStyle = '#ef4444';
      g.fillRect(0, 14, 24, h - 28);
      g.fillStyle = '#38bdf8';
      g.fillRect(w - 24, 14, 24, h - 28);
      g.fillStyle = '#ffffff';
      g.font = 'bold 34px sans-serif';
      g.textAlign = 'center';
      g.fillText('شرطة المرور · 122', w / 2, 58);
      g.fillStyle = '#fde047';
      g.font = 'bold 21px monospace';
      g.fillText('FARES TRAFFIC POLICE', w / 2, 98);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createTruckTrailerTexture(
  companyAr: string,
  subEn: string,
  stripeHex: string,
  anisotropy: number
): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#f3f6fa');
      bg.addColorStop(0.55, '#dfe6ef');
      bg.addColorStop(1, '#bcc7d4');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      // Corrugated steel container ribs
      for (let x = 0; x < w; x += 24) {
        g.fillStyle = 'rgba(20,30,45,0.11)';
        g.fillRect(x, 10, 6, h - 42);
        g.fillStyle = 'rgba(255,255,255,0.45)';
        g.fillRect(x + 6, 10, 4, h - 42);
      }

      // Company racing stripe
      g.fillStyle = stripeHex;
      g.fillRect(0, 42, w, 24);
      g.fillStyle = '#0f172a';
      g.fillRect(0, 68, w, 8);

      // Bottom DOT yellow/red hazard chevrons
      g.fillStyle = '#111827';
      g.fillRect(0, h - 26, w, 26);
      for (let x = 0; x < w; x += 48) {
        g.fillStyle = (x / 48) % 2 === 0 ? '#facc15' : '#ef4444';
        g.fillRect(x, h - 20, 38, 12);
      }

      // Crisp company text plate
      g.fillStyle = 'rgba(248, 250, 252, 0.9)';
      g.fillRect(140, 82, w - 280, 128);
      g.strokeStyle = stripeHex;
      g.lineWidth = 4;
      g.strokeRect(140, 82, w - 280, 128);

      g.fillStyle = '#0f172a';
      g.font = 'bold 46px sans-serif';
      g.textAlign = 'center';
      g.fillText(companyAr, w / 2, 138);
      g.fillStyle = stripeHex;
      g.font = 'bold 24px monospace';
      g.fillText(subEn, w / 2, 186);
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

/**
 * Authentic Egyptian Countryside Red-Brick + Exposed Concrete Column/Slab Facade (طوب أحمر وأعمدة خرسانة)
 */
export function createRuralBrickMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const cols = 3;
  const rows = 3;
  const lit = Array.from({ length: cols * rows }, (_, idx) => (idx * 7 + 3) % 5 < 2);

  const mk = (isEmissive: boolean) =>
    makeCanvasTex(
      1024,
      1024,
      (g, actualW, actualH) => {
        g.save();
        g.scale(actualW / 512, actualH / 512);
        const w = 512;
        const h = 512;
        if (isEmissive) {
          g.fillStyle = '#000000';
          g.fillRect(0, 0, w, h);
        } else {
          g.fillStyle = '#9c4c38';
          g.fillRect(0, 0, w, h);
          const brickH = 16;
          const brickW = 36;
          for (let y = 0; y < h; y += brickH) {
            const rowIdx = Math.floor(y / brickH);
            const xOff = (rowIdx % 2) * (brickW * 0.5);
            for (let x = -brickW; x < w + brickW; x += brickW) {
              const hash = ((rowIdx * 31 + Math.floor(x) * 17) & 15) - 7;
              const r = Math.min(208, Math.max(114, 158 + hash * 4));
              const gr = Math.min(112, Math.max(52, 78 + hash * 2));
              const b = Math.min(82, Math.max(36, 56 + hash * 2));
              g.fillStyle = `rgb(${r},${gr},${b})`;
              g.fillRect(x + xOff + 1.5, y + 1.5, brickW - 3, brickH - 3);
            }
          }
          // Exposed reinforced concrete horizontal slab bands & vertical corner columns
          g.fillStyle = '#9b9890';
          for (let r = 0; r < rows; r++) {
            const fy = Math.round((r * h) / rows);
            g.fillRect(0, fy, w, 18);
            g.fillStyle = 'rgba(0,0,0,0.28)';
            g.fillRect(0, fy + 18, w, 5);
            g.fillStyle = '#9b9890';
          }
          g.fillRect(0, 0, 20, h);
          g.fillRect(w - 20, 0, 20, h);
          g.fillRect(w * 0.5 - 10, 0, 20, h);
        }

        const cellW = w / cols;
        const cellH = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const wx = c * cellW + cellW * 0.24;
            const wy = r * cellH + cellH * 0.28;
            const ww = cellW * 0.52;
            const wh = cellH * 0.48;
            if (!isEmissive) {
              g.fillStyle = '#73706a';
              g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
              g.fillStyle = '#4a3525';
              g.fillRect(wx, wy, ww, wh);
              g.fillStyle = lit[idx] ? '#d6a468' : '#1b2630';
              g.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
              // Traditional weathered wooden window shutters with louvers
              g.fillStyle = '#476856';
              g.fillRect(wx - 11, wy, 12, wh);
              g.fillRect(wx + ww - 1, wy, 12, wh);
              g.fillStyle = 'rgba(18,26,20,0.45)';
              for (let sy = wy + 6; sy < wy + wh - 4; sy += 8) {
                g.fillRect(wx - 10, sy, 10, 2);
                g.fillRect(wx + ww, sy, 10, 2);
              }
              g.fillStyle = '#2d231b';
              g.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
            } else if (lit[idx]) {
              g.fillStyle = '#ffc778';
              g.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
            }
          }
        }
        g.restore();
        if (!isEmissive) addMicroNoise(g, actualW, actualH, 28000, 0.085, 1);
      },
      { srgb: true, anisotropy }
    );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#929292';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        g.fillStyle = '#363636';
        g.fillRect(0, y, w, 2.5);
        for (let x = ((y / 16) % 2) * 18; x < w; x += 36) {
          g.fillRect(x, y, 2.5, 16);
        }
      }
      addMicroNoise(g, w, h, 22000, 0.16, 1);
      g.fillStyle = '#e0e0e0';
      for (let r = 0; r < rows; r++) {
        g.fillRect(0, Math.round((r * h) / rows), w, 18);
      }
      g.fillRect(0, 0, 20, h);
      g.fillRect(w - 20, 0, 20, h);
    },
    3.5,
    { anisotropy }
  );

  return new THREE.MeshStandardMaterial({
    map: mk(false),
    emissiveMap: mk(true),
    emissive: 0xffd28a,
    emissiveIntensity: 0.55,
    normalMap,
    normalScale: new THREE.Vector2(1.95, 1.95),
    roughness: 0.86,
    metalness: 0.04,
  });
}

/**
 * Authentic Old Heritage Countryside House Material (بيوت ريفية قديمة بالطوب اللبن والحجر الجيري المتشقق)
 */
export function createOldVillageMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const map = makeCanvasTex(
    1024,
    1024,
    (g, actualW, actualH) => {
      g.save();
      g.scale(actualW / 512, actualH / 512);
      const w = 512;
      const h = 512;
      g.fillStyle = '#b99c74';
      g.fillRect(0, 0, w, h);

      // Aged lime plaster patches revealing weathered adobe/mud brick beneath
      for (let i = 0; i < 24; i++) {
        const px = ((i * 113) % (w - 80)) + 20;
        const py = ((i * 179) % (h - 80)) + 20;
        const pw = 45 + ((i * 37) % 70);
        const ph = 35 + ((i * 29) % 55);
        g.fillStyle = i % 2 === 0 ? 'rgba(135,104,70,0.48)' : 'rgba(218,198,162,0.34)';
        g.fillRect(px, py, pw, ph);
        if (i % 3 === 0) {
          g.fillStyle = 'rgba(104,74,46,0.52)';
          for (let by = py + 4; by < py + ph - 8; by += 12) {
            for (let bx = px + 4; bx < px + pw - 16; bx += 22) {
              g.fillRect(bx + (((by / 12) | 0) % 2) * 8, by, 18, 9);
            }
          }
        }
      }
      // Stone plinth base course near ground
      g.fillStyle = '#8b7b66';
      g.fillRect(0, h - 68, w, 68);
      for (let sx = 0; sx < w; sx += 44) {
        g.strokeStyle = 'rgba(42,32,22,0.52)';
        g.lineWidth = 2;
        g.strokeRect(sx, h - 68, 44, 34);
        g.strokeRect((sx + 22) % w, h - 34, 44, 34);
      }

      // Rustic carved wooden shuttered windows & weathered timber lintels
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          const wx = 44 + c * 158;
          const wy = 68 + r * 188;
          const ww = 72;
          const wh = 94;
          g.fillStyle = '#4a3522';
          g.fillRect(wx - 12, wy - 14, ww + 24, 14);
          g.fillStyle = '#181410';
          g.fillRect(wx, wy, ww, wh);
          g.fillStyle = '#5c4128';
          for (let lx = wx + 8; lx < wx + ww; lx += 12) {
            g.fillRect(lx, wy, 3, wh);
          }
          for (let ly = wy + 10; ly < wy + wh; ly += 14) {
            g.fillRect(wx, ly, ww, 3);
          }
          g.fillStyle = '#4f6356';
          g.fillRect(wx - 18, wy + 2, 16, wh - 4);
          g.fillRect(wx + ww + 2, wy + 2, 16, wh - 4);
        }
      }

      const damp = g.createLinearGradient(0, h - 90, 0, h);
      damp.addColorStop(0, 'rgba(40,30,20,0)');
      damp.addColorStop(1, 'rgba(40,30,20,0.42)');
      g.fillStyle = damp;
      g.fillRect(0, h - 90, w, 90);
      g.restore();
      addMicroNoise(g, actualW, actualH, 42000, 0.1, 1);
    },
    { srgb: true, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#989898';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 32000, 0.24, 1);
      g.fillStyle = '#2d2d2d';
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          g.fillRect(44 + c * 158, 68 + r * 188, 72, 94);
        }
      }
    },
    3.2,
    { anisotropy }
  );

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.95, 1.95),
    roughness: 0.9,
    metalness: 0.02,
  });
}

export function createMudPlasterMaterial(hexColor: string, anisotropy: number): THREE.MeshStandardMaterial {
  const map = makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = hexColor;
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 8500, 0.11, 2);
      g.fillStyle = 'rgba(72,50,28,0.16)';
      for (let y = 12; y < h; y += 34) {
        g.fillRect(0, y, w, 3);
      }
    },
    { srgb: true, repeatX: 2, repeatY: 2, anisotropy }
  );
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.93,
    metalness: 0.02,
  });
}
export function createThatchRoofMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const map = makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#9e7f47';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 1200; i++) {
        const x = (i * 47) % w;
        const y = (i * 83) % h;
        g.fillStyle = i % 3 === 0 ? 'rgba(62,44,18,0.45)' : i % 2 === 0 ? 'rgba(198,168,104,0.38)' : 'rgba(128,96,46,0.38)';
        g.fillRect(x, y, 2, 14 + (i % 10));
      }
    },
    { srgb: true, repeatX: 3, repeatY: 2, anisotropy }
  );
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.94,
    metalness: 0.01,
  });
}

export function createSkidMarkTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      // Realistic 4-groove performance radial tire tread contact patch (neutral white alpha mask tinted by rubber heat/wetness!)
      const horizFade = g.createLinearGradient(0, 0, w, 0);
      horizFade.addColorStop(0.0, 'rgba(255,255,255,0)');
      horizFade.addColorStop(0.09, 'rgba(255,255,255,0.88)');
      horizFade.addColorStop(0.22, 'rgba(255,255,255,0.84)');
      horizFade.addColorStop(0.26, 'rgba(255,255,255,0.12)');
      horizFade.addColorStop(0.30, 'rgba(255,255,255,0.86)');
      horizFade.addColorStop(0.42, 'rgba(255,255,255,0.86)');
      horizFade.addColorStop(0.45, 'rgba(255,255,255,0.10)');
      horizFade.addColorStop(0.55, 'rgba(255,255,255,0.10)');
      horizFade.addColorStop(0.58, 'rgba(255,255,255,0.86)');
      horizFade.addColorStop(0.70, 'rgba(255,255,255,0.86)');
      horizFade.addColorStop(0.74, 'rgba(255,255,255,0.12)');
      horizFade.addColorStop(0.78, 'rgba(255,255,255,0.84)');
      horizFade.addColorStop(0.91, 'rgba(255,255,255,0.88)');
      horizFade.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = horizFade;
      g.fillRect(0, 0, w, h);

      // Subtle lateral tread scrub striations mimicking hot vulcanized rubber tearing against asphalt aggregate
      let seed = 419;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 42; i++) {
        const y = rand() * h;
        const a = 0.08 + rand() * 0.2;
        g.fillStyle = `rgba(0,0,0,${a.toFixed(3)})`;
        g.fillRect(rand() * w * 0.2, y, w * (0.6 + rand() * 0.3), 1.5 + rand() * 2.5);
      }

      // Soft top/bottom end feathering so segments blend invisibly
      g.globalCompositeOperation = 'destination-in';
      const vertFade = g.createLinearGradient(0, 0, 0, h);
      vertFade.addColorStop(0.0, 'rgba(255,255,255,0)');
      vertFade.addColorStop(0.11, 'rgba(255,255,255,1)');
      vertFade.addColorStop(0.89, 'rgba(255,255,255,1)');
      vertFade.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = vertFade;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

/** Pressed desert tire rut texture with diagonal chevron lugs and bright displaced sand berm edges */
export function createSandTrackTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    128,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      // Warm compressed rut trough + lighter pushed-sand outer berms
      const horiz = g.createLinearGradient(0, 0, w, 0);
      horiz.addColorStop(0.0, 'rgba(255, 224, 162, 0)');
      horiz.addColorStop(0.12, 'rgba(255, 224, 162, 0.48)');
      horiz.addColorStop(0.24, 'rgba(128, 78, 28, 0.72)');
      horiz.addColorStop(0.5, 'rgba(102, 60, 20, 0.84)');
      horiz.addColorStop(0.76, 'rgba(128, 78, 28, 0.72)');
      horiz.addColorStop(0.88, 'rgba(255, 224, 162, 0.48)');
      horiz.addColorStop(1.0, 'rgba(255, 224, 162, 0)');
      g.fillStyle = horiz;
      g.fillRect(0, 0, w, h);

      // Diagonal off-road tread chevrons pressed into the sand
      g.strokeStyle = 'rgba(72, 40, 12, 0.56)';
      g.lineWidth = 5;
      for (let y = -16; y < h + 16; y += 18) {
        g.beginPath();
        g.moveTo(w * 0.24, y);
        g.lineTo(w * 0.5, y + 8);
        g.lineTo(w * 0.76, y);
        g.stroke();
      }

      // Soft longitudinal feathering
      g.globalCompositeOperation = 'destination-in';
      const vertFade = g.createLinearGradient(0, 0, 0, h);
      vertFade.addColorStop(0.0, 'rgba(255,255,255,0)');
      vertFade.addColorStop(0.14, 'rgba(255,255,255,1)');
      vertFade.addColorStop(0.86, 'rgba(255,255,255,1)');
      vertFade.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = vertFade;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createWeatheredConcreteTextures(anisotropy: number) {
  const map = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#aba69c';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 86000, 0.125, 1);
      addMicroNoise(g, w, h, 22000, 0.075, 2);
      // Precast concrete panel seams + steel form-tie holes + tire scuff & lower road dust grime
      g.fillStyle = 'rgba(42,38,34,0.34)';
      g.fillRect(0, h - 104, w, 104);
      g.fillRect(w * 0.5 - 3, 0, 6, h);
      const grime = g.createLinearGradient(0, h * 0.62, 0, h);
      grime.addColorStop(0, 'rgba(55,48,38,0)');
      grime.addColorStop(1, 'rgba(52,44,34,0.42)');
      g.fillStyle = grime;
      g.fillRect(0, h * 0.62, w, h * 0.38);

      for (const tx of [w * 0.25, w * 0.75]) {
        for (const ty of [h * 0.28, h * 0.66]) {
          g.fillStyle = 'rgba(26,24,22,0.58)';
          g.beginPath();
          g.arc(tx, ty, 10, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Subtle sun-bleached top crown
      const topBleach = g.createLinearGradient(0, 0, 0, h * 0.22);
      topBleach.addColorStop(0, 'rgba(244,238,226,0.28)');
      topBleach.addColorStop(1, 'rgba(244,238,226,0)');
      g.fillStyle = topBleach;
      g.fillRect(0, 0, w, h * 0.22);
    },
    { srgb: true, repeatX: 2, repeatY: 1, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 42000, 0.26, 1);
      addMicroNoise(g, w, h, 9000, 0.12, 2);
      g.fillStyle = '#2e2e2e';
      g.fillRect(w * 0.5 - 2, 0, 4, h);
      for (const tx of [w * 0.25, w * 0.75]) {
        for (const ty of [h * 0.28, h * 0.66]) {
          g.fillStyle = '#1f1f1f';
          g.beginPath();
          g.arc(tx, ty, 6, 0, Math.PI * 2);
          g.fill();
        }
      }
    },
    2.4,
    { repeatX: 2, repeatY: 1, anisotropy }
  );

  return { map, normalMap };
}

export function createGuardrailSteelTextures(anisotropy: number) {
  const map = makeCanvasTex(
    1024,
    512,
    (g, w, h) => {
      // Brushed galvanized zinc steel W-beam corrugated shading
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#7e8894');
      grad.addColorStop(0.14, '#c2ccd6');
      grad.addColorStop(0.28, '#e2eaf2');
      grad.addColorStop(0.50, '#5a636e');
      grad.addColorStop(0.72, '#dce5ee');
      grad.addColorStop(0.86, '#aeb8c2');
      grad.addColorStop(1.0, '#6a727c');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);

      // Authentic crystalline galvanized zinc spangle flecks
      for (let i = 0; i < 6400; i++) {
        const sx = (i * 4999) % w;
        const sy = (i * 2971) % h;
        const sw = 4 + (i % 10);
        const sh = 3 + ((i * 7) % 8);
        g.fillStyle =
          i % 3 === 0
            ? 'rgba(255,255,255,0.095)'
            : i % 2 === 0
            ? 'rgba(65,74,86,0.09)'
            : 'rgba(182,196,210,0.07)';
        g.fillRect(sx, sy, sw, sh);
      }

      // Fine horizontal roll-forming brushed streaks
      for (let y = 0; y < h; y += 3) {
        g.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(24,28,36,0.04)';
        g.fillRect(0, y, w, 1);
      }

      addMicroNoise(g, w, h, 36000, 0.065, 1);

      // Subtle desert road-dust & grit splash along bottom lip
      const dust = g.createLinearGradient(0, h * 0.62, 0, h);
      dust.addColorStop(0, 'rgba(128,108,82,0)');
      dust.addColorStop(1, 'rgba(116,96,70,0.34)');
      g.fillStyle = dust;
      g.fillRect(0, h * 0.62, w, h * 0.38);

      // Subtle oil/tire scrape scuff across center ridge
      const scuff = g.createLinearGradient(0, h * 0.22, 0, h * 0.36);
      scuff.addColorStop(0, 'rgba(28,30,34,0)');
      scuff.addColorStop(0.5, 'rgba(28,30,34,0.16)');
      scuff.addColorStop(1, 'rgba(28,30,34,0)');
      g.fillStyle = scuff;
      g.fillRect(0, h * 0.22, w, h * 0.14);

      // Overlapping lap-splice plate seam + faint rainwater rust streaks
      for (const seamX of [w * 0.5, w - 10]) {
        g.fillStyle = 'rgba(18,22,28,0.68)';
        g.fillRect(seamX - 6, 0, 10, h);
        g.fillStyle = 'rgba(240,246,252,0.28)';
        g.fillRect(seamX + 4, 0, 4, h);
        // 8 staggered guardrail splice hex bolts (2 columns x 4 rows)
        for (const bxOff of [-28, 22]) {
          for (const byFrac of [0.16, 0.36, 0.64, 0.84]) {
            const bx = (seamX + bxOff + w) % w;
            const by = h * byFrac;
            // Soft rust drip beneath bolt
            const drip = g.createLinearGradient(bx, by, bx, by + 34);
            drip.addColorStop(0, 'rgba(112,68,38,0.38)');
            drip.addColorStop(1, 'rgba(112,68,38,0)');
            g.fillStyle = drip;
            g.fillRect(bx - 5, by + 4, 10, 32);
            // Washer shadow + domed bolt head
            g.fillStyle = 'rgba(16,20,26,0.72)';
            g.beginPath();
            g.arc(bx + 2, by + 2, 11, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#aeb9c4';
            g.beginPath();
            g.arc(bx, by, 9, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#eef4fa';
            g.beginPath();
            g.arc(bx - 2, by - 2, 4, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    },
    { srgb: true, repeatX: 2, repeatY: 1, anisotropy }
  );

  const roughnessMap = makeCanvasTex(
    512,
    256,
    (g, w, h) => {
      // Bright zinc crests (0.20) vs slightly matte inner valley (0.38) & dusty bottom edge (0.68)
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#6a6a6a');
      grad.addColorStop(0.28, '#343434');
      grad.addColorStop(0.50, '#606060');
      grad.addColorStop(0.72, '#383838');
      grad.addColorStop(1.0, '#a8a8a8');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 14000, 0.12, 1);
    },
    { srgb: false, repeatX: 2, repeatY: 1, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    256,
    (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#5a5a5a');
      grad.addColorStop(0.26, '#ececec');
      grad.addColorStop(0.5, '#3c3c3c');
      grad.addColorStop(0.74, '#ececec');
      grad.addColorStop(1.0, '#5a5a5a');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 16000, 0.08, 1);
      // Recessed lap seams & raised bolt heads
      for (const seamX of [w * 0.5, w - 5]) {
        g.fillStyle = '#181818';
        g.fillRect(seamX - 3, 0, 5, h);
        for (const bxOff of [-14, 11]) {
          for (const byFrac of [0.16, 0.36, 0.64, 0.84]) {
            const bx = (seamX + bxOff + w) % w;
            const by = h * byFrac;
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.arc(bx, by, 5, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    },
    3.2,
    { repeatX: 2, repeatY: 1, anisotropy }
  );

  return { map, roughnessMap, normalMap };
}

export function createGravelShoulderTextures(anisotropy: number) {
  const map = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#9a8970';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 110000, 0.18, 1);
      addMicroNoise(g, w, h, 36000, 0.13, 2);
      // Crushed desert stone, limestone & flint gravel pebbles along highway shoulder berm
      for (let i = 0; i < 9500; i++) {
        const px = (i * 4999) % w;
        const py = (i * 3571) % h;
        const s = 2 + (i % 5);
        g.fillStyle =
          i % 4 === 0
            ? 'rgba(58,50,40,0.42)'
            : i % 3 === 0
            ? 'rgba(226,208,176,0.34)'
            : i % 2 === 0
            ? 'rgba(130,112,86,0.32)'
            : 'rgba(178,158,128,0.28)';
        g.fillRect(px, py, s, 2 + ((i * 7) % 4));
      }
    },
    { srgb: true, repeatX: 1, repeatY: 6, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 72000, 0.30, 1);
      addMicroNoise(g, w, h, 18000, 0.18, 2);
      for (let i = 0; i < 2400; i++) {
        const px = (i * 2971) % w;
        const py = (i * 1997) % h;
        g.fillStyle = i % 2 === 0 ? '#cfcfcf' : '#3a3a3a';
        g.fillRect(px, py, 2 + (i % 3), 2 + ((i * 5) % 3));
      }
    },
    3.4,
    { repeatX: 1, repeatY: 6, anisotropy }
  );

  return { map, normalMap };
}

/**
 * Painted Egyptian urban curbstone stripes (alternating weathered yellow/amber & charcoal black)
 */
export function createCurbPaintTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    128,
    (g, w, h) => {
      for (let x = 0; x < w; x += 128) {
        g.fillStyle = (x / 128) % 2 === 0 ? '#f5b800' : '#1c2026';
        g.fillRect(x, 0, 128, h);
      }
      addMicroNoise(g, w, h, 18000, 0.16, 1);
      // Lower road dust & tire scuff grime
      const grime = g.createLinearGradient(0, h * 0.45, 0, h);
      grime.addColorStop(0, 'rgba(34,29,22,0)');
      grime.addColorStop(1, 'rgba(34,29,22,0.52)');
      g.fillStyle = grime;
      g.fillRect(0, h * 0.45, w, h * 0.55);
    },
    { srgb: true, repeatX: 8, repeatY: 1, anisotropy }
  );
}

/**
 * Mamluk Ablaq Carved Limestone Mosque Wall PBR Material (striped cream & warm ochre courses,
 * recessed pointed arch mashrabiya windows with warm interior glow, & Islamic geometric frieze)
 */
export function createMosqueStoneTextures(anisotropy: number) {
  const mk = (isEmissive: boolean) =>
    makeCanvasTex(
      1024,
      1024,
      (g, w, h) => {
        if (isEmissive) {
          g.fillStyle = '#000000';
          g.fillRect(0, 0, w, h);
        } else {
          // Alternating Mamluk ablaq limestone courses (cream / golden sandstone)
          const courseH = 44;
          for (let y = 0; y < h; y += courseH) {
            const band = Math.floor(y / courseH) % 2 === 0;
            g.fillStyle = band ? '#efe2c7' : '#d8ba8a';
            g.fillRect(0, y, w, courseH);
            // Vertical ashlar block joints
            g.fillStyle = 'rgba(72,56,36,0.34)';
            g.fillRect(0, y, w, 2.5);
            const xOff = (Math.floor(y / courseH) % 2) * 52;
            for (let x = -52; x < w + 52; x += 104) {
              g.fillRect(x + xOff, y, 2.5, courseH);
            }
          }
          addMicroNoise(g, w, h, 48000, 0.065, 1);

          // Upper Islamic calligraphic / geometric emerald-and-gold frieze band
          g.fillStyle = '#144b3c';
          g.fillRect(0, 72, w, 66);
          g.fillStyle = '#d4a63a';
          g.fillRect(0, 68, w, 6);
          g.fillRect(0, 136, w, 6);
          for (let x = 28; x < w; x += 64) {
            g.save();
            g.translate(x, 105);
            g.rotate(Math.PI / 4);
            g.strokeStyle = '#f2cc62';
            g.lineWidth = 4;
            g.strokeRect(-14, -14, 28, 28);
            g.restore();
          }

          // Subtle ground weathering
          const grime = g.createLinearGradient(0, h - 140, 0, h);
          grime.addColorStop(0, 'rgba(66,52,36,0)');
          grime.addColorStop(1, 'rgba(66,52,36,0.34)');
          g.fillStyle = grime;
          g.fillRect(0, h - 140, w, 140);
        }

        // Tall pointed-arch stained-glass / mashrabiya mosque windows
        for (const cx of [170, 512, 854]) {
          for (const cy of [340, 740]) {
            const ww = 128;
            const wh = 220;
            const x = cx - ww / 2;
            const y = cy - wh / 2;
            if (!isEmissive) {
              // Carved outer arch recess frame
              g.fillStyle = '#9c8360';
              g.beginPath();
              g.moveTo(x - 16, y + wh);
              g.lineTo(x - 16, y + 70);
              g.quadraticCurveTo(x - 16, y - 22, cx, y - 34);
              g.quadraticCurveTo(x + ww + 16, y - 22, x + ww + 16, y + 70);
              g.lineTo(x + ww + 16, y + wh);
              g.closePath();
              g.fill();

              // Inner warm stained glass / dark wood recess
              const wg = g.createLinearGradient(x, y, x, y + wh);
              wg.addColorStop(0, '#163848');
              wg.addColorStop(0.5, '#2b4a56');
              wg.addColorStop(1, '#584426');
              g.fillStyle = wg;
              g.beginPath();
              g.moveTo(x, y + wh);
              g.lineTo(x, y + 70);
              g.quadraticCurveTo(x, y, cx, y - 14);
              g.quadraticCurveTo(x + ww, y, x + ww, y + 70);
              g.lineTo(x + ww, y + wh);
              g.closePath();
              g.fill();

              // Ornate wooden lattice grid
              g.strokeStyle = '#3d2c1c';
              g.lineWidth = 4;
              for (let gx = x + 22; gx < x + ww; gx += 22) {
                g.beginPath();
                g.moveTo(gx, y + 40);
                g.lineTo(gx, y + wh);
                g.stroke();
              }
              for (let gy = y + 60; gy < y + wh; gy += 32) {
                g.beginPath();
                g.moveTo(x, gy);
                g.lineTo(x + ww, gy);
                g.stroke();
              }
            } else {
              const eg = g.createLinearGradient(x, y, x, y + wh);
              eg.addColorStop(0, '#ffe399');
              eg.addColorStop(0.6, '#d99842');
              eg.addColorStop(1, '#6b3e18');
              g.fillStyle = eg;
              g.beginPath();
              g.moveTo(x + 6, y + wh - 4);
              g.lineTo(x + 6, y + 72);
              g.quadraticCurveTo(x + 6, y + 6, cx, y - 6);
              g.quadraticCurveTo(x + ww - 6, y + 6, x + ww - 6, y + 72);
              g.lineTo(x + ww - 6, y + wh - 4);
              g.closePath();
              g.fill();
            }
          }
        }
      },
      { srgb: true, anisotropy }
    );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#b4b4b4';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 22) {
        g.fillStyle = '#3c3c3c';
        g.fillRect(0, y, w, 2);
        const xOff = (Math.floor(y / 22) % 2) * 26;
        for (let x = -26; x < w + 26; x += 52) {
          g.fillRect(x + xOff, y, 2, 22);
        }
      }
      addMicroNoise(g, w, h, 24000, 0.14, 1);
      // Recessed window arches
      for (const cx of [85, 256, 427]) {
        for (const cy of [170, 370]) {
          g.fillStyle = '#202020';
          g.fillRect(cx - 32, cy - 42, 64, 96);
        }
      }
    },
    3.4,
    { anisotropy }
  );

  return { map: mk(false), emissiveMap: mk(true), normalMap };
}

/**
 * Carved Mamluk Ribbed Limestone/Marble Dome PBR Texture Set
 */
export function createMosqueDomeTextures(anisotropy: number) {
  const map = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      // Warm carved marble-limestone ivory base
      const base = g.createLinearGradient(0, 0, 0, h);
      base.addColorStop(0.0, '#fbf6eb');
      base.addColorStop(0.65, '#eadbc0');
      base.addColorStop(1.0, '#d2be9a');
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 38000, 0.055, 1);

      // Ornate carved vertical ribs & chevron arabesque bands
      const ribs = 24;
      const rw = w / ribs;
      for (let i = 0; i < ribs; i++) {
        const rx = i * rw;
        const rg = g.createLinearGradient(rx, 0, rx + rw, 0);
        rg.addColorStop(0.0, 'rgba(92,74,50,0.34)');
        rg.addColorStop(0.3, 'rgba(255,252,244,0.32)');
        rg.addColorStop(0.7, 'rgba(255,252,244,0.12)');
        rg.addColorStop(1.0, 'rgba(92,74,50,0.34)');
        g.fillStyle = rg;
        g.fillRect(rx, 0, rw, h);
      }

      // Carved emerald & gold ornamental drum collar near bottom
      g.fillStyle = '#155442';
      g.fillRect(0, h * 0.84, w, h * 0.10);
      g.fillStyle = '#d4a63a';
      g.fillRect(0, h * 0.83, w, 10);
      g.fillRect(0, h * 0.94, w, 10);
      for (let x = 24; x < w; x += 64) {
        g.strokeStyle = '#f2cc62';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x, h * 0.89);
        g.lineTo(x + 32, h * 0.855);
        g.lineTo(x + 64, h * 0.89);
        g.lineTo(x + 32, h * 0.925);
        g.closePath();
        g.stroke();
      }
    },
    { srgb: true, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      const ribs = 24;
      const rw = w / ribs;
      for (let i = 0; i < ribs; i++) {
        const rx = i * rw;
        const rg = g.createLinearGradient(rx, 0, rx + rw, 0);
        rg.addColorStop(0.0, '#2a2a2a');
        rg.addColorStop(0.5, '#f0f0f0');
        rg.addColorStop(1.0, '#2a2a2a');
        g.fillStyle = rg;
        g.fillRect(rx, 0, rw, h);
      }
      addMicroNoise(g, w, h, 14000, 0.08, 1);
    },
    3.6,
    { anisotropy }
  );

  return { map, normalMap };
}

/**
 * Weathered red/white concrete Jersey barrier PBR textures with chipped paint & aggregate relief.
 */
export function createJerseyBarrierTextures(anisotropy: number) {
  const map = makeCanvasTex(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#cbd0d6';
      g.fillRect(0, 0, w, h);
      // Alternating high-visibility painted red & white stripes
      for (let x = 0; x < w; x += 64) {
        g.fillStyle = (x / 64) % 2 === 0 ? '#dc2626' : '#f1f5f9';
        g.fillRect(x, 0, 64, h);
      }
      // Subtle lower road dirt & tire scuff grime gradient
      const dirt = g.createLinearGradient(0, h * 0.45, 0, h);
      dirt.addColorStop(0, 'rgba(62,54,44,0)');
      dirt.addColorStop(1, 'rgba(42,36,30,0.68)');
      g.fillStyle = dirt;
      g.fillRect(0, 0, w, h);
      // Chipped concrete patches exposing raw aggregate underneath
      let s = 4242;
      for (let i = 0; i < 140; i++) {
        s = (s * 1664525 + 1013904223) | 0;
        const cx = ((s >>> 16) & 0x7fff) % w;
        s = (s * 1664525 + 1013904223) | 0;
        const cy = ((s >>> 16) & 0x7fff) % h;
        s = (s * 1664525 + 1013904223) | 0;
        const r = 3 + (s & 7);
        g.fillStyle = 'rgba(130,126,118,0.55)';
        g.fillRect(cx, cy, r * 1.4, r * 0.8);
      }
      addMicroNoise(g, w, h, 4500, 0.12, 1);
    },
    { srgb: true, anisotropy, repeatX: 2, repeatY: 1 }
  );
  const normalMap = makeNormalMapFromHeight(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#888888';
      g.fillRect(0, 0, w, h);
      let s = 9191;
      for (let i = 0; i < 900; i++) {
        s = (s * 1664525 + 1013904223) | 0;
        const x = ((s >>> 16) & 0x7fff) % w;
        s = (s * 1664525 + 1013904223) | 0;
        const y = ((s >>> 16) & 0x7fff) % h;
        s = (s * 1664525 + 1013904223) | 0;
        const v = 90 + (s & 95);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x, y, 3, 2);
      }
      // Subtle molded concrete seam lines
      g.fillStyle = '#383838';
      g.fillRect(w * 0.5 - 2, 0, 4, h);
    },
    2.8,
    { anisotropy, repeatX: 2, repeatY: 1 }
  );
  return { map, normalMap };
}

export interface EuroTrailerTextureSet {
  sideTex: THREE.CanvasTexture;
  rearTex: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
}

/**
 * European Actros-style Curtain-Sider (Tautliner) side & rear door textures with
 * vertical tension straps, metallic ratchet buckles, reflective safety tape, and company livery.
 */
export function createEuroCurtainTrailerTextures(
  opts: {
    tarpColor: string;
    accentColor: string;
    companyAr: string;
    subEn: string;
    badgeText: string;
  },
  anisotropy: number
): EuroTrailerTextureSet {
  const sideTex = makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      // Base satin-matte tarpaulin gradient
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0.0, opts.tarpColor);
      bg.addColorStop(0.55, opts.tarpColor);
      bg.addColorStop(1.0, '#0a0d12');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      // Subtle vertical canvas sag/pleats & specular folds
      const bayCount = 18;
      const bayW = w / bayCount;
      for (let i = 0; i < bayCount; i++) {
        const bx = i * bayW;
        const pleat = g.createLinearGradient(bx, 0, bx + bayW, 0);
        pleat.addColorStop(0.0, 'rgba(0,0,0,0.22)');
        pleat.addColorStop(0.22, 'rgba(255,255,255,0.06)');
        pleat.addColorStop(0.5, 'rgba(255,255,255,0.11)');
        pleat.addColorStop(0.8, 'rgba(0,0,0,0.08)');
        pleat.addColorStop(1.0, 'rgba(0,0,0,0.25)');
        g.fillStyle = pleat;
        g.fillRect(bx, 12, bayW, h - 38);
      }

      // Upper aluminum curtain rail & lower tension rail
      g.fillStyle = '#94a3b8';
      g.fillRect(0, 0, w, 9);
      g.fillStyle = '#475569';
      g.fillRect(0, 9, w, 4);

      g.fillStyle = '#cbd5e1';
      g.fillRect(0, h - 22, w, 22);
      g.fillStyle = '#334155';
      g.fillRect(0, h - 25, w, 3);

      // Sleek company racing accent stripe & branding panel
      g.fillStyle = opts.accentColor;
      g.fillRect(0, 42, w, 7);
      g.fillRect(0, h - 32, w, 4);

      // Subtle translucent dark backing behind company lettering
      g.fillStyle = 'rgba(8, 12, 18, 0.42)';
      g.fillRect(150, 66, w - 300, 122);
      g.strokeStyle = opts.accentColor;
      g.lineWidth = 3;
      g.strokeRect(150, 66, w - 300, 122);

      // Left geometric emblem medallion
      g.save();
      g.translate(215, 127);
      g.strokeStyle = '#e2e8f0';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, 32, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = opts.accentColor;
      g.font = 'bold 24px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(opts.badgeText, 0, 1);
      g.restore();

      // Company Arabic & English typography
      g.fillStyle = '#f8fafc';
      g.font = 'bold 42px sans-serif';
      g.textAlign = 'center';
      g.fillText(opts.companyAr, w * 0.54, 118);

      g.fillStyle = '#cbd5e1';
      g.font = 'bold 22px monospace';
      g.fillText(opts.subEn, w * 0.54, 162);

      // Vertical webbing straps & stainless tension buckles over the curtain
      for (let i = 0; i <= bayCount; i++) {
        const sx = Math.min(w - 6, Math.round(i * bayW));
        // Subtle vertical strap shadow
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.fillRect(sx - 2, 10, 6, h - 32);
        // Dark reinforced webbing strap
        g.fillStyle = 'rgba(22,26,34,0.85)';
        g.fillRect(sx - 1, 10, 4, h - 32);
        // Metallic silver ratchet buckle at bottom aluminum rail
        g.fillStyle = '#e2e8f0';
        g.fillRect(sx - 4, h - 20, 10, 15);
        g.fillStyle = '#334155';
        g.fillRect(sx - 2, h - 16, 6, 7);
      }

      // ECE-104 amber/silver reflective contour markers along lower aluminum sill
      for (let x = 24; x < w - 24; x += 64) {
        g.fillStyle = '#f59e0b';
        g.fillRect(x, h - 14, 24, 6);
      }
      addMicroNoise(g, w, h, 8000, 0.06, 1);
    },
    { srgb: true, anisotropy, clamp: true }
  );

  const rearTex = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = opts.tarpColor;
      g.fillRect(0, 0, w, h);

      // Aluminum perimeter frame
      g.strokeStyle = '#94a3b8';
      g.lineWidth = 18;
      g.strokeRect(9, 9, w - 18, h - 18);

      // Center double-door rubber gasket seam
      g.fillStyle = '#090d12';
      g.fillRect(w * 0.5 - 6, 18, 12, h - 36);

      // Top & vertical high-visibility orange/red ECE-104 contour tape (like reference rear view)
      g.fillStyle = '#f97316';
      g.fillRect(14, 14, w - 28, 10);
      for (let y = 32; y < h - 36; y += 36) {
        g.fillStyle = (y / 36) % 2 === 0 ? '#f97316' : '#ef4444';
        g.fillRect(14, y, 10, 26);
        g.fillRect(w - 24, y, 10, 26);
      }

      // Subtle company badge on upper rear door
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.font = 'bold 28px monospace';
      g.textAlign = 'center';
      g.fillText(opts.badgeText, w * 0.27, 92);
      g.fillStyle = opts.accentColor;
      g.fillRect(w * 0.55, 74, 150, 12);

      // Rear lower hazard chevron stripe
      for (let x = 20; x < w - 20; x += 32) {
        g.fillStyle = ((x - 20) / 32) % 2 === 0 ? '#facc15' : '#dc2626';
        g.fillRect(x, h - 22, 24, 10);
      }
      addMicroNoise(g, w, h, 4000, 0.06, 1);
    },
    { srgb: true, anisotropy, clamp: true }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    128,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      const bayCount = 18;
      const bayW = w / bayCount;
      for (let i = 0; i < bayCount; i++) {
        const bx = i * bayW;
        const p = g.createLinearGradient(bx, 0, bx + bayW, 0);
        p.addColorStop(0.0, '#585858');
        p.addColorStop(0.5, '#b8b8b8');
        p.addColorStop(1.0, '#585858');
        g.fillStyle = p;
        g.fillRect(bx, 0, bayW, h);
        g.fillStyle = '#e8e8e8';
        g.fillRect(bx, 0, 3, h);
      }
    },
    2.4,
    { anisotropy }
  );

  return { sideTex, rearTex, normalMap };
}

export interface FeluccaTextureSet {
  hullTex: THREE.CanvasTexture;
  hullNormal: THREE.DataTexture;
  sailTex: THREE.CanvasTexture;
  canopyTex: THREE.CanvasTexture;
  cushionTex: THREE.CanvasTexture;
  flagTex: THREE.CanvasTexture;
}

/**
 * Draws a crisp stylized Egyptian Eagle of Saladin (نسر صلاح الدين) onto a 2D canvas context.
 */
function drawEgyptianEagle(g: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  g.save();
  g.translate(cx, cy);
  const s = size / 100;
  g.scale(s, s);

  // Golden wings & tail plumage
  g.fillStyle = '#c89428';
  g.strokeStyle = '#6b470c';
  g.lineWidth = 2.6;

  // Wings outer silhouette
  g.beginPath();
  g.moveTo(-48, -28);
  g.lineTo(-14, -30);
  g.lineTo(-8, -42);
  g.lineTo(0, -48);
  g.lineTo(9, -40);
  g.lineTo(14, -30);
  g.lineTo(48, -28);
  g.lineTo(42, 16);
  g.lineTo(18, 22);
  g.lineTo(14, 42);
  g.lineTo(0, 48);
  g.lineTo(-14, 42);
  g.lineTo(-18, 22);
  g.lineTo(-42, 16);
  g.closePath();
  g.fill();
  g.stroke();

  // Feather rib lines on both wings
  g.strokeStyle = '#785112';
  g.lineWidth = 1.8;
  for (const sx of [-1, 1]) {
    for (let f = 0; f < 4; f++) {
      g.beginPath();
      g.moveTo(sx * (19 + f * 6), -24);
      g.lineTo(sx * (17 + f * 6), 14 - f * 2);
      g.stroke();
    }
  }

  // Eagle head facing left
  g.fillStyle = '#d4a134';
  g.beginPath();
  g.arc(-1, -38, 8, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(-8, -40);
  g.lineTo(-16, -37);
  g.lineTo(-8, -33);
  g.closePath();
  g.fill();

  // Chest shield (Red / White / Black vertical tricolor)
  g.fillStyle = '#ce1126';
  g.fillRect(-13, -18, 8.6, 30);
  g.fillStyle = '#ffffff';
  g.fillRect(-4.4, -18, 8.8, 30);
  g.fillStyle = '#111111';
  g.fillRect(4.4, -18, 8.6, 30);
  g.strokeStyle = '#785112';
  g.lineWidth = 2;
  g.strokeRect(-13, -18, 26, 30);

  // Base pedestal scroll
  g.fillStyle = '#d4a134';
  g.fillRect(-24, 40, 48, 9);
  g.strokeRect(-24, 40, 48, 9);

  g.restore();
}

/**
 * Draws the ancient Egyptian Eye of Horus (Wedjat) emblem onto the felucca bow.
 */
function drawEyeOfHorus(g: CanvasRenderingContext2D, cx: number, cy: number, scale: number) {
  g.save();
  g.translate(cx, cy);
  g.scale(scale, scale);

  g.strokeStyle = '#111827';
  g.lineWidth = 3.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Curved eyebrow
  g.beginPath();
  g.moveTo(-22, -12);
  g.quadraticCurveTo(2, -20, 24, -10);
  g.stroke();

  // Almond eye outline with gold/cream fill
  g.fillStyle = '#f8fafc';
  g.beginPath();
  g.moveTo(-20, 0);
  g.quadraticCurveTo(0, -12, 20, 0);
  g.quadraticCurveTo(0, 11, -20, 0);
  g.closePath();
  g.fill();
  g.stroke();

  // Gold iris & dark pupil
  g.fillStyle = '#d4a134';
  g.beginPath();
  g.arc(0, 0, 6.5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#111827';
  g.beginPath();
  g.arc(0, 0, 3.3, 0, Math.PI * 2);
  g.fill();

  // Winged outer eyeliner tail
  g.beginPath();
  g.moveTo(20, 0);
  g.lineTo(28, -2);
  g.stroke();

  // Vertical teardrop & spiral flourish below eye
  g.beginPath();
  g.moveTo(-2, 7);
  g.lineTo(-4, 21);
  g.stroke();
  g.beginPath();
  g.moveTo(4, 7);
  g.quadraticCurveTo(10, 18, 17, 19);
  g.quadraticCurveTo(22, 18, 20, 13);
  g.stroke();

  g.restore();
}

/**
 * Procedural weathered planked hull, stitched lateen sail with Eagle & red/blue bands,
 * woven reed sunshade canopy, traditional Egyptian kilim cushions, and national flag.
 */
export function createFeluccaTextures(anisotropy: number): FeluccaTextureSet {
  // U runs stern (0.0) -> bow (1.0), V runs keel (0.0) -> gunwale (1.0)
  const hullTex = makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      // Base weathered cream-white upper hull wood
      g.fillStyle = '#e7dfd1';
      g.fillRect(0, 0, w, h);

      // Horizontal wood plank seams + subtle weathered paint patina
      for (let py = 0; py < h; py += 22) {
        g.fillStyle = py % 44 === 0 ? 'rgba(92,58,32,0.10)' : 'rgba(255,255,255,0.12)';
        g.fillRect(0, py, w, 20);
        g.fillStyle = 'rgba(58,36,18,0.34)';
        g.fillRect(0, py + 20, w, 2);
      }

      // Deep terracotta-red anti-fouling lower hull (V: 0 .. 0.28 -> canvas bottom)
      const lowerH = Math.round(h * 0.28);
      g.fillStyle = '#991b1b';
      g.fillRect(0, h - lowerH, w, lowerH);
      g.fillStyle = '#7f1d1d';
      g.fillRect(0, h - lowerH, w, 4);

      // Twin crimson horizontal stripes along upper white planking
      g.fillStyle = '#b91c1c';
      g.fillRect(0, Math.round(h * 0.44), w, 12);
      g.fillRect(0, h - lowerH - 18, w, 8);

      // Cobalt blue top gunwale & bow stem stripe (canvas top = gunwale rim)
      g.fillStyle = '#1d4ed8';
      g.fillRect(0, 0, w, 24);
      g.fillStyle = '#1e3a8a';
      g.fillRect(0, 24, w, 5);
      // Blue painted bow stem zone near u > 0.93
      g.fillStyle = '#1d4ed8';
      g.fillRect(Math.round(w * 0.93), 0, Math.round(w * 0.07), h - lowerH + 10);

      // Authentic weathered wood flecks & paint wear along planks
      let seed = 7319;
      for (let i = 0; i < 360; i++) {
        seed = (seed * 1664525 + 1013904223) | 0;
        const fx = ((seed >>> 16) & 0x7fff) % w;
        seed = (seed * 1664525 + 1013904223) | 0;
        const fy = ((seed >>> 16) & 0x7fff) % h;
        g.fillStyle = i % 3 === 0 ? 'rgba(102,68,38,0.22)' : 'rgba(65,44,24,0.16)';
        g.fillRect(fx, fy, 10 + (i % 18), 3);
      }

      // Eye of Horus painted cleanly near the bow (u ~ 0.855)
      drawEyeOfHorus(g, w * 0.855, h * 0.26, 0.92);

      addMicroNoise(g, w, h, 8000, 0.08, 1);
    },
    { srgb: true, anisotropy, clamp: true }
  );

  const hullNormal = makeNormalMapFromHeight(
    512,
    128,
    (g, w, h) => {
      g.fillStyle = '#929292';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 11) {
        g.fillStyle = '#404040';
        g.fillRect(0, y + 10, w, 1.5);
      }
    },
    2.2,
    { anisotropy }
  );

  // Sail UV coordinates: (0,0) = mast tack, (0,1) = mast peak, (1,0) = aft clew
  // In canvas coordinates (y=0 is top = V=1, y=h is bottom = V=0):
  // Peak is (0, 0), Tack is (0, h), Clew is (w, h).
  // Diagonal luff/yard runs from (0, 0) to (w, h)!
  const sailTex = makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      // Natural warm cream stitched sailcloth
      const bg = g.createLinearGradient(0, 0, w * 0.7, h);
      bg.addColorStop(0.0, '#f4ecdc');
      bg.addColorStop(0.55, '#ebe0cc');
      bg.addColorStop(1.0, '#d8cab2');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      // Subtle woven sailcloth panel seams perpendicular/diagonal to yard
      g.strokeStyle = 'rgba(120, 96, 68, 0.24)';
      g.lineWidth = 3;
      for (let i = 1; i < 14; i++) {
        const t = i / 14;
        g.beginPath();
        g.moveTo(0, t * h);
        g.lineTo(t * w, t * h);
        g.stroke();
      }
      for (let i = 1; i < 12; i++) {
        const x = (i / 12) * w;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, h);
        g.stroke();
      }

      // Parallel Red & Royal Blue stripes running along the diagonal upper yard edge (0,0 -> w,h)
      g.save();
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, h);
      g.strokeStyle = '#c81e1e';
      g.lineWidth = 52;
      g.stroke();

      g.beginPath();
      g.moveTo(-26, 36);
      g.lineTo(w - 26, h + 36);
      g.strokeStyle = '#1d4ed8';
      g.lineWidth = 26;
      g.stroke();
      g.restore();

      // Golden Eagle of Saladin centered cleanly in the sail triangle (~(0.27*w, 0.63*h))
      drawEgyptianEagle(g, w * 0.28, h * 0.63, 210);

      addMicroNoise(g, w, h, 12000, 0.06, 1);
    },
    { srgb: true, anisotropy, clamp: true }
  );

  const canopyTex = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#c9a675';
      g.fillRect(0, 0, w, h);
      // Woven palm/bamboo reed strips
      for (let y = 0; y < h; y += 12) {
        g.fillStyle = (y / 12) % 2 === 0 ? 'rgba(92,64,34,0.18)' : 'rgba(255,236,204,0.14)';
        g.fillRect(0, y, w, 10);
      }
      for (let x = 0; x < w; x += 16) {
        g.fillStyle = 'rgba(84,56,28,0.16)';
        g.fillRect(x, 0, 3, h);
      }
      // Scalloped brown border edge
      g.fillStyle = '#784e2a';
      g.fillRect(0, 0, w, 18);
      g.fillRect(0, h - 18, w, 18);
      addMicroNoise(g, w, h, 5000, 0.08, 1);
    },
    { srgb: true, anisotropy, repeatX: 2, repeatY: 2 }
  );

  const cushionTex = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      // Rich crimson Egyptian kilim base
      g.fillStyle = '#8b1e24';
      g.fillRect(0, 0, w, h);

      const cell = 64;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const cx = x + cell * 0.5;
          const cy = y + cell * 0.5;
          // Black outer diamond
          g.fillStyle = '#141414';
          g.beginPath();
          g.moveTo(cx, y + 6);
          g.lineTo(x + cell - 6, cy);
          g.lineTo(cx, y + cell - 6);
          g.lineTo(x + 6, cy);
          g.closePath();
          g.fill();
          // Gold inner diamond
          g.fillStyle = '#eab308';
          g.beginPath();
          g.moveTo(cx, y + 14);
          g.lineTo(x + cell - 14, cy);
          g.lineTo(cx, y + cell - 14);
          g.lineTo(x + 14, cy);
          g.closePath();
          g.fill();
          // White geometric star center
          g.fillStyle = '#fef2f2';
          g.fillRect(cx - 5, cy - 5, 10, 10);
        }
      }
      addMicroNoise(g, w, h, 5000, 0.07, 1);
    },
    { srgb: true, anisotropy, repeatX: 3, repeatY: 1 }
  );

  const flagTex = makeCanvasTex(
    256,
    160,
    (g, w, h) => {
      g.fillStyle = '#ce1126';
      g.fillRect(0, 0, w, h / 3);
      g.fillStyle = '#ffffff';
      g.fillRect(0, h / 3, w, h / 3);
      g.fillStyle = '#111111';
      g.fillRect(0, (h * 2) / 3, w, h / 3);
      drawEgyptianEagle(g, w * 0.5, h * 0.5, 42);
    },
    { srgb: true, anisotropy, clamp: true }
  );

  return { hullTex, hullNormal, sailTex, canopyTex, cushionTex, flagTex };
}

