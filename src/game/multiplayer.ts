import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';

export interface PlayerProfile {
  displayName: string;
  moneyEgp: number;
  wins: number;
  races: number;
  selectedCarId: string;
  selectedColor: string;
}

export type RoomStatus = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface RaceRoomDoc {
  code: string;
  hostUid: string;
  hostName: string;
  trackId: string;
  trackNameAr: string;
  betEgp: number;
  potEgp: number;
  maxPlayers: number;
  playerCount: number;
  status: RoomStatus;
  startAtMs: number;
  winnerUid: string;
  winnerName: string;
}

export interface RoomPlayerDoc {
  uid: string;
  name: string;
  carId: string;
  colorHex: string;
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
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

function clampNumber(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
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

export async function signInWithGooglePlayer(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  localMoneyEgp: number,
  selectedCarId: string,
  selectedColor: string
): Promise<PlayerProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      return {
        displayName: String(d.displayName || clampName(user.displayName)),
        moneyEgp: Math.max(0, Math.round(Number(d.moneyEgp ?? localMoneyEgp))),
        wins: Math.max(0, Math.round(Number(d.wins ?? 0))),
        races: Math.max(0, Math.round(Number(d.races ?? 0))),
        selectedCarId: String(d.selectedCarId || clampCarId(selectedCarId)),
        selectedColor: String(d.selectedColor || clampColor(selectedColor)),
      };
    }
    const profile: PlayerProfile = {
      displayName: clampName(user.displayName, user.email?.split('@')[0] || 'متسابق'),
      moneyEgp: Math.round(clampNumber(localMoneyEgp, 0, 1_000_000_000)),
      wins: 0,
      races: 0,
      selectedCarId: clampCarId(selectedCarId),
      selectedColor: clampColor(selectedColor),
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncUserWallet(
  uid: string,
  moneyEgp: number,
  selectedCarId: string,
  selectedColor: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      moneyEgp: Math.round(clampNumber(moneyEgp, 0, 1_000_000_000)),
      selectedCarId: clampCarId(selectedCarId),
      selectedColor: clampColor(selectedColor),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createBettingRoom(opts: {
  uid: string;
  playerName: string;
  trackId: string;
  trackNameAr: string;
  betEgp: number;
  maxPlayers: number;
  carId: string;
  colorHex: string;
}): Promise<{ room: RaceRoomDoc; newMoneyEgp: number }> {
  const betEgp = Math.round(clampNumber(opts.betEgp, 0, 5_000_000));
  const maxPlayers = Math.round(clampNumber(opts.maxPlayers, 2, 4));
  const hostName = clampName(opts.playerName);
  const trackId = clampCarId(opts.trackId);
  const trackNameAr = opts.trackNameAr.trim().slice(0, 96) || 'سباق القاهرة';
  const carId = clampCarId(opts.carId);
  const colorHex = clampColor(opts.colorHex);

  const code = makeRoomCode();
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', opts.uid);
  const userRef = doc(db, 'users', opts.uid);

  try {
    let newMoneyEgp = 0;
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('WALLET_MISSING');
      }
      const existingRoom = await tx.get(roomRef);
      if (existingRoom.exists()) {
        throw new Error('ROOM_COLLISION');
      }
      const curMoney = Math.max(0, Math.round(Number(userSnap.data().moneyEgp ?? 0)));
      if (curMoney < betEgp) {
        throw new Error('INSUFFICIENT_FUNDS');
      }
      newMoneyEgp = curMoney - betEgp;

      tx.update(userRef, {
        moneyEgp: newMoneyEgp,
        selectedCarId: carId,
        selectedColor: colorHex,
        updatedAt: serverTimestamp(),
      });
      tx.set(roomRef, {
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
      });
      tx.set(playerRef, {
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
      });
    });

    return {
      room: {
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
      },
      newMoneyEgp,
    };
  } catch (error) {
    if (error instanceof Error && ['WALLET_MISSING', 'ROOM_COLLISION', 'INSUFFICIENT_FUNDS'].includes(error.message)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
  }
}

export async function joinBettingRoom(opts: {
  code: string;
  uid: string;
  playerName: string;
  carId: string;
  colorHex: string;
}): Promise<{ room: RaceRoomDoc; slotIndex: number; newMoneyEgp: number }> {
  const code = normalizeRoomCode(opts.code);
  if (code.length !== 6) {
    throw new Error('INVALID_CODE');
  }
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', opts.uid);
  const userRef = doc(db, 'users', opts.uid);
  const name = clampName(opts.playerName);
  const carId = clampCarId(opts.carId);
  const colorHex = clampColor(opts.colorHex);

  try {
    let slotIndex = 0;
    let newMoneyEgp = 0;
    let outRoom!: RaceRoomDoc;

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error('ROOM_NOT_FOUND');
      }
      const r = roomSnap.data() as RaceRoomDoc;
      if (r.status !== 'waiting') {
        throw new Error('ROOM_STARTED');
      }
      const playerSnap = await tx.get(playerRef);
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('WALLET_MISSING');
      }
      const curMoney = Math.max(0, Math.round(Number(userSnap.data().moneyEgp ?? 0)));

