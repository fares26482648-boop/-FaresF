import React, { useMemo, useState } from 'react';
import { Compass, MapPin, Navigation, Search, X } from 'lucide-react';
import {
  LONDON_DISTRICTS,
  LONDON_OFFSET_X,
  LONDON_OFFSET_Z,
  LondonDistrictDef,
} from '../game/londonData';
import { EGYPT_GOVERNORATES, NEW_LANDMARKS } from '../game/egyptData';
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
  country: 'london' | 'egypt';
  ids: string[];
}

const LONDON_REGIONS: RegionGroup[] = [
  {
    title: 'لندن — وستمنستر وكورنيش التايمز',
    country: 'london',
    ids: ['victoria_embankment', 'westminster_bridge', 'south_bank'],
  },
  {
    title: 'لندن — حي المال وسيتي وكناري وورف',
    country: 'london',
    ids: ['city_of_london', 'canary_wharf_blvd', 'tower_hill_east'],
  },
  {
    title: 'لندن — الويست إند والضفة الجنوبية',
    country: 'london',
    ids: ['piccadilly_soho', 'mayfair_west', 'waterloo_plaza', 'borough_high', 'lambeth_west'],
  },
];

const FEATURED_LANDMARKS = [
  {
    id: 'border_gateway_intl',
    nameAr: 'بوابة العبور الدولية (لندن — مصر)',
    cityAr: 'المعبر المفتوح بين ساحة ووترلو وطريق مصر السريع',
    x: -5760,
    z: -1322,
    heading: -Math.PI / 2,
  },
  {
    id: 'giza_pyramids_landmark',
    nameAr: 'أهرامات الجيزة وأبو الهول',
    cityAr: 'مصر · هضبة الأهرامات التاريخية',
    x: -920,
    z: -510,
    heading: 0.7,
  },
  {
    id: 'cairo_tower_tahrir',
    nameAr: 'القاهرة — وسط البلد وبرج القاهرة',
    cityAr: 'مصر · قلب العاصمة وميدان التحرير',
    x: 160,
    z: -1000,
    heading: 0,
  },
  {
    id: 'alexandria_qaitbay',
    nameAr: 'الإسكندرية — الكورنيش وقلعة قايتباي',
    cityAr: 'مصر · ساحل البحر الأبيض المتوسط',
    x: -1420,
    z: -3580,
    heading: -Math.PI / 2,
  },
  {
    id: 'luxor_karnak',
    nameAr: 'الأقصر — معبد الكرنك',
    cityAr: 'مصر · صعيد مصر وطريق الكباش',
    x: 320,
    z: 3160,
    heading: Math.PI,
  },
  {
    id: 'aswan_high_dam',
    nameAr: 'أسوان — السد العالي وبحيرة ناصر',
    cityAr: 'مصر · أقصى جنوب وادي النيل',
    x: 240,
    z: 4240,
    heading: Math.PI,
  },
  {
    id: 'big_ben_westminster',
    nameAr: 'لندن — ساعة بيغ بن وبرلمان وستمنستر',
    cityAr: 'تقاطع فيكتوريا إمبانكمنت وجسر وستمنستر',
    x: -5 + LONDON_OFFSET_X,
    z: -700 + LONDON_OFFSET_Z,
    heading: 0,
  },
  {
    id: 'westminster_bridge_span',
    nameAr: 'لندن — جسر وستمنستر فوق نهر التايمز',
    cityAr: 'معبر التايمز الرئيسي بين الشمال والجنوب',
    x: -4 + LONDON_OFFSET_X,
    z: -625 + LONDON_OFFSET_Z,
    heading: 0,
  },
  {
    id: 'canary_wharf_towers',
    nameAr: 'لندن — ناطحات سحاب كناري وورف',
    cityAr: 'البوليفارد الشمالي ومخرج المحور إلى مصر',
    x: 110 + LONDON_OFFSET_X,
    z: -960 + LONDON_OFFSET_Z,
    heading: Math.PI / 2,
  },
  {
    id: 'waterloo_plaza_hub',
    nameAr: 'لندن — بوليفارد ساحة ووترلو',
    cityAr: 'نقطة الانطلاق الرئيسية ومخرج طريق مصر الدولي',
    x: -5 + LONDON_OFFSET_X,
    z: 28 + LONDON_OFFSET_Z,
    heading: 0,
  },
  ...NEW_LANDMARKS.map((m) => ({
    id: m.id,
    nameAr: `مصر — ${m.nameAr}`,
    cityAr: 'معلم مصري سياحي بارز',
    x: m.x,
    z: m.z,
    heading: 0,
  })),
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

  const districtMap = useMemo(
    () => new Map<string, LondonDistrictDef>(LONDON_DISTRICTS.map((d) => [d.id, d])),
    []
  );

  if (!open) return null;

  const q = searchQuery.trim().toLowerCase();
  const visibleLandmarks = FEATURED_LANDMARKS.filter((lm) => {
    if (!q) return true;
    return lm.nameAr.toLowerCase().includes(q) || lm.cityAr.toLowerCase().includes(q);
  });

  const visibleEgyptGovs = EGYPT_GOVERNORATES.filter((g) => {
    if (!q) return true;
    return g.nameAr.toLowerCase().includes(q) || g.cityAr.toLowerCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خريطة العالم التفاعلية — لندن ومصر"
    >
      <div className="hud-surface w-full max-w-6xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#ffd24a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                خريطة العالم المفتوح التفاعلية — لندن ومصر
              </h2>
              <p className="text-[11px] text-slate-300">
                أحياء لندن ومعالم مصر الـ 27 متصلة عبر بوابة العبور الدولية · اضغط على أي موقع للانتقال الفوري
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

          {/* Searchable Landmarks, London Districts & Egypt Governorates */}
          <div className="lg:col-span-5 p-4 space-y-4 overflow-y-auto max-h-[42vh] lg:max-h-[74vh]">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن محافظة في مصر أو حي في لندن أو معلم..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            {visibleLandmarks.length > 0 && (
              <div>
                <div className="text-xs font-bold text-[#ffd24a] mb-2 flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5" />
                  <span>المعالم الرئيسية وبوابة العبور الدولية</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {visibleLandmarks.map((lm) => (
                    <button
                      key={lm.id}
                      type="button"
                      onClick={() => {
                        onTeleport(lm.x, lm.z, lm.nameAr, lm.heading);
                        onClose();
                      }}
                      className="text-right p-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-bold text-amber-200">{lm.nameAr}</div>
                      <div className="text-[10px] text-slate-300 mt-0.5">{lm.cityAr}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {visibleEgyptGovs.length > 0 && (
              <div>
                <div className="text-xs font-bold mb-2 flex items-center gap-1.5 text-emerald-300">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>مصر — المحافظات والمدن والمنتجعات ({visibleEgyptGovs.length})</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleEgyptGovs.map((gov) => {
                    const isActive = currentDistrict.includes(gov.cityAr) || currentDistrict.includes(gov.nameAr);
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
                            ? 'bg-emerald-500/25 border-emerald-400 text-white'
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
            )}

            {LONDON_REGIONS.map((region) => {
              const filteredIds = region.ids.filter((id) => {
                const dist = districtMap.get(id);
                if (!dist) return false;
                if (!q) return true;
                return (
                  dist.nameAr.toLowerCase().includes(q) || dist.cityAr.toLowerCase().includes(q)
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
                      const dist = districtMap.get(id)!;
                      const isActive = currentDistrict.includes(dist.nameAr);
                      return (
                        <button
                          key={dist.id}
                          type="button"
                          onClick={() => {
                            onTeleport(dist.x, dist.z, `لندن · ${dist.nameAr} (${dist.cityAr})`, dist.heading);
                            onClose();
                          }}
                          className={`text-right p-2 rounded-xl border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#0ea5e9]/25 border-[#38bdf8] text-white'
                              : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.1] text-slate-100'
                          }`}
                        >
                          <div className="text-xs font-bold truncate">{dist.nameAr}</div>
                          <div className="text-[10px] text-slate-300 truncate mt-0.5">
                            {dist.cityAr}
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
