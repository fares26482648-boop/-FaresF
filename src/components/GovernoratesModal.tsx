import React, { useMemo, useState } from 'react';
import { Compass, MapPin, Navigation, Search, X } from 'lucide-react';
import { EGYPT_GOVERNORATES, GovernorateDef } from '../game/egyptData';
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

type CountryFilter = 'all' | 'egypt' | 'sudan' | 'libya';

interface RegionGroup {
  title: string;
  country: 'egypt' | 'sudan' | 'libya';
  ids: string[];
}

const REGIONS: RegionGroup[] = [
  // Egypt Regions
  {
    title: 'مصر — القاهرة الكبرى والجيزة',
    country: 'egypt',
    ids: ['cairo', 'giza', 'qalyubia'],
  },
  {
    title: 'مصر — الساحل الشمالي والدلتا',
    country: 'egypt',
    ids: [
      'alexandria',
      'matrouh',
      'beheira',
      'kafr_el_sheikh',
      'gharbia',
      'monufia',
      'dakahlia',
      'damietta',
      'sharqia',
    ],
  },
  {
    title: 'مصر — قناة السويس وشبه جزيرة سيناء',
    country: 'egypt',
    ids: ['port_said', 'ismailia', 'suez', 'north_sinai', 'south_sinai'],
  },
  {
    title: 'مصر — صعيد مصر والبحر الأحمر والواحات',
    country: 'egypt',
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
  // Libya Regions
  {
    title: 'ليبيا — إقليم برقة والجبل الأخضر',
    country: 'libya',
    ids: ['tubruq', 'derna', 'al_bayda', 'benghazi', 'ajdabiya'],
  },
  {
    title: 'ليبيا — إقليم طرابلس وخليج سرت وجبل نفوسة',
    country: 'libya',
    ids: ['sirte', 'misrata', 'khoms', 'tripoli', 'zuwara', 'gharyan', 'nalut'],
  },
  {
    title: 'ليبيا — إقليم فزان والواحات والجنوب الكبير',
    country: 'libya',
    ids: ['sebha', 'ubari', 'kufra'],
  },
  // Sudan Regions
  {
    title: 'السودان — الولاية الشمالية ونهر النيل',
    country: 'sudan',
    ids: ['wadi_halfa', 'dongola', 'merowe_karima', 'atbara'],
  },
  {
    title: 'السودان — شرق السودان وميناء البحر الأحمر',
    country: 'sudan',
    ids: ['port_sudan', 'kassala', 'gedaref'],
  },
  {
    title: 'السودان — العاصمة المثلثة والجزيرة والنيلين',
    country: 'sudan',
    ids: ['khartoum', 'omdurman', 'wad_madani', 'sennar', 'kosti'],
  },
  {
    title: 'السودان — إقليم كردفان ودارفور الكبرى',
    country: 'sudan',
    ids: ['el_obeid', 'kadugli', 'el_fasher', 'nyala', 'el_geneina'],
  },
];

const FEATURED_LANDMARKS = [
  {
    id: 'border_salloum_landmark',
    country: 'libya' as const,
    nameAr: 'معبر السلوم / امساعد المفتوح',
    cityAr: 'الحدود المصرية الليبية المفتوحة — انطلق غرباً',
    x: -4590,
    z: -3460,
    heading: Math.PI / 2,
  },
  {
    id: 'tripoli_landmark',
    country: 'libya' as const,
    nameAr: 'طرابلس — السرايا الحمراء وميدان الشهداء',
    cityAr: 'عروس البحر المتوسط — العاصمة الليبية',
    x: -9980,
    z: -3540,
    heading: Math.PI / 2,
  },
  {
    id: 'leptis_magna_landmark',
    country: 'libya' as const,
    nameAr: 'آثار لبدة الكبرى الرومانية',
    cityAr: 'ليبيا — مدينة الخمس الساحلية التاريخية',
    x: -9480,
    z: -3390,
    heading: -Math.PI / 2,
  },
  {
    id: 'benghazi_landmark',
    country: 'libya' as const,
    nameAr: 'بنغازي — منارة جليانة والكورنيش',
    cityAr: 'ليبيا — عاصمة إقليم برقة',
    x: -6950,
    z: -3280,
    heading: 0,
  },
  {
    id: 'ubari_oasis_landmark',
    country: 'libya' as const,
    nameAr: 'واحة أوباري وبحيرة قبرعون',
    cityAr: 'ليبيا — صحراء فزان والكثبان الذهبية',
    x: -9480,
    z: 1740,
    heading: Math.PI / 2,
  },
  {
    id: 'border_crossing_landmark',
    country: 'sudan' as const,
    nameAr: 'معبر قسطل / وادي حلفا المفتوح',
    cityAr: 'الحدود المصرية السودانية المفتوحة — انطلق جنوباً',
    x: 240,
    z: 4820,
    heading: Math.PI,
  },
  {
    id: 'border_argeen_landmark',
    country: 'sudan' as const,
    nameAr: 'معبر أرقين — شريان الشمال',
    cityAr: 'المنفذ البري الدولي بين مصر والسودان',
    x: -140,
    z: 4820,
    heading: Math.PI,
  },
  {
    id: 'khartoum_landmark',
    country: 'sudan' as const,
    nameAr: 'الخرطوم — المقرن وبرج الفاتح',
    cityAr: 'ملتقى النيل الأبيض والأزرق',
    x: 420,
    z: 8160,
    heading: 0,
  },
  {
    id: 'meroe_pyramids_landmark',
    country: 'sudan' as const,
    nameAr: 'أهرامات مروي البجراوية',
    cityAr: 'السودان — ولاية نهر النيل التاريخية',
    x: 440,
    z: 6840,
    heading: -Math.PI / 2,
  },
  {
    id: 'portsudan_landmark',
    country: 'sudan' as const,
    nameAr: 'ميناء بورتسودان — البحر الأحمر',
    cityAr: 'عروس البحر الأحمر وميناء السودان الدولي',
    x: 3180,
    z: 7220,
    heading: Math.PI / 2,
  },
  {
    id: 'ring_flyover_landmark',
    country: 'egypt' as const,
    nameAr: 'كوبري الدائري العُلوي',
    cityAr: 'المحور المرتفع فوق القاهرة والنيل',
    x: 20,
    z: -1371,
    heading: -Math.PI / 2,
  },
  {
    id: 'pyramids_landmark',
    country: 'egypt' as const,
    nameAr: 'أهرامات الجيزة وأبو الهول',
    cityAr: 'شارع الهرم — الهضبة السياحية',
    x: -930,
    z: -475,
    heading: 2.04,
  },
  {
    id: 'karnak_landmark',
    country: 'egypt' as const,
    nameAr: 'معبد الكرنك وطريق الكباش',
    cityAr: 'الأقصر — الضفة الشرقية',
    x: 320,
    z: 3160,
    heading: -Math.PI / 2,
  },
  {
    id: 'high_dam_landmark',
    country: 'egypt' as const,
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
  const [countryFilter, setCountryFilter] = useState<CountryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const govMap = useMemo(
    () => new Map<string, GovernorateDef>(EGYPT_GOVERNORATES.map((g) => [g.id, g])),
    []
  );

  if (!open) return null;

  const q = searchQuery.trim().toLowerCase();
  const visibleRegions = REGIONS.filter((r) => countryFilter === 'all' || r.country === countryFilter);
  const visibleLandmarks = FEATURED_LANDMARKS.filter((lm) => {
    if (countryFilter !== 'all' && lm.country !== countryFilter) return false;
    if (!q) return true;
    return lm.nameAr.toLowerCase().includes(q) || lm.cityAr.toLowerCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="خريطة العالم التفاعلية — مصر وليبيا والسودان"
    >
      <div className="hud-surface w-full max-w-6xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[#ffd24a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                خريطة العالم التفاعلية — مصر وليبيا والسودان
              </h2>
              <p className="text-[11px] text-slate-300">
                تضاريس ثلاثية الأبعاد مظللة · 59 مدينة ومحافظة · 28 محطة وقود · 26 رادار · اضغط على أي موقع للانتقال الفوري
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-white/15 bg-white/[0.04] p-0.5 text-xs font-bold">
              {[
                { id: 'all', label: 'العالم كله' },
                { id: 'egypt', label: 'مصر' },
                { id: 'libya', label: 'ليبيا' },
                { id: 'sudan', label: 'السودان' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCountryFilter(tab.id as CountryFilter)}
                  className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                    countryFilter === tab.id
                      ? 'bg-[#0ea5e9] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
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
              countryFilter={countryFilter}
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
                placeholder="ابحث عن محافظة، مدينة، معبر أو معلم..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            {/* Landmarks & Open Border Crossings */}
            {visibleLandmarks.length > 0 && (
              <div>
                <div className="text-xs font-bold text-[#ffd24a] mb-2 flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5" />
                  <span>بوابات الحدود المفتوحة والمعالم</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {visibleLandmarks.map((lm) => {
                    const cardTone =
                      lm.country === 'libya'
                        ? 'border-sky-400/40 bg-sky-500/10 hover:bg-sky-500/20'
                        : lm.country === 'sudan'
                        ? 'border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/20'
                        : 'border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20';
                    const titleTone =
                      lm.country === 'libya'
                        ? 'text-sky-200'
                        : lm.country === 'sudan'
                        ? 'text-emerald-200'
                        : 'text-amber-200';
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

            {/* Governorates, Libyan Cities & Sudanese States */}
            {visibleRegions.map((region) => {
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
                  <div
                    className={`text-xs font-bold mb-2 flex items-center gap-1.5 ${
                      region.country === 'sudan'
                        ? 'text-emerald-400'
                        : region.country === 'libya'
                        ? 'text-amber-300'
                        : 'text-[#38bdf8]'
                    }`}
                  >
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
                            const heading =
                              gov.country === 'libya'
                                ? Math.PI / 2
                                : gov.country === 'sudan'
                                ? Math.PI
                                : 0;
                            onTeleport(gov.x, gov.z, `${gov.nameAr} (${gov.cityAr})`, heading);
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
