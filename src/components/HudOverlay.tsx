import React, { useEffect, useRef, useState } from 'react';
import { Camera, Car, Clock, Compass, Flag, Gauge, Settings, Volume2, VolumeX } from 'lucide-react';
import { ControlInputs, HudState, SteeringUiMode } from '../game/types';

interface HudOverlayProps {
  hud: HudState;
  carLabel: string;
  steeringUi: SteeringUiMode;
  onInput: (partial: Partial<ControlInputs>) => void;
  onStartRace: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onOpenGarage: () => void;
  onOpenGovernorates: () => void;
  onOpenSettings: () => void;
  onEmergencyRefuel?: () => void;
  onToggleCruise: () => void;
  minimapRef: React.RefObject<HTMLCanvasElement | null>;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  carLabel,
  steeringUi,
  onInput,
  onStartRace,
  onCycleCamera,
  onToggleMute,
  onOpenGarage,
  onOpenGovernorates,
  onOpenSettings,
  onEmergencyRefuel,
  onToggleCruise,
  minimapRef,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [wheelRot, setWheelRot] = useState(0);
  const draggingRef = useRef(false);

  // A rival offers a race 20s into free roam, then again every 90s if refused
  const [challenger, setChallenger] = useState<string | null>(null);
  const racing = hud.raceStatus !== 'free';
  useEffect(() => {
    setChallenger(null);
    if (racing) return;
    const names = ['كابتن حسن', 'ميدو السريع', 'سارة تيربو', 'عمر الصحراوي'];
    const offer = () => setChallenger(names[Math.floor(Math.random() * names.length)]);
    const first = window.setTimeout(offer, 20000);
    const repeat = window.setInterval(offer, 90000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [racing]);

  // Small frame-rate readout so lag can be reported with a number
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let since = performance.now();
    const count = (now: number) => {
      frames++;
      if (now - since >= 1000) {
        setFps(Math.round((frames * 1000) / (now - since)));
        frames = 0;
        since = now;
      }
      raf = requestAnimationFrame(count);
    };
    raf = requestAnimationFrame(count);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (steeringUi !== 'wheel') return;
    let raf = 0;
    const relax = () => {
      if (!draggingRef.current) {
        setWheelRot((prev) => (prev === 0 ? 0 : Math.abs(prev) < 0.5 ? 0 : prev * 0.82));
      }
      raf = requestAnimationFrame(relax);
    };
    raf = requestAnimationFrame(relax);
    return () => cancelAnimationFrame(raf);
  }, [steeringUi]);

