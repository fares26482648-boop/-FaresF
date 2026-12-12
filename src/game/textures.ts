import * as THREE from 'three';
import { TimeOfDay } from './types';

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
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext(
    '2d',
    opts.willReadFrequently === false ? undefined : { willReadFrequently: true }
  )!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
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
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const invA = 1 - alpha;
  // Deterministic fast LCG PRNG avoids per-iteration Math.random & CSS string allocation
  let seed = (w * 73856093) ^ (h * 19349663) ^ count;
  for (let i = 0; i < count; i++) {
    seed = (seed * 1664525 + 1013904223) | 0;
    const x = ((seed >>> 16) & 0x7fff) % w;
    seed = (seed * 1664525 + 1013904223) | 0;
    const y = ((seed >>> 16) & 0x7fff) % h;
    seed = (seed * 1664525 + 1013904223) | 0;
    const v = (seed >>> 24) & 0xff;
    const va = v * alpha;
    if (size <= 1) {
      const idx = (y * w + x) * 4;
      d[idx] = d[idx] * invA + va;
      d[idx + 1] = d[idx + 1] * invA + va;
      d[idx + 2] = d[idx + 2] * invA + va;
    } else {
      const maxDy = Math.min(size, h - y);
      const maxDx = Math.min(size, w - x);
      for (let dy = 0; dy < maxDy; dy++) {
        let idx = ((y + dy) * w + x) * 4;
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
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  drawHeight(ctx, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const scale = strength / 255;

  for (let y = 0; y < h; y++) {
    const yUp = (y === 0 ? h - 1 : y - 1) * w;
    const yMid = y * w;
    const yDn = (y === h - 1 ? 0 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xL = x === 0 ? w - 1 : x - 1;
      const xR = x === w - 1 ? 0 : x + 1;
      const hL = src[(yMid + xL) * 4];
      const hR = src[(yMid + xR) * 4];
      const hD = src[(yDn + x) * 4];
      const hU = src[(yUp + x) * 4];
      const nx = (hL - hR) * scale;
      const ny = (hU - hD) * scale;
      const invLen = 1 / Math.hypot(nx, ny, 1.0);
      const idx = (yMid + x) * 4;
      out[idx] = ((nx * invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 1] = ((ny * invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
      out[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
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
    4096,
    2048,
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

      // Soft natural sunlit cloud streaks reflected across hood & roof clearcoat
      for (let i = 0; i < 32; i++) {
        const cx = (i / 32) * w + ((i * 37) % 55);
        const cy = h * (0.11 + ((i * 19) % 25) * 0.01);
        const rx = 80 + ((i * 41) % 140);
        const cg = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
        const col = tod === 'night' ? '150,210,255' : tod === 'golden' ? '255,238,200' : '255,255,255';
        const op = tod === 'night' ? 0.34 : 0.68;
        cg.addColorStop(0, `rgba(${col},${op})`);
        cg.addColorStop(1, `rgba(${col},0)`);
        g.save();
        g.translate(cx, cy);
        g.scale(1.75, 0.32);
        g.translate(-cx, -cy);
        g.fillStyle = cg;
        g.beginPath();
        g.arc(cx, cy, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      // Twin crisp zenith softbox specular ribbons for hyper-sharp car hood, roof & fender liquid-metal highlights
      const ribbon = g.createLinearGradient(0, h * 0.02, 0, h * 0.14);
      ribbon.addColorStop(0, 'rgba(255,255,255,0)');
      ribbon.addColorStop(0.45, tod === 'night' ? 'rgba(182,232,255,0.88)' : 'rgba(255,255,255,1.0)');
      ribbon.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ribbon;
      g.fillRect(0, h * 0.02, w, h * 0.12);

      const shoulderRibbon = g.createLinearGradient(0, h * 0.21, 0, h * 0.30);
      shoulderRibbon.addColorStop(0, 'rgba(255,255,255,0)');
      shoulderRibbon.addColorStop(0.5, tod === 'night' ? 'rgba(130,205,255,0.48)' : 'rgba(255,250,242,0.72)');
      shoulderRibbon.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = shoulderRibbon;
      g.fillRect(0, h * 0.21, w, h * 0.09);

      // Crisp horizon bounce line for sharp door-creases & widebody haunch specular reads
      const horizonRibbon = g.createLinearGradient(0, horizonY - 14, 0, horizonY + 16);
      horizonRibbon.addColorStop(0, 'rgba(255,255,255,0)');
      horizonRibbon.addColorStop(0.45, tod === 'night' ? 'rgba(155,222,255,0.82)' : 'rgba(255,253,246,0.98)');
      horizonRibbon.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = horizonRibbon;
      g.fillRect(0, horizonY - 14, w, 30);

      // Natural ground/asphalt bounce below horizon for crisp lower-flank contrast
      const grd = g.createLinearGradient(0, horizonY, 0, h);
      grd.addColorStop(0.0, tod === 'night' ? '#1e304e' : '#504c47');
      grd.addColorStop(0.22, '#131822');
      grd.addColorStop(1.0, '#05070b');
      g.fillStyle = grd;
      g.fillRect(0, horizonY, w, h - horizonY);

      // Architectural & coastal horizon silhouettes
      let x = 0;
      let step = 0;
      while (x < w) {
        const bw = 28 + ((step * 19) % 38);
        const bh = 40 + ((step * 43) % 130);
        g.fillStyle = tod === 'day' ? 'rgba(24,44,72,0.52)' : 'rgba(6,12,22,0.90)';
        g.fillRect(x, horizonY - bh, bw - 4, bh);
        g.fillStyle =
          tod === 'night'
            ? 'rgba(150,232,255,0.68)'
            : tod === 'day'
            ? 'rgba(240,250,255,0.56)'
            : 'rgba(255,228,168,0.58)';
        for (let wy = horizonY - bh + 6; wy < horizonY - 8; wy += 13) {
          g.fillRect(x + 3, wy, bw - 10, 3);
        }
        x += bw;
        step++;
      }

      for (let lx = 40; lx < w; lx += 88) {
        const lg = g.createRadialGradient(lx, horizonY + 10, 2, lx, horizonY + 10, 36);
        lg.addColorStop(0, tod === 'day' ? 'rgba(255,255,255,0.66)' : 'rgba(255,226,156,0.96)');
        lg.addColorStop(1, 'rgba(255,190,110,0)');
        g.fillStyle = lg;
        g.fillRect(lx - 36, horizonY - 26, 72, 72);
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
    128,
    128,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const vert = g.createLinearGradient(0, 0, 0, h);
      vert.addColorStop(0.0, 'rgba(255,255,255,0.92)');
      vert.addColorStop(0.28, 'rgba(255,255,255,0.38)');
      vert.addColorStop(0.7, 'rgba(255,255,255,0.08)');
      vert.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = vert;
      g.fillRect(0, 0, w, h);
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

      // Directional wind-sculpted Saharan sand ripples (dual-frequency organic ridges)
      const img = g.getImageData(0, 0, w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const u = (x / w) * Math.PI * 2;
          const v = (y / h) * Math.PI * 2;
          const warp = Math.sin(u * 2 + v * 3) * 0.45 + Math.cos(u * 5 - v * 2) * 0.22;
          const ripple1 = Math.sin(v * 22 + u * 4 + warp * 2.4);
          const ripple2 = Math.sin(v * 46 - u * 6 + warp * 1.5) * 0.42;
          const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
          const gNorm = grain - Math.floor(grain) - 0.5;
          // Asymmetric windward/leeward dune slope
          const asym = Math.pow(ripple1 * 0.5 + 0.5, 1.35) * 2 - 1;
          const val = 128 + asym * 36 + ripple2 * 18 + gNorm * 28;
          const c = Math.max(0, Math.min(255, val | 0));
          const idx = (y * w + x) * 4;
          d[idx] = c;
          d[idx + 1] = c;
          d[idx + 2] = c;
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);

      // Subtle wind-eroded pebble hollows & dune crests
      for (let i = 0; i < 90; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const r = 6 + Math.random() * 18;
        const gr = g.createRadialGradient(x, y, 1, x, y, r);
        const shade = Math.random() < 0.5 ? 'rgba(218,218,218,0.18)' : 'rgba(42,42,42,0.18)';
        gr.addColorStop(0, shade);
        gr.addColorStop(1, 'rgba(128,128,128,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    2.9,
    { repeatX: 220, repeatY: 220, anisotropy }
  );
}

export function createDesertTerrainTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#ece2cf';
      g.fillRect(0, 0, w, h);

      // Wind-swept sand ripple shading matching normal map frequency
      for (let y = 0; y < h; y += 18) {
        g.strokeStyle = 'rgba(156,126,84,0.22)';
        g.lineWidth = 5;
        g.beginPath();
        for (let x = 0; x <= w; x += 24) {
          const u = (x / w) * Math.PI * 2;
          const wy = y + Math.sin(u * 2 + y * 0.05) * 4.5 + Math.cos(u * 5) * 2;
          if (x === 0) g.moveTo(x, wy);
          else g.lineTo(x, wy);
        }
        g.stroke();

        g.strokeStyle = 'rgba(255,248,232,0.18)';
        g.lineWidth = 2;
        g.beginPath();
        for (let x = 0; x <= w; x += 24) {
          const u = (x / w) * Math.PI * 2;
          const wy = y - 3 + Math.sin(u * 2 + y * 0.05) * 4.5 + Math.cos(u * 5) * 2;
          if (x === 0) g.moveTo(x, wy);
          else g.lineTo(x, wy);
        }
        g.stroke();
      }

      // Fine silica & desert quartz sparkle + scattered mineral gravel specks
      addMicroNoise(g, w, h, 36000, 0.12, 1);
      for (let i = 0; i < 1400; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const sz = 1.0 + Math.random() * 2.0;
        g.fillStyle =
          Math.random() < 0.35
            ? 'rgba(255,246,220,0.28)'
            : Math.random() < 0.7
            ? 'rgba(128,96,56,0.24)'
            : 'rgba(82,62,40,0.20)';
        g.fillRect(x, y, sz, sz);
      }
    },
    { srgb: true, repeatX: 240, repeatY: 240, anisotropy, willReadFrequently: true }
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
      // Sun-baked charcoal-basalt asphalt base (natural mineral warm-cool balance)
      g.fillStyle = '#282b30';
      g.fillRect(0, 0, actualW, actualH);
      // Multi-scale crushed granite & basalt aggregate grain
      addMicroNoise(g, actualW, actualH, 58000, 0.11, 1);
      addMicroNoise(g, actualW, actualH, 16000, 0.065, 2);
      addMicroNoise(g, actualW, actualH, 4200, 0.045, 3);

      // Subtle light quartz / limestone mineral flecks embedded in asphalt
      for (let i = 0; i < 3600; i++) {
        const fx = ((i * 7919) % actualW);
        const fy = ((i * 6271) % actualH);
        g.fillStyle = i % 3 === 0 ? 'rgba(170,164,152,0.16)' : 'rgba(14,16,20,0.22)';
        g.fillRect(fx, fy, 1.5, 1.5);
      }

      g.save();
      g.scale(actualW / 2048, actualH / 2048);
      const w = 2048;
      const h = 2048;

      // Subtle longitudinal paving machine seam & bitumen expansion joints
      g.fillStyle = 'rgba(9,10,13,0.42)';
      g.fillRect(0, 1021, w, 5);
      g.fillRect(w * 0.5 - 2, 0, 4, h);

      // Realistic tar-sealed alligator & longitudinal asphalt cracks
      g.strokeStyle = 'rgba(10,11,14,0.68)';
      g.lineWidth = 4.5;
      for (let ci = 0; ci < 9; ci++) {
        let cx = 190 + ((ci * 239) % (w - 380));
        let cy = (ci * 227) % h;
        g.beginPath();
        g.moveTo(cx, cy);
        for (let s = 0; s < 6; s++) {
          cx += (((ci + s) % 2 === 0 ? 1 : -1) * (18 + ((s * 23) % 40)));
          cy += 38 + ((ci * 17 + s * 31) % 52);
          g.lineTo(cx, cy);
        }
        g.stroke();
      }
      // Subtle patched tarmac repairs with tar borders
      for (const [px, py, pw, ph] of [
        [410, 440, 150, 220],
        [1365, 1320, 175, 195],
        [720, 1580, 115, 140],
      ]) {
        g.fillStyle = 'rgba(20,22,26,0.46)';
        g.fillRect(px, py, pw, ph);
        g.strokeStyle = 'rgba(8,9,11,0.58)';
        g.lineWidth = 3;
        g.strokeRect(px, py, pw, ph);
      }

      // Dusty Saharan sand drift & gutter darkening along outer shoulder margins
      const leftShoulder = g.createLinearGradient(0, 0, 108, 0);
      leftShoulder.addColorStop(0, 'rgba(148,124,88,0.52)');
      leftShoulder.addColorStop(0.32, 'rgba(34,32,30,0.42)');
      leftShoulder.addColorStop(1, 'rgba(10,12,16,0)');
      g.fillStyle = leftShoulder;
      g.fillRect(0, 0, 108, h);

      const rightShoulder = g.createLinearGradient(w - 108, 0, w, 0);
      rightShoulder.addColorStop(0, 'rgba(10,12,16,0)');
      rightShoulder.addColorStop(0.68, 'rgba(34,32,30,0.42)');
      rightShoulder.addColorStop(1, 'rgba(148,124,88,0.52)');
      g.fillStyle = rightShoulder;
      g.fillRect(w - 108, 0, 108, h);

      // Polished dark rubber wheel tracks down every lane
      for (const tx of [185, 290, 415, 520, 645, 750, 875, 975, 1075, 1175, 1300, 1405, 1530, 1635, 1760, 1865]) {
        const wg = g.createLinearGradient(tx - 36, 0, tx + 36, 0);
        wg.addColorStop(0, 'rgba(9,11,14,0)');
        wg.addColorStop(0.5, 'rgba(9,11,14,0.34)');
        wg.addColorStop(1, 'rgba(9,11,14,0)');
        g.fillStyle = wg;
        g.fillRect(tx - 36, 0, 72, h);
      }

      // Cast-iron storm drain grates along outer gutters
      for (const mx of [94, w - 94]) {
        g.fillStyle = '#20242b';
        g.fillRect(mx - 20, 998, 40, 52);
        g.strokeStyle = '#0d0f13';
        g.lineWidth = 4;
        g.strokeRect(mx - 20, 998, 40, 52);
        for (let gy = 1004; gy <= 1044; gy += 8) {
          g.fillStyle = '#090b0e';
          g.fillRect(mx - 14, gy, 28, 4);
        }
      }

      // Thermoplastic painted lines (slightly textured & weathered, not flat vector solids)
      g.fillStyle = 'rgba(226,228,230,0.88)';
      g.fillRect(52, 0, 18, h);
      g.fillRect(w - 70, 0, 18, h);
      // Milled rumble strips on shoulders
      g.fillStyle = 'rgba(18,20,24,0.44)';
      for (let ry = 0; ry < h; ry += 56) {
        g.fillRect(22, ry, 20, 22);
        g.fillRect(w - 42, ry, 20, 22);
      }

      g.fillStyle = 'rgba(224,226,230,0.88)';
      for (let dy = 64; dy < h; dy += 512) {
        g.fillRect(345, dy, 14, 256);
        g.fillRect(575, dy, 14, 256);
        g.fillRect(805, dy, 14, 256);
        g.fillRect(w - 359, dy, 14, 256);
        g.fillRect(w - 589, dy, 14, 256);
        g.fillRect(w - 819, dy, 14, 256);
      }

      // Double amber/yellow median lines
      g.fillStyle = 'rgba(214,162,42,0.92)';
      g.fillRect(w / 2 - 22, 0, 14, h);
      g.fillRect(w / 2 + 8, 0, 14, h);

      // Subtle asphalt stone grit bleeding through thermoplastic paint edges
      g.fillStyle = 'rgba(38,41,47,0.34)';
      for (let wi = 0; wi < 420; wi++) {
        const wy = (wi * 53) % h;
        const laneXs = [56, 348, 578, 808, w / 2 - 18, w / 2 + 10, w - 816, w - 586, w - 356, w - 66];
        const wx = laneXs[wi % laneXs.length] + ((wi * 7) % 10);
        g.fillRect(wx, wy, 4 + (wi % 5), 6 + (wi % 9));
      }
      g.restore();
    },
    { srgb: true, repeatX: 1, repeatY, anisotropy, willReadFrequently: true }
  );

  const roughnessMap = makeCanvasTex(
    512,
    512,
    (g, actualW, actualH) => {
      // Coarse matte aggregate (0.76) with smoother rubber-polished tire tracks (0.42) & satin paint
      g.fillStyle = '#c4c4c4';
      g.fillRect(0, 0, actualW, actualH);
      addMicroNoise(g, actualW, actualH, 16000, 0.11, 1);
      g.save();
      g.scale(actualW / 1024, actualH / 1024);
      for (const tx of [118, 232, 346, 460, 564, 678, 792, 906]) {
        const wg = g.createLinearGradient(tx - 26, 0, tx + 26, 0);
        wg.addColorStop(0, 'rgba(90,90,90,0)');
        wg.addColorStop(0.5, 'rgba(62,62,62,0.58)');
        wg.addColorStop(1, 'rgba(90,90,90,0)');
        g.fillStyle = wg;
        g.fillRect(tx - 26, 0, 52, 1024);
      }
      // Slightly glossier thermoplastic lane markings
      g.fillStyle = 'rgba(145,145,145,0.45)';
      g.fillRect(26, 0, 9, 1024);
      g.fillRect(989, 0, 9, 1024);
      g.fillRect(501, 0, 7, 1024);
      g.fillRect(516, 0, 7, 1024);
      g.restore();
    },
    { srgb: false, repeatX: 1, repeatY, anisotropy, willReadFrequently: true }
  );

  const normalMap = makeNormalMapFromHeight(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 34000, 0.24, 1);
      addMicroNoise(g, w, h, 9000, 0.12, 2);
      // Recessed rumble-strip grooves along outer shoulders
      g.fillStyle = '#383838';
      for (let ry = 0; ry < h; ry += 14) {
        g.fillRect(6, ry, 5, 5);
        g.fillRect(w - 11, ry, 5, 5);
      }
      // Subtle raised thermoplastic paint thickness
      g.fillStyle = '#9b9b9b';
      g.fillRect(13, 0, 5, h);
      g.fillRect(w - 18, 0, 5, h);
      g.fillRect(w / 2 - 6, 0, 4, h);
      g.fillRect(w / 2 + 2, 0, 4, h);
    },
    2.5,
    { repeatX: 1, repeatY, anisotropy }
  );

  const intersectionMap = makeCanvasTex(
    512,
    512,
    (g, actualW, actualH) => {
      g.fillStyle = '#25282e';
      g.fillRect(0, 0, actualW, actualH);
      addMicroNoise(g, actualW, actualH, 16000, 0.085, 1);
      g.save();
      g.scale(actualW / 1024, actualH / 1024);
      const w = 1024;
      const h = 1024;

      g.fillStyle = 'rgba(232,235,239,0.88)';
      for (let a = 72; a < w - 90; a += 86) {
        g.fillRect(a, 18, 48, 120);
        g.fillRect(a, h - 138, 48, 120);
        g.fillRect(18, a, 120, 48);
        g.fillRect(w - 138, a, 120, 48);
      }

      g.fillStyle = 'rgba(232,235,239,0.82)';
      g.fillRect(52, 4, w - 104, 10);
      g.fillRect(52, h - 14, w - 104, 10);
      g.fillRect(4, 52, 10, h - 104);
      g.fillRect(w - 14, 52, 10, h - 104);

      g.strokeStyle = 'rgba(230, 174, 42, 0.34)';
      g.lineWidth = 6;
      g.strokeRect(180, 180, w - 360, h - 360);
      g.restore();
    },
    { srgb: true, anisotropy, willReadFrequently: true }
  );

  return { map, roughnessMap, normalMap, intersectionMap };
}

export function createHighwaySignTexture(
  anisotropy: number,
  arText = 'الإسكندرية ◄   القاهرة ▲   شرم الشيخ ►',
  enText = 'ALEXANDRIA  ·  CAIRO  ·  SHARM EL SHEIKH'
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
    1024,
    256,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, '#071b3d');
      bg.addColorStop(0.5, '#0b2d66');
      bg.addColorStop(1, '#071b3d');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#dc2626';
      g.fillRect(0, 0, 44, h);
      g.fillStyle = '#2563eb';
      g.fillRect(w - 44, 0, 44, h);
      g.strokeStyle = '#facc15';
      g.lineWidth = 8;
      g.strokeRect(10, 10, w - 20, h - 20);
      g.fillStyle = '#ffffff';
      g.font = 'bold 54px sans-serif';
      g.textAlign = 'center';
      g.fillText(titleAr, w / 2, 112);
      g.fillStyle = '#fde047';
      g.font = 'bold 34px monospace';
      g.fillText(subEn, w / 2, 192);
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
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#8b8880';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 4200, 0.06, 1);

      // Crisp granite paving tile grid
      g.strokeStyle = 'rgba(42,40,36,0.52)';
      g.lineWidth = 2;
      for (let i = 0; i <= 512; i += 128) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, h);
        g.moveTo(0, i);
        g.lineTo(w, i);
        g.stroke();
      }
      g.strokeStyle = 'rgba(255,255,255,0.16)';
      g.lineWidth = 1.5;
      for (let x = 4; x < 512; x += 128) {
        for (let y = 4; y < 512; y += 128) {
          g.strokeRect(x, y, 120, 120);
        }
      }
    },
    { srgb: true, repeatX: 12, repeatY: 12, anisotropy }
  );
}

export function createCarbonTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#0e1116';
      g.fillRect(0, 0, w, h);
      const cell = 12;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const diag = (((x / cell) + (y / cell)) % 4 + 4) % 4;
          const bright = diag < 2;
          const gr = g.createLinearGradient(x, y, x + cell, y + cell);
          if (bright) {
            gr.addColorStop(0, '#363d4b');
            gr.addColorStop(0.55, '#202631');
            gr.addColorStop(1, '#11141a');
          } else {
            gr.addColorStop(0, '#161a22');
            gr.addColorStop(0.55, '#2b313e');
            gr.addColorStop(1, '#0d1015');
          }
          g.fillStyle = gr;
          g.fillRect(x, y, cell, cell);
        }
      }
    },
    { srgb: true, repeatX: 9, repeatY: 9, anisotropy }
  );
}

