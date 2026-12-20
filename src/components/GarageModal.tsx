import React, { useEffect, useMemo, useState } from 'react';
import { SHOWROOM_BG, artBackground } from './FullScreenShell';
import { CarThumb } from './CarThumb';
import { X, Check, Gauge, Zap, Disc, Wrench, Sparkles, Lock, ShoppingBag, Wallet } from 'lucide-react';
import { applyCarUpgrades, CARS_CATALOG } from '../game/carsCatalog';
import {
  AERO_KIT_PRICES,
  ENGINE_STAGE_PRICES,
  formatEgp,
  getCarPriceEgp,
  HANDLING_STAGE_PRICES,
  HEADLIGHT_TINT_PRICES,
  NITRO_STAGE_PRICES,
  SPEED_STAGE_PRICES,
  SPEED_STAGE_KMH,
} from '../game/racesAndMissions';
import {
  AeroKit,
  CarSpec,
  CarUpgrades,
  DEFAULT_CAR_UPGRADES,
  HeadlightTint,
  UnderglowColor,
  WindowTint,
  TURBO_TIERS,
} from '../game/types';

export interface CarOwnedUpgrades {
  maxEngineStage: 0 | 1 | 2 | 3;
  maxHandlingStage: 0 | 1 | 2 | 3;
  maxNitroStage: 0 | 1 | 2 | 3;
  maxSpeedStage?: 0 | 1 | 2 | 3 | 4 | 5;
  maxTurboTier?: 0 | 1 | 2 | 3;
  aeroKits: AeroKit[];
  headlightTints: HeadlightTint[];
}

export const DEFAULT_OWNED_UPGRADES: CarOwnedUpgrades = {
  maxEngineStage: 0,
  maxHandlingStage: 0,
  maxNitroStage: 0,
  maxSpeedStage: 0,
  maxTurboTier: 0,
  aeroKits: ['stock'],
  headlightTints: ['xenon'],
};

interface GarageModalProps {
  open: boolean;
  moneyEgp: number;
  egyptianPoundBalance: number;
  ownedCarIds: string[];
  ownedUpgradesByCar: Record<string, CarOwnedUpgrades>;
  equippedUpgradesByCar: Record<string, CarUpgrades>;
  selectedCarId: string;
  selectedColor: string;
  selectedRim: 'silver' | 'black' | 'gold';
  onBuyCar: (carId: string, priceEgp: number) => boolean;
  onBuyUpgrade: (
    carId: string,
    kind: 'engine' | 'handling' | 'nitro' | 'speed' | 'turbo' | 'aero' | 'light',
    value: number | AeroKit | HeadlightTint,
    priceEgp: number
  ) => boolean;
  onSelect: (
    carId: string,
    colorHex: string,
    rimFinish: 'silver' | 'black' | 'gold',
    upgrades: CarUpgrades
  ) => void;
  onPreviewCar?: (
    carId: string,
    colorHex: string,
    rimFinish: 'silver' | 'black' | 'gold'
  ) => void;
  onClose: () => void;
  onOrbitShowroom?: (dyaw: number, dpitch: number) => void;
}

