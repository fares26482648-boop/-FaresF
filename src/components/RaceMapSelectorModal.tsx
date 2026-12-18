import React, { useEffect, useState } from 'react';
import { CheckCircle2, Flag, MapPin, X } from 'lucide-react';
import { RACE_MAPS, type RaceMapId } from '../game/raceMaps';

interface RaceMapSelectorModalProps {
  open: boolean;
  selectedMapId: RaceMapId;
  errorMessage?: string;
  onSelectMap: (mapId: RaceMapId) => Promise<void>;
  onClose: () => void;
}

export const RaceMapSelectorModal: React.FC<RaceMapSelectorModalProps> = ({
  open,
  selectedMapId,
  errorMessage = '',
  onSelectMap,
  onClose,
}) => {
  const [loadingMapId, setLoadingMapId] = useState<RaceMapId | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setLoadingMapId(null);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const selectMap = async (mapId: RaceMapId) => {
    setLoadingMapId(mapId);
    setError('');
    try {
      await onSelectMap(mapId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoadingMapId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="اختيار خريطة السباق"
    >
      <div className="hud-surface w-full max-w-4xl rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-5 h-5 text-sky-300" />
            <div>
              <h2 className="text-lg font-bold text-white">اختر خريطة السباق</h2>
              <p className="text-[11px] text-slate-300">حمّل ساحة السباق قبل بدء القيادة</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loadingMapId !== null}
            className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 disabled:opacity-50 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          {(error || errorMessage) && (
            <p role="alert" className="mb-4 rounded-xl border border-rose-400/40 bg-rose-950/40 p-3 text-sm text-rose-200">
              تعذّر تحميل الخريطة: {error || errorMessage}
            </p>
          )}
          <div className="rounded-2xl border border-amber-400/30 bg-amber-950/20 p-6 text-center">
            <div className="text-3xl mb-3">🛠️</div>
            <h3 className="text-base font-bold text-amber-200">الخرائط متوقفة مؤقتًا</h3>
            <p className="mt-2 text-sm leading-7 text-slate-300">
              تم تعطيل الخرائط الأربع من داخل اللعبة مؤقتًا. ملفاتها ومجسماتها ما زالت محفوظة في المستودع،
              والقيادة متاحة الآن في ساحة تدريب بديلة إلى أن نعيد تفعيل الخرائط.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white hover:bg-sky-500 cursor-pointer"
            >
              رجوع
            </button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
