import React, { useEffect, useMemo, useState } from 'react';
import { artBackground } from './FullScreenShell';
import type { User } from 'firebase/auth';
import {
  Ban,
  Car,
  Check,
  CloudUpload,
  Copy,
  Database,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlock,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { CARS_CATALOG } from '../game/carsCatalog';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  formatEgp,
  GOVERNORATE_MISSIONS,
  INITIAL_MONEY_EGP,
  RACE_TRACKS,
} from '../game/racesAndMissions';
import {
  ADMIN_EMAIL,
  adminCreatePlayerAccount,
  adminDeletePlayerAccount,
  adminSetPlayerBanned,
  adminSyncGameConfig,
  adminUpdatePlayerMoney,
  adminUpdatePlayerBalances,
  fetchGameConfig,
  isAdminUser,
  subscribeAllPlayerAccounts,
  type GameConfigDoc,
  type PlayerAccountDoc,
} from '../game/playerAccounts';

function normalizeDigits(raw: string): string {
  return (raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function parseMoneyInput(raw: string): number | null {
  const digitsOnly = normalizeDigits(raw).replace(/[^0-9]/g, '');
  if (!digitsOnly) return null;
  const parsed = Number(digitsOnly);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.min(1_000_000_000_000, Math.round(parsed));
}

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  authUser: User | null;
  authBusy: boolean;
  authError: string;
  onAdminSignIn: () => void;
  onAdminSignOut: () => void;
  currentPlayerId: string;
  currentRacerName: string;
  currentMoneyEgp: number;
  onActivePlayerMoneyUpdated: (newMoneyEgp: number, nextAdminSeq: number) => void;
  onActivatePlayerAccount: (account: PlayerAccountDoc) => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  open,
  onClose,
  authUser,
  authBusy,
  authError,
  onAdminSignIn,
  onAdminSignOut,
  currentPlayerId,
  currentRacerName,
  currentMoneyEgp,
  onActivePlayerMoneyUpdated,
  onActivatePlayerAccount,
}) => {
  const isAdmin = isAdminUser(authUser);

  const [players, setPlayers] = useState<PlayerAccountDoc[]>([]);
  const [gameConfig, setGameConfig] = useState<GameConfigDoc | null>(null);
  const [syncingConfig, setSyncingConfig] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [poundDrafts, setPoundDrafts] = useState<Record<string, string>>({});
  const [dbInfoOpen, setDbInfoOpen] = useState(false);
  const [banReasonDrafts, setBanReasonDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerMoney, setNewPlayerMoney] = useState(String(INITIAL_MONEY_EGP));
  const [activateOnCreate, setActivateOnCreate] = useState(!currentPlayerId);
  const [creatingPlayer, setCreatingPlayer] = useState(false);

  useEffect(() => {
    if (!open || !isAdmin) return;
    setLoading(true);
    setError('');
    const unsub = subscribeAllPlayerAccounts(
      (list) => {
        setPlayers(list);
        setLoading(false);
      },
      () => {
        setError('تعذر تحميل قائمة اللاعبين. تأكد من صلاحية الحساب.');
        setLoading(false);
      }
    );

    let active = true;
    void fetchGameConfig().then(async (cfg) => {
      if (!active) return;
      if (cfg && cfg.carsCount === CARS_CATALOG.length && cfg.tracksCount === RACE_TRACKS.length) {
        setGameConfig(cfg);
      } else if (authUser?.email) {
        try {
          const synced = await adminSyncGameConfig(authUser.email);
          if (active) setGameConfig(synced);
        } catch {
          if (active && cfg) setGameConfig(cfg);
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [open, isAdmin, authUser?.email]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = !q
      ? players
      : players.filter(
          (p) =>
            p.displayName.toLowerCase().includes(q) ||
            p.playerId.toLowerCase().includes(q)
        );
    if (!currentPlayerId) return matched;
    return [...matched].sort((a, b) => {
      if (a.playerId === currentPlayerId && b.playerId !== currentPlayerId) return -1;
      if (b.playerId === currentPlayerId && a.playerId !== currentPlayerId) return 1;
      return 0;
    });
  }, [players, searchQuery, currentPlayerId]);

  const stats = useMemo(() => {
    let bannedCount = 0;
    let totalMoney = 0;
    let totalPounds = 0;
    let totalRaces = 0;
    for (const p of players) {
      if (p.banned) bannedCount++;
      totalMoney += p.moneyEgp || 0;
      totalPounds += p.egyptianPoundBalance || 0;
      totalRaces += p.racesCompleted || 0;
    }
    return {
      total: players.length,
      active: players.length - bannedCount,
      banned: bannedCount,
      totalMoney,
      totalPounds,
      totalRaces,
    };
  }, [players]);

  const carLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of CARS_CATALOG) {
      map.set(c.id, c.arLabel);
    }
    return map;
  }, []);

  if (!open) return null;

  const flashNotice = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(''), 2600);
  };

  const handleCopyId = async (playerId: string) => {
    try {
      await navigator.clipboard.writeText(playerId);
      setCopiedId(playerId);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSyncGameConfig = async () => {
    if (!authUser?.email) return;
    setSyncingConfig(true);
    setError('');
    try {
      const synced = await adminSyncGameConfig(authUser.email);
      setGameConfig(synced);
      flashNotice(
        `تم تحديث بيانات اللعبة على Firebase (${synced.carsCount} سيارة · ${synced.tracksCount} سباق · ${synced.missionsCount} مهمة)`
      );
    } catch {
      setError('فشل رفع بيانات اللعبة إلى Firebase. تأكد من نشر قواعد Firestore.');
    } finally {
      setSyncingConfig(false);
    }
  };

  const formatAdminError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (raw === 'PLAYER_ID_EXISTS') return 'كود اللاعب هذا مستخدم بالفعل، حاول مرة أخرى.';
    if (raw.includes('PERMISSION_DENIED') || raw.includes('permission')) {
      return `صلاحيات قاعدة البيانات رفضت الطلب. تأكد أن حسابك (${ADMIN_EMAIL}) مسجل كمدير.`;
    }
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed?.error) return `${fallback} (${parsed.error})`;
    } catch {
      // plain string error
    }
    return fallback;
  };

  const handleCreatePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPlayerName.trim().slice(0, 32);
    const parsedMoney = parseMoneyInput(newPlayerMoney);
    if (!cleanName || parsedMoney === null) {
      setError('اكتب اسم اللاعب والرصيد المبدئي بشكل صحيح.');
      return;
    }
    setCreatingPlayer(true);
    setError('');
    try {
      const created = await adminCreatePlayerAccount({
        displayName: cleanName,
        moneyEgp: parsedMoney,
      });
      setNewPlayerName('');
      setNewPlayerMoney(String(INITIAL_MONEY_EGP));
      setCreateOpen(false);
      if (activateOnCreate) {
        onActivatePlayerAccount(created);
        flashNotice(`تم إنشاء وتفعيل حساب ${created.displayName} (${created.playerId}) برصيد ${formatEgp(created.moneyEgp)}`);
      } else {
        flashNotice(`تم إنشاء حساب ${created.displayName} (${created.playerId}) برصيد ${formatEgp(created.moneyEgp)}`);
      }
    } catch (err) {
      setError(formatAdminError(err, 'تعذر إنشاء حساب اللاعب الجديد.'));
    } finally {
      setCreatingPlayer(false);
    }
  };

  const handleSaveBalances = async (player: PlayerAccountDoc) => {
    const coins = parseMoneyInput(moneyDrafts[player.playerId] ?? String(player.moneyEgp));
    const pounds = parseMoneyInput(poundDrafts[player.playerId] ?? String(player.egyptianPoundBalance ?? 0));
    if (coins === null || pounds === null) {
      setError('اكتب قيمة العملات وقيمة الجنيه بالأرقام قبل الحفظ.');
      return;
    }
    setBusyId(player.playerId);
    setError('');
    try {
      const updated = await adminUpdatePlayerBalances(player, { moneyEgp: coins, egyptianPoundBalance: pounds });
      if (player.playerId === currentPlayerId) {
        onActivePlayerMoneyUpdated(updated.moneyEgp, updated.adminMoneySeq);
      }
      setMoneyDrafts((prev) => {
        const next = { ...prev };
        delete next[player.playerId];
        return next;
      });
      setPoundDrafts((prev) => {
        const next = { ...prev };
        delete next[player.playerId];
        return next;
      });
      flashNotice(
        `تم حفظ ${player.displayName}: ${updated.moneyEgp.toLocaleString('en-US')} عملات · ${updated.egyptianPoundBalance.toLocaleString('en-US')} جنيه`
      );
    } catch (err) {
      setError(formatAdminError(err, 'فشل حفظ الرصيدين، حاول مرة أخرى.'));
    } finally {
      setBusyId(null);
    }
  };

  const CONTEST_PRIZE_POUNDS = 500;
  const contestTop = [...players]
    .filter((p) => !p.banned)
    .sort((a, b) => b.moneyEgp - a.moneyEgp)
    .slice(0, 3);

  const handleAwardContest = async (winner: PlayerAccountDoc) => {
    setBusyId(winner.playerId);
    setError('');
    try {
      const updated = await adminUpdatePlayerBalances(winner, {
        egyptianPoundBalance: (winner.egyptianPoundBalance ?? 0) + CONTEST_PRIZE_POUNDS,
      });
      if (winner.playerId === currentPlayerId) {
        onActivePlayerMoneyUpdated(updated.moneyEgp, updated.adminMoneySeq);
      }
      flashNotice(`🏆 فاز ${winner.displayName} بمسابقة الأغنى: +${CONTEST_PRIZE_POUNDS} جنيه مصري`);
    } catch (err) {
      setError(formatAdminError(err, 'تعذر منح جائزة المسابقة.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveMoney = async (player: PlayerAccountDoc, overrideVal?: number) => {
    let raw: number | null;
    if (overrideVal !== undefined) {
      raw = Math.max(0, Math.min(1_000_000_000_000, Math.round(overrideVal)));
    } else {
      raw = parseMoneyInput(moneyDrafts[player.playerId] ?? String(player.moneyEgp));
      if (raw === null) {
        setError('اكتب قيمة الرصيد بالأرقام أولاً أو اضغط زر تصفير.');
        return;
      }
    }
    setBusyId(player.playerId);
    setError('');
    try {
      const updated = await adminUpdatePlayerMoney(player, raw);
      if (player.playerId === currentPlayerId) {
        onActivePlayerMoneyUpdated(updated.moneyEgp, updated.adminMoneySeq);
      }
      setMoneyDrafts((prev) => {
        const next = { ...prev };
        delete next[player.playerId];
        return next;
      });
      flashNotice(
        player.playerId === currentPlayerId
          ? `تم تحديث رصيد حسابك (${player.displayName}) إلى ${formatEgp(updated.moneyEgp)} وتطبيقه فوراً في اللعبة`
          : `تم تحديث رصيد ${player.displayName} (${player.playerId}) إلى ${formatEgp(updated.moneyEgp)}`
      );
    } catch (err) {
      setError(formatAdminError(err, 'فشل تحديث الرصيد، حاول مرة أخرى.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleBan = async (player: PlayerAccountDoc) => {
    setBusyId(player.playerId);
    setError('');
    try {
      const nextBan = !player.banned;
      const reason = nextBan ? (banReasonDrafts[player.playerId] || 'مخالفة قوانين اللعبة') : '';
      await adminSetPlayerBanned(player, nextBan, reason);
      flashNotice(
        nextBan
          ? `تم حظر حساب ${player.displayName} (${player.playerId})`
          : `تم فك الحظر عن ${player.displayName}`
      );
    } catch (err) {
      setError(formatAdminError(err, 'تعذر تغيير حالة الحظر.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (player: PlayerAccountDoc) => {
    setBusyId(player.playerId);
    setError('');
    try {
      await adminDeletePlayerAccount(player.playerId);
      setConfirmDeleteId(null);
      flashNotice(`تم حذف سجل ${player.displayName}`);
    } catch (err) {
      setError(formatAdminError(err, 'تعذر حذف الحساب.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-center"
      style={artBackground('nile')}
      dir="rtl"
    >
      <div className="w-full h-full max-w-5xl mx-auto flex flex-col overflow-hidden bg-[#071320]/85 backdrop-blur-md sm:border-x border-sky-400/35 shadow-2xl">
        {/* Header */}
        <header className="px-3.5 py-2.5 sm:px-4 sm:py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-[#050d17]">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 text-[#38bdf8] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-white truncate">
                قاعدة بيانات اللعبة واللاعبين
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-400 truncate">
                جميع البيانات متزامنة مباشرة مع Firebase
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {authUser && (
              <button
                type="button"
                onClick={onAdminSignOut}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        {!isAdmin ? (
          <div className="p-8 text-center space-y-5 flex-1 flex flex-col items-center justify-center">
            {authUser ? (
              <>
                <ShieldAlert className="w-12 h-12 text-rose-400" />
                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-base font-black text-white">هذا الحساب غير مصرح له بالإدارة</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    لوحة التحكم متاحة فقط لحساب مالك اللعبة ({ADMIN_EMAIL}). الحساب الحالي: {authUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onAdminSignOut}
                  className="px-5 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer"
                >
                  تسجيل الخروج والتبديل
                </button>
              </>
            ) : (
              <>
                <ShieldCheck className="w-12 h-12 text-[#38bdf8]" />
                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-base font-black text-white">دخول مالك اللعبة (الإدارة)</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    سجّل دخولك بحساب المالك ({ADMIN_EMAIL}) لفتح قاعدة بيانات اللاعبين، مزامنة بيانات اللعبة، وتعديل الأموال أو حظر الحسابات.
                  </p>
                </div>
                {authError && (
                  <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3.5 py-2 max-w-sm">
                    {authError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={onAdminSignIn}
                  className="px-6 py-3 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-900 font-extrabold text-sm flex items-center gap-2.5 cursor-pointer"
                >
                  <span>{authBusy ? 'جاري تسجيل الدخول...' : 'دخول الإدارة بحساب Google'}</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Summary Strip, Game Config Sync & Search */}
            <div className="p-2.5 sm:p-3 border-b border-white/10 space-y-2 shrink-0">
              {contestTop.length > 0 && (
                <div className="rounded-lg border border-amber-400/40 bg-amber-950/25 p-2 text-[11px] text-amber-100 space-y-1">
                  <div className="font-black">🏆 مسابقة الأغنى — الجائزة {CONTEST_PRIZE_POUNDS} جنيه مصري</div>
                  {contestTop.map((p, i) => (
                    <div key={p.playerId} className="flex items-center justify-between gap-2">
                      <span>
                        {i + 1}. {p.displayName} <span className="text-slate-300 font-telemetry">({formatEgp(p.moneyEgp)})</span>
                      </span>
                      {i === 0 && (
                        <button
                          type="button"
                          disabled={busyId === p.playerId}
                          onClick={() => void handleAwardContest(p)}
                          className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold cursor-pointer disabled:opacity-50"
                        >
                          منح الجائزة
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                <div className="rounded-lg bg-white/5 border border-white/10 p-2">
                  <div className="text-[10px] text-slate-400">إجمالي اللاعبين</div>
                  <div className="text-base font-black text-white font-telemetry">{stats.total}</div>
                </div>
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-400/25 p-2">
                  <div className="text-[10px] text-emerald-300">نشطة / محظورة</div>
                  <div className="text-base font-black text-emerald-200 font-telemetry">
                    {stats.active} / <span className="text-rose-300">{stats.banned}</span>
                  </div>
                </div>
                <div className="rounded-lg bg-amber-500/10 border border-amber-400/25 p-2">
                  <div className="text-[10px] text-amber-300">إجمالي العملات / الجنيه</div>
                  <div className="text-[11px] sm:text-xs font-black text-amber-200 font-telemetry truncate" dir="ltr">
                    {stats.totalMoney.toLocaleString('en-US')} / {stats.totalPounds.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="rounded-lg bg-sky-500/10 border border-sky-400/25 p-2">
                  <div className="text-[10px] text-sky-300">السباقات المكتملة</div>
                  <div className="text-base font-black text-sky-200 font-telemetry">{stats.totalRaces}</div>
                </div>
              </div>

              {/* Database details */}
              <div className="rounded-xl border border-sky-400/30 bg-sky-950/25 text-xs">
                <button
                  type="button"
                  onClick={() => setDbInfoOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2 cursor-pointer text-sky-200 font-bold"
                >
                  <span className="inline-flex items-center gap-2"><Database className="w-4 h-4" /> تفاصيل قاعدة البيانات (Firebase Firestore)</span>
                  <span>{dbInfoOpen ? '▲' : '▼'}</span>
                </button>
                {dbInfoOpen && (
                  <div className="px-3.5 pb-3 space-y-2 text-slate-200" dir="ltr">
                    <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 font-telemetry text-[11px]">
                      <div>Project ID: <b className="text-white">{firebaseConfig.projectId}</b></div>
                      <div>Database ID: <b className="text-white break-all">{firebaseConfig.firestoreDatabaseId}</b></div>
                      <div>Auth domain: <b className="text-white">{firebaseConfig.authDomain}</b></div>
                      <div>Players loaded: <b className="text-white">{stats.total}</b> (active {stats.active}, banned {stats.banned})</div>
                      <div>Total coins (moneyEgp): <b className="text-amber-300">{stats.totalMoney.toLocaleString('en-US')}</b></div>
                      <div>Total pounds (egyptianPoundBalance): <b className="text-emerald-300">{stats.totalPounds.toLocaleString('en-US')}</b></div>
                      <div>Game config: <b className="text-white">{gameConfig ? `v${gameConfig.version} · ${gameConfig.carsCount} cars · ${gameConfig.tracksCount} tracks · ${gameConfig.missionsCount} missions` : 'not synced'}</b></div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[10px] font-telemetry border-collapse">
                        <thead>
                          <tr className="text-sky-300 text-left"><th className="p-1">Collection</th><th className="p-1">Purpose</th><th className="p-1">Main fields</th></tr>
                        </thead>
                        <tbody className="align-top">
                          <tr className="border-t border-white/10"><td className="p-1 text-white">playerAccounts/{'{playerId}'}</td><td className="p-1">Player wallet + progress. Admin edits both currencies here.</td><td className="p-1">displayName, <b className="text-amber-300">moneyEgp (coins)</b>, <b className="text-emerald-300">egyptianPoundBalance (pounds)</b>, banned, banReason, adminMoneySeq, selectedCarId, ownedCarIds, completedMissionIds, equippedUpgrades, ownedUpgrades, xp, driftBest, radarBestKmh, bestRaceTime, mpWins, racesCompleted, dailyLastClaimDate, dailyStreak, lastSeenMs</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">users/{'{uid}'}</td><td className="p-1">Private signed-in profile + cloud save</td><td className="p-1">displayName, moneyEgp, wins, races, selectedCarId, selectedColor, selectedRim, ownedCarIds, xp</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">presence/{'{playerId}'}</td><td className="p-1">Who is online right now</td><td className="p-1">uid, displayName, carId, status, roomCode, online, lastSeenMs</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">rooms/{'{code}'} (+ players)</td><td className="p-1">Multiplayer betting rooms</td><td className="p-1">hostUid, trackId, betEgp, potEgp, currencyType (coins | egp), maxPlayers, status, winnerUid</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">invites/{'{toUid_code}'}</td><td className="p-1">Direct race challenges</td><td className="p-1">fromUid, toUid, roomCode, betEgp, currencyType</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">gameConfig/{'{id}'}</td><td className="p-1">Cars / tracks / missions / starter money (admin-written)</td><td className="p-1">version, starterCarId, starterMoneyEgp, cars, tracks, missions</td></tr>
                          <tr className="border-t border-white/10"><td className="p-1 text-white">admins/{'{uid}'}</td><td className="p-1">Admin marker (server-managed, read-only)</td><td className="p-1">—</td></tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Rules: only verified admin emails can list/edit/ban/delete players; players can only sync their own progress. Admin page link: add <b>?admin=1</b> to the game address.
                    </div>
                  </div>
                )}
              </div>

              {/* Current Active In-Game Session Banner */}
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/25 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                {currentPlayerId ? (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                      <span className="text-slate-200 truncate">
                        حسابك المفتوح حالياً في اللعبة:{' '}
                        <b className="text-white">{currentRacerName || 'متسابق'}</b>{' '}
                        <span className="font-telemetry text-[#7dd3fc]" dir="ltr">({currentPlayerId})</span>
                      </span>
                    </div>
                    <span className="font-telemetry font-black text-amber-300">
                      {formatEgp(currentMoneyEgp)}
                    </span>
                  </>
                ) : (
                  <div className="text-amber-200 font-semibold">
                    لا يوجد حساب مفعّل في المتصفح حالياً — أنشئ حساباً أو اضغط «تفعيل في اللعبة» على أي لاعب بالأسفل.
                  </div>
                )}
              </div>

              {/* Global Game Catalog Sync Bar */}
              <div className="rounded-xl border border-sky-400/25 bg-sky-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-xs text-slate-200 space-y-0.5">
                  <div className="font-bold text-white">
                    بيانات اللعبة الأساسية (gameConfig/live)
                  </div>
                  <div className="text-[11px] text-slate-300 font-telemetry">
                    {gameConfig
                      ? `متزامن: ${gameConfig.carsCount} سيارة · ${gameConfig.tracksCount} سباق · ${gameConfig.missionsCount} مهمة · رصيد البداية ${formatEgp(gameConfig.starterMoneyEgp)}`
                      : `الكتالوج المحلي: ${CARS_CATALOG.length} سيارة · ${RACE_TRACKS.length} سباق · ${GOVERNORATE_MISSIONS.length} مهمة · البداية ${formatEgp(INITIAL_MONEY_EGP)}`}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={syncingConfig}
                  onClick={() => void handleSyncGameConfig()}
                  className="px-3.5 py-2 rounded-lg bg-[#0ea5e9] hover:bg-[#38bdf8] disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>{syncingConfig ? 'جاري الرفع...' : 'تحديث بيانات اللعبة على Firebase'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث باسم اللاعب أو الـ ID الخاص به (مثال: FR-...)"
                    className="w-full rounded-xl border border-white/15 bg-white/5 pr-9 pl-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:border-[#38bdf8] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCreateOpen((prev) => !prev)}
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{createOpen ? 'إغلاق' : 'إضافة لاعب جديد'}</span>
                </button>
              </div>

              {createOpen && (
                <form
                  onSubmit={(e) => void handleCreatePlayer(e)}
                  className="rounded-xl border border-emerald-400/35 bg-emerald-950/25 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={32}
                      value={newPlayerName}
                      onChange={(e) => setNewPlayerName(e.target.value)}
                      placeholder="اسم اللاعب..."
                      className="flex-1 min-w-[140px] rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={newPlayerMoney}
                      onChange={(e) => setNewPlayerMoney(e.target.value)}
                      placeholder="الرصيد"
                      dir="ltr"
                      className="w-40 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs font-telemetry text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingPlayer}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-black cursor-pointer"
                    >
                      {creatingPlayer ? 'جاري الإنشاء...' : 'إنشاء الحساب'}
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activateOnCreate}
                      onChange={(e) => setActivateOnCreate(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>تفعيل هذا الحساب فوراً في اللعبة على هذا المتصفح</span>
                  </label>
                </form>
              )}

              {notice && (
                <div className="rounded-lg bg-emerald-500/20 border border-emerald-400/35 px-3 py-1.5 text-xs font-bold text-emerald-200">
                  {notice}
                </div>
              )}
              {error && (
                <div className="rounded-lg bg-rose-500/20 border border-rose-400/35 px-3 py-1.5 text-xs font-bold text-rose-200">
                  {error}
                </div>
              )}
            </div>

            {/* Players List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              {loading ? (
                <div className="py-12 text-center text-sm text-slate-300">جاري تحميل بيانات اللاعبين...</div>
              ) : filtered.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  لا يوجد لاعبون مسجلون مطابقون للبحث حالياً.
                </div>
              ) : (
                filtered.map((player) => {
                  const isBusy = busyId === player.playerId;
                  const draftMoney = moneyDrafts[player.playerId] ?? String(player.moneyEgp);
                  const draftPounds = poundDrafts[player.playerId] ?? String(player.egyptianPoundBalance ?? 0);
                  const banDraft = banReasonDrafts[player.playerId] ?? player.banReason;
                  const isConfirmingDelete = confirmDeleteId === player.playerId;
                  const carName = carLabelMap.get(player.selectedCarId) || player.selectedCarId;

                  const isCurrentInGame = player.playerId === currentPlayerId;
                  return (
                    <div
                      key={player.playerId}
                      className={`rounded-2xl border p-3.5 space-y-3 ${
                        player.banned
                          ? 'bg-rose-950/35 border-rose-500/45'
                          : isCurrentInGame
                            ? 'bg-emerald-950/25 border-emerald-400/50'
                            : 'bg-white/5 border-white/10'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-full flex items-center justify-center font-black text-sm shrink-0 ${
                              player.banned
                                ? 'bg-rose-500/30 text-rose-200'
                                : 'bg-sky-500/25 text-sky-200'
                            }`}
                          >
                            {player.displayName.slice(0, 1)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-black text-white truncate max-w-[180px]">
                                {player.displayName}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  player.banned
                                    ? 'bg-rose-500/30 text-rose-200'
                                    : 'bg-emerald-500/25 text-emerald-200'
                                }`}
                              >
                                {player.banned ? 'محظور' : 'نشط'}
                              </span>
                              {isCurrentInGame ? (
                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-500/25 text-sky-200 border border-sky-400/40">
                                  حسابك الحالي في اللعبة
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    onActivatePlayerAccount(player);
                                    flashNotice(`تم تفعيل حساب ${player.displayName} (${player.playerId}) في اللعبة`);
                                  }}
                                  className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/40 cursor-pointer"
                                >
                                  تفعيل في اللعبة
                                </button>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopyId(player.playerId)}
                              className="flex items-center gap-1 text-[11px] font-telemetry text-[#7dd3fc] hover:text-white cursor-pointer mt-0.5"
                              dir="ltr"
                            >
                              <span>{player.playerId}</span>
                              {copiedId === player.playerId ? (
                                <Check className="w-3 h-3 text-emerald-300" />
                              ) : (
                                <Copy className="w-3 h-3 opacity-75" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="text-left font-telemetry text-xs space-y-0.5">
                          <div className="text-amber-300 font-black flex items-center gap-1 justify-end">
                            <Wallet className="w-3.5 h-3.5" />
                            <span>{formatEgp(player.moneyEgp)}</span>
                          </div>
                          <div className="text-emerald-300 font-black text-right">
                            {Math.round(player.egyptianPoundBalance || 0).toLocaleString('en-US')} جنيه
                          </div>
                          <div className="text-[10px] text-slate-300 flex items-center gap-2 justify-end flex-wrap">
                            <span className="inline-flex items-center gap-1">
                              <Car className="w-3 h-3 text-sky-300" />
                              {carName}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Trophy className="w-3 h-3 text-amber-300" />
                              فوز {player.mpWins} · سباقات {player.racesCompleted}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            XP {player.xp} · سيارات {player.ownedCarIds.length} · مهام {player.completedMissionIds.length} · درفت {player.driftBest} · رادار {player.radarBestKmh} كم/س
                          </div>
                        </div>
                      </div>

                      {/* Two-currency editor */}
                      <div className="rounded-xl border border-amber-400/25 bg-black/20 p-2.5 grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                        <label className="text-[10px] text-amber-300 font-bold space-y-1 block">
                          العملات (Coins)
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={draftMoney}
                            onChange={(e) => setMoneyDrafts((prev) => ({ ...prev, [player.playerId]: e.target.value }))}
                            className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs font-telemetry text-white focus:border-amber-400 focus:outline-none"
                          />
                        </label>
                        <label className="text-[10px] text-emerald-300 font-bold space-y-1 block">
                          الجنيه المصري (EGP)
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={draftPounds}
                            onChange={(e) => setPoundDrafts((prev) => ({ ...prev, [player.playerId]: e.target.value }))}
                            className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs font-telemetry text-white focus:border-emerald-400 focus:outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveBalances(player)}
                          className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-black cursor-pointer"
                        >
                          حفظ الاثنين
                        </button>
                      </div>

                      {/* Money Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={draftMoney}
                          onChange={(e) =>
                            setMoneyDrafts((prev) => ({
                              ...prev,
                              [player.playerId]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !isBusy) {
                              e.preventDefault();
                              void handleSaveMoney(player);
                            }
                          }}
                          placeholder="أدخل المبلغ..."
                          className="w-36 sm:w-44 rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs font-telemetry text-white focus:border-amber-400 focus:outline-none"
                          dir="ltr"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveMoney(player)}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-black cursor-pointer"
                        >
                          حفظ الرصيد
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveMoney(player, player.moneyEgp + 100_000)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-300 text-[11px] font-bold font-telemetry cursor-pointer"
                          dir="ltr"
                        >
                          +100K
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveMoney(player, player.moneyEgp + 1_000_000)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-300 text-[11px] font-bold font-telemetry cursor-pointer"
                          dir="ltr"
                        >
                          +1M
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveMoney(player, player.moneyEgp + 10_000_000)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-300 text-[11px] font-bold font-telemetry cursor-pointer"
                          dir="ltr"
                        >
                          +10M
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || player.moneyEgp <= 0}
                          onClick={() => void handleSaveMoney(player, Math.max(0, player.moneyEgp - 100_000))}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-rose-300 text-[11px] font-bold font-telemetry cursor-pointer"
                          dir="ltr"
                        >
                          -100K
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveMoney(player, 0)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 text-[11px] font-bold cursor-pointer"
                        >
                          تصفير
                        </button>
                      </div>

                      {/* Ban & Delete Controls */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                        <input
                          type="text"
                          maxLength={120}
                          value={banDraft}
                          onChange={(e) =>
                            setBanReasonDrafts((prev) => ({
                              ...prev,
                              [player.playerId]: e.target.value,
                            }))
                          }
                          placeholder="سبب الحظر (اختياري)..."
                          className="flex-1 min-w-[160px] rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleBan(player)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                            player.banned
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                              : 'bg-rose-600 hover:bg-rose-500 text-white'
                          }`}
                        >
                          {player.banned ? (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              <span>فك الحظر</span>
                            </>
                          ) : (
                            <>
                              <Ban className="w-3.5 h-3.5" />
                              <span>حظر الحساب</span>
                            </>
                          )}
                        </button>

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(player)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg bg-white/10 text-slate-300 text-[11px] cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(player.playerId)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 cursor-pointer"
                            aria-label="حذف السجل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
