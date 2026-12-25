import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { CARS_CATALOG } from './carsCatalog';
import {
  getCarPriceEgp,
  GOVERNORATE_MISSIONS,
  INITIAL_MONEY_EGP,
  RACE_TRACKS,
  STARTER_CAR_ID,
} from './racesAndMissions';
import {
  AeroKit,
  CarUpgrades,
  DEFAULT_CAR_UPGRADES,
  SpeedStage,
  TurboTier,
  HeadlightTint,
  UnderglowColor,
  WindowTint,
} from './types';

export const ADMIN_EMAIL = 'hazataame@gmail.com';
const ADMIN_EMAILS = new Set(['fares26482648@gmail.com', 'hazataame@gmail.com', 'edxf542@gmail.com']);
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface CloudCarOwnedUpgrades {
  maxEngineStage: 0 | 1 | 2 | 3;
  maxHandlingStage: 0 | 1 | 2 | 3;
  maxNitroStage: 0 | 1 | 2 | 3;
  maxSpeedStage?: SpeedStage;
  maxTurboTier?: TurboTier;
  aeroKits: AeroKit[];
  headlightTints: HeadlightTint[];
}

export interface PlayerAccountDoc {
  playerId: string;
  displayName: string;
  moneyEgp: number;
  egyptianPoundBalance: number;
  banned: boolean;
  banReason: string;
  adminMoneySeq: number;
  selectedCarId: string;
  selectedColor: string;
  selectedRim: 'silver' | 'black' | 'gold';
  ownedCarIds: string[];
  ownedCarCount: number;
  completedMissionIds: string[];
  equippedUpgrades: Record<string, CarUpgrades>;
  ownedUpgrades: Record<string, CloudCarOwnedUpgrades>;
  xp: number;
  driftBest: number;
  radarBestKmh: number;
  bestRaceTime: number | null;
  mpWins: number;
  racesCompleted: number;
  dailyLastClaimDate: string;
  dailyStreak: number;
  lastSeenMs: number;
  createdAtMs?: number;
  updatedAtMs?: number;
  isNewAccount?: boolean;
}

export interface GameConfigCarSummary {
  id: string;
  brand: string;
  model: string;
  arLabel: string;
  category: string;
  horsepower: number;
  maxSpeedKmh: number;
  priceEgp: number;
}

export interface GameConfigTrackSummary {
  id: string;
  nameAr: string;
  regionAr: string;
  basePrizeEgp: number;
  distanceLabelAr: string;
}

export interface GameConfigMissionSummary {
  id: string;
  titleAr: string;
  regionAr: string;
  rewardEgp: number;
  replayRewardEgp: number;
  timeLimitSec: number;
}

export interface GameConfigDoc {
  configId: string;
  gameTitle: string;
  version: string;
  starterCarId: string;
  starterMoneyEgp: number;
  carsCount: number;
  tracksCount: number;
  missionsCount: number;
  cars: GameConfigCarSummary[];
  tracks: GameConfigTrackSummary[];
  missions: GameConfigMissionSummary[];
  updatedByEmail: string;
  updatedAtMs?: number;
}

export interface PlayerProgressInput {
  playerId: string;
  displayName: string;
  moneyEgp: number;
  egyptianPoundBalance: number;
  selectedCarId: string;
  selectedColor: string;
  selectedRim: 'silver' | 'black' | 'gold';
  ownedCarIds: string[];
  completedMissionIds: string[];
  equippedUpgrades: Record<string, CarUpgrades>;
  ownedUpgrades: Record<string, CloudCarOwnedUpgrades>;
  xp: number;
  driftBest: number;
  radarBestKmh: number;
  bestRaceTime: number | null;
  mpWins: number;
  racesCompleted: number;
  dailyLastClaimDate: string;
  dailyStreak: number;
}

const VALID_CAR_IDS = new Set(CARS_CATALOG.map((c) => c.id));
const VALID_MISSION_IDS = new Set(GOVERNORATE_MISSIONS.map((m) => m.id));
const DEFAULT_CLOUD_OWNED: CloudCarOwnedUpgrades = {
  maxEngineStage: 0,
  maxHandlingStage: 0,
  maxNitroStage: 0,
  maxSpeedStage: 0,
  maxTurboTier: 0,
  aeroKits: ['stock'],
  headlightTints: ['xenon'],
};

