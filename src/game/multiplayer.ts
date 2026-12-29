import {
  browserPopupRedirectResolver,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  authPersistenceReady,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';

export type RimFinishType = 'silver' | 'black' | 'gold';

export interface CloudSavePayload {
  moneyEgp: number;
  selectedCarId: string;
  selectedColor: string;
  selectedRim: RimFinishType;
  ownedCarIds: string[];
  completedMissionIds: string[];
  equippedUpgradesJson: string;
  ownedUpgradesJson: string;
  bestRaceTimesJson: string;
  xp: number;
  driftBest: number;
  radarBestKmh: number;
}

export interface PlayerProfile extends CloudSavePayload {
  displayName: string;
  wins: number;
  races: number;
}

export type PresenceStatus = 'lobby' | 'in_room' | 'racing' | 'driving';

export interface OnlinePresenceDoc {
  uid: string;
  displayName: string;
  photoURL: string;
  carId: string;
  colorHex: string;
  status: PresenceStatus;
  roomCode: string;
  online: boolean;
  lastSeenMs: number;
  updatedAtMs?: number;
}

export interface RaceInviteDoc {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  roomCode: string;
  trackNameAr: string;
  betEgp: number;
  currencyType?: BetCurrency;
}

export type RoomStatus = 'waiting' | 'countdown' | 'racing' | 'finished';
export type BetCurrency = 'coins' | 'egp';

export interface RaceRoomDoc {
  code: string;
  hostUid: string;
  hostName: string;
  trackId: string;
  trackNameAr: string;
  betEgp: number;
  potEgp: number;
  currencyType?: BetCurrency;
  maxPlayers: number;
  playerCount: number;
  status: RoomStatus;
  startAtMs: number;
  winnerUid: string;
  winnerName: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface RoomPlayerDoc {
  uid: string;
  name: string;
  carId: string;
  colorHex: string;
  rimFinish?: RimFinishType;
  slotIndex: number;
  ready: boolean;
  betPaid: boolean;
  payoutClaimed: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  wpIndex: number;
  finished: boolean;
  finishTimeMs: number;
  lastSeenMs?: number;
}

export interface RemoteRacerPose {
  uid: string;
  name: string;
  carId: string;
  colorHex: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  slotIndex?: number;
}

/**
 * The race highway spans [-40000, +40000] along X (80 km), while the live
 * Firestore security rules validate x in [-20000, +20000]. Scaling X by 0.5
 * on the wire preserves full float64 precision across the entire road without
 * clamping players 20 km ahead of the starting line.
 */
const MULTIPLAYER_X_WIRE_SCALE = 0.5;
const TRACK_MAX_WP_INDEX = 400;
let lastTelemetryWarnMs = 0;

function wrapTelemetryHeading(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function decodeRoomPlayerPose(p: RoomPlayerDoc): RemoteRacerPose {
  const rawX = Number.isFinite(p.x) ? p.x : 0;
  const rawY = Number.isFinite(p.y) ? p.y : 0;
  const rawZ = Number.isFinite(p.z) ? p.z : 0;
  const rawHeading = Number.isFinite(p.heading) ? p.heading : 0;
  const rawSpeed = Number.isFinite(p.speedKmh) ? Math.max(0, Math.min(650, p.speedKmh)) : 0;
  const rawSlot = Number.isFinite(p.slotIndex) ? Math.max(0, Math.min(7, Math.round(p.slotIndex))) : 0;
  const isUnstreamed = rawX === 0 && rawY === 0 && rawZ === 0;
  return {
    uid: p.uid,
    name: p.name || 'صديق',
    carId: p.carId || 'chevrolet_camaro_1le',
    colorHex: clampColor(p.colorHex || '#e61414'),
    x: isUnstreamed ? 0 : rawX / MULTIPLAYER_X_WIRE_SCALE,
    y: rawY,
    z: rawZ,
    heading: wrapTelemetryHeading(rawHeading),
    speedKmh: rawSpeed,
    slotIndex: rawSlot,
  };
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ONLINE_STALE_MS = 95_000;

export function getPresenceSeenMs(p: Partial<OnlinePresenceDoc>): number {
  const srv = Number(p.updatedAtMs || 0);
  const cli = Number(p.lastSeenMs || 0);
  if (Number.isFinite(srv) && srv > 0) return srv;
  return Number.isFinite(cli) && cli > 0 ? cli : 0;
}

export function isPresenceFresh(p: Partial<OnlinePresenceDoc>, nowMs: number = Date.now()): boolean {
  if (!p.online) return false;
  const seen = getPresenceSeenMs(p);
  if (seen <= 0) return true;
  const age = nowMs - seen;
  // Negative age indicates minor client clock skew — treat player as actively online.
  if (age < 0) return true;
  return age <= ONLINE_STALE_MS;
}

function parsePresenceDoc(id: string, raw: Record<string, unknown>): OnlinePresenceDoc {
  const ts = raw.updatedAt as { toMillis?: () => number } | undefined;
  const updatedAtMs = typeof ts?.toMillis === 'function' ? ts.toMillis() : undefined;
  const statusRaw = String(raw.status || 'lobby');
  const status: PresenceStatus =
    statusRaw === 'in_room' || statusRaw === 'racing' || statusRaw === 'driving'
      ? statusRaw
      : 'lobby';
  return {
    uid: String(raw.uid || id),
    displayName: clampName(String(raw.displayName || 'متسابق')),
    photoURL: clampPhotoUrl(typeof raw.photoURL === 'string' ? raw.photoURL : ''),
    carId: clampCarId(String(raw.carId || 'chevrolet_camaro_1le')),
    colorHex: clampColor(String(raw.colorHex || '#e61414')),
    status,
    roomCode: typeof raw.roomCode === 'string' && raw.roomCode ? normalizeRoomCode(raw.roomCode) : '',
    online: Boolean(raw.online),
    lastSeenMs: Number.isFinite(Number(raw.lastSeenMs)) ? Number(raw.lastSeenMs) : 0,
    updatedAtMs,
  };
}

function clampName(raw: string | null | undefined, fallback = 'متسابق'): string {
  const cleaned = (raw || '').trim().slice(0, 48);
  return cleaned.length > 0 ? cleaned : fallback;
}

function clampColor(hex: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : '#e61414';
}

function clampCarId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'chevrolet_camaro_1le';
}

function clampRim(raw: unknown): RimFinishType {
  if (raw === 'black' || raw === 'gold' || raw === 'silver') return raw;
  return 'silver';
}

function clampPhotoUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, 300);
}

function clampNumber(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clampIdList(raw: unknown, maxLen: number, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const out = raw
    .map((item) => String(item || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64))
    .filter(Boolean);
  const uniq = Array.from(new Set(out)).slice(0, maxLen);
  return uniq.length > 0 || fallback.length === 0 ? uniq : fallback;
}

function clampJsonStr(raw: unknown, maxLen: number, fallback = '{}'): string {
  const s = typeof raw === 'string' ? raw : fallback;
  return s.length <= maxLen ? s : fallback;
}

function makeRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function isValidPlayerIdStr(uid: string): boolean {
  return /^FR-[A-Z0-9]{6,10}$/.test(uid);
}

function parseRoomDoc(id: string, raw: Record<string, unknown>): RaceRoomDoc {
  const createdTs = raw.createdAt as { toMillis?: () => number } | undefined;
  const updatedTs = raw.updatedAt as { toMillis?: () => number } | undefined;
  const createdAtMs = typeof createdTs?.toMillis === 'function' ? createdTs.toMillis() : undefined;
  const updatedAtMs = typeof updatedTs?.toMillis === 'function' ? updatedTs.toMillis() : undefined;
  const statusRaw = String(raw.status || 'waiting');
  const status: RoomStatus =
    statusRaw === 'countdown' || statusRaw === 'racing' || statusRaw === 'finished'
      ? statusRaw
      : 'waiting';
  return {
    code: normalizeRoomCode(String(raw.code || id)),
    hostUid: String(raw.hostUid || ''),
    hostName: clampName(String(raw.hostName || 'المضيف')),
    trackId: clampCarId(String(raw.trackId || 'highway_race')),
    trackNameAr: String(raw.trackNameAr || 'سباق أونلاين').slice(0, 96),
    betEgp: Math.max(0, Math.round(Number(raw.betEgp || 0))),
    potEgp: Math.max(0, Math.round(Number(raw.potEgp || 0))),
    currencyType: raw.currencyType === 'egp' ? 'egp' : 'coins',
    maxPlayers: Math.max(2, Math.min(8, Math.round(Number(raw.maxPlayers || 4)))),
    playerCount: Math.max(0, Math.min(8, Math.round(Number(raw.playerCount || 0)))),
    status,
    startAtMs: Math.max(0, Number(raw.startAtMs || 0)),
    winnerUid: String(raw.winnerUid || ''),
    winnerName: String(raw.winnerName || '').slice(0, 48),
    createdAtMs,
    updatedAtMs,
  };
}

function parseRoomPlayerDoc(id: string, data: Partial<RoomPlayerDoc>): RoomPlayerDoc {
  return {
    uid: String(data.uid || id),
    name: clampName(data.name, 'متسابق'),
    carId: clampCarId(String(data.carId || 'chevrolet_camaro_1le')),
    colorHex: clampColor(String(data.colorHex || '#e61414')),
    rimFinish: clampRim(data.rimFinish),
    slotIndex: Number.isFinite(data.slotIndex)
      ? Math.max(0, Math.min(7, Math.round(Number(data.slotIndex))))
      : 0,
    ready: Boolean(data.ready),
    betPaid: Boolean(data.betPaid),
    payoutClaimed: Boolean(data.payoutClaimed),
    x: Number.isFinite(data.x) ? Number(data.x) : 0,
    y: Number.isFinite(data.y) ? Number(data.y) : 0,
    z: Number.isFinite(data.z) ? Number(data.z) : 0,
    heading: Number.isFinite(data.heading) ? Number(data.heading) : 0,
    speedKmh: Number.isFinite(data.speedKmh) ? Number(data.speedKmh) : 0,
    wpIndex: Number.isFinite(data.wpIndex) ? Number(data.wpIndex) : 0,
    finished: Boolean(data.finished),
    finishTimeMs: Number.isFinite(data.finishTimeMs) ? Number(data.finishTimeMs) : 0,
    lastSeenMs: Number.isFinite(data.lastSeenMs) ? Number(data.lastSeenMs) : 0,
  };
}

// Per-session compatibility hint only set when a legacy retry actually succeeds.
let useLegacyRoomSchema = false;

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

export function formatGoogleAuthErrorAr(err: unknown): {
  message: string;
  code: string;
  suggestNewTab: boolean;
  unauthorizedDomain?: string;
  authSettingsUrl?: string;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/popup-blocked':
      return {
        code,
        suggestNewTab: true,
        message: 'المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة أو افتح اللعبة في تبويب مستقل.',
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        suggestNewTab: false,
        message: 'تم إغلاق نافذة Google قبل إتمام الدخول. اضغط مرة أخرى واختر حسابك.',
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        suggestNewTab: false,
        message: 'يوجد طلب تسجيل دخول قيد الفتح بالفعل، انتظر لحظة ثم اضغط مرة واحدة.',
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        suggestNewTab: false,
        unauthorizedDomain: host,
        message: 'دخول Google يعمل مباشرة من رابط اللعبة الرسمي، أما على GitHub Pages فيحتاج ربط مشروع Firebase الخاص بك. يمكنك الدخول الآن باسمك للعب فوراً.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        suggestNewTab: false,
        message: 'دخول Google غير مفعّل لهذا الرابط حالياً. يمكنك الدخول الآن باسمك للعب فوراً.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        suggestNewTab: false,
        message: 'تعذر الاتصال بخدمة Google. تحقق من الإنترنت وأعد المحاولة.',
      };
    case 'auth/web-storage-unsupported':
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code,
        suggestNewTab: true,
        message: 'هذه النافذة المدمجة تقيد تخزين تسجيل الدخول. افتح اللعبة في تبويب جديد أو في متصفح Chrome.',
      };
    case 'auth/internal-error':
      return {
        code,
        suggestNewTab: true,
        message: 'حدث خطأ داخلي من نافذة Google داخل المعاينة. جرّب فتح اللعبة في تبويب مستقل ثم سجّل الدخول.',
      };
    default:
      return {
        code: code || 'unknown',
        suggestNewTab: true,
        message: code
          ? `تعذر تسجيل الدخول بحساب Google (${code}). جرّب فتح اللعبة في تبويب جديد أو أعد المحاولة.`
          : 'تعذر تسجيل الدخول بحساب Google. حاول مرة أخرى.',
      };
  }
}

