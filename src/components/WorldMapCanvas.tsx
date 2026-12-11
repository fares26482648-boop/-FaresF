import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, Fuel, Layers, LocateFixed, ShieldAlert, ZoomIn, ZoomOut } from 'lucide-react';
import {
  BORDER_LINE_Z,
  CONGESTION_ZONES,
  EGYPT_GOVERNORATES,
  EGYPT_LIBYA_BORDER_X,
  EGYPT_ROADS,
  findSafeTeleportPoint,
  getBlueNileCenterX,
  getDeltaDamiettaX,
  getDeltaRosettaX,
  getEgyptTerrainHeight,
  getLocationLabelAr,
  getMedCoastZ,
  getNearestGovernorate,
  getNileCenterX,
  getRedSeaCoastX,
  getSuezCanalX,
  getWhiteNileCenterX,
  isWaterAt,
  STREET_RACE_END_Z,
  STREET_RACE_START_Z,
  STREET_RACE_X,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from '../game/egyptData';

export interface MapPoiData {
  fuelStations: { x: number; z: number }[];
  checkpoints: { x: number; z: number; speedLimit: number }[];
}

interface WorldMapCanvasProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  rivalsPositions: { x: number; z: number }[];
  countryFilter: 'all' | 'egypt' | 'sudan' | 'libya';
  pois: MapPoiData;
  onTeleport: (x: number, z: number, labelAr: string, heading?: number) => void;
}

const TEX_SIZE = 1024;
const WORLD_W = WORLD_MAX_X - WORLD_MIN_X;
const WORLD_H = WORLD_MAX_Z - WORLD_MIN_Z;

let cachedReliefCanvas: HTMLCanvasElement | null = null;