export function isAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return ADMIN_EMAILS.has(user.email.toLowerCase());
}

let useLegacyAccountSchema = false;

function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED')
  );
}

function withoutEgyptianPoundBalance<T extends Record<string, unknown>>(obj: T): Omit<T, 'egyptianPoundBalance'> {
  const copy = { ...obj };
  delete copy.egyptianPoundBalance;
  return copy;
}

export function isLegacyAccountSchemaActive(): boolean {
  return useLegacyAccountSchema;
}

export function isValidPlayerIdFormat(raw: string): boolean {
  return /^FR-[A-Z0-9]{6,10}$/.test(raw);
}

export function normalizePlayerIdInput(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 14);
}

export function generatePlayerId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = 'FR-';
  for (let i = 0; i < 8; i++) {
    code += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return code;
}

function clampName(raw: string): string {
  const cleaned = (raw || '').trim().slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'متسابق';
}

function clampCarId(id: string): string {
  const cleaned = (id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned && VALID_CAR_IDS.has(cleaned) ? cleaned : STARTER_CAR_ID;
}

function clampColor(hex: string, fallback = '#161b24'): string {
  const clean = (hex || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(clean) ? clean : fallback;
}

function clampRim(rim: string): 'silver' | 'black' | 'gold' {
  if (rim === 'black' || rim === 'gold') return rim;
  return 'silver';
}

function clampNumber(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clampStage(val: unknown): 0 | 1 | 2 | 3 {
  const n = Number(val);
  if (n === 1 || n === 2 || n === 3) return n;
  return 0;
}

function clampTurboTier(val: unknown): TurboTier {
  const n = Math.round(Number(val));
  return n >= 1 && n <= 3 ? (n as TurboTier) : 0;
}

function clampSpeedStage(val: unknown): SpeedStage {
  const n = Math.round(Number(val));
  return n >= 1 && n <= 5 ? (n as SpeedStage) : 0;
}

function clampAero(val: unknown): AeroKit {
  if (val === 'carbon_track' || val === 'wide_gt') return val;
  return 'stock';
}

function clampHeadlight(val: unknown): HeadlightTint {
  if (val === 'ice_blue' || val === 'amber_gt') return val;
  return 'xenon';
}

function clampUnderglow(val: unknown): UnderglowColor {
  if (val === 'cyan' || val === 'red' || val === 'gold' || val === 'purple' || val === 'green') {
    return val;
  }
  return 'none';
}

function clampWindowTint(val: unknown): WindowTint {
  if (val === 'clear' || val === 'limo') return val;
  return 'smoke';
}

function sanitizeOwnedCarIds(raw: unknown): string[] {
  const items = Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === 'string' && VALID_CAR_IDS.has(x))
    : [];
  return Array.from(new Set([STARTER_CAR_ID, ...items])).slice(0, 40);
}

function sanitizeMissionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((x): x is string => typeof x === 'string' && VALID_MISSION_IDS.has(x)))
  ).slice(0, 40);
}

function sanitizeEquippedMap(
  raw: unknown,
  ownedCarIds: string[]
): Record<string, CarUpgrades> {
  const out: Record<string, CarUpgrades> = {};
  const src = raw && typeof raw === 'object' ? (raw as Record<string, Record<string, unknown>>) : {};
  for (const carId of ownedCarIds.slice(0, 40)) {
    const entry = src[carId] || {};
    out[carId] = {
      engineStage: clampStage(entry.engineStage),
      handlingStage: clampStage(entry.handlingStage),
      nitroStage: clampStage(entry.nitroStage),
      speedStage: clampSpeedStage(entry.speedStage),
      turboTier: clampTurboTier(entry.turboTier),
      aeroKit: clampAero(entry.aeroKit),
      headlightTint: clampHeadlight(entry.headlightTint),
      underglowColor: clampUnderglow(entry.underglowColor),
      caliperColor:
        typeof entry.caliperColor === 'string' ? entry.caliperColor.slice(0, 16) : '',
      windowTint: clampWindowTint(entry.windowTint),
      customPlate:
        typeof entry.customPlate === 'string'
          ? entry.customPlate.slice(0, 16)
          : DEFAULT_CAR_UPGRADES.customPlate,
    };
  }
  return out;
}