      if (playerSnap.exists()) {
        const pd = playerSnap.data() as RoomPlayerDoc;
        slotIndex = pd.slotIndex;
        newMoneyEgp = curMoney;
        outRoom = r;
        return;
      }
      if (r.playerCount >= r.maxPlayers) {
        throw new Error('ROOM_FULL');
      }
      const bet = Math.max(0, Math.round(Number(r.betEgp || 0)));
      if (curMoney < bet) {
        throw new Error('INSUFFICIENT_FUNDS');
      }
      const nextCount = r.playerCount + 1;
      const nextPot = bet * nextCount;
      slotIndex = Math.min(3, r.playerCount);
      newMoneyEgp = curMoney - bet;

      tx.update(userRef, {
        moneyEgp: newMoneyEgp,
        selectedCarId: carId,
        selectedColor: colorHex,
        updatedAt: serverTimestamp(),
      });
      tx.update(roomRef, {
        playerCount: nextCount,
        potEgp: nextPot,
        updatedAt: serverTimestamp(),
      });
      tx.set(playerRef, {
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
      });

      outRoom = { ...r, playerCount: nextCount, potEgp: nextPot };
    });

    return { room: outRoom, slotIndex, newMoneyEgp };
  } catch (error) {
    if (
      error instanceof Error &&
      ['INVALID_CODE', 'ROOM_NOT_FOUND', 'ROOM_STARTED', 'ROOM_FULL', 'INSUFFICIENT_FUNDS', 'WALLET_MISSING'].includes(error.message)
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
  }
}

