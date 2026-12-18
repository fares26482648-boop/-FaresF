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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {RACE_MAPS.map((map) => {
              const selected = selectedMapId === map.id;
              const loading = loadingMapId === map.id;
              return (
                <article
                  key={map.id}
                  className={`p-4 rounded-xl border bg-white/[0.04] flex flex-col justify-between gap-4 ${
                    selected ? 'border-sky-400/70' : 'border-white/12'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="text-sky-300 flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {map.regionAr}
                      </span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-label="الخريطة المختارة" />}
                    </div>
                    <h3 className="text-base font-bold text-white mt-1">{map.nameAr}</h3>
                    <p className="text-xs text-slate-300 mt-1">{map.descAr}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void selectMap(map.id)}
                    disabled={loadingMapId !== null}
                    className="px-4 py-2 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{loading ? 'جاري تحميل الخريطة...' : selected ? 'الخريطة المختارة' : 'اختيار وتحميل'}</span>
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