function sanitizeOwnedUpgradesMap(
  raw: unknown,
  ownedCarIds: string[]
): Record<string, CloudCarOwnedUpgrades> {
  const out: Record<string, CloudCarOwnedUpgrades> = {};
  const src = raw && typeof raw === 'object' ? (raw as Record<string, Record<string, unknown>>) : {};
  for (const carId of ownedCarIds.slice(0, 40)) {
    const entry = src[carId] || {};
    const aeroKits: AeroKit[] = Array.isArray(entry.aeroKits)
      ? Array.from(new Set(['stock' as AeroKit, ...entry.aeroKits.map(clampAero)]))
      : ['stock'];
    const headlightTints: HeadlightTint[] = Array.isArray(entry.headlightTints)
      ? Array.from(new Set(['xenon' as HeadlightTint, ...entry.headlightTints.map(clampHeadlight)]))
      : ['xenon'];
    out[carId] = {
      maxEngineStage: clampStage(entry.maxEngineStage),
      maxHandlingStage: clampStage(entry.maxHandlingStage),
      maxNitroStage: clampStage(entry.maxNitroStage),
      maxSpeedStage: clampSpeedStage(entry.maxSpeedStage),
      maxTurboTier: clampTurboTier(entry.maxTurboTier),
      aeroKits,
      headlightTints,
    };
  }
  return out;
}

function parseAccountDoc(playerId: string, d: Record<string, unknown>): PlayerAccountDoc {
  const createdTs = d.createdAt as { toMillis?: () => number } | undefined;
  const updatedTs = d.updatedAt as { toMillis?: () => number } | undefined;
  const ownedCarIds = sanitizeOwnedCarIds(d.ownedCarIds);
  const selectedCarId = clampCarId(String(d.selectedCarId || STARTER_CAR_ID));
  const starterSpec = CARS_CATALOG.find((c) => c.id === selectedCarId) || CARS_CATALOG[0];
  const rawBest = typeof d.bestRaceTime === 'number' ? d.bestRaceTime : -1;

  return {
    playerId: String(d.playerId || playerId),
    displayName: String(d.displayName || 'متسابق').slice(0, 32),
    moneyEgp: Math.max(0, Math.round(Number(d.moneyEgp ?? 0))),
    egyptianPoundBalance: Math.max(0, Math.round(Number(d.egyptianPoundBalance ?? 0))),
    banned: Boolean(d.banned),
    banReason: String(d.banReason || '').slice(0, 120),
    adminMoneySeq: Math.max(0, Math.round(Number(d.adminMoneySeq ?? 0))),
    selectedCarId,
    selectedColor: clampColor(String(d.selectedColor || starterSpec.defaultColor), starterSpec.defaultColor),
    selectedRim: clampRim(String(d.selectedRim || 'silver')),
    ownedCarIds,
    ownedCarCount: ownedCarIds.length,
    completedMissionIds: sanitizeMissionIds(d.completedMissionIds),
    equippedUpgrades: sanitizeEquippedMap(d.equippedUpgrades, ownedCarIds),
    ownedUpgrades: sanitizeOwnedUpgradesMap(d.ownedUpgrades, ownedCarIds),
    xp: Math.max(0, Math.round(Number(d.xp ?? 0))),
    driftBest: Math.max(0, Math.round(Number(d.driftBest ?? 0))),
    radarBestKmh: Math.max(0, Math.min(1000, Math.round(Number(d.radarBestKmh ?? 0)))),
    bestRaceTime: rawBest >= 0 ? rawBest : null,
    mpWins: Math.max(0, Math.round(Number(d.mpWins ?? 0))),
    racesCompleted: Math.max(0, Math.round(Number(d.racesCompleted ?? 0))),
    dailyLastClaimDate: String(d.dailyLastClaimDate || '').slice(0, 16),
    dailyStreak: Math.max(0, Math.min(365, Math.round(Number(d.dailyStreak ?? 0)))),
    lastSeenMs: Math.max(0, Math.round(Number(d.lastSeenMs ?? 0))),
    createdAtMs: typeof createdTs?.toMillis === 'function' ? createdTs.toMillis() : undefined,
    updatedAtMs: typeof updatedTs?.toMillis === 'function' ? updatedTs.toMillis() : undefined,
  };
}

