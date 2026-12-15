import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, Fuel, Layers, LocateFixed, ShieldAlert, ZoomIn, ZoomOut } from 'lucide-react';
import {
  LONDON_CONGESTION_ZONES,
  LONDON_DISTRICTS,
  LONDON_MAX_X,
  LONDON_MAX_Z,
  LONDON_MIN_X,
  LONDON_MIN_Z,
  LONDON_PLAY_MAX_X,
  LONDON_PLAY_MAX_Z,
  LONDON_PLAY_MIN_X,
  LONDON_PLAY_MIN_Z,
  LONDON_ROADS,
  findSafeLondonTeleportPoint,
  getLondonLocationLabelAr,
  getNearestLondonDistrict,
  isLondonWaterAt,
} from '../game/londonData';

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

const TEX_SIZE = 1024;
const RAW_W = LONDON_MAX_X - LONDON_MIN_X; // 860
const RAW_H = LONDON_MAX_Z - LONDON_MIN_Z; // 1260
const WORLD_SPAN = Math.max(RAW_W, RAW_H); // 1260 square bounding box centered on London
const BOX_MIN_X = (LONDON_MIN_X + LONDON_MAX_X) * 0.5 - WORLD_SPAN * 0.5;
const BOX_MIN_Z = (LONDON_MIN_Z + LONDON_MAX_Z) * 0.5 - WORLD_SPAN * 0.5;

let cachedLondonCanvas: HTMLCanvasElement | null = null;