export const GarageModal: React.FC<GarageModalProps> = ({
  open,
  moneyEgp,
  egyptianPoundBalance,
  ownedCarIds,
  ownedUpgradesByCar,
  equippedUpgradesByCar,
  selectedCarId,
  selectedColor,
  selectedRim,
  onBuyCar,
  onBuyUpgrade,
  onSelect,
  onPreviewCar,
  onClose,
  onOrbitShowroom,
}) => {
  const [previewId, setPreviewId] = useState(selectedCarId);
  const [shopMsg, setShopMsg] = useState<string>('');
  const [fullView, setFullView] = useState(false);
  const [storeFilter, setStoreFilter] = useState<'all' | 'shop' | 'owned'>('all');
  const activeSpec: CarSpec = CARS_CATALOG.find((c) => c.id === previewId) || CARS_CATALOG[0];
  const [color, setColor] = useState(
    previewId === selectedCarId ? selectedColor : activeSpec.defaultColor
  );
  const [rim, setRim] = useState<'silver' | 'black' | 'gold'>(selectedRim);

  // Sort catalog: unlocked starter & owned cars first, then by price ascending
  const sortedCatalog = useMemo(() => {
    const filtered =
      storeFilter === 'owned'
        ? CARS_CATALOG.filter((c) => ownedCarIds.includes(c.id))
        : storeFilter === 'shop'
          ? CARS_CATALOG.filter((c) => !ownedCarIds.includes(c.id))
          : CARS_CATALOG;
    return [...filtered].sort((a, b) => {
      const aOwned = ownedCarIds.includes(a.id) ? 0 : 1;
      const bOwned = ownedCarIds.includes(b.id) ? 0 : 1;
      if (aOwned !== bOwned) return aOwned - bOwned;
      return getCarPriceEgp(a.id) - getCarPriceEgp(b.id);
    });
  }, [ownedCarIds, storeFilter]);

  const currentCarUpgrades: CarUpgrades =
    equippedUpgradesByCar[previewId] || { ...DEFAULT_CAR_UPGRADES };
  const ownedUpgrades: CarOwnedUpgrades =
    ownedUpgradesByCar[previewId] || DEFAULT_OWNED_UPGRADES;
  const [upgrades, setUpgrades] = useState<CarUpgrades>(currentCarUpgrades);

  useEffect(() => {
    if (open) {
      setPreviewId(selectedCarId);
      setColor(selectedColor);
      setRim(selectedRim);
      setUpgrades(equippedUpgradesByCar[selectedCarId] || { ...DEFAULT_CAR_UPGRADES });
      setShopMsg('');
    }
  }, [open, selectedCarId, selectedColor, selectedRim, equippedUpgradesByCar]);

  if (!open) return null;

  const isOwned = ownedCarIds.includes(activeSpec.id);
  const carPrice = getCarPriceEgp(activeSpec.id);
  const canAffordCar = moneyEgp >= carPrice;

  const tunedSpec = applyCarUpgrades(activeSpec, isOwned ? upgrades : DEFAULT_CAR_UPGRADES);
  const hpBonus = tunedSpec.horsepower - activeSpec.horsepower;
  const speedBonus = tunedSpec.maxSpeedKmh - activeSpec.maxSpeedKmh;

  const showNotice = (msg: string) => {
    setShopMsg(msg);
    window.setTimeout(() => setShopMsg((prev) => (prev === msg ? '' : prev)), 2500);
  };

  const handleChooseCar = (car: CarSpec) => {
    const nextColor = car.id === selectedCarId ? selectedColor : car.defaultColor;
    setPreviewId(car.id);
    setColor(nextColor);
    setUpgrades(equippedUpgradesByCar[car.id] || { ...DEFAULT_CAR_UPGRADES });
    setShopMsg('');
    onPreviewCar?.(car.id, nextColor, rim);
  };

  const handlePurchaseCar = () => {
    if (isOwned) return;
    if (!canAffordCar) {
      showNotice(`تحتاج ${formatEgp(carPrice - moneyEgp)} إضافية لشراء هذه السيارة`);
      return;
    }
    const ok = onBuyCar(activeSpec.id, carPrice);
    if (ok) {
      showNotice(`🎉 مبروك! تم شراء ${activeSpec.arLabel}`);
    }
  };

  const handleSpeedClick = (lvl: 0 | 1 | 2 | 3 | 4 | 5) => {
    if (!isOwned) {
      showNotice('اشترِ السيارة أولاً لتطويرها');
      return;
    }
    const ownedMax = ownedUpgrades.maxSpeedStage ?? 0;
    if (lvl <= ownedMax) {
      setUpgrades((u) => ({ ...u, speedStage: lvl }));
      return;
    }
    // Packs unlock in order so nobody can skip straight to the top one.
    if (lvl > ownedMax + 1) {
      showNotice(`اشترِ حزمة السرعة ${ownedMax + 1} أولاً`);
      return;
    }
    const price = SPEED_STAGE_PRICES[lvl];
    if (moneyEgp < price) {
      showNotice(`رصيد غير كافٍ — تحتاج ${formatEgp(price - moneyEgp)}`);
      return;
    }
    if (onBuyUpgrade(activeSpec.id, 'speed', lvl, price)) {
      setUpgrades((u) => ({ ...u, speedStage: lvl }));
      showNotice(`✅ تم شراء حزمة السرعة ${lvl} (${formatEgp(price)})`);
    }
  };

  const handleTurboClick = (lvl: 0 | 1 | 2 | 3) => {
    if (!isOwned) {
      showNotice('اشترِ السيارة أولاً لتطويرها');
      return;
    }
    const ownedMax = ownedUpgrades.maxTurboTier ?? 0;
    if (lvl <= ownedMax) {
      setUpgrades((u) => ({ ...u, turboTier: lvl }));
      return;
    }
    const price = TURBO_TIERS[lvl as 1 | 2 | 3].pounds;
    if (egyptianPoundBalance < price) {
      showNotice(`رصيد الجنيه المصري غير كافٍ — تحتاج ${price - egyptianPoundBalance} جنيه إضافية`);
      return;
    }
    if (onBuyUpgrade(activeSpec.id, 'turbo', lvl, price)) {
      setUpgrades((u) => ({ ...u, turboTier: lvl }));
      showNotice(`✅ تم شراء فئة ${TURBO_TIERS[lvl as 1 | 2 | 3].kmh} كم/س (${price} جنيه)`);
    }
  };

  const handleStageClick = (
    kind: 'engine' | 'handling' | 'nitro',
    lvl: 0 | 1 | 2 | 3
  ) => {
    if (!isOwned) {
      showNotice('اشترِ السيارة أولاً لتطويرها');
      return;
    }
    const ownedMax =
      kind === 'engine'
        ? ownedUpgrades.maxEngineStage
        : kind === 'handling'
          ? ownedUpgrades.maxHandlingStage
          : ownedUpgrades.maxNitroStage;
    const priceTable =
      kind === 'engine'
        ? ENGINE_STAGE_PRICES
        : kind === 'handling'
          ? HANDLING_STAGE_PRICES
          : NITRO_STAGE_PRICES;

    if (lvl <= ownedMax) {
      setUpgrades((u) => ({
        ...u,
        ...(kind === 'engine'
          ? { engineStage: lvl }
          : kind === 'handling'
            ? { handlingStage: lvl }
            : { nitroStage: lvl }),
      }));
      return;
    }

    const price = priceTable[lvl];
    if (moneyEgp < price) {
      showNotice(`رصيد غير كافٍ — تحتاج ${formatEgp(price - moneyEgp)}`);
      return;
    }
    const ok = onBuyUpgrade(activeSpec.id, kind, lvl, price);
    if (ok) {
      setUpgrades((u) => ({
        ...u,
        ...(kind === 'engine'
          ? { engineStage: lvl }
          : kind === 'handling'
            ? { handlingStage: lvl }
            : { nitroStage: lvl }),
      }));
      showNotice(`✅ تم شراء التطوير (${formatEgp(price)})`);
    }
  };

  const handleAeroClick = (kit: AeroKit) => {
    if (!isOwned) {
      showNotice('اشترِ السيارة أولاً لتطويرها');
      return;
    }
    if (ownedUpgrades.aeroKits.includes(kit)) {
      setUpgrades((u) => ({ ...u, aeroKit: kit }));
      return;
    }
    const price = AERO_KIT_PRICES[kit];
    if (moneyEgp < price) {
      showNotice(`رصيد غير كافٍ — تحتاج ${formatEgp(price - moneyEgp)}`);
      return;
    }
    if (onBuyUpgrade(activeSpec.id, 'aero', kit, price)) {
      setUpgrades((u) => ({ ...u, aeroKit: kit }));
      showNotice(`✅ تم تركيب الحزمة (${formatEgp(price)})`);
    }
  };

  const handleLightClick = (tint: HeadlightTint) => {
    if (!isOwned) {
      showNotice('اشترِ السيارة أولاً لتطويرها');
      return;
    }
    if (ownedUpgrades.headlightTints.includes(tint)) {
      setUpgrades((u) => ({ ...u, headlightTint: tint }));
      return;
    }
    const price = HEADLIGHT_TINT_PRICES[tint];
    if (moneyEgp < price) {
      showNotice(`رصيد غير كافٍ — تحتاج ${formatEgp(price - moneyEgp)}`);
      return;
    }
    if (onBuyUpgrade(activeSpec.id, 'light', tint, price)) {
      setUpgrades((u) => ({ ...u, headlightTint: tint }));
      showNotice(`✅ تم تركيب الإضاءة (${formatEgp(price)})`);
    }
  };

  const handleDrive = () => {
    if (!isOwned) return;
    onSelect(activeSpec.id, color, rim, upgrades);
    onClose();
  };

  const speedPct = Math.min(100, Math.round((tunedSpec.maxSpeedKmh / 425) * 100));
  const accelPct = Math.min(100, Math.round((tunedSpec.accelRate / 26) * 100));
  const handlingPct = Math.min(100, Math.round((tunedSpec.handling / 1.7) * 100));

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center ${fullView ? 'items-end p-3' : 'items-stretch'}`}
      style={fullView ? undefined : artBackground('pyramids')}
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="متجر ومعرض السيارات"
      onPointerMove={(e) => {
        if (e.buttons === 1 && e.target === e.currentTarget && onOrbitShowroom) {
          onOrbitShowroom(-e.movementX * 0.01, e.movementY * 0.006);
        }
      }}
    >
      {fullView ? (
        <button
          type="button"
          onClick={() => setFullView(false)}
          className="hud-surface absolute bottom-4 left-1/2 -translate-x-1/2 px-6 py-3 rounded-xl border border-sky-400/40 text-white font-bold text-sm cursor-pointer"
        >
          رجوع للمتجر
        </button>
      ) : (
      <div
        className="w-full h-full max-w-5xl mx-auto overflow-hidden flex flex-col bg-[#050d17]/70 backdrop-blur-md sm:border-x border-white/15 shadow-2xl"
      >
        {/* Header with EGP Wallet */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-3.5 sm:py-2.5 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-black text-white flex items-center gap-1.5 truncate">
              <ShoppingBag className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <span>المتجر والتعديلات</span>
            </h2>
            <p className="hidden sm:block text-[10px] text-slate-400">
              افتح السيارات والتعديلات برصيدك
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="px-2 py-1 rounded-lg border border-emerald-400/35 bg-emerald-950/60 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <div className="font-telemetry text-[11px] font-bold text-emerald-300" dir="ltr">
                {formatEgp(moneyEgp)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFullView(true)}
              className="h-7 px-2 rounded-lg border border-sky-400/35 bg-sky-500/20 hover:bg-sky-500/35 text-[10px] font-bold text-white cursor-pointer whitespace-nowrap"
            >
              معاينة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 transition-colors cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {shopMsg && (
          <div className="px-3 py-1.5 bg-[#0e324a] border-b border-sky-400/30 text-[11px] font-bold text-sky-100 text-center">
            {shopMsg}
          </div>
        )}

        {/* Content Split */}
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Store Filter Bar */}
          <div className="shrink-0 px-1.5 py-1 flex items-center gap-1 border-b border-white/10">
            {[
              { id: 'all' as const, label: `الكل (${CARS_CATALOG.length})` },
              {
                id: 'shop' as const,
                label: `للشراء (${CARS_CATALOG.filter((c) => !ownedCarIds.includes(c.id)).length})`,
              },
              { id: 'owned' as const, label: `مملوكة (${ownedCarIds.length})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStoreFilter(item.id)}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  storeFilter === item.id
                    ? 'bg-[#0ea5e9] text-white'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Car List */}
          <div className="shrink-0 border-b border-white/10 p-1 grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 gap-1 overflow-y-auto max-h-[20vh] sm:max-h-[26vh]" style={{ touchAction: 'pan-y' }}>
            {sortedCatalog.map((car, carIdx) => {
              const isSelected = car.id === previewId;
              const isCurrent = car.id === selectedCarId;
              const carOwned = ownedCarIds.includes(car.id);
              const price = getCarPriceEgp(car.id);
              return (
                <button
                  key={car.id}
                  type="button"
                  onClick={() => handleChooseCar(car)}
                  style={{ backgroundImage: SHOWROOM_BG }}
                  className={`relative isolate overflow-hidden min-h-[58px] w-full text-right p-1 rounded-md border transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                    isSelected
                      ? carOwned
                        ? 'bg-[#0e324a] border-[#38bdf8]'
                        : 'bg-[#2a220c] border-[#ffd24a]'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <CarThumb
                    spec={car}
                    colorHex={car.defaultColor}
                    className="absolute left-0 top-0 h-full w-[62%] -z-10"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {!carOwned && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                      <span
                        className="w-2 h-2 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: car.defaultColor }}
                      />
                      <span className="font-bold text-[9px] sm:text-[11px] text-white truncate">
                        {car.arLabel}
                      </span>
                    </div>
                    <div className="text-[8px] text-slate-400 mt-0 font-telemetry truncate">
                      {car.horsepower} HP
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {isCurrent ? (
                      <span className="text-[9px] font-bold text-emerald-400">مختارة ✓</span>
                    ) : carOwned ? (
                      <span className="text-[9px] font-bold text-sky-300">مملوكة</span>
                    ) : (
                      <div
                        className={`font-telemetry text-[9px] font-bold ${
                          moneyEgp >= price ? 'text-[#ffd24a]' : 'text-rose-300'
                        }`}
                        dir="ltr"
                      >
                        {formatEgp(price)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Car Specs, Purchase & Upgrades */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-1.5 sm:p-3 flex flex-col gap-1.5" style={{ WebkitOverflowScrolling: "touch" }}>
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#38bdf8] font-semibold flex items-center gap-1.5 flex-wrap">
                    <span>
                      {activeSpec.brand} · {activeSpec.year} · {activeSpec.category}
                    </span>
                    {!isOwned && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[9px] font-bold inline-flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" /> مقفولة
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-lg font-black text-white mt-0 truncate">{activeSpec.arLabel}</h3>
                  <p className="text-[9px] sm:text-[11px] text-slate-300 truncate">{activeSpec.engineLabel}</p>
                </div>
                <div className="text-left font-telemetry shrink-0">
                  <div className="text-sm sm:text-lg font-bold text-[#ffd24a] leading-tight">
                    {tunedSpec.horsepower}
                    {hpBonus > 0 && (
                      <span className="text-[10px] text-emerald-400 mr-1">+{hpBonus}</span>
                    )}
                  </div>
                  <div className="text-[9px] text-slate-400">حصان</div>
                </div>
              </div>

              {/* Performance Metrics */}
              <div className="mt-1.5 sm:mt-4 space-y-1 sm:space-y-2.5">
                <div>
                  <div className="flex justify-between text-[10px] sm:text-xs mb-0.5">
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
                  <div className="h-1 sm:h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-[#38bdf8] to-[#0284c7] rounded-full transition-all duration-300"
                      style={{ width: `${speedPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[10px] sm:text-xs mb-0.5">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#ffd24a]" /> التسارع
                    </span>
                    <span className="font-telemetry text-white">{accelPct}%</span>
                  </div>
                  <div className="h-1 sm:h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-[#ffd24a] to-[#f97316] rounded-full transition-all duration-300"
                      style={{ width: `${accelPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[10px] sm:text-xs mb-0.5">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <Disc className="w-3.5 h-3.5 text-emerald-400" /> الثبات والفرامل
                    </span>
                    <span className="font-telemetry text-white">{handlingPct}%</span>
                  </div>
                  <div className="h-1 sm:h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-emerald-400 to-teal-500 rounded-full transition-all duration-300"
                      style={{ width: `${handlingPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Performance & 3D Aero Upgrade Workshop (priced in EGP) */}
              <div
                className={`mt-2 sm:mt-5 p-2 sm:p-4 rounded-lg border border-white/10 bg-white/[0.03] space-y-2 sm:space-y-4 ${
                  !isOwned ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold text-[#ffd24a]">
                  <span className="flex items-center gap-2">
                    <Wrench className="w-3.5 h-3.5" />
                    <span>ورشة التعديلات بالرصيد</span>
                  </span>
                  {!isOwned && (
                    <span className="text-[10px] text-slate-300 font-normal">
                      متاحة بعد شراء السيارة
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
                  <div>
                    <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">المحرك والتوربو</div>
                    <div className="grid grid-cols-4 gap-0.5 sm:gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => {
                        const owned = lvl <= ownedUpgrades.maxEngineStage;
                        const active = upgrades.engineStage === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => handleStageClick('engine', lvl)}
                            title={owned ? 'مملوك' : formatEgp(ENGINE_STAGE_PRICES[lvl])}
                            className={`py-1 rounded-md border text-[9px] sm:text-[10px] font-bold font-telemetry cursor-pointer flex flex-col items-center leading-tight ${
                              active
                                ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                : owned
                                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                  : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                            }`}
                          >
                            <span>{lvl === 0 ? 'STD' : `S${lvl}`}</span>
                            {!owned && (
                              <span className="text-[8px] opacity-85">
                                {Math.round(ENGINE_STAGE_PRICES[lvl] / 1000)}K
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">التعليق والمكابح</div>
                    <div className="grid grid-cols-4 gap-0.5 sm:gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => {
                        const owned = lvl <= ownedUpgrades.maxHandlingStage;
                        const active = upgrades.handlingStage === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => handleStageClick('handling', lvl)}
                            title={owned ? 'مملوك' : formatEgp(HANDLING_STAGE_PRICES[lvl])}
                            className={`py-1 rounded-md border text-[9px] sm:text-[10px] font-bold font-telemetry cursor-pointer flex flex-col items-center leading-tight ${
                              active
                                ? 'border-emerald-400 bg-emerald-950/60 text-white'
                                : owned
                                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                  : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                            }`}
                          >
                            <span>{lvl === 0 ? 'STD' : `S${lvl}`}</span>
                            {!owned && (
                              <span className="text-[8px] opacity-85">
                                {Math.round(HANDLING_STAGE_PRICES[lvl] / 1000)}K
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">منظومة النيترو</div>
                    <div className="grid grid-cols-4 gap-0.5 sm:gap-1">
                      {([0, 1, 2, 3] as const).map((lvl) => {
                        const owned = lvl <= ownedUpgrades.maxNitroStage;
                        const active = upgrades.nitroStage === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => handleStageClick('nitro', lvl)}
                            title={owned ? 'مملوك' : formatEgp(NITRO_STAGE_PRICES[lvl])}
                            className={`py-1 rounded-md border text-[9px] sm:text-[10px] font-bold font-telemetry cursor-pointer flex flex-col items-center leading-tight ${
                              active
                                ? 'border-amber-400 bg-amber-950/60 text-white'
                                : owned
                                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                  : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                            }`}
                          >
                            <span>{lvl === 0 ? 'STD' : `N${lvl}`}</span>
                            {!owned && (
                              <span className="text-[8px] opacity-85">
                                {Math.round(NITRO_STAGE_PRICES[lvl] / 1000)}K
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">
                    حزم زيادة السرعة القصوى <span className="text-slate-400">(كل حزمة +{SPEED_STAGE_KMH} كم/س، تُشترى بالعملات)</span>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {([0, 1, 2, 3, 4, 5] as const).map((lvl) => {
                      const owned = lvl <= (ownedUpgrades.maxSpeedStage ?? 0);
                      const active = (upgrades.speedStage ?? 0) === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => handleSpeedClick(lvl)}
                          title={owned ? 'مملوك' : formatEgp(SPEED_STAGE_PRICES[lvl])}
                          className={`py-1 rounded-md border text-[9px] sm:text-[10px] font-bold font-telemetry cursor-pointer flex flex-col items-center leading-tight ${
                            active
                              ? 'border-fuchsia-400 bg-fuchsia-950/60 text-white'
                              : owned
                                ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                          }`}
                        >
                          <span>{lvl === 0 ? 'STD' : `+${lvl * SPEED_STAGE_KMH}`}</span>
                          {!owned && (
                            <span className="text-[8px] opacity-85">
                              🔒 {Math.round(SPEED_STAGE_PRICES[lvl] / 1000)}K
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">
                    فئات السرعة القصوى <span className="text-slate-400">(تُشترى بالجنيه المصري ومتاحة لكل اللاعبين)</span>
                  </div>
                  <div className="grid grid-cols-4 gap-0.5 sm:gap-1">
                    {([0, 1, 2, 3] as const).map((lvl) => {
                      const owned = lvl <= (ownedUpgrades.maxTurboTier ?? 0);
                      const active = (upgrades.turboTier ?? 0) === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => handleTurboClick(lvl)}
                          className={`py-1 rounded-md border text-[9px] sm:text-[10px] font-bold font-telemetry cursor-pointer flex flex-col items-center leading-tight ${
                            active
                              ? 'border-emerald-400 bg-emerald-950/60 text-white'
                              : owned
                                ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                          }`}
                        >
                          <span>{lvl === 0 ? 'STD' : TURBO_TIERS[lvl as 1 | 2 | 3].kmh}</span>
                          {!owned && lvl > 0 && (
                            <span className="text-[8px] opacity-85">🔒 {TURBO_TIERS[lvl as 1 | 2 | 3].pounds} جنيه</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3D Aero Body Kit & Headlight Optics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1">حزمة الهيكل (3D Aero)</div>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { id: 'stock', label: 'أصلي' },
                          { id: 'carbon_track', label: 'كربون' },
                          { id: 'wide_gt', label: 'GT عريض' },
                        ] as { id: AeroKit; label: string }[]
                      ).map((kit) => {
                        const owned = ownedUpgrades.aeroKits.includes(kit.id);
                        return (
                          <button
                            key={kit.id}
                            type="button"
                            onClick={() => handleAeroClick(kit.id)}
                            className={`flex-1 py-1.5 px-2 rounded-lg border text-[10px] font-semibold cursor-pointer whitespace-nowrap flex flex-col items-center leading-tight ${
                              upgrades.aeroKit === kit.id
                                ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                : owned
                                  ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                  : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                            }`}
                          >
                            <span>{kit.label}</span>
                            {!owned && (
                              <span className="text-[8px] opacity-85 font-telemetry">
                                {Math.round(AERO_KIT_PRICES[kit.id] / 1000)}K
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9px] sm:text-[11px] text-slate-300 mb-1 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-sky-300" />
                      <span>عدسات وإضاءة المصابيح</span>
                    </div>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { id: 'xenon', label: 'زينون' },
                          { id: 'ice_blue', label: 'ليزر ثلجي' },
                          { id: 'amber_gt', label: 'كهرماني' },
                        ] as { id: HeadlightTint; label: string }[]
                      ).map((opt) => {
                        const owned = ownedUpgrades.headlightTints.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleLightClick(opt.id)}
                            className={`flex-1 py-1.5 px-2 rounded-lg border text-[10px] font-semibold cursor-pointer whitespace-nowrap flex flex-col items-center leading-tight ${
                              upgrades.headlightTint === opt.id
                                ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                : owned
                                  ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                                  : 'border-amber-400/30 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {!owned && (
                              <span className="text-[8px] opacity-85 font-telemetry">
                                {Math.round(HEADLIGHT_TINT_PRICES[opt.id] / 1000)}K
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Free Paint & Rim Customization */}
              {isOwned && (
                <>
                  <div className="mt-4">
                    <div className="text-xs font-semibold text-slate-300 mb-2">لون الهيكل الخارجي (مجاني)</div>
                    <div className="flex flex-wrap gap-2">
                      {activeSpec.palette.map((p) => {
                        const active = color.toLowerCase() === p.hex.toLowerCase();
                        return (
                          <button
                            key={p.hex}
                            type="button"
                            onClick={() => {
                              setColor(p.hex);
                              onPreviewCar?.(activeSpec.id, p.hex, rim);
                            }}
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

                  <div className="mt-3">
                    <div className="text-xs font-semibold text-slate-300 mb-2">طلاء الجنوط (مجاني)</div>
                    <div className="flex gap-2">
                      {[
                        { id: 'silver' as const, label: 'فضي معدني' },
                        { id: 'black' as const, label: 'أسود كربوني' },
                        { id: 'gold' as const, label: 'ذهبي رياضي' },
                      ].map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setRim(r.id);
                            onPreviewCar?.(activeSpec.id, color, r.id);
                          }}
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

                  {/* Visual Tuning: Underglow Neon, Window Tint, Brake Calipers & Custom Plate */}
                  <div className="mt-4 pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-300 mb-1.5">إضاءة نيون أسفل السيارة (مجاني)</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'بدون', hex: '#334155' },
                            { id: 'cyan', label: 'سماوي', hex: '#22d8ff' },
                            { id: 'red', label: 'أحمر', hex: '#ff2244' },
                            { id: 'gold', label: 'ذهبي', hex: '#ffb822' },
                            { id: 'purple', label: 'بنفسجي', hex: '#b444ff' },
                            { id: 'green', label: 'أخضر', hex: '#18f078' },
                          ] as { id: UnderglowColor; label: string; hex: string }[]
                        ).map((ug) => {
                          const active = (upgrades.underglowColor || 'none') === ug.id;
                          return (
                            <button
                              key={ug.id}
                              type="button"
                              onClick={() => setUpgrades((u) => ({ ...u, underglowColor: ug.id }))}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                                active
                                  ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              <span
                                className="w-2 h-2 rounded-full border border-white/40"
                                style={{ backgroundColor: ug.hex }}
                              />
                              <span>{ug.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-300 mb-1.5">تظليل الزجاج (مجاني)</div>
                      <div className="flex gap-1.5">
                        {(
                          [
                            { id: 'clear', label: 'شفاف' },
                            { id: 'smoke', label: 'فاميه وسط' },
                            { id: 'limo', label: 'بلاك كامل' },
                          ] as { id: WindowTint; label: string }[]
                        ).map((wt) => {
                          const active = (upgrades.windowTint || 'smoke') === wt.id;
                          return (
                            <button
                              key={wt.id}
                              type="button"
                              onClick={() => setUpgrades((u) => ({ ...u, windowTint: wt.id }))}
                              className={`flex-1 py-1.5 px-2 rounded-lg border text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              {wt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-300 mb-1.5">لون كليبرات الفرامل</div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { hex: '', label: 'الوكالة' },
                          { hex: '#ef4444', label: 'أحمر' },
                          { hex: '#facc15', label: 'أصفر' },
                          { hex: '#38bdf8', label: 'أزرق' },
                          { hex: '#10b981', label: 'أخضر' },
                          { hex: '#f97316', label: 'برتقالي' },
                        ].map((cal) => {
                          const active = (upgrades.caliperColor || '') === cal.hex;
                          return (
                            <button
                              key={cal.label}
                              type="button"
                              onClick={() => setUpgrades((u) => ({ ...u, caliperColor: cal.hex }))}
                              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                                active
                                  ? 'border-[#38bdf8] bg-[#0e324a] text-white'
                                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              {cal.hex && (
                                <span
                                  className="w-2 h-2 rounded-full border border-white/40"
                                  style={{ backgroundColor: cal.hex }}
                                />
                              )}
                              <span>{cal.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-300 mb-1.5">اللوحة المخصصة</div>
                      <input
                        type="text"
                        maxLength={10}
                        dir="ltr"
                        value={upgrades.customPlate ?? 'FARES 01'}
                        onChange={(e) =>
                          setUpgrades((u) => ({
                            ...u,
                            customPlate: e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 10),
                          }))
                        }
                        placeholder="FARES 01"
                        className="w-full px-3 py-1.5 rounded-lg border border-sky-400/35 bg-black/40 text-white font-telemetry text-xs font-bold tracking-wider uppercase focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Footer Action: BUY or DRIVE */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
              <div className="text-[10px] text-slate-400">
                <span className="font-telemetry text-slate-200">{tunedSpec.massKg} KG</span>
                {' · '}
                <span className="font-telemetry text-slate-200">{tunedSpec.redlineRpm} RPM</span>
              </div>

              {isOwned ? (
                <button
                  type="button"
                  onClick={handleDrive}
                  className="px-4 py-2 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-xs flex items-center gap-1.5 shadow-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  قيادة السيارة
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePurchaseCar}
                  className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-lg transition-colors cursor-pointer whitespace-nowrap ${
                    canAffordCar
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-white/10 text-rose-300 border border-rose-400/30 hover:bg-white/15'
                  }`}
                >
                  {canAffordCar ? (
                    <ShoppingBag className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {canAffordCar
                      ? `شراء بـ ${formatEgp(carPrice)}`
                      : `ينقصك ${formatEgp(carPrice - moneyEgp)}`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
