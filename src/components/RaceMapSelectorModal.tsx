import React, { useEffect, useState } from 'react';
import { CheckCircle2, Flag, MapPin } from 'lucide-react';
import { RACE_MAPS, type RaceMapId } from '../game/raceMaps';
import { FullScreenShell, OVERLAY_CARD, artBackground, artByIndex } from './FullScreenShell';

interface RaceMapSelectorModalProps {
  open: boolean;
  selectedMapId: RaceMapId;
  errorMessage?: string;
  hongKongAssetMissing?: boolean;
  onSelectMap: (mapId: RaceMapId) => Promise<void>;
  onClose: () => void;
}

export const RaceMapSelectorModal: React.FC<RaceMapSelectorModalProps> = ({
  open,
  selectedMapId,
  errorMessage = '',
  hongKongAssetMissing = false,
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
    <FullScreenShell
      title="اختر خريطة السباق"
      subtitle="حمّل الساحة قبل بدء القيادة"
      icon={<MapPin className="w-5 h-5 text-sky-300" />}
      art="dunes"
      onClose={onClose}
      closeDisabled={loadingMapId !== null}
      ariaLabel="اختيار خريطة السباق"
    >
      <div className="max-w-6xl mx-auto">
        {(error || errorMessage) && (
          <p role="alert" className="mb-3 rounded-xl border border-rose-400/40 bg-rose-950/60 p-3 text-xs text-rose-100">
            تعذّر تحميل الخريطة: {error || errorMessage}
          </p>
        )}
        {hongKongAssetMissing && selectedMapId === 'hongkong' && (
          <p className="mb-3 rounded-xl border border-amber-400/40 bg-amber-950/55 p-3 text-xs text-amber-100 leading-5">
            ملاحظة: ملف <strong>assets/hongkong_city.glb</strong> غير موجود في المستودع المستورد حالياً، لذلك تم تشغيل مسار هونج كونج البديل بناطحات السحاب والإضاءة الليلية بدون أخطاء. بمجرد رفع ملف <strong>hongkong_city.glb</strong> داخل مجلد <strong>assets/</strong> سيتم تحميله تلقائياً.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {RACE_MAPS.map((map, index) => {
            const selected = selectedMapId === map.id;
            const loading = loadingMapId === map.id;
            return (
              <button
                key={map.id}
                type="button"
                onClick={() => void selectMap(map.id)}
                disabled={loadingMapId !== null}
                className={`group relative overflow-hidden rounded-2xl border-2 min-h-[170px] sm:min-h-[220px] p-3 sm:p-4 text-right flex flex-col justify-between shadow-xl transition-transform hover:scale-[1.02] cursor-pointer disabled:opacity-60 ${
                  selected ? 'border-sky-400' : 'border-white/20'
                }`}
                style={artBackground(artByIndex(index + 2), OVERLAY_CARD)}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-black/45 text-[10px] font-bold text-slate-100">
                    {map.regionAr}
                  </span>
                  {loading ? (
                    <span className="text-[11px] font-bold text-sky-200">تحميل...</span>
                  ) : selected ? (
                    <CheckCircle2 className="h-5 w-5 text-sky-300" />
                  ) : (
                    <Flag className="h-5 w-5 text-slate-200" />
                  )}
                </div>
                <div>
                  <span className="block text-sm sm:text-lg font-black text-white drop-shadow">
                    {index + 1}. {map.nameAr}
                  </span>
                  <span className="mt-1 block text-[11px] sm:text-xs text-slate-200/90 leading-5">
                    {map.descAr}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </FullScreenShell>
  );
};
