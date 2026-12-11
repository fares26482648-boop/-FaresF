import React, { useEffect, useState } from 'react';
import { X, Check, Gauge, Zap, Disc, Wrench, Sparkles } from 'lucide-react';
import { applyCarUpgrades, CARS_CATALOG } from '../game/carsCatalog';
import { AeroKit, CarSpec, CarUpgrades, HeadlightTint } from '../game/types';

interface GarageModalProps {
  open: boolean;
  selectedCarId: string;
  selectedColor: string;
  selectedRim: 'silver' | 'black' | 'gold';
  selectedUpgrades: CarUpgrades;
  onSelect: (
    carId: string,
    colorHex: string,
    rimFinish: 'silver' | 'black' | 'gold',
    upgrades: CarUpgrades
  ) => void;
  onClose: () => void;
}

export const GarageModal: React.FC<GarageModalProps> = ({
  open,
  selectedCarId,
  selectedColor,
  selectedRim,
  selectedUpgrades,
  onSelect,
  onClose,
}) => {
  const [previewId, setPreviewId] = useState(selectedCarId);
  const activeSpec: CarSpec = CARS_CATALOG.find((c) => c.id === previewId) || CARS_CATALOG[0];
  const [color, setColor] = useState(
    previewId === selectedCarId ? selectedColor : activeSpec.defaultColor
  );
  const [rim, setRim] = useState<'silver' | 'black' | 'gold'>(selectedRim);
  const [upgrades, setUpgrades] = useState<CarUpgrades>(selectedUpgrades);

  useEffect(() => {
    if (open) {
      setPreviewId(selectedCarId);
      setColor(selectedColor);
      setRim(selectedRim);
      setUpgrades(selectedUpgrades);
    }
  }, [open, selectedCarId, selectedColor, selectedRim, selectedUpgrades]);

  if (!open) return null;

  const tunedSpec = applyCarUpgrades(activeSpec, upgrades);
  const hpBonus = tunedSpec.horsepower - activeSpec.horsepower;
  const speedBonus = tunedSpec.maxSpeedKmh - activeSpec.maxSpeedKmh;

  const handleChooseCar = (car: CarSpec) => {
    setPreviewId(car.id);
    setColor(car.id === selectedCarId ? selectedColor : car.defaultColor);
  };

  const handleDrive = () => {
    onSelect(activeSpec.id, color, rim, upgrades);
    onClose();
  };

  const speedPct = Math.min(100, Math.round((tunedSpec.maxSpeedKmh / 425) * 100));
  const accelPct = Math.min(100, Math.round((tunedSpec.accelRate / 26) * 100));
  const handlingPct = Math.min(100, Math.round((tunedSpec.handling / 1.7) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="مرآب السيارات والتطوير"
    >
      <div className="hud-surface w-full max-w-5xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-xl font-bold text-white">معرض ومركز تطوير السيارات</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              سيارات خارقة ومركبات دفع رباعي للبدو · تطوير المحرك والتعليق والنيترو · إضافات هيكل ثلاثية الأبعاد
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-y-auto">
          {/* Car List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-l border-white/10 p-4 space-y-2 overflow-y-auto max-h-[34vh] lg:max-h-[72vh]">
            {CARS_CATALOG.map((car) => {
              const isSelected = car.id === previewId;
              const isCurrent = car.id === selectedCarId;
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => handleChooseCar(car)}
                  className={`w-full text-right p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#0e324a] border-[#38bdf8] shadow-md'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: car.defaultColor }}
                      />
                      <span className="font-bold text-sm text-white truncate">
                        {car.brand} {car.model}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1 flex items-center gap-2">
                      <span>{car.arLabel}</span>
                      <span>·</span>
                      <span className="font-telemetry text-[#38bdf8]">{car.horsepower} HP</span>
                      {car.isBedouin4x4 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          4×4 بدوية
                        </span>
                      )}
                    </div>
                  </div>
                  {isCurrent && (
                    <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                      مختارة
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Car Specs, Paint & Performance / Aero Tuning */}
          <div className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5 overflow-y-auto max-h-[58vh] lg:max-h-[72vh]">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-[#38bdf8] font-semibold">
                    {activeSpec.brand} · {activeSpec.year} · {activeSpec.category}
                  </div>
                  <h3 className="text-2xl font-black text-white mt-1">{activeSpec.arLabel}</h3>
                  <p className="text-sm text-slate-300 mt-1">{activeSpec.engineLabel}</p>
                </div>
                <div className="text-left font-telemetry">
                  <div className="text-2xl font-bold text-[#ffd24a]">
                    {tunedSpec.horsepower}
                    {hpBonus > 0 && (
                      <span className="text-xs text-emerald-400 mr-1.5">+{hpBonus}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">حصان</div>
                </div>
              </div>

              {/* Performance Metrics */}
              <div className="mt-5 space-y-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 text-[#38bdf8]" /> السرعة القصوى
                    </span>
                    <span className="font-telemetry text-white">
                      {tunedSpec.maxSpeedKmh} KM/H
                      {speedBonus > 0 && (
                        <span className="text-emerald-400 mr-1.5">+{speedBonus}</span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-[#38bdf8] to-[#0284c7] rounded-full transition-all duration-300"
                      style={{ width: `${speedPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#ffd24a]" /> التسارع
                    </span>
                    <span className="font-telemetry text-white">{accelPct}%</span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-[#ffd24a] to-[#f97316] rounded-full transition-all duration-300"
                      style={{ width: `${accelPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <Disc className="w-3.5 h-3.5 text-emerald-400" /> الثبات والفرامل
                    </span>
                    <span className="font-telemetry text-white">{handlingPct}%</span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-emerald-400 to-teal-500 rounded-full transition-all duration-300"
                      style={{ width: `${handlingPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Performance & 3D Aero Upgrade Workshop */}
              <div className="mt-5 p-4 rounded-xl border border-white/10 bg-white/[0.03] space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-[#ffd24a]">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>ورشة التطوير والأداء والهيكل الخارجي</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <div className="text-[11px] text-slate-300 mb-1.5">المحرك والتوربو</div>
                    <div className="grid grid-cols-4 gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setUpgrades((u) => ({ ...u, engineStage: lvl }))}
                          className={`py-1.5 rounded-lg border text-[11px] font-bold font-telemetry cursor-pointer ${
                            upgrades.engineStage === lvl
                              ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {lvl === 0 ? 'STD' : `S${lvl}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-300 mb-1.5">التعليق والمكابح</div>
                    <div className="grid grid-cols-4 gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setUpgrades((u) => ({ ...u, handlingStage: lvl }))}
                          className={`py-1.5 rounded-lg border text-[11px] font-bold font-telemetry cursor-pointer ${
                            upgrades.handlingStage === lvl
                              ? 'border-emerald-400 bg-emerald-950/60 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {lvl === 0 ? 'STD' : `S${lvl}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-300 mb-1.5">منظومة النيترو</div>
                    <div className="grid grid-cols-4 gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setUpgrades((u) => ({ ...u, nitroStage: lvl }))}
                          className={`py-1.5 rounded-lg border text-[11px] font-bold font-telemetry cursor-pointer ${
                            upgrades.nitroStage === lvl
                              ? 'border-amber-400 bg-amber-950/60 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {lvl === 0 ? 'STD' : `N${lvl}`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 3D Aero Body Kit & Headlight Optics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="text-[11px] text-slate-300 mb-1.5">حزمة الهيكل والانسيابية (3D Aero)</div>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { id: 'stock', label: 'أصلي' },
                          { id: 'carbon_track', label: 'كربون تراك' },
                          { id: 'wide_gt', label: 'GT عريض' },
                        ] as { id: AeroKit; label: string }[]
                      ).map((kit) => (
                        <button
                          key={kit.id}
                          type="button"
                          onClick={() => setUpgrades((u) => ({ ...u, aeroKit: kit.id }))}
                          className={`flex-1 py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                            upgrades.aeroKit === kit.id
                              ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {kit.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-300 mb-1.5 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-sky-300" />
                      <span>عدسات وإضاءة المصابيح</span>
                    </div>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { id: 'xenon', label: 'زينون 6000K' },
                          { id: 'ice_blue', label: 'ليزر ثلجي' },
                          { id: 'amber_gt', label: 'كهرماني GT' },
                        ] as { id: HeadlightTint; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setUpgrades((u) => ({ ...u, headlightTint: opt.id }))}
                          className={`flex-1 py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                            upgrades.headlightTint === opt.id
                              ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Paint Customization */}
              <div className="mt-5">
                <div className="text-xs font-semibold text-slate-300 mb-2">لون الهيكل الخارجي</div>
                <div className="flex flex-wrap gap-2">
                  {activeSpec.palette.map((p) => {
                    const active = color.toLowerCase() === p.hex.toLowerCase();
                    return (
                      <button
                        key={p.hex}
                        type="button"
                        onClick={() => setColor(p.hex)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                          active
                            ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                            : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/40 shrink-0"
                          style={{ backgroundColor: p.hex }}
                        />
                        <span className="whitespace-nowrap">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rim Finish */}
              <div className="mt-4">
                <div className="text-xs font-semibold text-slate-300 mb-2">طلاء الجنوط الرياضية</div>
                <div className="flex gap-2">
                  {[
                    { id: 'silver' as const, label: 'فضي معدني' },
                    { id: 'black' as const, label: 'أسود كربوني' },
                    { id: 'gold' as const, label: 'ذهبي رياضي' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setRim(r.id)}
                      className={`px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                        rim === r.id
                          ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Action */}
            <div className="flex items-center justify-between pt-4 border-t border-white/10">
              <div className="text-xs text-slate-400">
                الوزن: <span className="font-telemetry text-slate-200">{tunedSpec.massKg} KG</span>
                {' · '}
                الخط الأحمر: <span className="font-telemetry text-slate-200">{tunedSpec.redlineRpm} RPM</span>
              </div>
              <button
                type="button"
                onClick={handleDrive}
                className="px-6 py-3 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-sm flex items-center gap-2 shadow-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                قيادة هذه السيارة الآن
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
