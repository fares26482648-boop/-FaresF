/**
 * Room voice chat: WebRTC audio mesh, signalled through Firestore
 * (rooms/{code}/voice). Every room member listens (auto-answers); a member only
 * sends audio after pressing the mic button.
 */
import {
  addDoc,
  collection,
  deleteDoc,
  limit,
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

type Channel = 'a' | 'v' | 't';

export interface VoiceState {
  camOn: boolean;
  micOn: boolean;
  muted: boolean;
  error: string;
  connected: number;
}


/** Turn a getUserMedia failure into a precise Arabic instruction. */
async function explainMediaError(err: unknown, kind: 'mic' | 'cam'): Promise<string> {
  const name = (err as { name?: string })?.name || 'Error';
  const label = kind === 'mic' ? 'الميكروفون' : 'الكاميرا';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `لا يوجد ${kind === 'mic' ? 'ميكروفون' : 'كاميرا'} في الجهاز.`;
  if (name === 'NotReadableError' || name === 'AbortError')
    return `${label} مستخدمة في تطبيق آخر. أغلق التطبيقات الأخرى (مكالمة، كاميرا) ثم أعد المحاولة.`;
  if (name === 'SecurityError' || !window.isSecureContext)
    return `${label} تحتاج اتصالاً آمناً (https). افتح اللعبة من الرابط الأصلي.`;
  let state = '';
  try {
    const res = await navigator.permissions?.query({ name: (kind === 'mic' ? 'microphone' : 'camera') as PermissionName });
    state = res?.state || '';
  } catch {
    /* Permissions API not available */
  }
  if (window.top !== window.self)
    return `${label} ممنوعة لأن اللعبة مفتوحة داخل إطار. افتح رابط اللعبة مباشرة في متصفح Chrome.`;
  if (state === 'denied')
    return `${label} محظورة لهذا الموقع. اضغط على القفل 🔒 بجانب الرابط ← الأذونات ← ${label} ← سماح، ثم حدّث الصفحة. وتأكد أيضاً من إعدادات الهاتف ← التطبيقات ← المتصفح ← الأذونات.`;
  return `لم يظهر طلب الإذن لـ${label}. افتح اللعبة في متصفح Chrome نفسه (وليس داخل تطبيق مثل واتساب أو فيسبوك)، وفعّل إذن ${label} للمتصفح من إعدادات الهاتف ← التطبيقات ← Chrome ← الأذونات، ثم حدّث الصفحة.`;
}

export class VoiceChat {
  private readonly roomCode: string;
  private readonly selfId: string;
  private readonly onState: (s: VoiceState) => void;
  private readonly onVideos: (v: Record<string, MediaStream>) => void;
  private camStream: MediaStream | null = null;
  /** Open peer-to-peer data channels used for live race telemetry (no Firestore writes). */
  private dataChannels = new Map<string, RTCDataChannel>();
  private telemetryHandler: ((peerId: string, data: unknown) => void) | null = null;
  private remoteVideos: Record<string, MediaStream> = {};
  private unsub: Unsubscribe | null = null;
  private stream: MediaStream | null = null;
  private peers: string[] = [];
  /** I offer to X (my mic -> X). */
  private outgoing = new Map<string, RTCPeerConnection>();
  /** X offered to me (X's mic -> me). */
  private incoming = new Map<string, RTCPeerConnection>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private state: VoiceState = { camOn: false, micOn: false, muted: false, error: '', connected: 0 };
  private disposed = false;

  constructor(
    roomCode: string,
    selfId: string,
    onState: (s: VoiceState) => void,
    onVideos: (v: Record<string, MediaStream>) => void = () => undefined
  ) {
    this.roomCode = roomCode;
    this.selfId = selfId;
    this.onState = onState;
    this.onVideos = onVideos;
    this.listen();
  }

  private emit(patch: Partial<VoiceState> = {}) {
    this.state = { ...this.state, ...patch };
    this.state.connected = [...this.incoming.entries(), ...this.outgoing.entries()].filter(
      ([k, pc]) => !k.startsWith('t:') && pc.connectionState === 'connected'
    ).length;
    this.onState({ ...this.state });
  }

  private signalsRef() {
    return collection(db, 'rooms', this.roomCode, 'voice');
  }

  private async send(to: string, kind: SignalKind, payload: unknown) {
    const serialized = JSON.stringify(payload);
    if (serialized.length > 11800) {
      return;
    }
    try {
      await addDoc(this.signalsRef(), {
        from: this.selfId,
        to,
        kind,
        payload: serialized,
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
    const q = query(this.signalsRef(), where('to', '==', this.selfId), limit(30));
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

  private publishVideos() {
    const out = { ...this.remoteVideos };
    if (this.camStream) out.self = this.camStream;
    this.onVideos(out);
  }

  private dropRemoteVideo(peerId: string) {
    if (this.remoteVideos[peerId]) {
      delete this.remoteVideos[peerId];
      this.publishVideos();
    }
  }

  private async handleSignal(sig: SignalDoc) {
    if (this.disposed) return;
    let body: {
      owner?: string;
      ch?: Channel;
      off?: boolean;
      sdp?: RTCSessionDescriptionInit;
      cand?: RTCIceCandidateInit;
    };
    try {
      body = JSON.parse(sig.payload);
    } catch {
      return;
    }
    const peerId = sig.from;
    const ch: Channel = body.ch === 'v' ? 'v' : body.ch === 't' ? 't' : 'a';
    const key = (dir: 'in' | 'out') => `${dir}:${ch}:${peerId}`;

    try {
      if (body.off && ch === 'v') {
        this.incoming.get(`v:${peerId}`)?.close();
        this.incoming.delete(`v:${peerId}`);
        this.dropRemoteVideo(peerId);
        return;
      }

      if (sig.kind === 'offer' && body.sdp) {
        // Someone's mic / camera -> me: receive-only connection.
        const mapKey = `${ch}:${peerId}`;
        this.incoming.get(mapKey)?.close();
        const pc = this.newPeer((cand) => void this.send(peerId, 'ice', { owner: peerId, ch, cand }));
        this.incoming.set(mapKey, pc);
        if (ch === 't') {
          pc.ondatachannel = (e) => this.registerDataChannel(peerId, e.channel);
        }
        pc.ontrack = (e) => {
          const stream = e.streams[0] || new MediaStream([e.track]);
          if (ch === 'v') {
            this.remoteVideos[peerId] = stream;
            this.publishVideos();
            return;
          }
          let el = this.audioEls.get(peerId);
          if (!el) {
            el = document.createElement('audio');
            el.autoplay = true;
            el.setAttribute('playsinline', 'true');
            el.style.display = 'none';
            document.body.appendChild(el);
            this.audioEls.set(peerId, el);
          }
          el.srcObject = stream;
          void el.play().catch(() => undefined);
        };
        await pc.setRemoteDescription(body.sdp);
        await this.flushIce(key('in'), pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.send(peerId, 'answer', { owner: peerId, ch, sdp: pc.localDescription });
        this.emit();
        return;
      }

      if (sig.kind === 'answer' && body.sdp) {
        const pc = this.outgoing.get(`${ch}:${peerId}`);
        if (!pc) return;
        await pc.setRemoteDescription(body.sdp).catch(() => undefined);
        await this.flushIce(key('out'), pc);
        return;
      }

      if (sig.kind === 'ice' && body.cand) {
        // owner === me -> candidate for my outgoing connection to the sender; else incoming.
        const isOutgoing = body.owner === this.selfId;
        const pc = (isOutgoing ? this.outgoing : this.incoming).get(`${ch}:${peerId}`);
        const k = key(isOutgoing ? 'out' : 'in');
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(body.cand).catch(() => undefined);
        } else {
          const list = this.pendingIce.get(k) || [];
          list.push(body.cand);
          this.pendingIce.set(k, list);
        }
      }
    } catch (err) {
      console.warn('Voice signal failed', err);
    }
  }

  private async offerTo(peerId: string, ch: Channel) {
    const stream = ch === 'a' ? this.stream : this.camStream;
    const mapKey = `${ch}:${peerId}`;
    if (!stream || this.outgoing.has(mapKey) || peerId === this.selfId) return;
    try {
      const pc = this.newPeer((cand) => void this.send(peerId, 'ice', { owner: this.selfId, ch, cand }));
      this.outgoing.set(mapKey, pc);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.send(peerId, 'offer', { owner: this.selfId, ch, sdp: pc.localDescription });
    } catch (err) {
      this.outgoing.delete(mapKey);
      console.warn('Voice offer failed', err);
    }
  }

  private registerDataChannel(peerId: string, dc: RTCDataChannel) {
    dc.onopen = () => {
      this.dataChannels.set(peerId, dc);
      this.emit();
    };
    dc.onclose = () => {
      if (this.dataChannels.get(peerId) === dc) this.dataChannels.delete(peerId);
    };
    dc.onmessage = (e) => {
      try {
        this.telemetryHandler?.(peerId, JSON.parse(String(e.data)));
      } catch {
        /* ignore malformed packet */
      }
    };
    if (dc.readyState === 'open') this.dataChannels.set(peerId, dc);
  }

  /** The player with the smaller id opens the telemetry data channel to the other one. */
  private async linkTelemetry(peerId: string) {
    const mapKey = `t:${peerId}`;
    if (peerId === this.selfId || this.selfId > peerId || this.outgoing.has(mapKey)) return;
    try {
      const pc = this.newPeer((cand) => void this.send(peerId, 'ice', { owner: this.selfId, ch: 't', cand }));
      this.outgoing.set(mapKey, pc);
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (this.outgoing.get(mapKey) === pc) this.outgoing.delete(mapKey);
          this.dataChannels.delete(peerId);
        }
        this.emit();
      };
      const dc = pc.createDataChannel('t', { ordered: false, maxRetransmits: 0 });
      this.registerDataChannel(peerId, dc);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.send(peerId, 'offer', { owner: this.selfId, ch: 't', sdp: pc.localDescription });
    } catch (err) {
      this.outgoing.delete(mapKey);
      console.warn('Telemetry link failed', err);
    }
  }

  public setTelemetryHandler(fn: ((peerId: string, data: unknown) => void) | null) {
    this.telemetryHandler = fn;
  }

  /** Broadcast a small JSON packet to every open peer. Returns how many peers got it. */
  public sendTelemetry(data: unknown): number {
    const text = JSON.stringify(data);
    let sent = 0;
    for (const dc of this.dataChannels.values()) {
      if (dc.readyState === 'open') {
        try {
          dc.send(text);
          sent++;
        } catch {
          /* channel closing */
        }
      }
    }
    return sent;
  }

  /** True when every other room member is reachable over a live data channel. */
  public allPeersLinked(): boolean {
    if (this.peers.length === 0) return false;
    return this.peers.every((id) => this.dataChannels.get(id)?.readyState === 'open');
  }

  /** Keep outgoing connections in sync with the current room roster. */
  public setPeers(ids: string[]) {
    this.peers = ids.filter((id) => id !== this.selfId);
    for (const [mapKey, pc] of this.outgoing) {
      if (!this.peers.includes(mapKey.slice(2))) {
        pc.close();
        this.outgoing.delete(mapKey);
        this.dataChannels.delete(mapKey.slice(2));
      }
    }
    for (const id of Object.keys(this.remoteVideos)) {
      if (!this.peers.includes(id)) this.dropRemoteVideo(id);
    }
    this.peers.forEach((id) => void this.linkTelemetry(id));
    if (this.state.micOn) this.peers.forEach((id) => void this.offerTo(id, 'a'));
    if (this.state.camOn) this.peers.forEach((id) => void this.offerTo(id, 'v'));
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
        this.emit({ error: await explainMediaError(err, 'mic') });
        return;
      }
      this.emit({ micOn: true, muted: false, error: '' });
      this.peers.forEach((id) => void this.offerTo(id, 'a'));
      return;
    }
    const muted = !this.state.muted;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.emit({ muted });
  }

  /** Press once to start the camera (small 240p video), press again to stop it. */
  public async toggleCam() {
    if (this.state.camOn) {
      this.camStream?.getTracks().forEach((t) => t.stop());
      this.camStream = null;
      for (const [mapKey, pc] of this.outgoing) {
        if (mapKey.startsWith('v:')) {
          pc.close();
          this.outgoing.delete(mapKey);
          void this.send(mapKey.slice(2), 'ice', { owner: this.selfId, ch: 'v', off: true });
        }
      }
      this.emit({ camOn: false });
      this.publishVideos();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.emit({ error: 'المتصفح لا يدعم الكاميرا (يلزم اتصال آمن https).' });
      return;
    }
    try {
      this.camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } },
        audio: false,
      });
    } catch (err) {
      this.emit({ error: await explainMediaError(err, 'cam') });
      return;
    }
    this.emit({ camOn: true, error: '' });
    this.publishVideos();
    this.peers.forEach((id) => void this.offerTo(id, 'v'));
  }

  public dispose() {
    this.disposed = true;
    this.unsub?.();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.camStream?.getTracks().forEach((t) => t.stop());
    this.camStream = null;
    this.remoteVideos = {};
    this.dataChannels.clear();
    this.telemetryHandler = null;
    [...this.outgoing.values(), ...this.incoming.values()].forEach((pc) => pc.close());
    this.audioEls.forEach((el) => {
      el.srcObject = null;
      el.remove();
    });
    this.outgoing.clear();
    this.incoming.clear();
    this.audioEls.clear();
    this.onVideos({});
  }
}
