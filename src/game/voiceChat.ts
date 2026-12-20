/**
 * Room voice chat: WebRTC audio mesh, signalled through Firestore
 * (rooms/{code}/voice). Every room member listens (auto-answers); a member only
 * sends audio after pressing the mic button.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

type SignalKind = 'offer' | 'answer' | 'ice';

interface SignalDoc {
  from: string;
  to: string;
  kind: SignalKind;
  payload: string;
}

export interface VoiceState {
  micOn: boolean;
  muted: boolean;
  error: string;
  connected: number;
}

export class VoiceChat {
  private readonly roomCode: string;
  private readonly selfId: string;
  private readonly onState: (s: VoiceState) => void;
  private unsub: Unsubscribe | null = null;
  private stream: MediaStream | null = null;
  private peers: string[] = [];
  /** I offer to X (my mic -> X). */
  private outgoing = new Map<string, RTCPeerConnection>();
  /** X offered to me (X's mic -> me). */
  private incoming = new Map<string, RTCPeerConnection>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private state: VoiceState = { micOn: false, muted: false, error: '', connected: 0 };
  private disposed = false;

  constructor(roomCode: string, selfId: string, onState: (s: VoiceState) => void) {
    this.roomCode = roomCode;
    this.selfId = selfId;
    this.onState = onState;
    this.listen();
  }

  private emit(patch: Partial<VoiceState> = {}) {
    this.state = { ...this.state, ...patch };
    this.state.connected = [...this.incoming.values(), ...this.outgoing.values()].filter(
      (pc) => pc.connectionState === 'connected'
    ).length;
    this.onState({ ...this.state });
  }

  private signalsRef() {
    return collection(db, 'rooms', this.roomCode, 'voice');
  }

  private async send(to: string, kind: SignalKind, payload: unknown) {
    try {
      await addDoc(this.signalsRef(), {
        from: this.selfId,
        to,
        kind,
        payload: JSON.stringify(payload),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || 'unknown';
      this.emit({
        error:
          code === 'permission-denied'
            ? 'قاعدة البيانات رفضت إشارة الصوت: انشر قواعد Firebase الجديدة (permission-denied).'
            : `تعذر إرسال إشارة الصوت (${code}).`,
      });
    }
  }

  private listen() {
    const q = query(this.signalsRef(), where('to', '==', this.selfId));
    this.unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const data = change.doc.data() as SignalDoc;
          void deleteDoc(change.doc.ref).catch(() => undefined);
          void this.handleSignal(data);
        });
      },
      (err) => {
        const code = (err as { code?: string })?.code || 'unknown';
        this.emit({
          error:
            code === 'permission-denied'
              ? 'قاعدة البيانات رفضت قناة الصوت: انشر قواعد Firebase الجديدة (permission-denied).'
              : `تعذر الاتصال بقناة الصوت (${code}).`,
        });
      }
    );
  }

  private newPeer(onIce: (c: RTCIceCandidateInit) => void): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = (e) => {
      if (e.candidate) onIce(e.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => this.emit();
    return pc;
  }

  private async flushIce(key: string, pc: RTCPeerConnection) {
    const list = this.pendingIce.get(key) || [];
    this.pendingIce.delete(key);
    for (const c of list) await pc.addIceCandidate(c).catch(() => undefined);
  }

  private async handleSignal(sig: SignalDoc) {
    if (this.disposed) return;
    let body: { owner?: string; sdp?: RTCSessionDescriptionInit; cand?: RTCIceCandidateInit };
    try {
      body = JSON.parse(sig.payload);
    } catch {
      return;
    }
    const peerId = sig.from;

    if (sig.kind === 'offer' && body.sdp) {
      // Someone's mic -> me: listen-only connection.
      this.incoming.get(peerId)?.close();
      const pc = this.newPeer((cand) => void this.send(peerId, 'ice', { owner: peerId, cand }));
      this.incoming.set(peerId, pc);
      pc.ontrack = (e) => {
        let el = this.audioEls.get(peerId);
        if (!el) {
          el = document.createElement('audio');
          el.autoplay = true;
          el.setAttribute('playsinline', 'true');
          el.style.display = 'none';
          document.body.appendChild(el);
          this.audioEls.set(peerId, el);
        }
        el.srcObject = e.streams[0] || new MediaStream([e.track]);
        void el.play().catch(() => undefined);
      };
      await pc.setRemoteDescription(body.sdp);
      await this.flushIce(`in:${peerId}`, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.send(peerId, 'answer', { owner: peerId, sdp: pc.localDescription });
      this.emit();
      return;
    }

    if (sig.kind === 'answer' && body.sdp) {
      const pc = this.outgoing.get(peerId);
      if (!pc) return;
      await pc.setRemoteDescription(body.sdp).catch(() => undefined);
      await this.flushIce(`out:${peerId}`, pc);
      return;
    }

    if (sig.kind === 'ice' && body.cand) {
      // owner === me -> candidate for my outgoing connection to the sender; else incoming.
      const isOutgoing = body.owner === this.selfId;
      const pc = isOutgoing ? this.outgoing.get(peerId) : this.incoming.get(peerId);
      const key = `${isOutgoing ? 'out' : 'in'}:${peerId}`;
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(body.cand).catch(() => undefined);
      } else {
        const list = this.pendingIce.get(key) || [];
        list.push(body.cand);
        this.pendingIce.set(key, list);
      }
    }
  }

  private async offerTo(peerId: string) {
    if (!this.stream || this.outgoing.has(peerId) || peerId === this.selfId) return;
    const pc = this.newPeer((cand) => void this.send(peerId, 'ice', { owner: this.selfId, cand }));
    this.outgoing.set(peerId, pc);
    this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream as MediaStream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.send(peerId, 'offer', { owner: this.selfId, sdp: pc.localDescription });
  }

  /** Keep outgoing connections in sync with the current room roster. */
  public setPeers(ids: string[]) {
    this.peers = ids.filter((id) => id !== this.selfId);
    for (const [id, pc] of this.outgoing) {
      if (!this.peers.includes(id)) {
        pc.close();
        this.outgoing.delete(id);
      }
    }
    if (this.state.micOn) this.peers.forEach((id) => void this.offerTo(id));
  }

  /** First press: ask for the mic and start talking. Later presses: mute / unmute. */
  public async toggleMic() {
    if (!this.state.micOn) {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.emit({ error: 'المتصفح لا يدعم الميكروفون (يلزم اتصال آمن https).' });
        return;
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (err) {
        const name = (err as { name?: string })?.name || 'Error';
        this.emit({
          error:
            name === 'NotFoundError'
              ? 'لا يوجد ميكروفون في الجهاز.'
              : `تم رفض إذن الميكروفون (${name}). فعّله من إعدادات الموقع في المتصفح ثم أعد المحاولة.`,
        });
        return;
      }
      this.emit({ micOn: true, muted: false, error: '' });
      this.peers.forEach((id) => void this.offerTo(id));
      return;
    }
    const muted = !this.state.muted;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.emit({ muted });
  }

  public dispose() {
    this.disposed = true;
    this.unsub?.();
    this.stream?.getTracks().forEach((t) => t.stop());
    [...this.outgoing.values(), ...this.incoming.values()].forEach((pc) => pc.close());
    this.audioEls.forEach((el) => {
      el.srcObject = null;
      el.remove();
    });
    this.outgoing.clear();
    this.incoming.clear();
    this.audioEls.clear();
  }
}