export async function leaveBettingRoom(
  code: string,
  uid: string
): Promise<{ refundedEgp: number; newMoneyEgp: number }> {
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', uid);
  const userRef = doc(db, 'users', uid);

  try {
    let refundedEgp = 0;
    let newMoneyEgp = 0;
    let deleteEmptyHostRoom = false;

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const playerSnap = await tx.get(playerRef);
      const userSnap = await tx.get(userRef);

      if (!userSnap.exists()) return;
      const curMoney = Math.max(0, Math.round(Number(userSnap.data().moneyEgp ?? 0)));
      newMoneyEgp = curMoney;

      if (!roomSnap.exists() || !playerSnap.exists()) return;
      const r = roomSnap.data() as RaceRoomDoc;
      if (r.status !== 'waiting') return;

      const bet = Math.max(0, Math.round(Number(r.betEgp || 0)));
      const nextCount = Math.max(0, r.playerCount - 1);
      const nextPot = bet * nextCount;
      refundedEgp = bet;
      newMoneyEgp = curMoney + bet;

      tx.update(userRef, {
        moneyEgp: newMoneyEgp,
        updatedAt: serverTimestamp(),
      });
      tx.delete(playerRef);
      tx.update(roomRef, {
        playerCount: nextCount,
        potEgp: nextPot,
        updatedAt: serverTimestamp(),
      });
      if (nextCount === 0 && r.hostUid === uid) {
        deleteEmptyHostRoom = true;
      }
    });

    if (deleteEmptyHostRoom) {
      await deleteDoc(roomRef).catch(() => {});
    }

    return { refundedEgp, newMoneyEgp };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${code}/players/${uid}`);
  }
}

export async function updateRoomPlayerPreRace(
  code: string,
  uid: string,
  opts: { ready: boolean; carId: string; colorHex: string; name: string }
): Promise<void> {
  const path = `rooms/${code}/players/${uid}`;
  try {
    await updateDoc(doc(db, 'rooms', code, 'players', uid), {
      ready: opts.ready,
      carId: clampCarId(opts.carId),
      colorHex: clampColor(opts.colorHex),
      name: clampName(opts.name),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startRoomCountdown(code: string): Promise<number> {
  const startAtMs = Date.now() + 4200;
  const path = `rooms/${code}`;
  try {
    await updateDoc(doc(db, 'rooms', code), {
      status: 'countdown',
      startAtMs,
      updatedAt: serverTimestamp(),
    });
    return startAtMs;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markRoomRacing(code: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', code), {
      status: 'racing',
      updatedAt: serverTimestamp(),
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
  try {
    await updateDoc(doc(db, 'rooms', code, 'players', uid), {
      x: clampNumber(t.x, -20000, 20000),
      y: clampNumber(t.y, -500, 5000),
      z: clampNumber(t.z, -20000, 20000),
      heading: clampNumber(t.heading, -20, 20),
      speedKmh: clampNumber(t.speedKmh, 0, 650),
      wpIndex: Math.round(clampNumber(t.wpIndex, 0, 50)),
      finished: false,
      finishTimeMs: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient network drops during high-speed updates
  }
}

export async function finishMultiplayerRaceAndClaim(
  code: string,
  uid: string,
  playerName: string,
  finishTimeMs: number
): Promise<{ won: boolean; potEgp: number; winnerName: string; newMoneyEgp: number | null }> {
  const roomRef = doc(db, 'rooms', code);
  const playerRef = doc(db, 'rooms', code, 'players', uid);
  const userRef = doc(db, 'users', uid);

  try {
    let won = false;
    let potEgp = 0;
    let winnerName = '';
    let newMoneyEgp: number | null = null;

    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const playerSnap = await tx.get(playerRef);
      const userSnap = await tx.get(userRef);
      if (!roomSnap.exists() || !playerSnap.exists() || !userSnap.exists()) return;

      const r = roomSnap.data() as RaceRoomDoc;
      const p = playerSnap.data() as RoomPlayerDoc;
      const u = userSnap.data();

      potEgp = Math.max(0, Math.round(Number(r.potEgp || 0)));
      const clampedTime = Math.round(clampNumber(finishTimeMs, 1000, 3_600_000));
      const curMoney = Math.max(0, Math.round(Number(u.moneyEgp ?? 0)));
      const curRaces = Math.max(0, Math.round(Number(u.races ?? 0)));
      const curWins = Math.max(0, Math.round(Number(u.wins ?? 0)));

      if (r.status === 'racing' && !r.winnerUid) {
        won = true;
        winnerName = clampName(playerName);
        tx.update(roomRef, {
          status: 'finished',
          winnerUid: uid,
          winnerName,
          updatedAt: serverTimestamp(),
        });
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
      } else {
        winnerName = r.winnerName || 'الفائز';
        won = r.winnerUid === uid;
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
      }

      if (won && !p.payoutClaimed) {
        newMoneyEgp = curMoney + potEgp;
        tx.update(userRef, {
          moneyEgp: newMoneyEgp,
          wins: curWins + 1,
          races: curRaces + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        newMoneyEgp = curMoney;
        tx.update(userRef, {
          races: curRaces + 1,
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (won) {
      await updateDoc(playerRef, {
        payoutClaimed: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    return { won, potEgp, winnerName, newMoneyEgp };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${code}`);
  }
}

export function subscribeOpenRooms(
  onUpdate: (rooms: RaceRoomDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'rooms';
  const q = query(collection(db, path), where('status', '==', 'waiting'), limit(16));
  return onSnapshot(
    q,
    (snap) => {
      const rooms: RaceRoomDoc[] = snap.docs
        .map((d) => d.data() as RaceRoomDoc)
        .filter((r) => r.playerCount < r.maxPlayers);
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
  code: string,
  onUpdate: (room: RaceRoomDoc | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `rooms/${code}`;
  return onSnapshot(
    doc(db, 'rooms', code),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as RaceRoomDoc) : null);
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
  code: string,
  onUpdate: (players: RoomPlayerDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `rooms/${code}/players`;
  const q = query(collection(db, 'rooms', code, 'players'), limit(8));
  return onSnapshot(
    q,
    (snap) => {
      const players = snap.docs
        .map((d) => d.data() as RoomPlayerDoc)
        .sort((a, b) => a.slotIndex - b.slotIndex);
      onUpdate(players);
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