export function createCarbonNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      const cell = 12;
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const diag = (((x / cell) + (y / cell)) % 4 + 4) % 4;
          const v = diag < 2 ? '#cecece' : '#505050';
          g.fillStyle = v;
          g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
      }
    },
    1.35,
    { repeatX: 9, repeatY: 9, anisotropy }
  );
}

export function createTireTreadTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    1024,
    (g, w, h) => {
      // Deep vulcanized carbon-black sidewall rubber vs matte dark-slate contact tread
      g.fillStyle = '#1b1e24';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 7500, 0.032, 1);

      const swTop = Math.round(h * 0.25);
      const swBot = Math.round(h * 0.75);
      g.fillStyle = '#14171d';
      g.fillRect(0, swTop, w, swBot - swTop);

      // Subtle contact-patch silica dust sheen across the crown center so tire profile pops off dark tarmac
      const crownGrad = g.createLinearGradient(0, swTop, 0, swBot);
      crownGrad.addColorStop(0.0, 'rgba(255,255,255,0.0)');
      crownGrad.addColorStop(0.2, 'rgba(185,195,208,0.09)');
      crownGrad.addColorStop(0.5, 'rgba(210,220,234,0.13)');
      crownGrad.addColorStop(0.8, 'rgba(185,195,208,0.09)');
      crownGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      g.fillStyle = crownGrad;
      g.fillRect(0, swTop, w, swBot - swTop);

      // Fine radial molded sidewall striations (characteristic Michelin / Pirelli velvet sidewall grain!)
      for (let x = 0; x < w; x += 6) {
        g.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.14)';
        g.fillRect(x, h * 0.08, 2, h * 0.14);
        g.fillRect(x, h * 0.78, 2, h * 0.14);
      }

      // Molded concentric sidewall rim-protector bevels & rings (clean radial sidewall overlay adds crisp lettering)
      for (const sy of [h * 0.045, h * 0.085, h * 0.145, h * 0.205, h * 0.795, h * 0.855, h * 0.915, h * 0.955]) {
        g.fillStyle = 'rgba(255,255,255,0.095)';
        g.fillRect(0, sy, w, 4);
        g.fillStyle = 'rgba(0,0,0,0.54)';
        g.fillRect(0, sy + 4, w, 5);
      }

      // Sculpted staggered outer shoulder blocks with chamfered cutouts
      g.fillStyle = '#07080b';
      for (let x = 0; x < w; x += 48) {
        g.fillRect(x + 4, swTop + 2, 18, 56);
        g.fillRect(x + 26, swBot - 58, 18, 56);
        // Micro shoulder siping notches
        g.fillRect(x + 28, swTop + 14, 12, 8);
        g.fillRect(x + 8, swBot - 22, 12, 8);
      }

      // 4 deep circumferential drainage channels
      g.fillStyle = '#050608';
      for (const gy of [0.33, 0.435, 0.565, 0.67]) {
        g.fillRect(0, h * gy - 11, w, 22);
      }

      // Asymmetric directional V-tread drainage grooves & center-rib notches
      g.strokeStyle = '#050608';
      g.lineWidth = 14;
      for (let x = -w; x < w * 2; x += 96) {
        g.beginPath();
        g.moveTo(x, swTop + 14);
        g.lineTo(x + 56, h * 0.465);
        g.moveTo(x + 24, swBot - 14);
        g.lineTo(x + 80, h * 0.535);
        g.stroke();
      }
      // Fine diagonal performance sipes
      g.strokeStyle = 'rgba(4,5,7,0.88)';
      g.lineWidth = 5;
      for (let x = -w; x < w * 2; x += 48) {
        g.beginPath();
        g.moveTo(x + 12, h * 0.34);
        g.lineTo(x + 38, h * 0.43);
        g.moveTo(x + 18, h * 0.66);
        g.lineTo(x + 44, h * 0.57);
        g.stroke();
      }
    },
    { srgb: true, repeatX: 16, repeatY: 1, anisotropy }
  );
}

