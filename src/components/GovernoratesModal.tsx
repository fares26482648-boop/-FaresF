import React, { useMemo, useState } from 'react';
import { Compass, MapPin, Navigation, Search, X } from 'lucide-react';
import { EGYPT_GOVERNORATES, HARAS, NEW_LANDMARKS, ZEFTA_VILLAGES, GovernorateDef } from '../game/egyptData';
import { DUNE_FIELDS } from '../game/dunes';
import { MapPoiData, WorldMapCanvas } from './WorldMapCanvas';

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

interface RegionGroup {
  title: string;
  ids: string[];
}

const REGIONS: RegionGroup[] = [
  // Egypt Regions
  {
    title: 'مصر — القاهرة الكبرى والجيزة',
    ids: ['cairo', 'giza', 'qalyubia'],
  },
  {
    title: 'مصر — الساحل الشمالي والدلتا',
    ids: [
      'alexandria',
      'matrouh',
      'beheira',
      'kafr_el_sheikh',
      'gharbia',
      'zefta',
      'monufia',
      'dakahlia',
      'damietta',
      'sharqia',
    ],
  },
  {
    title: 'مصر — قناة السويس وشبه جزيرة سيناء',
    ids: ['port_said', 'ismailia', 'suez', 'north_sinai', 'south_sinai'],
  },
  {
    title: 'مصر — صعيد مصر والبحر الأحمر والواحات',
    ids: [
      'fayoum',
      'beni_suef',
      'minya',
      'asyut',
      'sohag',
      'qena',
      'luxor',
      'aswan',
      'red_sea',
      'new_valley',
    ],
  },
  {
    title: 'مدن جديدة',
    ids: ['october', 'new_capital', 'tenth_ramadan', 'helwan', 'borg_arab', 'alamein', 'wadi_natrun', 'salloum'],
  },
  {
    title: 'الواحات والجنوب',
    ids: ['siwa', 'bahariya', 'farafra', 'dakhla', 'oweinat', 'toshka', 'abu_simbel', 'kom_ombo'],
  },
  {
    title: 'البحر الأحمر وسيناء',
    ids: ['el_gouna', 'safaga', 'marsa_alam', 'shalateen', 'saint_catherine', 'dahab', 'nuweiba', 'taba'],
  },
];

const FEATURED_LANDMARKS = [
  ...ZEFTA_VILLAGES.map((v) => ({ id: v.id, nameAr: v.nameAr, cityAr: 'مركز زفتى — الغربية', x: v.x, z: v.z, heading: 0 })),
  ...NEW_LANDMARKS.map((m) => ({ id: m.id, nameAr: m.nameAr, cityAr: 'معلم سياحي', x: m.x, z: m.z + m.radius + 8, heading: 0 })),
  ...DUNE_FIELDS.map((f) => ({ id: f.id, nameAr: f.nameAr, cityAr: 'الصحراء الغربية — قيادة على الرمال', ...f.spawn })),
  ...HARAS.map((h) => ({ id: h.id, nameAr: h.nameAr, cityAr: 'حارة شعبية', x: h.x, z: h.z + 66, heading: 0 })),
  {
    id: 'ring_flyover_landmark',
    nameAr: 'كوبري الدائري العُلوي',
    cityAr: 'المحور المرتفع فوق القاهرة والنيل',
    x: 20,
    z: -1371,
    heading: -Math.PI / 2,
  },
  {
    id: 'pyramids_landmark',
    nameAr: 'أهرامات الجيزة وأبو الهول',
    cityAr: 'شارع الهرم — الهضبة السياحية',
    x: -930,
    z: -475,
    heading: 2.04,
  },
  {
    id: 'karnak_landmark',
    nameAr: 'معبد الكرنك وطريق الكباش',
    cityAr: 'الأقصر — الضفة الشرقية',
    x: 320,
    z: 3160,
    heading: -Math.PI / 2,
  },
  {
    id: 'high_dam_landmark',
    nameAr: 'السد العالي وبحيرة ناصر',
    cityAr: 'أسوان — جنوب مصر',
    x: 240,
    z: 4240,
    heading: Math.PI,
  },
];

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
  const [searchQuery, setSearchQuery] = useState('');

  const govMap = useMemo(
    () => new Map<string, GovernorateDef>(EGYPT_GOVERNORATES.map((g) => [g.id, g])),
    []
  );

  if (!open) return null;

  const q = searchQuery.trim().toLowerCase();
  const visibleLandmarks = FEATURED_LANDMARKS.filter((lm) => {
    if (!q) return true;
    return lm.nameAr.toLowerCase().includes(q) || lm.cityAr.toLowerCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خريطة مصر التفاعلية"
    >
      <div className="hud-surface w-full max-w-6xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#ffd24a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                خريطة مصر التفاعلية
              </h2>
              <p className="text-[11px] text-slate-300">
                52 مدينة ومحافظة · قرى زفتى · 10 حارات شعبية · اضغط على أي موقع للانتقال الفوري
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Split: Full Topographic Map + Directory */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-y-auto">
          {/* Interactive High-DPI Topographic Map */}
          <div className="lg:col-span-7 p-4 border-b lg:border-b-0 lg:border-l border-white/10 flex flex-col justify-between gap-3">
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
          </div>

          {/* Searchable Landmarks & Cities Quick-Travel Directory */}
          <div className="lg:col-span-5 p-4 space-y-4 overflow-y-auto max-h-[42vh] lg:max-h-[74vh]">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن محافظة، مدينة، حارة أو معلم..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            {/* Quarters & landmarks */}
            {visibleLandmarks.length > 0 && (
              <div>
                <div className="text-xs font-bold text-[#ffd24a] mb-2 flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5" />
                  <span>الحارات الشعبية والمعالم</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {visibleLandmarks.map((lm) => {
                    const cardTone = 'border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20';
                    const titleTone = 'text-amber-200';
                    return (
                      <button
                        key={lm.id}
                        type="button"
                        onClick={() => {
                          onTeleport(lm.x, lm.z, lm.nameAr, lm.heading);
                          onClose();
                        }}
                        className={`text-right p-2.5 rounded-xl border transition-colors cursor-pointer ${cardTone}`}
                      >
                        <div className={`text-xs font-bold ${titleTone}`}>{lm.nameAr}</div>
                        <div className="text-[10px] text-slate-300 mt-0.5">{lm.cityAr}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Governorates and cities */}
            {REGIONS.map((region) => {
              const filteredIds = region.ids.filter((id) => {
                const gov = govMap.get(id);
                if (!gov) return false;
                if (!q) return true;
                return (
                  gov.nameAr.toLowerCase().includes(q) || gov.cityAr.toLowerCase().includes(q)
                );
              });
              if (filteredIds.length === 0) return null;

              return (
                <div key={region.title}>
                  <div className="text-xs font-bold mb-2 flex items-center gap-1.5 text-[#38bdf8]">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{region.title}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {filteredIds.map((id) => {
                      const gov = govMap.get(id)!;
                      const isActive = currentDistrict.includes(gov.nameAr);
                      return (
                        <button
                          key={gov.id}
                          type="button"
                          onClick={() => {
                            onTeleport(gov.x, gov.z, `${gov.nameAr} (${gov.cityAr})`, 0);
                            onClose();
                          }}
                          className={`text-right p-2 rounded-xl border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#0ea5e9]/25 border-[#38bdf8] text-white'
                              : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.1] text-slate-100'
                          }`}
                        >
                          <div className="text-xs font-bold truncate">{gov.nameAr}</div>
                          <div className="text-[10px] text-slate-300 truncate mt-0.5">
                            {gov.cityAr}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
