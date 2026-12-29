import React from 'react';
import { Sparkles } from 'lucide-react';
import {
  ControlSettings,
  GraphicsSettings,
  getGraphicsPresetOverrides,
} from '../game/types';
import { FullScreenShell } from './FullScreenShell';
import {
  VPN_PRICE_EGP_PER_DAY,
  makeVpnCode,
  redeemVpnCode,
  vpnDaysLeft,
  vpnWhatsappUrl,
} from '../game/vpnAccess';

interface SettingsModalProps {
  open: boolean;
  settings: GraphicsSettings;
  controlSettings: ControlSettings;
  onChange: (next: GraphicsSettings) => void;
  onControlSettingsChange: (next: ControlSettings) => void;
  onEnterLayoutEdit: () => void;
  /** Admin-only VPN speed switch; omitted for normal players. */
  adminVpn?: { enabled: boolean; onChange: (next: boolean) => void };
  /** Current player, needed for the paid speed-boost row. */
  playerId?: string;
  playerName?: string;
  onVpnPaidChange?: (active: boolean) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, adminVpn, playerId, playerName, onVpnPaidChange, settings, onChange }) => {
  const [codeInput, setCodeInput] = React.useState('');
  const [daysLeft, setDaysLeft] = React.useState(0);
  const [msg, setMsg] = React.useState('');
  const [genId, setGenId] = React.useState('');
  const [genDays, setGenDays] = React.useState('1');
  const [genOut, setGenOut] = React.useState('');
  React.useEffect(() => {
    if (open && playerId) setDaysLeft(vpnDaysLeft(playerId));
  }, [open, playerId]);
  if (!open) return null;

  return (
    <FullScreenShell
      title="إعدادات اللعبة"
      subtitle="الجودة والأداء"
      icon={<Sparkles className="w-5 h-5 text-sky-300" />}
      art="sky"
      onClose={onClose}
      ariaLabel="إعدادات اللعبة"
    >
      <div className="w-full max-w-lg mx-auto mt-4 sm:mt-8 rounded-2xl border border-sky-400/25 bg-[#07121f]/85 backdrop-blur-md p-5 sm:p-7 text-center space-y-4 shadow-2xl">
        <div className="space-y-1">
          <div className="text-base sm:text-lg font-black text-white">إعدادات الرسوم والأداء</div>
          <p className="text-xs leading-5 text-slate-300">
            اختر مستوى الجودة المناسب لجهازك. وضع الواقعية الخارقة يفعّل أعلى دقة للظلال والانعكاسات ومدى الرؤية.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-right space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">جودة الرسوم</span>
            <span className="text-[11px] font-semibold text-sky-300">
              {settings.quality === 'extreme'
                ? 'واقعية خارقة'
                : settings.quality === 'ultra'
                  ? 'فائق'
                  : settings.quality === 'high'
                    ? 'عالي'
                    : settings.quality === 'medium'
                      ? 'متوسط'
                      : 'منخفض'}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {([
              ['low', 'منخفض'],
              ['medium', 'متوسط'],
              ['high', 'عالي'],
              ['ultra', 'فائق'],
              ['extreme', 'خارقة'],
            ] as const).map(([preset, label]) => {
              const active = settings.quality === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    const overrides = getGraphicsPresetOverrides(preset);
                    onChange({
                      ...settings,
                      ...overrides,
                    });
                  }}
                  className={`rounded-lg px-1 py-2 text-[10px] sm:text-[11px] font-bold cursor-pointer border transition-colors whitespace-nowrap ${
                    active
                      ? preset === 'extreme'
                        ? 'bg-amber-500 border-amber-200 text-[#07121f]'
                        : 'bg-sky-500 border-sky-200 text-white'
                      : 'bg-black/30 border-white/10 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <label className="flex items-center justify-between gap-3 pt-1.5 border-t border-white/10 text-xs text-slate-200 cursor-pointer">
            <span>حماية الأداء التلقائية (تخفيف الحمل عند هبوط الفريمات)</span>
            <input
              type="checkbox"
              checked={settings.adaptiveQuality}
              onChange={(e) => onChange({ ...settings, adaptiveQuality: e.target.checked })}
              className="w-4 h-4 accent-sky-500 shrink-0"
            />
          </label>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-right">
          <div className="text-xs font-bold text-white mb-1.5">الطقس (في القيادة الحرة)</div>
          <div className="grid grid-cols-4 gap-1.5">
            {([
              ['auto', 'تلقائي'],
              ['clear', 'صافي'],
              ['rain', 'مطر'],
              ['sandstorm', 'عاصفة رملية'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChange({ ...settings, weatherMode: mode })}
                className={`rounded-lg px-1 py-1.5 text-[10px] font-extrabold cursor-pointer border ${
                  settings.weatherMode === mode
                    ? 'bg-sky-500 border-sky-200 text-white'
                    : 'bg-black/30 border-white/15 text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-1 text-[9px] text-slate-400">في الرومات الجماعية الطقس صافي للجميع لتجنب التقطيع.</div>
        </div>
        {adminVpn && (
          <label className="flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-right cursor-pointer">
            <span className="text-sm font-bold text-white">VPN</span>
            <input
              type="checkbox"
              checked={adminVpn.enabled}
              onChange={(e) => adminVpn.onChange(e.target.checked)}
              className="w-5 h-5 accent-sky-500"
            />
          </label>
        )}
        {playerId && !adminVpn && (
          <div className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">
                تعزيز السرعة · {VPN_PRICE_EGP_PER_DAY} ج/يوم
                {daysLeft > 0 ? ` · متبقي ${daysLeft} يوم` : ''}
              </span>
              <a
                href={vpnWhatsappUrl(playerId, playerName || '')}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
              >
                اشترك
              </a>
            </div>
            <div className="flex items-center gap-1.5" dir="ltr">
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="CODE"
                className="flex-1 min-w-0 rounded bg-black/40 border border-white/15 px-2 py-0.5 text-white text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  const ok = redeemVpnCode(playerId, codeInput);
                  setMsg(ok ? 'تم التفعيل ✓' : 'كود غير صحيح أو منتهي');
                  if (ok) {
                    setDaysLeft(vpnDaysLeft(playerId));
                    onVpnPaidChange?.(true);
                    setCodeInput('');
                  }
                }}
                className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold"
              >
                تفعيل
              </button>
            </div>
            {msg && <div className="text-[10px] text-amber-200">{msg}</div>}
          </div>
        )}
        {adminVpn && (
          <div className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 space-y-1.5" dir="ltr">
            <div className="flex items-center gap-1.5">
              <input value={genId} onChange={(e) => setGenId(e.target.value.trim())} placeholder="FR-XXXXXX" className="flex-1 min-w-0 rounded bg-black/40 border border-white/15 px-2 py-0.5 text-white" />
              <input value={genDays} onChange={(e) => setGenDays(e.target.value)} className="w-10 rounded bg-black/40 border border-white/15 px-1 py-0.5 text-white text-center" />
              <button
                type="button"
                onClick={() => setGenOut(genId ? makeVpnCode(genId, Number(genDays) || 1) : '')}
                className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold"
              >
                كود
              </button>
            </div>
            {genOut && <div className="font-mono text-emerald-300 select-all">{genOut}</div>}
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          className="mt-2 px-8 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm cursor-pointer"
        >
          تمام
        </button>
      </div>
    </FullScreenShell>
  );
};