export function createTireTreadNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    512,
    1024,
    (g, w, h) => {
      g.fillStyle = '#d4d4d4';
      g.fillRect(0, 0, w, h);
      const swTop = Math.round(h * 0.25);
      const swBot = Math.round(h * 0.75);

      // Molded radial sidewall striations
      for (let x = 0; x < w; x += 6) {
        g.fillStyle = x % 12 === 0 ? '#dedede' : '#b8b8b8';
        g.fillRect(x, h * 0.08, 2, h * 0.14);
        g.fillRect(x, h * 0.78, 2, h * 0.14);
      }

      for (const sy of [h * 0.05, h * 0.09, h * 0.15, h * 0.21, h * 0.79, h * 0.85, h * 0.91, h * 0.95]) {
        g.fillStyle = '#929292';
        g.fillRect(0, sy, w, 7);
      }

      g.fillStyle = '#1d1d1d';
      for (let x = 0; x < w; x += 48) {
        g.fillRect(x + 4, swTop + 2, 18, 56);
        g.fillRect(x + 26, swBot - 58, 18, 56);
        g.fillRect(x + 28, swTop + 14, 12, 8);
        g.fillRect(x + 8, swBot - 22, 12, 8);
      }
      for (const gy of [0.33, 0.435, 0.565, 0.67]) {
        g.fillRect(0, h * gy - 11, w, 22);
      }

      g.strokeStyle = '#181818';
      g.lineWidth = 14;
      for (let x = -w; x < w * 2; x += 96) {
        g.beginPath();
        g.moveTo(x, swTop + 14);
        g.lineTo(x + 56, h * 0.465);
        g.moveTo(x + 24, swBot - 14);
        g.lineTo(x + 80, h * 0.535);
        g.stroke();
      }
      g.strokeStyle = '#383838';
      g.lineWidth = 5;
      for (let x = -w; x < w * 2; x += 48) {
        g.beginPath();
        g.moveTo(x + 12, h * 0.34);
        g.lineTo(x + 38, h * 0.43);
        g.moveTo(x + 18, h * 0.66);
        g.lineTo(x + 44, h * 0.57);
        g.stroke();
      }
    },
    3.1,
    { repeatX: 16, repeatY: 1, anisotropy }
  );
}

