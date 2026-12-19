import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flag, MapPin, Target, Trophy } from 'lucide-react';
import {
  DIFFICULTY_CONFIGS,
  formatEgp,
  GOVERNORATE_MISSIONS,
  RACE_TRACKS,
} from '../game/racesAndMissions';
import { RaceDifficulty } from '../game/types';
import { FullScreenShell, OVERLAY_CARD, artBackground, artByIndex } from './FullScreenShell';

interface RacesAndMissionsModalProps {
  open: boolean;
  initialTab?: 'races' | 'missions';
  difficulty: RaceDifficulty;
  completedMissionIds: string[];
  onDifficultyChange: (d: RaceDifficulty) => void;
  onStartRace: (trackId: string, difficulty: RaceDifficulty) => Promise<void>;
  onStartMission: (missionId: string) => void;
  onClose: () => void;
}

export const RacesAndMissionsModal: React.FC<RacesAndMissionsModalProps> = ({
  open,
  initialTab = 'races',
  difficulty,
  completedMissionIds,
  onDifficultyChange,
  onStartRace,
  onStartMission,
  onClose,
}) => {
  const [tab, setTab] = useState<'races' | 'missions'>(initialTab);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [raceError, setRaceError] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setRaceError('');
      setLoadingTrackId(null);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const diffCfg = DIFFICULTY_CONFIGS[difficulty];

  return (
    <FullScreenShell
      title="السباقات والمهمات"
      subtitle="المهمات والقيادة الحرة وسباقات الأونلاين"
      icon={<Trophy className="w-5 h-5 text-[#ffd24a]" />}
      art="pyramids"
      onClose={onClose}
      closeDisabled={loadingTrackId !== null}
      ariaLabel="السباقات والمهمات"
      headerExtra={
        <div className="flex rounded-xl border border-white/20 bg-black/35 p-0.5 text-[11px] sm:text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('races')}
            className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 ${
              tab === 'races' ? 'bg-[#0ea5e9] text-white' : 'text-slate-200 hover:text-white'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>سباقات البوتات (0)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('missions')}
            className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 ${
              tab === 'missions' ? 'bg-amber-500 text-[#08121f]' : 'text-slate-200 hover:text-white'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>المهمات ({GOVERNORATE_MISSIONS.length})</span>
          </button>
        </div>
      }
    >
      <div className="max-w-6xl mx-auto space-y-3">
        {tab === 'races' ? (
          <div className="rounded-2xl border border-white/15 bg-[#07121f]/80 backdrop-blur-md p-8 sm:p-12 text-center space-y-2 shadow-2xl">
            <Flag className="w-10 h-10 text-sky-400/80 mx-auto" />
            <div className="text-base font-bold text-white">تمت إزالة جميع السباقات ضد البوتات</div>
            <p className="text-xs sm:text-sm text-slate-300">تم تعطيل سباقات البوتات نهائيًا. المتاح هو اللعب الحر، المهمات، وسباقات الأونلاين مع لاعبين حقيقيين.</p>
          </div>
        ) : GOVERNORATE_MISSIONS.length === 0 ? (
          <div className="rounded-2xl border border-white/15 bg-[#07121f]/80 backdrop-blur-md p-8 sm:p-12 text-center space-y-2 shadow-2xl">
            <Target className="w-10 h-10 text-amber-400/80 mx-auto" />
            <div className="text-base font-bold text-white">لا توجد مهمات حالياً</div>
            <p className="text-xs sm:text-sm text-slate-300">
              ستظهر المهمات هنا عند إضافة مسارات جديدة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
            {GOVERNORATE_MISSIONS.map((m, index) => {
              const done = completedMissionIds.includes(m.id);
              const reward = done ? m.replayRewardEgp : m.rewardEgp;
              return (
                <div
                  key={m.id}
                  className={`relative overflow-hidden rounded-2xl border-2 p-4 min-h-[210px] flex flex-col justify-between gap-3 shadow-xl transition-transform hover:scale-[1.01] ${
                    done ? 'border-emerald-400/60' : 'border-amber-400/40 hover:border-amber-400/80'
                  }`}
                  style={artBackground(artByIndex(index), OVERLAY_CARD)}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="text-amber-200 flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/45">
                        <MapPin className="w-3 h-3" /> {m.regionAr}
                      </span>
                      <span className="text-slate-100 font-telemetry flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/45">
                        <Clock className="w-3 h-3 text-sky-300" />
                        {m.timeLimitSec} ث
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-black text-white mt-2 flex items-center gap-1.5 drop-shadow">
                      {done && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                      <span>{m.titleAr}</span>
                    </h3>
                    <p className="text-xs text-slate-100/90 mt-1 leading-5">{m.descAr}</p>
                    <div className="text-[11px] text-slate-200 mt-1.5">
                      عدد النقاط: <b className="text-white">{m.checkpoints.length}</b>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/20">
                    <div>
                      <div className="text-[10px] text-slate-200">
                        {done ? 'مكافأة إعادة المهمة' : 'مكافأة الإنجاز'}
                      </div>
                      <div className="font-telemetry text-sm font-bold text-[#ffd24a]" dir="ltr">
                        {formatEgp(reward)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onStartMission(m.id);
                        onClose();
                      }}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08121f] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Target className="w-3.5 h-3.5" />
                      <span>{done ? 'إعادة المهمة' : 'ابدأ المهمة'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </FullScreenShell>
  );
};