function isEmbeddedFrame(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export async function consumeGoogleRedirectResult(): Promise<User | null> {
  await authPersistenceReady;
  try {
    const res = await getRedirectResult(auth, browserPopupRedirectResolver);
    return res?.user ?? null;
  } catch (err) {
    // Re-throw real auth errors (e.g. unauthorized-domain) while ignoring benign empty states
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code && code !== 'auth/no-current-user') {
      throw err;
    }
    return null;
  }
}

export async function signInWithGooglePlayer(): Promise<User | 'redirect'> {
  await authPersistenceReady;
  try {
    const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    return cred.user;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    // On standalone mobile/desktop tabs where popups are blocked, seamlessly fall back to redirect
    if (
      !isEmbeddedFrame() &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
      return 'redirect';
    }
    throw err;
  }
}

export async function signOutPlayer(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (uid) {
    await setOfflinePresence(uid).catch(() => {});
  }
  await signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  localSave: CloudSavePayload
): Promise<{ profile: PlayerProfile; isNewAccount: boolean }> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = clampName(user.displayName, user.email?.split('@')[0] || 'متسابق');

  const cleanLocal: CloudSavePayload = {
    moneyEgp: Math.round(clampNumber(localSave.moneyEgp, 0, 1_000_000_000_000)),
    selectedCarId: clampCarId(localSave.selectedCarId),
    selectedColor: clampColor(localSave.selectedColor),
    selectedRim: clampRim(localSave.selectedRim),
    ownedCarIds: clampIdList(localSave.ownedCarIds, 40, ['chevrolet_camaro_1le']),
    completedMissionIds: clampIdList(localSave.completedMissionIds, 40, []),
    equippedUpgradesJson: clampJsonStr(localSave.equippedUpgradesJson, 4000, '{}'),
    ownedUpgradesJson: clampJsonStr(localSave.ownedUpgradesJson, 4000, '{}'),
    bestRaceTimesJson: clampJsonStr(localSave.bestRaceTimesJson, 2000, '{}'),
    xp: Math.round(clampNumber(localSave.xp, 0, 10_000_000)),
    driftBest: Math.round(clampNumber(localSave.driftBest, 0, 10_000_000)),
    radarBestKmh: Math.round(clampNumber(localSave.radarBestKmh, 0, 1000)),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      const hasNewSchema =
        Array.isArray(d.ownedCarIds) &&
        typeof d.equippedUpgradesJson === 'string' &&
        typeof d.ownedUpgradesJson === 'string' &&
        typeof d.selectedRim === 'string';

      const merged: PlayerProfile = {
        displayName: String(d.displayName || displayName).slice(0, 48),
        moneyEgp: Math.round(clampNumber(Number(d.moneyEgp ?? cleanLocal.moneyEgp), 0, 1_000_000_000_000)),
        wins: Math.round(clampNumber(Number(d.wins ?? 0), 0, 1_000_000)),
        races: Math.round(clampNumber(Number(d.races ?? 0), 0, 1_000_000)),
        selectedCarId: clampCarId(String(d.selectedCarId || cleanLocal.selectedCarId)),
        selectedColor: clampColor(String(d.selectedColor || cleanLocal.selectedColor)),
        selectedRim: clampRim(d.selectedRim ?? cleanLocal.selectedRim),
        ownedCarIds: clampIdList(
          Array.isArray(d.ownedCarIds) ? d.ownedCarIds : cleanLocal.ownedCarIds,
          40,
          cleanLocal.ownedCarIds
        ),
        completedMissionIds: clampIdList(
          Array.isArray(d.completedMissionIds) ? d.completedMissionIds : cleanLocal.completedMissionIds,
          40,
          []
        ),
        equippedUpgradesJson: clampJsonStr(d.equippedUpgradesJson, 4000, cleanLocal.equippedUpgradesJson),
        ownedUpgradesJson: clampJsonStr(d.ownedUpgradesJson, 4000, cleanLocal.ownedUpgradesJson),
        bestRaceTimesJson: clampJsonStr(d.bestRaceTimesJson, 2000, cleanLocal.bestRaceTimesJson),
        xp: Math.round(clampNumber(Number(d.xp ?? cleanLocal.xp), 0, 10_000_000)),
        driftBest: Math.round(clampNumber(Number(d.driftBest ?? cleanLocal.driftBest), 0, 10_000_000)),
        radarBestKmh: Math.round(clampNumber(Number(d.radarBestKmh ?? cleanLocal.radarBestKmh), 0, 1000)),
      };

      if (!hasNewSchema) {
        // Seamlessly migrate older profile docs to the full cloud-save schema
        await updateDoc(ref, {
          ...merged,
          updatedAt: serverTimestamp(),
        });
      }
      return { profile: merged, isNewAccount: false };
    }

    const profile: PlayerProfile = {
      displayName,
      wins: 0,
      races: 0,
      ...cleanLocal,
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { profile, isNewAccount: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCloudSave(
  uid: string,
  displayName: string,
  save: CloudSavePayload
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampName(displayName),
      moneyEgp: Math.round(clampNumber(save.moneyEgp, 0, 1_000_000_000_000)),
      selectedCarId: clampCarId(save.selectedCarId),
      selectedColor: clampColor(save.selectedColor),
      selectedRim: clampRim(save.selectedRim),
      ownedCarIds: clampIdList(save.ownedCarIds, 40, ['chevrolet_camaro_1le']),
      completedMissionIds: clampIdList(save.completedMissionIds, 40, []),
      equippedUpgradesJson: clampJsonStr(save.equippedUpgradesJson, 4000, '{}'),
      ownedUpgradesJson: clampJsonStr(save.ownedUpgradesJson, 4000, '{}'),
      bestRaceTimesJson: clampJsonStr(save.bestRaceTimesJson, 2000, '{}'),
      xp: Math.round(clampNumber(save.xp, 0, 10_000_000)),
      driftBest: Math.round(clampNumber(save.driftBest, 0, 10_000_000)),
      radarBestKmh: Math.round(clampNumber(save.radarBestKmh, 0, 1000)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function publishOnlinePresence(opts: {
  uid: string;
  displayName: string;
  photoURL?: string | null;
  carId: string;
  colorHex: string;
  status: PresenceStatus;
  roomCode?: string;
}): Promise<{ ok: boolean; error?: unknown }> {
  try {
    await setDoc(doc(db, 'presence', opts.uid), {
      uid: opts.uid,
      displayName: clampName(opts.displayName),
      photoURL: clampPhotoUrl(opts.photoURL),
      carId: clampCarId(opts.carId),
      colorHex: clampColor(opts.colorHex),
      status: opts.status,
      roomCode: opts.roomCode ? normalizeRoomCode(opts.roomCode) : '',
      online: true,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

export async function setOfflinePresence(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'presence', uid));
  } catch {
    // Best-effort cleanup on unload/signout
  }
}

export async function fetchOnlinePlayersOnce(): Promise<OnlinePresenceDoc[]> {
  const path = 'presence';
  try {
    const q = query(collection(db, path), where('online', '==', true), limit(50));
    const snap = await getDocs(q);
    const now = Date.now();
    return snap.docs
      .map((d) => parsePresenceDoc(d.id, d.data() as Record<string, unknown>))
      .filter((p) => isPresenceFresh(p, now))
      .sort((a, b) => getPresenceSeenMs(b) - getPresenceSeenMs(a));
  } catch {
    return [];
  }
}

export function subscribeOnlinePlayers(
  onUpdate: (players: OnlinePresenceDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'presence';
  const q = query(collection(db, path), where('online', '==', true), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      // Never wipe the online list on a transient empty offline cache miss.
      if (snap.docs.length === 0 && snap.metadata.fromCache) {
        return;
      }
      const now = Date.now();
      const players = snap.docs
        .map((d) => parsePresenceDoc(d.id, d.data() as Record<string, unknown>))
        .filter((p) => isPresenceFresh(p, now))
        .sort((a, b) => getPresenceSeenMs(b) - getPresenceSeenMs(a));
      onUpdate(players);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged structurally
      }
    }
  );
}

export async function sendRaceInvite(opts: {
  fromUid: string;
  fromName: string;
  toUid: string;
  roomCode: string;
  trackNameAr: string;
  betEgp: number;
  currencyType?: BetCurrency;
}): Promise<void> {
  const code = normalizeRoomCode(opts.roomCode);
  if (code.length !== 6 || opts.fromUid === opts.toUid) return;
  const inviteId = `${opts.toUid}_${code}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `invites/${inviteId}`;
  const baseInvitePayload = {
    fromUid: opts.fromUid,
    fromName: clampName(opts.fromName),
    toUid: opts.toUid,
    roomCode: code,
    trackNameAr: opts.trackNameAr.trim().slice(0, 96) || 'تحدي أونلاين',
    betEgp: Math.round(clampNumber(opts.betEgp, 0, 5_000_000)),
    createdAt: serverTimestamp(),
  };
  const fullInvitePayload = {
    ...baseInvitePayload,
    currencyType: opts.currencyType === 'egp' ? 'egp' : 'coins',
  };
  try {
    if (useLegacyRoomSchema) {
      await setDoc(doc(db, 'invites', inviteId), baseInvitePayload);
    } else {
      try {
        await setDoc(doc(db, 'invites', inviteId), fullInvitePayload);
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          await setDoc(doc(db, 'invites', inviteId), baseInvitePayload);
          useLegacyRoomSchema = true;
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeIncomingInvites(
  uid: string,
  onUpdate: (invites: RaceInviteDoc[]) => void
): Unsubscribe {
  const path = 'invites';
  const q = query(collection(db, path), where('toUid', '==', uid), limit(6));
  return onSnapshot(
    q,
    (snap) => {
      const list: RaceInviteDoc[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          fromUid: String(data.fromUid || ''),
          fromName: String(data.fromName || 'صديق'),
          toUid: String(data.toUid || uid),
          roomCode: String(data.roomCode || ''),
          trackNameAr: String(data.trackNameAr || 'سباق أونلاين'),
          betEgp: Math.max(0, Math.round(Number(data.betEgp || 0))),
          currencyType: data.currencyType === 'egp' ? 'egp' : 'coins',
        };
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged structurally
      }
    }
  );
}

export async function dismissRaceInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'invites', inviteId));
  } catch {
    // Ignore if already deleted
  }
}

export async function createBettingRoom(opts: {
  uid: string;
  playerName: string;
  trackId: string;
  trackNameAr: string;
  betEgp: number;
  currencyType?: BetCurrency;
  maxPlayers: number;
  carId: string;
  colorHex: string;
  rimFinish?: RimFinishType;
}): Promise<{ room: RaceRoomDoc; newMoneyEgp: number; newEgyptianPoundBalance: number }> {
  if (!isValidPlayerIdStr(opts.uid)) {
    throw new Error('INVALID_PLAYER_ID');
  }
  const betEgp = Math.round(clampNumber(opts.betEgp, 0, 5_000_000));
  const currencyType: BetCurrency = opts.currencyType === 'egp' ? 'egp' : 'coins';
  const maxPlayers = Math.round(clampNumber(opts.maxPlayers, 2, 8));
  const hostName = clampName(opts.playerName);
  const trackId = clampCarId(opts.trackId);
  const trackNameAr = opts.trackNameAr.trim().slice(0, 96) || 'سباق أونلاين';
  const carId = clampCarId(opts.carId);
  const colorHex = clampColor(opts.colorHex);
  const rimFinish = clampRim(opts.rimFinish);
  const nowMs = Date.now();

  let forceLegacyThisCall = useLegacyRoomSchema && currencyType === 'coins';
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = makeRoomCode();
    const roomRef = doc(db, 'rooms', code);
    const playerRef = doc(db, 'rooms', code, 'players', opts.uid);
    const accountRef = doc(db, 'playerAccounts', opts.uid);

    try {
      let newMoneyEgp = 0;
      let newEgyptianPoundBalance = 0;
      await runTransaction(db, async (tx) => {
        const accountSnap = await tx.get(accountRef);
        if (!accountSnap.exists()) {
          throw new Error('WALLET_MISSING');
        }
        const accountData = accountSnap.data();
        if (accountData.banned) {
          throw new Error('ACCOUNT_BANNED');
        }
        const existingRoom = await tx.get(roomRef);
        if (existingRoom.exists()) {
          throw new Error('ROOM_COLLISION');
        }
        const curMoney = Math.max(0, Math.round(Number(accountData.moneyEgp ?? 0)));
        const curEgyptianPoundBalance = Math.max(0, Math.round(Number(accountData.egyptianPoundBalance ?? 0)));
        if ((currencyType === 'coins' ? curMoney : curEgyptianPoundBalance) < betEgp) {
          throw new Error('INSUFFICIENT_FUNDS');
        }
        newMoneyEgp = currencyType === 'coins' ? curMoney - betEgp : curMoney;
        newEgyptianPoundBalance = currencyType === 'egp' ? curEgyptianPoundBalance - betEgp : curEgyptianPoundBalance;

        const accountPatch: Record<string, unknown> = {
          moneyEgp: newMoneyEgp,
          selectedCarId: carId,
          lastSeenMs: nowMs,
          updatedAt: serverTimestamp(),
        };
        if (!forceLegacyThisCall) {
          accountPatch.egyptianPoundBalance = newEgyptianPoundBalance;
        }
        tx.update(accountRef, accountPatch);

        const roomPayload: Record<string, unknown> = {
          code,
          hostUid: opts.uid,
          hostName,
          trackId,
          trackNameAr,
          betEgp,
          potEgp: betEgp,
          maxPlayers,
          playerCount: 1,
          status: 'waiting',
          startAtMs: 0,
          winnerUid: '',
          winnerName: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (!forceLegacyThisCall) {
          roomPayload.currencyType = currencyType;
        }
        tx.set(roomRef, roomPayload);
        const playerPayload: Record<string, unknown> = {
          uid: opts.uid,
          name: hostName,
          carId,
          colorHex,
          slotIndex: 0,
          ready: true,
          betPaid: true,
          payoutClaimed: false,
          x: 0,
          y: 0,
          z: 0,
          heading: 0,
          speedKmh: 0,
          wpIndex: 0,
          finished: false,
          finishTimeMs: 0,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (!forceLegacyThisCall) {
          playerPayload.rimFinish = rimFinish;
          playerPayload.lastSeenMs = nowMs;
        }
        tx.set(playerRef, playerPayload);
      });

      if (forceLegacyThisCall) {
        useLegacyRoomSchema = true;
      }

      return {
        room: {
          code,
          hostUid: opts.uid,
          hostName,
          trackId,
          trackNameAr,
          betEgp,
          potEgp: betEgp,
          currencyType,
          maxPlayers,
          playerCount: 1,
          status: 'waiting',
          startAtMs: 0,
          winnerUid: '',
          winnerName: '',
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        },
        newMoneyEgp,
        newEgyptianPoundBalance,
      };
    } catch (error) {
      if (isPermissionDeniedError(error) && !forceLegacyThisCall && currencyType === 'coins') {
        forceLegacyThisCall = true;
        continue;
      }
      if (error instanceof Error && error.message === 'ROOM_COLLISION' && attempt < 3) {
        continue;
      }
      if (error instanceof Error && ['WALLET_MISSING', 'ACCOUNT_BANNED', 'ROOM_COLLISION', 'INSUFFICIENT_FUNDS'].includes(error.message)) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
    }
  }
  throw new Error('ROOM_COLLISION');
}

export async function joinBettingRoom(opts: {
  code: string;
  uid: string;
  playerName: string;
  carId: string;
  colorHex: string;
  rimFinish?: RimFinishType;
}): Promise<{ room: RaceRoomDoc; slotIndex: number; newMoneyEgp: number; newEgyptianPoundBalance: number }> {
  if (!isValidPlayerIdStr(opts.uid)) {
    throw new Error('INVALID_PLAYER_ID');
  }
  const code = normalizeRoomCode(opts.code);
  if (code.length !== 6) {
    throw new Error('INVALID_CODE');
  }
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', opts.uid);
  const accountRef = doc(db, 'playerAccounts', opts.uid);
  const name = clampName(opts.playerName);
  const carId = clampCarId(opts.carId);
  const colorHex = clampColor(opts.colorHex);
  const rimFinish = clampRim(opts.rimFinish);
  const nowMs = Date.now();

  // Pick the lowest unoccupied starting-grid slot (0..7) before the transaction
  // so a previous player leaving never causes two racers to share the same slot.
  const usedSlots = new Set<number>();
  let otherPaidCount = 0;
  let readOtherPlayersOk = false;
  try {
    const existingPlayersSnap = await getDocs(
      query(collection(db, 'rooms', code, 'players'), where('betPaid', '==', true), limit(8))
    );
    readOtherPlayersOk = true;
    for (const d of existingPlayersSnap.docs) {
      const pd = d.data() as Partial<RoomPlayerDoc>;
      if (d.id !== opts.uid) {
        otherPaidCount++;
        if (typeof pd.slotIndex === 'number' && Number.isFinite(pd.slotIndex)) {
          usedSlots.add(Math.max(0, Math.min(7, Math.round(pd.slotIndex))));
        }
      }
    }
  } catch {
    // Non-fatal; fallback calculation below still guards slot bounds
  }
  let preferredSlot = 0;
  for (let s = 0; s <= 7; s++) {
    if (!usedSlots.has(s)) {
      preferredSlot = s;
      break;
    }
  }

  const executeJoin = async (legacyMode: boolean) => {
    let slotIndex = preferredSlot;
    let newMoneyEgp = 0;
    let newEgyptianPoundBalance = 0;
    let outRoom!: RaceRoomDoc;

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error('ROOM_NOT_FOUND');
      }
      const r = parseRoomDoc(code, roomSnap.data() as Record<string, unknown>);
      const playerSnap = await tx.get(playerRef);
      const accountSnap = await tx.get(accountRef);
      if (!accountSnap.exists()) {
        throw new Error('WALLET_MISSING');
      }
      const accountData = accountSnap.data();
      if (accountData.banned) {
        throw new Error('ACCOUNT_BANNED');
      }
      const curMoney = Math.max(0, Math.round(Number(accountData.moneyEgp ?? 0)));
      const curEgyptianPoundBalance = Math.max(0, Math.round(Number(accountData.egyptianPoundBalance ?? 0)));
      const currencyType: BetCurrency = r.currencyType === 'egp' ? 'egp' : 'coins';
      const currentSelectedBalance = currencyType === 'coins' ? curMoney : curEgyptianPoundBalance;

      // Seamless rejoin if player is already inside this room (even during countdown/racing!)
      if (playerSnap.exists()) {
        const pd = parseRoomPlayerDoc(opts.uid, playerSnap.data() as Partial<RoomPlayerDoc>);
        slotIndex = pd.slotIndex;
        newMoneyEgp = curMoney;
        newEgyptianPoundBalance = curEgyptianPoundBalance;
        outRoom = r;
        const refreshPatch: Record<string, unknown> = {
          name,
          carId,
          colorHex,
          updatedAt: serverTimestamp(),
        };
        if (!legacyMode) {
          refreshPatch.rimFinish = rimFinish;
          refreshPatch.lastSeenMs = nowMs;
        }
        tx.update(playerRef, refreshPatch);
        return;
      }

      if (r.status !== 'waiting') {
        throw new Error('ROOM_STARTED');
      }
      // Heal drifted playerCount safely when we have an accurate read of active players.
      const curCount = readOtherPlayersOk
        ? otherPaidCount
        : Math.max(0, Math.round(Number(r.playerCount || 0)));
      if (curCount >= r.maxPlayers) {
        throw new Error('ROOM_FULL');
      }
      const bet = Math.max(0, Math.round(Number(r.betEgp || 0)));
      if (currentSelectedBalance < bet) {
        throw new Error('INSUFFICIENT_FUNDS');
      }
      if (legacyMode && currencyType === 'egp') {
        throw new Error('LEGACY_EGP_UNSUPPORTED');
      }
      const nextCount = Math.min(8, curCount + 1);
      const nextPot = bet * nextCount;
      slotIndex = usedSlots.has(preferredSlot) ? Math.min(7, curCount) : preferredSlot;
      newMoneyEgp = currencyType === 'coins' ? curMoney - bet : curMoney;
      newEgyptianPoundBalance = currencyType === 'egp' ? curEgyptianPoundBalance - bet : curEgyptianPoundBalance;

      const accountPatch: Record<string, unknown> = {
        moneyEgp: newMoneyEgp,
        selectedCarId: carId,
        lastSeenMs: nowMs,
        updatedAt: serverTimestamp(),
      };
      if (!legacyMode) {
        accountPatch.egyptianPoundBalance = newEgyptianPoundBalance;
      }
      tx.update(accountRef, accountPatch);
      tx.update(roomRef, {
        playerCount: nextCount,
        potEgp: nextPot,
        updatedAt: serverTimestamp(),
      });
      const playerPayload: Record<string, unknown> = {
        uid: opts.uid,
        name,
        carId,
        colorHex,
        slotIndex,
        ready: false,
        betPaid: true,
        payoutClaimed: false,
        x: 0,
        y: 0,
        z: 0,
        heading: 0,
        speedKmh: 0,
        wpIndex: 0,
        finished: false,
        finishTimeMs: 0,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!legacyMode) {
        playerPayload.rimFinish = rimFinish;
        playerPayload.lastSeenMs = nowMs;
      }
      tx.set(playerRef, playerPayload);

      outRoom = { ...r, playerCount: nextCount, potEgp: nextPot, updatedAtMs: nowMs };
    });

    if (legacyMode) {
      useLegacyRoomSchema = true;
    }
    return { room: outRoom, slotIndex, newMoneyEgp, newEgyptianPoundBalance };
  };

  try {
    if (useLegacyRoomSchema) {
      try {
        return await executeJoin(true);
      } catch (legacyErr) {
        if (legacyErr instanceof Error && legacyErr.message === 'LEGACY_EGP_UNSUPPORTED') {
          return await executeJoin(false);
        }
        throw legacyErr;
      }
    }
    try {
      return await executeJoin(false);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        return await executeJoin(true);
      }
      throw err;
    }
  } catch (error) {
    if (
      error instanceof Error &&
      ['INVALID_PLAYER_ID', 'INVALID_CODE', 'ROOM_NOT_FOUND', 'ROOM_STARTED', 'ROOM_FULL', 'INSUFFICIENT_FUNDS', 'WALLET_MISSING', 'ACCOUNT_BANNED'].includes(error.message)
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
  }
}

export async function leaveBettingRoom(
  codeRaw: string,
  uid: string
): Promise<{
  refundedEgp: number;
  newMoneyEgp: number;
  newEgyptianPoundBalance: number;
  updatedAccount: boolean;
  stillInRoom: boolean;
}> {
  const code = normalizeRoomCode(codeRaw);
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', uid);
  const accountRef = doc(db, 'playerAccounts', uid);

  // Discover remaining players before transaction so we can atomically transfer host
  // if the leaving player is currently the host, and avoid leaving drifted ghost counts.
  let remainingPlayers: RoomPlayerDoc[] = [];
  let listedPlayersOk = false;
  try {
    const snap = await getDocs(
      query(collection(db, 'rooms', code, 'players'), where('betPaid', '==', true), limit(8))
    );
    listedPlayersOk = true;
    remainingPlayers = snap.docs
      .map((d) => parseRoomPlayerDoc(d.id, d.data() as Partial<RoomPlayerDoc>))
      .filter((p) => p.uid !== uid)
      .sort((a, b) => a.slotIndex - b.slotIndex || a.uid.localeCompare(b.uid));
  } catch {
    // Non-fatal fallback below
  }

  const executeLeave = async (legacyMode: boolean, transferHost: boolean) => {
    let refundedEgp = 0;
    let newMoneyEgp = 0;
    let newEgyptianPoundBalance = 0;
    let updatedAccount = false;
    let stillInRoom = false;

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const playerSnap = await tx.get(playerRef);
      const accountSnap = await tx.get(accountRef);
      const nextHostCandidate = remainingPlayers[0] || null;
      const nextHostSnap =
        transferHost && nextHostCandidate
          ? await tx.get(doc(db, 'rooms', code, 'players', nextHostCandidate.uid))
          : null;

      if (accountSnap.exists()) {
        const accountData = accountSnap.data();
        newMoneyEgp = Math.max(0, Math.round(Number(accountData.moneyEgp ?? 0)));
        newEgyptianPoundBalance = Math.max(0, Math.round(Number(accountData.egyptianPoundBalance ?? 0)));
        updatedAccount = true;
      }

      if (!roomSnap.exists() || !playerSnap.exists()) return;
      const r = parseRoomDoc(code, roomSnap.data() as Record<string, unknown>);
      if (r.status !== 'waiting') {
        stillInRoom = r.status === 'countdown' || r.status === 'racing';
        return;
      }

      const pd = playerSnap.data() as Partial<RoomPlayerDoc>;
      const bet = Math.max(0, Math.round(Number(r.betEgp || 0)));
      const refundAmount = pd.betPaid === true ? bet : 0;
      const currencyType: BetCurrency = r.currencyType === 'egp' ? 'egp' : 'coins';

      const curCount = Math.max(0, Math.round(Number(r.playerCount || 0)));
      const nextCount = listedPlayersOk
        ? remainingPlayers.length
        : Math.max(0, curCount - 1);
      const nextPot = bet * nextCount;

      refundedEgp = updatedAccount ? refundAmount : 0;
      if (updatedAccount && refundAmount > 0) {
        newMoneyEgp = currencyType === 'coins' ? newMoneyEgp + refundAmount : newMoneyEgp;
        newEgyptianPoundBalance =
          currencyType === 'egp' ? newEgyptianPoundBalance + refundAmount : newEgyptianPoundBalance;
        const accountPatch: Record<string, unknown> = {
          moneyEgp: newMoneyEgp,
          lastSeenMs: Date.now(),
          updatedAt: serverTimestamp(),
        };
        if (!legacyMode || currencyType === 'egp') {
          accountPatch.egyptianPoundBalance = newEgyptianPoundBalance;
        }
        tx.update(accountRef, accountPatch);
      }

      tx.delete(playerRef);

      if (nextCount === 0 && curCount <= 1) {
        // Atomic delete INSIDE the transaction prevents deleting a room that someone else just joined!
        tx.delete(roomRef);
      } else if (
        transferHost &&
        nextCount >= 1 &&
        r.hostUid === uid &&
        nextHostCandidate &&
        nextHostSnap?.exists() &&
        !legacyMode
      ) {
        tx.update(roomRef, {
          hostUid: nextHostCandidate.uid,
          hostName: clampName(nextHostCandidate.name),
          playerCount: nextCount,
          potEgp: nextPot,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(roomRef, {
          playerCount: nextCount,
          potEgp: nextPot,
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (legacyMode) {
      useLegacyRoomSchema = true;
    }
    return { refundedEgp, newMoneyEgp, newEgyptianPoundBalance, updatedAccount, stillInRoom };
  };

  try {
    if (useLegacyRoomSchema) {
      return await executeLeave(true, false);
    }
    try {
      return await executeLeave(false, true);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        try {
          return await executeLeave(false, false);
        } catch (err2) {
          if (isPermissionDeniedError(err2)) {
            return await executeLeave(true, false);
          }
          throw err2;
        }
      }
      throw err;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${code}/players/${uid}`);
  }
}

export async function updateRoomPlayerPreRace(
  code: string,
  uid: string,
  opts: { ready: boolean; carId: string; colorHex: string; name: string; rimFinish?: RimFinishType }
): Promise<void> {
  const path = `rooms/${code}/players/${uid}`;
  const ref = doc(db, 'rooms', code, 'players', uid);
  const basePatch = {
    ready: opts.ready,
    carId: clampCarId(opts.carId),
    colorHex: clampColor(opts.colorHex),
    name: clampName(opts.name),
    updatedAt: serverTimestamp(),
  };
  try {
    if (useLegacyRoomSchema) {
      await updateDoc(ref, basePatch);
      return;
    }
    try {
      await updateDoc(ref, {
        ...basePatch,
        rimFinish: clampRim(opts.rimFinish),
        lastSeenMs: Date.now(),
      });
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        await updateDoc(ref, basePatch);
      } else {
        throw err;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function touchRoomPlayerHeartbeat(code: string, uid: string): Promise<void> {
  if (!code || !uid) return;
  try {
    await updateDoc(doc(db, 'rooms', code, 'players', uid), {
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort heartbeat; never disrupt active room state
  }
}

export async function updateWaitingRoomSettings(
  codeRaw: string,
  opts: { trackId: string; trackNameAr: string; maxPlayers: number }
): Promise<void> {
  const code = normalizeRoomCode(codeRaw);
  const roomRef = doc(db, 'rooms', code);
  const path = `rooms/${code}`;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) throw new Error('ROOM_NOT_FOUND');
      const r = parseRoomDoc(code, snap.data() as Record<string, unknown>);
      if (r.status !== 'waiting') throw new Error('ROOM_STARTED');
      const clampedMax = Math.max(Math.max(2, r.playerCount), Math.min(8, Math.round(opts.maxPlayers)));
      tx.update(roomRef, {
        trackId: clampCarId(opts.trackId),
        trackNameAr: opts.trackNameAr.trim().slice(0, 96) || r.trackNameAr,
        maxPlayers: clampedMax,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && ['ROOM_NOT_FOUND', 'ROOM_STARTED'].includes(error.message)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelRoomCountdown(codeRaw: string): Promise<void> {
  const code = normalizeRoomCode(codeRaw);
  const roomRef = doc(db, 'rooms', code);
  const path = `rooms/${code}`;
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) throw new Error('ROOM_NOT_FOUND');
      const r = parseRoomDoc(code, snap.data() as Record<string, unknown>);
      if (r.status !== 'countdown') return;
      tx.update(roomRef, {
        status: 'waiting',
        startAtMs: 0,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ROOM_NOT_FOUND') {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resyncWaitingRoomCount(codeRaw: string): Promise<number | null> {
  const code = normalizeRoomCode(codeRaw);
  try {
    const playersSnap = await getDocs(
      query(collection(db, 'rooms', code, 'players'), where('betPaid', '==', true), limit(8))
    );
    const actualCount = Math.max(0, Math.min(8, playersSnap.docs.length));
    const roomRef = doc(db, 'rooms', code);
    let updated: number | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const r = parseRoomDoc(code, snap.data() as Record<string, unknown>);
      if (r.status !== 'waiting' || r.playerCount === actualCount) return;
      tx.update(roomRef, {
        playerCount: actualCount,
        potEgp: r.betEgp * actualCount,
        updatedAt: serverTimestamp(),
      });
      updated = actualCount;
    });
    return updated;
  } catch {
    return null;
  }
}

export async function startRoomCountdown(codeRaw: string): Promise<number> {
  const code = normalizeRoomCode(codeRaw);
  const startAtMs = Date.now() + 4200;
  const roomRef = doc(db, 'rooms', code);
  const path = `rooms/${code}`;
  // Pre-sync playerCount if drifted so 2 real players are never blocked from starting!
  let realPlayerCount: number | null = null;
  try {
    const ps = await getDocs(
      query(collection(db, 'rooms', code, 'players'), where('betPaid', '==', true), limit(8))
    );
    realPlayerCount = ps.docs.length;
  } catch {
    // Non-fatal
  }
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new Error('ROOM_NOT_FOUND');
      }
      const r = parseRoomDoc(code, snap.data() as Record<string, unknown>);
      if (r.status !== 'waiting') {
        throw new Error('ROOM_STARTED');
      }
      const effectiveCount = Math.max(r.playerCount, realPlayerCount ?? 0);
      if (effectiveCount < 2 || (realPlayerCount !== null && realPlayerCount < 2)) {
        throw new Error('ROOM_NOT_ENOUGH_PLAYERS');
      }
      if (r.playerCount < 2 && realPlayerCount !== null && realPlayerCount >= 2) {
        tx.update(roomRef, {
          playerCount: realPlayerCount,
          potEgp: r.betEgp * realPlayerCount,
          updatedAt: serverTimestamp(),
        });
        throw new Error('ROOM_SYNC_RETRY');
      }
      tx.update(roomRef, {
        status: 'countdown',
        startAtMs,
        updatedAt: serverTimestamp(),
      });
    });
    return startAtMs;
  } catch (error) {
    if (error instanceof Error && error.message === 'ROOM_SYNC_RETRY') {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) throw new Error('ROOM_NOT_FOUND');
        const r = parseRoomDoc(code, snap.data() as Record<string, unknown>);
        if (r.status !== 'waiting') throw new Error('ROOM_STARTED');
        if (r.playerCount < 2) throw new Error('ROOM_NOT_ENOUGH_PLAYERS');
        tx.update(roomRef, {
          status: 'countdown',
          startAtMs,
          updatedAt: serverTimestamp(),
        });
      });
      return startAtMs;
    }
    if (
      error instanceof Error &&
      ['ROOM_NOT_FOUND', 'ROOM_STARTED', 'ROOM_NOT_ENOUGH_PLAYERS'].includes(error.message)
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markRoomRacing(code: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const r = snap.data() as RaceRoomDoc;
      if (r.status !== 'countdown') return;
      tx.update(roomRef, {
        status: 'racing',
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Another participant may have already transitioned countdown -> racing
  }
}

export async function pushLocalRaceTelemetry(
  code: string,
  uid: string,
  t: { x: number; y: number; z: number; heading: number; speedKmh: number; wpIndex: number }
): Promise<void> {
  if (!code || !uid) return;
  try {
    const safeX = Number.isFinite(t.x) ? t.x : 0;
    const safeY = Number.isFinite(t.y) ? t.y : 0;
    const safeZ = Number.isFinite(t.z) ? t.z : 0;
    const safeHeading = Number.isFinite(t.heading) ? t.heading : 0;
    const safeSpeed = Number.isFinite(t.speedKmh) ? t.speedKmh : 0;
    const safeWp = Number.isFinite(t.wpIndex) ? t.wpIndex : 0;
    const wireX = clampNumber(safeX * MULTIPLAYER_X_WIRE_SCALE, -20000, 20000);
    let wireY = clampNumber(safeY, -500, 5000);
    const wireZ = clampNumber(safeZ, -20000, 20000);
    // Avoid colliding with the (0, 0, 0) sentinel used for players who have not streamed yet.
    if (wireX === 0 && wireY === 0 && wireZ === 0) {
      wireY = 0.001;
    }
    const wireHeading = clampNumber(wrapTelemetryHeading(safeHeading), -20, 20);
    const wireWpIndex = Math.round(
      clampNumber((safeWp / TRACK_MAX_WP_INDEX) * 50, 0, 50)
    );
    await updateDoc(doc(db, 'rooms', code, 'players', uid), {
      x: wireX,
      y: wireY,
      z: wireZ,
      heading: wireHeading,
      speedKmh: clampNumber(safeSpeed, 0, 650),
      wpIndex: wireWpIndex,
      finished: false,
      finishTimeMs: 0,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const now = Date.now();
    if (now - lastTelemetryWarnMs > 8000) {
      lastTelemetryWarnMs = now;
      console.warn('[multiplayer] Failed to push race telemetry:', err);
    }
  }
}

export async function finishMultiplayerRaceAndClaim(
  code: string,
  uid: string,
  playerName: string,
  finishTimeMs: number
): Promise<{
  won: boolean;
  potEgp: number;
  winnerName: string;
  newMoneyEgp: number | null;
  newEgyptianPoundBalance: number | null;
}> {
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', uid);
  const accountRef = doc(db, 'playerAccounts', uid);

  try {
    let won = false;
    let potEgp = 0;
    let winnerName = '';
    let currencyType: BetCurrency = 'coins';
    let alreadyClaimed = false;
    let newMoneyEgp: number | null = null;
    let newEgyptianPoundBalance: number | null = null;

    // Transaction 1: Atomically lock terminal race winner (if first across the line)
    // and mark local player finished using only Action B telemetry fields.
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const playerSnap = await tx.get(playerRef);
      if (!roomSnap.exists() || !playerSnap.exists()) return;

      const r = roomSnap.data() as RaceRoomDoc;
      const p = playerSnap.data() as RoomPlayerDoc;

      potEgp = Math.max(0, Math.round(Number(r.potEgp || 0)));
      currencyType = r.currencyType === 'egp' ? 'egp' : 'coins';
      alreadyClaimed = Boolean(p.payoutClaimed);
      const clampedTime = Math.round(clampNumber(finishTimeMs, 1000, 3_600_000));

      if (r.status === 'racing' && !r.winnerUid) {
        won = true;
        winnerName = clampName(playerName);
        tx.update(roomRef, {
          status: 'finished',
          winnerUid: uid,
          winnerName,
          updatedAt: serverTimestamp(),
        });
      } else {
        winnerName = r.winnerName || 'الفائز';
        won = r.winnerUid === uid;
      }

      tx.update(playerRef, {
        x: p.x,
        y: p.y,
        z: p.z,
        heading: p.heading,
        speedKmh: p.speedKmh,
        wpIndex: p.wpIndex,
        finished: true,
        finishTimeMs: clampedTime,
        updatedAt: serverTimestamp(),
      });
    });

    // Transaction 2: Atomically claim payout ONCE by updating ONLY payoutClaimed
    // (matches Firestore Action C rule) together with the winner's account balance.
    if (won && !alreadyClaimed && potEgp >= 0) {
      const executeClaim = async (legacyMode: boolean) => {
        await runTransaction(db, async (tx) => {
          const roomSnap = await tx.get(roomRef);
          const playerSnap = await tx.get(playerRef);
          const accountSnap = await tx.get(accountRef);
          if (!roomSnap.exists() || !playerSnap.exists() || !accountSnap.exists()) return;

          const r = roomSnap.data() as RaceRoomDoc;
          const p = playerSnap.data() as RoomPlayerDoc;
          const acc = accountSnap.data();

          if (r.winnerUid !== uid || p.payoutClaimed) {
            newMoneyEgp = Math.max(0, Math.round(Number(acc.moneyEgp ?? 0)));
            newEgyptianPoundBalance = Math.max(0, Math.round(Number(acc.egyptianPoundBalance ?? 0)));
            return;
          }

          const curMoney = Math.max(0, Math.round(Number(acc.moneyEgp ?? 0)));
          const curEgyptianPoundBalance = Math.max(0, Math.round(Number(acc.egyptianPoundBalance ?? 0)));
          const claimCurrency: BetCurrency = r.currencyType === 'egp' ? 'egp' : 'coins';
          const claimPot = Math.max(0, Math.round(Number(r.potEgp || 0)));

          newMoneyEgp = claimCurrency === 'coins' ? curMoney + claimPot : curMoney;
          newEgyptianPoundBalance =
            claimCurrency === 'egp' ? curEgyptianPoundBalance + claimPot : curEgyptianPoundBalance;
          potEgp = claimPot;
          currencyType = claimCurrency;

          tx.update(playerRef, {
            payoutClaimed: true,
            updatedAt: serverTimestamp(),
          });
          const accountPatch: Record<string, unknown> = {
            moneyEgp: newMoneyEgp,
            lastSeenMs: Date.now(),
            updatedAt: serverTimestamp(),
          };
          if (!legacyMode || claimCurrency === 'egp') {
            accountPatch.egyptianPoundBalance = newEgyptianPoundBalance;
          }
          tx.update(accountRef, accountPatch);
        });
      };

      if (useLegacyRoomSchema) {
        await executeClaim(true);
      } else {
        try {
          await executeClaim(false);
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            await executeClaim(true);
            useLegacyRoomSchema = true;
          } else {
            throw err;
          }
        }
      }
    }

    return { won, potEgp, winnerName, newMoneyEgp, newEgyptianPoundBalance };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
  }
}

/** A waiting room nobody touched for this long is considered abandoned and hidden from the lobby list. */
export const STALE_WAITING_ROOM_MS = 60 * 60 * 1000;
/** A finished room older than this is swept even if some players never pressed "return to lobby". */
const STALE_FINISHED_ROOM_MS = 10 * 60 * 1000;

function roomTouchedMs(r: unknown): number {
  const raw = r as { updatedAt?: unknown; createdAt?: unknown; updatedAtMs?: unknown; createdAtMs?: unknown } | null;
  for (const v of [raw?.updatedAt, raw?.createdAt]) {
    const t = v as { toMillis?: () => number } | null | undefined;
    if (t && typeof t.toMillis === 'function') {
      const ms = t.toMillis();
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
  }
  if (typeof raw?.updatedAtMs === 'number' && raw.updatedAtMs > 0) return raw.updatedAtMs;
  if (typeof raw?.createdAtMs === 'number' && raw.createdAtMs > 0) return raw.createdAtMs;
  return 0;
}

/** True when a waiting room has had no activity for STALE_WAITING_ROOM_MS (guards against skewed client clocks). */
export function isStaleRoom(r: unknown): boolean {
  const ms = roomTouchedMs(r);
  if (ms <= 0) return false;
  const age = Date.now() - ms;
  if (age < 0) return false;
  return age > STALE_WAITING_ROOM_MS;
}

/**
 * Best-effort cleanup once a race is over. Each racer removes only their own player doc
 * (the winner only after the payout was claimed); the last one out deletes the room.
 * Rooms finished more than 10 minutes ago are swept completely. Never throws.
 */
export async function cleanupFinishedRoom(code: string, uid: string): Promise<void> {
  try {
    const roomRef = doc(db, 'rooms', code);
    const roomSnap = await getDoc(roomRef);
    if (!roomSnap.exists()) return;
    const room = roomSnap.data() as RaceRoomDoc;
    if (room.status !== 'finished') return;

    const playersCol = collection(db, 'rooms', code, 'players');
    const stale = roomTouchedMs(room) > 0 && Date.now() - roomTouchedMs(room) > STALE_FINISHED_ROOM_MS;

    const mine = doc(db, 'rooms', code, 'players', uid);
    const mineSnap = await getDoc(mine);
    if (mineSnap.exists()) {
      const p = mineSnap.data() as Partial<RoomPlayerDoc>;
      const waitingForPayout = room.winnerUid === uid && p.payoutClaimed !== true;
      if (!waitingForPayout) await deleteDoc(mine).catch(() => {});
    }

    const rest = await getDocs(query(playersCol, where('betPaid', '==', true), limit(12)));
    if (stale) {
      await Promise.all(rest.docs.filter((d) => d.id !== uid).map((d) => deleteDoc(d.ref).catch(() => {})));
    } else if (rest.docs.some((d) => d.id !== uid)) {
      return;
    }
    await deleteDoc(roomRef).catch(() => {});
  } catch {
    // best effort only
  }
}

export async function verifyRoomAndPlayerOnServer(
  codeRaw: string,
  uid: string
): Promise<{ room: RaceRoomDoc | null; player: RoomPlayerDoc | null; networkError: boolean }> {
  const code = normalizeRoomCode(codeRaw);
  if (code.length !== 6 || !isValidPlayerIdStr(uid)) {
    return { room: null, player: null, networkError: false };
  }
  try {
    const [roomSnap, playerSnap] = await Promise.all([
      getDocFromServer(doc(db, 'rooms', code)),
      getDocFromServer(doc(db, 'rooms', code, 'players', uid)),
    ]);
    const room = roomSnap.exists()
      ? parseRoomDoc(code, roomSnap.data() as Record<string, unknown>)
      : null;
    const player = playerSnap.exists()
      ? parseRoomPlayerDoc(uid, playerSnap.data() as Partial<RoomPlayerDoc>)
      : null;
    return { room, player, networkError: false };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return { room: null, player: null, networkError: false };
    }
    return { room: null, player: null, networkError: true };
  }
}

export async function fetchOpenRoomsOnce(): Promise<RaceRoomDoc[]> {
  const path = 'rooms';
  try {
    const q = query(collection(db, path), where('status', '==', 'waiting'), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => parseRoomDoc(d.id, d.data() as Record<string, unknown>))
      .filter((r) => r.playerCount > 0 && !isStaleRoom(r))
      .sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
  } catch {
    return [];
  }
}

export function subscribeOpenRooms(
  onUpdate: (rooms: RaceRoomDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'rooms';
  const q = query(collection(db, path), where('status', '==', 'waiting'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const rooms: RaceRoomDoc[] = snap.docs
        .map((d) => parseRoomDoc(d.id, d.data() as Record<string, unknown>))
        .filter((r) => r.playerCount > 0 && !isStaleRoom(r))
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
      onUpdate(rooms);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged structurally above
      }
    }
  );
}

export function subscribeRoom(
  codeRaw: string,
  onUpdate: (room: RaceRoomDoc | null, meta: { fromCache: boolean }) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const code = normalizeRoomCode(codeRaw);
  const path = `rooms/${code}`;
  return onSnapshot(
    doc(db, 'rooms', code),
    (snap) => {
      // Never treat a transient empty offline cache miss as the room being deleted!
      if (!snap.exists() && snap.metadata.fromCache) {
        return;
      }
      onUpdate(
        snap.exists() ? parseRoomDoc(code, snap.data() as Record<string, unknown>) : null,
        { fromCache: snap.metadata.fromCache }
      );
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged structurally above
      }
    }
  );
}

export function subscribeRoomPlayers(
  codeRaw: string,
  onUpdate: (players: RoomPlayerDoc[], meta: { fromCache: boolean }) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const code = normalizeRoomCode(codeRaw);
  const path = `rooms/${code}/players`;
  const q = query(collection(db, 'rooms', code, 'players'), where('betPaid', '==', true), limit(12));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.docs.length === 0 && snap.metadata.fromCache) {
        return;
      }
      const players = snap.docs
        .map((d) => parseRoomPlayerDoc(d.id, d.data() as Partial<RoomPlayerDoc>))
        .sort((a, b) => a.slotIndex - b.slotIndex || a.uid.localeCompare(b.uid));
      onUpdate(players, { fromCache: snap.metadata.fromCache });
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged structurally above
      }
    }
  );
}