function buildMutableProgressPayload(opts: PlayerProgressInput) {
  const ownedCarIds = sanitizeOwnedCarIds(opts.ownedCarIds);
  const selectedCarId = ownedCarIds.includes(opts.selectedCarId)
    ? opts.selectedCarId
    : STARTER_CAR_ID;
  const spec = CARS_CATALOG.find((c) => c.id === selectedCarId) || CARS_CATALOG[0];

  return {
    displayName: clampName(opts.displayName),
    moneyEgp: Math.round(clampNumber(opts.moneyEgp, 0, 1_000_000_000_000)),
    egyptianPoundBalance: Math.round(clampNumber(opts.egyptianPoundBalance, 0, 1_000_000_000_000)),
    selectedCarId,
    selectedColor: clampColor(opts.selectedColor, spec.defaultColor),
    selectedRim: clampRim(opts.selectedRim),
    ownedCarIds,
    ownedCarCount: ownedCarIds.length,
    completedMissionIds: sanitizeMissionIds(opts.completedMissionIds),
    equippedUpgrades: sanitizeEquippedMap(opts.equippedUpgrades, ownedCarIds),
    ownedUpgrades: sanitizeOwnedUpgradesMap(opts.ownedUpgrades, ownedCarIds),
    xp: Math.round(clampNumber(opts.xp, 0, 10_000_000)),
    driftBest: Math.round(clampNumber(opts.driftBest, 0, 10_000_000)),
    radarBestKmh: Math.round(clampNumber(opts.radarBestKmh, 0, 1_000)),
    bestRaceTime:
      typeof opts.bestRaceTime === 'number' && Number.isFinite(opts.bestRaceTime) && opts.bestRaceTime >= 0
        ? Number(clampNumber(opts.bestRaceTime, 0, 3_600_000).toFixed(3))
        : -1,
    mpWins: Math.round(clampNumber(opts.mpWins, 0, 1_000_000)),
    racesCompleted: Math.round(clampNumber(opts.racesCompleted, 0, 1_000_000)),
    dailyLastClaimDate: String(opts.dailyLastClaimDate || '').slice(0, 16),
    dailyStreak: Math.round(clampNumber(opts.dailyStreak, 0, 365)),
    lastSeenMs: Date.now(),
  };
}

export async function fetchPlayerAccountById(playerId: string): Promise<PlayerAccountDoc | null> {
  const normalized = normalizePlayerIdInput(playerId);
  if (!isValidPlayerIdFormat(normalized)) return null;
  const path = `playerAccounts/${normalized}`;
  const ref = doc(db, 'playerAccounts', normalized);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return parseAccountDoc(normalized, snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return null;
  }
}

