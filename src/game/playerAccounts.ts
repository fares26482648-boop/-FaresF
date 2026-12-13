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

export const ADMIN_EMAIL = 'km512028@gmail.com';
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerAccountDoc {
  playerId: string;
  displayName: string;
  moneyEgp: number;
  banned: boolean;
  banReason: string;
  adminMoneySeq: number;
  selectedCarId: string;
  ownedCarCount: number;
  xp: number;
  lastSeenMs: number;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export function isAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export function isValidPlayerIdFormat(raw: string): boolean {
  return /^FR-[A-Z0-9]{6,10}$/.test(raw);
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
  return cleaned || 'chevrolet_camaro_1le';
}

function clampNumber(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function parseAccountDoc(playerId: string, d: Record<string, unknown>): PlayerAccountDoc {
  const createdTs = d.createdAt as { toMillis?: () => number } | undefined;
  const updatedTs = d.updatedAt as { toMillis?: () => number } | undefined;
  return {
    playerId: String(d.playerId || playerId),
    displayName: String(d.displayName || 'متسابق').slice(0, 32),
    moneyEgp: Math.max(0, Math.round(Number(d.moneyEgp ?? 0))),
    banned: Boolean(d.banned),
    banReason: String(d.banReason || '').slice(0, 120),
    adminMoneySeq: Math.max(0, Math.round(Number(d.adminMoneySeq ?? 0))),
    selectedCarId: clampCarId(String(d.selectedCarId || 'chevrolet_camaro_1le')),
    ownedCarCount: Math.max(1, Math.min(40, Math.round(Number(d.ownedCarCount ?? 1)))),
    xp: Math.max(0, Math.round(Number(d.xp ?? 0))),
    lastSeenMs: Math.max(0, Math.round(Number(d.lastSeenMs ?? 0))),
    createdAtMs: typeof createdTs?.toMillis === 'function' ? createdTs.toMillis() : undefined,
    updatedAtMs: typeof updatedTs?.toMillis === 'function' ? updatedTs.toMillis() : undefined,
  };
}

export async function ensurePlayerAccountRegistered(opts: {
  playerId: string;
  displayName: string;
  moneyEgp: number;
  selectedCarId: string;
  ownedCarCount: number;
  xp: number;
  throwOnError?: boolean;
}): Promise<PlayerAccountDoc | null> {
  if (!isValidPlayerIdFormat(opts.playerId)) return null;
  const path = `playerAccounts/${opts.playerId}`;
  const ref = doc(db, 'playerAccounts', opts.playerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return parseAccountDoc(opts.playerId, snap.data());
    }
    const starterMoney = Math.round(clampNumber(opts.moneyEgp, 0, 150_000));
    const docData = {
      playerId: opts.playerId,
      displayName: clampName(opts.displayName),
      moneyEgp: starterMoney,
      banned: false,
      banReason: '',
      adminMoneySeq: 0,
      selectedCarId: clampCarId(opts.selectedCarId),
      ownedCarCount: Math.round(clampNumber(opts.ownedCarCount, 1, 40)),
      xp: Math.round(clampNumber(opts.xp, 0, 10_000_000)),
      lastSeenMs: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, docData);
    return {
      ...docData,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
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
  const ref = doc(db, 'playerAccounts', playerId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseAccountDoc(playerId, snap.data()));
    },
    (err) => {
      console.warn('[PlayerAccount] Live sync error:', err);
    }
  );
}

export async function syncMyPlayerProgress(opts: {
  playerId: string;
  displayName: string;
  moneyEgp: number;
  selectedCarId: string;
  ownedCarCount: number;
  xp: number;
}): Promise<void> {
  if (!isValidPlayerIdFormat(opts.playerId)) return;
  const ref = doc(db, 'playerAccounts', opts.playerId);
  try {
    await updateDoc(ref, {
      displayName: clampName(opts.displayName),
      moneyEgp: Math.round(clampNumber(opts.moneyEgp, 0, 1_000_000_000)),
      selectedCarId: clampCarId(opts.selectedCarId),
      ownedCarCount: Math.round(clampNumber(opts.ownedCarCount, 1, 40)),
      xp: Math.round(clampNumber(opts.xp, 0, 10_000_000)),
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: player may be banned or offline; live listener enforces bans immediately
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

export async function adminUpdatePlayerMoney(
  player: PlayerAccountDoc,
  newMoneyEgp: number
): Promise<void> {
  const path = `playerAccounts/${player.playerId}`;
  const clamped = Math.round(clampNumber(newMoneyEgp, 0, 1_000_000_000));
  const nextSeq = Math.min(1_000_000, Math.round(player.adminMoneySeq || 0) + 1);
  try {
    await updateDoc(doc(db, 'playerAccounts', player.playerId), {
      moneyEgp: clamped,
      adminMoneySeq: nextSeq,
      updatedAt: serverTimestamp(),
    });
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

export async function adminDeletePlayerAccount(playerId: string): Promise<void> {
  const path = `playerAccounts/${playerId}`;
  try {
    await deleteDoc(doc(db, 'playerAccounts', playerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
