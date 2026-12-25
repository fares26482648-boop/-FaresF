import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Car,
  Check,
  Compass,
  Copy,
  Crown,
  Download,
  Film,
  Flame,
  MapPin,
  Music,
  Play,
  RefreshCw,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Swords,
  Trophy,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { CARS_CATALOG } from '../game/carsCatalog';
import {
  FullScreenShell,
  OVERLAY_CARD,
  SHOWROOM_BG,
  artBackground,
  type ArtKey,
} from './FullScreenShell';
import { CarThumb } from './CarThumb';
import {
  formatEgp,
  getCarPriceEgp,
  parseRoomDistanceKm,
  RACE_TRACKS,
  ROOM_DISTANCE_MAX_KM,
  ROOM_DISTANCE_PRESETS_KM,
} from '../game/racesAndMissions';
import type { BetCurrency } from '../game/multiplayer';
import { RACE_MAPS, type RaceMapId } from '../game/raceMaps';
import {
  getPresenceSeenMs,
  isPresenceFresh,
  normalizeRoomCode,
  type OnlinePresenceDoc,
  type RaceRoomDoc,
  type RoomPlayerDoc,
} from '../game/multiplayer';

function formatAgoAr(seenMs: number, nowMs: number): string {
  if (!seenMs || seenMs <= 0) return 'الآن';
  const diffSec = Math.max(0, Math.floor((nowMs - seenMs) / 1000));
  if (diffSec < 12) return 'الآن';
  if (diffSec < 60) return `منذ ${diffSec}ث`;
  const min = Math.floor(diffSec / 60);
  return `منذ ${min}د`;
}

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
  selectedMapId: RaceMapId;
  onSelectMap: (mapId: RaceMapId) => Promise<void>;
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
  roomNotice?: string;
  onDismissRoomError?: () => void;
  onDismissRoomNotice?: () => void;
  onRefreshRooms?: () => void;
  onCreateRoom: (
    trackId: string,
    betEgp: number,
    maxPlayers: number,
    currencyType: BetCurrency,
    distanceKm: number | null
  ) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onCancelCountdown?: () => void;
  onUpdateRoomSettings?: (trackId: string, maxPlayers: number, distanceKm: number | null) => void;
  onToggleReady: () => void;
  onHostStartRoom: () => void;
}

type WithdrawMethodId = 'vodafone' | 'orange' | 'etisalat';
const WITHDRAW_MIN_EGP = 100;
const WITHDRAW_WHATSAPP = '201286117083';
// Brand names are shown as text only; official logos are not bundled here.
const WITHDRAW_METHODS: { id: WithdrawMethodId; nameAr: string; productAr: string; chip: string; ring: string }[] = [
  { id: 'vodafone', nameAr: 'فودافون', productAr: 'فودافون كاش', chip: 'bg-red-600 text-white', ring: 'border-red-400 ring-red-400/50' },
  { id: 'orange', nameAr: 'أورنج', productAr: 'أورنج كاش', chip: 'bg-orange-500 text-white', ring: 'border-orange-300 ring-orange-300/50' },
  { id: 'etisalat', nameAr: 'اتصالات', productAr: 'اتصالات كاش', chip: 'bg-lime-600 text-white', ring: 'border-lime-300 ring-lime-300/50' },
];
const BET_PRESETS = [0, 10_000, 25_000, 50_000, 100_000, 250_000];
// Egyptian-pound balances are much smaller than coin balances, so they get small stakes.
const EGP_BET_PRESETS = [0, 100, 250, 500, 1_000, 2_000];
const formatWager = (amount: number, currency: BetCurrency = 'coins') => `${Math.round(amount).toLocaleString('en-US')} ${currency === 'egp' ? 'جنيه مصري' : 'عملات'}`;

const TILE_ACCENTS = {
  emerald: 'border-emerald-400/80 shadow-emerald-500/30',
  amber: 'border-amber-400/80 shadow-amber-500/30',
  sky: 'border-sky-400/80 shadow-sky-500/30',
  yellow: 'border-yellow-300/80 shadow-yellow-400/30',
} as const;


interface HomeMenuItemProps {
  icon: React.ReactNode;
  tone: string;
  title: string;
  sub: string;
  badge?: boolean;
  onClick: () => void;
}

