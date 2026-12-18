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
          <div className="grid grid-cols-1 gap-3">
            {RACE_MAPS.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-center text-sm text-slate-300">تم حذف جميع الخرائط المستوردة من المستودع.</div>
          ) : RACE_MAPS.slice(0, 1).map((map, index) => {
              const selected = selectedMapId === map.id;
              const loading = loadingMapId === map.id;
              return (
                <button
                  key={map.id}
                  type="button"
                  onClick={() => void selectMap(map.id)}
                  disabled={loadingMapId !== null}
                  className={`group w-full rounded-2xl border p-4 text-right transition-colors cursor-pointer disabled:opacity-60 ${selected ? 'border-sky-400 bg-sky-500/15' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-700 text-xl">🏙️</span>
                      <div>
                        <span className="block text-sm font-bold text-white">{index + 1}. {map.nameAr}</span>
                        <span className="mt-1 block text-xs text-slate-300">{map.regionAr} · {map.descAr}</span>
                      </div>
                    </div>
                    {loading ? <span className="text-xs text-sky-200">جارٍ التحميل...</span> : selected ? <CheckCircle2 className="h-5 w-5 text-sky-300" /> : <Flag className="h-5 w-5 text-slate-400" />}
                  </div>
                  <div className="mt-3 text-xs text-slate-400">الخريطة الأصلية · الحفاظ على النِّسب والأبعاد دون تمديد</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
