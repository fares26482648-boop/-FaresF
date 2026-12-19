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
      <div className="hud-surface w-full max-w-lg rounded-xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[84dvh]">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-sky-300" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">اختر خريطة السباق</h2>
              <p className="text-[10px] text-slate-300">حمّل الساحة قبل بدء القيادة</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loadingMapId !== null}
            className="w-8 h-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 disabled:opacity-50 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 overflow-y-auto">
          {(error || errorMessage) && (
            <p role="alert" className="mb-3 rounded-xl border border-rose-400/40 bg-rose-950/40 p-2.5 text-xs text-rose-200">
              تعذّر تحميل الخريطة: {error || errorMessage}
            </p>
          )}
          <div className="grid grid-cols-1 gap-2">
            {RACE_MAPS.map((map, index) => {
              const selected = selectedMapId === map.id;
              const loading = loadingMapId === map.id;
              return (
                <button
                  key={map.id}
                  type="button"
                  onClick={() => void selectMap(map.id)}
                  disabled={loadingMapId !== null}
                  className={`group w-full rounded-xl border p-3 text-right transition-colors cursor-pointer disabled:opacity-60 ${selected ? 'border-sky-400 bg-sky-500/15' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-700 text-base">🏙️</span>
                      <div className="min-w-0">
                        <span className="block text-xs sm:text-sm font-bold text-white truncate">{index + 1}. {map.nameAr}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-300 truncate">{map.regionAr} · {map.descAr}</span>
                      </div>
                    </div>
                    {loading ? <span className="text-[10px] text-sky-200 shrink-0">تحميل...</span> : selected ? <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" /> : <Flag className="h-4 w-4 text-slate-400 shrink-0" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