function getOrBuildReliefCanvas(): HTMLCanvasElement {
  if (cachedReliefCanvas) return cachedReliefCanvas;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;

  // Render at 512x512 terrain samples (2x2 pixel blocks) with finite-difference hillshading for ultra-fast load + rich relief
  const step = 2;
  const invScaleX = WORLD_W / TEX_SIZE;
  const invScaleZ = WORLD_H / TEX_SIZE;
  const sampleSpan = 75;

  for (let py = 0; py < TEX_SIZE; py += step) {
    const wz = WORLD_MIN_Z + (py + 1) * invScaleZ;
    for (let px = 0; px < TEX_SIZE; px += step) {
      const wx = WORLD_MIN_X + (px + 1) * invScaleX;
      let r = 56;
      let g = 45;
      let b = 31;

      if (isWaterAt(wx, wz)) {
        // Coastal bathymetry glow near Med coast, Red Sea, or Nile rivers
        const medDepth = Math.max(0, getMedCoastZ(wx) - wz);
        const redDepth = Math.max(0, wx - getRedSeaCoastX(wz));
        const shoreFactor = Math.exp(-Math.min(medDepth || 9999, redDepth || 9999) / 340);
        r = Math.round(7 + shoreFactor * 22);
        g = Math.round(52 + shoreFactor * 92);
        b = Math.round(92 + shoreFactor * 96);
      } else {
        const hC = getEgyptTerrainHeight(wx, wz);
        const hX = getEgyptTerrainHeight(wx + sampleSpan, wz);
        const hZ = getEgyptTerrainHeight(wx, wz + sampleSpan);
        const slopeX = (hX - hC) / sampleSpan;
        const slopeZ = (hZ - hC) / sampleSpan;
        const shade = Math.max(0.62, Math.min(1.42, 1.0 - (slopeX * 0.85 + slopeZ * 0.75) * 1.15));

        const inDelta = wz < -1420 && wx > -960 && wx < 1120;
        const inNileValley = wz >= -1420 && wz <= 8100 && wx > -1500 && Math.abs(wx - getNileCenterX(wz)) < 210;
        const inSudanNile =
          wz > 8100 &&
          wx > -1500 &&
          (Math.abs(wx - getBlueNileCenterX(wz)) < 190 ||
            Math.abs(wx - getWhiteNileCenterX(wz)) < 190 ||
            (wx > getWhiteNileCenterX(wz) - 70 && wx < getBlueNileCenterX(wz) + 70 && wz < 10300));
        const inJebelAkhdar = wx > -6750 && wx < -5450 && wz > -3550 && wz < -2550;

        if (inDelta || inNileValley || inSudanNile || inJebelAkhdar) {
          r = 34;
          g = 94;
          b = 52;
        } else if (wx > 2050 && wz < -480) {
          // Sinai rocky mountains
          r = 104 + Math.min(48, hC * 0.3);
          g = 72 + Math.min(34, hC * 0.22);
          b = 46 + Math.min(22, hC * 0.14);
        } else if (wx < EGYPT_LIBYA_BORDER_X && wz < BORDER_LINE_Z) {
          // Libyan Sahara, Fezzan dunes & Nafusa
          r = 84 + Math.min(36, hC * 0.28);
          g = 65 + Math.min(28, hC * 0.22);
          b = 41 + Math.min(18, hC * 0.14);
        } else if (wz > 8300 && wx < -1600) {
          // Darfur red earth & Jebel Marra
          r = 96 + Math.min(40, hC * 0.25);
          g = 58 + Math.min(22, hC * 0.14);
          b = 38 + Math.min(14, hC * 0.08);
        } else if (wz > 7600) {
          // Sudan savanna plains
          r = 80;
          g = 73;
          b = 44;
        } else if (wx > 960) {
          // Eastern Desert & Red Sea Hills
          r = 92 + Math.min(38, hC * 0.26);
          g = 67 + Math.min(28, hC * 0.18);
          b = 45 + Math.min(20, hC * 0.12);
        } else {
          // Western Desert & Egyptian Sahara
          r = 76 + Math.min(28, hC * 0.25);
          g = 60 + Math.min(22, hC * 0.2);
          b = 39 + Math.min(16, hC * 0.12);
        }

        r = Math.min(255, Math.max(0, Math.round(r * shade)));
        g = Math.min(255, Math.max(0, Math.round(g * shade)));
        b = Math.min(255, Math.max(0, Math.round(b * shade)));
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

  const toX = (x: number) => ((x - WORLD_MIN_X) / WORLD_W) * TEX_SIZE;
  const toY = (z: number) => ((z - WORLD_MIN_Z) / WORLD_H) * TEX_SIZE;

  // Cartographic coordinate graticule
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.07)';
  ctx.lineWidth = 1;
  for (let gx = -10000; gx <= 5000; gx += 2000) {
    const cx = toX(gx);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, TEX_SIZE);
    ctx.stroke();
  }
  for (let gz = -4000; gz <= 12000; gz += 2000) {
    const cy = toY(gz);
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(TEX_SIZE, cy);
    ctx.stroke();
  }

  // Crisp glowing Nile, Blue Nile, White Nile, Delta & Suez Canal paths
  const strokeRiver = (
    zStart: number,
    zEnd: number,
    getX: (z: number) => number,
    widthPx: number,
    color: string
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let z = zStart; z <= zEnd; z += 120) {
      const rx = toX(getX(z));
      const ry = toY(z);
      if (z === zStart) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  };

  strokeRiver(-1420, 8110, getNileCenterX, 3.6, '#1497c9');
  strokeRiver(8090, 11650, getBlueNileCenterX, 2.8, '#1497c9');
  strokeRiver(8090, 11650, getWhiteNileCenterX, 3.0, '#1497c9');
  strokeRiver(-3840, -1420, getDeltaRosettaX, 2.2, '#1497c9');
  strokeRiver(-3840, -1420, getDeltaDamiettaX, 2.2, '#1497c9');
  strokeRiver(-3840, -1160, getSuezCanalX, 2.6, '#38bdf8');

  // Subtle glowing coastline highlight along Mediterranean Sea
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = WORLD_MIN_X; x <= WORLD_MAX_X; x += 120) {
    const z = getMedCoastZ(x);
    const cx = toX(x);
    const cy = toY(z);
    if (x === WORLD_MIN_X) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  }
  ctx.stroke();

  // International Open Borders
  const bY = toY(BORDER_LINE_Z);
  const lbX = toX(EGYPT_LIBYA_BORDER_X);
  ctx.save();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.lineWidth = 2.0;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  ctx.moveTo(0, bY);
  ctx.lineTo(TEX_SIZE, bY);
  ctx.moveTo(lbX, 0);
  ctx.lineTo(lbX, bY);
  ctx.stroke();
  ctx.restore();

  // Country Watermark Labels
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 26px Cairo, sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillText('ليبيا · LIBYA', toX(-8100), toY(300));
  ctx.fillText('مصر · EGYPT', toX(120), toY(1500));
  ctx.fillText('السودان · SUDAN', toX(200), toY(9100));
  ctx.restore();

  cachedReliefCanvas = canvas;
  return canvas;
}