export async function ensurePlayerAccountRegistered(
  opts: PlayerProgressInput & { throwOnError?: boolean }
): Promise<PlayerAccountDoc | null> {
  if (!isValidPlayerIdFormat(opts.playerId)) return null;
  const path = `playerAccounts/${opts.playerId}`;
  const ref = doc(db, 'playerAccounts', opts.playerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingData = snap.data();
      const parsed = parseAccountDoc(opts.playerId, existingData);
      // Upgrade older sparse records silently if new cloud fields are missing
      if (!parsed.banned && (!Array.isArray(existingData.ownedCarIds) || !existingData.equippedUpgrades)) {
        const rawUpgradePayload = {
          ...buildMutableProgressPayload({
            ...opts,
            moneyEgp: typeof existingData.moneyEgp === 'number' ? parsed.moneyEgp : opts.moneyEgp,
          }),
          updatedAt: serverTimestamp(),
        };
        if (useLegacyAccountSchema) {
          await updateDoc(ref, withoutEgyptianPoundBalance(rawUpgradePayload));
        } else {
          try {
            await updateDoc(ref, rawUpgradePayload);
          } catch (upgradeErr) {
            if (isPermissionDeniedError(upgradeErr)) {
              await updateDoc(ref, withoutEgyptianPoundBalance(rawUpgradePayload));
              useLegacyAccountSchema = true;
            } else {
              throw upgradeErr;
            }
          }
        }
      }
      return parsed;
    }

    const mutable = buildMutableProgressPayload(opts);
    const starterMoney = Math.round(clampNumber(mutable.moneyEgp, 0, 150_000));
    const initialEgpBalance = mutable.egyptianPoundBalance;
    const docData = {
      playerId: opts.playerId,
      ...mutable,
      moneyEgp: starterMoney,
      egyptianPoundBalance: 0,
      banned: false,
      banReason: '',
      adminMoneySeq: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (useLegacyAccountSchema) {
      await setDoc(ref, withoutEgyptianPoundBalance(docData));
    } else {
      try {
        await setDoc(ref, docData);
        if (initialEgpBalance > 0) {
          await updateDoc(ref, {
            egyptianPoundBalance: initialEgpBalance,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch (createErr) {
        if (isPermissionDeniedError(createErr)) {
          await setDoc(ref, withoutEgyptianPoundBalance(docData));
          useLegacyAccountSchema = true;
        } else {
          throw createErr;
        }
      }
    }
    return {
      ...parseAccountDoc(opts.playerId, { ...docData, egyptianPoundBalance: initialEgpBalance }),
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      isNewAccount: true,
    };
  } catch (err) {
    console.warn('[PlayerAccount] Registration deferred:', err);
    if (opts.throwOnError) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    return null;
  }
}

export function subscribeMyPlayerAccount(
  playerId: string,
  onUpdate: (docData: PlayerAccountDoc | null) => void
): Unsubscribe {
  if (!isValidPlayerIdFormat(playerId)) return () => {};
  const path = `playerAccounts/${playerId}`;
  const ref = doc(db, 'playerAccounts', playerId);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseAccountDoc(playerId, snap.data()));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch {
        // Logged structurally for diagnostics
      }
    }
  );
}

export async function syncMyPlayerProgress(
  opts: PlayerProgressInput & { throwOnError?: boolean }
): Promise<boolean> {
  if (!isValidPlayerIdFormat(opts.playerId)) return false;
  const path = `playerAccounts/${opts.playerId}`;
  const ref = doc(db, 'playerAccounts', opts.playerId);
  const payload = {
    ...buildMutableProgressPayload(opts),
    updatedAt: serverTimestamp(),
  };
  try {
    if (useLegacyAccountSchema) {
      await updateDoc(ref, withoutEgyptianPoundBalance(payload));
      return true;
    }
    try {
      await updateDoc(ref, payload);
      return true;
    } catch (updateErr) {
      if (isPermissionDeniedError(updateErr)) {
        await updateDoc(ref, withoutEgyptianPoundBalance(payload));
        useLegacyAccountSchema = true;
        return true;
      }
      throw updateErr;
    }
  } catch (err) {
    if (opts.throwOnError) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    // Non-fatal during background autosync: player may be banned or offline
    return false;
  }
}

export function subscribeAllPlayerAccounts(
  onUpdate: (players: PlayerAccountDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'playerAccounts';
  const q = query(collection(db, path), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseAccountDoc(d.id, d.data()))
        .sort((a, b) => (b.lastSeenMs || 0) - (a.lastSeenMs || 0));
      onUpdate(list);
    },
    (err) => {
      onError?.(err);
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged structurally
      }
    }
  );
}

