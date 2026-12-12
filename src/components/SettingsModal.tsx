import React from 'react';
import { X, Clock, Sparkles } from 'lucide-react';
import {
  ControlSettings,
  DEFAULT_CONTROL_SETTINGS,
  DrawDistance,
  GraphicsSettings,
  LightingQuality,
  QualityPreset,
  ReflectionQuality,
  ShadowQuality,
  SteeringUiMode,
  TargetFps,
  TextureQuality,
  TrafficDensity,
  WeatherMode,
  getGraphicsPresetOverrides,
} from '../game/types';

interface SettingsModalProps {
  open: boolean;
  settings: GraphicsSettings;
  controlSettings: ControlSettings;
  onChange: (next: GraphicsSettings) => void;
  onControlSettingsChange: (next: ControlSettings) => void;
  onEnterLayoutEdit: () => void;
  onClose: () => void;
}

function SegmentedRow<T extends string | number>({
  label,
  value,
  options,
  onSelect,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onSelect: (v: T) => void;
}) {
  return (
    <div className="p-3 rounded-xl border border-white/10 bg-white/[0.03] space-y-2">
      <div className="text-xs font-semibold text-slate-200">{label}</div>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={String(opt.id)}
              type="button"
              onClick={() => onSelect(opt.id)}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-[#0ea5e9] border-[#38bdf8] text-white'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  controlSettings,
  onChange,
  onControlSettingsChange,
  onEnterLayoutEdit,
  onClose,
}) => {
  if (!open) return null;

  const setQuality = (quality: QualityPreset) => {
    onChange({
      ...settings,
      ...getGraphicsPresetOverrides(quality),
    });
  };

  const updateShadow = (shadowQuality: ShadowQuality) => {
    onChange({
      ...settings,
      shadowQuality,
      shadows: shadowQuality !== 'off',
    });
  };

  const updateReflection = (reflectionQuality: ReflectionQuality) => {
    onChange({
      ...settings,
      reflectionQuality,
      reflections: reflectionQuality !== 'off',
    });
  };

  const activePreset = settings.quality === 'extreme' ? 'ultra' : settings.quality;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات الجرافيك والتحكم"
    >
      <div className="hud-surface w-full max-w-2xl rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#38bdf8]" />
            <h2 className="text-lg font-bold text-white">إعدادات الجرافيك والأداء</h2>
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

        <div className="p-5 sm:p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* 4 Main Graphics Presets */}
          <div>
            <div className="text-xs font-semibold text-slate-300 mb-2.5">مستوى الرسومات العام</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'low' as const, label: 'LOW GRAPHICS', sub: 'أجهزة ضعيفة · سلس' },
                { id: 'medium' as const, label: 'MEDIUM GRAPHICS', sub: 'أداء متوازن' },
                { id: 'high' as const, label: 'HIGH GRAPHICS', sub: 'جودة عالية' },
                { id: 'ultra' as const, label: 'ULTRA GRAPHICS', sub: 'أقصى واقعية' },
              ].map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setQuality(q.id)}
                  className={`py-2.5 px-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    activePreset === q.id
                      ? q.id === 'ultra'
                        ? 'bg-gradient-to-br from-[#0284c7] to-[#2563eb] border-[#7dd3fc] text-white'
                        : 'bg-[#0ea5e9] border-[#38bdf8] text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-[11px] font-extrabold tracking-wide" dir="ltr">
                    {q.label}
                  </div>
                  <div className="text-[10px] opacity-85 mt-0.5">{q.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Granular Graphics & Performance Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <SegmentedRow<ShadowQuality>
              label="جودة الظلال"
              value={settings.shadowQuality}
              options={[
                { id: 'off', label: 'معطلة' },
                { id: 'low', label: 'منخفضة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'high', label: 'عالية' },
              ]}
              onSelect={updateShadow}
            />

            <SegmentedRow<ReflectionQuality>
              label="جودة الانعكاسات"
              value={settings.reflectionQuality}
              options={[
                { id: 'off', label: 'معطلة' },
                { id: 'low', label: 'منخفضة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'high', label: 'عالية' },
              ]}
              onSelect={updateReflection}
            />

            <SegmentedRow<LightingQuality>
              label="جودة الإضاءة والتوهج"
              value={settings.lightingQuality}
              options={[
                { id: 'low', label: 'منخفضة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'high', label: 'عالية' },
              ]}
              onSelect={(lightingQuality) => onChange({ ...settings, lightingQuality })}
            />

            <SegmentedRow<TextureQuality>
              label="جودة الخامات (Textures)"
              value={settings.textureQuality}
              options={[
                { id: 'low', label: 'منخفضة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'high', label: 'عالية' },
              ]}
              onSelect={(textureQuality) => onChange({ ...settings, textureQuality })}
            />

            <SegmentedRow<TrafficDensity>
              label="كثافة السيارات في الشوارع"
              value={settings.trafficDensity}
              options={[
                { id: 'low', label: 'قليلة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'high', label: 'عالية' },
              ]}
              onSelect={(trafficDensity) => onChange({ ...settings, trafficDensity })}
            />

            <SegmentedRow<DrawDistance>
              label="مسافة الرؤية (Draw Distance)"
              value={settings.drawDistance}
              options={[
                { id: 'short', label: 'قريبة' },
                { id: 'medium', label: 'متوسطة' },
                { id: 'far', label: 'بعيدة' },
              ]}
              onSelect={(drawDistance) => onChange({ ...settings, drawDistance })}
            />

            <SegmentedRow<TargetFps>
              label="معدل الإطارات المستهدف (FPS)"
              value={settings.targetFps}
              options={[
                { id: 30, label: '30 FPS' },
                { id: 60, label: '60 FPS' },
                { id: 120, label: '120 FPS' },
              ]}
              onSelect={(targetFps) => onChange({ ...settings, targetFps })}
            />

            <SegmentedRow<WeatherMode>
              label="الطقس والأمطار والعواصف"
              value={settings.weatherMode}
              options={[
                { id: 'auto', label: 'تلقائي' },
                { id: 'clear', label: 'صحو' },
                { id: 'rain', label: 'ممطر' },
                { id: 'sandstorm', label: 'عاصفة' },
              ]}
              onSelect={(weatherMode) => onChange({ ...settings, weatherMode })}
            />
          </div>

          {/* Feature Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { key: 'adaptiveQuality' as const, label: 'تحسين الأداء الذكي (Adaptive)' },
              { key: 'motionBlur' as const, label: 'ضبابية الحركة (Motion Blur)' },
              { key: 'ambientOcclusion' as const, label: 'الإظلال المحيطي (AO)' },
            ].map((item) => {
              const active = settings[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onChange({ ...settings, [item.key]: !active })}
                  className="flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-right cursor-pointer"
                >
                  <span className="text-[11px] font-medium text-slate-200">{item.label}</span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                      active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    {active ? 'مفعل' : 'معطل'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Automatic Full Day/Night Info Banner */}
          <div className="flex items-center gap-3 p-3.5 rounded-xl border border-sky-400/20 bg-sky-500/10">
            <Clock className="w-5 h-5 text-sky-300 shrink-0" />
            <div>
              <div className="text-xs font-bold text-white">دورة اليوم الكامل والطقس التلقائي</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                يتعاقب الشروق والنهار والغروب والليل تلقائياً مع إنارة الشوارع وإشارات المرور وانعكاسات الأمطار على الطريق.
              </div>
            </div>
          </div>

          {/* Tablet & Touch Controls */}
          <div className="p-4 rounded-2xl border border-sky-400/20 bg-white/[0.03] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">تحكم التابلت واللمس</div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  كبّر الأزرار، اضبط حساسية الدريكسيون، أو حرّك الأزرار لمكان مريح ليديك
                </div>
              </div>
              <span className="text-[11px] font-telemetry font-bold text-sky-300 bg-sky-500/15 border border-sky-400/30 rounded-lg px-2 py-0.5">
                {Math.round(controlSettings.buttonScale * 100)}%
              </span>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-300 mb-2">نمط عجلة القيادة باللمس</div>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: 'buttons' as SteeringUiMode, label: 'أسهم يمين / يسار' },
                  { id: 'wheel' as SteeringUiMode, label: 'عجلة قيادة تفاعلية' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ ...settings, steeringUi: m.id })}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                      settings.steeringUi === m.id
                        ? 'bg-[#0e324a] border-[#38bdf8] text-white'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-white/10 bg-black/25 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>حجم الأزرار</span>
                  <span className="font-telemetry text-sky-300" dir="ltr">
                    {Math.round(controlSettings.buttonScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.45}
                  step={0.05}
                  value={controlSettings.buttonScale}
                  onChange={(e) =>
                    onControlSettingsChange({
                      ...controlSettings,
                      buttonScale: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-sky-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>صغير (85%)</span>
                  <span>مريح للتابلت (145%)</span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-white/10 bg-black/25 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>حساسية الدريكسيون</span>
                  <span className="font-telemetry text-amber-300" dir="ltr">
                    {controlSettings.wheelSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={controlSettings.wheelSensitivity}
                  onChange={(e) =>
                    onControlSettingsChange({
                      ...controlSettings,
                      wheelSensitivity: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>هادئ (0.5×)</span>
                  <span>سريع (2.0×)</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onEnterLayoutEdit();
                  onClose();
                }}
                className="py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 border border-sky-400/60 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                تعديل أماكن الأزرار على الشاشة
              </button>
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
                className="py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 text-xs font-bold cursor-pointer transition-colors"
              >
                إعادة ضبط أماكن الأزرار
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-xs cursor-pointer"
          >
            تم الحفظ
          </button>
        </div>
      </div>
    </div>
  );
};