export function createTireRoughnessMap(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    512,
    (g, w, h) => {
      // Satin-sheen molded rubber sidewall (0.50 roughness) vs grippy matte tread crown (0.86)
      g.fillStyle = '#848484';
      g.fillRect(0, 0, w, h);
      const swTop = Math.round(h * 0.25);
      const swBot = Math.round(h * 0.75);
      g.fillStyle = '#dcdcdc';
      g.fillRect(0, swTop, w, swBot - swTop);
      // Matte dark recessed sipes
      g.fillStyle = '#f2f2f2';
      for (const gy of [0.33, 0.435, 0.565, 0.67]) {
        g.fillRect(0, h * gy - 5, w, 10);
      }
      // Glossy rim-protector rib & lettering highlight
      g.fillStyle = '#5c5c5c';
      g.fillRect(0, h * 0.04, w, 8);
      g.fillRect(0, h * 0.94, w, 8);
    },
    { srgb: false, repeatX: 16, repeatY: 1, anisotropy }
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
      const rad = g.createRadialGradient(cx, cy, 46, cx, cy, 244);
      rad.addColorStop(0.0, 'rgba(255,255,255,0)');
      rad.addColorStop(0.22, 'rgba(235,240,248,0.38)');
      rad.addColorStop(0.68, 'rgba(222,230,240,0.46)');
      rad.addColorStop(0.92, 'rgba(210,220,232,0.22)');
      rad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = rad;
      g.beginPath();
      g.arc(cx, cy, 244, 0, Math.PI * 2);
      g.fill();

      // Machined spun-metal concentric motion-blur streaks
      for (let r = 64; r < 232; r += 6) {
        g.strokeStyle = r % 12 === 0 ? 'rgba(255,255,255,0.34)' : 'rgba(18,22,28,0.22)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      // Crisp outer machined lip streak
      g.strokeStyle = 'rgba(255,255,255,0.52)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(cx, cy, 236, 0, Math.PI * 2);
      g.stroke();
    },
    { srgb: true, clamp: true }
  );
}

