import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Camera,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUp,
  Octagon,
  Wind,
  Zap,
  Clock,
  Compass,
  Gauge,
  Gift,
  Image as ImageIcon,
  Lightbulb,
  LightbulbOff,
  Megaphone,
  MoreHorizontal,
  Move,
  Music,
  Navigation2,
  RotateCcw,
  Settings,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  Wallet,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatEgp } from '../game/racesAndMissions';
import {
  ButtonOffset,
  ControlInputs,
  ControlSettings,
  DEFAULT_CONTROL_SETTINGS,
  HudState,
  MissionResultSummary,
  PhotoFilterId,
  RaceResultSummary,
  SteeringUiMode,
} from '../game/types';

type LayoutGroupKey = 'steer' | 'pedals' | 'actions';

interface HudOverlayProps {
  hud: HudState;
  moneyEgp: number;
  egyptianPoundBalance: number;
  carLabel: string;
  steeringUi: SteeringUiMode;
  controlSettings: ControlSettings;
  layoutEditMode: boolean;
  raceResult: RaceResultSummary | null;
  missionResult: MissionResultSummary | null;
  onControlSettingsChange: (next: ControlSettings) => void;
  onExitLayoutEdit: () => void;
  onInput: (partial: Partial<ControlInputs>) => void;
  onStartRace: () => void;
  onOpenRaces: (tab?: 'races' | 'missions') => void;
  onCancelMission: () => void;
  onDismissRaceResult: () => void;
  onDismissMissionResult: () => void;
  onReplayRace: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onToggleHeadlights: () => void;
  onOpenGarage: () => void;
  onOpenMaps: () => void;
  onOpenSettings: () => void;
  onEmergencyRefuel?: () => void;
  onToggleCruise: () => void;
  onCycleRadio?: () => void;
  onCustomRadioFile?: (file: File | null) => void;
  activeRoomPotEgp?: number;
  onHorn?: () => void;
  dailyClaimable?: boolean;
  dailyStreak?: number;
  onClaimDailyReward?: () => void;
  onTogglePhotoMode?: () => void;
  onPhotoFilterChange?: (filter: PhotoFilterId) => void;
  onPhotoOrbit?: (dyaw: number, dpitch: number, ddist?: number) => void;
  onPhotoCapture?: () => void;
  minimapRef: React.RefObject<HTMLCanvasElement | null>;
}

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 م';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} كم`;
  return `${Math.round(meters)} م`;
}

