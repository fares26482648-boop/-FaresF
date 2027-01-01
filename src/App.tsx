/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { createPortal } from 'react-dom';
import { vpnDaysLeft } from './game/vpnAccess';
import { VoiceChat, type VoiceState } from './game/voiceChat';
import { type ComponentProps, type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { CARS_CATALOG } from './game/carsCatalog';
import { FaresRacingEngine } from './game/engine';
import {
  INITIAL_MONEY_EGP,
  RACE_TRACKS,
  STARTER_CAR_ID,
} from './game/racesAndMissions';
import {
  AeroKit,
  CarUpgrades,
  ControlSettings,
  DEFAULT_CAR_UPGRADES,
  DEFAULT_CONTROL_SETTINGS,
  DEFAULT_PHYSICS_ASSIST_SETTINGS,
  GhostSample,
  GraphicsSettings,
  HeadlightTint,
  HudState,
  MissionResultSummary,
  PhotoFilterId,
  PhysicsAssistSettings,
  RaceDifficulty,
  RaceResultSummary,
  getGraphicsPresetOverrides,
} from './game/types';
import { HudOverlay } from './components/HudOverlay';

type HudListener = (next: HudState) => void;

function LiveHudOverlay({
  hudRef,
  hudListenersRef,
  ...rest
}: Omit<ComponentProps<typeof HudOverlay>, 'hud'> & {
  hudRef: MutableRefObject<HudState>;
  hudListenersRef: MutableRefObject<Set<HudListener>>;
}) {
  const [liveHud, setLiveHud] = useState<HudState>(hudRef.current);
  useEffect(() => {
    setLiveHud(hudRef.current);
    const listeners = hudListenersRef.current;
    listeners.add(setLiveHud);
    return () => {
      listeners.delete(setLiveHud);
    };
  }, [hudRef, hudListenersRef]);
  return <HudOverlay hud={liveHud} {...rest} />;
}
import {
  CarOwnedUpgrades,
  DEFAULT_OWNED_UPGRADES,
  GarageModal,
} from './components/GarageModal';
import { RaceMapSelectorModal } from './components/RaceMapSelectorModal';
import { SettingsModal } from './components/SettingsModal';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, firestoreDatabaseId, testFirestoreConnection } from './firebase';
import {
  cancelRoomCountdown,
  consumeGoogleRedirectResult,
  createBettingRoom,
  decodeRoomPlayerPose,
  dismissRaceInvite,
  fetchOnlinePlayersOnce,
  fetchOpenRoomsOnce,
  finishMultiplayerRaceAndClaim,
  cleanupFinishedRoom,
  formatGoogleAuthErrorAr,
  joinBettingRoom,
  leaveBettingRoom,
  markRoomRacing,
  publishOnlinePresence,
  pushLocalRaceTelemetry,
  sendRaceInvite,
  setOfflinePresence,
  signInWithGooglePlayer,
  signOutPlayer,
  startRoomCountdown,
  subscribeIncomingInvites,
  subscribeOnlinePlayers,
  subscribeOpenRooms,
  subscribeRoom,
  subscribeRoomPlayers,
  touchRoomPlayerHeartbeat,
  updateRoomPlayerPreRace,
  updateWaitingRoomSettings,
  verifyRoomAndPlayerOnServer,
  type OnlinePresenceDoc,
  type PresenceStatus,
  type RaceInviteDoc,
  type RaceRoomDoc,
  type BetCurrency,
  type RoomPlayerDoc,
} from './game/multiplayer';
import { formatEgp, parseRoomDistanceKm, withRoomDistance } from './game/racesAndMissions';
import { DEFAULT_RACE_MAP_ID, type RaceMapId } from './game/raceMaps';
import { RacesAndMissionsModal } from './components/RacesAndMissionsModal';
import { MainLobby, type LobbyTab } from './components/MainLobby';
import { AdminPanelModal } from './components/AdminPanelModal';
import { artBackground } from './components/FullScreenShell';
import {
  ensurePlayerAccountRegistered,
  fetchPlayerAccountById,
  generatePlayerId,
  isAdminUser,
  isLegacyAccountSchemaActive,
  isValidPlayerIdFormat,
  normalizePlayerIdInput,
  subscribeMyPlayerAccount,
  syncMyPlayerProgress,
  type PlayerAccountDoc,
} from './game/playerAccounts';

const STORAGE_KEY = 'fares_racing_state_v4';
const LEGACY_V3_KEY = 'fares_racing_state_v3';
const LEGACY_V2_KEY = 'fares_racing_state_v2';
const RACER_NAME_KEY = 'fares_racer_name_v1';
const PLAYER_ID_KEY = 'fares_player_id_v1';
const ADMIN_MONEY_SEQ_KEY = 'fares_admin_money_seq_v1';
const LAST_CLOUD_MONEY_KEY = 'fares_last_cloud_money_v1';
const ACTIVE_DB_ID_KEY = 'fares_active_db_id_v1';
const ALL_AVAILABLE_CAR_IDS = CARS_CATALOG.map((car) => car.id);

// Reset stale cloud-tracking keys whenever the app switches to a clean/new Firestore database
try {
  const prevDbId = localStorage.getItem(ACTIVE_DB_ID_KEY);
  if (prevDbId !== firestoreDatabaseId) {
    localStorage.removeItem(ADMIN_MONEY_SEQ_KEY);
    localStorage.removeItem(LAST_CLOUD_MONEY_KEY);
    localStorage.setItem(ACTIVE_DB_ID_KEY, firestoreDatabaseId || '');
  }
} catch {
  // ignore storage errors
}