export function createWaterNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      const img = g.createImageData(w, h);
      const d = img.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const u = (x / w) * Math.PI * 2;
          const v = (y / h) * Math.PI * 2;
          const hVal =
            Math.sin(u * 3 + v * 2) * 0.25 +
            Math.cos(u * 5 - v * 4) * 0.2 +
            Math.sin(u * 9 + v * 7) * 0.12 +
            Math.cos(u * 13 - v * 11) * 0.08 +
            Math.sin(u * 17 + v * 3 + Math.sin(v * 2)) * 0.06 +
            Math.cos(u * 4 - v * 19 + Math.sin(u * 3)) * 0.06 +
            Math.sin(u * 23 + v * 29) * 0.035;
          const gray = Math.max(0, Math.min(255, Math.round((hVal * 0.5 + 0.5) * 255)));
          const idx = (y * w + x) * 4;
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

export function createBrakeRotorTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const rad = g.createRadialGradient(cx, cy, 76, cx, cy, 248);
      rad.addColorStop(0, '#585e68');
      rad.addColorStop(0.32, '#9aa2ad');
      rad.addColorStop(0.75, '#868d98');
      rad.addColorStop(1, '#5e646e');
      g.fillStyle = rad;
      g.fillRect(0, 0, w, h);

      for (let r = 88; r < 244; r += 4) {
        g.strokeStyle = r % 8 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(18,20,24,0.16)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }

      g.strokeStyle = '#181b20';
      g.lineWidth = 4.5;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 104, cy + Math.sin(a) * 104);
        g.lineTo(cx + Math.cos(a + 0.24) * 232, cy + Math.sin(a + 0.24) * 232);
        g.stroke();
      }

      g.fillStyle = '#14171c';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
        for (let k = 0; k < 4; k++) {
          const r = 112 + k * 30;
          const ang = a + k * 0.13 + 0.08;
          g.beginPath();
          g.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 5.5, 0, Math.PI * 2);
          g.fill();
        }
      }

      g.fillStyle = '#1a1e24';
      g.beginPath();
      g.arc(cx, cy, 86, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#3f4754';
      g.lineWidth = 4;
      g.stroke();
      // 10 stainless 2-piece floating rotor bobbin bolts around anodized aluminum hat
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
        const bx = cx + Math.cos(a) * 94;
        const by = cy + Math.sin(a) * 94;
        g.fillStyle = '#dce4ee';
        g.beginPath();
        g.arc(bx, by, 5, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#12151a';
        g.lineWidth = 1.5;
        g.stroke();
      }
    },
    { srgb: true, anisotropy, clamp: true }
  );
}

export function createBrakeRotorNormalMap(anisotropy: number): THREE.DataTexture {
  return makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      g.fillStyle = '#d4d4d4';
      g.fillRect(0, 0, w, h);
      for (let r = 44; r < 122; r += 3) {
        g.strokeStyle = r % 6 === 0 ? '#e6e6e6' : '#bcbcbc';
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.strokeStyle = '#303030';
      g.lineWidth = 2.6;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
        g.lineTo(cx + Math.cos(a + 0.24) * 116, cy + Math.sin(a + 0.24) * 116);
        g.stroke();
      }
      g.fillStyle = '#202020';
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
        for (let k = 0; k < 4; k++) {
          const r = 56 + k * 15;
          const ang = a + k * 0.13 + 0.08;
          g.beginPath();
          g.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 3.0, 0, Math.PI * 2);
          g.fill();
        }
      }
    },
    2.2,
    { anisotropy }
  );
}

export function createHoneycombGrilleTexture(anisotropy: number): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#06080b';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#363e4c';
      g.lineWidth = 2.4;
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
          g.stroke();
        }
      }
    },
    { srgb: true, repeatX: 4, repeatY: 2, anisotropy }
  );
}

