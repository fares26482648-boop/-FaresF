import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, LocateFixed, ZoomIn, ZoomOut } from 'lucide-react';
import {
  CITY_ROADS,
  CURVED_PARKWAY_HALF_LEN,
  CURVED_PARKWAY_XS,
  getLocationLabelAr,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from '../game/openArena';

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

export const WorldMapCanvas: React.FC<WorldMapCanvasProps> = ({
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  onTeleport,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1.1);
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

    ctx.fillStyle = '#09121e';
    ctx.fillRect(0, 0, cssW, cssH);

    const mapPixelSize = zoom * Math.min(cssW, cssH);
    const originX = cssW * 0.5 - center.nx * mapPixelSize;
    const originY = cssH * 0.5 - center.nz * mapPixelSize;

    const toSX = (x: number) => originX + ((x - WORLD_MIN_X) / WORLD_SPAN) * mapPixelSize;
    const toSY = (z: number) => originY + ((z - WORLD_MIN_Z) / WORLD_SPAN) * mapPixelSize;

    // Arena surface bounds
    const left = toSX(WORLD_MIN_X);
    const top = toSY(WORLD_MIN_Z);
    ctx.fillStyle = '#141e2e';
    ctx.fillRect(left, top, mapPixelSize, mapPixelSize);

    // Subtle block coordinate grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let g = WORLD_MIN_X; g <= WORLD_MAX_X; g += 800) {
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

    // Complete City Road Network (straight highways, beltway, avenues, connectors & curved scenic parkways)
    const pxPerMeter = mapPixelSize / WORLD_SPAN;
    // Grass shoulders outer silhouette
    for (const r of CITY_ROADS) {
      const totalW = Math.max(3, (r.width + r.sidewalk * 2 + r.grass * 1.2) * pxPerMeter);
      ctx.strokeStyle = 'rgba(34, 84, 52, 0.45)';
      ctx.lineWidth = totalW;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      if (r.orientation === 'ns') {
        ctx.moveTo(toSX(r.coord), toSY(r.min));
        ctx.lineTo(toSX(r.coord), toSY(r.max));
      } else {
        ctx.moveTo(toSX(r.min), toSY(r.coord));
        ctx.lineTo(toSX(r.max), toSY(r.coord));
      }
      ctx.stroke();
    }
    // Curved East & West scenic parkways
    for (const px of CURVED_PARKWAY_XS) {
      ctx.strokeStyle = 'rgba(34, 84, 52, 0.5)';
      ctx.lineWidth = Math.max(4, 50 * pxPerMeter);
      ctx.beginPath();
      ctx.moveTo(toSX(px), toSY(-CURVED_PARKWAY_HALF_LEN));
      ctx.lineTo(toSX(px), toSY(CURVED_PARKWAY_HALF_LEN));
      ctx.stroke();
    }
    // Asphalt road surfaces
    for (const r of CITY_ROADS) {
      const roadPx = Math.max(2, r.width * pxPerMeter);
      ctx.strokeStyle =
        r.tier === 'highway'
          ? '#64748b'
          : r.tier === 'beltway'
          ? '#475569'
          : '#334155';
      ctx.lineWidth = roadPx;
      ctx.beginPath();
      if (r.orientation === 'ns') {
        ctx.moveTo(toSX(r.coord), toSY(r.min));
        ctx.lineTo(toSX(r.coord), toSY(r.max));
      } else {
        ctx.moveTo(toSX(r.min), toSY(r.coord));
        ctx.lineTo(toSX(r.max), toSY(r.coord));
      }
      ctx.stroke();

      // Subtle centerline on main straight highways & beltway
      if (r.tier === 'highway' || r.tier === 'beltway') {
        ctx.strokeStyle = r.tier === 'highway' ? 'rgba(251, 191, 36, 0.72)' : 'rgba(226, 232, 240, 0.4)';
        ctx.lineWidth = Math.max(0.8, roadPx * 0.14);
        ctx.beginPath();
        if (r.orientation === 'ns') {
          ctx.moveTo(toSX(r.coord), toSY(r.min));
          ctx.lineTo(toSX(r.coord), toSY(r.max));
        } else {
          ctx.moveTo(toSX(r.min), toSY(r.coord));
          ctx.lineTo(toSX(r.max), toSY(r.coord));
        }
        ctx.stroke();
      }
    }
    // Curved scenic parkway asphalt centerline
    for (const px of CURVED_PARKWAY_XS) {
      ctx.strokeStyle = '#52627a';
      ctx.lineWidth = Math.max(2, 22 * pxPerMeter);
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(toSX(px), toSY(-CURVED_PARKWAY_HALF_LEN));
      ctx.lineTo(toSX(px), toSY(CURVED_PARKWAY_HALF_LEN));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Perimeter border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, mapPixelSize, mapPixelSize);

    // Central highway spawn marker (0, 0)
    const ox = toSX(0);
    const oy = toSY(0);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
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
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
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
  }, [zoom, center, playerX, playerZ, playerHeading, rivalsPositions]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.24 : 0.8;
    setZoom((z) => Math.max(0.85, Math.min(12, Number((z * factor).toFixed(2)))));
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
        onTeleport(worldPt.wx, worldPt.wz, getLocationLabelAr(worldPt.wx, worldPt.wz), 0);
      }
    }
  };

  return (
    <div className="relative w-full h-[360px] sm:h-[440px] lg:h-[520px] rounded-xl overflow-hidden border border-white/15 bg-[#09121e]">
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
          onClick={() => setZoom((z) => Math.min(12, Number((z * 1.4).toFixed(2))))}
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
            setZoom(2.2);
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
            اسحب للتنقل · عجلة الفأرة للتكبير · <strong className="text-[#38bdf8]">اضغط على أي نقطة للانتقال الفوري</strong>
          </div>
        )}
        <span className="font-telemetry text-sky-300 shrink-0" dir="ltr">
          {zoom.toFixed(1)}x
        </span>
      </div>
    </div>
  );
};