function loadLastCloudMoney(forPlayerId: string): number | null {
  if (!forPlayerId) return null;
  try {
    const raw = localStorage.getItem(LAST_CLOUD_MONEY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { playerId?: unknown; moneyEgp?: unknown };
    if (
      parsed.playerId === forPlayerId &&
      typeof parsed.moneyEgp === 'number' &&
      Number.isFinite(parsed.moneyEgp)
    ) {
      return Math.max(0, Math.round(parsed.moneyEgp));
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveLastCloudMoney(forPlayerId: string, money: number): void {
  if (!forPlayerId || !Number.isFinite(money)) return;
  try {
    localStorage.setItem(
      LAST_CLOUD_MONEY_KEY,
      JSON.stringify({
        playerId: forPlayerId,
        moneyEgp: Math.max(0, Math.round(money)),
      })
    );
  } catch {
    // ignore storage errors
  }
}

function persistLocalMoneyNow(money: number): void {
  if (!Number.isFinite(money)) return;
  const clean = Math.max(0, Math.round(money));
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      parsed.moneyEgp = clean;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // ignore storage errors
  }
}

interface SavedPrefs {
  moneyEgp: number;
  egyptianPoundBalance: number;
  ownedCarIds: string[];
  ownedUpgradesByCar: Record<string, CarOwnedUpgrades>;
  equippedUpgradesByCar: Record<string, CarUpgrades>;
  completedMissionIds: string[];
  difficulty: RaceDifficulty;
  controlSettings: ControlSettings;
  physicsAssists?: PhysicsAssistSettings;
  carId: string;
  colorHex: string;
  rimFinish: 'silver' | 'black' | 'gold';
  bestRaceTime: number | null;
  settings: GraphicsSettings;
  xp?: number;
  driftBest?: number;
  radarBestKmh?: number;
  mpWins?: number;
  racesCompleted?: number;
  radioStation?: 0 | 1 | 2 | 3;
  dailyLastClaimDate?: string;
  dailyStreak?: number;
  ghostReplays?: Record<string, GhostSample[]>;
}

const DEFAULT_SETTINGS: GraphicsSettings = {
  ...getGraphicsPresetOverrides('ultra'),
  weatherMode: 'auto',
  steeringUi: 'buttons',
};

function getStarterCar() {
  return CARS_CATALOG.find((c) => c.id === STARTER_CAR_ID) || CARS_CATALOG[0];
}

function sanitizeSettings(rawSettings: Record<string, unknown> | undefined): GraphicsSettings {
  const raw = rawSettings || {};
  // One fixed maximum preset: players no longer choose or lower graphics settings.
  return {
    ...getGraphicsPresetOverrides('ultra'),
    weatherMode: ['auto', 'clear', 'rain', 'sandstorm', 'fog'].includes(String(raw.weatherMode))
      ? (raw.weatherMode as GraphicsSettings['weatherMode'])
      : 'auto',
    steeringUi: raw.steeringUi === 'wheel' ? 'wheel' : 'buttons',
  };
}

function sanitizeControlSettings(rawCtrl: Record<string, unknown> | undefined): ControlSettings {
  const raw = rawCtrl || {};
  const scale =
    typeof raw.buttonScale === 'number' && Number.isFinite(raw.buttonScale)
      ? Math.max(0.85, Math.min(1.45, raw.buttonScale))
      : DEFAULT_CONTROL_SETTINGS.buttonScale;
  const sens =
    typeof raw.wheelSensitivity === 'number' && Number.isFinite(raw.wheelSensitivity)
      ? Math.max(0.5, Math.min(2.0, raw.wheelSensitivity))
      : DEFAULT_CONTROL_SETTINGS.wheelSensitivity;
  const rawOffsets = (raw.offsets && typeof raw.offsets === 'object'
    ? raw.offsets
    : {}) as Record<string, { x?: unknown; y?: unknown } | undefined>;
  const clampOffset = (o: { x?: unknown; y?: unknown } | undefined) => ({
    x:
      typeof o?.x === 'number' && Number.isFinite(o.x)
        ? Math.max(-360, Math.min(360, Math.round(o.x)))
        : 0,
    y:
      typeof o?.y === 'number' && Number.isFinite(o.y)
        ? Math.max(-300, Math.min(120, Math.round(o.y)))
        : 0,
  });
  return {
    buttonScale: scale,
    wheelSensitivity: sens,
    offsets: {
      steer: clampOffset(rawOffsets.steer),
      pedals: clampOffset(rawOffsets.pedals),
      actions: clampOffset(rawOffsets.actions),
    },
  };
}

function sanitizePhysicsAssists(rawVal: unknown): PhysicsAssistSettings {
  const raw = (rawVal && typeof rawVal === 'object' ? rawVal : {}) as Record<string, unknown>;
  const sa =
    typeof raw.steerAssist === 'number' && Number.isFinite(raw.steerAssist)
      ? Math.max(0, Math.min(1, raw.steerAssist))
      : DEFAULT_PHYSICS_ASSIST_SETTINGS.steerAssist;
  return {
    absEnabled: typeof raw.absEnabled === 'boolean' ? raw.absEnabled : DEFAULT_PHYSICS_ASSIST_SETTINGS.absEnabled,
    tcsEnabled: typeof raw.tcsEnabled === 'boolean' ? raw.tcsEnabled : DEFAULT_PHYSICS_ASSIST_SETTINGS.tcsEnabled,
    escEnabled: typeof raw.escEnabled === 'boolean' ? raw.escEnabled : DEFAULT_PHYSICS_ASSIST_SETTINGS.escEnabled,
    steerAssist: sa,
    manualTransmission:
      typeof raw.manualTransmission === 'boolean'
        ? raw.manualTransmission
        : DEFAULT_PHYSICS_ASSIST_SETTINGS.manualTransmission,
  };
}

function loadPrefs(): SavedPrefs {
  const starter = getStarterCar();
  const defaultOwned: CarOwnedUpgrades = {
    ...DEFAULT_OWNED_UPGRADES,
    aeroKits: [...DEFAULT_OWNED_UPGRADES.aeroKits],
    headlightTints: [...DEFAULT_OWNED_UPGRADES.headlightTints],
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const validIds = new Set(CARS_CATALOG.map((c) => c.id));
      const ownedList: string[] = Array.isArray(parsed.ownedCarIds)
        ? Array.from(
            new Set([
              ...ALL_AVAILABLE_CAR_IDS,
              ...parsed.ownedCarIds.filter((id: unknown): id is string => typeof id === 'string' && validIds.has(id)),
            ])
          )
        : ALL_AVAILABLE_CAR_IDS;
      // First run since the starter car changed: put the player in the new one once.
      const newStarter = !(Array.isArray(parsed.ownedCarIds) && parsed.ownedCarIds.includes(STARTER_CAR_ID));
      const safeCarId =
        !newStarter && typeof parsed.carId === 'string' && ownedList.includes(parsed.carId)
          ? parsed.carId
          : STARTER_CAR_ID;
      const safeCarSpec = CARS_CATALOG.find((c) => c.id === safeCarId) || starter;
      const diff: RaceDifficulty =
        parsed.difficulty === 'easy' || parsed.difficulty === 'hard' ? parsed.difficulty : 'medium';

      return {
        moneyEgp:
          typeof parsed.moneyEgp === 'number' && Number.isFinite(parsed.moneyEgp)
            ? Math.max(0, Math.round(parsed.moneyEgp))
            : INITIAL_MONEY_EGP,
        egyptianPoundBalance: typeof parsed.egyptianPoundBalance === 'number' && Number.isFinite(parsed.egyptianPoundBalance) ? Math.max(0, Math.round(parsed.egyptianPoundBalance)) : 0,
        ownedCarIds: ownedList,
        ownedUpgradesByCar:
          parsed.ownedUpgradesByCar && typeof parsed.ownedUpgradesByCar === 'object'
            ? parsed.ownedUpgradesByCar
            : { [STARTER_CAR_ID]: defaultOwned },
        equippedUpgradesByCar:
          parsed.equippedUpgradesByCar && typeof parsed.equippedUpgradesByCar === 'object'
            ? parsed.equippedUpgradesByCar
            : { [STARTER_CAR_ID]: { ...DEFAULT_CAR_UPGRADES } },
        completedMissionIds: Array.isArray(parsed.completedMissionIds)
          ? parsed.completedMissionIds.filter((x: unknown): x is string => typeof x === 'string')
          : [],
        difficulty: diff,
        controlSettings: sanitizeControlSettings(parsed.controlSettings),
        physicsAssists: sanitizePhysicsAssists(parsed.physicsAssists),
        carId: safeCarId,
        colorHex: !newStarter && typeof parsed.colorHex === 'string' ? parsed.colorHex : safeCarSpec.defaultColor,
        rimFinish:
          parsed.rimFinish === 'black' || parsed.rimFinish === 'gold' ? parsed.rimFinish : 'silver',
        bestRaceTime: typeof parsed.bestRaceTime === 'number' ? parsed.bestRaceTime : null,
        settings: sanitizeSettings(parsed.settings),
        xp: typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) ? Math.max(0, Math.round(parsed.xp)) : 0,
        driftBest: typeof parsed.driftBest === 'number' && Number.isFinite(parsed.driftBest) ? Math.max(0, Math.round(parsed.driftBest)) : 0,
        radarBestKmh: typeof parsed.radarBestKmh === 'number' && Number.isFinite(parsed.radarBestKmh) ? Math.max(0, Math.round(parsed.radarBestKmh)) : 0,
        mpWins: typeof parsed.mpWins === 'number' && Number.isFinite(parsed.mpWins) ? Math.max(0, Math.round(parsed.mpWins)) : 0,
        racesCompleted: typeof parsed.racesCompleted === 'number' && Number.isFinite(parsed.racesCompleted) ? Math.max(0, Math.round(parsed.racesCompleted)) : 0,
        radioStation:
          parsed.radioStation === 3
            ? 3
            : parsed.radioStation === 2
              ? 2
              : parsed.radioStation === 1 || parsed.radioStation === 5
                ? 1
                : 0,
        dailyLastClaimDate: typeof parsed.dailyLastClaimDate === 'string' ? parsed.dailyLastClaimDate : '',
        dailyStreak: typeof parsed.dailyStreak === 'number' && Number.isFinite(parsed.dailyStreak) ? Math.max(0, Math.round(parsed.dailyStreak)) : 0,
        ghostReplays: parsed.ghostReplays && typeof parsed.ghostReplays === 'object' ? parsed.ghostReplays : {},
      };
    }

    // Migrate only graphics settings & best race record from older versions.
    // Economy always starts cleanly with ONLY the single starter car unlocked.
    const legacyRaw = localStorage.getItem(LEGACY_V3_KEY) || localStorage.getItem(LEGACY_V2_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      return {
        moneyEgp: INITIAL_MONEY_EGP,
        egyptianPoundBalance: 0,
        ownedCarIds: ALL_AVAILABLE_CAR_IDS,
        ownedUpgradesByCar: { [STARTER_CAR_ID]: defaultOwned },
        equippedUpgradesByCar: { [STARTER_CAR_ID]: { ...DEFAULT_CAR_UPGRADES } },
        completedMissionIds: [],
        difficulty: 'medium',
        controlSettings: sanitizeControlSettings(undefined),
        carId: STARTER_CAR_ID,
        colorHex: starter.defaultColor,
        rimFinish: 'silver',
        bestRaceTime: typeof legacy.bestRaceTime === 'number' ? legacy.bestRaceTime : null,
        settings: sanitizeSettings(legacy.settings),
      };
    }
  } catch {
    // ignore storage errors
  }

  return {
    moneyEgp: INITIAL_MONEY_EGP,
    egyptianPoundBalance: 0,
    ownedCarIds: ALL_AVAILABLE_CAR_IDS,
    ownedUpgradesByCar: { [STARTER_CAR_ID]: defaultOwned },
    equippedUpgradesByCar: { [STARTER_CAR_ID]: { ...DEFAULT_CAR_UPGRADES } },
    completedMissionIds: [],
    difficulty: 'medium',
    controlSettings: sanitizeControlSettings(undefined),
    carId: STARTER_CAR_ID,
    colorHex: starter.defaultColor,
    rimFinish: 'silver',
    bestRaceTime: null,
    settings: DEFAULT_SETTINGS,
  };
}

const arenaBackdrop =
  'radial-gradient(circle at 50% 25%, rgba(14,165,233,0.22), rgba(7,17,29,0.96) 72%), linear-gradient(180deg, #07111d 0%, #050b14 100%)';


type P2PPose = { x: number; y: number; z: number; heading: number; speedKmh: number; at: number };

function VideoTile({ stream, label, mirrored }: { stream: MediaStream; label: string; mirrored: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return (
    <div className="relative w-[84px] h-[63px] sm:w-[120px] sm:h-[90px] rounded-lg overflow-hidden border border-white/30 bg-black/70">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className="w-full h-full object-cover"
        style={mirrored ? { transform: 'scaleX(-1)' } : undefined}
      />
      <span className="absolute bottom-0 inset-x-0 bg-black/55 text-[8px] font-bold text-white text-center truncate px-1">{label}</span>
    </div>
  );
}

export default function App() {
  const initialPrefs = useRef<SavedPrefs>(loadPrefs());
  const mountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FaresRacingEngine | null>(null);
  const lastRaceRef = useRef<{ trackId: string; difficulty: RaceDifficulty }>({
    trackId: RACE_TRACKS[0].id,
    difficulty: initialPrefs.current.difficulty,
  });

  const [ready, setReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(5);
  const [loadStage, setLoadStage] = useState(
    'جاري تجهيز خريطة السباق والسيارات...'
  );
  const [engineError, setEngineError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(orientation: portrait) and (pointer: coarse)').matches
  );
  const [portraitHintDismissed, setPortraitHintDismissed] = useState(false);

  useEffect(() => {
    const updateOrientation = () => {
      setIsPortrait(window.matchMedia('(orientation: portrait) and (pointer: coarse)').matches);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  const requestLandscapeMode = async () => {
    try {
      const root = document.documentElement as HTMLElement & {
        requestFullscreen?: () => Promise<void>;
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (root.requestFullscreen) {
          await root.requestFullscreen().catch(() => undefined);
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen().catch(() => undefined);
        }
      }
      const orientation = (window.screen as Screen & {
        orientation?: ScreenOrientation & { lock?: (value: string) => Promise<void> };
      }).orientation;
      await orientation?.lock?.('landscape').catch(() => undefined);
    } catch {
      // Some mobile browsers only allow orientation locking in installed/fullscreen apps.
    }
    setPortraitHintDismissed(true);
  };

  const [moneyEgp, setMoneyEgp] = useState<number>(initialPrefs.current.moneyEgp);
  const [egyptianPoundBalance, setEgyptianPoundBalance] = useState<number>(initialPrefs.current.egyptianPoundBalance);
  const [ownedCarIds, setOwnedCarIds] = useState<string[]>(initialPrefs.current.ownedCarIds);
  const [ownedUpgradesByCar, setOwnedUpgradesByCar] = useState<Record<string, CarOwnedUpgrades>>(
    initialPrefs.current.ownedUpgradesByCar
  );
  const [equippedUpgradesByCar, setEquippedUpgradesByCar] = useState<Record<string, CarUpgrades>>(
    initialPrefs.current.equippedUpgradesByCar
  );
  const [completedMissionIds, setCompletedMissionIds] = useState<string[]>(
    initialPrefs.current.completedMissionIds
  );
  const [difficulty, setDifficulty] = useState<RaceDifficulty>(initialPrefs.current.difficulty);
  const [controlSettings, setControlSettings] = useState<ControlSettings>(
    initialPrefs.current.controlSettings
  );
  const [physicsAssists, setPhysicsAssists] = useState<PhysicsAssistSettings>(
    initialPrefs.current.physicsAssists ?? DEFAULT_PHYSICS_ASSIST_SETTINGS
  );

  // Main Waiting-Room Lobby & Online Multiplayer Betting State
  const [screen, setScreen] = useState<'lobby' | 'playing'>('lobby');

  // Prevent phone screen from sleeping/dimming while actively driving.
  useEffect(() => {
    if (screen !== 'playing') return;
    let released = false;
    let sentinel: { release: () => Promise<void> } | null = null;
    const wakeNav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    const acquire = () => {
      if (released || document.visibilityState !== 'visible' || !wakeNav.wakeLock) return;
      wakeNav.wakeLock
        .request('screen')
        .then((s) => {
          if (released) {
            s.release().catch(() => undefined);
          } else {
            sentinel = s;
          }
        })
        .catch(() => undefined);
    };
    acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVis);
      sentinel?.release().catch(() => undefined);
    };
  }, [screen]);
  const [lobbyTab, setLobbyTab] = useState<LobbyTab>('home');
  const [previewCarId, setPreviewCarId] = useState<string>(initialPrefs.current.carId);
  const [previewColor, setPreviewColor] = useState<string>(initialPrefs.current.colorHex);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [racerName, setRacerName] = useState<string>(() => {
    try {
      return (localStorage.getItem(RACER_NAME_KEY) || '').trim();
    } catch {
      return '';
    }
  });
  const [playerId, setPlayerId] = useState<string>(() => {
    try {
      const saved = (localStorage.getItem(PLAYER_ID_KEY) || '').trim();
      if (isValidPlayerIdFormat(saved)) return saved;
      const existingName = (localStorage.getItem(RACER_NAME_KEY) || '').trim();
      if (existingName) {
        const fresh = generatePlayerId();
        localStorage.setItem(PLAYER_ID_KEY, fresh);
        return fresh;
      }
      return '';
    } catch {
      return '';
    }
  });
  const [racerInput, setRacerInput] = useState<string>('');
  const [entryMode, setEntryMode] = useState<'register' | 'restore'>('register');
  const [restoreIdInput, setRestoreIdInput] = useState<string>('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [accountBanned, setAccountBanned] = useState(false);
  const [accountBanReason, setAccountBanReason] = useState('');
  const [adminOpen, setAdminOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('admin') === '1' || window.location.hash.toLowerCase() === '#admin';
  });
  const adminMoneySeqRef = useRef<number>((() => {
    try {
      const n = Number(localStorage.getItem(ADMIN_MONEY_SEQ_KEY) || '0');
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    } catch {
      return 0;
    }
  })());
  const accountHydratedRef = useRef(false);
  const skipNextAutoHydrateRef = useRef(false);
  const lastCloudMoneyRef = useRef<{ playerId: string; moneyEgp: number } | null>(null);
  const inFlightSyncMoneyRef = useRef<number | null>(null);
  const skipNextDebouncedSyncMoneyRef = useRef<number | null>(null);

  const getKnownCloudMoney = useCallback((pid: string): number | null => {
    if (!pid) return null;
    if (lastCloudMoneyRef.current?.playerId === pid) {
      return lastCloudMoneyRef.current.moneyEgp;
    }
    const stored = loadLastCloudMoney(pid);
    if (stored !== null) {
      lastCloudMoneyRef.current = { playerId: pid, moneyEgp: stored };
    }
    return stored;
  }, []);

  const recordCloudMoney = useCallback((pid: string, money: number) => {
    if (!pid || !Number.isFinite(money)) return;
    const clean = Math.max(0, Math.round(money));
    lastCloudMoneyRef.current = { playerId: pid, moneyEgp: clean };
    saveLastCloudMoney(pid, clean);
  }, []);

  const shouldAcceptCloudMoney = useCallback(
    (
      pid: string,
      cloudDoc: PlayerAccountDoc,
      localMoney: number,
      isLiveSnapshot: boolean
    ): boolean => {
      if (cloudDoc.adminMoneySeq > adminMoneySeqRef.current) return true;
      const knownCloud = getKnownCloudMoney(pid);
      if (knownCloud !== null) {
        return (
          cloudDoc.moneyEgp !== knownCloud &&
          cloudDoc.moneyEgp !== inFlightSyncMoneyRef.current &&
          cloudDoc.moneyEgp !== localMoney
        );
      }
      if (isLiveSnapshot) {
        return (
          cloudDoc.moneyEgp !== inFlightSyncMoneyRef.current &&
          cloudDoc.moneyEgp !== localMoney
        );
      }
      // Initial load when no prior cloud snapshot is recorded (new device, cleared storage, or DB switch):
      // treat the existing Firestore document as authoritative over stale localStorage.
      return cloudDoc.moneyEgp !== localMoney;
    },
    [getKnownCloudMoney]
  );

  const hasAccount = Boolean(racerName.trim() && playerId);
  const [onlinePlayers, setOnlinePlayers] = useState<OnlinePresenceDoc[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<RaceInviteDoc[]>([]);
  const [invitedUids, setInvitedUids] = useState<string[]>([]);
  const [presenceSynced, setPresenceSynced] = useState(false);
  const [presenceError, setPresenceError] = useState('');

  const [openRooms, setOpenRooms] = useState<RaceRoomDoc[]>([]);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<RaceRoomDoc | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayerDoc[]>([]);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomError, setRoomError] = useState('');
  const [roomNotice, setRoomNotice] = useState('');
  const [mpRaceActive, setMpRaceActive] = useState(false);
  const [roomExitConfirmOpen, setRoomExitConfirmOpen] = useState(false);
  const roomRestoreAttemptedRef = useRef(false);
  const roomNullConfirmingRef = useRef<string | null>(null);
  const roomNullConfirmCountRef = useRef(0);
  const roomJoinedAtRef = useRef(0);
  const activeRoomCodeRef = useRef<string | null>(null);
  activeRoomCodeRef.current = activeRoomCode;
  const mpRaceActiveRef = useRef(false);
  mpRaceActiveRef.current = mpRaceActive;
  const backGuardPushedRef = useRef(false);
  const [mpResult, setMpResult] = useState<{
    won: boolean;
    winnerName: string;
    potEgp: number;
    currencyType: BetCurrency;
    trackNameAr: string;
  } | null>(null);
  const mpStartedCodeRef = useRef<string | null>(null);
  const mpFinishedCodeRef = useRef<string | null>(null);
  const mySlotIndexRef = useRef<number | null>(null);
  const mpCountdownTimerRef = useRef<number | null>(null);
  const roomPlayersRef = useRef<RoomPlayerDoc[]>([]);
  roomPlayersRef.current = roomPlayers;
  const lastValidRoomPlayersRef = useRef<{ code: string; players: RoomPlayerDoc[] }>({
    code: '',
    players: [],
  });
  const moneyRef = useRef(moneyEgp);
  moneyRef.current = moneyEgp;

  const [selectedCarId, setSelectedCarId] = useState(initialPrefs.current.carId);
  const [selectedColor, setSelectedColor] = useState(initialPrefs.current.colorHex);
  const [selectedRim, setSelectedRim] = useState<'silver' | 'black' | 'gold'>(
    initialPrefs.current.rimFinish
  );
  const [settings, setSettings] = useState<GraphicsSettings>(initialPrefs.current.settings);
  const [xp, setXp] = useState<number>(initialPrefs.current.xp ?? 0);
  const [driftBest, setDriftBest] = useState<number>(initialPrefs.current.driftBest ?? 0);
  const [radarBestKmh, setRadarBestKmh] = useState<number>(initialPrefs.current.radarBestKmh ?? 0);
  const [mpWins, setMpWins] = useState<number>(initialPrefs.current.mpWins ?? 0);
  const [racesCompleted, setRacesCompleted] = useState<number>(initialPrefs.current.racesCompleted ?? 0);
  const [radioStation, setRadioStation] = useState<0 | 1 | 2 | 3>(initialPrefs.current.radioStation ?? 0);
  const [dailyLastClaimDate, setDailyLastClaimDate] = useState<string>(initialPrefs.current.dailyLastClaimDate ?? '');
  const [dailyStreak, setDailyStreak] = useState<number>(initialPrefs.current.dailyStreak ?? 0);
  const [ghostReplays, setGhostReplays] = useState<Record<string, GhostSample[]>>(initialPrefs.current.ghostReplays ?? {});
  const [photoMode, setPhotoMode] = useState(false);
  const [photoFilter, setPhotoFilter] = useState<PhotoFilterId>('none');

  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyClaimable = dailyLastClaimDate !== todayKey;

  const [garageOpen, setGarageOpen] = useState(false);
  const [mapsOpen, setMapsOpen] = useState(false);
  const [selectedMapId, setSelectedMapId] = useState<RaceMapId>(() => {
    try {
      localStorage.setItem('fares_selected_map_v2', DEFAULT_RACE_MAP_ID);
    } catch {
      // ignore storage errors
    }
    return DEFAULT_RACE_MAP_ID;
  });
  const [mapSelectionError, setMapSelectionError] = useState('');
  const [hongKongAssetMissing, setHongKongAssetMissing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [racesOpen, setRacesOpen] = useState(false);
  const [racesInitialTab, setRacesInitialTab] = useState<'races' | 'missions'>('races');
  const [layoutEditMode, setLayoutEditMode] = useState(false);

  const [raceResult, setRaceResult] = useState<RaceResultSummary | null>(null);
  const [missionResult, setMissionResult] = useState<MissionResultSummary | null>(null);

  const [bestRaceTime, setBestRaceTime] = useState<number | null>(
    initialPrefs.current.bestRaceTime
  );
  const hudRef = useRef<HudState>({
    speedKmh: 0,
    gear: 1,
    rpm: 900,
    redlineRpm: 8500,
    nitro: 100,
    fuel: 100,
    placeText: 'تجول حر',
    timerText: '',
    countdownText: '',
    raceStatus: 'free',
    toastText: '',
    cameraLabel: 'كاميرا مطاردة',
    muted: false,
    isDrifting: false,
    isNitroActive: false,
    speedFxOpacity: 0,
    districtName: 'حلبة ديترويت',
    bestRaceTime: initialPrefs.current.bestRaceTime,
    wantedLevel: 0,
    pursuitCount: 0,
    radarSpeedKmh: 0,
    absActive: false,
    lightsOn: true,
    overspeedAlert: false,
    speedLimitKmh: 120,
    cruiseActive: false,
    cruiseTargetKmh: 0,
    dayClockLabel: '15:50',
    playerX: 0,
    playerZ: 0,
    playerHeading: 0,
    rivalsPositions: [],
    fps: 60,
    activeMission: null,
    raceTargetX: null,
    raceTargetZ: null,
    raceTargetDistM: 0,
    raceTargetBearingRelRad: 0,
    activeTrackNameAr: '',
  });
  const hudListenersRef = useRef<Set<HudListener>>(new Set());
  const publishHud = useCallback((next: HudState | ((prev: HudState) => HudState)) => {
    const resolved = typeof next === 'function' ? next(hudRef.current) : next;
    hudRef.current = resolved;
    setBestRaceTime((prev) => (prev === resolved.bestRaceTime ? prev : resolved.bestRaceTime));
    hudListenersRef.current.forEach((listener) => listener(resolved));
  }, []);

  // Persist user economy, garage, missions, controls & graphics preferences
  useEffect(() => {
    try {
      const payload: SavedPrefs = {
        moneyEgp,
        egyptianPoundBalance,
        ownedCarIds,
        ownedUpgradesByCar,
        equippedUpgradesByCar,
        completedMissionIds,
        difficulty,
        controlSettings,
        physicsAssists,
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
        bestRaceTime,
        settings,
        xp,
        driftBest,
        radarBestKmh,
        mpWins,
        racesCompleted,
        radioStation,
        dailyLastClaimDate,
        dailyStreak,
        ghostReplays,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [
    moneyEgp,
    egyptianPoundBalance,
    ownedCarIds,
    ownedUpgradesByCar,
    equippedUpgradesByCar,
    completedMissionIds,
    difficulty,
    controlSettings,
    physicsAssists,
    selectedCarId,
    selectedColor,
    selectedRim,
    bestRaceTime,
    settings,
    xp,
    driftBest,
    radarBestKmh,
    mpWins,
    racesCompleted,
    radioStation,
    dailyLastClaimDate,
    dailyStreak,
    ghostReplays,
  ]);

  const handleRaceComplete = useCallback((summary: RaceResultSummary) => {
    setMoneyEgp((prev) => prev + summary.totalEgp);
    setRacesCompleted((prev) => prev + 1);
    setRaceResult(summary);
  }, []);

  const handleMissionComplete = useCallback((summary: MissionResultSummary) => {
    if (summary.success) {
      setMoneyEgp((prev) => prev + summary.rewardEgp);
      setCompletedMissionIds((prev) =>
        prev.includes(summary.missionId) ? prev : [...prev, summary.missionId]
      );
    }
    setMissionResult(summary);
  }, []);

  // Sync completed missions & steering sensitivity with engine
  useEffect(() => {
    engineRef.current?.setCompletedMissions(completedMissionIds);
  }, [completedMissionIds, ready]);

  // VPN speed mode is reserved for signed-in game admins (checked again inside the engine).
  const adminVpnAllowed = isAdminUser(authUser);
  // Room voice chat (WebRTC). One instance per active room.
  const voiceRef = useRef<VoiceChat | null>(null);
  const p2pPosesRef = useRef<Map<string, P2PPose>>(new Map());
  const [voiceState, setVoiceState] = useState<VoiceState>({ camOn: false, micOn: false, muted: false, error: '', connected: 0 });
  const [voiceVideos, setVoiceVideos] = useState<Record<string, MediaStream>>({});
  useEffect(() => {
    if (!activeRoomCode || !playerId) return;
    const voice = new VoiceChat(activeRoomCode, playerId, setVoiceState, setVoiceVideos);
    voiceRef.current = voice;
    p2pPosesRef.current.clear();
    voice.setTelemetryHandler((peerId, data) => {
      const d = data as Partial<P2PPose> | null;
      if (!d || ![d.x, d.y, d.z, d.heading, d.speedKmh].every((n) => typeof n === 'number' && Number.isFinite(n))) return;
      p2pPosesRef.current.set(peerId, {
        x: d.x as number,
        y: d.y as number,
        z: d.z as number,
        heading: d.heading as number,
        speedKmh: d.speedKmh as number,
        at: Date.now(),
      });
    });
    return () => {
      voice.dispose();
      voiceRef.current = null;
      setVoiceState({ camOn: false, micOn: false, muted: false, error: '', connected: 0 });
      setVoiceVideos({});
    };
  }, [activeRoomCode, playerId]);
  useEffect(() => {
    voiceRef.current?.setPeers(roomPlayers.map((p) => p.uid));
  }, [roomPlayers, activeRoomCode]);
  useEffect(() => {
    if (!voiceState.error) return;
    const t = window.setTimeout(() => setVoiceState((v) => ({ ...v, error: '' })), 14000);
    return () => window.clearTimeout(t);
  }, [voiceState.error]);
  const [vpnPaid, setVpnPaid] = useState(false);
  useEffect(() => {
    const active = !!playerId && vpnDaysLeft(playerId) > 0;
    setVpnPaid(active);
    engineRef.current?.setVpnPaid(active);
  }, [playerId, ready, settingsOpen]);
  useEffect(() => {
    engineRef.current?.setVpnPaid(vpnPaid);
  }, [vpnPaid]);
  const [adminVpnEnabled, setAdminVpnEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fr_admin_vpn') !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    engineRef.current?.setAdminVpnEnabled(adminVpnEnabled);
    try {
      localStorage.setItem('fr_admin_vpn', adminVpnEnabled ? '1' : '0');
    } catch {
      // storage unavailable: the switch still works for this session
    }
  }, [adminVpnEnabled, ready]);
  useEffect(() => {
    engineRef.current?.setAdminVpnAllowed(adminVpnAllowed);
  }, [adminVpnAllowed, ready]);

  useEffect(() => {
    engineRef.current?.setWheelSensitivity(controlSettings.wheelSensitivity);
  }, [controlSettings.wheelSensitivity, ready]);

  useEffect(() => {
    engineRef.current?.setPhysicsAssistSettings(physicsAssists);
  }, [physicsAssists, ready]);

  // Live 3D Showroom Camera activates whenever Lobby or Garage is open
  useEffect(() => {
    engineRef.current?.setShowroomMode(garageOpen || screen === 'lobby');
  }, [garageOpen, screen, ready]);

  // Clear stuck driving inputs whenever leaving gameplay or opening any modal overlay
  useEffect(() => {
    if (screen !== 'playing' || garageOpen || racesOpen || mapsOpen || settingsOpen || adminOpen) {
      engineRef.current?.clearInputs();
    }
  }, [screen, garageOpen, racesOpen, mapsOpen, settingsOpen, adminOpen]);

  // Boot Firestore connection check & track Firebase Auth state solely for Admin Panel (edxf542@gmail.com)
  useEffect(() => {
    void testFirestoreConnection();
    void consumeGoogleRedirectResult().catch((err) => {
      const parsed = formatGoogleAuthErrorAr(err);
      setAuthError(parsed.message);
    });
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Online Presence Heartbeat (shows ALL active players in the Online Arena without Google Sign-In)
  const triggerPresenceBeat = useCallback(() => {
    if (!playerId || !racerName.trim() || accountBanned) return;
    const status: PresenceStatus = mpRaceActive
      ? 'racing'
      : activeRoomCode
        ? 'in_room'
        : screen === 'playing'
          ? 'driving'
          : 'lobby';
    void publishOnlinePresence({
      uid: playerId,
      displayName: racerName,
      photoURL: '',
      carId: selectedCarId,
      colorHex: selectedColor,
      status,
      roomCode: activeRoomCode || '',
    }).then((res) => {
      if (res.ok) {
        setPresenceSynced(true);
        setPresenceError('');
      } else {
        setPresenceSynced(false);
        const msg = res.error instanceof Error ? res.error.message : String(res.error || '');
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setPresenceError('صلاحيات قاعدة البيانات تمنع تسجيل الاتصال حالياً — يرجى تحديث قواعد Firestore.');
        } else {
          setPresenceError('تعذر الاتصال بقاعدة البيانات حالياً — جاري إعادة المحاولة...');
        }
      }
    });
  }, [playerId, racerName, accountBanned, selectedCarId, selectedColor, screen, activeRoomCode, mpRaceActive]);

  useEffect(() => {
    if (!playerId || !racerName.trim() || accountBanned) {
      setPresenceSynced(false);
      return;
    }
    triggerPresenceBeat();
    const fastPresence = screen === 'lobby' && (lobbyTab === 'friends' || Boolean(activeRoomCode));
    const beatMs = presenceError ? 20_000 : fastPresence ? 25_000 : 60_000;
    const iv = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') triggerPresenceBeat();
    }, beatMs);
    const onResume = () => {
      if (document.visibilityState !== 'hidden') {
        triggerPresenceBeat();
      }
    };
    const onBye = () => {
      // Only remove presence marker — never delete or exit the player's room!
      void setOfflinePresence(playerId);
    };
    window.addEventListener('focus', onResume);
    window.addEventListener('online', onResume);
    window.addEventListener('pageshow', onResume);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pagehide', onBye);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('online', onResume);
      window.removeEventListener('pageshow', onResume);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pagehide', onBye);
    };
  }, [playerId, racerName, accountBanned, screen, lobbyTab, activeRoomCode, presenceError, triggerPresenceBeat]);

  // Subscribe to all real online players & incoming race challenges
  useEffect(() => {
    if (!playerId || !racerName.trim() || accountBanned) {
      setOnlinePlayers([]);
      setIncomingInvites([]);
      return;
    }
    // Keep online presence LIVE throughout the lobby — including INSIDE waiting rooms —
    // so the player count badge and invite list update instantaneously in real time.
    const needsPresenceList = screen === 'lobby';
    const unsubPresence = !needsPresenceList ? () => undefined : subscribeOnlinePlayers(
      (list) => {
        setOnlinePlayers(list);
        setPresenceError('');
        setPresenceSynced(true);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setPresenceError('صلاحيات قاعدة البيانات تمنع قراءة قائمة المتصلين حالياً.');
        } else {
          setPresenceError('تعذر جلب قائمة اللاعبين المتصلين حالياً.');
        }
      }
    );
    const unsubInvites = subscribeIncomingInvites(playerId, (list) => setIncomingInvites(list));
    return () => {
      unsubPresence();
      unsubInvites();
    };
  }, [playerId, racerName, accountBanned, screen]);

  // Guard against accidental tab close, swipe-refresh, or Android/browser Back exit while in a room
  useEffect(() => {
    if (!activeRoomCode) {
      backGuardPushedRef.current = false;
      setRoomExitConfirmOpen(false);
      return;
    }
    try {
      if (!backGuardPushedRef.current) {
        window.history.pushState({ frRoomLock: activeRoomCode }, '');
        backGuardPushedRef.current = true;
      }
    } catch {
      // History API may be restricted in sandboxed frames
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!activeRoomCodeRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onPopState = () => {
      if (!activeRoomCodeRef.current) return;
      try {
        window.history.pushState({ frRoomLock: activeRoomCodeRef.current }, '');
      } catch {
        // ignore
      }
      setRoomNotice(
        mpRaceActiveRef.current
          ? 'أنت داخل سباق مباشر — أكمل السباق أو استخدم زر الخروج للتأكيد.'
          : 'أنت داخل غرفة — استخدم زر مغادرة الغرفة إذا أردت الخروج.'
      );
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState);
    };
  }, [activeRoomCode]);

  // Persist activeRoomCode so accidental mobile reloads or tab switches never kick the player out of their room
  useEffect(() => {
    try {
      if (activeRoomCode) {
        localStorage.setItem('fr_active_room_code_v1', activeRoomCode);
      } else {
        localStorage.removeItem('fr_active_room_code_v1');
      }
    } catch {
      // Storage unavailable in private mode
    }
  }, [activeRoomCode]);

  // Restore active room once on boot if the player reloaded while still seated in a room
  useEffect(() => {
    if (!playerId || !racerName.trim() || accountBanned || activeRoomCode || roomRestoreAttemptedRef.current) return;
    let savedCode = '';
    try {
      savedCode = localStorage.getItem('fr_active_room_code_v1') || '';
    } catch {
      return;
    }
    if (!savedCode || savedCode.length !== 6) {
      roomRestoreAttemptedRef.current = true;
      return;
    }
    roomRestoreAttemptedRef.current = true;
    void verifyRoomAndPlayerOnServer(savedCode, playerId).then(({ room, player, networkError }) => {
      if (networkError) {
        // Retry once later when online instead of throwing away the saved room code
        roomRestoreAttemptedRef.current = false;
        return;
      }
      if (!room || !player || room.status === 'finished') {
        try {
          localStorage.removeItem('fr_active_room_code_v1');
        } catch {
          // ignore
        }
        return;
      }
      roomJoinedAtRef.current = Date.now();
      roomNullConfirmCountRef.current = 0;
      setActiveRoom(room);
      setActiveRoomCode(room.code);
      mySlotIndexRef.current = player.slotIndex;
      setRoomNotice('تمت استعادة غرفتك بنجاح ✓');
      setScreen('lobby');
      setLobbyTab('friends');
    });
  }, [playerId, racerName, accountBanned, activeRoomCode]);

  // Subscribe to open waiting rooms when browsing Online Arena tab
  useEffect(() => {
    if (!playerId || !racerName.trim() || accountBanned || screen !== 'lobby' || lobbyTab !== 'friends' || activeRoomCode) return;
    const unsub = subscribeOpenRooms(
      (rooms) => {
        setOpenRooms(rooms);
        setRoomError('');
      },
      (err) => {
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setRoomError('صلاحيات قاعدة البيانات تمنع عرض الغرف المفتوحة حالياً.');
        } else {
          const code = (err as { code?: string })?.code || '';
          const detail = msg.replace(/\s+/g, ' ').slice(0, 140);
          setRoomError(`تعذر تحديث قائمة الغرف حالياً${code ? ` (${code})` : ''}${detail ? ` — ${detail}` : ''}`);
        }
      }
    );
    return unsub;
  }, [playerId, racerName, accountBanned, screen, lobbyTab, activeRoomCode]);

  // Subscribe to active room & its players (with server-confirmed anti-auto-kick protection)
  useEffect(() => {
    if (!playerId || !activeRoomCode) return;
    let alive = true;
    const releaseRoomLocally = (noticeMsg?: string) => {
      if (mpCountdownTimerRef.current !== null) {
        window.clearTimeout(mpCountdownTimerRef.current);
        mpCountdownTimerRef.current = null;
      }
      mpStartedCodeRef.current = null;
      mpFinishedCodeRef.current = null;
      mySlotIndexRef.current = null;
      setActiveRoom(null);
      setActiveRoomCode(null);
      setRoomPlayers([]);
      setMpRaceActive(false);
      engineRef.current?.stopMultiplayerRace();
      if (noticeMsg) setRoomNotice(noticeMsg);
    };

    const unsubRoom = subscribeRoom(
      activeRoomCode,
      (room) => {
        if (!alive) return;
        if (!room) {
          // Never auto-kick the player while they are actively racing!
          if (mpRaceActiveRef.current) {
            setRoomError('انقطع الاتصال ببيانات الغرفة مؤقتاً — أكمل السباق وسيتم المزامنة تلقائياً.');
            return;
          }
          // Verify directly with the Firestore server twice before ever closing a room locally.
          if (roomNullConfirmingRef.current === activeRoomCode) return;
          roomNullConfirmingRef.current = activeRoomCode;
          const justJoined = Date.now() - roomJoinedAtRef.current < 8_000;
          void verifyRoomAndPlayerOnServer(activeRoomCode, playerId).then((check) => {
            if (!alive) {
              roomNullConfirmingRef.current = null;
              return;
            }
            if (check.networkError) {
              roomNullConfirmingRef.current = null;
              setRoomError('انقطع الاتصال مؤقتاً — جاري الحفاظ على مكانك في الغرفة وإعادة الاتصال...');
              return;
            }
            if (check.room) {
              roomNullConfirmingRef.current = null;
              roomNullConfirmCountRef.current = 0;
              setActiveRoom(check.room);
              setRoomError('');
              return;
            }
            if (justJoined || roomNullConfirmCountRef.current < 1) {
              roomNullConfirmCountRef.current += 1;
              setRoomError('جاري التأكد من حالة الغرفة مع السيرفر...');
              window.setTimeout(() => {
                if (roomNullConfirmingRef.current === activeRoomCode) {
                  roomNullConfirmingRef.current = null;
                }
                if (!alive || activeRoomCodeRef.current !== activeRoomCode || mpRaceActiveRef.current) return;
                void verifyRoomAndPlayerOnServer(activeRoomCode, playerId).then((recheck) => {
                  if (!alive || activeRoomCodeRef.current !== activeRoomCode) return;
                  if (recheck.networkError) {
                    setRoomError('انقطع الاتصال مؤقتاً — تم الحفاظ على مكانك في الغرفة.');
                    return;
                  }
                  if (recheck.room) {
                    roomNullConfirmCountRef.current = 0;
                    setActiveRoom(recheck.room);
                    setRoomError('');
                    return;
                  }
                  if (!mpRaceActiveRef.current && Date.now() - roomJoinedAtRef.current >= 8_000) {
                    releaseRoomLocally('تم إغلاق الغرفة من السيرفر.');
                  }
                });
              }, 1200);
              return;
            }
            roomNullConfirmingRef.current = null;
            releaseRoomLocally('تم إغلاق الغرفة أو انتهاء السباق.');
          });
          return;
        }
        roomNullConfirmingRef.current = null;
        roomNullConfirmCountRef.current = 0;
        setActiveRoom(room);
        setRoomError('');
      },
      (err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : String(err || '');
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          setRoomError('صلاحيات قاعدة البيانات تمنع قراءة بيانات الغرفة حالياً.');
        } else {
          setRoomError('انقطع الاتصال ببيانات الغرفة مؤقتاً — جاري إعادة المحاولة...');
        }
      }
    );
    const unsubPlayers = subscribeRoomPlayers(
      activeRoomCode,
      (players) => {
        if (!alive) return;
        // Guard against transient empty reconnect snapshots wiping visible cars in the room.
        if (
          players.length === 0 &&
          lastValidRoomPlayersRef.current.code === activeRoomCode &&
          lastValidRoomPlayersRef.current.players.length > 0
        ) {
          return;
        }
        if (players.length > 0) {
          lastValidRoomPlayersRef.current = { code: activeRoomCode, players };
        }
        setRoomPlayers(players);
        const me = players.find((p) => p.uid === playerId);
        if (me && Number.isFinite(me.slotIndex)) {
          mySlotIndexRef.current = me.slotIndex;
        }
      },
      () => {
        if (!alive) return;
        setRoomError('تعذر تحديث قائمة لاعبي الغرفة حالياً — سيتم المحاولة تلقائياً.');
      }
    );

    // Gentle heartbeat while waiting in a room so everyone sees active presence accurately
    const hb = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void touchRoomPlayerHeartbeat(activeRoomCode, playerId);
    }, 35_000);

    // Re-sync room immediately when a phone wakes from sleep or regains signal
    const onRecover = () => {
      if (document.visibilityState === 'hidden') return;
      void verifyRoomAndPlayerOnServer(activeRoomCode, playerId).then((check) => {
        if (!alive || check.networkError) return;
        if (check.room) {
          setActiveRoom(check.room);
          setRoomError('');
          if (check.player) {
            mySlotIndexRef.current = check.player.slotIndex;
          }
          void touchRoomPlayerHeartbeat(activeRoomCode, playerId);
        }
      });
    };
    window.addEventListener('online', onRecover);
    document.addEventListener('visibilitychange', onRecover);

    return () => {
      alive = false;
      window.clearInterval(hb);
      window.removeEventListener('online', onRecover);
      document.removeEventListener('visibilitychange', onRecover);
      unsubRoom();
      unsubPlayers();
    };
  }, [playerId, activeRoomCode]);

  // Feed remote opponent cars into the 3D engine both in the waiting room and during the race
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !playerId) return;
    if (!activeRoomCode) {
      engine.setRoomShowcaseOpponents([]);
      return;
    }
    const remotes = roomPlayers
      .filter((p) => p.uid !== playerId)
      .map(decodeRoomPlayerPose);
    if (mpRaceActive) {
      engine.setMultiplayerOpponents(remotes);
    } else if (screen === 'lobby' && (!activeRoom || activeRoom.status === 'waiting')) {
      engine.setRoomShowcaseOpponents(remotes);
    }
  }, [roomPlayers, mpRaceActive, activeRoomCode, activeRoom, screen, playerId]);

  // Overlay fresh peer-to-peer positions on the Firestore ones while racing (about 10 updates/s).
  useEffect(() => {
    if (!mpRaceActive || !activeRoomCode || !playerId) return;
    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine || p2pPosesRef.current.size === 0) return;
      const now = Date.now();
      const remotes = roomPlayersRef.current
        .filter((p) => p.uid !== playerId)
        .map((p) => {
          const base = decodeRoomPlayerPose(p);
          const live = p2pPosesRef.current.get(p.uid);
          if (live && now - live.at < 1500) {
            return { ...base, x: live.x, y: live.y, z: live.z, heading: live.heading, speedKmh: live.speedKmh };
          }
          return base;
        });
      if (remotes.length > 0) engine.setMultiplayerOpponents(remotes);
    }, 100);
    return () => window.clearInterval(timer);
  }, [mpRaceActive, activeRoomCode, playerId]);

  // Keep the local player's chosen car, paint & rims synced inside the waiting room so friends see updates live
  useEffect(() => {
    if (!activeRoomCode || !playerId || activeRoom?.status !== 'waiting') return;
    const me = roomPlayersRef.current.find((p) => p.uid === playerId);
    if (!me) return;
    if (me.carId === selectedCarId && me.colorHex === selectedColor && (me.rimFinish || 'silver') === selectedRim) return;
    void updateRoomPlayerPreRace(activeRoomCode, playerId, {
      ready: me.ready,
      carId: selectedCarId,
      colorHex: selectedColor,
      rimFinish: selectedRim,
      name: racerName.trim() || me.name || 'متسابق',
    }).catch(() => {});
  }, [selectedCarId, selectedColor, selectedRim, activeRoomCode, activeRoom?.status, playerId, racerName]);

  // React to room lifecycle transitions (countdown -> race -> finished)
  useEffect(() => {
    if (!activeRoom || !playerId || !ready) return;

    if (
      (activeRoom.status === 'countdown' || activeRoom.status === 'racing') &&
      mpStartedCodeRef.current !== activeRoom.code
    ) {
      mpStartedCodeRef.current = activeRoom.code;
      mpFinishedCodeRef.current = null;
      const myDoc = roomPlayers.find((p) => p.uid === playerId);
      const slotIndex = myDoc?.slotIndex ?? mySlotIndexRef.current ?? 0;

      // Ensure player uses their real owned car (never a lobby preview)
      const ownedUpgrades = equippedUpgradesByCar[selectedCarId] || DEFAULT_CAR_UPGRADES;
      engineRef.current?.restoreOwnedPlayerCar(selectedCarId, selectedColor, selectedRim, ownedUpgrades);

      setScreen('playing');
      setGarageOpen(false);
      setRacesOpen(false);
      setMapsOpen(false);
      setSettingsOpen(false);
      setMpResult(null);
      setRadioStation(1);
      engineRef.current?.setRadioStation(1, true);

      const code = activeRoom.code;
      const myName = racerName.trim() || 'متسابق';
      const multiplayerEngine = engineRef.current;
      if (multiplayerEngine) {
        multiplayerEngine.setRoomBetEgp(activeRoom.betEgp);
        void multiplayerEngine
          .startMultiplayerRace(activeRoom.trackId, slotIndex, async (finishTimeMs) => {
            if (mpFinishedCodeRef.current === code) return;
            mpFinishedCodeRef.current = code;
            try {
              const outcome = await finishMultiplayerRaceAndClaim(
                code,
                playerId,
                myName,
                finishTimeMs
              );
              if (outcome.newMoneyEgp !== null) {
                recordCloudMoney(playerId, outcome.newMoneyEgp);
                skipNextDebouncedSyncMoneyRef.current = outcome.newMoneyEgp;
                moneyRef.current = outcome.newMoneyEgp;
                setMoneyEgp(outcome.newMoneyEgp);
                if (outcome.newEgyptianPoundBalance !== null) setEgyptianPoundBalance(outcome.newEgyptianPoundBalance);
              }
              if (outcome.won) {
                setMpWins((prev) => prev + 1);
              }
              setRacesCompleted((prev) => prev + 1);
              setMpResult({
                won: outcome.won,
                winnerName: outcome.winnerName,
                potEgp: outcome.potEgp,
                currencyType: activeRoom.currencyType || 'coins',
                trackNameAr: activeRoom.trackNameAr,
              });
            } catch {
              setMpResult({
                won: false,
                winnerName: activeRoom.winnerName || 'الفائز',
                potEgp: activeRoom.potEgp,
                currencyType: activeRoom.currencyType || 'coins',
                trackNameAr: activeRoom.trackNameAr,
              });
            }
          }, parseRoomDistanceKm(activeRoom.trackNameAr))
          .then(() => {
            const track = RACE_TRACKS.find((item) => item.id === activeRoom.trackId);
            if (track) {
              setSelectedMapId(track.mapId);
              try { localStorage.setItem('fares_selected_map_v2', track.mapId); } catch { /* storage may be unavailable */ }
            }
            // Re-apply the room's latest opponent snapshots after the shared race map
            // finishes loading using roomPlayersRef to avoid reading a stale closure.
            const initialRemotePoses = roomPlayersRef.current
              .filter((p) => p.uid !== playerId)
              .map(decodeRoomPlayerPose);
            multiplayerEngine.setMultiplayerOpponents(initialRemotePoses);
            const initialTel = multiplayerEngine.getLocalRaceTelemetry();
            if (initialTel) {
              void pushLocalRaceTelemetry(code, playerId, initialTel);
            }
            setMpRaceActive(true);
            if (activeRoom.status === 'countdown') {
              if (mpCountdownTimerRef.current !== null) {
                window.clearTimeout(mpCountdownTimerRef.current);
              }
              const remainingMs = activeRoom.startAtMs > 0 ? Math.max(400, activeRoom.startAtMs - Date.now()) : 3800;
              // Allow non-host players a small grace delay to act as failover if the host disconnects
              const delayMs = activeRoom.hostUid === playerId ? remainingMs : remainingMs + 1200;
              mpCountdownTimerRef.current = window.setTimeout(() => {
                mpCountdownTimerRef.current = null;
                void markRoomRacing(code);
              }, delayMs);
            }
          })
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error('Failed to load the selected multiplayer race map:', error);
            setRoomError(message);
            mpStartedCodeRef.current = null;
            multiplayerEngine.stopMultiplayerRace();
            setMpRaceActive(false);
            setScreen('lobby');
            setLobbyTab('friends');
          });
      } else {
        setRoomError('محرك اللعبة غير جاهز بعد.');
        setMpRaceActive(false);
        setScreen('lobby');
        setLobbyTab('friends');
      }

    }

    if (activeRoom.status === 'finished' && mpRaceActive && mpFinishedCodeRef.current !== activeRoom.code) {
      mpFinishedCodeRef.current = activeRoom.code;
      setMpResult({
        won: activeRoom.winnerUid === playerId,
        winnerName: activeRoom.winnerName || 'الفائز',
        potEgp: activeRoom.potEgp,
        currencyType: activeRoom.currencyType || 'coins',
        trackNameAr: activeRoom.trackNameAr,
      });
    }
  }, [
    activeRoom,
    playerId,
    racerName,
    ready,
    roomPlayers,
    equippedUpgradesByCar,
    selectedCarId,
    selectedColor,
    selectedRim,
    mpRaceActive,
  ]);

  // Live position sync (180ms ≈ 5.5 Hz) while racing online, firing immediately on join
  useEffect(() => {
    if (!mpRaceActive || !activeRoomCode || !playerId) return;
    if (activeRoom?.status === 'finished') return;
    let last: { x: number; z: number; s: number } | null = null;
    let lastAt = 0;
    let lastP2pAt = 0;
    const pushNow = () => {
      const tel = engineRef.current?.getLocalRaceTelemetry();
      if (!tel) return;
      const now = Date.now();
      // Live positions go peer-to-peer (free, no Firestore quota).
      const voice = voiceRef.current;
      if (voice && now - lastP2pAt >= 100) {
        lastP2pAt = now;
        voice.sendTelemetry({ x: tel.x, y: tel.y, z: tel.z, heading: tel.heading, speedKmh: tel.speedKmh });
      }
      // Firestore is only the fallback: slow heartbeat when everyone is linked, faster otherwise.
      const linked = !!voice?.allPeersLinked();
      const minGap = linked ? 4000 : 450;
      const still =
        last &&
        Math.abs(tel.x - last.x) < 0.3 &&
        Math.abs(tel.z - last.z) < 0.3 &&
        Math.abs(tel.speedKmh - last.s) < 2;
      if (now - lastAt < minGap) return;
      if (still && now - lastAt < 3000) return;
      last = { x: tel.x, z: tel.z, s: tel.speedKmh };
      lastAt = now;
      void pushLocalRaceTelemetry(activeRoomCode, playerId, tel);
    };
    pushNow();
    const timer = window.setInterval(pushNow, 100);
    return () => window.clearInterval(timer);
  }, [mpRaceActive, activeRoomCode, playerId, activeRoom?.status]);

  const applyCloudAccountSnapshot = useCallback((cloudDoc: PlayerAccountDoc) => {
    setMoneyEgp(cloudDoc.moneyEgp);
    setOwnedCarIds(Array.from(new Set([...ALL_AVAILABLE_CAR_IDS, ...cloudDoc.ownedCarIds])));
    setSelectedCarId(cloudDoc.selectedCarId);
    setSelectedColor(cloudDoc.selectedColor);
    setSelectedRim(cloudDoc.selectedRim);
    setPreviewCarId(cloudDoc.selectedCarId);
    setPreviewColor(cloudDoc.selectedColor);
    setOwnedUpgradesByCar(cloudDoc.ownedUpgrades);
    setEquippedUpgradesByCar(cloudDoc.equippedUpgrades);
    setCompletedMissionIds(cloudDoc.completedMissionIds);
    setXp(cloudDoc.xp);
    setDriftBest(cloudDoc.driftBest);
    setRadarBestKmh(cloudDoc.radarBestKmh);
    setMpWins(cloudDoc.mpWins);
    setRacesCompleted(cloudDoc.racesCompleted);
    setDailyLastClaimDate(cloudDoc.dailyLastClaimDate);
    setDailyStreak(cloudDoc.dailyStreak);
    if (cloudDoc.bestRaceTime !== null) {
      publishHud((prev) => ({ ...prev, bestRaceTime: cloudDoc.bestRaceTime }));
    }
    adminMoneySeqRef.current = cloudDoc.adminMoneySeq;
    recordCloudMoney(cloudDoc.playerId, cloudDoc.moneyEgp);
    persistLocalMoneyNow(cloudDoc.moneyEgp);
    moneyRef.current = cloudDoc.moneyEgp;
    skipNextDebouncedSyncMoneyRef.current = cloudDoc.moneyEgp;
    try {
      localStorage.setItem(ADMIN_MONEY_SEQ_KEY, String(cloudDoc.adminMoneySeq));
    } catch {
      // ignore
    }
    const carUpg = cloudDoc.equippedUpgrades[cloudDoc.selectedCarId] || DEFAULT_CAR_UPGRADES;
    engineRef.current?.restoreOwnedPlayerCar(
      cloudDoc.selectedCarId,
      cloudDoc.selectedColor,
      cloudDoc.selectedRim,
      carUpg
    );
    engineRef.current?.setEconomyStats(cloudDoc.xp, cloudDoc.driftBest, cloudDoc.radarBestKmh);
    engineRef.current?.setCompletedMissions(cloudDoc.completedMissionIds);
  }, [recordCloudMoney]);

  const applyActivePlayerMoneyFromCloud = useCallback(
    (pid: string, nextMoney: number, nextAdminSeq: number) => {
      const clean = Math.max(0, Math.round(nextMoney));
      if (nextAdminSeq !== adminMoneySeqRef.current) {
        adminMoneySeqRef.current = nextAdminSeq;
        try {
          localStorage.setItem(ADMIN_MONEY_SEQ_KEY, String(nextAdminSeq));
        } catch {
          // ignore
        }
      }
      recordCloudMoney(pid, clean);
      persistLocalMoneyNow(clean);
      skipNextDebouncedSyncMoneyRef.current = clean;
      moneyRef.current = clean;
      setMoneyEgp(clean);
    },
    [recordCloudMoney]
  );

  const lastManualSyncAtRef = useRef<number>(0);
  const refreshAccountFromCloud = useCallback(
    async (manual = false) => {
      if (!playerId || !racerName.trim()) return;
      const now = Date.now();
      if (!manual && now - lastManualSyncAtRef.current < 4000) return;
      lastManualSyncAtRef.current = now;
      try {
        const freshDoc = await fetchPlayerAccountById(playerId);
        if (!freshDoc) return;
        if (freshDoc.banned) {
          setAccountBanned(true);
          setAccountBanReason(freshDoc.banReason || 'مخالفة قوانين اللعبة');
          return;
        }
        setAccountBanned(false);
        setAccountBanReason('');
        if (
          manual ||
          shouldAcceptCloudMoney(playerId, freshDoc, moneyRef.current, true)
        ) {
          if (freshDoc.moneyEgp !== moneyRef.current) {
            applyActivePlayerMoneyFromCloud(playerId, freshDoc.moneyEgp, freshDoc.adminMoneySeq);
            if (manual) {
              engineRef.current?.say(
                `💰 تم تحديث رصيدك: ${formatEgp(freshDoc.moneyEgp)}`,
                3200
              );
            }
          } else {
            recordCloudMoney(playerId, freshDoc.moneyEgp);
          }
        }
      } catch {
        if (manual) {
          engineRef.current?.say(
            '⚠️ تعذر الاتصال بقاعدة البيانات حالياً، تحقق من الإنترنت.',
            3200
          );
        }
      }
    },
    [playerId, racerName, shouldAcceptCloudMoney, applyActivePlayerMoneyFromCloud, recordCloudMoney]
  );

  useEffect(() => {
    if (!playerId || !racerName.trim()) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshAccountFromCloud(false);
    };
    window.addEventListener('focus', onFocusOrVisible);
    window.addEventListener('online', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      window.removeEventListener('online', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [playerId, racerName, refreshAccountFromCloud]);

  // Register player account in Firestore DB & subscribe to live ban status + admin balance updates
  useEffect(() => {
    if (!playerId || !racerName.trim()) return;
    let active = true;
    let retryTimer = 0;
    let retryAttempt = 0;
    let registering = false;
    accountHydratedRef.current = false;

    const handleRegisteredDoc = (initialDoc: PlayerAccountDoc) => {
      if (initialDoc.banned) {
        setAccountBanned(true);
        setAccountBanReason(initialDoc.banReason || 'مخالفة قوانين اللعبة');
      } else {
        setAccountBanned(false);
        setAccountBanReason('');
      }
      if (initialDoc.adminMoneySeq < adminMoneySeqRef.current) {
        adminMoneySeqRef.current = initialDoc.adminMoneySeq;
        try {
          localStorage.setItem(ADMIN_MONEY_SEQ_KEY, String(initialDoc.adminMoneySeq));
        } catch {
          // ignore
        }
      }
      if (!isLegacyAccountSchemaActive()) {
        setEgyptianPoundBalance(Math.max(0, Math.round(initialDoc.egyptianPoundBalance ?? 0)));
      }
      if (skipNextAutoHydrateRef.current) {
        skipNextAutoHydrateRef.current = false;
        recordCloudMoney(playerId, initialDoc.moneyEgp);
        persistLocalMoneyNow(initialDoc.moneyEgp);
      } else if (
        initialDoc.isNewAccount ||
        shouldAcceptCloudMoney(playerId, initialDoc, moneyRef.current, false)
      ) {
        applyActivePlayerMoneyFromCloud(
          playerId,
          initialDoc.moneyEgp,
          initialDoc.adminMoneySeq
        );
      } else {
        recordCloudMoney(playerId, initialDoc.moneyEgp);
        if (
          initialDoc.moneyEgp !== moneyRef.current ||
          initialDoc.ownedCarIds.length !== ownedCarIds.length ||
          (!isLegacyAccountSchemaActive() && initialDoc.egyptianPoundBalance !== egyptianPoundBalance) ||
          initialDoc.xp !== xp ||
          initialDoc.racesCompleted !== racesCompleted
        ) {
          const targetMoney = Math.max(0, Math.round(moneyRef.current));
          inFlightSyncMoneyRef.current = targetMoney;
          void syncMyPlayerProgress({
            playerId,
            displayName: racerName,
            moneyEgp: targetMoney,
            egyptianPoundBalance,
            selectedCarId,
            selectedColor,
            selectedRim,
            ownedCarIds,
            completedMissionIds,
            equippedUpgrades: equippedUpgradesByCar,
            ownedUpgrades: ownedUpgradesByCar,
            xp,
            driftBest,
            radarBestKmh,
            bestRaceTime,
            mpWins,
            racesCompleted,
            dailyLastClaimDate,
            dailyStreak,
          }).then((ok) => {
            if (inFlightSyncMoneyRef.current === targetMoney) {
              inFlightSyncMoneyRef.current = null;
            }
            if (ok) recordCloudMoney(playerId, targetMoney);
          });
        }
      }
      accountHydratedRef.current = true;
    };

    const attemptRegistration = () => {
      if (!active || accountHydratedRef.current || registering) return;
      registering = true;
      void ensurePlayerAccountRegistered({
        playerId,
        displayName: racerName,
        moneyEgp: moneyRef.current,
        egyptianPoundBalance,
        selectedCarId,
        selectedColor,
        selectedRim,
        ownedCarIds,
        completedMissionIds,
        equippedUpgrades: equippedUpgradesByCar,
        ownedUpgrades: ownedUpgradesByCar,
        xp,
        driftBest,
        radarBestKmh,
        bestRaceTime,
        mpWins,
        racesCompleted,
        dailyLastClaimDate,
        dailyStreak,
      }).then((initialDoc) => {
        registering = false;
        if (!active) return;
        if (initialDoc) {
          handleRegisteredDoc(initialDoc);
          return;
        }
        // Retry boundedly if initial network check was offline during boot
        const backoffMs = [4000, 10000, 20000][retryAttempt];
        if (backoffMs) {
          retryAttempt += 1;
          window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(attemptRegistration, backoffMs);
        }
      });
    };

    attemptRegistration();

    const unsub = subscribeMyPlayerAccount(playerId, (liveDoc) => {
      if (!active) return;
      if (!liveDoc) {
        if (!accountHydratedRef.current) {
          attemptRegistration();
        }
        return;
      }
      accountHydratedRef.current = true;
      if (liveDoc.banned) {
        setAccountBanned(true);
        setAccountBanReason(liveDoc.banReason || 'مخالفة قوانين اللعبة');
        return;
      }
      setAccountBanned(false);
      setAccountBanReason('');
      if (!isLegacyAccountSchemaActive()) {
        setEgyptianPoundBalance(Math.max(0, Math.round(liveDoc.egyptianPoundBalance ?? 0)));
      }

      if (liveDoc.moneyEgp === inFlightSyncMoneyRef.current) {
        inFlightSyncMoneyRef.current = null;
        recordCloudMoney(playerId, liveDoc.moneyEgp);
        return;
      }

      if (shouldAcceptCloudMoney(playerId, liveDoc, moneyRef.current, true)) {
        applyActivePlayerMoneyFromCloud(
          playerId,
          liveDoc.moneyEgp,
          liveDoc.adminMoneySeq
        );
        engineRef.current?.say(
          `💰 تم تحديث رصيدك من قاعدة البيانات: ${formatEgp(liveDoc.moneyEgp)}`,
          4200
        );
      } else if (liveDoc.moneyEgp !== getKnownCloudMoney(playerId) && liveDoc.moneyEgp === moneyRef.current) {
        recordCloudMoney(playerId, liveDoc.moneyEgp);
      }
    });

    const onOnlineRetry = () => {
      if (!accountHydratedRef.current) {
        attemptRegistration();
      }
    };
    window.addEventListener('online', onOnlineRetry);

    return () => {
      active = false;
      window.clearTimeout(retryTimer);
      window.removeEventListener('online', onOnlineRetry);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId, racerName]);


  // Local achievements: small coin rewards when milestones are reached (no Firestore writes of their own).
  const [achievementToast, setAchievementToast] = useState('');
  // Leaving the app (home button, switching apps, screen off) silences the game; coming back resumes it.
  useEffect(() => {
    const apply = () => engineRef.current?.setBackgrounded(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', apply);
    window.addEventListener('pagehide', apply);
    window.addEventListener('pageshow', apply);
    return () => {
      document.removeEventListener('visibilitychange', apply);
      window.removeEventListener('pagehide', apply);
      window.removeEventListener('pageshow', apply);
    };
  }, []);
  useEffect(() => {
    if (!playerId || !accountHydratedRef.current) return;
    const list: { id: string; title: string; reward: number; ok: boolean }[] = [
      { id: 'race1', title: 'أول سباق', reward: 2000, ok: racesCompleted >= 1 },
      { id: 'race10', title: '10 سباقات', reward: 10000, ok: racesCompleted >= 10 },
      { id: 'race50', title: '50 سباق', reward: 50000, ok: racesCompleted >= 50 },
      { id: 'win1', title: 'أول فوز أونلاين', reward: 15000, ok: mpWins >= 1 },
      { id: 'win10', title: '10 انتصارات أونلاين', reward: 100000, ok: mpWins >= 10 },
      { id: 'drift1k', title: 'درفت 1000 نقطة', reward: 5000, ok: driftBest >= 1000 },
      { id: 'speed250', title: 'سرعة 250 كم/س', reward: 8000, ok: radarBestKmh >= 250 },
      { id: 'speed400', title: 'سرعة 400 كم/س', reward: 30000, ok: radarBestKmh >= 400 },
      { id: 'cars5', title: 'تملك 5 سيارات', reward: 20000, ok: ownedCarIds.length >= 5 },
    ];
    const key = `fr_ach_${playerId}`;
    let done: string[] = [];
    try {
      done = JSON.parse(localStorage.getItem(key) || '[]') as string[];
    } catch {
      done = [];
    }
    const fresh = list.filter((a) => a.ok && !done.includes(a.id));
    if (fresh.length === 0) return;
    try {
      localStorage.setItem(key, JSON.stringify([...done, ...fresh.map((a) => a.id)]));
    } catch {
      // storage unavailable: rewards may repeat next session, harmless
    }
    const total = fresh.reduce((sum, a) => sum + a.reward, 0);
    setMoneyEgp((m) => m + total);
    setAchievementToast(`🏆 إنجاز: ${fresh.map((a) => a.title).join(' + ')} · +${total.toLocaleString('en-US')} عملة`);
    const t = window.setTimeout(() => setAchievementToast(''), 5000);
    return () => window.clearTimeout(t);
  }, [playerId, racesCompleted, mpWins, driftBest, radarBestKmh, ownedCarIds.length]);

  // Debounced sync of ALL active player game progress to /playerAccounts/{playerId}
  useEffect(() => {
    if (!playerId || !racerName.trim() || !accountHydratedRef.current || accountBanned) return;
    const targetMoney = Math.max(0, Math.round(moneyEgp));
    if (skipNextDebouncedSyncMoneyRef.current === targetMoney) {
      skipNextDebouncedSyncMoneyRef.current = null;
      return;
    }
    skipNextDebouncedSyncMoneyRef.current = null;
    const t = window.setTimeout(() => {
      inFlightSyncMoneyRef.current = targetMoney;
      void syncMyPlayerProgress({
        playerId,
        displayName: racerName,
        moneyEgp: targetMoney,
        egyptianPoundBalance,
        selectedCarId,
        selectedColor,
        selectedRim,
        ownedCarIds,
        completedMissionIds,
        equippedUpgrades: equippedUpgradesByCar,
        ownedUpgrades: ownedUpgradesByCar,
        xp,
        driftBest,
        radarBestKmh,
        bestRaceTime,
        mpWins,
        racesCompleted,
        dailyLastClaimDate,
        dailyStreak,
      }).then((ok) => {
        if (inFlightSyncMoneyRef.current === targetMoney) {
          inFlightSyncMoneyRef.current = null;
        }
        if (ok) recordCloudMoney(playerId, targetMoney);
      });
    }, 60_000);
    return () => window.clearTimeout(t);
  }, [
    playerId,
    racerName,
    accountBanned,
    moneyEgp,
    egyptianPoundBalance,
    selectedCarId,
    selectedColor,
    selectedRim,
    ownedCarIds,
    completedMissionIds,
    equippedUpgradesByCar,
    ownedUpgradesByCar,
    xp,
    driftBest,
    radarBestKmh,
    bestRaceTime,
    mpWins,
    racesCompleted,
    dailyLastClaimDate,
    dailyStreak,
    recordCloudMoney,
  ]);

  // Mount Three.js engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let aborted = false;
    let activeEngine: FaresRacingEngine | null = null;

    const onResize = () => activeEngine?.onResize();
    const keys: Record<string, boolean> = {};
    const syncKeys = () => {
      activeEngine?.setInputs({
        gas: Boolean(keys['w'] || keys['arrowup']),
        brake: Boolean(keys['s'] || keys['arrowdown']),
        left: Boolean(keys['a'] || keys['arrowleft']),
        right: Boolean(keys['d'] || keys['arrowright']),
        hb: Boolean(keys[' ']),
        nitro: Boolean(keys['shift']),
        speedBoost: Boolean(keys['b']),
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeEngine) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      activeEngine.initAudio();
      const k = e.key.toLowerCase();
      if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault();
      if (k === 'c' && !e.repeat) {
        activeEngine.cycleCamera();
        return;
      }
      if (k === 'k' && !e.repeat) {
        activeEngine.toggleCruiseControl();
        return;
      }
      if (k === 'l' && !e.repeat) {
        activeEngine.toggleHeadlights();
        return;
      }
      if (k === 'p' && !e.repeat) {
        setPhotoMode((prev) => {
          const next = !prev;
          activeEngine?.setPhotoMode(next);
          return next;
        });
        return;
      }
      if (k === 'h' && !e.repeat) {
        activeEngine.honkHorn();
        return;
      }
      if (k === 'f8' && !e.repeat) {
        e.preventDefault();
        activeEngine.toggleDevTelemetry();
        return;
      }
      if (k === 'e' && !e.repeat) {
        activeEngine.shiftUp();
        return;
      }
      if (k === 'q' && !e.repeat) {
        activeEngine.shiftDown();
        return;
      }
      keys[k] = true;
      syncKeys();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.key.toLowerCase()] = false;
      syncKeys();
    };
    const clearAllKeys = () => {
      for (const prop of Object.keys(keys)) {
        delete keys[prop];
      }
      activeEngine?.clearInputs();
    };
    const onVisibilityClear = () => {
      if (document.hidden) clearAllKeys();
    };
    const onPointerDown = () => activeEngine?.initAudio();

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllKeys);
    document.addEventListener('visibilitychange', onVisibilityClear);
    window.addEventListener('pointerdown', onPointerDown);

    const initialUpgrades =
      initialPrefs.current.equippedUpgradesByCar[initialPrefs.current.carId] ||
      DEFAULT_CAR_UPGRADES;

    const isCoarsePointer = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
    const minViewportDim = Math.min(window.innerWidth || 0, window.innerHeight || 0);
    const maxViewportDim = Math.max(window.innerWidth || 0, window.innerHeight || 0);
    const isPhoneScreen =
      (isCoarsePointer && (minViewportDim <= 820 || maxViewportDim <= 1400)) ||
      (navigator.maxTouchPoints > 0 && minViewportDim <= 820);
    const deviceMem = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0);
    const cpuCores = navigator.hardwareConcurrency || 8;
    const ultraWeakDevice =
      (deviceMem > 0 && deviceMem <= 2) ||
      (cpuCores > 0 && cpuCores <= 2) ||
      (cpuCores > 0 && cpuCores <= 4 && deviceMem > 0 && deviceMem <= 3);

    let lastStartFailed = false;
    try {
      lastStartFailed = localStorage.getItem('fares_boot_pending') === '1';
      localStorage.setItem('fares_boot_pending', '1');
    } catch {
      // storage unavailable
    }
    let bootTimer = 0;
    let connWaitTimer = 0;

    const midTierDevice =
      !ultraWeakDevice &&
      ((deviceMem > 0 && deviceMem <= 4) || (cpuCores > 0 && cpuCores <= 4));
    const autoPreset =
      lastStartFailed || ultraWeakDevice
        ? 'low'
        : isPhoneScreen
          ? midTierDevice
            ? 'medium'
            : 'high'
          : midTierDevice
            ? 'high'
            : 'ultra';
    const savedQuality = initialPrefs.current.settings.quality;
    const effectiveQuality = lastStartFailed
      ? 'low'
      : ultraWeakDevice && (savedQuality === 'ultra' || savedQuality === 'extreme')
        ? 'low'
        : savedQuality || autoPreset;
    const presetBase = getGraphicsPresetOverrides(effectiveQuality);
    const startupSettings: GraphicsSettings = {
      ...presetBase,
      quality: effectiveQuality,
      shadowQuality:
        isPhoneScreen && effectiveQuality !== 'ultra' && effectiveQuality !== 'extreme'
          ? 'off'
          : presetBase.shadowQuality,
      shadows:
        isPhoneScreen && effectiveQuality !== 'ultra' && effectiveQuality !== 'extreme'
          ? false
          : presetBase.shadows,
      trafficDensity: ultraWeakDevice
        ? 'low'
        : isPhoneScreen && effectiveQuality !== 'ultra' && effectiveQuality !== 'extreme'
          ? 'low'
          : presetBase.trafficDensity,
      weatherMode: initialPrefs.current.settings.weatherMode,
      steeringUi: initialPrefs.current.settings.steeringUi,
    };

    void (async () => {
      // Let initial Firestore connection probe finish before heavy WebGL/world construction monopolizes the main thread
      await Promise.race([
        testFirestoreConnection(),
        new Promise<void>((resolve) => {
          connWaitTimer = window.setTimeout(resolve, 200);
        }),
      ]);
      window.clearTimeout(connWaitTimer);
      if (aborted) return;

      FaresRacingEngine.create(
        container,
        initialPrefs.current.carId,
        initialPrefs.current.colorHex,
        startupSettings,
        initialPrefs.current.bestRaceTime,
        (nextHud) => {
          if (!aborted) publishHud(nextHud);
        },
        initialPrefs.current.rimFinish,
        (pct, stageAr) => {
          if (!aborted) {
            setLoadProgress(pct);
            setLoadStage(stageAr);
          }
        },
        () => aborted,
        initialUpgrades
      )
        .then((engine) => {
          if (aborted) {
            engine.dispose();
            return;
          }
          activeEngine = engine;
          engineRef.current = engine;
          engine.setCallbacks(handleRaceComplete, handleMissionComplete, (lost) => {
            if (!aborted) setContextLost(lost);
          });
          engine.setEconomyStats(
            initialPrefs.current.xp ?? 0,
            initialPrefs.current.driftBest ?? 0,
            initialPrefs.current.radarBestKmh ?? 0
          );
          engine.setEconomyCallbacks({
            onEarnEgp: (amt) => setMoneyEgp((prev) => prev + amt),
            onXpGain: (amt) => setXp((prev) => prev + amt),
            onDriftBest: (sc) => setDriftBest(sc),
            onRadarBest: (kmh) => setRadarBestKmh(kmh),
          });
          engine.setCompletedMissions(initialPrefs.current.completedMissionIds);
          engine.setGhostReplays(initialPrefs.current.ghostReplays ?? {}, (trackId, samples) => {
            setGhostReplays((prev) => ({ ...prev, [trackId]: samples }));
          });
          engine.setWheelSensitivity(initialPrefs.current.controlSettings.wheelSensitivity);
          engine.setPhysicsAssistSettings(
            initialPrefs.current.physicsAssists ?? DEFAULT_PHYSICS_ASSIST_SETTINGS
          );
          engine.attachMinimap(minimapRef.current);
          setReady(true);
          // Still running after 20 seconds: this graphics level is safe on this device
          bootTimer = window.setTimeout(() => {
            try {
              localStorage.removeItem('fares_boot_pending');
            } catch {
              // ignore
            }
          }, 20000);
        })
        .catch((err) => {
          if (aborted) return;
          console.error('Failed to initialize 3D engine:', err);
          try {
            localStorage.removeItem('fares_boot_pending');
          } catch {
            // storage unavailable
          }
          const reason = err instanceof Error ? err.message : String(err);
          setEngineError(
            `تعذر تشغيل اللعبة. سبب الخطأ: ${reason || 'خطأ غير معروف'}. افتح اللعبة في متصفح Chrome محدّث وتأكد من تفعيل تسريع الرسومات.`
          );
        });
    })();

    return () => {
      aborted = true;
      window.clearTimeout(connWaitTimer);
      window.clearTimeout(bootTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllKeys);
      document.removeEventListener('visibilitychange', onVisibilityClear);
      window.removeEventListener('pointerdown', onPointerDown);
      activeEngine?.dispose();
      engineRef.current = null;
    };
  }, [handleRaceComplete, handleMissionComplete]);

  // Re-attach minimap canvas whenever available
  useEffect(() => {
    engineRef.current?.attachMinimap(minimapRef.current);
  }, [ready]);

  const handleBuyCar = (carId: string, priceEgp: number): boolean => {
    if (ownedCarIds.includes(carId)) return true;
    if (moneyEgp < priceEgp) return false;
    setMoneyEgp((prev) => prev - priceEgp);
    setOwnedCarIds((prev) => (prev.includes(carId) ? prev : [...prev, carId]));
    setOwnedUpgradesByCar((prev) => ({
      ...prev,
      [carId]: prev[carId] || {
        ...DEFAULT_OWNED_UPGRADES,
        aeroKits: [...DEFAULT_OWNED_UPGRADES.aeroKits],
        headlightTints: [...DEFAULT_OWNED_UPGRADES.headlightTints],
      },
    }));
    setEquippedUpgradesByCar((prev) => ({
      ...prev,
      [carId]: prev[carId] || { ...DEFAULT_CAR_UPGRADES },
    }));
    engineRef.current?.playPurchaseChime();
    return true;
  };

  const handleBuyUpgrade = (
    carId: string,
    kind: 'engine' | 'handling' | 'nitro' | 'speed' | 'turbo' | 'aero' | 'light',
    value: number | AeroKit | HeadlightTint,
    priceEgp: number
  ): boolean => {
    if (!ownedCarIds.includes(carId)) return false;
    if (kind === 'turbo') {
      // Speed classes are paid in Egyptian pounds, not coins.
      if (egyptianPoundBalance < priceEgp) return false;
      setEgyptianPoundBalance((prev) => Math.max(0, prev - priceEgp));
    } else {
      if (moneyEgp < priceEgp) return false;
      setMoneyEgp((prev) => prev - priceEgp);
    }
    setOwnedUpgradesByCar((prev) => {
      const current: CarOwnedUpgrades = prev[carId]
        ? {
            ...prev[carId],
            aeroKits: [...prev[carId].aeroKits],
            headlightTints: [...prev[carId].headlightTints],
          }
        : {
            ...DEFAULT_OWNED_UPGRADES,
            aeroKits: [...DEFAULT_OWNED_UPGRADES.aeroKits],
            headlightTints: [...DEFAULT_OWNED_UPGRADES.headlightTints],
          };
      if (kind === 'engine') {
        const s = value as 0 | 1 | 2 | 3;
        if (s > current.maxEngineStage) current.maxEngineStage = s;
      } else if (kind === 'handling') {
        const s = value as 0 | 1 | 2 | 3;
        if (s > current.maxHandlingStage) current.maxHandlingStage = s;
      } else if (kind === 'nitro') {
        const s = value as 0 | 1 | 2 | 3;
        if (s > current.maxNitroStage) current.maxNitroStage = s;
      } else if (kind === 'speed') {
        const s = Math.max(0, Math.min(5, Math.round(Number(value)))) as 0 | 1 | 2 | 3 | 4 | 5;
        if (s > (current.maxSpeedStage ?? 0)) current.maxSpeedStage = s;
      } else if (kind === 'turbo') {
        const t = Math.max(0, Math.min(3, Math.round(Number(value)))) as 0 | 1 | 2 | 3;
        if (t > (current.maxTurboTier ?? 0)) current.maxTurboTier = t;
      } else if (kind === 'aero') {
        const kit = value as AeroKit;
        if (!current.aeroKits.includes(kit)) current.aeroKits.push(kit);
      } else if (kind === 'light') {
        const tint = value as HeadlightTint;
        if (!current.headlightTints.includes(tint)) current.headlightTints.push(tint);
      }
      return { ...prev, [carId]: current };
    });
    engineRef.current?.playPurchaseChime();
    return true;
  };

  const activeCar = CARS_CATALOG.find((c) => c.id === selectedCarId) || getStarterCar();

  const openRacesModal = (tab: 'races' | 'missions' = 'races') => {
    setRacesInitialTab(tab);
    setRacesOpen(true);
  };

  const handleStartRace = async (trackId: string, diff: RaceDifficulty) => {
    lastRaceRef.current = { trackId, difficulty: diff };
    setDifficulty(diff);
    setRaceResult(null);
    setMissionResult(null);
    const engine = engineRef.current;
    if (!engine) throw new Error('محرك اللعبة غير جاهز بعد.');
    await engine.startRace(trackId, diff);
    const track = RACE_TRACKS.find((item) => item.id === trackId);
    if (track) {
      setSelectedMapId(track.mapId);
      try { localStorage.setItem('fares_selected_map_v2', track.mapId); } catch { /* storage may be unavailable */ }
    }
  };

  const handleSelectMap = async (mapId: RaceMapId) => {
    const engine = engineRef.current;
    if (!engine) throw new Error('محرك اللعبة غير جاهز بعد.');
    await engine.setRaceMap(mapId);
    setSelectedMapId(mapId);
    setHongKongAssetMissing(engine.isHongKongAssetMissing());
    try {
      localStorage.setItem('fares_selected_map_v2', mapId);
    } catch {
      // ignore storage errors
    }
    setMapSelectionError('');
  };

  const handleStartMission = (missionId: string) => {
    setRaceResult(null);
    setMissionResult(null);
    engineRef.current?.startMission(missionId);
  };

  const handleEnterGameFromLobby = async () => {
    // Never abandon an active multiplayer room into solo free drive!
    if (activeRoomCode) {
      setLobbyTab('friends');
      setRoomNotice('أنت داخل غرفة حالياً — يمكنك بدء السباق أو مغادرة الغرفة أولاً للدخول الفردي.');
      return;
    }
    const engine = engineRef.current;
    if (!engine) {
      setMapSelectionError('محرك اللعبة غير جاهز بعد.');
      setMapsOpen(true);
      return;
    }
    try {
      await engine.setRaceMap(selectedMapId);
      setHongKongAssetMissing(engine.isHongKongAssetMissing());
    } catch (error) {
      setMapSelectionError(error instanceof Error ? error.message : String(error));
      setMapsOpen(true);
      return;
    }
    const ownedUpgrades = equippedUpgradesByCar[selectedCarId] || DEFAULT_CAR_UPGRADES;
    engine.restoreOwnedPlayerCar(selectedCarId, selectedColor, selectedRim, ownedUpgrades);
    engine.startFreeDrive();
    setPreviewCarId(selectedCarId);
    setPreviewColor(selectedColor);
    setScreen('playing');
    if (window.matchMedia('(pointer: coarse)').matches) {
      void requestLandscapeMode();
    }
  };

  const handleReturnToLobby = () => {
    setRoomExitConfirmOpen(false);
    if (mpRaceActive) {
      engineRef.current?.stopMultiplayerRace();
      setMpRaceActive(false);
    }
    if (playerId && activeRoomCode) {
      // Old finished rooms disappear automatically once everyone is out.
      void cleanupFinishedRoom(activeRoomCode, playerId);
    }
    setMpResult(null);
    setActiveRoomCode(null);
    setActiveRoom(null);
    setRoomPlayers([]);
    mpStartedCodeRef.current = null;
    mpFinishedCodeRef.current = null;
    roomNullConfirmCountRef.current = 0;
    setPreviewCarId(selectedCarId);
    setPreviewColor(selectedColor);
    setScreen('lobby');
  };

  const handleAdminSignIn = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await signInWithGooglePlayer();
      if (result === 'redirect') {
        return;
      }
      setAuthBusy(false);
    } catch (err) {
      const parsed = formatGoogleAuthErrorAr(err);
      setAuthError(parsed.message);
      setAuthBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    await signOutPlayer().catch(() => {});
  };

  const ensureSyncedPlayerAccount = async (): Promise<void> => {
    if (!playerId || !racerName.trim()) return;
    const progressPayload = {
      playerId,
      displayName: racerName,
      moneyEgp: moneyRef.current,
      egyptianPoundBalance,
      selectedCarId,
      selectedColor,
      selectedRim,
      ownedCarIds,
      completedMissionIds,
      equippedUpgrades: equippedUpgradesByCar,
      ownedUpgrades: ownedUpgradesByCar,
      xp,
      driftBest,
      radarBestKmh,
      bestRaceTime,
      mpWins,
      racesCompleted,
      dailyLastClaimDate,
      dailyStreak,
    };
    const reg = await ensurePlayerAccountRegistered({
      ...progressPayload,
      throwOnError: true,
    });
    if (reg) {
      accountHydratedRef.current = true;
      if (reg.banned) {
        setAccountBanned(true);
        setAccountBanReason(reg.banReason || 'مخالفة قوانين اللعبة');
        throw new Error('ACCOUNT_BANNED');
      }
      if (shouldAcceptCloudMoney(playerId, reg, moneyRef.current, false)) {
        if (reg.adminMoneySeq > adminMoneySeqRef.current) {
          adminMoneySeqRef.current = reg.adminMoneySeq;
          try {
            localStorage.setItem(ADMIN_MONEY_SEQ_KEY, String(reg.adminMoneySeq));
          } catch {
            // ignore
          }
        }
        recordCloudMoney(playerId, reg.moneyEgp);
        skipNextDebouncedSyncMoneyRef.current = reg.moneyEgp;
        setMoneyEgp(reg.moneyEgp);
        moneyRef.current = reg.moneyEgp;
      } else {
        recordCloudMoney(playerId, reg.moneyEgp);
        if (
          reg.moneyEgp !== moneyRef.current ||
          (!isLegacyAccountSchemaActive() && reg.egyptianPoundBalance !== egyptianPoundBalance) ||
          reg.selectedCarId !== selectedCarId ||
          reg.ownedCarIds.length !== ownedCarIds.length
        ) {
          const targetMoney = Math.max(0, Math.round(progressPayload.moneyEgp));
          inFlightSyncMoneyRef.current = targetMoney;
          try {
            const ok = await syncMyPlayerProgress({ ...progressPayload, throwOnError: true });
            if (ok) recordCloudMoney(playerId, targetMoney);
          } finally {
            if (inFlightSyncMoneyRef.current === targetMoney) {
              inFlightSyncMoneyRef.current = null;
            }
          }
        }
      }
    }
  };

  const formatRoomActionError = (err: unknown, fallback: string): string => {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (msg === 'INVALID_PLAYER_ID') return 'كود اللاعب غير صالح — أعد تحميل الصفحة ثم حاول مجدداً.';
    if (msg === 'INVALID_CODE') return 'كود الغرفة يجب أن يتكون من 6 أحرف أو أرقام.';
    if (msg === 'ACCOUNT_BANNED') return 'هذا الحساب محظور ولا يمكنه إجراء هذا الطلب.';
    if (msg === 'INSUFFICIENT_FUNDS') return 'رصيدك لا يكفي لقيمة هذا الرهان.';
    if (msg === 'ROOM_NOT_FOUND') return 'الكود غير صحيح أو الغرفة أُغلقت.';
    if (msg === 'ROOM_FULL') return 'الغرفة ممتلئة حالياً.';
    if (msg === 'ROOM_STARTED') return 'السباق بدأ بالفعل داخل هذه الغرفة.';
    if (msg === 'ROOM_NOT_ENOUGH_PLAYERS') return 'يلزم وجود لاعبين على الأقل لبدء السباق.';
    if (msg === 'WALLET_MISSING') return 'تعذر العثور على محفظة اللاعب في قاعدة البيانات.';
    if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
      let where = '';
      try {
        const info = JSON.parse(msg) as { operationType?: string; path?: string | null };
        if (info.path) where = ` [${info.operationType ?? ''} ${info.path}]`;
      } catch {
        // message was not a structured Firestore error
      }
      return `صلاحيات قاعدة البيانات رفضت العملية${where} — انشر ملف firestore.rules الأحدث من المستودع في Firebase.`;
    }
    if (msg.includes('unavailable') || msg.includes('offline')) {
      return 'تعذر الوصول لخادم قاعدة البيانات. تحقق من الإنترنت وحاول مجدداً.';
    }
    let detail = msg;
    try {
      const info = JSON.parse(msg) as { error?: string; operationType?: string; path?: string | null };
      detail = `${info.error ?? ''} [${info.operationType ?? ''} ${info.path ?? ''}]`;
    } catch {
      // plain message
    }
    detail = detail.replace(/\s+/g, ' ').trim().slice(0, 160);
    return detail ? `${fallback} (السبب: ${detail})` : fallback;
  };

  const handleRetryOnlineSync = async () => {
    setRoomError('');
    setPresenceError('');
    triggerPresenceBeat();
    try {
      await ensureSyncedPlayerAccount();
    } catch (err) {
      setPresenceError(formatRoomActionError(err, 'تعذر مزامنة الحساب مع قاعدة البيانات.'));
    }
  };

  const handleRefreshRooms = async () => {
    setRoomError('');
    const [rooms, online] = await Promise.all([
      fetchOpenRoomsOnce(),
      fetchOnlinePlayersOnce(),
    ]);
    setOpenRooms(rooms);
    if (online.length > 0 || !presenceError) {
      setOnlinePlayers(online);
      setPresenceSynced(true);
    }
    void handleRetryOnlineSync();
  };

  const handleCreateRoom = async (
    trackId: string,
    betEgp: number,
    maxPlayers: number,
    currencyType: BetCurrency,
    distanceKm: number | null = null
  ) => {
    if (!playerId || !racerName.trim()) return;
    setRoomBusy(true);
    setRoomError('');
    setRoomNotice('');
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    try {
      await ensureSyncedPlayerAccount();
      const { room, newMoneyEgp, newEgyptianPoundBalance } = await createBettingRoom({
        uid: playerId,
        playerName: vpnPaid ? `${racerName} ⚡` : racerName,
        trackId: track.id,
        trackNameAr: distanceKm ? withRoomDistance(track.nameAr, distanceKm) : track.nameAr,
        betEgp,
        currencyType,
        maxPlayers,
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
      });
      recordCloudMoney(playerId, newMoneyEgp);
      skipNextDebouncedSyncMoneyRef.current = newMoneyEgp;
      moneyRef.current = newMoneyEgp;
      setMoneyEgp(newMoneyEgp);
      setEgyptianPoundBalance(newEgyptianPoundBalance);
      roomJoinedAtRef.current = Date.now();
      roomNullConfirmCountRef.current = 0;
      setActiveRoom(room);
      setActiveRoomCode(room.code);
      setInvitedUids([]);
      mySlotIndexRef.current = 0;
      mpStartedCodeRef.current = null;
      mpFinishedCodeRef.current = null;
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر إنشاء الغرفة، حاول مجدداً.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleChallengePlayer = async (
    target: OnlinePresenceDoc,
    trackId: string,
    betEgp: number,
    currencyType: BetCurrency
  ) => {
    if (!playerId || !racerName.trim()) return;
    setRoomBusy(true);
    setRoomError('');
    setRoomNotice('');
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    try {
      await ensureSyncedPlayerAccount();
      const { room, newMoneyEgp, newEgyptianPoundBalance } = await createBettingRoom({
        uid: playerId,
        playerName: vpnPaid ? `${racerName} ⚡` : racerName,
        trackId: track.id,
        trackNameAr: track.nameAr,
        betEgp,
        currencyType,
        maxPlayers: 2,
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
      });
      recordCloudMoney(playerId, newMoneyEgp);
      skipNextDebouncedSyncMoneyRef.current = newMoneyEgp;
      moneyRef.current = newMoneyEgp;
      setMoneyEgp(newMoneyEgp);
      setEgyptianPoundBalance(newEgyptianPoundBalance);
      roomJoinedAtRef.current = Date.now();
      roomNullConfirmCountRef.current = 0;
      setActiveRoom(room);
      setActiveRoomCode(room.code);
      setInvitedUids([target.uid]);
      mySlotIndexRef.current = 0;
      mpStartedCodeRef.current = null;
      mpFinishedCodeRef.current = null;
      await sendRaceInvite({
        fromUid: playerId,
        fromName: racerName,
        toUid: target.uid,
        roomCode: room.code,
        trackNameAr: room.trackNameAr,
        betEgp: room.betEgp,
        currencyType: room.currencyType || 'coins',
      }).catch(() => {});
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر إرسال التحدي، حاول مجدداً.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleJoinRoom = async (code: string) => {
    if (!playerId || !racerName.trim()) return;
    setRoomBusy(true);
    setRoomError('');
    setRoomNotice('');
    try {
      await ensureSyncedPlayerAccount();
      const { room, slotIndex, newMoneyEgp, newEgyptianPoundBalance } = await joinBettingRoom({
        code,
        uid: playerId,
        playerName: vpnPaid ? `${racerName} ⚡` : racerName,
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
      });
      recordCloudMoney(playerId, newMoneyEgp);
      skipNextDebouncedSyncMoneyRef.current = newMoneyEgp;
      moneyRef.current = newMoneyEgp;
      setMoneyEgp(newMoneyEgp);
      setEgyptianPoundBalance(newEgyptianPoundBalance);
      roomJoinedAtRef.current = Date.now();
      roomNullConfirmCountRef.current = 0;
      setActiveRoom(room);
      setActiveRoomCode(room.code);
      setInvitedUids([]);
      mySlotIndexRef.current = slotIndex;
      mpStartedCodeRef.current = null;
      mpFinishedCodeRef.current = null;
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر الانضمام للغرفة.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleCancelCountdown = async () => {
    if (!activeRoomCode) return;
    setRoomBusy(true);
    setRoomError('');
    if (mpCountdownTimerRef.current !== null) {
      window.clearTimeout(mpCountdownTimerRef.current);
      mpCountdownTimerRef.current = null;
    }
    try {
      await cancelRoomCountdown(activeRoomCode);
      mpStartedCodeRef.current = null;
      setMpRaceActive(false);
      engineRef.current?.stopMultiplayerRace();
      setScreen('lobby');
      setLobbyTab('friends');
      setRoomNotice('تم إلغاء العد التنازلي والعودة للغرفة.');
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر إلغاء العد التنازلي حالياً.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleUpdateRoomSettings = async (
    trackId: string,
    maxPlayers: number,
    distanceKm: number | null
  ) => {
    if (!activeRoomCode || !activeRoom) return;
    const track = RACE_TRACKS.find((t) => t.id === trackId) || RACE_TRACKS[0];
    setRoomBusy(true);
    setRoomError('');
    try {
      await updateWaitingRoomSettings(activeRoomCode, {
        trackId: track.id,
        trackNameAr: distanceKm ? withRoomDistance(track.nameAr, distanceKm) : track.nameAr,
        maxPlayers,
      });
      setRoomNotice('تم تحديث إعدادات الغرفة للجميع ✓');
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر تعديل إعدادات الغرفة.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleLeaveRoom = async () => {
    if (!playerId || !activeRoomCode) return;
    setRoomBusy(true);
    setRoomError('');
    setRoomNotice('');
    if (mpCountdownTimerRef.current !== null) {
      window.clearTimeout(mpCountdownTimerRef.current);
      mpCountdownTimerRef.current = null;
    }
    try {
      // If stuck in countdown, cleanly revert to waiting first so refund & leave succeed atomically.
      if (activeRoom?.status === 'countdown') {
        await cancelRoomCountdown(activeRoomCode).catch(() => {});
      }
      const { newMoneyEgp, newEgyptianPoundBalance, updatedAccount, stillInRoom, refundedEgp } =
        await leaveBettingRoom(activeRoomCode, playerId);
      if (stillInRoom) {
        setRoomError('السباق بدأ بالفعل — لا يمكن المغادرة أو استرداد الرهان أثناء السباق.');
        return;
      }
      if (updatedAccount) {
        recordCloudMoney(playerId, newMoneyEgp);
        skipNextDebouncedSyncMoneyRef.current = newMoneyEgp;
        moneyRef.current = newMoneyEgp;
        setMoneyEgp(newMoneyEgp);
        setEgyptianPoundBalance(newEgyptianPoundBalance);
      }
      engineRef.current?.stopMultiplayerRace();
      setMpRaceActive(false);
      mpStartedCodeRef.current = null;
      mpFinishedCodeRef.current = null;
      mySlotIndexRef.current = null;
      setActiveRoomCode(null);
      setActiveRoom(null);
      setRoomPlayers([]);
      setInvitedUids([]);
      if (refundedEgp > 0) {
        setRoomNotice(`تمت مغادرة الغرفة واسترداد ${refundedEgp.toLocaleString('en-US')}.`);
      }
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر مغادرة الغرفة حالياً.'));
      // Only clear the local UI if the room truly does not exist on the server
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.includes('ROOM_NOT_FOUND') || msg.includes('not-found')) {
        engineRef.current?.stopMultiplayerRace();
        setMpRaceActive(false);
        mpStartedCodeRef.current = null;
        mpFinishedCodeRef.current = null;
        mySlotIndexRef.current = null;
        setActiveRoomCode(null);
        setActiveRoom(null);
        setRoomPlayers([]);
        setInvitedUids([]);
      }
    } finally {
      setRoomBusy(false);
    }
  };

  const handleToggleReady = async () => {
    if (!playerId || !activeRoomCode) return;
    const cur = roomPlayers.find((p) => p.uid === playerId);
    if (!cur) return;
    setRoomBusy(true);
    setRoomError('');
    try {
      await updateRoomPlayerPreRace(activeRoomCode, playerId, {
        ready: !cur.ready,
        carId: selectedCarId,
        colorHex: selectedColor,
        rimFinish: selectedRim,
        name: racerName.trim() || 'متسابق',
      });
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر تحديث حالة الجاهزية.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleHostStartRoom = async () => {
    if (!activeRoomCode) return;
    setRoomBusy(true);
    setRoomError('');
    try {
      await startRoomCountdown(activeRoomCode);
    } catch (err) {
      setRoomError(formatRoomActionError(err, 'تعذر بدء السباق — تأكد من وجود لاعبين على الأقل.'));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleInvitePlayer = async (target: OnlinePresenceDoc) => {
    if (!playerId || !racerName.trim() || !activeRoom) return;
    setInvitedUids((prev) => (prev.includes(target.uid) ? prev : [...prev, target.uid]));
    try {
      await sendRaceInvite({
        fromUid: playerId,
        fromName: racerName,
        toUid: target.uid,
        roomCode: activeRoom.code,
        trackNameAr: activeRoom.trackNameAr,
        betEgp: activeRoom.betEgp,
        currencyType: activeRoom.currencyType || 'coins',
      });
    } catch {
      setInvitedUids((prev) => prev.filter((id) => id !== target.uid));
    }
  };

  const handleAcceptInvite = async (invite: RaceInviteDoc) => {
    await dismissRaceInvite(invite.id);
    setScreen('lobby');
    setLobbyTab('friends');
    await handleJoinRoom(invite.roomCode);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#060e18]">
      {/* Isolated WebGL Mount Container */}
      <div
        ref={mountRef}
        className="fixed inset-0 w-full h-full"
        style={{
          filter: photoMode
            ? photoFilter === 'bw'
              ? 'grayscale(1) contrast(1.18)'
              : photoFilter === 'golden'
                ? 'sepia(0.35) saturate(1.32) contrast(1.08)'
                : photoFilter === 'neon'
                  ? 'saturate(1.55) contrast(1.22) hue-rotate(-10deg)'
                  : photoFilter === 'cinema'
                    ? 'contrast(1.16) saturate(1.12)'
                    : 'none'
            : 'none',
        }}
      />

      {isPortrait && !portraitHintDismissed && ready && (
        screen === 'playing' ? (
          <div
            className="fixed inset-0 z-[55] flex items-center justify-center bg-[#040c16eb] p-5 text-center"
            dir="rtl"
          >
            <div className="hud-surface w-full max-w-xs rounded-3xl border border-sky-400/55 p-6 space-y-4 shadow-2xl">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-sky-500/20 border border-sky-300/45 flex items-center justify-center text-sky-200 text-3xl font-black">
                ↻
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-black text-white">أدِر هاتفك بالوضع الأفقي</h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  اللعبة مصمّمة أساساً للعب بالوضع الأفقي لرؤية أوضح وتحكم أسهل بالإبهامين.
                </p>
              </div>
              <button
                type="button"
                onClick={requestLandscapeMode}
                className="w-full min-h-[46px] rounded-xl bg-sky-500 active:bg-sky-400 text-sm font-black text-white cursor-pointer touch-manipulation"
              >
                تشغيل أفقي وملء الشاشة
              </button>
              <button
                type="button"
                onClick={() => setPortraitHintDismissed(true)}
                className="w-full min-h-[40px] rounded-xl bg-white/10 active:bg-white/20 text-xs font-bold text-slate-200 cursor-pointer touch-manipulation"
              >
                متابعة بالوضع العمودي
              </button>
            </div>
          </div>
        ) : (
          <div
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[45] flex items-center gap-2 rounded-2xl border border-sky-400/50 bg-[#06111ef0] px-3 py-2 text-xs shadow-xl max-w-[94vw]"
            dir="rtl"
          >
            <span className="text-slate-100 font-bold">يفضّل تدوير الهاتف أفقياً</span>
            <button
              type="button"
              onClick={requestLandscapeMode}
              className="min-h-[34px] rounded-xl bg-sky-500 active:bg-sky-400 px-3 py-1 font-extrabold text-white whitespace-nowrap cursor-pointer touch-manipulation"
            >
              أفقي
            </button>
            <button
              type="button"
              onClick={() => setPortraitHintDismissed(true)}
              className="min-h-[34px] min-w-[34px] rounded-xl bg-white/10 active:bg-white/20 text-slate-200 font-bold cursor-pointer touch-manipulation"
              aria-label="إغلاق"
            >
              ✕
            </button>
          </div>
        )
      )}

      {contextLost && ready && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#060e18e8] text-center p-6" dir="rtl">
          <div className="hud-surface max-w-sm rounded-2xl p-5 space-y-3 border border-amber-400/50">
            <h2 className="text-base font-bold text-white">توقف عرض الرسومات مؤقتاً</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              تحتاج ذاكرة الرسومات في الجهاز لإعادة تشغيل العرض. اضغط الزر بالأسفل للمتابعة بسلاسة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-xs cursor-pointer"
            >
              إعادة تشغيل اللعبة
            </button>
          </div>
        </div>
      )}

      {/* Loading / Error Backdrop */}
      {!ready && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#07111d] bg-cover bg-center text-center p-4 pb-8"
          style={artBackground('cover', 'linear-gradient(180deg, rgba(4,10,18,0) 55%, rgba(4,10,18,0.78) 100%)')}
        >
          <div className="max-w-md w-full rounded-2xl bg-black/35 backdrop-blur-sm px-4 py-3">
            <h1 className="sr-only">FARES RACING</h1>
            {engineError ? (
              <div className="mt-5 space-y-4">
                <p className="text-rose-300 text-sm leading-relaxed">{engineError}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-5 py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#0284c7] text-white font-bold text-xs cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-slate-300 text-sm">{loadStage}</p>
                <div className="w-72 sm:w-80 mx-auto h-2 bg-white/10 rounded-full overflow-hidden" dir="ltr">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#38bdf8] to-[#7dd3fc] transition-[width] duration-200"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
                <div className="font-telemetry text-xs text-[#7dd3fc] tracking-wider" dir="ltr">
                  {loadProgress}%
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mandatory Clean Player Entry Gate (New Registration or Cloud Account Restore) */}
      {authReady && !hasAccount && !engineError && (
        <div
          className="fixed inset-0 z-[52] grid place-items-center p-3 sm:p-5 fs-in"
          style={artBackground('cover', 'linear-gradient(180deg, rgba(4,10,18,0.35) 0%, rgba(4,10,18,0.7) 100%)')}
          dir="rtl"
        >
          <div className="card-pop w-full max-w-sm sm:max-w-md rounded-3xl border border-white/20 bg-[#071422]/85 backdrop-blur-xl p-5 sm:p-8 shadow-2xl text-center space-y-4">
            <div className="space-y-1">
              <div
                className="text-2xl sm:text-3xl font-black tracking-tight text-[#42d9ff]"
                dir="ltr"
              >
                FARES RACING
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-white">
                تسجيل الدخول
              </h2>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                سجّل باسمك لحفظ رصيدك وسياراتك، أو استرجع حسابك بكود الـ ID.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/5 border border-white/10 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('register');
                  setRestoreError('');
                }}
                className={`py-2 rounded-lg transition cursor-pointer ${
                  entryMode === 'register'
                    ? 'bg-[#0ea5e9] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                حساب جديد
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('restore');
                  setRestoreError('');
                }}
                className={`py-2 rounded-lg transition cursor-pointer ${
                  entryMode === 'restore'
                    ? 'bg-[#0ea5e9] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                استرجاع حسابي (FR-)
              </button>
            </div>

            {entryMode === 'register' ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = racerInput.trim().slice(0, 24);
                  if (!clean) return;
                  const hadValidId = isValidPlayerIdFormat(playerId);
                  const assignedId = hadValidId ? playerId : generatePlayerId();
                  if (!hadValidId && moneyRef.current < INITIAL_MONEY_EGP) {
                    moneyRef.current = INITIAL_MONEY_EGP;
                    persistLocalMoneyNow(INITIAL_MONEY_EGP);
                    setMoneyEgp(INITIAL_MONEY_EGP);
                  }
                  setRacerName(clean);
                  setPlayerId(assignedId);
                  try {
                    localStorage.setItem(RACER_NAME_KEY, clean);
                    localStorage.setItem(PLAYER_ID_KEY, assignedId);
                  } catch {
                    // ignore storage errors
                  }
                }}
              >
                <input
                  type="text"
                  maxLength={24}
                  value={racerInput}
                  onChange={(e) => setRacerInput(e.target.value)}
                  placeholder="اكتب اسمك في اللعبة..."
                  className="w-full rounded-xl border border-white/15 bg-white/8 px-3 py-2.5 text-xs sm:text-sm font-bold text-white placeholder:text-slate-400 focus:border-[#38bdf8] focus:outline-none text-center"
                />
                <button
                  type="submit"
                  disabled={!racerInput.trim()}
                  className="w-full py-2.5 rounded-xl bg-[#0ea5e9] hover:bg-[#38bdf8] disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-xs sm:text-sm shadow-lg transition cursor-pointer"
                >
                  تسجيل ودخول اللعبة
                </button>
              </form>
            ) : (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const normalized = normalizePlayerIdInput(restoreIdInput);
                  if (!isValidPlayerIdFormat(normalized)) {
                    setRestoreError('اكتب كود حساب صحيح يبدأ بـ FR- (مثال: FR-AB12CD34)');
                    return;
                  }
                  setRestoreBusy(true);
                  setRestoreError('');
                  try {
                    const cloudDoc = await fetchPlayerAccountById(normalized);
                    if (!cloudDoc) {
                      setRestoreError('لم يتم العثور على حساب بهذا الكود في قاعدة البيانات.');
                      return;
                    }
                    skipNextAutoHydrateRef.current = true;
                    applyCloudAccountSnapshot(cloudDoc);
                    setRacerName(cloudDoc.displayName);
                    setPlayerId(cloudDoc.playerId);
                    try {
                      localStorage.setItem(RACER_NAME_KEY, cloudDoc.displayName);
                      localStorage.setItem(PLAYER_ID_KEY, cloudDoc.playerId);
                    } catch {
                      // ignore storage errors
                    }
                  } catch {
                    setRestoreError('تعذر الاتصال بقاعدة البيانات حالياً. حاول مرة أخرى.');
                  } finally {
                    setRestoreBusy(false);
                  }
                }}
              >
                <input
                  type="text"
                  maxLength={14}
                  value={restoreIdInput}
                  onChange={(e) => setRestoreIdInput(e.target.value.toUpperCase())}
                  placeholder="FR-XXXXXXXX"
                  dir="ltr"
                  className="w-full rounded-xl border border-white/15 bg-white/8 px-4 py-3 text-sm font-bold font-telemetry text-white placeholder:text-slate-400 focus:border-[#38bdf8] focus:outline-none text-center"
                />
                {restoreError && (
                  <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3 py-2">
                    {restoreError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={restoreBusy || !restoreIdInput.trim()}
                  className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-black text-sm shadow-lg transition cursor-pointer"
                >
                  {restoreBusy ? 'جاري استرجاع البيانات...' : 'استرجاع الحساب والرصيد'}
                </button>
              </form>
            )}

            {!ready && (
              <div className="space-y-1.5 pt-1">
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden" dir="ltr">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#38bdf8] to-[#7dd3fc] transition-[width] duration-200"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
                <div className="text-[10px] text-slate-400">
                  جاري تجهيز السيارات وخريطة السباق في الخلفية... ({loadProgress}%)
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Screen Account Ban Enforcement Screen */}
      {accountBanned && (
        <div
          className="fixed inset-0 z-[58] grid place-items-center bg-[#09040af5] p-5 text-center"
          dir="rtl"
        >
          <div className="max-w-sm w-full rounded-3xl border border-rose-500/50 bg-[#17090f] p-7 space-y-4 shadow-2xl">
            <div className="text-4xl">🚫</div>
            <h2 className="text-xl font-black text-rose-300">تم حظر هذا الحساب</h2>
            <p className="text-xs text-slate-200 leading-relaxed">
              {accountBanReason || 'تم إيقاف حسابك من قِبل إدارة اللعبة.'}
            </p>
            {playerId && (
              <div
                className="rounded-xl bg-black/40 border border-white/10 px-3 py-2 font-telemetry text-xs text-amber-300"
                dir="ltr"
              >
                ID: {playerId}
              </div>
            )}
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold cursor-pointer"
            >
              دخول الإدارة لفك الحظر
            </button>
          </div>
        </div>
      )}

      {/* Main Waiting-Room Lobby (opens once signed in with Player Name + unique ID) */}
      <MainLobby
        open={ready && authReady && hasAccount && !accountBanned && screen === 'lobby' && !garageOpen && !settingsOpen && !adminOpen && !mapsOpen}
        tab={lobbyTab}
        onTabChange={setLobbyTab}
        moneyEgp={moneyEgp}
        egyptianPoundBalance={egyptianPoundBalance}
        onBuyEgyptianPoundPack={(amountEgp, coinCost) => {
          if (!Number.isFinite(amountEgp) || !Number.isFinite(coinCost) || amountEgp <= 0 || coinCost <= 0 || moneyEgp < coinCost) return false;
          setMoneyEgp((prev) => Math.max(0, prev - Math.round(coinCost)));
          setEgyptianPoundBalance((prev) => prev + Math.round(amountEgp));
          return true;
        }}
        ownedCarIds={ownedCarIds}
        selectedCarId={selectedCarId}
        selectedColor={selectedColor}
        previewCarId={previewCarId}
        previewColor={previewColor}
        onPreviewCar={(carId, colorHex) => {
          setPreviewCarId(carId);
          setPreviewColor(colorHex);
          engineRef.current?.previewLobbyCar(carId, colorHex, selectedRim);
        }}
        onSelectOwnedCar={(carId, colorHex) => {
          if (!ownedCarIds.includes(carId)) return;
          setSelectedCarId(carId);
          setSelectedColor(colorHex);
          setPreviewCarId(carId);
          setPreviewColor(colorHex);
          const upg = equippedUpgradesByCar[carId] || DEFAULT_CAR_UPGRADES;
          engineRef.current?.selectCar(carId, colorHex, selectedRim, upg);
        }}
        onBuyCar={handleBuyCar}
        onEnterGame={handleEnterGameFromLobby}
        selectedMapId={selectedMapId}
        onSelectMap={handleSelectMap}
        onOpenMaps={() => setMapsOpen(true)}
        onOpenGarage={() => {
          const upg = equippedUpgradesByCar[selectedCarId] || DEFAULT_CAR_UPGRADES;
          engineRef.current?.restoreOwnedPlayerCar(selectedCarId, selectedColor, selectedRim, upg);
          setGarageOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAdmin={() => setAdminOpen(true)}
        racerName={racerName}
        playerId={playerId}
        mpWins={mpWins}
        onSyncWallet={() => void refreshAccountFromCloud(true)}
        onOrbitShowroom={(dyaw, dpitch) => engineRef.current?.orbitShowroom(dyaw, dpitch, 0)}
        onlinePlayers={onlinePlayers}
        presenceSynced={presenceSynced}
        presenceError={presenceError}
        onRefreshPresence={handleRetryOnlineSync}
        invitedUids={invitedUids}
        onInvitePlayer={handleInvitePlayer}
        onChallengePlayer={handleChallengePlayer}
        openRooms={openRooms}
        activeRoom={activeRoom}
        roomPlayers={roomPlayers}
        roomBusy={roomBusy}
        roomError={roomError}
        roomNotice={roomNotice}
        onDismissRoomError={() => setRoomError('')}
        onDismissRoomNotice={() => setRoomNotice('')}
        onRefreshRooms={() => void handleRefreshRooms()}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onCancelCountdown={() => void handleCancelCountdown()}
        onUpdateRoomSettings={handleUpdateRoomSettings}
        onToggleReady={handleToggleReady}
        onHostStartRoom={handleHostStartRoom}
      />

      {/* Real-time Incoming Online Race Challenge Banner */}
      {playerId && !accountBanned && incomingInvites.length > 0 && !activeRoomCode && !mpRaceActive && (
        <div
          className="fixed top-12 left-1/2 -translate-x-1/2 z-50 w-[min(90vw,320px)] rounded-xl border border-amber-400/65 bg-[#071422f2] backdrop-blur-md p-2.5 shadow-2xl space-y-2"
          dir="rtl"
        >
          <div className="text-[11px] font-extrabold text-amber-300 truncate">
            تحدي جديد من {incomingInvites[0].fromName}
          </div>
          <div className="text-[11px] text-slate-200 flex items-center justify-between gap-2">
            <span className="truncate">{incomingInvites[0].trackNameAr}</span>
            <span className="font-telemetry text-emerald-300 font-bold whitespace-nowrap">
              {incomingInvites[0].betEgp > 0
                ? `${Math.round(incomingInvites[0].betEgp).toLocaleString('en-US')} ${
                    incomingInvites[0].currencyType === 'egp' ? 'ج.م' : 'عملات'
                  }`
                : 'مجاني'}
            </span>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleAcceptInvite(incomingInvites[0])}
              className="flex-1 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] cursor-pointer"
            >
              قبول
            </button>
            <button
              type="button"
              onClick={() => void dismissRaceInvite(incomingInvites[0].id)}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-bold text-[11px] cursor-pointer"
            >
              تجاهل
            </button>
          </div>
        </div>
      )}

      {/* Quick Return to Waiting Room Lobby button while driving */}
      {ready && hasAccount && !accountBanned && screen === 'playing' && !garageOpen && !settingsOpen && !photoMode && (
        <div className="fixed top-1.5 left-1/2 -translate-x-1/2 z-[25] flex items-center gap-1.5" dir="rtl">
          <button
            type="button"
            onClick={() => {
              if (activeRoomCode) {
                setRoomExitConfirmOpen(true);
              } else {
                handleReturnToLobby();
              }
            }}
            className="hud-surface hover:bg-[#0e354f] border border-sky-400/35 text-sky-100 px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap cursor-pointer"
          >
            {activeRoomCode ? 'خروج من الغرفة' : 'ساحة الانتظار'}
          </button>
          {activeRoomCode && (
            <button
              type="button"
              onClick={() => void voiceRef.current?.toggleMic()}
              title={voiceState.error || (voiceState.micOn ? (voiceState.muted ? 'الميكروفون مكتوم' : 'الميكروفون يعمل') : 'تشغيل الميكروفون')}
              className={`hud-surface px-2 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer border ${
                voiceState.error
                  ? 'border-rose-400/60 text-rose-300'
                  : voiceState.micOn && !voiceState.muted
                    ? 'hud-live border-emerald-400/70 text-emerald-300'
                    : 'border-white/20 text-slate-200'
              }`}
            >
              {voiceState.micOn ? (voiceState.muted ? '🔇 مكتوم' : '🎙️ يتحدث') : '🎙️ ميكروفون'}
              {voiceState.connected > 0 ? ` · ${voiceState.connected}` : ''}
            </button>
          )}
          {activeRoomCode && (
            <button
              type="button"
              onClick={() => void voiceRef.current?.toggleCam()}
              title={voiceState.camOn ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
              className={`hud-surface px-2 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer border ${
                voiceState.camOn ? 'hud-live border-emerald-400/70 text-emerald-300' : 'border-white/20 text-slate-200'
              }`}
            >
              {voiceState.camOn ? '📷 الكاميرا تعمل' : '📷 كاميرا'}
            </button>
          )}
          {activeRoomCode && Object.keys(voiceVideos).length > 0 && createPortal(
            <div className="fixed bottom-24 left-2 z-[60] flex flex-col gap-1.5 pointer-events-none">
              {Object.entries(voiceVideos).map(([id, stream]) => (
                <VideoTile
                  key={id}
                  stream={stream}
                  mirrored={id === 'self'}
                  label={id === 'self' ? 'أنت' : roomPlayers.find((p) => p.uid === id)?.name || 'لاعب'}
                />
              ))}
            </div>,
            document.body
          )}
          {achievementToast && createPortal(
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[27] max-w-[90vw] rounded-xl bg-amber-500/95 border border-amber-200 px-3 py-1.5 text-[11px] font-extrabold text-black text-center" dir="rtl">
              {achievementToast}
            </div>,
            document.body
          )}
          {activeRoomCode && voiceState.error && (
            <div className="fixed top-10 left-1/2 -translate-x-1/2 z-[26] max-w-[88vw] rounded-lg bg-rose-950/95 border border-rose-400/60 px-3 py-1.5 text-[10px] font-bold text-rose-100 text-center" dir="rtl">
              {voiceState.error}
            </div>
          )}
          {mpRaceActive && activeRoom && (
            <div className="hud-surface px-2 py-1 rounded-lg text-[10px] font-extrabold text-amber-300 font-telemetry whitespace-nowrap">
              {Math.round(activeRoom.potEgp).toLocaleString('en-US')}{' '}
              {activeRoom.currencyType === 'egp' ? 'ج.م' : 'عملات'}
            </div>
          )}
        </div>
      )}

      {/* Confirm Exit Guard when tapping Exit during an active room/race */}
      {roomExitConfirmOpen && activeRoomCode && (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-black/70 backdrop-blur-sm p-4"
          dir="rtl"
          onClick={() => setRoomExitConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-[#071626] p-4 sm:p-5 text-center space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-black text-white">
              {mpRaceActive ? 'هل تريد الخروج من السباق المباشر؟' : 'هل تريد العودة للغرفة؟'}
            </h3>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {mpRaceActive
                ? 'إذا خرجت الآن أثناء السباق قد تخسر فرصتك في الفوز بالجائزة. يمكنك البقاء وإكمال السباق بأمان.'
                : 'مكانك محفوظ داخل الغرفة ويمكنك العودة إليها مباشرة دون الخروج منها.'}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setRoomExitConfirmOpen(false)}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
              >
                البقاء في السباق
              </button>
              {!mpRaceActive && (
                <button
                  type="button"
                  onClick={() => {
                    setRoomExitConfirmOpen(false);
                    setScreen('lobby');
                    setLobbyTab('friends');
                  }}
                  className="w-full py-2 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 font-bold text-xs cursor-pointer"
                >
                  العودة لشاشة الغرفة
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnToLobby}
                className="w-full py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 font-bold text-[11px] cursor-pointer"
              >
                تأكيد الخروج من الغرفة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Online Multiplayer Betting Race Result Modal */}
      {mpResult && (
        <div className="fixed inset-0 z-50 grid place-items-center p-3 fs-in" style={artBackground('nile')} dir="rtl">
          <div className="hud-surface card-pop max-w-md w-full rounded-2xl p-5 sm:p-8 text-center space-y-4 border border-amber-400/50">
            <h2 className="text-lg font-black text-white">
              {mpResult.won ? '🏆 مبروك الفوز بالرهان!' : 'انتهى السباق الجماعي'}
            </h2>
            <p className="text-xs text-slate-200">{mpResult.trackNameAr}</p>
            <div className="py-2.5 px-3 rounded-xl bg-white/5 border border-white/10 space-y-1">
              <div className="text-[10px] text-slate-300">الفائز بالمركز الأول</div>
              <div className="text-base font-extrabold text-amber-300">{mpResult.winnerName}</div>
              <div className="text-xs font-black text-emerald-300 font-telemetry pt-0.5">
                {mpResult.won
                  ? `+${Math.round(mpResult.potEgp).toLocaleString('en-US')} ${mpResult.currencyType === 'egp' ? 'جنيه مصري' : 'عملات'} أضيفت لرصيدك`
                  : `الجائزة: ${Math.round(mpResult.potEgp).toLocaleString('en-US')} ${mpResult.currencyType === 'egp' ? 'جنيه مصري' : 'عملات'}`}
              </div>
            </div>
            <button
              type="button"
              onClick={handleReturnToLobby}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
            >
              العودة لساحة الانتظار
            </button>
          </div>
        </div>
      )}

      {/* HUD (hidden while in the Main Waiting-Room Lobby, before sign-in, or if banned) */}
      {hasAccount && !accountBanned && screen === 'playing' && (
      <LiveHudOverlay
        hudRef={hudRef}
        hudListenersRef={hudListenersRef}
        moneyEgp={moneyEgp}
        egyptianPoundBalance={egyptianPoundBalance}
        carLabel={`${activeCar.brand} ${activeCar.model}`}
        steeringUi={settings.steeringUi}
        controlSettings={controlSettings}
        layoutEditMode={layoutEditMode}
        raceResult={raceResult}
        missionResult={missionResult}
        onControlSettingsChange={setControlSettings}
        onExitLayoutEdit={() => setLayoutEditMode(false)}
        onInput={(partial) => engineRef.current?.setInputs(partial)}
        onStartRace={() => handleStartRace(lastRaceRef.current.trackId, difficulty)}
        onOpenRaces={openRacesModal}
        onCancelMission={() => engineRef.current?.cancelMission()}
        onDismissRaceResult={() => setRaceResult(null)}
        onDismissMissionResult={() => setMissionResult(null)}
        onReplayRace={() =>
          handleStartRace(lastRaceRef.current.trackId, lastRaceRef.current.difficulty)
        }
        onCycleCamera={() => engineRef.current?.cycleCamera()}
        onToggleMute={() => {
          const muted = engineRef.current?.toggleMute() ?? false;
          publishHud((prev) => ({ ...prev, muted }));
        }}
        onToggleHeadlights={() => {
          const lightsOn = engineRef.current?.toggleHeadlights();
          if (typeof lightsOn === 'boolean') {
            publishHud((prev) => ({ ...prev, lightsOn }));
          }
        }}
        onOpenGarage={() => setGarageOpen(true)}
        onOpenMaps={() => setMapsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onEmergencyRefuel={() => engineRef.current?.emergencyRefuel()}
        onRepairCar={() => engineRef.current?.repairCarNow()}
        onToggleCruise={() => engineRef.current?.toggleCruiseControl()}
        activeRoomPotEgp={mpRaceActive && activeRoom ? activeRoom.potEgp : 0}
        onCycleRadio={() => {
          const current = engineRef.current?.getRadioStation() ?? radioStation;
          const next: 0 | 1 | 2 | 3 = current === 0 ? 1 : current === 1 ? 2 : current === 2 ? 3 : 0;
          engineRef.current?.setRadioStation(next);
          setRadioStation(next);
          publishHud((prev) => ({
            ...prev,
            radioStation: next,
            muted: next > 0 ? false : prev.muted,
          }));
        }}
        onSelectRadioStation={(station) => {
          engineRef.current?.setRadioStation(station);
          setRadioStation(station);
          publishHud((prev) => ({
            ...prev,
            radioStation: station,
            muted: station > 0 ? false : prev.muted,
          }));
        }}
        onHorn={() => engineRef.current?.honkHorn()}
        dailyClaimable={dailyClaimable}
        dailyStreak={dailyStreak}
        onClaimDailyReward={() => {
          if (!dailyClaimable) return;
          const nextStreak = Math.min(7, (dailyStreak || 0) + 1);
          const rewardEgp = 5000 + nextStreak * 2500;
          const rewardXp = 100 + nextStreak * 40;
          setDailyLastClaimDate(todayKey);
          setDailyStreak(nextStreak);
          setMoneyEgp((prev) => prev + rewardEgp);
          setXp((prev) => prev + rewardXp);
          engineRef.current?.setEconomyStats(xp + rewardXp, driftBest, radarBestKmh);
          engineRef.current?.playPurchaseChime();
          engineRef.current?.say(`🎁 مكافأة اليوم ${nextStreak}! +${rewardEgp.toLocaleString('en-US')} رصيد`, 3200);
        }}
        onTogglePhotoMode={() => {
          setPhotoMode((prev) => {
            const next = !prev;
            engineRef.current?.setPhotoMode(next, photoFilter);
            return next;
          });
        }}
        onPhotoFilterChange={(f) => {
          setPhotoFilter(f);
          engineRef.current?.setPhotoFilter(f);
        }}
        onPhotoOrbit={(dyaw, dpitch, ddist) => engineRef.current?.orbitPhotoCam(dyaw, dpitch, ddist)}
        onPhotoCapture={() => {
          const url = engineRef.current?.capturePhotoDataUrl();
          if (url) {
            const a = document.createElement('a');
            a.href = url;
            a.download = `fares-racing-${Date.now()}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
          }
        }}
        onShiftUp={() => engineRef.current?.shiftUp()}
        onShiftDown={() => engineRef.current?.shiftDown()}
        minimapRef={minimapRef}
      />
      )}

      {/* Car Dealership & Tuning Shop Modal */}
      <GarageModal
        open={garageOpen}
        moneyEgp={moneyEgp}
        egyptianPoundBalance={egyptianPoundBalance}
        ownedCarIds={ownedCarIds}
        ownedUpgradesByCar={ownedUpgradesByCar}
        equippedUpgradesByCar={equippedUpgradesByCar}
        selectedCarId={selectedCarId}
        selectedColor={selectedColor}
        selectedRim={selectedRim}
        onBuyCar={handleBuyCar}
        onBuyUpgrade={handleBuyUpgrade}
        onSelect={(carId, colorHex, rimFinish, upgrades) => {
          if (!ownedCarIds.includes(carId)) return;
          setSelectedCarId(carId);
          setSelectedColor(colorHex);
          setSelectedRim(rimFinish);
          setEquippedUpgradesByCar((prev) => ({ ...prev, [carId]: upgrades }));
          engineRef.current?.selectCar(carId, colorHex, rimFinish, upgrades);
        }}
        onPreviewCar={(carId, colorHex, rimFinish) => {
          engineRef.current?.previewLobbyCar(carId, colorHex, rimFinish);
        }}
        onClose={() => {
          const upg = equippedUpgradesByCar[selectedCarId] || DEFAULT_CAR_UPGRADES;
          engineRef.current?.restoreOwnedPlayerCar(selectedCarId, selectedColor, selectedRim, upg);
          setGarageOpen(false);
        }}
        onOrbitShowroom={(dyaw, dpitch) => engineRef.current?.orbitShowroom(dyaw, dpitch, 0)}
      />

      {/* Races & Governorate Missions Modal */}
      <RacesAndMissionsModal
        open={racesOpen}
        initialTab={racesInitialTab}
        difficulty={difficulty}
        completedMissionIds={completedMissionIds}
        onDifficultyChange={setDifficulty}
        onStartRace={handleStartRace}
        onStartMission={handleStartMission}
        onClose={() => setRacesOpen(false)}
      />

      <RaceMapSelectorModal
        open={mapsOpen}
        selectedMapId={selectedMapId}
        errorMessage={mapSelectionError}
        hongKongAssetMissing={hongKongAssetMissing}
        onSelectMap={handleSelectMap}
        onClose={() => setMapsOpen(false)}
      />

      {/* Graphics, Audio & Tablet Controls Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        controlSettings={controlSettings}
        physicsAssists={physicsAssists}
        onChange={(next) => {
          setSettings(next);
          engineRef.current?.updateSettings(next);
        }}
        onControlSettingsChange={setControlSettings}
        onPhysicsAssistsChange={setPhysicsAssists}
        onEnterLayoutEdit={() => setLayoutEditMode(true)}
        playerId={playerId || undefined}
        playerName={racerName}
        onVpnPaidChange={setVpnPaid}
        adminVpn={adminVpnAllowed ? { enabled: adminVpnEnabled, onChange: setAdminVpnEnabled } : undefined}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Player Database & Admin Panel Modal */}
      <AdminPanelModal
        open={adminOpen}
        onClose={() => {
          setAdminOpen(false);
          void refreshAccountFromCloud(false);
        }}
        authUser={authUser}
        authBusy={authBusy}
        authError={authError}
        onAdminSignIn={handleAdminSignIn}
        onAdminSignOut={handleAdminSignOut}
        currentPlayerId={playerId}
        currentRacerName={racerName}
        currentMoneyEgp={moneyEgp}
        onActivePlayerMoneyUpdated={(newMoney, nextSeq) => {
          if (!playerId) return;
          applyActivePlayerMoneyFromCloud(playerId, newMoney, nextSeq);
          engineRef.current?.say(
            `💰 تم تحديث رصيدك: ${formatEgp(newMoney)}`,
            3500
          );
        }}
        onActivatePlayerAccount={(account) => {
          skipNextAutoHydrateRef.current = true;
          applyCloudAccountSnapshot(account);
          setRacerName(account.displayName);
          setPlayerId(account.playerId);
          setAccountBanned(account.banned);
          setAccountBanReason(account.banReason || '');
          try {
            localStorage.setItem(RACER_NAME_KEY, account.displayName);
            localStorage.setItem(PLAYER_ID_KEY, account.playerId);
          } catch {
            // ignore storage errors
          }
        }}
      />
    </div>
  );
}