export async function adminCreatePlayerAccount(opts: {
  playerId?: string;
  displayName: string;
  moneyEgp: number;
}): Promise<PlayerAccountDoc> {
  const assignedId =
    opts.playerId && isValidPlayerIdFormat(normalizePlayerIdInput(opts.playerId))
      ? normalizePlayerIdInput(opts.playerId)
      : generatePlayerId();
  const path = `playerAccounts/${assignedId}`;
  const ref = doc(db, 'playerAccounts', assignedId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      throw new Error('PLAYER_ID_EXISTS');
    }

    const starterSpec = CARS_CATALOG.find((c) => c.id === STARTER_CAR_ID) || CARS_CATALOG[0];
    const mutable = buildMutableProgressPayload({
      playerId: assignedId,
      displayName: opts.displayName,
      moneyEgp: opts.moneyEgp,
      egyptianPoundBalance: 0,
      selectedCarId: STARTER_CAR_ID,
      selectedColor: starterSpec.defaultColor,
      selectedRim: 'silver',
      ownedCarIds: [STARTER_CAR_ID],
      completedMissionIds: [],
      equippedUpgrades: { [STARTER_CAR_ID]: { ...DEFAULT_CAR_UPGRADES } },
      ownedUpgrades: {
        [STARTER_CAR_ID]: {
          ...DEFAULT_CLOUD_OWNED,
          aeroKits: [...DEFAULT_CLOUD_OWNED.aeroKits],
          headlightTints: [...DEFAULT_CLOUD_OWNED.headlightTints],
        },
      },
      xp: 0,
      driftBest: 0,
      radarBestKmh: 0,
      bestRaceTime: null,
      mpWins: 0,
      racesCompleted: 0,
      dailyLastClaimDate: '',
      dailyStreak: 0,
    });

    const docData = {
      playerId: assignedId,
      ...mutable,
      banned: false,
      banReason: '',
      adminMoneySeq: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (useLegacyAccountSchema) {
      await setDoc(ref, withoutEgyptianPoundBalance(docData));
    } else {
      try {
        await setDoc(ref, docData);
      } catch (createErr) {
        if (isPermissionDeniedError(createErr)) {
          await setDoc(ref, withoutEgyptianPoundBalance(docData));
          useLegacyAccountSchema = true;
        } else {
          throw createErr;
        }
      }
    }
    return {
      ...parseAccountDoc(assignedId, docData),
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      isNewAccount: true,
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'PLAYER_ID_EXISTS') {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminUpdatePlayerMoney(
  player: PlayerAccountDoc,
  newMoneyEgp: number
): Promise<{ moneyEgp: number; adminMoneySeq: number }> {
  const path = `playerAccounts/${player.playerId}`;
  const clamped = Math.round(clampNumber(newMoneyEgp, 0, 1_000_000_000_000));
  const nextSeq = Math.min(1_000_000, Math.round(player.adminMoneySeq || 0) + 1);
  try {
    await updateDoc(doc(db, 'playerAccounts', player.playerId), {
      moneyEgp: clamped,
      adminMoneySeq: nextSeq,
      updatedAt: serverTimestamp(),
    });
    return { moneyEgp: clamped, adminMoneySeq: nextSeq };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/** Admin: set both game currencies (coins = moneyEgp, Egyptian pounds = egyptianPoundBalance). */
export async function adminUpdatePlayerBalances(
  player: PlayerAccountDoc,
  balances: { moneyEgp?: number; egyptianPoundBalance?: number }
): Promise<{ moneyEgp: number; egyptianPoundBalance: number; adminMoneySeq: number }> {
  const path = `playerAccounts/${player.playerId}`;
  const coins = Math.round(clampNumber(balances.moneyEgp ?? player.moneyEgp, 0, 1_000_000_000_000));
  const pounds = Math.round(
    clampNumber(balances.egyptianPoundBalance ?? player.egyptianPoundBalance ?? 0, 0, 1_000_000_000_000)
  );
  const nextSeq = Math.min(1_000_000, Math.round(player.adminMoneySeq || 0) + 1);
  const payload: Record<string, unknown> = {
    moneyEgp: coins,
    adminMoneySeq: nextSeq,
    updatedAt: serverTimestamp(),
  };
  if (!useLegacyAccountSchema) payload.egyptianPoundBalance = pounds;
  try {
    await updateDoc(doc(db, 'playerAccounts', player.playerId), payload);
    return { moneyEgp: coins, egyptianPoundBalance: pounds, adminMoneySeq: nextSeq };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetPlayerBanned(
  player: PlayerAccountDoc,
  banned: boolean,
  reason = ''
): Promise<void> {
  const path = `playerAccounts/${player.playerId}`;
  try {
    await updateDoc(doc(db, 'playerAccounts', player.playerId), {
      banned,
      banReason: banned ? reason.trim().slice(0, 120) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getPlayerAccountById(rawId: string): Promise<PlayerAccountDoc | null> {
  const cleanId = rawId.trim().toUpperCase();
  if (!isValidPlayerIdFormat(cleanId)) return null;
  const path = `playerAccounts/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'playerAccounts', cleanId));
    if (!snap.exists()) return null;
    return parseAccountDoc(cleanId, snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function adminGrantMoneyToAll(
  players: PlayerAccountDoc[],
  bonusEgp: number
): Promise<number> {
  const safeBonus = Math.round(clampNumber(bonusEgp, 1, 1_000_000_000));
  let updatedCount = 0;
  for (let i = 0; i < players.length; i += 10) {
    const batch = players.slice(i, i + 10);
    await Promise.all(
      batch.map(async (player) => {
        const nextMoney = Math.min(1_000_000_000, Math.round((player.moneyEgp || 0) + safeBonus));
        await adminUpdatePlayerMoney(player, nextMoney);
        updatedCount++;
      })
    );
  }
  return updatedCount;
}

export async function adminDeletePlayerAccount(playerId: string): Promise<void> {
  const path = `playerAccounts/${playerId}`;
  try {
    await deleteDoc(doc(db, 'playerAccounts', playerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function buildGameConfigSnapshot(adminEmail: string): Omit<GameConfigDoc, 'updatedAtMs'> {
  return {
    configId: 'live',
    gameTitle: 'FARES RACING – CITY LIFE',
    version: '4.0.0',
    starterCarId: STARTER_CAR_ID,
    starterMoneyEgp: INITIAL_MONEY_EGP,
    carsCount: CARS_CATALOG.length,
    tracksCount: RACE_TRACKS.length,
    missionsCount: GOVERNORATE_MISSIONS.length,
    cars: CARS_CATALOG.slice(0, 60).map((c) => ({
      id: c.id,
      brand: c.brand,
      model: c.model,
      arLabel: c.arLabel,
      category: c.category,
      horsepower: c.horsepower,
      maxSpeedKmh: c.maxSpeedKmh,
      priceEgp: getCarPriceEgp(c.id),
    })),
    tracks: RACE_TRACKS.slice(0, 60).map((t) => ({
      id: t.id,
      nameAr: t.nameAr,
      regionAr: t.regionAr,
      basePrizeEgp: t.basePrizeEgp,
      distanceLabelAr: t.distanceLabelAr,
    })),
    missions: GOVERNORATE_MISSIONS.slice(0, 60).map((m) => ({
      id: m.id,
      titleAr: m.titleAr,
      regionAr: m.regionAr,
      rewardEgp: m.rewardEgp,
      replayRewardEgp: m.replayRewardEgp,
      timeLimitSec: m.timeLimitSec,
    })),
    updatedByEmail: adminEmail.slice(0, 120),
  };
}

export async function fetchGameConfig(): Promise<GameConfigDoc | null> {
  const path = 'gameConfig/live';
  try {
    const snap = await getDoc(doc(db, 'gameConfig', 'live'));
    if (!snap.exists()) return null;
    const d = snap.data();
    const updatedTs = d.updatedAt as { toMillis?: () => number } | undefined;
    return {
      configId: String(d.configId || 'live'),
      gameTitle: String(d.gameTitle || 'FARES RACING – CITY LIFE'),
      version: String(d.version || '4.0.0'),
      starterCarId: String(d.starterCarId || STARTER_CAR_ID),
      starterMoneyEgp: Number(d.starterMoneyEgp ?? INITIAL_MONEY_EGP),
      carsCount: Number(d.carsCount ?? CARS_CATALOG.length),
      tracksCount: Number(d.tracksCount ?? RACE_TRACKS.length),
      missionsCount: Number(d.missionsCount ?? GOVERNORATE_MISSIONS.length),
      cars: Array.isArray(d.cars) ? (d.cars as GameConfigCarSummary[]) : [],
      tracks: Array.isArray(d.tracks) ? (d.tracks as GameConfigTrackSummary[]) : [],
      missions: Array.isArray(d.missions) ? (d.missions as GameConfigMissionSummary[]) : [],
      updatedByEmail: String(d.updatedByEmail || ''),
      updatedAtMs: typeof updatedTs?.toMillis === 'function' ? updatedTs.toMillis() : undefined,
    };
  } catch (err) {
    console.warn('[GameConfig] Read failed:', err);
    return null;
  }
}

export async function adminSyncGameConfig(adminEmail: string): Promise<GameConfigDoc> {
  const path = 'gameConfig/live';
  const snapshot = buildGameConfigSnapshot(adminEmail);
  try {
    await setDoc(doc(db, 'gameConfig', 'live'), {
      ...snapshot,
      updatedAt: serverTimestamp(),
    });
    return {
      ...snapshot,
      updatedAtMs: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return snapshot;
  }
}

export { DEFAULT_CLOUD_OWNED };
