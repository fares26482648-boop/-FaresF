import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flag, MapPin, Target, Trophy, X } from 'lucide-react';
import {
  DIFFICULTY_CONFIGS,
  formatEgp,
  GOVERNORATE_MISSIONS,
  RACE_TRACKS,
} from '../game/racesAndMissions';
import { RaceDifficulty } from '../game/types';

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="السباقات والمهمات"
    >
      <div className="hud-surface w-full max-w-2xl rounded-xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[86dvh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#ffd24a]" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">السباقات والمهمات</h2>
              <p className="hidden sm:block text-[10px] text-slate-300">
                اختر الحلبة ومستوى المنافسة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex rounded-lg border border-white/15 bg-white/[0.04] p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setTab('races')}
                className={`px-2.5 py-1 rounded-md cursor-pointer flex items-center gap-1 ${
                  tab === 'races' ? 'bg-[#0ea5e9] text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Flag className="w-3 h-3" />
                <span>السباقات ({RACE_TRACKS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('missions')}
                className={`px-2.5 py-1 rounded-md cursor-pointer flex items-center gap-1 ${
                  tab === 'missions' ? 'bg-amber-500 text-[#08121f]' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Target className="w-3 h-3" />
                <span>المهمات ({GOVERNORATE_MISSIONS.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={loadingTrackId !== null}
              className="w-8 h-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-200 disabled:opacity-50 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-4 overflow-y-auto space-y-3">
          {tab === 'races' ? (
            <>
              {raceError && (
                <p role="alert" className="rounded-xl border border-rose-400/40 bg-rose-950/40 p-3 text-sm text-rose-200">
                  تعذّر بدء السباق: {raceError}
                </p>
              )}
              {/* Difficulty Selector */}
              <div className="p-2.5 rounded-xl border border-white/10 bg-white/[0.03]">
                <div className="text-[11px] font-bold text-slate-200 mb-1.5">
                  مستوى المنافسين ومضاعف الجائزة
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['easy', 'medium', 'hard'] as RaceDifficulty[]).map((d) => {
                    const cfg = DIFFICULTY_CONFIGS[d];
                    const active = difficulty === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onDifficultyChange(d)}
                        className={`p-1.5 sm:p-2 rounded-lg border text-center transition-all cursor-pointer ${
                          active
                            ? d === 'hard'
                              ? 'bg-rose-950/70 border-rose-400 text-white'
                              : d === 'medium'
                                ? 'bg-amber-950/70 border-amber-400 text-white'
                                : 'bg-emerald-950/70 border-emerald-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="text-xs font-black">{cfg.labelAr}</div>
                        <div className="text-[9px] opacity-85 mt-0.5 truncate">{cfg.descAr}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tracks Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {RACE_TRACKS.map((track) => {
                  const firstPrize = Math.round(track.basePrizeEgp * diffCfg.rewardMult);
                  return (
                    <div
                      key={track.id}
                      className="p-3 rounded-xl border border-white/12 bg-white/[0.04] hover:border-sky-400/50 transition-colors flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                          <span className="text-sky-300 flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> {track.regionAr}
                          </span>
                          <span className="text-slate-400 font-telemetry">{track.distanceLabelAr}</span>
                        </div>
                        <h3 className="text-sm font-bold text-white mt-0.5">{track.nameAr}</h3>
                        <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">{track.descAr}</p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                        <div>
                          <div className="text-[9px] text-slate-400">جائزة الأول</div>
                          <div className="font-telemetry text-xs font-bold text-emerald-300" dir="ltr">
                            {formatEgp(firstPrize)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setLoadingTrackId(track.id);
                            setRaceError('');
                            void onStartRace(track.id, difficulty)
                              .then(onClose)
                              .catch((error: unknown) => {
                                setRaceError(error instanceof Error ? error.message : String(error));
                              })
                              .finally(() => setLoadingTrackId(null));
                          }}
                          disabled={loadingTrackId !== null}
                          className="px-3 py-1.5 rounded-lg bg-[#0ea5e9] hover:bg-[#0284c7] text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          <Flag className="w-3 h-3" />
                          <span>{loadingTrackId === track.id ? 'تحميل...' : 'ابدأ'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : GOVERNORATE_MISSIONS.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center space-y-2">
              <Target className="w-8 h-8 text-amber-400/70 mx-auto" />
              <div className="text-sm font-bold text-white">لا توجد مهمات حالياً</div>
              <p className="text-xs text-slate-400">
                ستظهر المهمات هنا عند إضافة مسارات جديدة.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {GOVERNORATE_MISSIONS.map((m) => {
                const done = completedMissionIds.includes(m.id);
                const reward = done ? m.replayRewardEgp : m.rewardEgp;
                return (
                  <div
                    key={m.id}
                    className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                      done
                        ? 'border-emerald-400/35 bg-emerald-950/20'
                        : 'border-amber-400/25 bg-white/[0.04] hover:border-amber-400/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                        <span className="text-amber-300 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {m.regionAr}
                        </span>
                        <span className="text-slate-300 font-telemetry flex items-center gap-1">
                          <Clock className="w-3 h-3 text-sky-300" />
                          {m.timeLimitSec} ث
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white mt-1 flex items-center gap-1.5">
                        {done && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                        <span>{m.titleAr}</span>
                      </h3>
                      <p className="text-xs text-slate-300 mt-1">{m.descAr}</p>
                      <div className="text-[11px] text-slate-400 mt-1.5">
                        عدد النقاط: <b className="text-slate-200">{m.checkpoints.length}</b>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <div>
                        <div className="text-[10px] text-slate-400">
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
      </div>
    </div>
  );
};