function formatTimerSec(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  moneyEgp,
  egyptianPoundBalance,
  carLabel,
  steeringUi,
  controlSettings,
  layoutEditMode,
  raceResult,
  missionResult,
  onControlSettingsChange,
  onExitLayoutEdit,
  onInput,
  onStartRace,
  onOpenRaces,
  onCancelMission,
  onDismissRaceResult,
  onDismissMissionResult,
  onReplayRace,
  onCycleCamera,
  onToggleMute,
  onToggleHeadlights,
  onOpenGarage,
  onOpenMaps,
  onOpenSettings,
  onEmergencyRefuel,
  onToggleCruise,
  onCycleRadio,
  onCustomRadioFile,
  activeRoomPotEgp = 0,
  onHorn,
  dailyClaimable,
  dailyStreak,
  onClaimDailyReward,
  onTogglePhotoMode,
  onPhotoFilterChange,
  onPhotoOrbit,
  onPhotoCapture,
  minimapRef,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [wheelRot, setWheelRot] = useState(0);
  const [wheelDragging, setWheelDragging] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const draggingRef = useRef(false);
  const photoDragRef = useRef<{ x: number; y: number } | null>(null);

  const layoutDragRef = useRef<{
    group: LayoutGroupKey;
    startX: number;
    startY: number;
    orig: ButtonOffset;
  } | null>(null);

  // A rival offers a race 22s into free roam, then again every 95s if refused
  const [challenger, setChallenger] = useState<string | null>(null);
  const busy = hud.raceStatus !== 'free' || Boolean(hud.activeMission) || layoutEditMode;
  useEffect(() => {
    setChallenger(null);
    if (busy) return;
    const names = ['كابتن حسن', 'ميدو السريع', 'سارة تيربو', 'عمر الصحراوي'];
    const offer = () => setChallenger(names[Math.floor(Math.random() * names.length)]);
    const first = window.setTimeout(offer, 22000);
    const repeat = window.setInterval(offer, 95000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [busy]);

  const updateWheelPointer = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const ang =
      (Math.atan2(clientX - (r.left + r.width / 2), -(clientY - (r.top + r.height / 2))) * 180) /
      Math.PI;
    const deadzone = Math.abs(ang) < 4 ? 0 : ang;
    const clamped = Math.max(-110, Math.min(110, deadzone));
    setWheelRot(clamped);
    onInput({ wheelAngle: clamped });
  };

  const bindBtn = (key: 'gas' | 'brake' | 'left' | 'right' | 'hb' | 'nitro') => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (layoutEditMode) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events without active pointerId
      }
      onInput({ [key]: true });
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      if (layoutEditMode) return;
      e.preventDefault();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release failures
      }
      onInput({ [key]: false });
    },
    onPointerCancel: () => onInput({ [key]: false }),
    onLostPointerCapture: () => onInput({ [key]: false }),
  });

  const bindLayoutDrag = (group: LayoutGroupKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!layoutEditMode) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      layoutDragRef.current = {
        group,
        startX: e.clientX,
        startY: e.clientY,
        orig: { ...controlSettings.offsets[group] },
      };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = layoutDragRef.current;
      if (!layoutEditMode || !drag || drag.group !== group) return;
      e.preventDefault();
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const nx = Math.max(-360, Math.min(360, Math.round(drag.orig.x + dx)));
      const ny = Math.max(-300, Math.min(120, Math.round(drag.orig.y + dy)));
      onControlSettingsChange({
        ...controlSettings,
        offsets: {
          ...controlSettings.offsets,
          [group]: { x: nx, y: ny },
        },
      });
    },
    onPointerUp: () => {
      if (layoutDragRef.current?.group === group) layoutDragRef.current = null;
    },
    onPointerCancel: () => {
      if (layoutDragRef.current?.group === group) layoutDragRef.current = null;
    },
  });

  const rpmPct = Math.min(100, Math.max(0, (hud.rpm / hud.redlineRpm) * 100));
  const btnScale = controlSettings.buttonScale;
  const steerOffset = controlSettings.offsets.steer;
  const pedalsOffset = controlSettings.offsets.pedals;
  const actionsOffset = controlSettings.offsets.actions;

  const showRaceArrow =
    hud.raceStatus === 'go' && hud.raceTargetX !== null && hud.raceTargetZ !== null && !hud.activeMission;
  const arrowDeg = ((hud.raceTargetBearingRelRad * 180) / Math.PI) * -1;
  const missionArrowDeg = hud.activeMission
    ? ((hud.activeMission.bearingRelRad * 180) / Math.PI) * -1
    : 0;

  return (
    <div className="fixed inset-0 pointer-events-none z-20 overflow-hidden" dir="rtl">
      {/* Layout Edit Mode Banner */}
      {layoutEditMode && (
        <div className="pointer-events-auto fixed top-3 left-1/2 -translate-x-1/2 z-40 hud-surface rounded-2xl px-4 py-3 border border-sky-400 shadow-2xl flex flex-wrap items-center justify-center gap-3 max-w-[95vw]">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Move className="w-4 h-4 text-sky-300" />
            <span>اسحب مجموعات الأزرار لأي مكان مريح على الشاشة</span>
          </div>
          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-200">
            <span>الحجم</span>
            <input
              type="range"
              min={0.85}
              max={1.45}
              step={0.05}
              value={btnScale}
              onChange={(e) =>
                onControlSettingsChange({
                  ...controlSettings,
                  buttonScale: parseFloat(e.target.value),
                })
              }
              className="w-24 accent-sky-400 cursor-pointer"
            />
            <span className="font-telemetry text-sky-300 w-9 text-center" dir="ltr">
              {Math.round(btnScale * 100)}%
            </span>
          </label>
          <button
            type="button"
            onClick={() =>
              onControlSettingsChange({
                ...controlSettings,
                offsets: {
                  steer: { ...DEFAULT_CONTROL_SETTINGS.offsets.steer },
                  pedals: { ...DEFAULT_CONTROL_SETTINGS.offsets.pedals },
                  actions: { ...DEFAULT_CONTROL_SETTINGS.offsets.actions },
                },
              })
            }
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-100 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة ضبط</span>
          </button>
          <button
            type="button"
            onClick={onExitLayoutEdit}
            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>حفظ المكان</span>
          </button>
        </div>
      )}

      {/* Top Right: Brand, EGP Balance & Telemetry */}
      <div className="hud-top-right absolute top-2 right-2 md:top-3.5 md:right-3.5 flex flex-col items-end gap-1 md:gap-2">
        <div className="hidden md:flex items-center gap-2 text-base font-black tracking-wide text-[#48dcff] drop-shadow-[0_2px_10px_rgba(0,175,255,0.45)]">
          <span>FARES RACING</span>
          <span className="text-white/80 font-bold text-xs">/ CITY LIFE</span>
        </div>

        {/* EGP Wallet & Driver Level Badge */}
        <div className="hidden items-center gap-1 md:gap-1.5">
          {typeof hud.driverLevel === 'number' && (
            <div className="hud-surface rounded-lg md:rounded-xl px-1.5 py-0.5 md:px-2.5 md:py-1.5 border border-amber-400/35 text-[9px] md:text-[10px] font-bold text-amber-200 flex items-center gap-1 md:gap-1.5 whitespace-nowrap">
              <span className="font-telemetry text-amber-300">LV.{hud.driverLevel}</span>
              <span className="hidden md:inline text-slate-300">{hud.driverTitleAr}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onOpenGarage}
            className="pointer-events-auto hud-surface hover:bg-[#0e354f] rounded-lg md:rounded-xl px-2 py-0.5 md:px-3 md:py-1.5 border border-emerald-400/40 flex items-center gap-1 md:gap-2 cursor-pointer transition-colors"
            title="رصيدك الحالي — اضغط لفتح متجر السيارات"
          >
            <Wallet className="w-3 h-3 md:w-4 md:h-4 text-emerald-400" />
            <span className="font-telemetry text-[11px] md:text-sm font-extrabold text-emerald-300">
              {formatEgp(moneyEgp)}
            </span>
          </button>
          <div className="hud-surface rounded-lg md:rounded-xl px-1.5 py-0.5 md:px-2.5 md:py-1.5 border border-emerald-400/35 text-[9px] md:text-[10px] font-bold text-emerald-200 whitespace-nowrap">
            جنيه مصري: {Math.round(egyptianPoundBalance).toLocaleString('en-US')}
          </div>
        </div>

        {/* Live Drift Combo Score Popup */}
        {typeof hud.driftScore === 'number' && hud.driftScore > 25 && (
          <div className="hud-surface rounded-xl px-2.5 py-1 md:px-3 md:py-1.5 border border-orange-400/60 flex items-center gap-1.5 md:gap-2 shadow-lg">
            <span className="text-[9px] md:text-[10px] font-bold text-orange-300">دريفت</span>
            <span className="font-telemetry text-sm md:text-base font-black text-white">{hud.driftScore}</span>
            {(hud.driftMultiplier ?? 1) > 1 && (
              <span className="font-telemetry text-[10px] md:text-xs font-black text-amber-300">×{hud.driftMultiplier}</span>
            )}
          </div>
        )}

        <div className="hud-surface rounded-xl md:rounded-2xl px-2.5 py-1.5 md:px-4 md:py-3 min-w-[120px] md:min-w-[196px]">
          <div className="flex items-baseline justify-between gap-2 md:gap-3">
            <span className="hidden md:inline text-[11px] font-semibold text-slate-200 truncate max-w-[108px]">{carLabel}</span>
            <div className="font-telemetry text-xl md:text-[32px] font-bold text-white leading-none" dir="ltr">
              {String(hud.speedKmh).padStart(3, '0')}
              <span className="text-[9px] md:text-[10px] text-sky-300/90 mr-1 font-normal">KM/H</span>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] md:text-xs mt-1 md:mt-2 text-slate-200 gap-2">
            <span>
              غ: <b className="font-telemetry text-white">{hud.gear}</b>
            </span>
            <span>
              <b className="text-[#ffd24a]">{hud.placeText}</b>
            </span>
          </div>

          {/* RPM Bar */}
          <div className="h-1 md:h-1.5 bg-white/15 rounded-full mt-1 md:mt-2 overflow-hidden" dir="ltr">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${rpmPct}%`,
                background: 'linear-gradient(90deg, #38bdf8, #facc15, #ef4444)',
              }}
            />
          </div>

          {/* Nitro Bar */}
          <div className="h-1 md:h-1.5 bg-white/15 rounded-full mt-1 md:mt-1.5 overflow-hidden" dir="ltr">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${hud.nitro}%`,
                background: 'linear-gradient(90deg, #2563eb, #38bdf8)',
              }}
            />
          </div>

          {/* Car Health & Dust Mini Status (hidden on small screens unless critical damage) */}
          <div className={`${(hud.carHealth ?? 100) < 45 ? 'flex' : 'hidden md:flex'} items-center justify-between text-[9px] font-semibold mt-1 md:mt-1.5 gap-2`}>
            <div className="flex items-center gap-1 flex-1">
              <span className={(hud.carHealth ?? 100) < 45 ? 'text-rose-400' : 'text-emerald-300'}>
                الهيكل {hud.carHealth ?? 100}%
              </span>
            </div>
            {(hud.carDust ?? 0) > 12 && (
              <span className="hidden md:inline text-amber-300">غبار {hud.carDust}%</span>
            )}
          </div>

          {/* Speed & Warning Indicator Lights Strip (desktop & wide tablets only) */}
          <div className="hud-telemetry-extra hidden md:block mt-2 rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5">
            <div className="flex items-center justify-between text-[9px] font-bold mb-1">
              <span className="text-sky-300/90">لمبات السرعة والتنبيهات</span>
              <span
                className={`font-telemetry ${hud.overspeedAlert ? 'text-rose-400' : 'text-slate-300'}`}
                dir="ltr"
              >
                {hud.overspeedAlert ? 'MAX!' : `${hud.speedLimitKmh} KM/H`}
              </span>
            </div>

            <div className="grid grid-cols-8 gap-1 mb-1.5" dir="ltr">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => {
                const threshold = (idx + 1) * 12;
                const lit = rpmPct >= threshold || hud.speedKmh >= (idx + 1) * 32;
                const colorClass =
                  idx < 3
                    ? lit
                      ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                      : 'bg-white/10'
                    : idx < 6
                    ? lit
                      ? 'bg-amber-400 shadow-[0_0_6px_#fbbf24]'
                      : 'bg-white/10'
                    : lit
                    ? 'bg-rose-500 shadow-[0_0_7px_#f43f5e]'
                    : 'bg-white/10';
                return <div key={idx} className={`h-1.5 rounded-sm transition-colors duration-75 ${colorClass}`} />;
              })}
            </div>

            <div className="grid grid-cols-6 gap-1 text-[8px] font-bold font-telemetry text-center" dir="ltr">
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  rpmPct >= 86
                    ? 'border-rose-400 bg-rose-500/25 text-rose-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                SHIFT
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.absActive || hud.isDrifting
                    ? 'border-amber-400 bg-amber-500/25 text-amber-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                ABS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.isNitroActive
                    ? 'border-sky-400 bg-sky-500/25 text-sky-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                NOS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.cruiseActive
                    ? 'border-cyan-400 bg-cyan-500/25 text-cyan-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                CRS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.overspeedAlert || hud.wantedLevel > 0
                    ? 'border-red-400 bg-red-500/25 text-red-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                RDR
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.lightsOn
                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
              >
                LAMP
              </div>
            </div>
          </div>

          {/* Fuel Gauge Bar */}
          <div className="mt-1 md:mt-2">
            <div className="flex items-center justify-between text-[9px] md:text-[10px] font-bold mb-0.5">
              <span className={hud.fuel <= 18 ? 'text-rose-400' : 'text-emerald-300'}>
                ⛽ البنزين
              </span>
              <span className="font-telemetry text-slate-200" dir="ltr">
                {Math.round(hud.fuel)}%
              </span>
            </div>
            <div className="h-1 md:h-1.5 bg-white/15 rounded-full overflow-hidden" dir="ltr">
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${Math.max(0, Math.min(100, hud.fuel))}%`,
                  background:
                    hud.fuel <= 18
                      ? 'linear-gradient(90deg, #dc2626, #f97316)'
                      : hud.fuel <= 35
                      ? 'linear-gradient(90deg, #f59e0b, #eab308)'
                      : 'linear-gradient(90deg, #059669, #34d399)',
                }}
              />
            </div>
            {hud.fuel <= 0.5 && onEmergencyRefuel && (
              <button
                type="button"
                onClick={onEmergencyRefuel}
                className="pointer-events-auto mt-1.5 md:mt-2 w-full py-1 md:py-1.5 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] md:text-[11px] font-bold cursor-pointer transition-colors"
              >
                ⛽ تعبئة وقود طارئة
              </button>
            )}
          </div>

          {hud.timerText && (
            <div className="font-telemetry text-[11px] md:text-xs text-[#ffd24a] font-bold mt-1 md:mt-1.5 text-left" dir="ltr">
              {hud.timerText}
            </div>
          )}
        </div>
      </div>      {/* Top Left: Utility Buttons + District + Minimap */}
      <div
        className="hud-top-left absolute top-2 left-2 md:top-3.5 md:left-3.5 flex flex-col items-start gap-1 md:gap-2 max-w-[calc(100vw-138px)] md:max-w-none"
        dir="ltr"
      >
        <div className="pointer-events-auto relative flex flex-nowrap md:flex-wrap items-center gap-1 md:gap-1.5" dir="rtl">
          <button
            type="button"
            onClick={onOpenGarage}
            className="hidden md:flex hud-surface hover:bg-[#0e354f] text-white px-2 md:px-3 py-1 md:py-2 rounded-lg md:rounded-xl text-[10px] md:text-xs font-bold items-center gap-1 md:gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Car className="w-3 h-3 md:w-4 md:h-4 text-[#38bdf8]" />
            <span>المتجر</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenRaces('races')}
            className="hidden md:flex hud-surface hover:bg-[#0e354f] border border-amber-400/50 text-white px-2 md:px-3 py-1 md:py-2 rounded-lg md:rounded-xl text-[10px] md:text-xs font-bold items-center gap-1 md:gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Trophy className="w-3 h-3 md:w-4 md:h-4 text-[#ffd24a]" />
            <span>سباقات ومهمات</span>
          </button>
          <button
            type="button"
            onClick={onCycleCamera}
            className="hidden md:flex hud-surface hover:bg-[#0e354f] text-white px-2 md:px-3 py-1 md:py-2 rounded-lg md:rounded-xl text-[10px] md:text-xs font-bold items-center gap-1 md:gap-1.5 cursor-pointer whitespace-nowrap"
            title={hud.cameraLabel}
          >
            <Camera className="w-3 h-3 md:w-4 md:h-4 text-emerald-400" />
            <span>{hud.cameraLabel}</span>
          </button>

          {/* Compact Phone Overflow Toggle (keeps top bar to 1 slim row on phones) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="flex md:hidden relative hud-surface hover:bg-[#0e354f] text-white px-2.5 py-1.5 rounded-lg text-[11px] font-bold items-center gap-1 cursor-pointer whitespace-nowrap"
            aria-label="فتح القائمة والأدوات"
            aria-expanded={mobileMenuOpen}
          >
            <MoreHorizontal className="w-3.5 h-3.5 text-sky-300" />
            <span>القائمة</span>
            {dailyClaimable && (
              <span className="w-2 h-2 rounded-full bg-amber-400" />
            )}
          </button>

          {/* Always-accessible race map selector (Mobile & Desktop) */}
          <button
            type="button"
            onClick={onOpenMaps}
            className="flex hud-surface hover:bg-[#0e354f] border border-emerald-400/55 text-white px-2.5 md:px-3 py-1.5 md:py-2 rounded-lg md:rounded-xl text-[11px] md:text-xs font-bold items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5 md:w-4 md:h-4 text-emerald-400" />
            <span>الخرائط</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hidden md:flex hud-surface hover:bg-[#0e354f] text-white px-3 py-2 rounded-xl text-xs font-bold items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-4 h-4 text-[#ffd24a]" />
            <span>الإعدادات</span>
          </button>
          <button
            type="button"
            onClick={onToggleHeadlights}
            className={`hidden md:flex hud-surface hover:bg-[#0e354f] border px-3 py-2 rounded-xl text-xs font-bold items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              hud.lightsOn
                ? 'border-amber-300/75 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                : 'border-white/15 text-slate-400'
            }`}
            aria-label={hud.lightsOn ? 'إطفاء كشافات السيارة' : 'تشغيل كشافات السيارة'}
            title={hud.lightsOn ? 'إطفاء الكشافات (مفتاح L)' : 'تشغيل الكشافات (مفتاح L)'}
          >
            {hud.lightsOn ? (
              <Lightbulb className="w-4 h-4 text-amber-300" />
            ) : (
              <LightbulbOff className="w-4 h-4 text-slate-400" />
            )}
            <span>{hud.lightsOn ? 'الكشافات' : 'الكشافات (مطفية)'}</span>
          </button>
          {onCycleRadio && (
            <button
              type="button"
              onClick={onCycleRadio}
              className={`hidden md:flex hud-surface hover:bg-[#0e354f] border px-2.5 py-2 rounded-xl text-[11px] font-bold items-center gap-1 cursor-pointer whitespace-nowrap ${
                hud.radioStation === 4
                  ? 'border-amber-400/80 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                  : (hud.radioStation ?? 0) > 0
                    ? 'border-fuchsia-400/70 text-fuchsia-200'
                    : 'border-white/15 text-slate-300'
              }`}
              title="تشغيل/تبديل راديو السيارة (حمو المرشدي - الشباب نبارة)"
            >
              <Music className="w-3.5 h-3.5" />
              <span>
                {hud.radioStation === 1
                  ? 'شرقي'
                  : hud.radioStation === 2
                    ? 'صحراوي'
                    : hud.radioStation === 3
                      ? 'ليلي'
                      : hud.radioStation === 4
                        ? 'الشباب نبارة 🔥'
                        : 'راديو'}
              </span>
            </button>
          )}
          {onHorn && (
            <button
              type="button"
              onClick={onHorn}
              className="hidden md:flex hud-surface hover:bg-[#0e354f] border border-amber-400/40 text-amber-200 px-2.5 py-2 rounded-xl text-[11px] font-bold items-center gap-1 cursor-pointer whitespace-nowrap"
              title="بوري السيارة (مفتاح H)"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>بوري</span>
            </button>
          )}
          {dailyClaimable && onClaimDailyReward && (
            <button
              type="button"
              onClick={onClaimDailyReward}
              className="hidden md:flex bg-amber-500/90 hover:bg-amber-400 border border-amber-200 text-slate-950 px-2.5 py-2 rounded-xl text-[11px] font-extrabold items-center gap-1 cursor-pointer whitespace-nowrap shadow-[0_0_16px_rgba(251,191,36,0.45)]"
              title={`مكافأة الدخول اليومي — سلسلة ${dailyStreak ?? 0}`}
            >
              <Gift className="w-3.5 h-3.5" />
              <span>مكافأة اليوم</span>
            </button>
          )}
          {onTogglePhotoMode && (
            <button
              type="button"
              onClick={onTogglePhotoMode}
              className="hidden md:flex hud-surface hover:bg-[#0e354f] border border-sky-400/40 text-sky-200 px-2.5 py-2 rounded-xl text-[11px] font-bold items-center gap-1 cursor-pointer whitespace-nowrap"
              title="وضع التصوير السينمائي (مفتاح P)"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>تصوير</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            className="hidden md:flex hud-surface hover:bg-[#0e354f] text-white w-9 h-9 rounded-xl items-center justify-center cursor-pointer"
            aria-label={hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          >
            {hud.muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-300" />}
          </button>

          {/* Compact Mobile Popover Drawer */}
          {mobileMenuOpen && (
            <div className="absolute top-full left-0 mt-1.5 z-40 hud-surface rounded-xl p-2 grid grid-cols-2 gap-1.5 w-[min(290px,calc(100vw-20px))] max-h-[70vh] overflow-y-auto shadow-2xl border border-sky-400/45">
              <button type="button" onClick={() => { setMobileMenuOpen(false); onOpenGarage(); }} className="col-span-2 px-2.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-bold flex items-center gap-2 cursor-pointer">
                <Car className="w-4 h-4" /><span>متجر السيارات والرصيد: {formatEgp(moneyEgp)}</span>
              </button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); onOpenRaces('races'); }} className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                <Trophy className="w-3.5 h-3.5 text-amber-300" /><span>السباقات</span>
              </button>
              <button type="button" onClick={() => { setMobileMenuOpen(false); onCycleCamera(); }} className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                <Camera className="w-3.5 h-3.5 text-emerald-300" /><span>الكاميرا</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenMaps();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-emerald-400" />
                <span>الخريطة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSettings();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-[#ffd24a]" />
                <span>الإعدادات</span>
              </button>
              <button
                type="button"
                onClick={onToggleHeadlights}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {hud.lightsOn ? <Lightbulb className="w-3.5 h-3.5 text-amber-300" /> : <LightbulbOff className="w-3.5 h-3.5 text-slate-400" />}
                <span>الكشافات</span>
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {hud.muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-sky-300" />}
                <span>{hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}</span>
              </button>
              {onCycleRadio && (
                <button
                  type="button"
                  onClick={onCycleRadio}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Music className="w-3.5 h-3.5 text-fuchsia-300" />
                  <span>{hud.radioStation === 4 ? 'الشباب نبارة 🔥' : 'الراديو'}</span>
                </button>
              )}
              {onHorn && (
                <button
                  type="button"
                  onClick={onHorn}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-amber-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>بوري</span>
                </button>
              )}
              {onTogglePhotoMode && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onTogglePhotoMode();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-sky-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>تصوير</span>
                </button>
              )}
              {dailyClaimable && onClaimDailyReward && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onClaimDailyReward();
                  }}
                  className="col-span-2 px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>استلم مكافأة اليوم</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div
          className="flex hud-surface rounded-lg md:rounded-xl px-2 py-0.5 md:px-3 md:py-1.5 text-[10px] md:text-xs font-semibold text-slate-100 items-center gap-1.5 md:gap-2 max-w-[56vw] md:max-w-none"
          dir="rtl"
        >
          <span className="truncate">🇪🇬 {hud.districtName}</span>
          <span className="inline-flex items-center gap-1 text-[10px] md:text-[11px] text-amber-300 font-telemetry shrink-0" dir="ltr">
            <Clock className="w-2.5 h-2.5 md:w-3 md:h-3 text-sky-300" />
            {hud.dayClockLabel}
          </span>
          {hud.weatherLabelAr && (
            <span className="hidden md:inline text-[11px] text-sky-200">· {hud.weatherLabelAr}</span>
          )}
          {hud.helicopterActive && (
            <span className="text-[9px] md:text-[10px] font-extrabold text-rose-300 shrink-0">· هليكوبتر!</span>
          )}
          {hud.bestRaceTime !== null && (
            <span className="hidden md:inline text-[11px] text-[#ffd24a] font-telemetry">
              · أفضل رقم: {hud.bestRaceTime.toFixed(1)}ث
            </span>
          )}
        </div>

        {(hud.radioStation ?? 0) > 0 && !layoutEditMode && (
          <div
            className={`flex pointer-events-auto hud-surface rounded-lg md:rounded-xl px-2.5 py-1 text-[10px] md:text-[11px] font-extrabold items-center gap-2 max-w-[66vw] md:max-w-xs border ${
              hud.radioStation === 4
                ? 'border-amber-400/65 text-amber-200'
                : 'border-fuchsia-400/45 text-fuchsia-100'
            }`}
            dir="rtl"
          >
            <Music className="w-3.5 h-3.5 shrink-0 text-amber-300" />
            <button
              type="button"
              onClick={onCycleRadio}
              className="truncate text-right cursor-pointer hover:text-white"
              title="تبديل المحطة"
            >
              {hud.radioStation === 4
                ? '🔥 حمو المرشدي — الشباب نبارة (يشعرون بحرارة)'
                : hud.radioStation === 1
                  ? '🎵 راديو شرقي · إيقاع حجاز'
                  : hud.radioStation === 2
                    ? '🏜️ راديو الصحراء'
                    : '⚡ راديو الليل سينث'}
            </button>
            {onCustomRadioFile && (
              <label
                className="shrink-0 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9px] text-sky-200 cursor-pointer"
                title="تشغيل ملف MP3 من جهازك"
              >
                MP3
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    if (file) onCustomRadioFile(file);
                  }}
                />
              </label>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenMaps}
          title="اضغط لاختيار خريطة السباق"
          className="flex hud-minimap-btn pointer-events-auto group relative rounded-full overflow-hidden border-[3px] border-white/90 shadow-[0_5px_22px_rgba(0,0,0,.7),0_0_0_2px_rgba(56,189,248,.55)] bg-[#0c1b29] cursor-pointer transition-colors"
        >
          <canvas
            ref={minimapRef}
            width={240}
            height={240}
            className="w-[88px] h-[88px] sm:w-[112px] sm:h-[112px] md:w-[144px] md:h-[144px] block"
          />
          <span className="block absolute bottom-1 left-1 right-1 text-[8px] md:text-[9px] font-bold text-center text-sky-200 bg-black/65 rounded py-0.5 opacity-90 group-hover:opacity-100">
            اختيار الخريطة ↗
          </span>
        </button>
      </div>



      {/* Active Governorate Mission Tracker Bar */}
      {hud.activeMission && !layoutEditMode && (
        <div
          className="pointer-events-auto absolute top-12 left-1/2 -translate-x-1/2 hud-surface rounded-2xl border border-amber-400/60 px-4 py-2.5 flex items-center gap-3 shadow-2xl max-w-[92vw]"
          dir="rtl"
        >
          <div
            className="w-10 h-10 rounded-full border border-amber-300/60 bg-amber-500/20 flex items-center justify-center shrink-0"
            title="اتجاه الهدف"
          >
            <Navigation2
              className="w-5 h-5 text-amber-300 transition-transform duration-100"
              style={{ transform: `rotate(${missionArrowDeg}deg)` }}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-300 truncate">
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{hud.activeMission.titleAr}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-200 mt-0.5">
              <span>{hud.activeMission.targetLabelAr}</span>
              <span className="text-sky-300 font-telemetry font-bold">
                {formatDistance(hud.activeMission.distanceM)}
              </span>
              <span className="text-slate-300 font-telemetry">
                نقطة {Math.min(hud.activeMission.checkpointTotal, hud.activeMission.checkpointIndex + 1)}/
                {hud.activeMission.checkpointTotal}
              </span>
              <span className="text-emerald-300 font-telemetry font-bold">
                {formatEgp(hud.activeMission.rewardEgp)}
              </span>
            </div>
          </div>
          <div
            className={`font-telemetry text-lg font-black px-2.5 py-1 rounded-xl border shrink-0 ${
              hud.activeMission.timeLeftSec < 15
                ? 'border-rose-400 bg-rose-500/25 text-rose-300'
                : 'border-white/15 bg-black/40 text-white'
            }`}
            dir="ltr"
          >
            {formatTimerSec(hud.activeMission.timeLeftSec)}
          </div>
          <button
            type="button"
            onClick={onCancelMission}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-rose-500/40 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            title="إلغاء المهمة"
            aria-label="إلغاء المهمة"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Race Direction Beacon Arrow */}
      {showRaceArrow && !layoutEditMode && (
        <div
          className={`absolute top-12 left-1/2 -translate-x-1/2 hud-surface rounded-2xl border px-4 py-2 flex items-center gap-2.5 shadow-xl ${
            activeRoomPotEgp > 0 ? 'border-amber-400/75' : 'border-sky-400/60'
          }`}
          dir="rtl"
        >
          <Navigation2
            className={`w-5 h-5 transition-transform duration-100 ${
              activeRoomPotEgp > 0 ? 'text-amber-300' : 'text-sky-300'
            }`}
            style={{ transform: `rotate(${arrowDeg}deg)` }}
          />
          <div className="text-xs font-bold text-white flex items-center gap-2">
            <span>{hud.activeTrackNameAr || 'نقطة التفتيش القادمة'}</span>
            <span className="text-sky-300 font-telemetry">
              {formatDistance(hud.raceTargetDistM)}
            </span>
            {activeRoomPotEgp > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/45 text-amber-300 font-telemetry text-[11px]">
                🏆 {formatEgp(activeRoomPotEgp)}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Police Pursuit & Speed Radar Alert */}
      {hud.wantedLevel > 0 && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-4 py-2 rounded-xl border border-red-400/75 bg-[#08152ae8] shadow-xl ${
            hud.activeMission || showRaceArrow ? 'top-28' : 'top-14'
          }`}
          dir="rtl"
        >
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-red-500" />
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-500" />
          <div className="text-xs font-extrabold text-white whitespace-nowrap">
            مطاردة الشرطة · مستوى {hud.wantedLevel}
            {hud.pursuitCount > 0 ? ` (${hud.pursuitCount} دوريات)` : ''}
          </div>
          {hud.radarSpeedKmh > 0 && (
            <span className="font-telemetry text-[11px] font-bold text-amber-300" dir="ltr">
              {hud.radarSpeedKmh} KM/H
            </span>
          )}
        </div>
      )}

      {/* Center Toast & Countdown */}
      {hud.toastText && (
        <div className="absolute top-32 left-1/2 -translate-x-1/2 hud-surface-subtle px-4 py-1.5 rounded-xl text-sm font-bold text-white whitespace-nowrap">
          {hud.toastText}
        </div>
      )}

      {hud.countdownText && (
        <div className="absolute top-[33%] left-0 right-0 flex flex-col items-center gap-2 pointer-events-none">
          <div className="font-telemetry text-7xl sm:text-9xl font-black text-[#ffd24a] drop-shadow-[0_6px_26px_rgba(255,115,0,0.9)]">
            {hud.countdownText}
          </div>
          {hud.raceStatus === 'cd' && (
            <div className="px-4 py-1 rounded-xl bg-black/75 border border-amber-400/60 text-xs sm:text-sm font-black text-amber-200">
              🔥 استعد للانطلاق في الشوارع المفتوحة!
            </div>
          )}
        </div>
      )}

      {/* Rival Challenge Popup */}
      {!busy && challenger && !raceResult && !missionResult && (
        <div className="pointer-events-auto absolute top-24 left-1/2 -translate-x-1/2 px-4 py-3 rounded-xl border border-[#ffd24a] bg-[#08152af2] text-white text-center shadow-xl whitespace-nowrap">
          <div className="text-sm font-bold mb-2">🏁 {challenger} بيتحداك في سباق!</div>
          <div className="flex gap-2 justify-center">
            <button
              type="button"
              onClick={() => {
                setChallenger(null);
                onStartRace();
              }}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-bold cursor-pointer"
            >
              قبول التحدي
            </button>
            <button
              type="button"
              onClick={() => setChallenger(null)}
              className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm font-bold cursor-pointer"
            >
              رفض
            </button>
          </div>
        </div>
      )}

      {/* FPS Badge (sourced directly from engine, zero extra rAF loop) */}
      <div className="hidden sm:block absolute top-1 left-1/2 -translate-x-1/2 px-2 rounded bg-black/50 text-[11px] font-bold text-emerald-300 font-telemetry">
        FPS {hud.fps}
      </div>

      {/* Race Result Reward Banner */}
      {raceResult && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" dir="rtl">
          <div className="hud-surface w-full max-w-md rounded-2xl border border-amber-400/60 p-5 space-y-4 shadow-2xl">
            <div className="text-center space-y-1">
              <Trophy className="w-10 h-10 text-[#ffd24a] mx-auto" />
              <div className="text-xl font-black text-white">
                {raceResult.position === 1
                  ? 'المركز الأول — بطل السباق!'
                  : `أنهيت السباق في المركز ${raceResult.position}`}
              </div>
              <div className="text-xs text-slate-300">
                {raceResult.trackNameAr} · الزمن{' '}
                <span className="font-telemetry text-sky-300 font-bold">
                  {raceResult.timeSec.toFixed(1)}ث
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>جائزة المركز</span>
                <span className="font-telemetry font-bold text-white">
                  {formatEgp(raceResult.baseReward)}
                </span>
              </div>
              {raceResult.difficultyBonus > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>بونص الصعوبة</span>
                  <span className="font-telemetry font-bold text-amber-300">
                    +{formatEgp(raceResult.difficultyBonus)}
                  </span>
                </div>
              )}
              {raceResult.recordBonus > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>بونص رقم قياسي جديد</span>
                  <span className="font-telemetry font-bold text-sky-300">
                    +{formatEgp(raceResult.recordBonus)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-white/10 flex justify-between text-sm font-black">
                <span className="text-emerald-300">الإجمالي المضاف لرصيدك</span>
                <span className="font-telemetry text-emerald-300">
                  +{formatEgp(raceResult.totalEgp)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onReplayRace}
                className="py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
              >
                إعادة السباق
              </button>
              <button
                type="button"
                onClick={() => {
                  onDismissRaceResult();
                  onOpenRaces('races');
                }}
                className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08121f] text-xs font-bold cursor-pointer"
              >
                سباق آخر
              </button>
              <button
                type="button"
                onClick={onDismissRaceResult}
                className="py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
              >
                متابعة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mission Result Banner */}
      {missionResult && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" dir="rtl">
          <div
            className={`hud-surface w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              missionResult.success ? 'border-emerald-400/60' : 'border-rose-400/60'
            }`}
          >
            <div className="text-center space-y-1">
              <Target
                className={`w-10 h-10 mx-auto ${
                  missionResult.success ? 'text-emerald-400' : 'text-rose-400'
                }`}
              />
              <div className="text-xl font-black text-white">
                {missionResult.success ? 'نجحت المهمة!' : 'انتهى الوقت!'}
              </div>
              <div className="text-xs text-slate-300">{missionResult.titleAr}</div>
            </div>

            {missionResult.success ? (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3.5 text-center space-y-1">
                <div className="text-xs text-emerald-200">
                  المكافأة المضافة لرصيدك (المتبقي {missionResult.timeLeftSec.toFixed(1)}ث)
                </div>
                <div className="font-telemetry text-2xl font-black text-emerald-300">
                  +{formatEgp(missionResult.rewardEgp)}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-center text-xs text-rose-200">
                حاول مرة أخرى بسرعة أعلى للوصول قبل انتهاء الوقت.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onDismissMissionResult();
                  onOpenRaces('missions');
                }}
                className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08121f] text-xs font-bold cursor-pointer"
              >
                قائمة المهمات
              </button>
              <button
                type="button"
                onClick={onDismissMissionResult}
                className="py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
              >
                متابعة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Desktop Keyboard Hint */}
      <div className="hidden md:block absolute bottom-52 right-4 text-[11px] text-slate-200/80 drop-shadow">
        WASD / الأسهم قيادة · Shift نيترو · Space دريفت · L الكشافات · K مثبت السرعة · C كاميرا
      </div>

      {/* Bottom Driving Controls (LTR physical layout: steering left, pedals/actions right, translucent & corner-tucked so road and car stay clear) */}
      <div className="hud-bottom-controls absolute bottom-2 left-2 right-2 md:bottom-3.5 md:left-3.5 md:right-3.5 flex items-end justify-between" dir="ltr">
        {/* Steering Group */}
        <div
          {...bindLayoutDrag('steer')}
          style={{
            transform: `translate(${steerOffset.x}px, ${steerOffset.y}px) scale(${btnScale})`,
            transformOrigin: 'bottom left',
            touchAction: layoutEditMode ? 'none' : undefined,
          }}
          className={`pointer-events-auto relative ${
            layoutEditMode
              ? 'ring-2 ring-dashed ring-sky-400 bg-sky-500/15 rounded-3xl p-2 cursor-move'
              : ''
          }`}
        >
          {layoutEditMode && (
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold whitespace-nowrap">
              التوجيه
            </span>
          )}
          {steeringUi === 'wheel' ? (
            <div
              ref={wheelRef}
              onPointerDown={(e) => {
                if (layoutEditMode) return;
                e.preventDefault();
                draggingRef.current = true;
                setWheelDragging(true);
                onInput({ wheelDragging: true });
                wheelRef.current?.setPointerCapture(e.pointerId);
                updateWheelPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!layoutEditMode && draggingRef.current) updateWheelPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
                setWheelDragging(false);
                setWheelRot(0);
                onInput({ wheelDragging: false, wheelAngle: 0 });
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
                setWheelDragging(false);
                setWheelRot(0);
                onInput({ wheelDragging: false, wheelAngle: 0 });
              }}
              style={{
                transform: `rotate(${wheelRot}deg)`,
                transition: wheelDragging ? 'none' : 'transform 180ms ease-out',
              }}
              className="w-24 h-24 sm:w-28 sm:h-28 md:w-36 md:h-36 cursor-grab active:cursor-grabbing opacity-85 drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)] touch-none select-none"
            >
              <svg viewBox="0 0 100 100" className="w-full h-full pointer-events-none">
                <circle cx="50" cy="50" r="44" fill="#0a283a55" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#0b1620" strokeWidth="10" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#6bdfff" strokeOpacity=".75" strokeWidth="1.6" />
                <path d="M50 50 L12 56 M50 50 L88 56 M50 50 L50 88" stroke="#0b1620" strokeWidth="7" strokeLinecap="round" />
                <circle cx="50" cy="50" r="9" fill="#13a9d9" stroke="#fff" strokeOpacity=".6" />
                <rect x="46" y="6" width="8" height="11" rx="2" fill="#ff2038" />
              </svg>
            </div>
          ) : (
            <div className="flex gap-1.5 md:gap-2">
              <button
                type="button"
                {...bindBtn('left')}
                className="game-btn game-btn--steer w-15 h-15 sm:w-18 sm:h-18 md:w-24 md:h-24"
                aria-label="يسار"
              >
                <ChevronLeft className="w-7 h-7 md:w-11 md:h-11" strokeWidth={3} />
              </button>
              <button
                type="button"
                {...bindBtn('right')}
                className="game-btn game-btn--steer w-15 h-15 sm:w-18 sm:h-18 md:w-24 md:h-24"
                aria-label="يمين"
              >
                <ChevronRight className="w-7 h-7 md:w-11 md:h-11" strokeWidth={3} />
              </button>
            </div>
          )}
        </div>

        {/* Right Controls: Actions + Pedals independently draggable */}
        <div className="hud-right-controls flex flex-col items-end gap-1 md:gap-2">
          {/* Actions Group (Cruise / Nitro / Drift) */}
          <div
            {...bindLayoutDrag('actions')}
            style={{
              transform: `translate(${actionsOffset.x}px, ${actionsOffset.y}px) scale(${btnScale})`,
              transformOrigin: 'bottom right',
              touchAction: layoutEditMode ? 'none' : undefined,
            }}
            className={`pointer-events-auto relative flex items-center gap-1 sm:gap-1.5 md:gap-2 ${
              layoutEditMode
                ? 'ring-2 ring-dashed ring-amber-400 bg-amber-500/15 rounded-3xl p-2 cursor-move'
                : ''
            }`}
          >
            {layoutEditMode && (
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-amber-500 text-[#08121f] text-[10px] font-bold whitespace-nowrap">
                النيترو والدريفت
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                if (!layoutEditMode) onToggleCruise();
              }}
              disabled={hud.raceStatus === 'cd'}
              className={`h-9 sm:h-12 md:h-16 px-2 sm:px-3 md:px-3.5 rounded-full border font-bold text-[9px] sm:text-[10px] md:text-[11px] flex items-center gap-1 md:gap-1.5 shadow-lg transition-colors cursor-pointer whitespace-nowrap ${
                hud.cruiseActive
                  ? 'border-cyan-300 bg-[#0c4a6eee] text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                  : 'border-[#9deaff66] bg-[#09283a75] hover:bg-[#0e3b55cc] text-white'
              }`}
              title="تثبيت سرعة السيارة (مفتاح K)"
            >
              <Gauge className={`w-3.5 h-3.5 md:w-4 md:h-4 ${hud.cruiseActive ? 'text-cyan-300' : 'text-sky-300'}`} />
              <span className="hidden md:inline">{hud.cruiseActive ? `${hud.cruiseTargetKmh} KM/H` : 'مثبت السرعة'}</span>
            </button>
            <button
              type="button"
              {...bindBtn('nitro')}
              className="game-btn game-btn--nitro w-13 h-13 sm:w-16 sm:h-16 md:w-20 md:h-20 text-[8px] sm:text-[9px] md:text-[11px]"
            >
              <Zap className="w-4 h-4 md:w-6 md:h-6" fill="currentColor" />
              <span>NITRO</span>
            </button>
            <button
              type="button"
              {...bindBtn('hb')}
              className="game-btn game-btn--drift w-13 h-13 sm:w-16 sm:h-16 md:w-20 md:h-20 text-[8px] sm:text-[9px] md:text-[11px]"
            >
              <Wind className="w-4 h-4 md:w-6 md:h-6" />
              <span>DRIFT</span>
            </button>
          </div>

          {/* Pedals Group (Brake / Gas) */}
          <div
            {...bindLayoutDrag('pedals')}
            style={{
              transform: `translate(${pedalsOffset.x}px, ${pedalsOffset.y}px) scale(${btnScale})`,
              transformOrigin: 'bottom right',
              touchAction: layoutEditMode ? 'none' : undefined,
            }}
            className={`pointer-events-auto relative flex items-end gap-1.5 md:gap-2 ${
              layoutEditMode
                ? 'ring-2 ring-dashed ring-emerald-400 bg-emerald-500/15 rounded-3xl p-2 cursor-move'
                : ''
            }`}
          >
            {layoutEditMode && (
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold whitespace-nowrap">
                البنزين والفرامل
              </span>
            )}
            <button
              type="button"
              {...bindBtn('brake')}
              className="game-btn game-btn--brake w-14 h-18 sm:w-18 sm:h-22 md:w-22 md:h-30"
            >
              <Octagon className="w-5 h-5 md:w-7 md:h-7" strokeWidth={2.5} />
              <span className="text-[9px] sm:text-[10px] md:text-[11px]">فرامل</span>
            </button>
            <button
              type="button"
              {...bindBtn('gas')}
              className="game-btn game-btn--gas w-16 h-22 sm:w-20 sm:h-28 md:w-25 md:h-36"
            >
              <ChevronsUp className="w-7 h-7 md:w-10 md:h-10" strokeWidth={3} />
              <span className="text-[9px] sm:text-[10px] md:text-[11px]">بنزين</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Cinematic Photo Mode Overlay */}
      {hud.photoMode && (
        <div
          className="pointer-events-auto fixed inset-0 z-40 select-none"
          style={{
            background:
              hud.photoFilter === 'golden'
                ? 'rgba(255, 175, 65, 0.14)'
                : hud.photoFilter === 'neon'
                  ? 'rgba(130, 50, 255, 0.15)'
                  : hud.photoFilter === 'cinema'
                    ? 'linear-gradient(180deg, rgba(0,0,0,0.65) 0%, transparent 14%, transparent 86%, rgba(0,0,0,0.65) 100%)'
                    : hud.photoFilter === 'bw'
                      ? 'rgba(20, 24, 30, 0.25)'
                      : 'transparent',
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            photoDragRef.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!photoDragRef.current || !onPhotoOrbit) return;
            const dx = e.clientX - photoDragRef.current.x;
            const dy = e.clientY - photoDragRef.current.y;
            photoDragRef.current = { x: e.clientX, y: e.clientY };
            onPhotoOrbit(-dx * 0.009, dy * 0.006, 0);
          }}
          onPointerUp={() => {
            photoDragRef.current = null;
          }}
          onPointerCancel={() => {
            photoDragRef.current = null;
          }}
        >
          <div className="pointer-events-auto absolute bottom-5 left-1/2 -translate-x-1/2 hud-surface rounded-2xl border border-sky-400/50 px-3 py-2.5 flex flex-wrap items-center justify-center gap-2 shadow-2xl max-w-[95vw]" dir="rtl">
            {(
              [
                { id: 'none', label: 'طبيعي' },
                { id: 'cinema', label: 'سينمائي' },
                { id: 'golden', label: 'ذهبي' },
                { id: 'neon', label: 'نيون' },
                { id: 'bw', label: 'أبيض وأسود' },
              ] as { id: PhotoFilterId; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPhotoFilterChange?.(f.id);
                }}
                className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                  (hud.photoFilter ?? 'none') === f.id
                    ? 'bg-sky-600 border-sky-300 text-white'
                    : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/20'
                }`}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPhotoOrbit?.(0, 0, -1.5);
              }}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white cursor-pointer"
              title="تقريب"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPhotoOrbit?.(0, 0, 1.5);
              }}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white cursor-pointer"
              title="إبعاد"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPhotoCapture?.();
              }}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowDownToLine className="w-4 h-4" />
              <span>حفظ صورة</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePhotoMode?.();
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
