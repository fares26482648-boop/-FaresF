import React from 'react';
import { X, Sparkles } from 'lucide-react';
import {
  ControlSettings,
  GraphicsSettings,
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

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات اللعبة"
    >
      <div className="hud-surface w-full max-w-xs rounded-2xl overflow-hidden border border-sky-400/30">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-300" />
            <h2 className="text-sm font-bold text-white">إعدادات اللعبة</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center text-slate-200 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="p-4 text-center space-y-2">
          <div className="text-2xl">✨</div>
          <div className="text-xs font-black text-white">أعلى جودة رسومية مفعّلة تلقائياً</div>
          <p className="text-[11px] leading-5 text-slate-300">
            تم إلغاء خانات تغيير الجرافيك وباقي الخيارات. اللعبة تضبط الجودة تلقائياً على أعلى إعداد متاح مع حماية الأداء.
          </p>
        </div>
        <div className="px-3.5 py-2.5 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
