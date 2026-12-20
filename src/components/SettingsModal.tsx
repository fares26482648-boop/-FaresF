import React from 'react';
import { Sparkles } from 'lucide-react';
import {
  ControlSettings,
  GraphicsSettings,
} from '../game/types';
import { FullScreenShell } from './FullScreenShell';

interface SettingsModalProps {
  open: boolean;
  settings: GraphicsSettings;
  controlSettings: ControlSettings;
  onChange: (next: GraphicsSettings) => void;
  onControlSettingsChange: (next: ControlSettings) => void;
  onEnterLayoutEdit: () => void;
  /** Admin-only VPN speed switch; omitted for normal players. */
  adminVpn?: { enabled: boolean; onChange: (next: boolean) => void };
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, adminVpn }) => {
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
      <div className="w-full max-w-lg mx-auto mt-4 sm:mt-10 rounded-2xl border border-sky-400/30 bg-[#07121f]/80 backdrop-blur-md p-6 sm:p-8 text-center space-y-3 shadow-2xl">
        <div className="text-4xl">✨</div>
        <div className="text-base sm:text-lg font-black text-white">أعلى جودة رسومية مفعّلة تلقائياً</div>
        <p className="text-xs sm:text-sm leading-6 text-slate-200">
          تم إلغاء خانات تغيير الجرافيك وباقي الخيارات. اللعبة تضبط الجودة تلقائياً على أعلى إعداد متاح مع حماية الأداء.
        </p>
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
