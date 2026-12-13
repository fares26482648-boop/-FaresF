import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Ban,
  Check,
  Copy,
  Database,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { formatEgp } from '../game/racesAndMissions';
import {
  ADMIN_EMAIL,
  adminDeletePlayerAccount,
  adminSetPlayerBanned,
  adminUpdatePlayerMoney,
  isAdminUser,
  subscribeAllPlayerAccounts,
  type PlayerAccountDoc,
} from '../game/playerAccounts';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  authUser: User | null;
  authBusy: boolean;
  authError: string;
  onAdminSignIn: () => void;
  onAdminSignOut: () => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  open,
  onClose,
  authUser,
  authBusy,
  authError,
  onAdminSignIn,
  onAdminSignOut,
}) => {
  const isAdmin = isAdminUser(authUser);

  const [players, setPlayers] = useState<PlayerAccountDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [banReasonDrafts, setBanReasonDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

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
    return unsub;
  }, [open, isAdmin]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return players;
    return players.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.playerId.toLowerCase().includes(q)
    );
  }, [players, searchQuery]);

  const stats = useMemo(() => {
    let bannedCount = 0;
    let totalMoney = 0;
    for (const p of players) {
      if (p.banned) bannedCount++;
      totalMoney += p.moneyEgp || 0;
    }
    return {
      total: players.length,
      active: players.length - bannedCount,
      banned: bannedCount,
      totalMoney,
    };
  }, [players]);

  if (!open) return null;

  const flashNotice = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(''), 2400);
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

  const handleSaveMoney = async (player: PlayerAccountDoc, overrideVal?: number) => {
    const raw =
      overrideVal !== undefined
        ? overrideVal
        : Number((moneyDrafts[player.playerId] ?? String(player.moneyEgp)).replace(/[^0-9]/g, ''));
    if (!Number.isFinite(raw) || raw < 0) return;
    setBusyId(player.playerId);
    setError('');
    try {
      await adminUpdatePlayerMoney(player, raw);
      setMoneyDrafts((prev) => {
        const next = { ...prev };
        delete next[player.playerId];
        return next;
      });
      flashNotice(`تم تحديث رصيد ${player.displayName} إلى ${formatEgp(raw)}`);
    } catch {
      setError('فشل تحديث الرصيد، حاول مرة أخرى.');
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
    } catch {
      setError('تعذر تغيير حالة الحظر.');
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
    } catch {
      setError('تعذر حذف الحساب.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#040a12e8] p-3 sm:p-5"
      dir="rtl"
    >
      <div className="w-full max-w-4xl max-h-[90vh] rounded-3xl border border-sky-400/35 bg-[#071320] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#050d17]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-5 h-5 text-[#38bdf8] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                قاعدة بيانات اللاعبين ولوحة الإدارة
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                تعديل أرصدة اللاعبين وحظر أو فك حظر الحسابات بشكل فوري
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
                    سجّل دخولك بحساب المالك ({ADMIN_EMAIL}) داخل AI Studio لفتح قاعدة بيانات اللاعبين وتعديل الفلوس وحظر الحسابات بأمان.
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
            {/* Summary Strip & Search */}
            <div className="p-4 border-b border-white/10 space-y-3 shrink-0">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                  <div className="text-[11px] text-slate-400">إجمالي اللاعبين</div>
                  <div className="text-lg font-black text-white font-telemetry">{stats.total}</div>
                </div>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-2.5">
                  <div className="text-[11px] text-emerald-300">حسابات نشطة</div>
                  <div className="text-lg font-black text-emerald-200 font-telemetry">{stats.active}</div>
                </div>
                <div className="rounded-xl bg-rose-500/10 border border-rose-400/25 p-2.5">
                  <div className="text-[11px] text-rose-300">حسابات محظورة</div>
                  <div className="text-lg font-black text-rose-200 font-telemetry">{stats.banned}</div>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-2.5">
                  <div className="text-[11px] text-amber-300">إجمالي الأموال</div>
                  <div className="text-sm sm:text-base font-black text-amber-200 font-telemetry truncate">
                    {formatEgp(stats.totalMoney)}
                  </div>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم اللاعب أو الـ ID الخاص به (مثال: FR-...)"
                  className="w-full rounded-xl border border-white/15 bg-white/5 pr-9 pl-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:border-[#38bdf8] focus:outline-none"
                />
              </div>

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
                  const banDraft = banReasonDrafts[player.playerId] ?? player.banReason;
                  const isConfirmingDelete = confirmDeleteId === player.playerId;

                  return (
                    <div
                      key={player.playerId}
                      className={`rounded-2xl border p-3.5 space-y-3 ${
                        player.banned
                          ? 'bg-rose-950/35 border-rose-500/45'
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
                          <div className="text-[10px] text-slate-400">
                            XP {player.xp} · سيارات {player.ownedCarCount}
                          </div>
                        </div>
                      </div>

                      {/* Money Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={1_000_000_000}
                          value={draftMoney}
                          onChange={(e) =>
                            setMoneyDrafts((prev) => ({
                              ...prev,
                              [player.playerId]: e.target.value,
                            }))
                          }
                          className="w-32 sm:w-40 rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs font-telemetry text-white focus:border-amber-400 focus:outline-none"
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
