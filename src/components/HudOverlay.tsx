import React, { useEffect, useRef, useState } from 'react';
import { artBackground } from './FullScreenShell';
import {
  ArrowDownToLine,
  Camera,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUp,
  Gauge,
  Gift,
  Image as ImageIcon,
  LayoutGrid,
  Lightbulb,
  LightbulbOff,
  MapPin,
  Maximize2,
  Megaphone,
  Move,
  Music,
  Navigation2,
  Octagon,
  RotateCcw,
  Settings,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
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
  /** True only for signed-in admins: shows the VPN speed button. */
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
  onRepairCar?: () => void;
  onToggleCruise: () => void;
  onCycleRadio?: () => void;
  onSelectRadioStation?: (station: 0 | 1 | 2 | 3) => void;
  activeRoomPotEgp?: number;
  onHorn?: () => void;
  dailyClaimable?: boolean;
  dailyStreak?: number;
  onClaimDailyReward?: () => void;
  onTogglePhotoMode?: () => void;
  onPhotoFilterChange?: (filter: PhotoFilterId) => void;
  onPhotoOrbit?: (dyaw: number, dpitch: number, ddist?: number) => void;
  onPhotoCapture?: () => void;
  onShiftUp?: () => void;
  onShiftDown?: () => void;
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

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function radioStationLabel(station?: number): string {
  if (station === 1) return 'ويجز';
  if (station === 2) return 'افتحولو';
  if (station === 3) return 'الصدارة';
  return 'راديو';
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  moneyEgp,
  egyptianPoundBalance,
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
  onRepairCar,
  onToggleCruise,
  onCycleRadio,
  onSelectRadioStation,
  activeRoomPotEgp = 0,
  onHorn,
  dailyClaimable,
  dailyStreak,
  onClaimDailyReward,
  onTogglePhotoMode,
  onPhotoFilterChange,
  onPhotoOrbit,
  onPhotoCapture,
  onShiftUp,
  onShiftDown,
  minimapRef,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const [wheelRot, setWheelRot] = useState(0);
  const [wheelDragging, setWheelDragging] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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

  // Close shortcuts drawer when clicking outside
  useEffect(() => {
    if (!shortcutsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [shortcutsOpen]);

  // Keyboard shortcuts for every collapsed panel/action during gameplay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          e.preventDefault();
        }
        return;
      }
      if (k === 'tab') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (k === 'g') {
        setShortcutsOpen(false);
        onOpenGarage();
        return;
      }
      if (k === 'r') {
        setShortcutsOpen(false);
        onOpenRaces('races');
        return;
      }
      if (k === 'n') {
        setShortcutsOpen(false);
        onOpenMaps();
        return;
      }
      if (k === 'o') {
        setShortcutsOpen(false);
        onOpenSettings();
        return;
      }
      if (k === 'm') {
        onToggleMute();
        return;
      }
      if (k === 'u' && onCycleRadio) {
        onCycleRadio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOpen, onOpenGarage, onOpenRaces, onOpenMaps, onOpenSettings, onToggleMute, onCycleRadio]);

  const updateWheelPointer = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const ang =
      (Math.atan2(clientX - (r.left + r.width / 2), -(clientY - (r.top + r.height / 2))) * 180) /
      Math.PI;
    const responsiveAngle = ang * 1.25;
    const deadzone = Math.abs(responsiveAngle) < 3 ? 0 : responsiveAngle;
    const clamped = Math.max(-110, Math.min(110, deadzone));
    setWheelRot(clamped);
    onInput({ wheelAngle: clamped });
  };

  const bindBtn = (key: 'gas' | 'brake' | 'left' | 'right' | 'hb' | 'nitro' | 'speedBoost') => ({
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

  const lowFuel = hud.fuel <= 25;
  const lowHealth = (hud.carHealth ?? 100) < 45;

  const shortcutBtnCls = (active = false, tone: 'default' | 'amber' | 'sky' | 'cyan' = 'default') =>
    `relative min-h-[54px] flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap touch-manipulation ${
      active
        ? tone === 'amber'
          ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
          : tone === 'cyan'
            ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
            : 'border-sky-400/70 bg-sky-500/20 text-sky-200'
        : 'border-white/10 bg-white/[0.06] active:bg-white/[0.18] text-slate-100'
    }`;

  return (
    <div className="fixed inset-0 pointer-events-none z-20 overflow-hidden" dir="rtl">
      {/* Zero speed blur, zero streaks, zero nitro radial haze overlay */}
      {/* Layout Edit Mode Banner */}
      {layoutEditMode && (
        <div className="pointer-events-auto fixed top-3 left-1/2 -translate-x-1/2 z-40 hud-surface rounded-2xl px-4 py-2.5 border border-sky-400 shadow-2xl flex flex-wrap items-center justify-center gap-2.5 max-w-[95vw]">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Move className="w-4 h-4 text-sky-300" />
            <span>اسحب الأزرار للمكان المريح</span>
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
            <span>إعادة</span>
          </button>
          <button
            type="button"
            onClick={onExitLayoutEdit}
            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>حفظ</span>
          </button>
        </div>
      )}

      {/* Top Right: Single Ultra-Clean Speedometer Chip */}
      <div className="hud-top-right absolute top-2 right-2 md:top-3.5 md:right-3.5 flex flex-col items-end gap-1.5">
        <div className="hud-surface rounded-xl md:rounded-2xl px-2.5 py-1.5 md:px-3.5 md:py-2 min-w-[112px] sm:min-w-[130px] md:min-w-[156px]">
          <div className="flex items-baseline justify-end gap-1" dir="ltr">
            <span className="font-telemetry tabular-nums text-xl sm:text-2xl md:text-[32px] font-black text-white leading-none tracking-tight">
              {String(hud.speedKmh).padStart(3, '0')}
            </span>
            <span className="text-[8px] md:text-[10px] font-semibold text-sky-300/90">KM/H</span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[9px] md:text-[11px] mt-1 text-slate-200 whitespace-nowrap">
            <div className="flex items-center gap-1" dir="ltr">
              <span
                className={`font-telemetry tabular-nums font-bold ${
                  rpmPct >= 92 ? 'text-rose-400' : 'text-white'
                }`}
              >
                {hud.gear}
              </span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span className="font-telemetry tabular-nums text-[8px] md:text-[9px] text-slate-300">
                {(hud.rpm / 1000).toFixed(1)}k
              </span>
              {hud.absActive && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="font-telemetry text-[8px] font-black text-amber-300">ABS</span>
                </>
              )}
              {hud.tcsActive && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="font-telemetry text-[8px] font-black text-sky-300">TCS</span>
                </>
              )}
              {hud.escActive && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="font-telemetry text-[8px] font-black text-rose-300">ESC</span>
                </>
              )}
            </div>
            <span className="font-bold text-amber-300 truncate">{hud.placeText}</span>
          </div>

          {/* Minimal 3-bar gauge stack: RPM / Nitro / Fuel */}
          <div className="space-y-1 mt-1.5" dir="ltr">
            <div className="h-1 bg-white/15 rounded-full overflow-hidden" title="RPM">
              <div
                className="h-full w-full origin-left rounded-full transition-transform duration-75 will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, rpmPct / 100))})`,
                  background:
                    rpmPct >= 92
                      ? 'linear-gradient(90deg, #f97316, #ef4444, #fecaca)'
                      : 'linear-gradient(90deg, #38bdf8, #facc15, #ef4444)',
                }}
              />
            </div>
            <div className="h-1 bg-white/15 rounded-full overflow-hidden" title="Nitro">
              <div
                className="h-full w-full origin-left rounded-full transition-transform duration-75 will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, hud.nitro / 100))})`,
                  background: 'linear-gradient(90deg, #2563eb, #38bdf8)',
                }}
              />
            </div>
            <div className="h-1 bg-white/15 rounded-full overflow-hidden" title="Fuel">
              <div
                className="h-full w-full origin-left rounded-full transition-transform duration-150 will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, hud.fuel / 100))})`,
                  background:
                    hud.fuel <= 18
                      ? 'linear-gradient(90deg, #dc2626, #f97316)'
                      : hud.fuel <= 35
                        ? 'linear-gradient(90deg, #f59e0b, #eab308)'
                        : 'linear-gradient(90deg, #059669, #34d399)',
                }}
              />
            </div>
          </div>

          {(lowFuel || lowHealth || hud.timerText) && (
            <div className="flex items-center justify-between gap-2 mt-1 text-[9px] font-bold whitespace-nowrap">
              {lowFuel && (
                <span className="text-rose-400 font-telemetry">⛽ {Math.round(hud.fuel)}%</span>
              )}
              {lowHealth && (
                <span className="text-rose-300 font-telemetry">هيكل {hud.carHealth ?? 100}%</span>
              )}
              {hud.timerText && (
                <span className="font-telemetry text-amber-300 mr-auto" dir="ltr">
                  {hud.timerText}
                </span>
              )}
            </div>
          )}

          {hud.fuel <= 0.5 && onEmergencyRefuel && (
            <button
              type="button"
              onClick={onEmergencyRefuel}
              className="pointer-events-auto mt-1.5 w-full py-1 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer transition-colors"
            >
              تعبئة طارئة
            </button>
          )}
        </div>

        {/* Live Drift Combo (only visible while actively drifting) */}
        {typeof hud.driftScore === 'number' && hud.driftScore > 25 && (
          <div className="hud-surface rounded-lg px-2.5 py-1 border border-orange-400/60 flex items-center gap-1.5 shadow-lg">
            <span className="text-[9px] font-bold text-orange-300">دريفت</span>
            <span className="font-telemetry text-sm font-black text-white">{hud.driftScore}</span>
            {(hud.driftMultiplier ?? 1) > 1 && (
              <span className="font-telemetry text-[10px] font-black text-amber-300">
                ×{hud.driftMultiplier}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Top Left: Compact 4-Icon Shortcut Dock + Minimap */}
      <div
        ref={menuWrapRef}
        className="hud-top-left absolute top-2 left-2 md:top-3.5 md:left-3.5 flex flex-col items-start gap-1.5"
        dir="ltr"
      >
        <div className="pointer-events-auto relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShortcutsOpen((v) => !v)}
            className={`relative w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center cursor-pointer transition-colors hud-surface touch-manipulation ${
              shortcutsOpen ? 'border-sky-400/80 text-sky-200' : 'text-white active:bg-[#0e354f]'
            }`}
            aria-label="الاختصارات والقائمة"
            aria-expanded={shortcutsOpen}
          >
            {shortcutsOpen ? <X className="w-5 h-5" /> : <LayoutGrid className="w-5 h-5 text-sky-300" />}
            {dailyClaimable && !shortcutsOpen && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#07111e]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setShortcutsOpen(false);
              onOpenGarage();
            }}
            className="w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center cursor-pointer hud-surface active:bg-[#0e354f] text-sky-300 touch-manipulation"
            aria-label="المتجر والجراج"
          >
            <Car className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShortcutsOpen(false);
              onOpenRaces('races');
            }}
            className="w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center cursor-pointer hud-surface active:bg-[#0e354f] text-amber-300 touch-manipulation"
            aria-label="السباقات والمهمات"
          >
            <Trophy className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onCycleCamera}
            className="w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center cursor-pointer hud-surface active:bg-[#0e354f] text-emerald-300 touch-manipulation"
            aria-label="تغيير الكاميرا"
          >
            <Camera className="w-5 h-5" />
          </button>

          {/* Unified Organized Shortcuts Drawer */}
          {shortcutsOpen && (
            <div
              className="absolute top-full left-0 mt-2 z-50 hud-surface rounded-2xl p-2.5 w-[min(290px,calc(100vw-20px))] max-h-[72dvh] overflow-y-auto shadow-2xl border border-sky-400/35 space-y-2.5"
              dir="rtl"
            >
              {/* Compact Unboxed Status Summary */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-[11px]">
                <div className="flex items-center gap-1.5 font-telemetry font-bold text-emerald-300 min-w-0 truncate">
                  <span>{formatEgp(moneyEgp)}</span>
                  {typeof hud.driverLevel === 'number' && (
                    <>
                      <span aria-hidden="true" className="text-white/25">·</span>
                      <span className="text-amber-300">LV.{hud.driverLevel}</span>
                    </>
                  )}
                </div>
                <span className="text-[10px] text-slate-300 font-telemetry shrink-0" dir="ltr">
                  {hud.dayClockLabel}
                </span>
              </div>

              {dailyClaimable && onClaimDailyReward && (
                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    onClaimDailyReward();
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Gift className="w-4 h-4" />
                  <span>مكافأة اليوم (سلسلة {dailyStreak ?? 0})</span>
                </button>
              )}

              {/* Organized 3-Column Touch Action Grid */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    onOpenGarage();
                  }}
                  className={shortcutBtnCls()}
                >
                  <Car className="w-5 h-5 text-sky-300" />
                  <span>المتجر</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    onOpenRaces('races');
                  }}
                  className={shortcutBtnCls()}
                >
                  <Trophy className="w-5 h-5 text-amber-300" />
                  <span>السباقات</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    onOpenMaps();
                  }}
                  className={shortcutBtnCls()}
                >
                  <MapPin className="w-5 h-5 text-emerald-300" />
                  <span>الخريطة</span>
                </button>

                <button
                  type="button"
                  onClick={onCycleCamera}
                  className={shortcutBtnCls()}
                >
                  <Camera className="w-5 h-5 text-emerald-300" />
                  <span>الكاميرا</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleHeadlights}
                  className={shortcutBtnCls(hud.lightsOn, 'amber')}
                >
                  {hud.lightsOn ? (
                    <Lightbulb className="w-5 h-5 text-amber-300" />
                  ) : (
                    <LightbulbOff className="w-5 h-5 text-slate-400" />
                  )}
                  <span>الكشافات</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleCruise}
                  disabled={hud.raceStatus === 'cd'}
                  className={shortcutBtnCls(hud.cruiseActive, 'cyan')}
                >
                  <Gauge className={`w-5 h-5 ${hud.cruiseActive ? 'text-cyan-300' : 'text-sky-300'}`} />
                  <span>{hud.cruiseActive ? `${hud.cruiseTargetKmh}` : 'مثبت'}</span>
                </button>

                {onCycleRadio && (
                  <button
                    type="button"
                    onClick={onCycleRadio}
                    className={shortcutBtnCls((hud.radioStation ?? 0) > 0, 'amber')}
                  >
                    <Music className="w-5 h-5 text-fuchsia-300" />
                    <span>{radioStationLabel(hud.radioStation)}</span>
                  </button>
                )}

                {onHorn && (
                  <button type="button" onClick={onHorn} className={shortcutBtnCls()}>
                    <Megaphone className="w-5 h-5 text-amber-200" />
                    <span>بوري</span>
                  </button>
                )}

                {onTogglePhotoMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setShortcutsOpen(false);
                      onTogglePhotoMode();
                    }}
                    className={shortcutBtnCls()}
                  >
                    <ImageIcon className="w-5 h-5 text-sky-200" />
                    <span>تصوير</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleMute}
                  className={shortcutBtnCls(hud.muted)}
                >
                  {hud.muted ? (
                    <VolumeX className="w-5 h-5 text-rose-400" />
                  ) : (
                    <Volume2 className="w-5 h-5 text-sky-300" />
                  )}
                  <span>{hud.muted ? 'مكتوم' : 'الصوت'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    const root = document.documentElement as HTMLElement & {
                      requestFullscreen?: () => Promise<void>;
                      webkitRequestFullscreen?: () => Promise<void>;
                    };
                    if (document.fullscreenElement) {
                      document.exitFullscreen?.().catch(() => undefined);
                    } else {
                      const req = root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.();
                      req?.catch(() => undefined);
                      const orient = (window.screen as Screen & {
                        orientation?: ScreenOrientation & { lock?: (value: string) => Promise<void> };
                      }).orientation;
                      orient?.lock?.('landscape').catch(() => undefined);
                    }
                  }}
                  className={shortcutBtnCls()}
                >
                  <Maximize2 className="w-5 h-5 text-cyan-300" />
                  <span>ملء الشاشة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    onOpenSettings();
                  }}
                  className={shortcutBtnCls()}
                >
                  <Settings className="w-5 h-5 text-amber-300" />
                  <span>الإعدادات</span>
                </button>
              </div>

              {/* Optional Local MP3 + Quiet Info Footer inside Drawer */}
              <div className="pt-2 border-t border-white/10 space-y-1.5 text-[10px] text-slate-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {hud.districtName}
                    {hud.weatherLabelAr ? ` · ${hud.weatherLabelAr}` : ''}
                  </span>
                  {hud.bestRaceTime !== null && (
                    <span className="font-telemetry text-amber-300 shrink-0">
                      {hud.bestRaceTime.toFixed(1)}ث
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-telemetry text-emerald-300/90 truncate">
                    {Math.round(egyptianPoundBalance).toLocaleString('en-US')} ج.م
                  </span>
                </div>
                {onSelectRadioStation && (
                  <div className="flex flex-col gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onSelectRadioStation(hud.radioStation === 1 ? 0 : 1)}
                      className={`w-full text-right px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer truncate transition-colors ${
                        hud.radioStation === 1
                          ? 'bg-amber-400/25 text-amber-200 border border-amber-300/50'
                          : 'bg-white/10 hover:bg-white/20 text-fuchsia-200 border border-transparent'
                      }`}
                    >
                      {hud.radioStation === 1 ? '⏸ ويجز — الحظ' : '▶ ويجز — الحظ'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectRadioStation(hud.radioStation === 2 ? 0 : 2)}
                      className={`w-full text-right px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer truncate transition-colors ${
                        hud.radioStation === 2
                          ? 'bg-amber-400/25 text-amber-200 border border-amber-300/50'
                          : 'bg-white/10 hover:bg-white/20 text-fuchsia-200 border border-transparent'
                      }`}
                    >
                      {hud.radioStation === 2 ? '⏸ حمو المرشدي — افتحولو سبوتيفاي' : '▶ حمو المرشدي — افتحولو سبوتيفاي'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectRadioStation(hud.radioStation === 3 ? 0 : 3)}
                      className={`w-full text-right px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer truncate transition-colors ${
                        hud.radioStation === 3
                          ? 'bg-amber-400/25 text-amber-200 border border-amber-300/50'
                          : 'bg-white/10 hover:bg-white/20 text-fuchsia-200 border border-transparent'
                      }`}
                    >
                      {hud.radioStation === 3 ? '⏸ حمو المرشدي — رقم واحد أنا الصدارة' : '▶ حمو المرشدي — رقم واحد أنا الصدارة'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clean Circular Minimap + Quiet Unboxed Location/Clock Caption */}
        <div className="flex hud-minimap-btn pointer-events-none rounded-full overflow-hidden border-2 border-white/80 shadow-[0_4px_16px_rgba(0,0,0,.6)] bg-[#0c1b29]">
          <canvas
            ref={minimapRef}
            width={240}
            height={240}
            className="w-[62px] h-[62px] sm:w-[82px] sm:h-[82px] md:w-[116px] md:h-[116px] block"
          />
        </div>
        <div
          className="text-[9px] md:text-[10px] font-bold text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] flex items-center gap-1 whitespace-nowrap max-w-[44vw] truncate"
          dir="rtl"
        >
          <span className="truncate">{hud.districtName}</span>
          <span aria-hidden="true" className="text-white/40">·</span>
          <span className="font-telemetry text-amber-300 shrink-0" dir="ltr">
            {hud.dayClockLabel}
          </span>
          {hud.helicopterActive && (
            <>
              <span aria-hidden="true" className="text-white/40">·</span>
              <span className="text-rose-300 shrink-0">هليكوبتر!</span>
            </>
          )}
        </div>
      </div>

      {/* Active Governorate Mission Tracker Bar */}
      {hud.activeMission && !layoutEditMode && (
        <div
          className="pointer-events-auto absolute top-2.5 left-1/2 -translate-x-1/2 hud-surface rounded-xl border border-amber-400/55 px-2.5 py-1.5 flex items-center gap-2 shadow-xl max-w-[60vw] sm:max-w-[72vw]"
          dir="rtl"
        >
          <div
            className="w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-amber-300/60 bg-amber-500/20 flex items-center justify-center shrink-0"
            title="اتجاه الهدف"
          >
            <Navigation2
              className="w-3.5 h-3.5 text-amber-300 transition-transform duration-100"
              style={{ transform: `rotate(${missionArrowDeg}deg)` }}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[10px] sm:text-xs font-extrabold text-amber-300 truncate">
              <Target className="w-3 h-3 shrink-0" />
              <span className="truncate">{hud.activeMission.titleAr}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px] text-slate-200 whitespace-nowrap">
              <span className="text-sky-300 font-telemetry font-bold">
                {formatDistance(hud.activeMission.distanceM)}
              </span>
              <span aria-hidden="true" className="text-white/30">·</span>
              <span className="text-slate-300 font-telemetry">
                {Math.min(hud.activeMission.checkpointTotal, hud.activeMission.checkpointIndex + 1)}/
                {hud.activeMission.checkpointTotal}
              </span>
            </div>
          </div>
          <div
            className={`font-telemetry text-[11px] sm:text-xs font-black px-1.5 py-0.5 rounded-lg shrink-0 ${
              hud.activeMission.timeLeftSec < 15 ? 'text-rose-300' : 'text-white'
            }`}
            dir="ltr"
          >
            {formatTimerSec(hud.activeMission.timeLeftSec)}
          </div>
          <button
            type="button"
            onClick={onCancelMission}
            className="w-6 h-6 rounded-md bg-white/10 hover:bg-rose-500/40 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            title="إلغاء المهمة"
            aria-label="إلغاء المهمة"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Active Race Direction Beacon Arrow */}
      {showRaceArrow && !layoutEditMode && (
        <div
          className={`absolute top-2.5 left-1/2 -translate-x-1/2 hud-surface rounded-xl border px-2.5 py-1 flex items-center gap-1.5 shadow-lg max-w-[60vw] sm:max-w-[70vw] ${
            activeRoomPotEgp > 0 ? 'border-amber-400/70' : 'border-sky-400/55'
          }`}
          dir="rtl"
        >
          <Navigation2
            className={`w-4 h-4 shrink-0 transition-transform duration-100 ${
              activeRoomPotEgp > 0 ? 'text-amber-300' : 'text-sky-300'
            }`}
            style={{ transform: `rotate(${arrowDeg}deg)` }}
          />
          <div className="text-[10px] sm:text-xs font-bold text-white flex items-center gap-1.5 min-w-0 whitespace-nowrap">
            <span className="truncate">{hud.activeTrackNameAr || 'نقطة التفتيش'}</span>
            <span className="text-sky-300 font-telemetry shrink-0">
              {formatDistance(hud.raceTargetDistM)}
            </span>
            {activeRoomPotEgp > 0 && (
              <span className="text-amber-300 font-telemetry text-[10px] shrink-0">
                · {formatEgp(activeRoomPotEgp)}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Police Pursuit Alert (only when wanted) */}
      {hud.wantedLevel > 0 && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-red-400/70 bg-[#08152ae8] shadow-lg ${
            hud.activeMission || showRaceArrow ? 'top-14' : 'top-2.5'
          }`}
          dir="rtl"
        >
          <span className="inline-block w-2 h-2 rounded-sm bg-red-500" />
          <span className="inline-block w-2 h-2 rounded-sm bg-sky-500" />
          <div className="text-[10px] sm:text-xs font-extrabold text-white whitespace-nowrap">
            مطاردة · {hud.wantedLevel}
            {hud.pursuitCount > 0 ? ` (${hud.pursuitCount})` : ''}
          </div>
          {hud.radarSpeedKmh > 0 && (
            <span className="font-telemetry text-[9px] sm:text-[10px] font-bold text-amber-300" dir="ltr">
              {hud.radarSpeedKmh} KM/H
            </span>
          )}
        </div>
      )}

      {/* Center Toast & Countdown */}
      {hud.toastText && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 hud-surface-subtle px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold text-white whitespace-nowrap max-w-[90vw] truncate">
          {hud.toastText}
        </div>
      )}

      {hud.countdownText && (
        <div className="absolute top-[30%] left-0 right-0 flex flex-col items-center gap-1.5 pointer-events-none">
          <div className="font-telemetry text-6xl sm:text-8xl font-black text-[#ffd24a] drop-shadow-[0_6px_22px_rgba(255,115,0,0.9)]">
            {hud.countdownText}
          </div>
          {hud.raceStatus === 'cd' && (
            <div className="px-3 py-0.5 rounded-lg bg-black/75 border border-amber-400/55 text-[10px] sm:text-xs font-black text-amber-200">
              استعد للانطلاق!
            </div>
          )}
        </div>
      )}

      {/* Race Result Reward Banner */}
      {raceResult && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-3 fs-in" style={artBackground('nile')} dir="rtl">
          <div className="hud-surface card-pop w-full max-w-sm sm:max-w-lg rounded-2xl border border-amber-400/55 p-4 sm:p-7 space-y-4 shadow-2xl">
            <div className="text-center space-y-0.5">
              <Trophy className="w-8 h-8 text-[#ffd24a] mx-auto" />
              <div className="text-base sm:text-lg font-black text-white">
                {raceResult.position === 1
                  ? 'المركز الأول — بطل السباق!'
                  : `أنهيت السباق في المركز ${raceResult.position}`}
              </div>
              <div className="text-[11px] text-slate-300">
                {raceResult.trackNameAr} · الزمن{' '}
                <span className="font-telemetry text-sky-300 font-bold">
                  {raceResult.timeSec.toFixed(1)}ث
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/35 p-2.5 sm:p-3 space-y-1 text-[11px]">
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
                  <span>بونص رقم قياسي</span>
                  <span className="font-telemetry font-bold text-sky-300">
                    +{formatEgp(raceResult.recordBonus)}
                  </span>
                </div>
              )}
              <div className="pt-1.5 border-t border-white/10 flex justify-between text-xs font-black">
                <span className="text-emerald-300">الإجمالي المضاف</span>
                <span className="font-telemetry text-emerald-300">
                  +{formatEgp(raceResult.totalEgp)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onReplayRace}
                className="py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
              >
                إعادة
              </button>
              <button
                type="button"
                onClick={() => {
                  onDismissRaceResult();
                  onOpenRaces('races');
                }}
                className="py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#08121f] text-[11px] font-bold cursor-pointer"
              >
                سباق آخر
              </button>
              <button
                type="button"
                onClick={onDismissRaceResult}
                className="py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer"
              >
                متابعة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mission Result Banner */}
      {missionResult && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-3 fs-in" style={artBackground('pyramids')} dir="rtl">
          <div
            className={`hud-surface card-pop w-full max-w-sm sm:max-w-lg rounded-2xl border p-4 sm:p-7 space-y-4 shadow-2xl ${
              missionResult.success ? 'border-emerald-400/55' : 'border-rose-400/55'
            }`}
          >
            <div className="text-center space-y-0.5">
              <Target
                className={`w-8 h-8 mx-auto ${
                  missionResult.success ? 'text-emerald-400' : 'text-rose-400'
                }`}
              />
              <div className="text-base sm:text-lg font-black text-white">
                {missionResult.success ? 'نجحت المهمة!' : 'انتهى الوقت!'}
              </div>
              <div className="text-[11px] text-slate-300">{missionResult.titleAr}</div>
            </div>

            {missionResult.success ? (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-center space-y-0.5">
                <div className="text-[10px] text-emerald-200">
                  المكافأة (المتبقي {missionResult.timeLeftSec.toFixed(1)}ث)
                </div>
                <div className="font-telemetry text-xl font-black text-emerald-300">
                  +{formatEgp(missionResult.rewardEgp)}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-2.5 text-center text-[11px] text-rose-200">
                حاول مرة أخرى بسرعة أعلى للوصول قبل انتهاء الوقت.
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDismissMissionResult();
                  onOpenRaces('missions');
                }}
                className="py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#08121f] text-[11px] font-bold cursor-pointer"
              >
                قائمة المهمات
              </button>
              <button
                type="button"
                onClick={onDismissMissionResult}
                className="py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer"
              >
                متابعة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Driving Controls (steering left, compact actions + pedals right) */}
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
              className="w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32 cursor-grab active:cursor-grabbing opacity-90 drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)] touch-none select-none"
            >
              <svg viewBox="0 0 100 100" className="w-full h-full pointer-events-none">
                <circle cx="50" cy="50" r="44" fill="#0a283a66" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#0b1620" strokeWidth="10" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#6bdfff" strokeOpacity=".82" strokeWidth="1.8" />
                <path d="M50 50 L12 56 M50 50 L88 56 M50 50 L50 88" stroke="#0b1620" strokeWidth="7" strokeLinecap="round" />
                <circle cx="50" cy="50" r="9" fill="#13a9d9" stroke="#fff" strokeOpacity=".7" />
                <rect x="46" y="6" width="8" height="11" rx="2" fill="#ff2038" />
              </svg>
            </div>
          ) : (
            <div className="flex gap-2.5 md:gap-3">
              <button
                type="button"
                {...bindBtn('left')}
                className="game-btn game-btn--steer w-16 h-16 sm:w-[70px] sm:h-[70px] md:w-20 md:h-20 touch-none select-none"
                aria-label="يسار"
              >
                <ChevronLeft className="w-8 h-8 sm:w-9 sm:h-9" strokeWidth={3} />
              </button>
              <button
                type="button"
                {...bindBtn('right')}
                className="game-btn game-btn--steer w-16 h-16 sm:w-[70px] sm:h-[70px] md:w-20 md:h-20 touch-none select-none"
                aria-label="يمين"
              >
                <ChevronRight className="w-8 h-8 sm:w-9 sm:h-9" strokeWidth={3} />
              </button>
            </div>
          )}
        </div>

        {/* Right Controls: Thumb-Friendly Actions + Racing Pedals */}
        <div className="hud-right-controls flex flex-col items-end gap-2 md:gap-2.5">
          <div
            {...bindLayoutDrag('actions')}
            style={{
              transform: `translate(${actionsOffset.x}px, ${actionsOffset.y}px) scale(${btnScale})`,
              transformOrigin: 'bottom right',
              touchAction: layoutEditMode ? 'none' : undefined,
            }}
            className={`pointer-events-auto relative flex items-center gap-2 ${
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
            {hud.manualTransmission && (
              <div className="flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!layoutEditMode) onShiftDown?.();
                  }}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border border-amber-300/70 bg-[#0b2335e6] active:bg-amber-600/80 text-amber-200 font-telemetry text-lg font-black flex items-center justify-center shadow-lg cursor-pointer touch-none select-none"
                  aria-label="خفض الترس"
                  title="خفض الترس (Q)"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!layoutEditMode) onShiftUp?.();
                  }}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border border-emerald-300/70 bg-[#0b2335e6] active:bg-emerald-600/80 text-emerald-200 font-telemetry text-lg font-black flex items-center justify-center shadow-lg cursor-pointer touch-none select-none"
                  aria-label="رفع الترس"
                  title="رفع الترس (E)"
                >
                  +
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                if (!layoutEditMode) onToggleCruise();
              }}
              disabled={hud.raceStatus === 'cd'}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center shadow-lg transition-colors cursor-pointer touch-none select-none ${
                hud.cruiseActive
                  ? 'border-cyan-300 bg-[#0c4a6eee] text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                  : 'border-[#9deaff66] bg-[#09283a99] active:bg-[#0e3b55ee] text-sky-200'
              }`}
              aria-label="مثبت السرعة"
            >
              <Gauge className="w-5 h-5" />
            </button>
            {onRepairCar && (
              <button
                type="button"
                onClick={() => { if (!layoutEditMode) onRepairCar(); }}
                disabled={layoutEditMode}
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border border-emerald-300/70 bg-emerald-700/75 active:bg-emerald-600 text-emerald-100 flex items-center justify-center shadow-lg cursor-pointer touch-none select-none disabled:opacity-50"
                aria-label="إعادة تصليح السيارة"
                title="إعادة تصليح السيارة"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              {...bindBtn('nitro')}
              className="game-btn game-btn--nitro w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 text-[8px] sm:text-[9px] touch-none select-none"
              aria-label="نيترو"
            >
              <Zap className="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" />
              <span>NITRO</span>
            </button>
            <button
              type="button"
              {...bindBtn('hb')}
              className="game-btn game-btn--drift w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 text-[8px] sm:text-[9px] touch-none select-none"
              aria-label="دريفت"
            >
              <Wind className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>DRIFT</span>
            </button>
          </div>

          <div
            {...bindLayoutDrag('pedals')}
            style={{
              transform: `translate(${pedalsOffset.x}px, ${pedalsOffset.y}px) scale(${btnScale})`,
              transformOrigin: 'bottom right',
              touchAction: layoutEditMode ? 'none' : undefined,
            }}
            className={`pointer-events-auto relative flex items-end gap-2 md:gap-2.5 ${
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
              className="game-btn game-btn--brake w-16 h-[74px] sm:w-[70px] sm:h-[84px] md:w-18 md:h-24 touch-none select-none"
              aria-label="فرامل"
            >
              <Octagon className="w-6 h-6" strokeWidth={2.5} />
              <span className="text-[10px] sm:text-[11px]">فرامل</span>
            </button>
            <button
              type="button"
              {...bindBtn('gas')}
              className="game-btn game-btn--gas w-[74px] h-[94px] sm:w-[82px] sm:h-[104px] md:w-22 md:h-30 touch-none select-none"
              aria-label="بنزين"
            >
              <ChevronsUp className="w-7 h-7 sm:w-8 sm:h-8" strokeWidth={3} />
              <span className="text-[10px] sm:text-[11px]">بنزين</span>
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
          <div
            className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 hud-surface rounded-xl border border-sky-400/45 px-2.5 py-1.5 flex flex-wrap items-center justify-center gap-1.5 shadow-2xl max-w-[94vw]"
            dir="rtl"
          >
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

      {/* Hidden Developer Engineering Telemetry Overlay (toggle with F8) */}
      {hud.devTelemetry && (
        <div
          dir="ltr"
          className="pointer-events-none fixed bottom-24 left-2 sm:left-3 z-50 w-[min(360px,calc(100vw-16px))] rounded-xl border border-emerald-400/50 bg-[#050c14]/90 backdrop-blur-sm p-2 font-mono text-[9px] leading-tight text-emerald-100 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-emerald-400/30 pb-1 mb-1 text-[10px] font-bold text-emerald-300">
            <span>PHYSICS TELEMETRY [F8]</span>
            <span>
              {hud.fps} FPS · {hud.devTelemetry.lastStepTimeMs.toFixed(2)}ms ({hud.devTelemetry.substepsLastFrame}x)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 mb-1">
            <div>SPD: {hud.devTelemetry.speedKmh.toFixed(1)} km/h</div>
            <div>RPM: {Math.round(hud.devTelemetry.rpm)} / {Math.round(hud.devTelemetry.redlineRpm)}</div>
            <div>GEAR: {hud.devTelemetry.gear < 0 ? 'R' : hud.devTelemetry.gear === 0 ? 'N' : hud.devTelemetry.gear}</div>
            <div>G-LON: {hud.devTelemetry.longG.toFixed(2)}</div>
            <div>G-LAT: {hud.devTelemetry.latG.toFixed(2)}</div>
            <div>SLIP: {hud.devTelemetry.sideslipDeg.toFixed(1)}°</div>
            <div>YAW: {hud.devTelemetry.yawRateDegS.toFixed(1)}°/s</div>
            <div>TRB: {hud.devTelemetry.turboBoost.toFixed(2)}</div>
            <div>ENG: {Math.round(hud.devTelemetry.engineTemp * 100)}%</div>
            <div>DRAG: {Math.round(hud.devTelemetry.dragForceN)}N</div>
            <div>DF: {Math.round(hud.devTelemetry.downforceN)}N</div>
            <div>
              F/R: {Math.round(hud.devTelemetry.frontLoadShare * 100)}/{Math.round(hud.devTelemetry.rearLoadShare * 100)}
            </div>
            <div>
              TEMP: {(hud.devTelemetry.avgTireTemp * 100).toFixed(0)}% / BRK:{hud.devTelemetry.avgBrakeHeat.toFixed(2)}
            </div>
            <div className="col-span-2 flex gap-1.5">
              <span className={hud.devTelemetry.absActive ? 'text-amber-300 font-bold' : 'text-slate-500'}>ABS</span>
              <span className={hud.devTelemetry.tcsActive ? 'text-sky-300 font-bold' : 'text-slate-500'}>TCS</span>
              <span className={hud.devTelemetry.escActive ? 'text-rose-300 font-bold' : 'text-slate-500'}>ESC</span>
              <span className="text-slate-300">
                DMG E{Math.round(hud.devTelemetry.damage.engine * 100)} S{Math.round(hud.devTelemetry.damage.suspension * 100)} B{Math.round(hud.devTelemetry.damage.brakes * 100)} St{Math.round(hud.devTelemetry.damage.steering * 100)}
              </span>
            </div>
          </div>
          <div className="border-t border-emerald-400/20 pt-1 space-y-0.5 text-[8.5px]">
            {hud.devTelemetry.wheels.map((wt, i) => {
              const label = `${wt.isFront ? 'F' : 'R'}${wt.side < 0 ? 'L' : wt.side > 0 ? 'R' : 'C'}`;
              return (
                <div
                  key={i}
                  className={`grid grid-cols-6 gap-1 ${wt.grounded ? 'text-emerald-100' : 'text-rose-300'}`}
                >
                  <span className="font-bold">
                    {label} {wt.surface.slice(0, 3).toUpperCase()}
                  </span>
                  <span>Fz:{Math.round(wt.fzN)}</span>
                  <span>Fx:{Math.round(wt.fxN)}</span>
                  <span>Fy:{Math.round(wt.fyN)}</span>
                  <span>
                    κ:{(wt.slipRatio * 100).toFixed(0)}% α:{wt.slipAngleDeg.toFixed(1)}°
                  </span>
                  <span>
                    {wt.grounded ? `${(wt.suspCompressionM * 100).toFixed(1)}cm` : 'AIR'} {wt.steerDeg.toFixed(0)}°
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