function getOrBuildLondonCanvas(): HTMLCanvasElement {
  if (cachedLondonCanvas) return cachedLondonCanvas;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  const step = 2;
  const invScale = WORLD_SPAN / TEX_SIZE;

  for (let py = 0; py < TEX_SIZE; py += step) {
    const wz = BOX_MIN_Z + (py + 1) * invScale;
    for (let px = 0; px < TEX_SIZE; px += step) {
      const wx = BOX_MIN_X + (px + 1) * invScale;

      let r = 17;
      let g = 24;
      let b = 36;

      if (wz >= -674 && wz <= -574) {
        if (isLondonWaterAt(wx, wz)) {
          // Deep River Thames slate-blue channel with bank gradient
          const bankDist = Math.min(Math.abs(wz - -674), Math.abs(wz - -574));
          const centerGlow = Math.min(1, bankDist / 42);
          r = Math.round(12 + (1 - centerGlow) * 14);
          g = Math.round(48 + (1 - centerGlow) * 26);
          b = Math.round(86 + (1 - centerGlow) * 28);
        } else {
          // Westminster Bridge deck
          r = 68;
          g = 76;
          b = 88;
        }
      } else {
        const insidePlay =
          wx >= LONDON_PLAY_MIN_X &&
          wx <= LONDON_PLAY_MAX_X &&
          wz >= LONDON_PLAY_MIN_Z &&
          wz <= LONDON_PLAY_MAX_Z;

        if (!insidePlay) {
          // Surrounding outer Greater London boroughs
          r = 16;
          g = 23;
          b = 34;
        } else {
          // Procedural London city blocks vs greenspaces (Mayfair / South Bank parks)
          const inWestPark = wx < -210 && wz < -740 && wz > -920;
          const inSouthPark = wx < -175 && wz > -430 && wz < -180;
          if (inWestPark || inSouthPark) {
            r = 22;
            g = 52;
            b = 40;
          } else {
            // Subtle urban block cadence
            const blockX = Math.abs(Math.sin(wx * 0.045));
            const blockZ = Math.abs(Math.cos(wz * 0.045));
            const blockTone = blockX * blockZ;
            r = Math.round(28 + blockTone * 16);
            g = Math.round(36 + blockTone * 18);
            b = Math.round(48 + blockTone * 22);
          }
        }
      }

      for (let dy = 0; dy < step; dy++) {
        for (let dx = 0; dx < step; dx++) {
          const idx = ((py + dy) * TEX_SIZE + (px + dx)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const toX = (x: number) => ((x - BOX_MIN_X) / WORLD_SPAN) * TEX_SIZE;
  const toY = (z: number) => ((z - BOX_MIN_Z) / WORLD_SPAN) * TEX_SIZE;

  // Cartographic coordinate grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = -500; gx <= 500; gx += 100) {
    const cx = toX(gx);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, TEX_SIZE);
    ctx.stroke();
  }
  for (let gz = -1100; gz <= 200; gz += 100) {
    const cy = toY(gz);
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(TEX_SIZE, cy);
    ctx.stroke();
  }

  // Playable London perimeter outline
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(
    toX(LONDON_PLAY_MIN_X),
    toY(LONDON_PLAY_MIN_Z),
    toX(LONDON_PLAY_MAX_X) - toX(LONDON_PLAY_MIN_X),
    toY(LONDON_PLAY_MAX_Z) - toY(LONDON_PLAY_MIN_Z)
  );
  ctx.setLineDash([]);

  // Glowing Thames embankment lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(toX(LONDON_MIN_X), toY(-674));
  ctx.lineTo(toX(LONDON_MAX_X), toY(-674));
  ctx.moveTo(toX(LONDON_MIN_X), toY(-574));
  ctx.lineTo(toX(LONDON_MAX_X), toY(-574));
  ctx.stroke();

  // River Thames Label
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 16px Cairo, sans-serif';
  ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
  ctx.fillText('نهر التايمز · RIVER THAMES', toX(-155), toY(-624));

  // City Watermark
  ctx.font = 'bold 28px Cairo, sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillText('لندن · LONDON', toX(-10), toY(-250));
  ctx.restore();

  cachedLondonCanvas = canvas;
  return canvas;
}

const LONDON_MAP_MONUMENTS = [
  { nameAr: 'ساعة بيغ بن ووستمنستر', x: -5, z: -700 },
  { nameAr: 'جسر وستمنستر', x: -4, z: -625 },
  { nameAr: 'ميدان بيكاديلي وسوهو', x: -100, z: -830 },
  { nameAr: 'أبراج كناري وورف', x: 110, z: -960 },
  { nameAr: 'ساحة ووترلو', x: -5, z: 28 },
] as const;

export const WorldMapCanvas: React.FC<WorldMapCanvasProps> = ({
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  pois,
  onTeleport,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reliefCanvas, setReliefCanvas] = useState<HTMLCanvasElement | null>(() => cachedLondonCanvas);

  const [zoom, setZoom] = useState(1.1);
  const [center, setCenter] = useState<{ nx: number; nz: number }>({
    nx: (-5 - BOX_MIN_X) / WORLD_SPAN,
    nz: (-520 - BOX_MIN_Z) / WORLD_SPAN,
  });

  const [showRoads, setShowRoads] = useState(true);
  const [showFuel, setShowFuel] = useState(true);
  const [showRadars, setShowRadars] = useState(true);
  const [showCongestion, setShowCongestion] = useState(true);
  const [showLabels, setShowLabels] = useState(true);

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

  useEffect(() => {
    if (!cachedLondonCanvas) {
      const id = requestAnimationFrame(() => {
        setReliefCanvas(getOrBuildLondonCanvas());
      });
      return () => cancelAnimationFrame(id);
    }
  }, []);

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
    const wx = BOX_MIN_X + nx * WORLD_SPAN;
    const wz = BOX_MIN_Z + nz * WORLD_SPAN;
    return { wx, wz };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !reliefCanvas) return;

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

    // Clear with London night slate
    ctx.fillStyle = '#09121e';
    ctx.fillRect(0, 0, cssW, cssH);

    const mapPixelSize = zoom * Math.min(cssW, cssH);
    const originX = cssW * 0.5 - center.nx * mapPixelSize;
    const originY = cssH * 0.5 - center.nz * mapPixelSize;

    const toSX = (x: number) => originX + ((x - BOX_MIN_X) / WORLD_SPAN) * mapPixelSize;
    const toSY = (z: number) => originY + ((z - BOX_MIN_Z) / WORLD_SPAN) * mapPixelSize;

    // 1. London urban base raster
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(reliefCanvas, originX, originY, mapPixelSize, mapPixelSize);

    // 2. London Congestion Charge Zones
    if (showCongestion) {
      for (const cz of LONDON_CONGESTION_ZONES) {
        const sx = toSX(cz.x);
        const sy = toSY(cz.z);
        const r = Math.max(6, (cz.radius / WORLD_SPAN) * mapPixelSize);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. London Dual-casing Vector Road Network
    if (showRoads) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(5, 10, 18, 0.88)';
      for (const road of LONDON_ROADS) {
        const widthPx = Math.max(3, (road.width / WORLD_SPAN) * mapPixelSize * 1.15) + 2;
        ctx.lineWidth = widthPx;
        ctx.beginPath();
        ctx.moveTo(toSX(road.x1), toSY(road.z1));
        ctx.lineTo(toSX(road.x2), toSY(road.z2));
        ctx.stroke();
      }
      for (const road of LONDON_ROADS) {
        ctx.strokeStyle =
          road.kind === 'bridge'
            ? '#38bdf8'
            : road.kind === 'embankment'
            ? '#67e8f9'
            : road.kind === 'express'
            ? '#facc15'
            : '#e2e8f0';
        const widthPx = Math.max(1.8, (road.width / WORLD_SPAN) * mapPixelSize * 0.9);
        ctx.lineWidth = widthPx;
        ctx.beginPath();
        ctx.moveTo(toSX(road.x1), toSY(road.z1));
        ctx.lineTo(toSX(road.x2), toSY(road.z2));
        ctx.stroke();
      }
    }

    // 4. Fuel Stations
    if (showFuel) {
      for (const fs of pois.fuelStations) {
        const fx = toSX(fs.x);
        const fy = toSY(fs.z);
        if (fx < -16 || fx > cssW + 16 || fy < -16 || fy > cssH + 16) continue;
        ctx.fillStyle = '#059669';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(fx, fy, zoom > 2 ? 5.2 : 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 5. Speed Cameras / Police Radars
    if (showRadars) {
      for (const cp of pois.checkpoints) {
        const cx = toSX(cp.x);
        const cy = toSY(cp.z);
        if (cx < -16 || cx > cssW + 16 || cy < -16 || cy > cssH + 16) continue;
        const w = zoom > 2 ? 4.5 : 3.4;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cx - w, cy - w * 0.65, w, w * 1.3);
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(cx, cy - w * 0.65, w, w * 1.3);
      }
    }

    // 6. Iconic London Landmarks
    for (const m of LONDON_MAP_MONUMENTS) {
      const mx = toSX(m.x);
      const my = toSY(m.z);
      if (mx < -20 || mx > cssW + 20 || my < -20 || my > cssH + 20) continue;
      const sz = zoom > 2 ? 6.5 : 5;
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(mx, my, sz * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 7. London Districts
    for (const dist of LONDON_DISTRICTS) {
      const gx = toSX(dist.x);
      const gy = toSY(dist.z);
      if (gx < -40 || gx > cssW + 40 || gy < -20 || gy > cssH + 20) continue;

      const isCapital = dist.hubKind === 'capital' || dist.hubKind === 'bridge';
      const radius = isCapital ? 5.2 : 3.8;

      ctx.fillStyle = isCapital ? '#38bdf8' : '#f1f5f9';
      ctx.strokeStyle = '#061220';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (showLabels) {
        ctx.font = isCapital ? 'bold 11px Cairo, sans-serif' : '600 9.5px Cairo, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.strokeStyle = 'rgba(4, 12, 24, 0.94)';
        ctx.lineWidth = 3;
        ctx.strokeText(dist.nameAr, gx, gy - radius - 3);
        ctx.fillStyle = isCapital ? '#bae6fd' : '#f8fafc';
        ctx.fillText(dist.nameAr, gx, gy - radius - 3);
      }
    }

    // 8. Active Race Rivals
    const rColors = ['#14a8ff', '#ffc22e', '#9a5cff', '#ffffff'];
    for (let i = 0; i < rivalsPositions.length; i++) {
      const r = rivalsPositions[i];
      const rx = toSX(r.x);
      const ry = toSY(r.z);
      ctx.fillStyle = rColors[i % rColors.length];
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 9. Live Player Telemetry Arrow + Beacon Ring
    {
      const px = toSX(playerX);
      const py = toSY(playerZ);
      ctx.save();
      ctx.translate(px, py);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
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
  }, [
    reliefCanvas,
    zoom,
    center,
    playerX,
    playerZ,
    playerHeading,
    rivalsPositions,
    pois,
    showRoads,
    showFuel,
    showRadars,
    showCongestion,
    showLabels,
  ]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 0.82;
    setZoom((z) => Math.max(0.85, Math.min(8, Number((z * factor).toFixed(2)))));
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
      const { district, dist } = getNearestLondonDistrict(worldPt.wx, worldPt.wz);
      const label =
        dist < 110
          ? `${district.nameAr} · ${district.cityAr}`
          : getLondonLocationLabelAr(worldPt.wx, worldPt.wz);
      const distMeters = Math.hypot(worldPt.wx - playerX, worldPt.wz - playerZ);
      const distKm = distMeters >= 1000 ? `${(distMeters / 1000).toFixed(1)} كم` : `${Math.round(distMeters)} م`;
      setHoverInfo({ wx: worldPt.wx, wz: worldPt.wz, label, distKm });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const wasClick = dragRef.current.active && dragRef.current.moved < 6;
    dragRef.current.active = false;
    if (wasClick) {
      const worldPt = screenToWorld(e.clientX, e.clientY);
      if (worldPt) {
        const { district, dist } = getNearestLondonDistrict(worldPt.wx, worldPt.wz);
        if (dist < 65 / Math.sqrt(zoom)) {
          onTeleport(district.x, district.z, `${district.nameAr} (${district.cityAr})`, district.heading);
        } else {
          const safe = findSafeLondonTeleportPoint(worldPt.wx, worldPt.wz);
          onTeleport(safe.x, safe.z, safe.labelAr, safe.heading);
        }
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

      {/* Top Left Map Zoom & Recenter Controls */}
      <div className="absolute top-3 left-3 flex flex-col gap-1.5" dir="ltr">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(8, Number((z * 1.35).toFixed(2))))}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-white flex items-center justify-center cursor-pointer"
          title="تكبير الخريطة"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.85, Number((z * 0.75).toFixed(2))))}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-white flex items-center justify-center cursor-pointer"
          title="تصغير الخريطة"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCenter({
              nx: (playerX - BOX_MIN_X) / WORLD_SPAN,
              nz: (playerZ - BOX_MIN_Z) / WORLD_SPAN,
            });
            setZoom(2.6);
          }}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-rose-400/50 hover:bg-[#0e324a] text-rose-300 flex items-center justify-center cursor-pointer"
          title="التركيز على موقع سيارتك"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCenter({
              nx: (-5 - BOX_MIN_X) / WORLD_SPAN,
              nz: (-520 - BOX_MIN_Z) / WORLD_SPAN,
            });
            setZoom(1.1);
          }}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-sky-300 flex items-center justify-center cursor-pointer text-[10px] font-bold font-telemetry"
          title="عرض لندن بالكامل"
        >
          1:1
        </button>
      </div>

      {/* Top Right Map Layer Toggles */}
      <div className="absolute top-3 right-3 flex flex-wrap gap-1.5" dir="rtl">
        <button
          type="button"
          onClick={() => setShowRoads((v) => !v)}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
            showRoads
              ? 'bg-[#0c354f]/95 border-[#38bdf8] text-white'
              : 'bg-[#081526]/85 border-white/15 text-slate-400'
          }`}
        >
          <Layers className="w-3 h-3 text-[#38bdf8]" />
          <span>الشوارع</span>
        </button>
        <button
          type="button"
          onClick={() => setShowFuel((v) => !v)}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
            showFuel
              ? 'bg-[#064e3b]/95 border-emerald-400 text-white'
              : 'bg-[#081526]/85 border-white/15 text-slate-400'
          }`}
        >
          <Fuel className="w-3 h-3 text-emerald-400" />
          <span>الوقود</span>
        </button>
        <button
          type="button"
          onClick={() => setShowRadars((v) => !v)}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
            showRadars
              ? 'bg-[#450a0a]/95 border-rose-400 text-white'
              : 'bg-[#081526]/85 border-white/15 text-slate-400'
          }`}
        >
          <ShieldAlert className="w-3 h-3 text-rose-400" />
          <span>الرادار</span>
        </button>
        <button
          type="button"
          onClick={() => setShowCongestion((v) => !v)}
          className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
            showCongestion
              ? 'bg-[#451a03]/95 border-amber-400 text-amber-200'
              : 'bg-[#081526]/85 border-white/15 text-slate-400'
          }`}
        >
          الازدحام
        </button>
        <button
          type="button"
          onClick={() => setShowLabels((v) => !v)}
          className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
            showLabels
              ? 'bg-[#0c354f]/95 border-sky-400 text-sky-200'
              : 'bg-[#081526]/85 border-white/15 text-slate-400'
          }`}
        >
          الأسماء
        </button>
      </div>

      {/* Bottom Interactive Telemetry & Click-to-Teleport Hint */}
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
            اسحب للتنقل · عجلة الفأرة للتكبير · <strong className="text-[#38bdf8]">اضغط على أي شارع للانتقال الفوري</strong>
          </div>
        )}
        <div className="flex items-center gap-3 text-[10px] text-slate-300 shrink-0">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#ff2038]" /> سيارتك
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400" /> محطة وقود
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> معلم
          </span>
          <span className="font-telemetry text-sky-300" dir="ltr">
            {zoom.toFixed(1)}x
          </span>
        </div>
      </div>
    </div>
  );
};
