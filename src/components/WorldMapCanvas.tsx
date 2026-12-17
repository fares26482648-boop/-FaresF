import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import {
  CITIES,
  ROADS,
  snapToRoad,
  getLocationLabelAr,
  isWaterWorld,
  toEgypt,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from '../game/egyptRoads';
import { getNileCenterX } from '../game/egyptData';

export interface MapPoiData {
  fuelStations: { x: number; z: number }[];
  checkpoints: { x: number; z: number; speedLimit: number }[];
}

interface WorldMapCanvasProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  rivalsPositions: { x: number; z: number }[];
  pois: MapPoiData;
  onTeleport: (x: number, z: number, labelAr: string, heading?: number) => void;
}

const WORLD_SPAN = WORLD_MAX_X - WORLD_MIN_X;

function buildEgyptTerrainBackdrop(): HTMLCanvasElement {
  const size = 720;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    const wz = WORLD_MIN_Z + ((py + 0.5) / size) * WORLD_SPAN;
    for (let px = 0; px < size; px++) {
      const wx = WORLD_MIN_X + ((px + 0.5) / size) * WORLD_SPAN;
      const idx = (py * size + px) * 4;

      if (isWaterWorld(wx, wz)) {
        // Deep Mediterranean / Red Sea / Nile River blue
        const [ex, ez] = toEgypt(wx, wz);
        const isRiver = ez >= -3800 && ex > -1200 && ex < 1850;
        data[idx] = isRiver ? 28 : 16;
        data[idx + 1] = isRiver ? 115 : 82;
        data[idx + 2] = isRiver ? 172 : 142;
        data[idx + 3] = 255;
        continue;
      }

      const [ex, ez] = toEgypt(wx, wz);
      const valley = ez >= -1420 && ez < 4300 && Math.abs(ex - getNileCenterX(ez)) < 185;
      const t = (-1420 - ez) / 2380;
      const delta = ez < -1420 && ez > -3800 && ex > 405 - t * 1070 - 135 && ex < 405 + t * 550 + 135;

      if (valley || delta) {
        // Fertile green Nile Valley & Delta
        data[idx] = 52;
        data[idx + 1] = 104;
        data[idx + 2] = 58;
        data[idx + 3] = 255;
      } else if (ex > 2500 && ez < -600) {
        // Sinai highlands
        data[idx] = 152;
        data[idx + 1] = 116;
        data[idx + 2] = 74;
        data[idx + 3] = 255;
      } else if (ex > 1100 && ez > -460) {
        // Eastern Desert & Red Sea mountains
        data[idx] = 148;
        data[idx + 1] = 118;
        data[idx + 2] = 78;
        data[idx + 3] = 255;
      } else {
        // Western & Sahara golden desert sand
        data[idx] = 166;
        data[idx + 1] = 138;
        data[idx + 2] = 92;
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return off;
}

export const WorldMapCanvas: React.FC<WorldMapCanvasProps> = ({
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  onTeleport,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const terrainBackdrop = useMemo(() => buildEgyptTerrainBackdrop(), []);
  const [zoom, setZoom] = useState(1.05);
  const [center, setCenter] = useState<{ nx: number; nz: number }>({
    nx: 0.5,
    nz: 0.5,
  });
  const [hoverInfo, setHoverInfo] = useState<{
    wx: number;
    wz: number;
    label: string;
    distKm: string;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startNx: number;
    startNz: number;
    moved: number;
  }>({ active: false, startX: 0, startY: 0, startNx: 0.5, startNz: 0.5, moved: 0 });

  const screenToWorld = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cssW = rect.width || 640;
    const cssH = rect.height || 520;
    const mapPixelSize = zoom * Math.min(cssW, cssH);
    const originX = cssW * 0.5 - center.nx * mapPixelSize;
    const originY = cssH * 0.5 - center.nz * mapPixelSize;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const nx = (localX - originX) / mapPixelSize;
    const nz = (localY - originY) / mapPixelSize;
    const wx = Math.max(WORLD_MIN_X + 20, Math.min(WORLD_MAX_X - 20, WORLD_MIN_X + nx * WORLD_SPAN));
    const wz = Math.max(WORLD_MIN_Z + 20, Math.min(WORLD_MAX_Z - 20, WORLD_MIN_Z + nz * WORLD_SPAN));
    return { wx, wz };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 640;
    const cssH = canvas.clientHeight || 520;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#071422';
    ctx.fillRect(0, 0, cssW, cssH);

    const mapPixelSize = zoom * Math.min(cssW, cssH);
    const originX = cssW * 0.5 - center.nx * mapPixelSize;
    const originY = cssH * 0.5 - center.nz * mapPixelSize;

    const toSX = (x: number) => originX + ((x - WORLD_MIN_X) / WORLD_SPAN) * mapPixelSize;
    const toSY = (z: number) => originY + ((z - WORLD_MIN_Z) / WORLD_SPAN) * mapPixelSize;

    const left = toSX(WORLD_MIN_X);
    const top = toSY(WORLD_MIN_Z);

    // Draw Egypt geographic terrain (Mediterranean, Red Sea, Nile, Delta, Sinai, Sahara)
    ctx.drawImage(terrainBackdrop, left, top, mapPixelSize, mapPixelSize);

    // Subtle dark overlay for crisp road & label contrast
    ctx.fillStyle = 'rgba(6, 14, 24, 0.28)';
    ctx.fillRect(left, top, mapPixelSize, mapPixelSize);

    // Subtle coordinate grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let g = WORLD_MIN_X; g <= WORLD_MAX_X; g += 1600) {
      const sx = toSX(g);
      const sy = toSY(g);
      ctx.beginPath();
      ctx.moveTo(sx, top);
      ctx.lineTo(sx, top + mapPixelSize);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(left, sy);
      ctx.lineTo(left + mapPixelSize, sy);
      ctx.stroke();
    }

    // Geographic Sea & Region Watermarks
    ctx.save();
    ctx.font = 'bold 12px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.fillText('البحر الأبيض المتوسط', toSX(-500), toSY(-9200));
    ctx.fillText('البحر الأحمر', toSX(7800), toSY(3600));
    ctx.fillStyle = 'rgba(254, 240, 138, 0.65)';
    ctx.fillText('الصحراء الغربية', toSX(-6200), toSY(1200));
    ctx.fillText('سيناء', toSX(6700), toSY(-2400));
    ctx.restore();

    // Egypt's curved highways and city streets
    const pxPerMeter = mapPixelSize / WORLD_SPAN;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of ROADS) {
      if (r.kind !== 'highway' && zoom < 1.55) continue;
      ctx.strokeStyle = r.kind === 'highway' ? '#f8fafc' : 'rgba(226, 232, 240, 0.62)';
      ctx.lineWidth = Math.max(r.kind === 'highway' ? 1.8 : 0.9, r.width * pxPerMeter);
      ctx.beginPath();
      r.pts.forEach(([x, z], i) => (i ? ctx.lineTo(toSX(x), toSY(z)) : ctx.moveTo(toSX(x), toSY(z))));
      ctx.stroke();
    }

    // City dots & Arabic labels with dark outline for readability
    const majorCities = new Set([
      'cairo', 'giza', 'alexandria', 'matrouh', 'port_said', 'suez',
      'south_sinai', 'north_sinai', 'red_sea', 'minya', 'asyut',
      'luxor', 'aswan', 'new_valley', 'siwa', 'fayoum', 'dakahlia', 'new_capital',
    ]);
    ctx.font = 'bold 11px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    for (const c of CITIES) {
      const sx = toSX(c.x);
      const sy = toSY(c.z);
      ctx.fillStyle = '#ffd24a';
      ctx.strokeStyle = '#09121e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, majorCities.has(c.id) ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (zoom < 1.75 && !majorCities.has(c.id)) continue;
      const label = c.nameAr.split(' - ')[0];
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6, 14, 24, 0.9)';
      ctx.strokeText(label, sx, sy - 7);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, sx, sy - 7);
    }

    // Perimeter border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, mapPixelSize, mapPixelSize);

    // Central spawn marker (0, 0)
    const ox = toSX(0);
    const oy = toSY(0);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox, oy, 7, 0, Math.PI * 2);
    ctx.stroke();

    // Active Race Rivals
    const rColors = ['#14a8ff', '#ffc22e', '#9a5cff', '#ffffff'];
    for (let i = 0; i < rivalsPositions.length; i++) {
      const r = rivalsPositions[i];
      ctx.fillStyle = rColors[i % rColors.length];
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(toSX(r.x), toSY(r.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player marker
    {
      const px = toSX(playerX);
      const py = toSY(playerZ);
      ctx.save();
      ctx.translate(px, py);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(-playerHeading);
      ctx.fillStyle = '#ff2038';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 8);
      ctx.lineTo(0, 4.5);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [zoom, center, playerX, playerZ, playerHeading, rivalsPositions, terrainBackdrop]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.24 : 0.8;
    setZoom((z) => Math.max(0.85, Math.min(14, Number((z * factor).toFixed(2)))));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startNx: center.nx,
      startNz: center.nz,
      moved: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const el = canvasRef.current;
    if (!el) return;
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      dragRef.current.moved = Math.hypot(dx, dy);
      const scale = zoom * Math.min(el.clientWidth || 640, el.clientHeight || 520);
      setCenter({
        nx: Math.max(-0.08, Math.min(1.08, dragRef.current.startNx - dx / scale)),
        nz: Math.max(-0.08, Math.min(1.08, dragRef.current.startNz - dy / scale)),
      });
    }
    const worldPt = screenToWorld(e.clientX, e.clientY);
    if (worldPt) {
      const distMeters = Math.hypot(worldPt.wx - playerX, worldPt.wz - playerZ);
      const distKm = distMeters >= 1000 ? `${(distMeters / 1000).toFixed(1)} كم` : `${Math.round(distMeters)} م`;
      setHoverInfo({
        wx: worldPt.wx,
        wz: worldPt.wz,
        label: getLocationLabelAr(worldPt.wx, worldPt.wz),
        distKm,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const wasClick = dragRef.current.active && dragRef.current.moved < 6;
    dragRef.current.active = false;
    if (wasClick) {
      const worldPt = screenToWorld(e.clientX, e.clientY);
      if (worldPt) {
        const spot = snapToRoad(worldPt.wx, worldPt.wz);
        onTeleport(spot.x, spot.z, getLocationLabelAr(spot.x, spot.z), spot.heading);
      }
    }
  };

  return (
    <div className="relative w-full h-[340px] sm:h-[420px] lg:h-[480px] rounded-xl overflow-hidden border border-white/15 bg-[#071422]">
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverInfo(null);
        }}
        className="w-full h-full block cursor-crosshair touch-none"
      />

      <div className="absolute top-3 left-3 flex flex-col gap-1.5" dir="ltr">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(14, Number((z * 1.4).toFixed(2))))}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-white flex items-center justify-center cursor-pointer"
          title="تكبير الخريطة"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.85, Number((z * 0.72).toFixed(2))))}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-white flex items-center justify-center cursor-pointer"
          title="تصغير الخريطة"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCenter({
              nx: (playerX - WORLD_MIN_X) / WORLD_SPAN,
              nz: (playerZ - WORLD_MIN_Z) / WORLD_SPAN,
            });
            setZoom(2.4);
          }}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-rose-400/50 hover:bg-[#0e324a] text-rose-300 flex items-center justify-center cursor-pointer"
          title="التركيز على موقع سيارتك"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      <div
        className="absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#06111e]/92 border border-white/15 rounded-xl px-3 py-2 text-[11px]"
        dir="rtl"
      >
        {hoverInfo ? (
          <div className="flex items-center gap-2 text-slate-100 truncate">
            <Crosshair className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
            <span className="font-bold truncate">{hoverInfo.label}</span>
            <span className="text-slate-400">·</span>
            <span className="font-telemetry text-amber-300 shrink-0" dir="ltr">
              {hoverInfo.distKm}
            </span>
          </div>
        ) : (
          <div className="text-slate-300">
            اسحب للتنقل · عجلة الفأرة للتكبير · <strong className="text-[#38bdf8]">اضغط على أي محافظة أو طريق في مصر للانتقال الفوري</strong>
          </div>
        )}
        <span className="font-telemetry text-sky-300 shrink-0" dir="ltr">
          {zoom.toFixed(1)}x
        </span>
      </div>
    </div>
  );
};