/** صف في القائمة الرئيسية لساحة الانتظار (الجراج / المتجر / سحب الأرباح ...). */
const HomeMenuItem: React.FC<HomeMenuItemProps> = ({ icon, tone, title, sub, badge, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="hud-surface relative flex items-center gap-2 rounded-xl px-2 py-1.5 text-right cursor-pointer w-full"
  >
    <span className={`shrink-0 w-9 h-9 rounded-lg bg-gradient-to-br ${tone} flex items-center justify-center shadow-md`}>
      {icon}
    </span>
    <span className="min-w-0 flex-1 leading-tight">
      <span className="block text-[13px] font-black text-white truncate">{title}</span>
      <span className="block text-[10px] font-bold text-slate-300 truncate">{sub}</span>
    </span>
    {badge && <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center">!</span>}
  </button>
);

interface LobbyTileProps {
  art: ArtKey;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  accent: keyof typeof TILE_ACCENTS;
  big?: boolean;
  onClick: () => void;
}

/** خانة بصورة خلفية في ساحة الانتظار (ابدأ القيادة / تحدي / تعديل / إعدادات). */
const LobbyTile: React.FC<LobbyTileProps> = ({ art, label, sub, icon, accent, big, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`tile-3d relative overflow-hidden rounded-2xl border-2 text-right cursor-pointer ${TILE_ACCENTS[accent]} ${
      big ? 'w-36 sm:w-52 h-20 sm:h-28' : 'w-28 sm:w-40 h-20 sm:h-28'
    }`}
    style={artBackground(art, OVERLAY_CARD)}
  >
    <span className="tile-3d__icon absolute top-2 right-2 w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-sky-300/90 via-blue-600/95 to-slate-950 border border-cyan-200/70 flex items-center justify-center text-white shadow-[0_0_12px_rgba(0,160,255,0.55),inset_0_1px_3px_rgba(255,255,255,0.55)] ring-1 ring-blue-300/30">
      {icon}
    </span>
    <span className="absolute bottom-1.5 sm:bottom-2 right-2.5 left-2.5 block">
      <span className="block text-[11px] sm:text-sm font-black text-white leading-tight drop-shadow">{label}</span>
      {sub && <span className="hidden sm:block text-[10px] text-slate-200/90">{sub}</span>}
    </span>
  </button>
);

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
  selectedMapId,
  onSelectMap,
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
  roomNotice = '',
  onDismissRoomError,
  onDismissRoomNotice,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onCancelCountdown,
  onUpdateRoomSettings,
  onToggleReady,
  onHostStartRoom,
}) => {
  const [selectedTrackId, setSelectedTrackId] = useState(RACE_TRACKS[0].id);
  const [betAmount, setBetAmount] = useState(25_000);
  const [selectedBetCurrency, setSelectedBetCurrency] = useState<BetCurrency>('coins');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [roomsSubTab, setRoomsSubTab] = useState<'rooms' | 'create' | 'players'>('rooms');
  const [roomFilter, setRoomFilter] = useState<'all' | 'open' | 'free' | 'coins' | 'egp'>('all');
  const [hostSettingsOpen, setHostSettingsOpen] = useState(false);
  const [editTrackId, setEditTrackId] = useState(RACE_TRACKS[0].id);
  const [editMaxPlayers, setEditMaxPlayers] = useState(4);
  const [editDistanceKm, setEditDistanceKm] = useState<number>(5);
  const [switchingMapId, setSwitchingMapId] = useState<RaceMapId | null>(null);
  const [mapSwitchErr, setMapSwitchErr] = useState('');
  const [carFilter, setCarFilter] = useState<'all' | 'owned'>('all');
  const [buyFeedback, setBuyFeedback] = useState('');
  const [idCopied, setIdCopied] = useState(false);
  const [currencyShopOpen, setCurrencyShopOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [roomDistanceKm, setRoomDistanceKm] = useState<number>(5);
  const [withdrawMethod, setWithdrawMethod] = useState<WithdrawMethodId>('vodafone');
  const [withdrawWallet, setWithdrawWallet] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [currencyShopMessage, setCurrencyShopMessage] = useState('');
  const [customRechargeAmount, setCustomRechargeAmount] = useState('1000');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [adModalOpen, setAdModalOpen] = useState(false);

  const dragRef = useRef<{ x: number; y: number } | null>(null);

  // Local 10s ticker re-evaluates online player freshness & relative times with zero Firestore reads.
  useEffect(() => {
    if (!open) return;
    setNowTick(Date.now());
    const iv = window.setInterval(() => setNowTick(Date.now()), 10_000);
    return () => window.clearInterval(iv);
  }, [open, tab]);

  useEffect(() => {
    setLeaveConfirmOpen(false);
  }, [activeRoom?.code, activeRoom?.status]);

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
    () =>
      onlinePlayers
        .filter((p) => p.uid !== playerId && isPresenceFresh(p, nowTick))
        .sort((a, b) => getPresenceSeenMs(b) - getPresenceSeenMs(a)),
    [onlinePlayers, playerId, nowTick]
  );

  const onlineUidSet = useMemo(
    () => new Set(onlinePlayers.filter((p) => isPresenceFresh(p, nowTick)).map((p) => p.uid)),
    [onlinePlayers, nowTick]
  );

  const filteredOpenRooms = useMemo(() => {
    return openRooms.filter((rm) => {
      if (roomFilter === 'open') return rm.playerCount < rm.maxPlayers;
      if (roomFilter === 'free') return rm.betEgp === 0;
      if (roomFilter === 'coins') return (rm.currencyType || 'coins') === 'coins';
      if (roomFilter === 'egp') return rm.currencyType === 'egp';
      return true;
    });
  }, [openRooms, roomFilter]);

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
  const canLeaveSafely = Boolean(activeRoom && (activeRoom.status === 'waiting' || activeRoom.status === 'countdown'));
  const readyCount = roomPlayers.filter((p) => p.ready || p.uid === effectiveHostUid).length;
  const canHostStart = Boolean(
    isHost &&
      activeRoom &&
      activeRoom.status === 'waiting' &&
      roomPlayers.length >= 2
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
        className="ui-compact w-full px-2.5 sm:px-5 py-1.5 sm:py-2.5 bg-[#060e18]/90 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2 sm:gap-3 shrink-0"
      >
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm sm:text-lg font-black tracking-tight text-[#38bdf8] whitespace-nowrap" dir="ltr">
            <span className="sm:hidden">FARES</span>
            <span className="hidden sm:inline">FARES RACING</span>
          </span>
        </div>

        <nav className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: 'home' as const, label: 'ساحة الانتظار', short: 'الساحة' },
            { id: 'cars' as const, label: `جميع السيارات (${CARS_CATALOG.length})`, short: 'السيارات' },
            {
              id: 'friends' as const,
              label:
                otherOnlinePlayers.length > 0
                  ? `تحدي المتصلين (${otherOnlinePlayers.length})`
                  : 'تحدي المتصلين والسباق',
              short: otherOnlinePlayers.length > 0 ? `الرومات (${otherOnlinePlayers.length})` : 'الرومات',
            },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#0ea5e9] text-white shadow-sm'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <span className="sm:hidden">{item.short}</span>
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {racerName && (
            <div className="hidden lg:flex items-center gap-2 px-2 py-1 rounded-lg bg-white/5 border border-sky-400/25">
              <span className="w-5 h-5 rounded-full bg-sky-500/25 text-sky-200 text-[10px] font-black flex items-center justify-center">
                {racerName.slice(0, 1)}
              </span>
              <div className="leading-tight">
                <div className="text-[10px] font-bold text-white max-w-[90px] truncate">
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
            className="flex p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-slate-100 text-[11px] font-bold items-center gap-1 whitespace-nowrap cursor-pointer"
            title="قاعدة بيانات اللاعبين والإدارة"
            aria-label="الإدارة"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span className="hidden md:inline">الإدارة</span>
          </button>
          <div className="hidden sm:flex items-center gap-1.5">
            <div className="flex items-center gap-1 text-[11px] font-bold text-[#ffd24a] font-telemetry whitespace-nowrap bg-white/5 border border-amber-400/25 rounded-lg px-2 py-1">
              <Wallet className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{formatEgp(moneyEgp)}</span>
              {onSyncWallet && (
                <button
                  type="button"
                  onClick={onSyncWallet}
                  title="تحديث رصيد العملات"
                  aria-label="تحديث رصيد العملات"
                  className="p-0.5 rounded hover:bg-white/10 text-sky-300 hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="hidden md:flex items-center gap-1 text-[11px] font-bold text-emerald-300 font-telemetry whitespace-nowrap bg-white/5 border border-emerald-400/25 rounded-lg px-2 py-1">
              <span>{Math.round(egyptianPoundBalance).toLocaleString('en-US')} ج.م</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCurrencyShopMessage('');
                setCurrencyShopOpen(true);
              }}
              className="flex px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Wallet className="w-3 h-3" />
              <span className="hidden lg:inline">متجر الجنيه المصري</span>
              <span className="lg:hidden">متجر ج.م</span>
            </button>
            <button
              type="button"
              onClick={() => setWithdrawOpen(true)}
              className="flex px-2 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Wallet className="w-3 h-3" />
              <span>سحب المال</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              if (activeRoom) {
                onTabChange('friends');
              } else {
                onEnterGame();
              }
            }}
            className={`px-2.5 sm:px-4 py-1.5 rounded-lg font-extrabold text-[11px] sm:text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoom
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-slate-950" />
            {activeRoom ? (
              <span className="font-telemetry" dir="ltr">الغرفة {activeRoom.code}</span>
            ) : (
              <>
                <span className="sm:hidden">دخول</span>
                <span className="hidden sm:inline">دخول اللعبة</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Persistent Return-to-Room Bar if player browses other tabs while seated in a room */}
      {activeRoom && tab !== 'friends' && (
        <div
          data-lobby-interactive
          className="px-3 py-1.5 bg-amber-500/95 text-slate-950 flex items-center justify-between gap-2 text-[11px] font-black border-b border-amber-200 shrink-0"
          dir="rtl"
        >
          <span className="truncate flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-700 animate-pulse shrink-0" />
            <span>أنت داخل غرفة <span className="font-telemetry" dir="ltr">{activeRoom.code}</span> ({roomPlayers.length}/{activeRoom.maxPlayers})</span>
          </span>
          <button
            type="button"
            onClick={() => onTabChange('friends')}
            className="px-2.5 py-1 rounded-lg bg-slate-950 text-amber-200 text-[10px] font-black whitespace-nowrap shrink-0 cursor-pointer"
          >
            العودة للغرفة
          </button>
        </div>
      )}

      {/* Main Content Area per Tab */}
      <div className="ui-compact flex-1 min-h-0 flex items-end md:items-stretch justify-between p-2 sm:p-4 overflow-hidden">
        {/* TAB 1: Main Waiting Room (3D Car takes center stage) */}
        {tab === 'home' && (
          <div className="w-full self-stretch relative pointer-events-none" dir="ltr">
            {/* Left: main menu */}
            <div data-lobby-interactive className="pointer-events-auto absolute left-0 top-0 flex flex-col gap-1.5 w-[38%] max-w-[230px]" dir="rtl">
              <HomeMenuItem
                icon={<Car className="w-5 h-5 text-white" />}
                tone="from-sky-500 to-blue-700"
                title="الجراج"
                sub="تطوير السيارات"
                badge
                onClick={onOpenGarage}
              />
              <HomeMenuItem
                icon={<Compass className="w-5 h-5 text-white" />}
                tone="from-rose-500 to-orange-600"
                title="المتجر"
                sub="شراء السيارات"
                onClick={() => onTabChange('cars')}
              />
              <HomeMenuItem
                icon={<Wallet className="w-5 h-5 text-slate-950" />}
                tone="from-amber-300 to-yellow-500"
                title="سحب الأرباح"
                sub={`${Math.round(egyptianPoundBalance).toLocaleString('en-US')} جنيه · فودافون / أورنج / اتصالات`}
                badge={egyptianPoundBalance >= WITHDRAW_MIN_EGP}
                onClick={() => setWithdrawOpen(true)}
              />
              <HomeMenuItem
                icon={<Users className="w-5 h-5 text-white" />}
                tone="from-violet-500 to-fuchsia-600"
                title={`الرومات${otherOnlinePlayers.length > 0 ? ` (${otherOnlinePlayers.length})` : ''}`}
                sub="اللعب مع الأصدقاء"
                onClick={() => onTabChange('friends')}
              />
              <HomeMenuItem
                icon={<Settings className="w-5 h-5 text-white" />}
                tone="from-slate-500 to-slate-700"
                title="الإعدادات"
                sub="تحكم وجرافيك"
                onClick={onOpenSettings}
              />
            </div>

            {/* Right: promo card + map selector box */}
            <div
              data-lobby-interactive
              className="pointer-events-auto absolute right-0 top-0 w-[40%] max-w-[255px] flex flex-col gap-1.5"
              dir="rtl"
            >
              <button
                type="button"
                onClick={() => onTabChange('friends')}
                className="w-full rounded-2xl overflow-hidden border border-sky-300/50 shadow-xl cursor-pointer text-center"
                style={{ background: 'linear-gradient(135deg, rgba(20,40,80,0.95), rgba(120,30,40,0.88))' }}
              >
                <div className="px-3 py-2">
                  <div className="flex items-center justify-center gap-1.5 text-sm sm:text-lg font-black text-yellow-300 drop-shadow">
                    <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
                    <span>سباق الأبطال</span>
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-white mt-0.5">تنافس وكن الأسرع!</div>
                </div>
              </button>

              {/* Map Selector Box */}
              <div className="hud-surface rounded-2xl p-2 border border-sky-400/45 shadow-xl space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1 text-[11px] font-black text-sky-200">
                    <MapPin className="w-3.5 h-3.5 text-sky-300" />
                    <span>اختر الخريطة</span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenMaps}
                    className="text-[9px] font-bold text-slate-200 hover:text-white px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    عرض الكل
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {RACE_MAPS.map((map) => {
                    const active = selectedMapId === map.id;
                    const loading = switchingMapId === map.id;
                    return (
                      <button
                        key={map.id}
                        type="button"
                        disabled={switchingMapId !== null}
                        onClick={() => {
                          setSwitchingMapId(map.id);
                          setMapSwitchErr('');
                          void onSelectMap(map.id)
                            .catch((reason) => {
                              setMapSwitchErr(reason instanceof Error ? reason.message : String(reason));
                            })
                            .finally(() => {
                              setSwitchingMapId(null);
                            });
                        }}
                        className={`rounded-xl border px-1.5 py-1.5 text-[10px] sm:text-[11px] font-extrabold text-center transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'border-sky-300 bg-sky-500/35 text-white shadow'
                            : 'border-white/15 bg-black/30 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="block truncate">
                          {loading ? 'تحميل...' : map.shortNameAr}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {mapSwitchErr && (
                  <p className="text-[9px] font-bold text-rose-200 leading-tight">{mapSwitchErr}</p>
                )}
              </div>
            </div>

            {/* Bottom-left: selected car card */}
            <div
              data-lobby-interactive
              className="pointer-events-auto absolute left-0 bottom-0 max-w-[230px] rounded-xl border border-white/20 bg-[#07121f]/85 p-2 space-y-1"
              dir="rtl"
            >
              <div className="text-[13px] font-black text-white leading-tight">{previewSpec.arLabel}</div>
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-300 font-telemetry">
                <span>{previewSpec.horsepower} حصان</span>
                <span aria-hidden="true">·</span>
                <span>{previewSpec.maxSpeedKmh} كم/س</span>
              </div>
              <div className="flex items-center gap-1.5">
                {previewSpec.palette.map((sw) => {
                  const active = previewColor.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => onPreviewCar(previewSpec.id, sw.hex)}
                      title={sw.name}
                      aria-label={sw.name}
                      className={`w-5 h-5 rounded-full cursor-pointer border-2 transition-transform ${
                        active ? 'border-white scale-110' : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Bottom-center: quick actions */}
            <div
              data-lobby-interactive
              className="pointer-events-auto absolute bottom-0 left-1/2 -translate-x-[30%] sm:-translate-x-[25%] flex items-stretch gap-1.5"
              dir="rtl"
            >
              {[
                { label: 'القيادة الحرة', icon: <Play className="w-4 h-4 fill-white text-white" />, onClick: onEnterGame, accent: false },
                { label: 'تخصيص السيارة', icon: <Wrench className="w-4 h-4 text-white" />, onClick: onOpenGarage, accent: false },
                { label: 'ترقية الأداء', icon: <Flame className="w-4 h-4 text-orange-300" />, onClick: onOpenGarage, accent: false },
                { label: 'شاهد الإعلان', icon: <Film className="w-4 h-4 text-yellow-300" />, onClick: () => setAdModalOpen(true), accent: true },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={q.onClick}
                  className={`hud-surface w-[70px] sm:w-24 rounded-xl px-1 py-1.5 flex flex-col items-center gap-0.5 text-[10px] font-extrabold text-white cursor-pointer ${
                    q.accent ? 'ring-1 ring-yellow-300/70' : ''
                  }`}
                >
                  {q.icon}
                  <span className="leading-tight text-center">{q.label}</span>
                </button>
              ))}
            </div>

            {/* Bottom-right: start the race */}
            <button
              type="button"
              data-lobby-interactive
              onClick={onEnterGame}
              className="cta-sheen pointer-events-auto absolute right-0 bottom-0 rounded-2xl border-2 border-yellow-200 px-5 sm:px-8 py-2.5 sm:py-3 text-base sm:text-xl font-black text-slate-950 shadow-xl cursor-pointer"
              style={{ background: 'linear-gradient(180deg, #ffd84a, #ff9f1a)' }}
              dir="rtl"
            >
              <span>ابدأ السباق »</span>
            </button>
          </div>
        )}

        {/* TAB 2: All Cars Showcase — بتتفتح على الشاشة كاملة */}
        {tab === 'cars' && (
          <FullScreenShell
            title="معرض السيارات"
            subtitle="اختر سيارة واتفرج عليها ثلاثية الأبعاد"
            icon={<Car className="w-5 h-5 text-sky-300" />}
            art="pyramids"
            zIndex={40}
            closeLabel="رجوع للساحة"
            onClose={() => onTabChange('home')}
            headerExtra={
              <div className="flex items-center gap-1 bg-black/35 border border-white/15 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setCarFilter('all')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    carFilter === 'all' ? 'bg-[#0ea5e9] text-white' : 'text-slate-200'
                  }`}
                >
                  الكل ({CARS_CATALOG.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCarFilter('owned')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    carFilter === 'owned' ? 'bg-[#0ea5e9] text-white' : 'text-slate-200'
                  }`}
                >
                  مملوكة ({ownedCarIds.length})
                </button>
              </div>
            }
          >
            {buyFeedback && (
              <div className="max-w-7xl mx-auto mb-3 px-3 py-2 rounded-xl bg-[#0ea5e9]/25 border border-[#38bdf8]/40 text-xs font-bold text-sky-100">
                {buyFeedback}
              </div>
            )}

            <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4 content-start">
              {filteredCars.map((car, index) => {
                const owned = ownedCarIds.includes(car.id);
                const isActiveSelected = selectedCarId === car.id;
                const isPreviewed = previewCarId === car.id;
                const price = getCarPriceEgp(car.id);
                const canAfford = moneyEgp >= price;
                const cardColor = isPreviewed
                  ? previewColor
                  : car.id === selectedCarId
                    ? selectedColor
                    : car.defaultColor;

                return (
                  <div
                    key={car.id}
                    className={`relative isolate overflow-hidden rounded-2xl border-2 cursor-pointer min-h-[250px] sm:min-h-[300px] p-2.5 sm:p-3 flex flex-col justify-between gap-2 shadow-xl transition-transform hover:scale-[1.02] ${
                      isPreviewed ? 'border-[#38bdf8]' : 'border-white/20'
                    }`}
                    style={{ backgroundImage: SHOWROOM_BG }}
                    onClick={() => onPreviewCar(car.id, cardColor)}
                  >
                    <CarThumb
                      spec={car}
                      colorHex={cardColor}
                      className="absolute inset-x-1 top-7 bottom-[122px] -z-10"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                          owned
                            ? isActiveSelected
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                            : 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                        }`}
                      >
                        {owned ? (isActiveSelected ? 'الحالية ✓' : 'مملوكة') : 'للبيع'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black/45 text-[10px] font-bold text-slate-100 font-telemetry truncate max-w-[55%]">
                        {car.category}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-black text-white truncate drop-shadow">
                          {car.arLabel}
                        </div>
                        <div className="text-[10px] text-slate-200 font-telemetry truncate">
                          {car.horsepower} HP · {car.maxSpeedKmh} km/h
                        </div>
                        {!owned && (
                          <div className="text-[11px] font-black text-[#ffd24a] font-telemetry">
                            {formatEgp(price)}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {car.palette.slice(0, 4).map((sw) => (
                          <button
                            key={sw.hex}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPreviewCar(car.id, sw.hex);
                            }}
                            className={`w-4 h-4 rounded-full border-2 cursor-pointer ${
                              isPreviewed && previewColor.toLowerCase() === sw.hex.toLowerCase()
                                ? 'border-white scale-110'
                                : 'border-white/40'
                            }`}
                            style={{ backgroundColor: sw.hex }}
                            aria-label={sw.name}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPreviewCar(car.id, cardColor);
                            onTabChange('home');
                          }}
                          className="flex-1 px-2 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-[10px] font-bold text-white cursor-pointer whitespace-nowrap"
                        >
                          معاينة 3D
                        </button>
                        {owned ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectOwnedCar(car.id, cardColor);
                            }}
                            className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-black cursor-pointer whitespace-nowrap ${
                              isActiveSelected
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white'
                            }`}
                          >
                            {isActiveSelected ? 'مختارة' : 'اختيار'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleBuyPreview(car.id);
                            }}
                            className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-black whitespace-nowrap ${
                              canAfford
                                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                : 'bg-white/10 text-slate-400 cursor-not-allowed'
                            }`}
                          >
                            {canAfford ? 'شراء' : 'ناقص'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </FullScreenShell>
        )}

        {/* TAB 3: Open Online Players Challenge Arena (No Google Sign-In) */}
        {tab === 'friends' && (
          <div className="w-full h-full flex items-end md:items-stretch justify-start">
            <aside
              data-lobby-interactive
              dir="rtl"
              className="fixed inset-0 z-40 flex flex-col overflow-hidden"
              style={artBackground('nile')}
            >
              <div className="px-3 py-2.5 sm:px-6 sm:py-4 bg-black/35 backdrop-blur-md border-b border-white/15 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onTabChange('home')}
                  className="h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-white text-xs font-bold cursor-pointer shrink-0"
                  aria-label="رجوع للساحة"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span className="hidden sm:inline">رجوع للساحة</span>
                </button>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xs sm:text-sm font-black text-white flex items-center gap-1.5 truncate">
                    <Users className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>تحدي المتصلين والسباق</span>
                  </h2>
                  <p className="text-[10px] text-slate-400 truncate mt-0.5">
                    تحدَّ اللاعبين المتصلين والفائز يأخذ الرهان
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRefreshPresence}
                  title="تحديث الاتصال بقاعدة البيانات"
                  className={`flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold shrink-0 cursor-pointer border ${
                    presenceError
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : presenceSynced
                        ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      presenceError
                        ? 'bg-rose-400'
                        : presenceSynced
                          ? 'bg-emerald-400 animate-pulse'
                          : 'bg-amber-400'
                    }`}
                  />
                  <span>
                    {presenceError
                      ? 'تحديث'
                      : presenceSynced
                        ? `مباشر · ${otherOnlinePlayers.length + 1}`
                        : 'اتصال...'}
                  </span>
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6" style={{ touchAction: 'pan-y' }}>
                {roomNotice && (
                  <div className="mx-auto mb-2.5 w-full max-w-3xl px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-[11px] font-bold text-emerald-100 flex items-center justify-between gap-2">
                    <span>{roomNotice}</span>
                    {onDismissRoomNotice && (
                      <button
                        type="button"
                        onClick={onDismissRoomNotice}
                        className="p-0.5 rounded hover:bg-white/10 text-emerald-200 cursor-pointer"
                        aria-label="إغلاق الرسالة"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {activeRoom ? (
                  /* ACTIVE WAITING ROOM */
                  <div className="space-y-3 mx-auto w-full max-w-3xl rounded-2xl bg-[#07121f]/88 backdrop-blur-md border border-white/15 p-3 sm:p-5 shadow-2xl">
                    {/* Room Header Card */}
                    <div className="p-3 rounded-2xl bg-gradient-to-br from-[#0f2f4d] via-[#0b2036] to-[#1d1532] border border-amber-400/45 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[10px] font-black ${
                            activeRoom.status === 'countdown'
                              ? 'bg-sky-500/25 border-sky-300/50 text-sky-100'
                              : activeRoom.status === 'racing'
                                ? 'bg-emerald-500/25 border-emerald-300/50 text-emerald-100'
                                : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                          }`}
                        >
                          <Flame className="w-3 h-3 text-orange-400" />
                          <span>
                            {activeRoom.status === 'countdown'
                              ? 'جاري العد التنازلي'
                              : activeRoom.status === 'racing'
                                ? 'السباق جارٍ الآن'
                                : 'غرفة انتظار مفتوحة'}
                          </span>
                        </span>
                        <span className="text-[10px] font-bold text-sky-200 font-telemetry">
                          {parseRoomDistanceKm(activeRoom.trackNameAr) !== null
                            ? `${parseRoomDistanceKm(activeRoom.trackNameAr)} كم`
                            : RACE_TRACKS.find((t) => t.id === activeRoom.trackId)?.distanceLabelAr || 'مسار واسع'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[10px] text-slate-300">كود الغرفة</div>
                          <div
                            className="text-xl sm:text-2xl font-black text-white tracking-[0.22em] font-telemetry leading-tight"
                            dir="ltr"
                          >
                            {activeRoom.code}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleCopyCode}
                            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedCode ? 'نُسخ' : 'نسخ'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const text = `تعالى نلعب سوا في فارس ريسنج!\nكود الغرفة: ${activeRoom.code}\nالمسار: ${activeRoom.trackNameAr}\nالرهان: ${formatWager(activeRoom.betEgp, activeRoom.currencyType || 'coins')}`;
                              if (typeof navigator !== 'undefined' && navigator.share) {
                                void navigator.share({ title: 'غرفة سباق', text }).catch(() => {});
                              } else {
                                window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>مشاركة</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/10 text-center">
                        <div className="rounded-lg bg-black/25 px-2 py-1.5">
                          <div className="text-[9px] text-slate-400">المسار</div>
                          <div className="text-[10px] font-extrabold text-white truncate">{activeRoom.trackNameAr}</div>
                        </div>
                        <div className="rounded-lg bg-black/25 px-2 py-1.5">
                          <div className="text-[9px] text-slate-400">الرهان</div>
                          <div className="text-[10px] font-black text-sky-200 font-telemetry truncate">
                            {activeRoom.betEgp === 0 ? 'مجاني' : formatWager(activeRoom.betEgp, activeRoom.currencyType || 'coins')}
                          </div>
                        </div>
                        <div className="rounded-lg bg-amber-500/15 border border-amber-400/25 px-2 py-1.5">
                          <div className="text-[9px] text-amber-200">الجائزة</div>
                          <div className="text-[10px] font-black text-amber-300 font-telemetry truncate">
                            {formatWager(activeRoom.potEgp, activeRoom.currencyType || 'coins')}
                          </div>
                        </div>
                      </div>

                      {/* Ready progress bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-200 font-telemetry">
                          <span>جاهزية اللاعبين</span>
                          <span>{readyCount} / {Math.max(roomPlayers.length, 1)} جاهز · السعة {roomPlayers.length}/{activeRoom.maxPlayers}</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-l from-emerald-400 to-sky-400 transition-transform duration-300 origin-right"
                            style={{
                              transform: `scaleX(${Math.min(1, roomPlayers.length > 0 ? readyCount / activeRoom.maxPlayers : 0)})`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="px-2 py-1 rounded-lg bg-fuchsia-500/15 border border-fuchsia-400/35 flex items-center gap-1.5 text-[10px] font-bold text-fuchsia-100 min-w-0">
                          <Music className="w-3 h-3 text-fuchsia-300 shrink-0" />
                          <span className="truncate">ويجز — الحظ</span>
                        </div>
                        {isHost && isWaitingRoom && onUpdateRoomSettings && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditTrackId(activeRoom.trackId);
                              setEditMaxPlayers(activeRoom.maxPlayers);
                              setEditDistanceKm(parseRoomDistanceKm(activeRoom.trackNameAr) ?? 5);
                              setHostSettingsOpen((v) => !v);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-[10px] font-bold text-sky-200 flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>{hostSettingsOpen ? 'إغلاق الإعدادات' : 'تعديل الغرفة'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Host Live Settings Editor (update track/distance/capacity without closing room!) */}
                    {isHost && isWaitingRoom && hostSettingsOpen && onUpdateRoomSettings && (
                      <div className="p-3 rounded-xl bg-[#0c1d30]/90 border border-sky-400/35 space-y-2.5">
                        <div className="text-[11px] font-black text-sky-200">تعديل إعدادات الغرفة مباشرة</div>
                        <div className="grid grid-cols-1 gap-1.5">
                          {RACE_TRACKS.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setEditTrackId(t.id)}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-[10px] font-bold text-right cursor-pointer ${
                                editTrackId === t.id
                                  ? 'bg-sky-500/25 border-sky-300 text-white'
                                  : 'bg-white/5 border-white/10 text-slate-200'
                              }`}
                            >
                              {t.nameAr} ({t.distanceLabelAr})
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[10px] text-slate-300 font-bold">السعة:</span>
                          <div className="flex items-center gap-1">
                            {[2, 3, 4, 6, 8].map((cnt) => (
                              <button
                                key={cnt}
                                type="button"
                                disabled={cnt < roomPlayers.length}
                                onClick={() => setEditMaxPlayers(cnt)}
                                className={`w-7 py-1 rounded-md text-[10px] font-bold font-telemetry ${
                                  cnt < roomPlayers.length
                                    ? 'bg-white/5 text-slate-600 cursor-not-allowed'
                                    : editMaxPlayers === cnt
                                      ? 'bg-[#0ea5e9] text-white cursor-pointer'
                                      : 'bg-white/10 text-slate-200 cursor-pointer'
                                }`}
                              >
                                {cnt}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="grid grid-cols-7 gap-1">
                          {ROOM_DISTANCE_PRESETS_KM.map((km) => (
                            <button
                              key={km}
                              type="button"
                              onClick={() => setEditDistanceKm(km)}
                              className={`py-1 rounded-md border text-[10px] font-bold font-telemetry cursor-pointer ${
                                editDistanceKm === km
                                  ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                                  : 'border-white/15 bg-white/5 text-slate-300'
                              }`}
                            >
                              {km}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={roomBusy}
                          onClick={() => {
                            onUpdateRoomSettings(editTrackId, editMaxPlayers, editDistanceKm);
                            setHostSettingsOpen(false);
                          }}
                          className="w-full py-2 rounded-lg bg-[#0ea5e9] hover:bg-[#38bdf8] text-white text-[11px] font-black cursor-pointer"
                        >
                          حفظ التعديلات للجميع
                        </button>
                      </div>
                    )}

                    {/* Players List */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-200">
                        <span>سيارات اللاعبين في الغرفة</span>
                        <span className="font-telemetry text-sky-300">
                          {roomPlayers.length} / {activeRoom.maxPlayers}
                        </span>
                      </div>
                      {roomPlayers.map((p, idx) => {
                        const car = CARS_CATALOG.find((c) => c.id === p.carId);
                        const slotNum = Number.isFinite(p.slotIndex) ? p.slotIndex + 1 : idx + 1;
                        const isPlayerHost = p.uid === effectiveHostUid;
                        const isMe = p.uid === playerId;
                        const rimLabel = p.rimFinish === 'gold' ? 'جنط ذهبي' : p.rimFinish === 'black' ? 'جنط أسود' : 'جنط فضي';
                        const isLiveOnline = isMe || onlineUidSet.has(p.uid);
                        const isFresh = isLiveOnline || !p.lastSeenMs || nowTick - p.lastSeenMs < 100_000;
                        const statusTxt = isMe
                          ? 'متصل الآن'
                          : isFresh
                            ? p.lastSeenMs
                              ? `متصل · ${formatAgoAr(p.lastSeenMs, nowTick)}`
                              : 'متصل الآن'
                            : 'بانتظار إشارة';
                        return (
                          <div
                            key={p.uid}
                            className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                              isMe
                                ? 'bg-sky-500/12 border-sky-400/40'
                                : 'bg-white/5 border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-4 h-4 rounded-full border-2 border-white/70 shrink-0 shadow"
                                style={{ backgroundColor: p.colorHex }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-white truncate flex items-center gap-1.5">
                                  <span className="font-telemetry text-sky-300">#{slotNum}</span>
                                  <span className="truncate">{p.name}{isMe ? ' (أنت)' : ''}</span>
                                  {isPlayerHost && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-[9px] font-black text-amber-200 shrink-0">
                                      <Crown className="w-2.5 h-2.5" />
                                      المضيف
                                    </span>
                                  )}
                                </div>
                                <div className="text-[9px] text-slate-300 truncate flex items-center gap-1.5">
                                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isFresh ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                                  <span className={isFresh ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>{statusTxt}</span>
                                  <span>·</span>
                                  <span>{car?.arLabel || p.carId}</span>
                                  <span>·</span>
                                  <span>{rimLabel}</span>
                                </div>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                                p.ready || isPlayerHost
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                  : 'bg-amber-500/15 text-amber-200 border border-amber-400/25'
                              }`}
                            >
                              {p.ready || isPlayerHost ? 'جاهز ✓' : 'ينتظر'}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* All online players you can invite straight into this waiting room */}
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-200">
                        <span className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          <span>لاعبون متصلون يمكن دعوتهم</span>
                        </span>
                        <span className="font-telemetry text-emerald-300">
                          {otherOnlinePlayers.filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid)).length}
                        </span>
                      </div>
                      {otherOnlinePlayers.filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid)).length === 0 ? (
                        <p className="text-[10px] text-slate-400">
                          لا يوجد لاعبون خارج الغرفة الآن — شارك كود الغرفة مع أصدقائك.
                        </p>
                      ) : (
                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {otherOnlinePlayers
                            .filter((op) => !roomPlayers.some((rp) => rp.uid === op.uid))
                            .map((op) => {
                              const invited = invitedUids.includes(op.uid);
                              const opCar = CARS_CATALOG.find((c) => c.id === op.carId);
                              return (
                                <div
                                  key={op.uid}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                                      style={{ backgroundColor: op.colorHex }}
                                    />
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-bold text-white truncate">{op.displayName}</div>
                                      <div className="text-[9px] text-slate-400 truncate">
                                        {opCar?.arLabel || op.carId}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={invited}
                                    onClick={() => onInvitePlayer(op)}
                                    className={`px-2 py-1 rounded-md text-[10px] font-bold flex items-center gap-1 whitespace-nowrap ${
                                      invited
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                        : 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white cursor-pointer'
                                    }`}
                                  >
                                    {invited ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                                    <span>{invited ? 'تم' : 'دعوة'}</span>
                                  </button>
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>

                    {roomError && (
                      <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 font-bold flex items-center justify-between gap-2">
                        <span>{roomError}</span>
                        {onDismissRoomError && (
                          <button
                            type="button"
                            onClick={onDismissRoomError}
                            className="p-0.5 rounded hover:bg-white/10 text-rose-200 shrink-0 cursor-pointer"
                            aria-label="إغلاق الخطأ"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                      {!isHost && isWaitingRoom && (
                        <button
                          type="button"
                          disabled={roomBusy}
                          onClick={onToggleReady}
                          className={`w-full py-2.5 rounded-xl font-black text-xs cursor-pointer ${
                            myPlayerDoc?.ready
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          }`}
                        >
                          {myPlayerDoc?.ready ? 'إلغاء الاستعداد' : 'أنا جاهز للسباق ✓'}
                        </button>
                      )}

                      {isHost && (
                        <button
                          type="button"
                          disabled={!canHostStart || roomBusy}
                          onClick={onHostStartRoom}
                          className={`w-full py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 ${
                            canHostStart
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                              : 'bg-white/10 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <Trophy className="w-3.5 h-3.5" />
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

                      {activeRoom.status === 'countdown' && onCancelCountdown && (
                        <button
                          type="button"
                          disabled={roomBusy}
                          onClick={onCancelCountdown}
                          className="w-full py-2 rounded-xl border border-amber-400/45 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-[11px] font-bold cursor-pointer"
                        >
                          إلغاء العد التنازلي والعودة للغرفة
                        </button>
                      )}

                      {!leaveConfirmOpen ? (
                        <button
                          type="button"
                          disabled={roomBusy || !canLeaveSafely}
                          onClick={() => setLeaveConfirmOpen(true)}
                          className={`w-full py-2 rounded-xl border text-[11px] font-bold ${
                            roomBusy || !canLeaveSafely
                              ? 'bg-white/5 border-white/10 text-slate-500 cursor-not-allowed'
                              : 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/40 text-rose-200 cursor-pointer'
                          }`}
                        >
                          {activeRoom.status === 'racing'
                            ? 'السباق جارٍ حالياً — لا يمكن المغادرة'
                            : 'مغادرة الغرفة واسترداد الرهان'}
                        </button>
                      ) : (
                        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/50 space-y-2">
                          <div className="text-[11px] font-black text-rose-100 text-center">
                            هل أنت متأكد من مغادرة الغرفة؟
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setLeaveConfirmOpen(false)}
                              className="py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer"
                            >
                              البقاء بالغرفة
                            </button>
                            <button
                              type="button"
                              disabled={roomBusy}
                              onClick={() => {
                                setLeaveConfirmOpen(false);
                                onLeaveRoom();
                              }}
                              className="py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black cursor-pointer"
                            >
                              تأكيد المغادرة
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* OPEN ARENA: SEGMENTED MOBILE-FIRST ROOMS HUB */
                  <div className="space-y-3 mx-auto w-full max-w-3xl rounded-2xl bg-[#07121f]/88 backdrop-blur-md border border-white/15 p-3 sm:p-5 shadow-2xl">
                    {/* Top Player Strip + Refresh */}
                    <div className="flex items-center justify-between text-[11px] pb-2 border-b border-white/10 gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-7 h-7 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-100 text-xs font-black flex items-center justify-center shrink-0">
                          {racerName.slice(0, 1) || 'م'}
                        </span>
                        <div className="min-w-0 leading-tight">
                          <div className="text-white font-extrabold truncate">{racerName}</div>
                          <div className="font-telemetry text-[9px] text-[#7dd3fc]" dir="ltr">
                            {playerId}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-amber-300 font-bold font-telemetry px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-400/25">
                          {formatEgp(moneyEgp)}
                        </span>
                        <span className="text-[10px] text-emerald-300 font-bold font-telemetry px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-400/25">
                          {Math.round(egyptianPoundBalance).toLocaleString('en-US')} ج.م
                        </span>
                        {onRefreshRooms && (
                          <button
                            type="button"
                            onClick={onRefreshRooms}
                            title="تحديث الغرف"
                            aria-label="تحديث الغرف"
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-sky-200 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Segmented Sub-Tabs */}
                    <div className="grid grid-cols-3 gap-1.5 bg-black/30 p-1 rounded-xl border border-white/10">
                      <button
                        type="button"
                        onClick={() => setRoomsSubTab('rooms')}
                        className={`py-2 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                          roomsSubTab === 'rooms'
                            ? 'bg-[#0ea5e9] text-white shadow'
                            : 'text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        الغرف ({openRooms.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomsSubTab('create')}
                        className={`py-2 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                          roomsSubTab === 'create'
                            ? 'bg-amber-500 text-slate-950 shadow'
                            : 'text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        إنشاء غرفة
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomsSubTab('players')}
                        className={`py-2 rounded-lg text-[11px] font-black cursor-pointer transition-colors ${
                          roomsSubTab === 'players'
                            ? 'bg-emerald-500 text-slate-950 shadow'
                            : 'text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        المتصلون ({otherOnlinePlayers.length})
                      </button>
                    </div>

                    {roomError && (
                      <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-[11px] text-rose-200 font-bold flex items-center justify-between gap-2">
                        <span>{roomError}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {onRefreshRooms && (
                            <button
                              type="button"
                              onClick={onRefreshRooms}
                              className="px-2 py-0.5 rounded-md bg-rose-500/30 text-white text-[10px] cursor-pointer"
                            >
                              إعادة
                            </button>
                          )}
                          {onDismissRoomError && (
                            <button
                              type="button"
                              onClick={onDismissRoomError}
                              className="p-0.5 rounded hover:bg-white/10 text-rose-200 cursor-pointer"
                              aria-label="إغلاق الخطأ"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* SUB-TAB 1: OPEN ROOMS + JOIN BY CODE */}
                    {roomsSubTab === 'rooms' && (
                      <div className="space-y-3">
                        {/* Live Online Now Strip — shows immediately who is online without switching tabs */}
                        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-black text-emerald-200">
                              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                              <span>المتصلون الآن ({otherOnlinePlayers.length})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setRoomsSubTab('players')}
                              className="text-[10px] font-bold text-emerald-300 hover:text-white cursor-pointer"
                            >
                              عرض الكل
                            </button>
                          </div>
                          {otherOnlinePlayers.length === 0 ? (
                            <p className="text-[10px] text-slate-300">
                              {presenceError
                                ? 'تعذر تحديث قائمة المتصلين حالياً — اضغط تحديث بالأعلى.'
                                : presenceSynced
                                  ? 'أنت متصل الآن ✓ — أي لاعب يفتح اللعبة سيظهر هنا في ساعتها.'
                                  : 'جاري الاتصال بقائمة المتصلين...'}
                            </p>
                          ) : (
                            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                              {otherOnlinePlayers.map((op) => {
                                const inRoom = Boolean(op.roomCode && op.status === 'in_room');
                                const opStatus =
                                  inRoom
                                    ? `غرفة ${op.roomCode}`
                                    : op.status === 'racing'
                                      ? 'في سباق'
                                      : op.status === 'driving'
                                        ? 'بالساحة'
                                        : 'متاح';
                                const ago = formatAgoAr(getPresenceSeenMs(op), nowTick);
                                const canChallenge =
                                  !roomBusy &&
                                  (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount;
                                return (
                                  <div
                                    key={op.uid}
                                    className="shrink-0 w-[132px] p-2 rounded-xl bg-black/35 border border-white/12 flex flex-col gap-1.5"
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="relative w-6 h-6 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-100 text-[10px] font-black flex items-center justify-center shrink-0">
                                        {op.displayName.slice(0, 1)}
                                        <span className="absolute -bottom-0.5 -left-0.5 w-2 h-2 rounded-full bg-emerald-400 border border-[#07121f]" />
                                      </span>
                                      <div className="min-w-0 leading-tight">
                                        <div className="text-[10px] font-extrabold text-white truncate">{op.displayName}</div>
                                        <div className="text-[8px] font-bold text-emerald-300 truncate">{opStatus} · {ago}</div>
                                      </div>
                                    </div>
                                    {inRoom ? (
                                      <button
                                        type="button"
                                        disabled={roomBusy}
                                        onClick={() => onJoinRoom(op.roomCode)}
                                        className="w-full py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[9px] font-black cursor-pointer"
                                      >
                                        انضم له
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={!canChallenge}
                                        onClick={() => onChallengePlayer(op, selectedTrackId, betAmount, selectedBetCurrency)}
                                        className={`w-full py-1 rounded-md text-[9px] font-black ${
                                          canChallenge
                                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                            : 'bg-white/10 text-slate-400 cursor-not-allowed'
                                        }`}
                                      >
                                        تحدي
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Quick Join by Code */}
                        <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <h3 className="text-[11px] font-extrabold text-white">انضمام سريع بكود الغرفة</h3>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const txt = await navigator.clipboard.readText();
                                  const cleaned = normalizeRoomCode(txt);
                                  if (cleaned) setJoinCode(cleaned);
                                } catch {
                                  // Clipboard unavailable
                                }
                              }}
                              className="text-[10px] font-bold text-sky-300 hover:text-white cursor-pointer"
                            >
                              لصق الكود
                            </button>
                          </div>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={joinCode}
                              onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                              placeholder="ABC123"
                              maxLength={6}
                              dir="ltr"
                              className="flex-1 rounded-lg bg-[#0c1d30] border border-white/15 px-3 py-2 text-xs font-telemetry font-bold tracking-[0.2em] text-white uppercase placeholder:text-slate-500"
                            />
                            <button
                              type="button"
                              disabled={roomBusy || joinCode.length !== 6}
                              onClick={() => onJoinRoom(joinCode)}
                              className={`px-4 py-2 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                                joinCode.length === 6
                                  ? 'bg-[#0ea5e9] hover:bg-[#38bdf8] text-white cursor-pointer'
                                  : 'bg-white/10 text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              انضمام
                            </button>
                          </div>
                        </div>

                        {/* Filter Chips */}
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                          {[
                            { id: 'all' as const, label: 'الكل' },
                            { id: 'open' as const, label: 'متاحة الآن' },
                            { id: 'free' as const, label: 'مجانية' },
                            { id: 'coins' as const, label: 'عملات' },
                            { id: 'egp' as const, label: 'جنيه مصري' },
                          ].map((chip) => (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setRoomFilter(chip.id)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer border ${
                                roomFilter === chip.id
                                  ? 'bg-sky-500/30 border-sky-300 text-white'
                                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>

                        {/* Room Cards */}
                        {filteredOpenRooms.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-5 text-center space-y-2">
                            <p className="text-xs font-bold text-slate-300">
                              {openRooms.length === 0
                                ? 'لا توجد غرف مفتوحة حالياً'
                                : 'لا توجد غرف مطابقة لهذا الفلتر'}
                            </p>
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => setRoomsSubTab('create')}
                                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black cursor-pointer"
                              >
                                إنشاء غرفة الآن
                              </button>
                              {roomFilter !== 'all' && (
                                <button
                                  type="button"
                                  onClick={() => setRoomFilter('all')}
                                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  عرض الكل
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {filteredOpenRooms.map((rm) => {
                              const isFull = rm.playerCount >= rm.maxPlayers;
                              const isEgp = rm.currencyType === 'egp';
                              const canAfford = (isEgp ? egyptianPoundBalance : moneyEgp) >= rm.betEgp;
                              const fillRatio = Math.min(1, rm.maxPlayers > 0 ? rm.playerCount / rm.maxPlayers : 0);
                              return (
                                <div
                                  key={rm.code}
                                  className="p-3 rounded-xl bg-white/5 border border-white/12 space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-black text-white truncate">{rm.hostName}</span>
                                        <span className="px-1.5 py-0.5 rounded bg-black/35 border border-white/10 text-[9px] font-telemetry font-bold text-sky-200" dir="ltr">
                                          {rm.code}
                                        </span>
                                      </div>
                                      <div className="text-[10px] font-bold text-slate-300 truncate mt-0.5">
                                        {rm.trackNameAr}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={roomBusy || isFull || !canAfford}
                                      onClick={() => onJoinRoom(rm.code)}
                                      className={`px-3.5 py-1.5 rounded-lg text-xs font-black whitespace-nowrap shrink-0 ${
                                        isFull || !canAfford
                                          ? 'bg-white/10 text-slate-400 cursor-not-allowed'
                                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                                      }`}
                                    >
                                      {isFull ? 'ممتلئة' : !canAfford ? 'رصيد ناقص' : 'دخول'}
                                    </button>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 text-[10px] font-telemetry">
                                    <span className={isEgp ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                                      {rm.betEgp === 0 ? 'مجاني' : formatWager(rm.betEgp, rm.currencyType || 'coins')}
                                    </span>
                                    <span className="text-slate-300 font-bold">
                                      الجائزة: {formatWager(rm.potEgp, rm.currencyType || 'coins')}
                                    </span>
                                    <span className={isFull ? 'text-rose-300 font-bold' : 'text-sky-300 font-bold'}>
                                      {rm.playerCount}/{rm.maxPlayers} لاعبين
                                    </span>
                                  </div>
                                  <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                                    <div
                                      className={`h-full origin-right ${isFull ? 'bg-rose-400' : 'bg-emerald-400'}`}
                                      style={{ transform: `scaleX(${fillRatio})` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* SUB-TAB 2: CREATE ROOM */}
                    {roomsSubTab === 'create' && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold text-white flex items-center gap-1">
                            <Flame className="w-3.5 h-3.5 text-orange-400" />
                            <span>إعداد غرفة سباق جديدة</span>
                          </h3>
                          <span className="text-[9px] font-bold text-fuchsia-200">
                            فوز: {mpWins}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-300 font-semibold">مسار السباق للروم</label>
                          {/* Buttons instead of a native <select>: the native list renders blank/transparent on some phones. */}
                          <div className="grid grid-cols-1 gap-1.5">
                            {RACE_TRACKS.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setSelectedTrackId(t.id)}
                                className={`w-full rounded-lg border px-2.5 py-2 text-[11px] font-bold text-right cursor-pointer ${
                                  selectedTrackId === t.id
                                    ? 'bg-sky-500/25 border-sky-300 text-white'
                                    : 'bg-white/5 border-white/10 text-slate-200'
                                }`}
                              >
                                {t.nameAr} ({t.distanceLabelAr})
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-300 font-semibold">عملة الرهان</label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button type="button" onClick={() => { setSelectedBetCurrency('coins'); setBetAmount(25_000); }} className={`rounded-lg border py-1.5 px-2 text-[10px] font-extrabold cursor-pointer truncate ${selectedBetCurrency === 'coins' ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-white/5 border-white/10 text-slate-200'}`}>
                              عملات · {moneyEgp.toLocaleString('en-US')}
                            </button>
                            <button type="button" onClick={() => { setSelectedBetCurrency('egp'); setBetAmount(Math.min(500, Math.max(0, Math.floor(egyptianPoundBalance)))); }} className={`rounded-lg border py-1.5 px-2 text-[10px] font-extrabold cursor-pointer truncate ${selectedBetCurrency === 'egp' ? 'bg-emerald-500 text-slate-950 border-emerald-300' : 'bg-white/5 border-white/10 text-slate-200'}`}>
                              جنيه · {egyptianPoundBalance.toLocaleString('en-US')}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-300 font-semibold">
                            قيمة الرهان — {selectedBetCurrency === 'egp' ? 'جنيه مصري' : 'عملات'}
                          </label>
                          <div className="grid grid-cols-3 gap-1">
                            {(selectedBetCurrency === 'egp' ? EGP_BET_PRESETS : BET_PRESETS).map((amt) => (
                              <button
                                key={amt}
                                type="button"
                                onClick={() => setBetAmount(amt)}
                                className={`py-1.5 rounded-lg text-[10px] font-bold font-telemetry cursor-pointer ${
                                  betAmount === amt
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10'
                                }`}
                              >
                                {amt === 0 ? 'مجاني' : amt.toLocaleString('en-US')}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={betAmount}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^0-9]/g, '');
                              setBetAmount(Math.min(5_000_000, Number(digits || '0')));
                            }}
                            placeholder="قيمة مخصصة"
                            className="w-full rounded-lg bg-[#0c1d30] border border-white/15 px-2.5 py-1.5 text-[11px] text-white font-bold font-telemetry"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[10px] text-slate-300 font-semibold">عدد اللاعبين (من 2 إلى 8)</span>
                          <div className="flex items-center gap-1 flex-wrap">
                            {[2, 3, 4, 6, 8].map((cnt) => (
                              <button
                                key={cnt}
                                type="button"
                                onClick={() => setMaxPlayers(cnt)}
                                className={`w-8 py-1 rounded-md text-[10px] font-bold font-telemetry cursor-pointer ${
                                  maxPlayers === cnt
                                    ? 'bg-[#0ea5e9] text-white'
                                    : 'bg-white/5 text-slate-300 border border-white/10'
                                }`}
                              >
                                {cnt}
                              </button>
                            ))}
                            <input
                              type="text"
                              inputMode="numeric"
                              value={maxPlayers}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 1);
                                setMaxPlayers(Math.max(2, Math.min(8, Number(digits || '2'))));
                              }}
                              aria-label="اكتب عدد اللاعبين"
                              placeholder="اكتب"
                              className="w-14 rounded-lg bg-[#0c1d30] border border-white/15 px-2 py-1 text-[11px] text-white font-bold font-telemetry text-center"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[10px] text-slate-300 font-semibold">مسافة السباق (كم)</span>
                          <div className="grid grid-cols-7 gap-1">
                            {ROOM_DISTANCE_PRESETS_KM.map((km) => (
                              <button
                                key={km}
                                type="button"
                                onClick={() => setRoomDistanceKm(km)}
                                className={`py-1.5 rounded-lg border text-[10px] font-extrabold font-telemetry cursor-pointer ${
                                  roomDistanceKm === km
                                    ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                                    : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                                }`}
                              >
                                {km}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            value={roomDistanceKm}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                              const num = Number(cleaned || '0');
                              setRoomDistanceKm(Math.min(ROOM_DISTANCE_MAX_KM, Number.isFinite(num) ? num : 0));
                            }}
                            placeholder="مسافة مخصصة بالكيلومتر"
                            className="w-full rounded-lg bg-[#0c1d30] border border-white/15 px-2.5 py-1.5 text-[11px] text-white font-bold font-telemetry"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={roomBusy || roomDistanceKm < 0.5 || (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) < betAmount}
                          onClick={() => onCreateRoom(selectedTrackId, betAmount, maxPlayers, selectedBetCurrency, roomDistanceKm)}
                          className={`w-full py-2.5 rounded-xl font-black text-xs ${
                            (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount && roomDistanceKm >= 0.5
                              ? 'cta-sheen bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                              : 'bg-white/10 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          {roomBusy
                            ? 'جاري الإنشاء...'
                            : (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) < betAmount
                              ? 'رصيدك غير كافٍ لهذه العملة'
                              : `إنشاء غرفة · الجائزة ${formatWager(betAmount * maxPlayers, selectedBetCurrency)}`}
                        </button>
                      </div>
                    )}

                    {/* SUB-TAB 3: ONLINE PLAYERS */}
                    {roomsSubTab === 'players' && (
                      <div className="space-y-2">
                        {presenceError && (
                          <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-400/40 text-[10px] text-rose-200 font-bold flex items-center justify-between gap-2">
                            <span>{presenceError}</span>
                            <button
                              type="button"
                              onClick={onRefreshPresence}
                              className="px-2 py-1 rounded-md bg-rose-500/30 hover:bg-rose-500/40 text-white text-[10px] shrink-0 cursor-pointer"
                            >
                              إعادة
                            </button>
                          </div>
                        )}
                        {otherOnlinePlayers.length === 0 ? (
                          <p className="text-[11px] text-slate-300 py-4 text-center">
                            {presenceError
                              ? 'لم يتم تحميل قائمة المتصلين بعد.'
                              : presenceSynced
                                ? 'أنت متصل الآن ✓ — أي لاعب يفتح اللعبة سيظهر هنا فوراً.'
                                : 'جاري الاتصال...'}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {otherOnlinePlayers.map((op) => {
                              const opCar = CARS_CATALOG.find((c) => c.id === op.carId);
                              const statusLabel =
                                op.status === 'in_room'
                                  ? op.roomCode
                                    ? `في غرفة ${op.roomCode}`
                                    : 'في غرفة'
                                  : op.status === 'racing'
                                    ? 'في سباق'
                                    : op.status === 'driving'
                                      ? 'بالساحة'
                                      : 'متاح باللوبي';
                              const ago = formatAgoAr(getPresenceSeenMs(op), nowTick);
                              const hasOpenRoom = Boolean(op.roomCode && op.status === 'in_room');
                              const canChallenge = !roomBusy && (selectedBetCurrency === 'coins' ? moneyEgp : egyptianPoundBalance) >= betAmount;
                              return (
                                <div
                                  key={op.uid}
                                  className="px-2.5 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="relative w-7 h-7 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[11px] font-black flex items-center justify-center shrink-0">
                                      {op.displayName.slice(0, 1)}
                                      <span className="absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#07121f]" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-extrabold text-white truncate flex items-center gap-1.5">
                                        <span className="truncate">{op.displayName}</span>
                                        <span
                                          className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                                          style={{ backgroundColor: op.colorHex }}
                                        />
                                      </div>
                                      <div className="text-[9px] text-slate-300 truncate flex items-center gap-1">
                                        <span className="text-emerald-300 font-bold">{ago}</span>
                                        <span>·</span>
                                        <span>{statusLabel}</span>
                                        <span>·</span>
                                        <span>{opCar?.arLabel || op.carId}</span>
                                      </div>
                                    </div>
                                  </div>
                                  {hasOpenRoom ? (
                                    <button
                                      type="button"
                                      disabled={roomBusy}
                                      onClick={() => onJoinRoom(op.roomCode)}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-black whitespace-nowrap cursor-pointer shrink-0"
                                    >
                                      انضمام
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!canChallenge}
                                      onClick={() => onChallengePlayer(op, selectedTrackId, betAmount, selectedBetCurrency)}
                                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                        canChallenge
                                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                                      }`}
                                    >
                                      <Swords className="w-3 h-3" />
                                      <span>تحدي</span>
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p dir="ltr" className="px-2 py-1 text-center text-[8px] leading-snug text-slate-300/80 bg-black/40 border-t border-white/10 shrink-0">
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
      {withdrawOpen && (() => {
        const method = WITHDRAW_METHODS.find((m) => m.id === withdrawMethod) || WITHDRAW_METHODS[0];
        const wallet = withdrawWallet.replace(/\D/g, '');
        const amount = Number(withdrawAmount);
        const balance = Math.max(0, Math.floor(egyptianPoundBalance));
        const walletOk = /^01[0125][0-9]{8}$/.test(wallet);
        const amountOk = Number.isSafeInteger(amount) && amount >= WITHDRAW_MIN_EGP && amount <= balance;
        const problem = !amountOk
          ? (balance < WITHDRAW_MIN_EGP
              ? `الحد الأدنى للسحب ${WITHDRAW_MIN_EGP} جنيه ورصيدك الحالي ${balance.toLocaleString('en-US')} جنيه`
              : `اكتب مبلغ بين ${WITHDRAW_MIN_EGP} و ${balance.toLocaleString('en-US')} جنيه`)
          : !walletOk
            ? 'اكتب رقم المحفظة (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015)'
            : '';
        return (
          <FullScreenShell
            title="سحب المال"
            subtitle={`رصيدك القابل للسحب: ${balance.toLocaleString('en-US')} جنيه مصري`}
            icon={<Wallet className="w-5 h-5 text-amber-300" />}
            art="withdraw"
            zIndex={60}
            onClose={() => setWithdrawOpen(false)}
          >
            <section className="w-full max-w-md mx-auto rounded-2xl border border-amber-300/40 bg-[#05231c]/85 backdrop-blur-md p-4 sm:p-6 shadow-2xl space-y-4">
              <div>
                <div className="text-xs font-black text-amber-200 mb-2">اختار طريقة السحب</div>
                <div className="grid grid-cols-3 gap-2">
                  {WITHDRAW_METHODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setWithdrawMethod(m.id)}
                      className={`rounded-xl border-2 p-2.5 flex flex-col items-center gap-1.5 cursor-pointer bg-white/5 ${
                        withdrawMethod === m.id ? `${m.ring} ring-2 border-transparent bg-white/15` : 'border-white/15'
                      }`}
                    >
                      <span className={`w-10 h-10 rounded-full grid place-items-center text-lg font-black ${m.chip}`}>
                        {m.nameAr.charAt(0)}
                      </span>
                      <span className="text-[11px] font-black text-white">{m.nameAr}</span>
                      <span className="text-[9px] text-slate-300">كاش</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="withdraw-wallet" className="block text-xs font-bold text-slate-200">رقم محفظة {method.productAr}</label>
                <input
                  id="withdraw-wallet"
                  type="tel"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={11}
                  value={withdrawWallet}
                  onChange={(e) => setWithdrawWallet(e.target.value.replace(/\D/g, '').slice(0, 11))}
                  placeholder="01XXXXXXXXX"
                  className="w-full rounded-xl border border-amber-300/40 bg-[#0c1d30] px-3 py-3 text-center text-lg font-black text-white placeholder:text-slate-500 outline-none focus:border-amber-200"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="withdraw-amount" className="block text-xs font-bold text-slate-200">المبلغ المطلوب سحبه (جنيه مصري)</label>
                <input
                  id="withdraw-amount"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  placeholder={`من ${WITHDRAW_MIN_EGP} جنيه`}
                  className="w-full rounded-xl border border-amber-300/40 bg-[#0c1d30] px-3 py-3 text-center text-lg font-black text-white placeholder:text-slate-500 outline-none focus:border-amber-200"
                />
                <div className="flex gap-1.5">
                  {[0.25, 0.5, 1].map((fraction) => (
                    <button
                      key={fraction}
                      type="button"
                      onClick={() => setWithdrawAmount(String(Math.floor(balance * fraction)))}
                      className="flex-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-amber-200 py-1.5 cursor-pointer"
                    >
                      {fraction === 1 ? 'كل الرصيد' : `${fraction * 100}%`}
                    </button>
                  ))}
                </div>
              </div>

              {problem && <div className="rounded-lg bg-amber-500/15 border border-amber-300/30 px-3 py-2 text-[11px] font-bold text-amber-100">{problem}</div>}

              <button
                type="button"
                disabled={!!problem}
                onClick={() => {
                  const message = [
                    'السلام عليكم، أريد سحب أموال من لعبة فارس ريسنج',
                    `الاسم: ${racerName || 'متسابق'}`,
                    `كود اللاعب: ${playerId || 'غير متاح'}`,
                    `طريقة السحب: ${method.productAr}`,
                    `رقم المحفظة: ${wallet}`,
                    `المبلغ المطلوب: ${amount.toLocaleString('en-US')} جنيه مصري`,
                    `رصيدي الحالي: ${balance.toLocaleString('en-US')} جنيه مصري`,
                  ].join('\n');
                  window.open(`https://wa.me/${WITHDRAW_WHATSAPP}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
                }}
                className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 text-white p-3 text-sm font-black cursor-pointer"
              >
                إرسال طلب السحب عبر واتساب
              </button>
              <div className="rounded-xl bg-white/10 p-2 text-center text-[10px] font-bold text-amber-100 leading-relaxed">
                الطلب بيفتح واتساب برسالة جاهزة، اضغط إرسال بنفسك. التحويل بيتم يدويًا بعد مراجعة المسؤول، ولا يتم خصم الرصيد تلقائيًا.
              </div>
            </section>
          </FullScreenShell>
        );
      })()}
      {currencyShopOpen && (
        <FullScreenShell
          title="متجر شحن الأموال"
          subtitle={`رصيدك داخل اللعبة: ${Math.round(egyptianPoundBalance).toLocaleString('en-US')} جنيه`}
          icon={<Wallet className="w-5 h-5 text-emerald-300" />}
          art="nile"
          zIndex={60}
          onClose={() => setCurrencyShopOpen(false)}
        >
          <section className="w-full max-w-md mx-auto rounded-2xl border border-emerald-400/40 bg-[#071827]/85 backdrop-blur-md p-4 sm:p-6 shadow-2xl">
            <p className="text-[11px] sm:text-xs text-slate-200 mb-4">اكتب كمية الأموال التي تريد شحنها، ثم اضغط متابعة لفتح واتساب والتواصل بشأن الدفع والشحن. لا يتم خصم العملات داخل اللعبة.</p>
            <div className="space-y-2">
              <label htmlFor="custom-recharge-amount" className="block text-xs font-bold text-slate-200">عدد الأموال المطلوب شحنها (جنيه مصري)</label>
              <input
                id="custom-recharge-amount"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={customRechargeAmount}
                onChange={(e) => setCustomRechargeAmount(e.target.value)}
                placeholder="اكتب العدد هنا"
                className="w-full rounded-xl border border-emerald-400/40 bg-[#0c1d30] px-3 py-3 text-center text-lg font-black text-white placeholder:text-slate-500 outline-none focus:border-emerald-300"
              />
              <button type="button" disabled={!Number.isSafeInteger(Number(customRechargeAmount)) || Number(customRechargeAmount) < 1} onClick={() => {
                const amount = Number(customRechargeAmount);
                const message = `السلام عليكم اريد شحن أموال في لعبة فارس ريسنج\nالكمية المطلوبة: ${amount.toLocaleString('en-US')} جنيه مصري رصيد داخل اللعبة`;
                const whatsappUrl = `https://wa.me/201286117083?text=${encodeURIComponent(message)}`;
                window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
              }} className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 text-white p-3 text-sm font-black cursor-pointer">
                متابعة عبر واتساب
              </button>
            </div>
            <div className="mt-4 rounded-xl bg-white/10 p-2 text-center text-[10px] font-bold text-emerald-200">الدفع يتم بالتواصل مع مسؤول الشحن عبر واتساب، ولا يوجد دفع تلقائي داخل اللعبة.</div>
          </section>
        </FullScreenShell>
      )}

      {adModalOpen && (
        <div
          data-lobby-interactive
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#02070f]/90 backdrop-blur-md p-3 sm:p-6 pointer-events-auto"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="الإعلان السينمائي الرسمي"
          onClick={() => setAdModalOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setAdModalOpen(false);
          }}
          tabIndex={-1}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-sky-400/40 bg-[#071322] p-3 sm:p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Film className="w-5 h-5 text-yellow-300 shrink-0" />
                <div>
                  <h2 className="text-sm sm:text-lg font-black text-white leading-tight">
                    الإعلان السينمائي الرسمي — 22 ثانية
                  </h2>
                  <p className="text-[11px] text-sky-200/80">
                    FARES RACING • هونج كونج • الوحش العملاق • أهرامات الجيزة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdModalOpen(false)}
                aria-label="إغلاق الإعلان"
                className="w-9 h-9 rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-sky-400/30 bg-black shadow-inner">
              <video
                src="./assets/fares_racing_ad_22s.mp4"
                poster="./assets/fares_racing_poster.jpg"
                controls
                autoPlay
                playsInline
                className="h-full w-full object-contain bg-black"
              />
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="./assets/fares_racing_ad_22s.mp4"
                  download="FaresRacing_Ad_22s.mp4"
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-yellow-200 px-4 py-2 text-xs sm:text-sm font-black text-slate-950 shadow-lg cursor-pointer"
                  style={{ background: 'linear-gradient(180deg, #ffd84a, #ff9f1a)' }}
                >
                  <Download className="w-4 h-4" />
                  <span>تحميل الفيديو (MP4)</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setAdModalOpen(false);
                    onEnterGame();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-300/60 bg-sky-500/20 hover:bg-sky-500/30 px-4 py-2 text-xs sm:text-sm font-black text-sky-100 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>ابدأ السباق الآن</span>
                </button>
              </div>
              <span className="text-[11px] font-bold text-slate-300">
                جودة HD 1280×720 • 7.4 ميجا
              </span>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