  const updateWheelPointer = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const ang =
      (Math.atan2(clientX - (r.left + r.width / 2), -(clientY - (r.top + r.height / 2))) * 180) /
      Math.PI;
    if (Math.abs(ang) <= 150) {
      const clamped = Math.max(-110, Math.min(110, ang));
      setWheelRot(clamped);
      onInput({ wheelAngle: clamped });
    }
  };

  const bindBtn = (key: 'gas' | 'brake' | 'left' | 'right' | 'hb' | 'nitro') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      onInput({ [key]: true });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      onInput({ [key]: false });
    },
    onPointerCancel: () => onInput({ [key]: false }),
    onPointerLeave: () => onInput({ [key]: false }),
  });

  const rpmPct = Math.min(100, Math.max(0, (hud.rpm / hud.redlineRpm) * 100));

  return (
    <div className="fixed inset-0 pointer-events-none z-20" dir="rtl">
      {/* Subtle Photorealistic High-Speed Peripheral Vignette */}
      <div
        className="fixed inset-0 pointer-events-none transition-opacity duration-200"
        style={{
          opacity: hud.speedFxOpacity * 0.55,
          background: hud.isNitroActive
            ? 'radial-gradient(ellipse at center, transparent 48%, rgba(25, 110, 210, 0.36) 100%)'
            : 'radial-gradient(ellipse at center, transparent 54%, rgba(12, 16, 24, 0.42) 100%)',
        }}
      />

      {/* Top Right: Brand & Telemetry */}
      <div className="absolute top-3.5 right-3.5 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2 text-base font-black tracking-wide text-[#48dcff] drop-shadow-[0_2px_10px_rgba(0,175,255,0.45)]">
          <span>FARES RACING</span>
          <span className="text-white/80 font-bold text-xs">/ CITY LIFE</span>
        </div>

        <div className="hud-surface rounded-2xl px-4 py-3 min-w-[172px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[11px] text-slate-300 truncate max-w-[96px]">{carLabel}</span>
            <div className="font-telemetry text-3xl font-bold text-white leading-none" dir="ltr">
              {String(hud.speedKmh).padStart(3, '0')}
              <span className="text-[10px] text-sky-300/80 mr-1 font-normal">KM/H</span>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs mt-2 text-slate-200">
            <span>
              الغيار: <b className="font-telemetry text-white">{hud.gear}</b>
            </span>
            <span>
              المركز: <b className="text-[#ffd24a]">{hud.placeText}</b>
            </span>
          </div>

          {/* RPM Bar */}
          <div className="h-1.5 bg-white/15 rounded-full mt-2 overflow-hidden" dir="ltr">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${rpmPct}%`,
                background: 'linear-gradient(90deg, #38bdf8, #facc15, #ef4444)',
              }}
            />
          </div>

          {/* Nitro Bar */}
          <div className="h-1.5 bg-white/15 rounded-full mt-1.5 overflow-hidden" dir="ltr">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${hud.nitro}%`,
                background: 'linear-gradient(90deg, #2563eb, #38bdf8)',
              }}
            />
          </div>

          {/* Speed & Warning Indicator Lights Strip above Fuel Gauge */}
          <div className="mt-2 rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5">
            <div className="flex items-center justify-between text-[9px] font-bold mb-1">
              <span className="text-sky-300/90">لمبات السرعة والتنبيهات</span>
              <span
                className={`font-telemetry ${hud.overspeedAlert ? 'text-rose-400' : 'text-slate-300'}`}
                dir="ltr"
              >
                {hud.overspeedAlert ? 'MAX!' : `${hud.speedLimitKmh} KM/H`}
              </span>
            </div>

            {/* 8-LED Speed / RPM Shift Progression Bar */}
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

            {/* Automotive Dashboard Telltale Warning Lamps */}
            <div className="grid grid-cols-6 gap-1 text-[8px] font-bold font-telemetry text-center" dir="ltr">
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  rpmPct >= 86
                    ? 'border-rose-400 bg-rose-500/25 text-rose-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="نقل الغيار / RPM عالي"
              >
                SHIFT
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.absActive || hud.isDrifting
                    ? 'border-amber-400 bg-amber-500/25 text-amber-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="نظام ABS والانزلاق"
              >
                ABS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.isNitroActive
                    ? 'border-sky-400 bg-sky-500/25 text-sky-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="النيترو"
              >
                NOS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.cruiseActive
                    ? 'border-cyan-400 bg-cyan-500/25 text-cyan-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="مثبت السرعة"
              >
                CRS
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.overspeedAlert || hud.wantedLevel > 0
                    ? 'border-red-400 bg-red-500/25 text-red-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="تحذير الرادار والسرعة"
              >
                RDR
              </div>
              <div
                className={`rounded px-0.5 py-0.5 border transition-colors ${
                  hud.lightsOn
                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-300'
                    : 'border-white/5 bg-white/[0.03] text-slate-500'
                }`}
                title="كشافات السيارة"
              >
                LAMP
              </div>
            </div>
          </div>

          {/* Fuel Gauge Bar */}
          <div className="mt-2">
            <div className="flex items-center justify-between text-[10px] font-bold mb-0.5">
              <span className={hud.fuel <= 18 ? 'text-rose-400' : 'text-emerald-300'}>
                ⛽ البنزين
              </span>
              <span className="font-telemetry text-slate-200" dir="ltr">
                {Math.round(hud.fuel)}%
              </span>
            </div>
            <div className="h-1.5 bg-white/15 rounded-full overflow-hidden" dir="ltr">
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
                className="pointer-events-auto mt-2 w-full py-1.5 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                ⛽ تعبئة وقود طارئة
              </button>
            )}
          </div>

          {hud.timerText && (
            <div className="font-telemetry text-xs text-[#ffd24a] font-bold mt-1.5 text-left" dir="ltr">
              {hud.timerText}
            </div>
          )}
        </div>
      </div>

      {/* Top Left: Utility Buttons + District + Minimap */}
      <div
        className="absolute top-3.5 left-3.5 flex flex-col items-start gap-2 max-w-[calc(100vw-205px)] sm:max-w-none"
        dir="ltr"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5" dir="rtl">
          <button
            type="button"
            onClick={onOpenGarage}
            className="hud-surface hover:bg-[#0e354f] text-white px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Car className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#38bdf8]" />
            <span>السيارات</span>
          </button>
          <button
            type="button"
            onClick={onOpenGovernorates}
            className="hud-surface hover:bg-[#0e354f] text-white px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
            <span>الخريطة (3 دول)</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="hud-surface hover:bg-[#0e354f] text-white px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#ffd24a]" />
            <span>الجرافيك</span>
          </button>
          <button
            type="button"
            onClick={onCycleCamera}
            className="hud-surface hover:bg-[#0e354f] text-white px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            title={hud.cameraLabel}
          >
            <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
            <span className="hidden sm:inline">{hud.cameraLabel}</span>
            <span className="sm:hidden">الكاميرا</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="hud-surface hover:bg-[#0e354f] text-white w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center cursor-pointer"
            aria-label={hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          >
            {hud.muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-300" />}
          </button>
        </div>

        <div
          className="hud-surface rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-100 flex flex-wrap items-center gap-2"
          dir="rtl"
        >
          <span>🌆 {hud.districtName}</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-telemetry" dir="ltr">
            <Clock className="w-3 h-3 text-sky-300" />
            {hud.dayClockLabel}
          </span>
          {hud.bestRaceTime !== null && (
            <span className="text-[11px] text-[#ffd24a] font-telemetry">
              · أفضل رقم: {hud.bestRaceTime.toFixed(1)}ث
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenGovernorates}
          title="اضغط لفتح خريطة العالم الكاملة"
          className="pointer-events-auto group relative rounded-xl overflow-hidden border border-[#6bdfff66] hover:border-[#38bdf8] shadow-lg bg-[#0c1b29] cursor-pointer transition-colors"
        >
          <canvas
            ref={minimapRef}
            width={240}
            height={240}
            className="w-[122px] h-[122px] sm:w-[144px] sm:h-[144px] block"
          />
          <span className="absolute bottom-1 left-1 right-1 text-[9px] font-bold text-center text-sky-200 bg-black/60 rounded py-0.5 opacity-85 group-hover:opacity-100">
            خريطة العالم ↗
          </span>
        </button>
      </div>

      {/* Police Pursuit & Speed Radar Alert */}
      {hud.wantedLevel > 0 && (
        <div
          className="absolute top-14 left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-4 py-2 rounded-xl border border-red-400/75 bg-[#08152ae8] shadow-xl"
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
        <div className="absolute top-28 left-1/2 -translate-x-1/2 hud-surface-subtle px-4 py-1.5 rounded-xl text-sm font-bold text-white whitespace-nowrap">
          {hud.toastText}
        </div>
      )}

      {hud.countdownText && (
        <div className="absolute top-[36%] left-0 right-0 text-center font-telemetry text-7xl sm:text-9xl font-black text-[#ffd24a] drop-shadow-[0_4px_20px_rgba(255,136,0,0.8)]">
          {hud.countdownText}
        </div>
      )}

      {hud.raceStatus === 'free' && challenger && (
        <div className="pointer-events-auto absolute top-24 left-1/2 -translate-x-1/2 px-4 py-3 rounded-xl border border-[#ffd24a] bg-[#08152af2] text-white text-center shadow-xl whitespace-nowrap">
          <div className="text-sm font-bold mb-2">🏁 {challenger} بيتحداك في سباق!</div>
          <div className="flex gap-2 justify-center">
            <button
              type="button"
              onClick={() => {
                setChallenger(null);
                onStartRace();
              }}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-sm font-bold cursor-pointer"
            >
              قبول التحدي
            </button>
            <button type="button" onClick={() => setChallenger(null)} className="px-4 py-2 rounded-lg bg-slate-700 text-sm font-bold cursor-pointer">
              رفض
            </button>
          </div>
        </div>
      )}

      <div className="absolute top-1 left-1/2 -translate-x-1/2 px-2 rounded bg-black/50 text-[11px] font-bold text-emerald-300">
        FPS {fps}
      </div>

      {/* Start Street Race CTA */}
      {hud.raceStatus === 'free' && (
        <button
          type="button"
          onClick={onStartRace}
          className="pointer-events-auto absolute top-[62%] left-1/2 -translate-x-1/2 px-5 py-3 rounded-xl border border-[#5de2ff] bg-[#08283be8] hover:bg-[#0c3b57] text-white font-bold text-sm flex items-center gap-2 shadow-xl transition-colors cursor-pointer whitespace-nowrap"
        >
          <Flag className="w-4 h-4 text-[#ffd24a]" />
          <span>ابدأ سباق الشوارع</span>
        </button>
      )}



      {/* Desktop Keyboard Hint */}
      <div className="hidden md:block absolute bottom-52 right-4 text-[11px] text-slate-200/80 drop-shadow">
        WASD / الأسهم قيادة · Shift نيترو · Space دريفت · K مثبت السرعة · C كاميرا
      </div>

      {/* Bottom Driving Controls (LTR physical layout: steering left, pedals right) */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-end justify-between" dir="ltr">
        {/* Steering Left/Right OR Wheel */}
        <div className="pointer-events-auto">
          {steeringUi === 'wheel' ? (
            <div
              ref={wheelRef}
              onPointerDown={(e) => {
                e.preventDefault();
                draggingRef.current = true;
                onInput({ wheelDragging: true });
                wheelRef.current?.setPointerCapture(e.pointerId);
                updateWheelPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (draggingRef.current) updateWheelPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
                onInput({ wheelDragging: false, wheelAngle: 0 });
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
                onInput({ wheelDragging: false, wheelAngle: 0 });
              }}
              style={{ transform: `rotate(${wheelRot}deg)` }}
              className="w-36 h-36 cursor-grab active:cursor-grabbing drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)]"
            >
              <svg viewBox="0 0 100 100" className="w-full h-full pointer-events-none">
                <circle cx="50" cy="50" r="44" fill="#0a283a66" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#0b1620" strokeWidth="11" />
                <circle cx="50" cy="50" r="40" fill="none" stroke="#6bdfff" strokeOpacity=".75" strokeWidth="1.6" />
                <path d="M50 50 L12 56 M50 50 L88 56 M50 50 L50 88" stroke="#0b1620" strokeWidth="8" strokeLinecap="round" />
                <circle cx="50" cy="50" r="10" fill="#13a9d9" stroke="#fff" strokeOpacity=".6" />
                <rect x="46" y="6" width="8" height="11" rx="2" fill="#ff2038" />
              </svg>
            </div>
          ) : (
            <div className="flex gap-2.5">
              <button
                type="button"
                {...bindBtn('left')}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border border-[#9deaff88] bg-[#09283acc] active:bg-[#13a9d9] text-white text-2xl font-bold shadow-lg cursor-pointer"
                aria-label="يسار"
              >
                ◀
              </button>
              <button
                type="button"
                {...bindBtn('right')}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border border-[#9deaff88] bg-[#09283acc] active:bg-[#13a9d9] text-white text-2xl font-bold shadow-lg cursor-pointer"
                aria-label="يمين"
              >
                ▶
              </button>
            </div>
          )}
        </div>

        {/* Pedals + Cruise Control / Nitro / Drift */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleCruise}
              disabled={hud.raceStatus === 'cd'}
              className={`h-14 sm:h-16 px-3.5 rounded-full border font-bold text-[11px] flex items-center gap-1.5 shadow-lg transition-colors cursor-pointer whitespace-nowrap ${
                hud.cruiseActive
                  ? 'border-cyan-300 bg-[#0c4a6eee] text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                  : 'border-[#9deaff88] bg-[#09283acc] hover:bg-[#0e3b55] text-white'
              }`}
              title="تثبيت سرعة السيارة (مفتاح K)"
            >
              <Gauge className={`w-4 h-4 ${hud.cruiseActive ? 'text-cyan-300' : 'text-sky-300'}`} />
              <span>{hud.cruiseActive ? `${hud.cruiseTargetKmh} KM/H` : 'مثبت السرعة'}</span>
            </button>
            <button
              type="button"
              {...bindBtn('nitro')}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border border-orange-400/70 bg-[#2a170ecc] active:bg-[#e8591c] text-white text-[11px] font-bold shadow-lg cursor-pointer"
            >
              NITRO
            </button>
            <button
              type="button"
              {...bindBtn('hb')}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border border-[#9deaff88] bg-[#09283acc] active:bg-[#13a9d9] text-white text-[11px] font-bold shadow-lg cursor-pointer"
            >
              DRIFT
            </button>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="button"
              {...bindBtn('brake')}
              className="w-16 h-24 sm:w-18 sm:h-26 rounded-2xl border border-[#ff8c96aa] bg-[#5a1218cc] active:bg-[#e0283a] text-white font-bold flex flex-col items-center justify-center shadow-lg cursor-pointer"
            >
              <span className="text-xl">▼</span>
              <span className="text-[11px]">فرامل</span>
            </button>
            <button
              type="button"
              {...bindBtn('gas')}
              className="w-20 h-28 sm:w-22 sm:h-32 rounded-2xl border border-[#7dffb099] bg-[#0d4a30cc] active:bg-[#16c46a] text-white font-bold flex flex-col items-center justify-center shadow-lg cursor-pointer"
            >
              <span className="text-2xl">▲</span>
              <span className="text-[11px]">بنزين</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
