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
      <div className="hud-surface w-full max-w-sm rounded-2xl overflow-hidden border border-sky-400/30">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-sky-300" />
            <h2 className="text-base font-bold text-white">إعدادات اللعبة</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 flex items-center justify-center text-slate-200 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 text-center space-y-3">
          <div className="text-3xl">✨</div>
          <div className="text-sm font-black text-white">أعلى جودة رسومية مفعّلة تلقائياً</div>
          <p className="text-xs leading-6 text-slate-300">
            تبدأ اللعبة بأعلى جودة مناسبة، وتراقب الأداء لتخفّض دقة العرض أو التفاصيل البعيدة مؤقتاً عند الضغط، ثم تستعيدها تدريجياً للحفاظ على سلاسة اللعب.
          </p>
        </div>
        <div className="px-5 py-3 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
