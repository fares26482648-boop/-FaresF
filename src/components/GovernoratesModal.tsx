import React, { useMemo, useState } from 'react';
import { Building2, Compass, MapPin, Navigation, X } from 'lucide-react';
import { MapPoiData, WorldMapCanvas } from './WorldMapCanvas';
import { CITIES, snapToRoad } from '../game/egyptRoads';
import { EGYPT_ARCHITECTURE_GALLERY } from '../game/egyptFacades';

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

type RegionFilter = 'all' | 'greater_cairo' | 'delta_coast' | 'canal_sinai' | 'upper_egypt' | 'oasis_desert';

const REGION_TABS: { id: RegionFilter; label: string }[] = [
  { id: 'all', label: 'كل مصر' },
  { id: 'greater_cairo', label: 'القاهرة الكبرى' },
  { id: 'delta_coast', label: 'الدلتا والساحل' },
  { id: 'canal_sinai', label: 'القناة وسيناء' },
  { id: 'upper_egypt', label: 'الصعيد' },
  { id: 'oasis_desert', label: 'الواحات والبحر الأحمر' },
];

function regionOfCity(id: string, hubKind: string): RegionFilter {
  if (['cairo', 'giza', 'qalyubia', 'october', 'new_capital', 'tenth_ramadan', 'helwan'].includes(id)) {
    return 'greater_cairo';
  }
  if (['port_said', 'ismailia', 'suez', 'north_sinai', 'south_sinai', 'saint_catherine', 'dahab', 'nuweiba', 'taba'].includes(id)) {
    return 'canal_sinai';
  }
  if (['beni_suef', 'minya', 'asyut', 'sohag', 'qena', 'luxor', 'aswan', 'kom_ombo', 'abu_simbel', 'toshka'].includes(id)) {
    return 'upper_egypt';
  }
  if (hubKind === 'oasis' || ['red_sea', 'el_gouna', 'safaga', 'marsa_alam', 'shalateen'].includes(id)) {
    return 'oasis_desert';
  }
  return 'delta_coast';
}

export const GovernoratesModal: React.FC<GovernoratesModalProps> = ({
  open,
  currentDistrict,
  playerX,
  playerZ,
  playerHeading,
  rivalsPositions,
  pois,
  onTeleport,
  onClose,
}) => {
  const [region, setRegion] = useState<RegionFilter>('all');

  const visibleCities = useMemo(() => {
    if (region === 'all') return CITIES;
    return CITIES.filter((c) => regionOfCity(c.id, c.hubKind) === region);
  }, [region]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خريطة جمهورية مصر العربية"
    >
      <div className="hud-surface w-full max-w-5xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#ffd24a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                خريطة جمهورية مصر العربية
              </h2>
              <p className="text-[11px] text-slate-300">
                موقعك الحالي: <strong className="text-sky-300">{currentDistrict || 'القاهرة'}</strong> · اختر أي محافظة أو اضغط على أي طريق للتنقل الفوري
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

        <div className="p-4 space-y-4 overflow-y-auto">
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

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {REGION_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRegion(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      region === tab.id
                        ? 'bg-[#0ea5e9] text-white'
                        : 'bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  onTeleport(0, 0, 'القاهرة - وسط البلد', 0);
                  onClose();
                }}
                className="px-3.5 py-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-bold text-sky-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>العودة لوسط القاهرة</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {visibleCities.map((city) => (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => {
                    const spot = snapToRoad(city.x, city.z);
                    onTeleport(spot.x, spot.z, city.nameAr, spot.heading);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-emerald-500/20 hover:border-emerald-400/50 text-xs font-bold text-slate-100 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MapPin className="w-3 h-3 text-amber-300 shrink-0" />
                  <span>{city.nameAr}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
              <Building2 className="w-4 h-4 text-amber-300" />
              <span>واجهات المباني المصرية الواقعية في المدن</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {EGYPT_ARCHITECTURE_GALLERY.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl overflow-hidden border border-white/10 bg-black/40 flex flex-col"
                >
                  <img
                    src={item.imageUrl}
                    alt={item.titleAr}
                    referrerPolicy="no-referrer"
                    className="w-full h-24 object-cover"
                  />
                  <div className="p-2 space-y-0.5">
                    <div className="text-[11px] font-bold text-white leading-tight">{item.titleAr}</div>
                    <div className="text-[10px] text-sky-300">{item.regionAr}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
