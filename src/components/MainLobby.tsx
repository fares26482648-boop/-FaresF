import React, { useMemo, useRef, useState } from 'react';
import {
  Car,
  Check,
  Compass,
  Copy,
  Flame,
  Music,
  Play,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { CARS_CATALOG } from '../game/carsCatalog';
import { formatEgp, getCarPriceEgp, RACE_TRACKS } from '../game/racesAndMissions';
import type { BetCurrency } from '../game/multiplayer';
import {
  normalizeRoomCode,
  type OnlinePresenceDoc,
  type RaceRoomDoc,
  type RoomPlayerDoc,
} from '../game/multiplayer';

export type LobbyTab = 'home' | 'cars' | 'friends';

interface MainLobbyProps {
  open: boolean;
  tab: LobbyTab;
  onTabChange: (tab: LobbyTab) => void;
  moneyEgp: number;
  egyptianPoundBalance: number;
  onBuyEgyptianPoundPack: (amountEgp: number, coinCost: number) => boolean;
  ownedCarIds: string[];
  selectedCarId: string;
  selectedColor: string;
  previewCarId: string;
  previewColor: string;
  onPreviewCar: (carId: string, colorHex: string) => void;
  onSelectOwnedCar: (carId: string, colorHex: string) => void;
  onBuyCar: (carId: string, priceEgp: number) => boolean;
  onEnterGame: () => void;
  onOpenMaps: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onOpenAdmin: () => void;
  onOrbitShowroom: (dyaw: number, dpitch: number) => void;

  // Player Account Identity Props
  racerName: string;
  playerId: string;
  mpWins: number;
  onSyncWallet?: () => void;

  // Open Online Multiplayer Props (No Google Sign-In)
  onlinePlayers: OnlinePresenceDoc[];
  presenceSynced: boolean;
  presenceError: string;
  onRefreshPresence: () => void;
  invitedUids: string[];
  onInvitePlayer: (player: OnlinePresenceDoc) => void;
  onChallengePlayer: (player: OnlinePresenceDoc, trackId: string, betEgp: number, currencyType: BetCurrency) => void;

  openRooms: RaceRoomDoc[];
  activeRoom: RaceRoomDoc | null;
  roomPlayers: RoomPlayerDoc[];
  roomBusy: boolean;
  roomError: string;
  onCreateRoom: (trackId: string, betEgp: number, maxPlayers: number, currencyType: BetCurrency) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: () => void;
  onHostStartRoom: () => void;
}

const BET_PRESETS = [0, 10_000, 25_000, 50_000, 100_000, 250_000];
const formatWager = (amount: number, currency: BetCurrency = 'coins') => `${Math.round(amount).toLocaleString('en-US')} ${currency === 'egp' ? 'جنيه مصري' : 'عملات'}`;

export const MainLobby: React.FC<MainLobbyProps> = ({
  open,
  tab,
  onTabChange,
  moneyEgp,
  egyptianPoundBalance,
  onBuyEgyptianPoundPack,
  ownedCarIds,
  selectedCarId,
  selectedColor,
  previewCarId,
  previewColor,
  onPreviewCar,
  onSelectOwnedCar,
  onBuyCar,
  onEnterGame,
  onOpenMaps,
  onOpenGarage,
  onOpenSettings,
  onOpenAdmin,
  onOrbitShowroom,
  racerName,
  playerId,
  mpWins,
  onSyncWallet,
  onlinePlayers,
  presenceSynced,
  presenceError,
  onRefreshPresence,
  invitedUids,
  onInvitePlayer,
  onChallengePlayer,
  openRooms,
  activeRoom,
  roomPlayers,
  roomBusy,
  roomError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onHostStartRoom,
}) => {
  const [selectedTrackId, setSelectedTrackId] = useState(RACE_TRACKS[0].id);
  const [betAmount, setBetAmount] = useState(25_000);
  const [selectedBetCurrency, setSelectedBetCurrency] = useState<BetCurrency>('coins');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [carFilter, setCarFilter] = useState<'all' | 'owned'>('all');
  const [buyFeedback, setBuyFeedback] = useState('');
  const [idCopied, setIdCopied] = useState(false);
  const [currencyShopOpen, setCurrencyShopOpen] = useState(false);
  const [currencyShopMessage, setCurrencyShopMessage] = useState('');

  const dragRef = useRef<{ x: number; y: number } | null>(null);

  const previewSpec = useMemo(
    () => CARS_CATALOG.find((c) => c.id === previewCarId) || CARS_CATALOG[0],
    [previewCarId]
  );

  const filteredCars = useMemo(() => {
    if (carFilter === 'owned') {
      return CARS_CATALOG.filter((c) => ownedCarIds.includes(c.id));
    }
    return CARS_CATALOG;
  }, [carFilter, ownedCarIds]);

  const otherOnlinePlayers = useMemo(
    () => onlinePlayers.filter((p) => p.uid !== playerId),
    [onlinePlayers, playerId]
  );

  const myPlayerDoc = playerId
    ? roomPlayers.find((p) => p.uid === playerId) || null
    : null;
  const effectiveHostUid = activeRoom
    ? roomPlayers.some((p) => p.uid === activeRoom.hostUid)
      ? activeRoom.hostUid
      : roomPlayers[0]?.uid || activeRoom.hostUid
    : '';
  const isHost = Boolean(playerId && activeRoom && effectiveHostUid === playerId);
  const isWaitingRoom = !activeRoom || activeRoom.status === 'waiting';
  const canHostStart = Boolean(
    isHost &&
      activeRoom &&
      activeRoom.status === 'waiting' &&
      roomPlayers.length >= 2 &&
      (activeRoom.playerCount ?? 0) >= 2
  );

  if (!open) return null;

  const handleCopyCode = async () => {
    if (!activeRoom) return;
    try {
      await navigator.clipboard.writeText(activeRoom.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard unavailable in sandboxed frame
    }
  };

  const handleBuyPreview = (carId: string) => {
    const price = getCarPriceEgp(carId);
    const ok = onBuyCar(carId, price);
    if (ok) {
      const spec = CARS_CATALOG.find((c) => c.id === carId);
      setBuyFeedback(`تم شراء ${spec?.arLabel || 'السيارة'} بنجاح`);
      if (spec) onSelectOwnedCar(spec.id, previewColor || spec.defaultColor);
    } else {
      setBuyFeedback('رصيدك غير كافٍ لشراء هذه السيارة');
    }
    window.setTimeout(() => setBuyFeedback(''), 2200);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, [data-lobby-interactive]')) {
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
    onOrbitShowroom(-dx * 0.0085, dy * 0.0045);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-between pointer-events-auto"
      dir="rtl"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Top 3-zone navigation bar */}
      <header
        data-lobby-interactive
        className="w-full px-4 sm:px-6 py-3 bg-[#060e18]/92 border-b border-white/10 flex items-center justify-between gap-4 shrink-0"
      >
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-lg sm:text-xl font-black tracking-tight text-[#38bdf8] whitespace-nowrap" dir="ltr">
            FARES RACING
          </span>
        </div>

        <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'home' as const, label: 'ساحة الانتظار' },
            { id: 'cars' as const, label: `جميع السيارات (${CARS_CATALOG.length})` },
            {
              id: 'friends' as const,
              label:
                otherOnlinePlayers.length > 0
                  ? `تحدي المتصلين (${otherOnlinePlayers.length})`
                  : 'تحدي المتصلين والسباق',
            },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#0ea5e9] text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {racerName && (
            <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/5 border border-sky-400/30">
              <span className="w-6 h-6 rounded-full bg-sky-500/25 text-sky-200 text-xs font-black flex items-center justify-center">
                {racerName.slice(0, 1)}
              </span>
              <div className="leading-tight">
                <div className="text-[11px] font-bold text-white max-w-[100px] truncate">
                  {racerName}
                </div>
                {playerId && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(playerId).catch(() => {});
                      setIdCopied(true);
                      window.setTimeout(() => setIdCopied(false), 1600);
                    }}
                    className="text-[9px] font-bold font-telemetry text-[#7dd3fc] hover:text-white flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    dir="ltr"
                    title="اضغط لنسخ الـ ID الخاص بك"
                  >
                    <span>{idCopied ? 'تم النسخ ✓' : playerId}</span>
                  </button>
                )}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onOpenAdmin}
            className="hidden sm:flex px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-slate-100 text-xs font-bold items-center gap-1.5 whitespace-nowrap cursor-pointer"
            title="قاعدة بيانات اللاعبين والإدارة"
          >
            <ShieldCheck className="w-4 h-4 text-[#38bdf8]" />
            <span className="hidden sm:inline">الإدارة</span>
          </button>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <div className="flex items-center gap-1 text-[11px] sm:text-sm font-bold text-[#ffd24a] font-telemetry whitespace-nowrap bg-white/5 border border-amber-400/25 rounded-lg px-2 py-1.5">
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
              <span>{formatEgp(moneyEgp)}</span>
              {onSyncWallet && <button type="button" onClick={onSyncWallet} title="تحديث رصيد العملات" aria-label="تحديث رصيد العملات" className="p-0.5 rounded hover:bg-white/10 text-sky-300 hover:text-white cursor-pointer"><RefreshCw className="w-3 h-3" /></button>}
            </div>
            <div className="hidden sm:flex items-center gap-1 text-[11px] sm:text-sm font-bold text-emerald-300 font-telemetry whitespace-nowrap bg-white/5 border border-emerald-400/25 rounded-lg px-2 py-1.5">
              <span>الجنيه المصري: {Math.round(egyptianPoundBalance).toLocaleString('en-US')} جنيه</span>
            </div>
            <button type="button" onClick={() => { setCurrencyShopMessage(''); setCurrencyShopOpen(true); }} className="hidden sm:flex px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold items-center gap-1 whitespace-nowrap cursor-pointer">
              <Wallet className="w-3.5 h-3.5" /> متجر الجنيه المصري
            </button>
          </div>
          <button
            type="button"
            onClick={onEnterGame}
            className="px-3.5 sm:px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-slate-950" />
            <span>دخول اللعبة</span>
          </button>
        </div>
      </header>

      {/* Main Content Area per Tab */}
      <div className="flex-1 min-h-0 flex items-end md:items-stretch justify-between p-3 sm:p-5 overflow-hidden">
        {/* TAB 1: Main Waiting Room (3D Car takes center stage) */}
        {tab === 'home' && (
          <div className="w-full self-end flex flex-col gap-3">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              <div
                data-lobby-interactive
                className="bg-[#07121f]/90 border border-white/15 rounded-2xl p-3 sm:p-5 max-w-md space-y-2 sm:space-y-3"
              >
                <div className="space-y-1">
                  <h1 className="text-xl sm:text-2xl font-black text-white">
                    {previewSpec.arLabel}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-telemetry">
                    <span>{previewSpec.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{previewSpec.horsepower} حصان</span>
                    <span aria-hidden="true">·</span>
                    <span>{previewSpec.maxSpeedKmh} كم/س</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {previewSpec.palette.map((sw) => {
                    const active = previewColor.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => onPreviewCar(previewSpec.id, sw.hex)}
                        title={sw.name}
                        className={`w-7 h-7 rounded-full cursor-pointer border-2 transition-transform ${
                          active ? 'border-white scale-110' : 'border-white/25 hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                        aria-label={sw.name}
                      />
                    );
                  })}
                </div>

                <div className="sm:hidden flex flex-wrap items-center justify-between gap-2 text-xs font-bold font-telemetry">
                  <div className="flex items-center gap-1.5 text-[#ffd24a]">
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{formatEgp(moneyEgp)}</span>
                  </div>
                  {playerId && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(playerId).catch(() => {});
                        setIdCopied(true);
                        window.setTimeout(() => setIdCopied(false), 1600);
                      }}
                      className="text-[10px] font-bold text-[#7dd3fc] hover:text-white flex items-center gap-1 cursor-pointer"
                      dir="ltr"
                    >
                      <span>{idCopied ? 'تم النسخ ✓' : playerId}</span>
                    </button>
                  )}
                </div>

                <div className="hidden sm:block text-[11px] text-slate-400">
                  اسحب في منتصف الشاشة لتدوير السيارة بالكامل
                </div>
              </div>

              <div
                data-lobby-interactive
                className="flex flex-wrap items-center gap-2 sm:gap-2.5"
              >
                <button
                  type="button"
                  onClick={onEnterGame}
                  className="px-3.5 sm:px-5 py-2 sm:py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>ابدأ القيادة الحرة</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTabChange('friends')}
                  className="px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Swords className="w-4 h-4" />
                  <span>
                    تحدي اللاعبين أونلاين
                    {otherOnlinePlayers.length > 0 ? ` (${otherOnlinePlayers.length})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenGarage}
                  className="px-3 sm:px-3.5 py-2 sm:py-3 rounded-xl bg-[#07121f]/92 hover:bg-[#0f243d] border border-white/20 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Wrench className="w-4 h-4 text-sky-300" />
                  <span>التعديل</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-3 sm:px-3.5 py-2 sm:py-3 rounded-xl bg-[#07121f]/92 hover:bg-[#0f243d] border border-white/20 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  aria-label="الإعدادات"
                >
                  <Settings className="w-4 h-4 text-[#ffd24a]" />
                  <span>الإعدادات</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: All Cars Showcase */}
        {tab === 'cars' && (
          <div className="w-full h-full flex items-end md:items-stretch justify-start">
            <aside
              data-lobby-interactive
              data-showroom-panel
              className="w-full md:w-[440px] lg:w-[480px] max-h-[44vh] md:max-h-full bg-[#07121f]/94 border border-white/15 rounded-2xl flex flex-col overflow-hidden"
            >
              <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div>
                  <h2 className="text-base sm:text-lg font-black text-white">
                    معرض جميع السيارات
                  </h2>
                  <p className="text-xs text-slate-300">
                    اختر أي سيارة لمعاينتها فوراً ثلاثية الأبعاد
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-white/5 p-1 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setCarFilter('all')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                      carFilter === 'all' ? 'bg-[#0ea5e9] text-white' : 'text-slate-300'
                    }`}
                  >
                    الكل ({CARS_CATALOG.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCarFilter('owned')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                      carFilter === 'owned' ? 'bg-[#0ea5e9] text-white' : 'text-slate-300'
                    }`}
                  >
                    مملوكة ({ownedCarIds.length})
                  </button>
                </div>
              </div>

              {buyFeedback && (
                <div className="px-4 py-2 bg-[#0ea5e9]/20 border-b border-[#38bdf8]/30 text-xs font-bold text-sky-200">
                  {buyFeedback}
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                {filteredCars.map((car) => {
                  const owned = ownedCarIds.includes(car.id);
                  const isActiveSelected = selectedCarId === car.id;
                  const isPreviewed = previewCarId === car.id;
                  const price = getCarPriceEgp(car.id);
                  const canAfford = moneyEgp >= price;

                  return (
                    <div
                      key={car.id}
                      className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                        isPreviewed
                          ? 'bg-[#0d2842] border-[#38bdf8]'
                          : 'bg-white/5 border-white/10 hover:bg-white/10'
                      }`}
                      onClick={() =>
                        onPreviewCar(
                          car.id,
                          isPreviewed
                            ? previewColor
                            : car.id === selectedCarId
                              ? selectedColor
                              : car.defaultColor
                        )
                      }
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-white truncate">
                            {car.arLabel}
                          </div>
                          <div className="text-[11px] text-slate-300 font-telemetry mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{car.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{car.horsepower} حصان</span>
                            <span aria-hidden="true">·</span>
                            <span>{car.maxSpeedKmh} كم/س</span>
                          </div>
                        </div>

                        <div className="shrink-0 text-left">
                          {owned ? (
                            <span className="text-xs font-bold text-emerald-300">
                              {isActiveSelected ? 'السيارة الحالية' : 'مملوكة'}
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-[#ffd24a] font-telemetry">
                              {formatEgp(price)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {car.palette.slice(0, 5).map((sw) => (
                            <button
                              key={sw.hex}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPreviewCar(car.id, sw.hex);
                              }}
                              className={`w-5 h-5 rounded-full border cursor-pointer ${
                                isPreviewed && previewColor.toLowerCase() === sw.hex.toLowerCase()
                                  ? 'border-white scale-110'
                                  : 'border-white/30'
                              }`}
                              style={{ backgroundColor: sw.hex }}
                              aria-label={sw.name}
                            />
                          ))}
                        </div>

                        {owned ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectOwnedCar(
                                car.id,
                                isPreviewed ? previewColor : car.defaultColor
                              );
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                              isActiveSelected
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white'
                            }`}
                          >
                            {isActiveSelected ? 'مختارة ✓' : 'اختيار للسباق'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleBuyPreview(car.id);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                              canAfford
                                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                : 'bg-white/10 text-slate-400 cursor-not-allowed'
                            }`}
                          >
                            {canAfford ? 'شراء الآن' : 'الرصيد غير كافٍ'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {/* TAB 3: Open Online Players Challenge Arena (No Google Sign-In) */}
        {tab === 'friends' && (
          <div className="w-full h-full flex items-end md:items-stretch justify-start">
            <aside
              data-lobby-interactive
              data-showroom-panel
              className="w-full md:w-[480px] lg:w-[520px] max-h-[50vh] md:max-h-full bg-[#07121f]/95 border border-white/15 rounded-2xl flex flex-col overflow-hidden"
            >
              <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                    <Users className="w-5 h-5 text-amber-400" />
                    <span>تحدي المتصلين والسباق</span>
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    تحدَّ جميع اللاعبين المتصلين في اللعبة الآن والفائز يأخذ مجموع الرهان
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRefreshPresence}
                  title="تحديث الاتصال بقاعدة البيانات"
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer border ${
                    presenceError
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : presenceSynced
                        ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      presenceError
                        ? 'bg-rose-400'
                        : presenceSynced
                          ? 'bg-emerald-400'
                          : 'bg-amber-400'
                    }`}
                  />
                  <span>
                    {presenceError ? 'غير متصل · تحديث' : presenceSynced ? 'متصل' : 'جاري الاتصال...'}
                  </span>
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                {activeRoom ? (
                  /* ACTIVE WAITING ROOM */
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-gradient-to-br from-[#0e2944] via-[#0b2036] to-[#1a162d] border border-amber-400/55 shadow-[0_0_24px_rgba(245,158,11,0.16)] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/45 text-[11px] font-black text-amber-200">
                          <Flame className="w-3.5 h-3.5 text-orange-400" />
                          <span>غرفة سباق شوارع مفتوحة عريضة</span>
                        </span>
                        <span className="text-[11px] font-extrabold text-sky-200 font-telemetry">
                          {RACE_TRACKS.find((t) => t.id === activeRoom.trackId)?.distanceLabelAr || 'مسار واسع'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs text-slate-300">كود الغرفة (شاركه مع أي لاعب)</div>
                          <div
                            className="text-2xl font-black text-white tracking-[0.22em] font-telemetry mt-0.5"
                            dir="ltr"
                          >
                            {activeRoom.code}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedCode ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedCode ? 'تم النسخ' : 'نسخ الكود'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
                        <span className="text-white font-extrabold">{activeRoom.trackNameAr}</span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-300 font-black font-telemetry">
                          <Trophy className="w-3.5 h-3.5" />
                          <span>الجائزة: {formatWager(activeRoom.potEgp, activeRoom.currencyType || 'coins')}</span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-300 font-telemetry">
                        <span>رهان الدخول: {formatWager(activeRoom.betEgp, activeRoom.currencyType || 'coins')}</span>
                        <span>المتسابقون: {roomPlayers.length} / {activeRoom.maxPlayers}</span>
                      </div>

                      <div className="px-3 py-2 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/40 flex items-center gap-2 text-[11px] font-extrabold text-fuchsia-100">
                        <Music className="w-4 h-4 text-fuchsia-300 shrink-0" />
                        <span>
                          🔥 تشتغل تلقائياً عند البدء: حمو المرشدي — الشباب نبارة (يشعرون بحرارة)
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                        <span>سيارات اللاعبين في الغرفة</span>
                        <span className="font-telemetry text-sky-300">
                          {roomPlayers.length} / {activeRoom.maxPlayers}
                        </span>
                      </div>
                      {roomPlayers.map((p, idx) => {
                        const car = CARS_CATALOG.find((c) => c.id === p.carId);
                        const slotNum = Number.isFinite(p.slotIndex) ? p.slotIndex + 1 : idx + 1;
                        return (
                          <div
                            key={p.uid}
                            className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-4 h-4 rounded-full border-2 border-white/60 shrink-0 shadow"
                                style={{ backgroundColor: p.colorHex }}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-white truncate">
                                  #{slotNum} · {p.name} {p.uid === effectiveHostUid ? '· المضيف' : ''}
                                </div>
                                <div className="text-[11px] text-slate-300 truncate">
                                  {car?.arLabel || p.carId}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-xs font-bold shrink-0 ${
                                p.ready ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              {p.ready ? 'جاهز ✓' : 'متصل'}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* All online players you can invite straight into this waiting room */}
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                          <span>لاعبون متصلون الآن (ادعُهم للتحدي)</span>
                        </span>
                        <span className="font-telemetry text-emerald-300">
                          {otherOnlinePlayers.filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid)).length}
                        </span>
                      </div>
                      {otherOnlinePlayers.filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid)).length === 0 ? (
                        <p className="text-[11px] text-slate-400">
                          لا يوجد لاعبون آخرون خارج الغرفة الآن — انتظر انضمام أي لاعب متصل أو شارك الكود.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto">
                          {otherOnlinePlayers
                            .filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid))
                            .map((op) => {
                              const invited = invitedUids.includes(op.uid);
                              const opCar = CARS_CATALOG.find((c) => c.id === op.carId);
                              return (
                                <div
                                  key={op.uid}
                                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="w-3 h-3 rounded-full border border-white/40 shrink-0"
                                      style={{ backgroundColor: op.colorHex }}
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-white truncate">{op.displayName}</div>
                                      <div className="text-[10px] text-slate-400 truncate">
                                        {opCar?.arLabel || op.carId}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={invited}
                                    onClick={() => onInvitePlayer(op)}
                                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap ${
                                      invited
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                        : 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white cursor-pointer'
                                    }`}
                                  >
                                    {invited ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                                    <span>{invited ? 'تم إرسال التحدي' : 'دعوة للتحدي'}</span>
                                  </button>
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    {roomError && (
                      <div className="text-xs text-rose-300 font-bold">{roomError}</div>
                    )}

                    <div className="flex flex-col gap-2">
                      {!isHost && (
                        <button
                          type="button"
                          disabled={roomBusy}
                          onClick={onToggleReady}
                          className={`w-full py-3 rounded-xl font-extrabold text-sm cursor-pointer ${
                            myPlayerDoc?.ready
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          }`}
                        >
                          {myPlayerDoc?.ready ? 'إلغاء الاستعداد' : 'أنا جاهز للسباق'}
                        </button>
                      )}

                      {isHost && (
                        <button
                          type="button"
                          disabled={!canHostStart || roomBusy}
                          onClick={onHostStartRoom}
                          className={`w-full py-3 rounded-xl font-black text-sm flex items-center justify-center gap-2 ${
                            canHostStart
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                              : 'bg-white/10 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <Trophy className="w-4 h-4" />
                          <span>
                            {activeRoom.status === 'countdown'
                              ? 'جاري بدء السباق...'
                              : activeRoom.status === 'racing'
                                ? 'السباق جارٍ الآن'
                                : roomPlayers.length < 2
                                  ? 'بانتظار دخول لاعب واحد على الأقل...'
                                  : 'ابدأ السباق الآن'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={roomBusy || !isWaitingRoom}
                        onClick={onLeaveRoom}
                        className={`w-full py-2.5 rounded-xl border text-xs font-bold ${
                          roomBusy || !isWaitingRoom
                            ? 'bg-white/5 border-white/10 text-slate-500 cursor-not-allowed'
                            : 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/40 text-rose-200 cursor-pointer'
                        }`}
                      >
                        مغادرة الغرفة واسترداد الرهان
                      </button>
                    </div>
                  </div>
                ) : (
                  /* OPEN ARENA: ONLINE PLAYERS + OPEN ROOMS + CREATE / JOIN */
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-xs pb-2 border-b border-white/10 gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-white font-bold truncate">{racerName}</span>
                        <span className="font-telemetry text-[10px] text-[#7dd3fc] shrink-0" dir="ltr">
                          {playerId}
                        </span>
                      </div>
                      <span className="text-slate-300 font-telemetry shrink-0">
                        انتصارات: {mpWins} · رصيدك: {formatEgp(moneyEgp)}
                      </span>
                    </div>

                    {/* 1. All Online Players Currently in the Game */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" />
                          <span>اللاعبون المتصلون الآن (تحدَّ مباشرة)</span>
                        </span>
                        <span className="font-telemetry text-emerald-300">
                          {otherOnlinePlayers.length}
                        </span>
                      </div>
                      {presenceError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 font-bold flex items-center justify-between gap-2">
                          <span>{presenceError}</span>
                          <button
                            type="button"
                            onClick={onRefreshPresence}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/30 hover:bg-rose-500/40 text-white text-[11px] shrink-0 cursor-pointer"
                          >
                            إعادة المحاولة
                          </button>
                        </div>
                      )}
                      {otherOnlinePlayers.length === 0 ? (
                        <p className="text-xs text-slate-400 py-1.5">
                          {presenceError
                            ? 'لم يتم تحميل قائمة المتصلين بعد بسبب خطأ الاتصال الموضح أعلاه.'
                            : presenceSynced
                              ? 'أنت متصل الآن ✓ — أي لاعب آخر يفتح اللعبة سيظهر هنا فوراً لتتحداه في السباق.'
                              : 'جاري تسجيل اتصالك بقاعدة البيانات...'}
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {otherOnlinePlayers.map((op) => {
                            const opCar = CARS_CATALOG.find((c) => c.id === op.carId);
                            const statusLabel =
                              op.status === 'in_room'
                                ? 'في غرفة انتظار'
                                : op.status === 'racing'
                                  ? 'في سباق الآن'
                                  : op.status === 'driving'
                                    ? 'يقود في الساحة'
                                    : 'في اللوبي';
                            const hasOpenRoom = Boolean(op.roomCode && op.status === 'in_room');
                            const canChallenge = !roomBusy && (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount;
                            return (
                              <div
                                key={op.uid}
                                className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 h-8 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-black flex items-center justify-center shrink-0">
                                    {op.displayName.slice(0, 1)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-white truncate flex items-center gap-1.5">
                                      <span className="truncate">{op.displayName}</span>
                                      <span
                                        className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                                        style={{ backgroundColor: op.colorHex }}
                                      />
                                    </div>
                                    <div className="text-[10px] text-slate-300 truncate">
                                      {statusLabel} · {opCar?.arLabel || op.carId}
                                    </div>
                                  </div>
                                </div>
                                {hasOpenRoom ? (
                                  <button
                                    type="button"
                                    disabled={roomBusy}
                                    onClick={() => onJoinRoom(op.roomCode)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold whitespace-nowrap cursor-pointer shrink-0"
                                  >
                                    انضمام لغرفته
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canChallenge || (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) < betAmount}
                                    onClick={() => onChallengePlayer(op, selectedTrackId, betAmount, selectedBetCurrency)}
                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                      canChallenge && (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount
                                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                        : 'bg-white/10 text-slate-400 cursor-not-allowed'
                                    }`}
                                  >
                                    <Swords className="w-3 h-3" />
                                    <span>تحدي للسباق</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 2. Live open rooms list */}
                    <div className="pt-3 border-t border-white/10 space-y-2">
                      <div className="text-xs font-bold text-slate-300">
                        غرف التحدي المفتوحة الآن ({openRooms.length})
                      </div>
                      {openRooms.length === 0 ? (
                        <p className="text-xs text-slate-400 py-1">
                          لا توجد غرف مفتوحة حالياً — تحدَّ لاعباً متصلاً أو أنشئ غرفة جديدة.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {openRooms.map((rm) => (
                            <div
                              key={rm.code}
                              className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-white truncate">
                                  {rm.hostName} · {rm.trackNameAr}
                                </div>
                                <div className="text-[11px] text-slate-300 font-telemetry mt-0.5">
                                  رهان: {formatWager(rm.betEgp, rm.currencyType || 'coins')} · {rm.playerCount}/{rm.maxPlayers} لاعبين
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={roomBusy || (rm.currencyType === 'egp' ? egyptianPoundBalance : moneyEgp) < rm.betEgp}
                                onClick={() => onJoinRoom(rm.code)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                                  (rm.currencyType === 'egp' ? egyptianPoundBalance : moneyEgp) >= rm.betEgp
                                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                                    : 'bg-white/10 text-slate-400 cursor-not-allowed'
                                }`}
                              >
                                دخول
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3. Create room section */}
                    <div className="pt-3 border-t border-white/10 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                          <Flame className="w-4 h-4 text-orange-400" />
                          <span>إنشاء غرفة سباق شوارع حماسية</span>
                        </h3>
                        <span className="text-[10px] font-bold text-fuchsia-200">
                          تلقائي: الشباب نبارة 🔥
                        </span>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs text-slate-300 font-semibold">اختر ساحة السباق أو مسار الشوارع للروم</label>
                        <select
                          value={selectedTrackId}
                          onChange={(e) => setSelectedTrackId(e.target.value)}
                          className="w-full rounded-xl bg-[#0c1d30] border border-white/15 px-3 py-2.5 text-xs text-white font-bold"
                        >
                          {RACE_TRACKS.map((t) => (
                            <option key={t.id} value={t.id}>
                              🏁 {t.nameAr} ({t.distanceLabelAr})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-300 font-semibold">العملة التي سيتم الرهان بها</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => setSelectedBetCurrency('coins')} className={`rounded-xl border py-2.5 text-xs font-extrabold cursor-pointer ${selectedBetCurrency === 'coins' ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-white/5 border-white/10 text-slate-200'}`}>
                            العملات · رصيدك {moneyEgp.toLocaleString('en-US')}
                          </button>
                          <button type="button" onClick={() => setSelectedBetCurrency('egp')} className={`rounded-xl border py-2.5 text-xs font-extrabold cursor-pointer ${selectedBetCurrency === 'egp' ? 'bg-emerald-500 text-slate-950 border-emerald-300' : 'bg-white/5 border-white/10 text-slate-200'}`}>
                            الجنيه المصري · رصيدك {egyptianPoundBalance.toLocaleString('en-US')}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-300 font-semibold">
                          قيمة الرهان لكل لاعب (الفائز يأخذ الكل) — {selectedBetCurrency === 'egp' ? 'جنيه مصري' : 'عملات'}
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {BET_PRESETS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setBetAmount(amt)}
                              className={`py-2 rounded-lg text-xs font-bold font-telemetry cursor-pointer ${
                                betAmount === amt
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10'
                              }`}
                            >
                              {amt === 0 ? 'مجاني' : amt.toLocaleString('en-US')}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-slate-300 font-semibold">عدد اللاعبين</span>
                        <div className="flex items-center gap-1.5">
                          {[2, 3, 4].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => setMaxPlayers(cnt)}
                              className={`w-9 py-1.5 rounded-lg text-xs font-bold font-telemetry cursor-pointer ${
                                maxPlayers === cnt
                                  ? 'bg-[#0ea5e9] text-white'
                                  : 'bg-white/5 text-slate-300 border border-white/10'
                              }`}
                            >
                              {cnt}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={roomBusy || (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) < betAmount}
                        onClick={() => onCreateRoom(selectedTrackId, betAmount, maxPlayers, selectedBetCurrency)}
                        className={`w-full py-3 rounded-xl font-black text-sm ${
                          (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                            : 'bg-white/10 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        {roomBusy
                          ? 'جاري الإنشاء...'
                          : (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) < betAmount
                            ? 'رصيدك غير كافٍ لهذه العملة'
                            : `إنشاء غرفة · الجائزة المتوقعة ${formatWager(betAmount * maxPlayers, selectedBetCurrency)}`}
                      </button>
                    </div>

                    {/* 4. Join by code */}
                    <div className="pt-3 border-t border-white/10 space-y-2">
                      <h3 className="text-sm font-extrabold text-white">انضمام بكود الغرفة</h3>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={joinCode}
                          onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                          placeholder="مثال: ABC123"
                          maxLength={6}
                          dir="ltr"
                          className="flex-1 rounded-xl bg-[#0c1d30] border border-white/15 px-3 py-2.5 text-sm font-telemetry font-bold tracking-widest text-white uppercase placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          disabled={roomBusy || joinCode.length !== 6}
                          onClick={() => onJoinRoom(joinCode)}
                          className={`px-4 py-2.5 rounded-xl font-extrabold text-xs whitespace-nowrap ${
                            joinCode.length === 6
                              ? 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white cursor-pointer'
                              : 'bg-white/10 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          انضمام
                        </button>
                      </div>
                    </div>

                    {roomError && (
                      <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 font-bold">
                        {roomError}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p dir="ltr" className="mt-2 text-center text-[9px] leading-relaxed text-slate-400/80">
                3D models (CC BY 4.0): ilhanseyfeddin · Wagner · almehmadi_sa · navago · Abdelrahman Elbaqsawi ·
                Andrea Marziano —{' '}
                <a
                  className="underline"
                  href={`${import.meta.env.BASE_URL}models/CREDITS.md`}
                  target="_blank"
                  rel="noreferrer"
                >
                  details
                </a>
              </p>
            </aside>
          </div>
        )}
      {currencyShopOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-3" dir="rtl" onClick={() => setCurrencyShopOpen(false)}>
          <section className="w-full max-w-lg rounded-2xl border border-emerald-400/40 bg-[#071827] p-4 sm:p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <div><h2 className="text-xl font-black text-emerald-300">متجر الجنيه المصري</h2><p className="text-xs text-slate-300 mt-1">رصيد الجنيه المصري الحالي: {Math.round(egyptianPoundBalance).toLocaleString('en-US')} جنيه</p></div>
              <button type="button" onClick={() => setCurrencyShopOpen(false)} className="rounded-lg bg-white/10 px-3 py-2 text-white cursor-pointer">✕</button>
            </div>
            <p className="text-xs text-slate-400 mb-4">شراء افتراضي داخل اللعبة باستخدام العملات، ولا يتضمن أي دفع حقيقي.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[{amount:1000,cost:25000},{amount:5000,cost:100000},{amount:15000,cost:250000}].map((pack) => (
                <button key={pack.amount} type="button" disabled={moneyEgp < pack.cost} onClick={() => { const ok = onBuyEgyptianPoundPack(pack.amount, pack.cost); setCurrencyShopMessage(ok ? `تمت إضافة ${pack.amount.toLocaleString('en-US')} جنيه مصري إلى رصيدك.` : 'رصيد العملات غير كافٍ.'); }} className={`rounded-xl border p-3 text-center font-bold ${moneyEgp >= pack.cost ? 'border-emerald-400/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-white cursor-pointer' : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'}`}>
                  <div className="text-emerald-300 text-lg">{pack.amount.toLocaleString('en-US')} جنيه</div><div className="mt-2 text-xs">{pack.cost.toLocaleString('en-US')} عملات</div><div className="mt-1 text-[10px] text-slate-400">شراء الحزمة</div>
                </button>
              ))}
            </div>
            {currencyShopMessage && <div className="mt-4 rounded-xl bg-white/10 p-3 text-center text-sm font-bold text-emerald-200">{currencyShopMessage}</div>}
          </section>
        </div>
      )}
      </div>
    </div>
  );
};