export function createTireSidewallTexture(anisotropy: number): THREE.CanvasTexture {
  const drawArcText = (
    g: CanvasRenderingContext2D,
    text: string,
    cx: number,
    cy: number,
    radius: number,
    centerAngle: number,
    charStep: number
  ) => {
    const startAngle = centerAngle - ((text.length - 1) * charStep) / 2;
    for (let i = 0; i < text.length; i++) {
      const a = startAngle + i * charStep;
      g.save();
      g.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      g.rotate(a + Math.PI / 2);
      g.fillText(text[i], 0, 0);
      g.restore();
    }
  };

  return makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      g.clearRect(0, 0, w, h);

      // Vulcanized radial rubber sidewall ring matching contoured sidewall overlay (r: 186..252)
      const rubberRing = g.createRadialGradient(cx, cy, 182, cx, cy, 254);
      rubberRing.addColorStop(0.0, 'rgba(18,21,27,0.92)');
      rubberRing.addColorStop(0.2, 'rgba(22,25,31,0.98)');
      rubberRing.addColorStop(0.84, 'rgba(18,21,26,0.96)');
      rubberRing.addColorStop(0.96, 'rgba(18,21,26,0.35)');
      rubberRing.addColorStop(1.0, 'rgba(18,21,26,0)');
      g.fillStyle = rubberRing;
      g.beginPath();
      g.arc(cx, cy, 254, 0, Math.PI * 2);
      g.arc(cx, cy, 184, 0, Math.PI * 2, true);
      g.fill();

      // Fine molded radial sidewall velvet ridges (high-performance Michelin/Pirelli grain)
      for (let i = 0; i < 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        g.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.22)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 198, cy + Math.sin(a) * 198);
        g.lineTo(cx + Math.cos(a) * 238, cy + Math.sin(a) * 238);
        g.stroke();
      }

      // Concentric rim-saver ridge & shoulder rib lines
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, 196, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(cx, cy, 240, 0, Math.PI * 2);
      g.stroke();

      // Bold silver-white sidewall brand & tire specification arcs (readable while rolling!)
      g.fillStyle = 'rgba(232,238,248,0.82)';
      g.font = 'bold 17px monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      drawArcText(g, 'PILOT SPORT 4S', cx, cy, 219, -Math.PI / 2, 0.068);
      drawArcText(g, 'PILOT SPORT 4S', cx, cy, 219, Math.PI / 2, 0.068);

      g.fillStyle = 'rgba(195,204,218,0.68)';
      g.font = 'bold 14px monospace';
      drawArcText(g, '305/30 ZR20 103Y', cx, cy, 219, 0, 0.056);
      drawArcText(g, '305/30 ZR20 103Y', cx, cy, 219, Math.PI, 0.056);

      // Subtle motorsport red/silver accent hash marks
      for (const ang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        g.strokeStyle = ang < Math.PI ? 'rgba(230,52,52,0.58)' : 'rgba(232,238,248,0.45)';
        g.lineWidth = 3.5;
        g.beginPath();
        g.arc(cx, cy, 206, ang - 0.14, ang + 0.14);
        g.stroke();
      }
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
      g.fillText('EGYPT   ·   مـصـر   ·   FARES', w * 0.5, 19);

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
  const lit = Array.from({ length: total }, () => Math.random() < 0.52);
  const coolOffice = Array.from({ length: total }, () => Math.random() < 0.44);
  const balcony = Array.from({ length: total }, () => Math.random() < 0.38);
  const blindDrop = Array.from({ length: total }, () => 0.14 + Math.random() * 0.46);
  const isGlassTower = style === 1;

  const mk = (mode: 0 | 1 | 2) =>
    makeCanvasTex(
      512,
      640,
      (g, actualW, actualH) => {
        g.fillStyle = mode === 0 ? baseHex : mode === 1 ? '#000000' : 'rgb(218,225,0)';
        g.fillRect(0, 0, actualW, actualH);
        if (mode === 0) {
          addMicroNoise(g, actualW, actualH, 3200, 0.032, 1);
        }
        g.save();
        g.scale(actualW / 1024, actualH / 1280);
        const w = 1024;
        const h = 1280;

        if (mode === 0) {
          if (style === 2) {
            g.fillStyle = 'rgba(244,232,222,0.22)';
            for (let y = 0; y < h; y += 20) {
              g.fillRect(0, y, w, 2);
              for (let x = ((y / 20) % 2) * 20; x < w; x += 40) {
                g.fillRect(x, y, 2, 20);
              }
            }
          } else {
            g.fillStyle = 'rgba(255,255,255,0.08)';
            for (let x = 0; x < w; x += 64) {
              g.fillRect(x, 0, 3, h);
            }
            g.fillStyle = 'rgba(0,0,0,0.08)';
            for (let x = 3; x < w; x += 64) {
              g.fillRect(x, 0, 2, h);
            }
          }
          // Pronounced floor slab cornices with top highlight & under-cornice shadow
          for (let r = 0; r < rows; r++) {
            const fy = Math.round((r * h) / rows);
            g.fillStyle = 'rgba(8,12,18,0.34)';
            g.fillRect(0, fy, w, 12);
            g.fillStyle = 'rgba(255,255,255,0.24)';
            g.fillRect(0, fy + 12, w, 5);
          }
        }

        const cellW = w / cols;
        const cellH = h / rows;

        for (let r = 0; r < rows; r++) {
          for (let q = 0; q < cols; q++) {
            const idx = r * cols + q;
            const isLit = lit[idx];
            const isCool = coolOffice[idx];
            const x = isGlassTower ? 8 + q * cellW : 28 + q * cellW;
            const y = isGlassTower ? 16 + r * cellH : 32 + r * cellH;
            const ww = isGlassTower ? cellW - 16 : cellW - 56;
            const hh = isGlassTower ? cellH - 32 : cellH - 60;

            if (mode === 0) {
              // Deep architectural recess shadow + brushed aluminum window frame
              g.fillStyle = '#0c121a';
              g.fillRect(x - 7, y - 7, ww + 14, hh + 14);

              // Realistic interior depth (lit rooms show ceiling warm strips, walls & curtains)
              const gr = g.createLinearGradient(x, y, x + ww * 0.25, y + hh);
              if (isLit) {
                if (isCool) {
                  gr.addColorStop(0, '#e2f4ff');
                  gr.addColorStop(0.45, '#96c4e6');
                  gr.addColorStop(1, '#31526e');
                } else {
                  gr.addColorStop(0, '#ffebc2');
                  gr.addColorStop(0.45, '#d6a066');
                  gr.addColorStop(1, '#583b22');
                }
              } else {
                gr.addColorStop(0, isGlassTower ? '#7aa4cb' : '#506d88');
                gr.addColorStop(0.46, '#1f3347');
                gr.addColorStop(1, '#090f16');
              }
              g.fillStyle = gr;
              g.fillRect(x, y, ww, hh);

              // Interior ceiling light strip & curtain silhouette inside glass
              if (isLit) {
                g.fillStyle = 'rgba(255,252,240,0.45)';
                g.fillRect(x + 8, y + 6, ww - 16, 8);
              }
              g.fillStyle = 'rgba(8,14,22,0.4)';
              g.fillRect(x, y, ww, hh * blindDrop[idx] * 0.4);
              g.fillStyle = 'rgba(10,16,24,0.28)';
              g.fillRect(x, y, ww * 0.14, hh);
              g.fillRect(x + ww * 0.86, y, ww * 0.14, hh);

              // Crisp diagonal outdoor sky reflection sheen across glass
              const sheen = g.createLinearGradient(x, y, x + ww, y + hh);
              sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
              sheen.addColorStop(0.35, 'rgba(255,255,255,0.06)');
              sheen.addColorStop(1, 'rgba(255,255,255,0)');
              g.fillStyle = sheen;
              g.fillRect(x, y, ww, hh);

              // Heavy curtain-wall mullions & stone sill highlight
              g.fillStyle = '#141c26';
              g.fillRect(x + ww / 2 - 3, y, 6, hh);
              g.fillRect(x, y + hh * 0.42, ww, 5);
              g.fillStyle = 'rgba(255,255,255,0.34)';
              g.fillRect(x - 7, y + hh + 4, ww + 14, 7);

              if (!isGlassTower && !balcony[idx]) {
                const streak = g.createLinearGradient(0, y + hh + 11, 0, y + hh + 52);
                streak.addColorStop(0, 'rgba(60,44,30,0.28)');
                streak.addColorStop(1, 'rgba(60,44,30,0)');
                g.fillStyle = streak;
                g.fillRect(x + 6, y + hh + 11, ww * 0.3, 41);
                if (blindDrop[idx] > 0.34) {
                  const ax = x + ww - 62;
                  const ay = y + hh + 12;
                  g.fillStyle = 'rgba(0,0,0,0.3)';
                  g.fillRect(ax + 5, ay + 7, 62, 34);
                  g.fillStyle = '#d9dcda';
                  g.fillRect(ax, ay, 62, 34);
                  g.fillStyle = '#6b7276';
                  for (let k = 5; k < 30; k += 6) g.fillRect(ax + 6, ay + k, 36, 3);
                }
              }

              if (!isGlassTower && balcony[idx]) {
                g.fillStyle = '#2d3540';
                g.fillRect(x - 10, y + hh + 8, ww + 20, 11);
                g.fillStyle = 'rgba(22,28,34,0.92)';
                for (let k = 0; k <= ww + 20; k += 11) {
                  g.fillRect(x - 10 + k, y + hh - 18, 4, 26);
                }
              }
            } else if (mode === 1) {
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
            } else {
              g.fillStyle = isGlassTower ? 'rgb(255,12,245)' : 'rgb(255,26,220)';
              g.fillRect(x, y, ww, hh);
            }
          }
        }
        g.restore();
      },
      { srgb: mode !== 2, anisotropy, willReadFrequently: mode === 0 }
    );

  const normalMap = makeNormalMapFromHeight(
    256,
    320,
    (g, actualW, actualH) => {
      g.fillStyle = '#dcdcdc';
      g.fillRect(0, 0, actualW, actualH);
      g.save();
      g.scale(actualW / 512, actualH / 640);
      const w = 512;
      const h = 640;
      const cellW = w / cols;
      const cellH = h / rows;
      for (let r = 0; r < rows; r++) {
        const fy = Math.round((r * h) / rows);
        g.fillStyle = '#f8f8f8';
        g.fillRect(0, fy, w, 8);
        for (let q = 0; q < cols; q++) {
          const x = isGlassTower ? 4 + q * cellW : 14 + q * cellW;
          const y = isGlassTower ? 8 + r * cellH : 16 + r * cellH;
          const ww = isGlassTower ? cellW - 8 : cellW - 28;
          const hh = isGlassTower ? cellH - 16 : cellH - 28;
          g.fillStyle = '#323232';
          g.fillRect(x, y, ww, hh);
          g.fillStyle = '#bcbcbc';
          g.fillRect(x + ww / 2 - 2, y, 4, hh);
          g.fillRect(x, y + hh * 0.42, ww, 3);
        }
      }
      g.restore();
    },
    3.8,
    { anisotropy }
  );

  const dataMap = mk(2);
  return new THREE.MeshStandardMaterial({
    map: mk(0),
    emissiveMap: mk(1),
    emissive: 0xffffff,
    emissiveIntensity: 1.2,
    normalMap,
    normalScale: new THREE.Vector2(1.85, 1.85),
    roughnessMap: dataMap,
    metalnessMap: dataMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: isGlassTower ? 2.4 : 1.6,
  });
}