const MAP_MONUMENTS = [
  { nameAr: 'أهرامات الجيزة', x: -1540, z: -20, kind: 'pyramid' },
  { nameAr: 'أهرامات مروي', x: 585, z: 6890, kind: 'pyramid' },
  { nameAr: 'لبدة الكبرى', x: -9390, z: -3320, kind: 'monument' },
  { nameAr: 'معبد الكرنك', x: 320, z: 3160, kind: 'monument' },
  { nameAr: 'السد العالي', x: 240, z: 4320, kind: 'monument' },
  { nameAr: 'برج القاهرة', x: 160, z: -1000, kind: 'monument' },
  { nameAr: 'المقرن الخرطوم', x: 420, z: 8160, kind: 'monument' },
] as const;

export const WorldMapCanvas: React.FC<WorldMapCanvasProps> = ({
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  countryFilter,
  pois,
  onTeleport,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reliefCanvas, setReliefCanvas] = useState<HTMLCanvasElement | null>(() => cachedReliefCanvas);

  // Camera transform: zoom & normalized center (0..1 of world)
  const [zoom, setZoom] = useState(1.0);
  const [center, setCenter] = useState<{ nx: number; nz: number }>({ nx: 0.5, nz: 0.48 });

  // Layer toggles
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
  }>({ active: false, startX: 0, startY: 0, startNx: 0.5, startNz: 0.48, moved: 0 });

  useEffect(() => {
    if (!cachedReliefCanvas) {
      const id = requestAnimationFrame(() => {
        setReliefCanvas(getOrBuildReliefCanvas());
      });
      return () => cancelAnimationFrame(id);
    }
  }, []);

  // Re-center viewport when user switches country tabs
  useEffect(() => {
    if (countryFilter === 'egypt') {
      setCenter({ nx: (-200 - WORLD_MIN_X) / WORLD_W, nz: (800 - WORLD_MIN_Z) / WORLD_H });
      setZoom(2.05);
    } else if (countryFilter === 'libya') {
      setCenter({ nx: (-8100 - WORLD_MIN_X) / WORLD_W, nz: (-900 - WORLD_MIN_Z) / WORLD_H });
      setZoom(2.15);
    } else if (countryFilter === 'sudan') {
      setCenter({ nx: (100 - WORLD_MIN_X) / WORLD_W, nz: (8200 - WORLD_MIN_Z) / WORLD_H });
      setZoom(2.1);
    } else {
      setCenter({ nx: 0.5, nz: 0.5 });
      setZoom(1.0);
    }
  }, [countryFilter]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const u = (clientX - rect.left) / rect.width;
    const v = (clientY - rect.top) / rect.height;
    const span = 1 / zoom;
    const nx = center.nx + (u - 0.5) * span;
    const nz = center.nz + (v - 0.5) * span;
    const wx = WORLD_MIN_X + nx * WORLD_W;
    const wz = WORLD_MIN_Z + nz * WORLD_H;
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

    // Clear with deep ocean navy
    ctx.fillStyle = '#041f3a';
    ctx.fillRect(0, 0, cssW, cssH);

    // Map world bounds into viewport
    const scale = zoom * Math.min(cssW, cssH);
    const mapPixelSize = scale;
    const originX = cssW * 0.5 - center.nx * mapPixelSize;
    const originY = cssH * 0.5 - center.nz * mapPixelSize;

    const toSX = (x: number) => originX + ((x - WORLD_MIN_X) / WORLD_W) * mapPixelSize;
    const toSY = (z: number) => originY + ((z - WORLD_MIN_Z) / WORLD_H) * mapPixelSize;

    // 1. High-resolution topographic shaded-relief raster
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(reliefCanvas, originX, originY, mapPixelSize, mapPixelSize);

    // 2. Traffic Congestion Zones
    if (showCongestion) {
      for (const cz of CONGESTION_ZONES) {
        const sx = toSX(cz.x);
        const sy = toSY(cz.z);
        const r = Math.max(4.5, (cz.radius / WORLD_W) * mapPixelSize);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Dual-casing Vector Highways
    if (showRoads) {
      ctx.lineCap = 'round';
      // Outer dark casing
      ctx.strokeStyle = 'rgba(5, 12, 22, 0.82)';
      for (const road of EGYPT_ROADS) {
        const baseW = road.kind === 'express' || road.kind === 'coastal' ? 2.4 : 1.5;
        ctx.lineWidth = baseW * Math.min(2.2, Math.sqrt(zoom)) + 1.4;
        ctx.beginPath();
        ctx.moveTo(toSX(road.x1), toSY(road.z1));
        ctx.lineTo(toSX(road.x2), toSY(road.z2));
        ctx.stroke();
      }
      // Inner color-coded highway ribbon
      for (const road of EGYPT_ROADS) {
        ctx.strokeStyle =
          road.kind === 'coastal'
            ? '#67e8f9'
            : road.kind === 'express'
            ? '#facc15'
            : road.kind === 'urban'
            ? '#f8fafc'
            : '#94a3b8';
        const baseW = road.kind === 'express' || road.kind === 'coastal' ? 2.1 : 1.25;
        ctx.lineWidth = baseW * Math.min(2.0, Math.sqrt(zoom));
        ctx.beginPath();
        ctx.moveTo(toSX(road.x1), toSY(road.z1));
        ctx.lineTo(toSX(road.x2), toSY(road.z2));
        ctx.stroke();
      }
    }

    // Street Race Drag Strip indicator
    {
      const rx = toSX(STREET_RACE_X);
      const ry0 = toSY(STREET_RACE_START_Z);
      const ry1 = toSY(STREET_RACE_END_Z);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(rx, ry0);
      ctx.lineTo(rx, ry1);
      ctx.stroke();
    }

    // 4. Fuel Stations
    if (showFuel) {
      for (const fs of pois.fuelStations) {
        const fx = toSX(fs.x);
        const fy = toSY(fs.z);
        if (fx < -12 || fx > cssW + 12 || fy < -12 || fy > cssH + 12) continue;
        ctx.fillStyle = '#059669';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(fx, fy, zoom > 2 ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 5. Police Radar Checkpoints
    if (showRadars) {
      for (const cp of pois.checkpoints) {
        const cx = toSX(cp.x);
        const cy = toSY(cp.z);
        if (cx < -12 || cx > cssW + 12 || cy < -12 || cy > cssH + 12) continue;
        const w = zoom > 2 ? 4 : 3;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cx - w, cy - w * 0.65, w, w * 1.3);
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(cx, cy - w * 0.65, w, w * 1.3);
      }
    }

    // 6. Monuments (Pyramids & Landmarks)
    for (const m of MAP_MONUMENTS) {
      const mx = toSX(m.x);
      const my = toSY(m.z);
      if (mx < -20 || mx > cssW + 20 || my < -20 || my > cssH + 20) continue;
      const sz = zoom > 2 ? 6.5 : 5;
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      if (m.kind === 'pyramid') {
        ctx.moveTo(mx, my - sz);
        ctx.lineTo(mx + sz, my + sz * 0.75);
        ctx.lineTo(mx - sz, my + sz * 0.75);
        ctx.closePath();
      } else {
        ctx.arc(mx, my, sz * 0.65, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    }

    // 7. Cities, Governorates & States
    for (const gov of EGYPT_GOVERNORATES) {
      if (countryFilter !== 'all' && gov.country !== countryFilter) continue;
      const gx = toSX(gov.x);
      const gy = toSY(gov.z);
      if (gx < -40 || gx > cssW + 40 || gy < -20 || gy > cssH + 20) continue;

      const isCapital = gov.hubKind === 'capital';
      const isMajor = !isCapital && (gov.radius >= 230 || gov.hubKind === 'coastal' || gov.hubKind === 'canal');
      const radius = isCapital ? 5.2 : isMajor ? 3.8 : 2.8;

      ctx.fillStyle = isCapital
        ? '#38bdf8'
        : gov.country === 'sudan'
        ? '#fde047'
        : gov.country === 'libya'
        ? '#4ade80'
        : '#f1f5f9';
      ctx.strokeStyle = '#061220';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (showLabels && (isCapital || (isMajor && zoom >= 1.35) || zoom >= 2.35)) {
        const label = gov.cityAr.split(' - ')[0].split(' — ')[0];
        ctx.font = isCapital ? 'bold 11.5px Cairo, sans-serif' : '600 10px Cairo, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.strokeStyle = 'rgba(4, 12, 24, 0.92)';
        ctx.lineWidth = 3;
        ctx.strokeText(label, gx, gy - radius - 3);
        ctx.fillStyle = isCapital ? '#bae6fd' : '#f8fafc';
        ctx.fillText(label, gx, gy - radius - 3);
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
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.65)';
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
    countryFilter,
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
      const { gov, dist } = getNearestGovernorate(worldPt.wx, worldPt.wz);
      const label =
        dist < 260 ? `${gov.nameAr} · ${gov.cityAr}` : getLocationLabelAr(worldPt.wx, worldPt.wz, 0);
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
        const { gov, dist } = getNearestGovernorate(worldPt.wx, worldPt.wz);
        if (dist < 180 / Math.sqrt(zoom)) {
          const heading = gov.country === 'libya' ? Math.PI / 2 : gov.country === 'sudan' ? Math.PI : 0;
          onTeleport(gov.x, gov.z, `${gov.nameAr} (${gov.cityAr})`, heading);
        } else {
          const safe = findSafeTeleportPoint(worldPt.wx, worldPt.wz);
          onTeleport(safe.x, safe.z, safe.labelAr, safe.heading);
        }
      }
    }
  };

  return (
    <div className="relative w-full h-[360px] sm:h-[440px] lg:h-[520px] rounded-xl overflow-hidden border border-white/15 bg-[#041f3a]">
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
              nx: (playerX - WORLD_MIN_X) / WORLD_W,
              nz: (playerZ - WORLD_MIN_Z) / WORLD_H,
            });
            setZoom(3.0);
          }}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-rose-400/50 hover:bg-[#0e324a] text-rose-300 flex items-center justify-center cursor-pointer"
          title="التركيز على موقع سيارتك"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCenter({ nx: 0.5, nz: 0.5 });
            setZoom(1.0);
          }}
          className="w-8 h-8 rounded-lg bg-[#081526]/90 border border-white/20 hover:bg-[#0e324a] text-sky-300 flex items-center justify-center cursor-pointer text-[10px] font-bold font-telemetry"
          title="عرض العالم بالكامل"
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
          <span>الطرق</span>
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
          <span>البنزين</span>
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
            اسحب للتنقل · عجلة الفأرة للتكبير · <strong className="text-[#38bdf8]">اضغط في أي مكان للانتقال الفوري</strong>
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
            <span className="w-2 h-2 rounded-sm bg-amber-400" /> معلم
          </span>
          <span className="font-telemetry text-sky-300" dir="ltr">
            {zoom.toFixed(1)}x
          </span>
        </div>
      </div>
    </div>
  );
};
