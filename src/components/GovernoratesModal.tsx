import React from 'react';
import { Compass, Navigation, X } from 'lucide-react';
import { MapPoiData, WorldMapCanvas } from './WorldMapCanvas';
import { CITIES, snapToRoad } from '../game/egyptRoads';

interface GovernoratesModalProps {
  open: boolean;
  currentDistrict: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  rivalsPositions: { x: number; z: number }[];
  pois: MapPoiData;
  onTeleport: (x: number, z: number, labelAr: string, heading?: number) => void;
  onClose: () => void;
}

export const GovernoratesModal: React.FC<GovernoratesModalProps> = ({
  open,
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  pois,
  onTeleport,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خريطة مصر"
    >
      <div className="hud-surface w-full max-w-4xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#ffd24a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                خريطة جمهورية مصر العربية
              </h2>
              <p className="text-[11px] text-slate-300">
                اختر مدينة للانتقال إليها، أو اضغط على أي مكان في الخريطة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <WorldMapCanvas
            playerX={playerX}
            playerZ={playerZ}
            playerHeading={playerHeading}
            rivalsPositions={rivalsPositions}
            pois={pois}
            onTeleport={(x, z, labelAr, heading) => {
              onTeleport(x, z, labelAr, heading);
              onClose();
            }}
          />

          <div className="flex flex-wrap gap-1.5">
            {CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                onClick={() => {
                  const spot = snapToRoad(city.x, city.z);
                  onTeleport(spot.x, spot.z, city.nameAr, spot.heading);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-xs font-bold text-slate-100 cursor-pointer"
              >
                {city.nameAr}
              </button>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                onTeleport(0, 0, 'نقطة البداية', 0);
                onClose();
              }}
              className="px-4 py-2 rounded-xl border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-bold text-sky-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>العودة إلى نقطة البداية (0, 0)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