export function createShopMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const mk = (mode: 0 | 1 | 2) =>
    makeCanvasTex(
      512,
      384,
      (g, w, h) => {
        g.fillStyle = mode === 0 ? '#242932' : mode === 1 ? '#000000' : 'rgb(255,190,0)';
        g.fillRect(0, 0, w, h);
        if (mode === 0) {
          // Architectural fascia cornice & metallic awning trim
          g.fillStyle = '#363d48';
          g.fillRect(0, 14, w, 86);
          g.fillStyle = '#4d5664';
          g.fillRect(0, 96, w, 8);
        }
        if (mode === 1) {
          g.fillStyle = '#ffd188';
          for (let x = 28; x < w - 60; x += 48 + Math.random() * 52) {
            const bw = 28 + Math.random() * 44;
            g.fillRect(x, 38, bw, 32);
            x += bw;
          }
        }
        for (let q = 0; q < 3; q++) {
          const x = 20 + q * 160;
          const y = 124;
          const ww = 144;
          const hh = 224;
          if (mode === 0) {
            g.fillStyle = '#12161c';
            g.fillRect(x - 6, y - 6, ww + 12, hh + 12);
            const gr = g.createLinearGradient(0, y, 0, y + hh);
            gr.addColorStop(0, '#fff2d6');
            gr.addColorStop(1, '#e8a862');
            g.fillStyle = gr;
            g.fillRect(x, y, ww, hh);
            g.fillStyle = 'rgba(42,30,24,0.38)';
            for (let k = 0; k < 4; k++) {
              g.fillRect(x + 16 + Math.random() * 94, y + 64 + Math.random() * 100, 16, 54);
            }
            // Glass pane divider
            g.fillStyle = '#181e26';
            g.fillRect(x + ww / 2 - 2, y, 4, hh);
          } else if (mode === 1) {
            const gr = g.createLinearGradient(0, y, 0, y + hh);
            gr.addColorStop(0, '#ffe6b0');
            gr.addColorStop(1, '#ffa858');
            g.fillStyle = gr;
            g.fillRect(x, y, ww, hh);
          } else {
            g.fillStyle = 'rgb(255,48,220)';
            g.fillRect(x, y, ww, hh);
          }
        }
      },
      { srgb: mode !== 2, anisotropy }
    );

  const dataMap = mk(2);
  return new THREE.MeshStandardMaterial({
    map: mk(0),
    emissiveMap: mk(1),
    emissive: 0xffffff,
    emissiveIntensity: 1.05,
    roughnessMap: dataMap,
    metalnessMap: dataMap,
    roughness: 1,
    metalness: 1,
    envMapIntensity: 1.15,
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
      g.fillText('EGYPT TRAFFIC POLICE', w / 2, 98);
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
      512,
      512,
      (g, w, h) => {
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
              const r = Math.min(200, Math.max(118, 156 + hash * 4));
              const gr = Math.min(110, Math.max(54, 78 + hash * 2));
              const b = Math.min(82, Math.max(38, 56 + hash * 2));
              g.fillStyle = `rgb(${r},${gr},${b})`;
              g.fillRect(x + xOff + 1.5, y + 1.5, brickW - 3, brickH - 3);
            }
          }
          addMicroNoise(g, w, h, 8000, 0.08, 1);
          // Exposed reinforced concrete horizontal slab bands & vertical corner columns
          g.fillStyle = '#9b9890';
          for (let r = 0; r < rows; r++) {
            const fy = Math.round((r * h) / rows);
            g.fillRect(0, fy, w, 18);
            g.fillStyle = 'rgba(0,0,0,0.22)';
            g.fillRect(0, fy + 18, w, 4);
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
              g.fillStyle = '#7b7870';
              g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
              g.fillStyle = '#4a3525';
              g.fillRect(wx, wy, ww, wh);
              g.fillStyle = lit[idx] ? '#d6a468' : '#1b2630';
              g.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
              // Traditional weathered wooden window shutters
              g.fillStyle = '#4f6d5c';
              g.fillRect(wx - 10, wy, 12, wh);
              g.fillRect(wx + ww - 2, wy, 12, wh);
              g.fillStyle = '#2d231b';
              g.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
            } else if (lit[idx]) {
              g.fillStyle = '#ffc778';
              g.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
            }
          }
        }
      },
      { srgb: true, anisotropy }
    );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#909090';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) {
        g.fillStyle = '#404040';
        g.fillRect(0, y, w, 1.5);
        for (let x = ((y / 8) % 2) * 9; x < w; x += 18) {
          g.fillRect(x, y, 1.5, 8);
        }
      }
      addMicroNoise(g, w, h, 4000, 0.14, 1);
      g.fillStyle = '#d4d4d4';
      for (let r = 0; r < rows; r++) {
        g.fillRect(0, Math.round((r * h) / rows), w, 9);
      }
      g.fillRect(0, 0, 10, h);
      g.fillRect(w - 10, 0, 10, h);
    },
    2.6,
    { anisotropy }
  );

  return new THREE.MeshStandardMaterial({
    map: mk(false),
    emissiveMap: mk(true),
    emissive: 0xffd28a,
    emissiveIntensity: 0.45,
    normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.88,
    metalness: 0.04,
  });
}

/**
 * Authentic Old Heritage Countryside House Material (بيوت ريفية قديمة بالطوب اللبن والحجر الجيري المتشقق)
 */
export function createOldVillageMaterial(anisotropy: number): THREE.MeshStandardMaterial {
  const map = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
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
        // Exposed mud bricks inside worn plaster patch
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
          // Timber lintel beam above window
          g.fillStyle = '#4a3522';
          g.fillRect(wx - 12, wy - 14, ww + 24, 14);
          // Deep recessed dark interior + wooden mashrabiya lattice
          g.fillStyle = '#181410';
          g.fillRect(wx, wy, ww, wh);
          g.fillStyle = '#5c4128';
          for (let lx = wx + 8; lx < wx + ww; lx += 12) {
            g.fillRect(lx, wy, 3, wh);
          }
          for (let ly = wy + 10; ly < wy + wh; ly += 14) {
            g.fillRect(wx, ly, ww, 3);
          }
          // Aged wooden shutters folded open
          g.fillStyle = '#4f6356';
          g.fillRect(wx - 18, wy + 2, 16, wh - 4);
          g.fillRect(wx + ww + 2, wy + 2, 16, wh - 4);
        }
      }

      // Ground moisture stain at wall bottom + hairline plaster cracks
      const damp = g.createLinearGradient(0, h - 90, 0, h);
      damp.addColorStop(0, 'rgba(40,30,20,0)');
      damp.addColorStop(1, 'rgba(40,30,20,0.42)');
      g.fillStyle = damp;
      g.fillRect(0, h - 90, w, 90);
      addMicroNoise(g, w, h, 14000, 0.095, 1);
    },
    { srgb: true, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#989898';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 9000, 0.22, 1);
      g.fillStyle = '#383838';
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          g.fillRect(22 + c * 79, 34 + r * 94, 36, 47);
        }
      }
    },
    2.4,
    { anisotropy }
  );

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughness: 0.92,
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

export function createBorderGateSignTexture(
  titleAr: string,
  subText: string,
  anisotropy: number,
  leftCountry: 'egypt' | 'sudan' | 'libya' = 'egypt',
  rightCountry: 'egypt' | 'sudan' | 'libya' = 'sudan'
): THREE.CanvasTexture {
  const drawFlag = (
    g: CanvasRenderingContext2D,
    country: 'egypt' | 'sudan' | 'libya',
    fx: number,
    fy: number,
    fw: number,
    fh: number
  ) => {
    if (country === 'egypt') {
      const sh = fh / 3;
      g.fillStyle = '#ce1126';
      g.fillRect(fx, fy, fw, sh);
      g.fillStyle = '#ffffff';
      g.fillRect(fx, fy + sh, fw, sh);
      g.fillStyle = '#111111';
      g.fillRect(fx, fy + sh * 2, fw, sh);
      g.fillStyle = '#c09300';
      g.fillRect(fx + fw * 0.4, fy + sh + sh * 0.25, fw * 0.2, sh * 0.5);
    } else if (country === 'sudan') {
      const sh = fh / 3;
      g.fillStyle = '#d21034';
      g.fillRect(fx, fy, fw, sh);
      g.fillStyle = '#ffffff';
      g.fillRect(fx, fy + sh, fw, sh);
      g.fillStyle = '#111111';
      g.fillRect(fx, fy + sh * 2, fw, sh);
      g.fillStyle = '#007229';
      g.beginPath();
      g.moveTo(fx, fy);
      g.lineTo(fx + fw * 0.54, fy + fh * 0.5);
      g.lineTo(fx, fy + fh);
      g.closePath();
      g.fill();
    } else {
      // Libya Flag: Red (1/4), Black (1/2) with White Crescent & Star, Green (1/4)
      const q = fh / 4;
      g.fillStyle = '#e70013';
      g.fillRect(fx, fy, fw, q);
      g.fillStyle = '#111111';
      g.fillRect(fx, fy + q, fw, q * 2);
      g.fillStyle = '#239e46';
      g.fillRect(fx, fy + q * 3, fw, q);
      // White crescent & star
      const cx = fx + fw * 0.48;
      const cy = fy + fh * 0.5;
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx, cy, q * 0.58, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx + q * 0.22, cy, q * 0.46, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx + q * 0.62, cy, q * 0.16, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 2;
    g.strokeRect(fx, fy, fw, fh);
  };

  return makeCanvasTex(
    1024,
    256,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, '#072235');
      bg.addColorStop(0.5, '#0c3b2e');
      bg.addColorStop(1, '#072235');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      drawFlag(g, leftCountry, 24, 34, 92, 186);
      drawFlag(g, rightCountry, w - 116, 34, 92, 186);

      g.strokeStyle = '#facc15';
      g.lineWidth = 4;
      g.strokeRect(8, 8, w - 16, h - 16);

      g.fillStyle = '#ffffff';
      g.font = 'bold 42px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(titleAr, w / 2, 92);

      g.fillStyle = '#fde047';
      g.font = 'bold 24px sans-serif';
      g.fillText(subText, w / 2, 168);
    },
    { srgb: true, anisotropy, clamp: true }
  );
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
    128,
    128,
    (g, w, h) => {
      g.clearRect(0, 0, w, h);
      // Feathered tire rubber outer blocks + 3 circumferential tread ribs
      const horizFade = g.createLinearGradient(0, 0, w, 0);
      horizFade.addColorStop(0.0, 'rgba(10,12,15,0)');
      horizFade.addColorStop(0.14, 'rgba(10,12,15,0.78)');
      horizFade.addColorStop(0.32, 'rgba(10,12,15,0.22)');
      horizFade.addColorStop(0.42, 'rgba(10,12,15,0.82)');
      horizFade.addColorStop(0.58, 'rgba(10,12,15,0.82)');
      horizFade.addColorStop(0.68, 'rgba(10,12,15,0.22)');
      horizFade.addColorStop(0.86, 'rgba(10,12,15,0.78)');
      horizFade.addColorStop(1.0, 'rgba(10,12,15,0)');
      g.fillStyle = horizFade;
      g.fillRect(0, 0, w, h);

      // Soft top/bottom end feathering so segments blend invisibly
      g.globalCompositeOperation = 'destination-in';
      const vertFade = g.createLinearGradient(0, 0, 0, h);
      vertFade.addColorStop(0.0, 'rgba(255,255,255,0)');
      vertFade.addColorStop(0.12, 'rgba(255,255,255,1)');
      vertFade.addColorStop(0.88, 'rgba(255,255,255,1)');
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
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#aba69c';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 24000, 0.11, 1);
      addMicroNoise(g, w, h, 6000, 0.06, 2);
      // Precast concrete panel seams + steel form-tie holes + tire scuff & lower road dust grime
      g.fillStyle = 'rgba(42,38,34,0.28)';
      g.fillRect(0, h - 52, w, 52);
      g.fillRect(w * 0.5 - 2, 0, 4, h);
      const grime = g.createLinearGradient(0, h * 0.65, 0, h);
      grime.addColorStop(0, 'rgba(55,48,38,0)');
      grime.addColorStop(1, 'rgba(55,48,38,0.34)');
      g.fillStyle = grime;
      g.fillRect(0, h * 0.65, w, h * 0.35);

      for (const tx of [w * 0.25, w * 0.75]) {
        for (const ty of [h * 0.28, h * 0.66]) {
          g.fillStyle = 'rgba(30,28,26,0.52)';
          g.beginPath();
          g.arc(tx, ty, 5.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Subtle sun-bleached top crown
      const topBleach = g.createLinearGradient(0, 0, 0, h * 0.22);
      topBleach.addColorStop(0, 'rgba(240,235,222,0.25)');
      topBleach.addColorStop(1, 'rgba(240,235,222,0)');
      g.fillStyle = topBleach;
      g.fillRect(0, 0, w, h * 0.22);
    },
    { srgb: true, repeatX: 2, repeatY: 1, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 14000, 0.22, 1);
      g.fillStyle = '#383838';
      g.fillRect(w * 0.5 - 1, 0, 2, h);
    },
    1.8,
    { repeatX: 2, repeatY: 1, anisotropy }
  );

  return { map, normalMap };
}

export function createGuardrailSteelTextures(anisotropy: number) {
  const map = makeCanvasTex(
    256,
    256,
    (g, w, h) => {
      // Brushed galvanized zinc steel W-beam corrugated shading
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#8d97a3');
      grad.addColorStop(0.24, '#cbd4de');
      grad.addColorStop(0.50, '#727b86');
      grad.addColorStop(0.76, '#c7d0da');
      grad.addColorStop(1.0, '#7c8590');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 6000, 0.06, 1);
      // Splice bolts & weathered seam
      g.fillStyle = 'rgba(24,28,34,0.45)';
      g.fillRect(w - 5, 0, 5, h);
      for (const by of [h * 0.25, h * 0.75]) {
        g.fillStyle = '#47505a';
        g.beginPath();
        g.arc(w - 14, by, 5, 0, Math.PI * 2);
        g.fill();
      }
    },
    { srgb: true, repeatX: 3, repeatY: 1, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#707070');
      grad.addColorStop(0.25, '#d6d6d6');
      grad.addColorStop(0.5, '#525252');
      grad.addColorStop(0.75, '#d6d6d6');
      grad.addColorStop(1.0, '#707070');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    },
    2.4,
    { repeatX: 3, repeatY: 1, anisotropy }
  );

  return { map, normalMap };
}

export function createGravelShoulderTextures(anisotropy: number) {
  const map = makeCanvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#9a8970';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 38000, 0.16, 1);
      addMicroNoise(g, w, h, 14000, 0.12, 2);
      // Crushed desert stone & gravel pebbles along highway shoulder berm
      for (let i = 0; i < 2400; i++) {
        const px = (i * 4999) % w;
        const py = (i * 3571) % h;
        g.fillStyle =
          i % 3 === 0 ? 'rgba(64,56,46,0.34)' : i % 2 === 0 ? 'rgba(218,200,168,0.28)' : 'rgba(130,112,86,0.28)';
        g.fillRect(px, py, 2 + (i % 3), 2 + ((i * 7) % 3));
      }
    },
    { srgb: true, repeatX: 1, repeatY: 6, anisotropy }
  );

  const normalMap = makeNormalMapFromHeight(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      addMicroNoise(g, w, h, 26000, 0.26, 1);
      addMicroNoise(g, w, h, 6000, 0.14, 2);
    },
    2.6,
    { repeatX: 1, repeatY: 6, anisotropy }
  );

  return { map, normalMap };
}




