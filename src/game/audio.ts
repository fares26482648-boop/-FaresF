import { EngineType } from './types';

function makeWarmSaturationCurve(amount = 2.4): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private sirenLastTick = performance.now();
  private masterGain: GainNode | null = null;
  private engineType: EngineType = 'v12';
  public muted = false;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.65;
      this.masterGain.connect(ctx.destination);

      // Warm Engine Synth: Sub Sine + Warm Triangle + Softly Saturated Sawtooth -> Deep Lowpass
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 320;
      this.filter.Q.value = 0.7;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeWarmSaturationCurve(1.8);
      shaper.oversample = '2x';

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;

      this.oscSub = ctx.createOscillator();
      this.oscMain = ctx.createOscillator();
      this.oscHarm = ctx.createOscillator();

      this.oscSub.type = 'sine'; // smooth deep chest rumble
      this.oscMain.type = 'triangle'; // warm body
      this.oscHarm.type = 'sawtooth'; // subtle exhaust texture (heavily lowpassed)

      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;
      const mainGain = ctx.createGain();
      mainGain.gain.value = 0.35;
      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.16;

      this.oscSub.connect(subGain);
      this.oscMain.connect(mainGain);
      this.oscHarm.connect(harmGain);

      subGain.connect(shaper);
      mainGain.connect(shaper);
      harmGain.connect(shaper);

      shaper.connect(this.filter);
      this.filter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.oscSub.start();
      this.oscMain.start();
      this.oscHarm.start();

      // Soft Rubber Tire Scrub (warm low-mid noise, not piercing)
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const out = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) out[i] = Math.random() * 2 - 1;

      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechBand = ctx.createBiquadFilter();
      screechBand.type = 'bandpass';
      screechBand.frequency.value = 820;
      screechBand.Q.value = 3.2;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(screechBand);
      screechBand.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Smooth Nitro Air Whoosh
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'lowpass';
      nitroFilter.frequency.value = 420;
      this.nitroGain = ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      // Egyptian Highway Police Hi-Lo Two-Tone Siren Synth
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = 'lowpass';
      sirenFilter.frequency.value = 1850;
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.masterGain);
      this.sirenOsc.start();
    } catch {
      // AudioContext unavailable
    }
  }

  setEngineType(type: EngineType) {
    this.engineType = type;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.05);
    }
  }

  update(rpm: number, gas: boolean, nitro: boolean, tireSlip: number) {
    if (!this.ctx || !this.oscSub || !this.oscMain || !this.oscHarm || !this.engineGain || !this.filter) return;
    if (this.muted) return;

    const now = this.ctx.currentTime;
    const rpmNorm = Math.min(1, Math.max(0, (rpm - 900) / 7600));

    // Keep fundamental frequencies in a pleasant, realistic automotive register (45 Hz - 165 Hz)
    let pitchScale = 1.0;
    let harmRatio = 2.0;

    switch (this.engineType) {
      case 'v12':
        pitchScale = 1.25;
        harmRatio = 1.5;
        break;
      case 'v10':
        pitchScale = 1.18;
        harmRatio = 1.66;
        break;
      case 'flat6':
        pitchScale = 1.08;
        harmRatio = 1.33;
        break;
      case 'v8_fp':
        pitchScale = 0.96;
        harmRatio = 2.0;
        break;
      case 'v8_sc':
        pitchScale = 0.82;
        harmRatio = 2.0;
        break;
      case 'i6_tt':
      case 'v6_tt':
        pitchScale = 1.0;
        harmRatio = 2.0;
        break;
    }

    const fundamental = (42 + rpmNorm * 105) * pitchScale;
    this.oscSub.frequency.setTargetAtTime(fundamental * 0.5, now, 0.05);
    this.oscMain.frequency.setTargetAtTime(fundamental, now, 0.05);
    this.oscHarm.frequency.setTargetAtTime(fundamental * harmRatio, now, 0.05);

    // Smooth low-pass filter opens softly under throttle, never harsh or buzzy
    const cutoff = 180 + rpmNorm * 420 + (gas ? 240 : 0) + (nitro ? 280 : 0);
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.06);

    // Quiet purr at idle, warm growl under acceleration
    const engLevel = 0.032 + rpmNorm * 0.045 + (gas ? 0.048 : 0) + (nitro ? 0.025 : 0);
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.06);

    if (this.screechGain) {
      const sVol = Math.min(0.055, Math.max(0, tireSlip) * 0.05);
      this.screechGain.gain.setTargetAtTime(sVol, now, 0.06);
    }

    if (this.nitroGain) {
      this.nitroGain.gain.setTargetAtTime(nitro ? 0.075 : 0, now, 0.06);
    }
  }

  playImpact(strength = 0.7) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + 0.24);
      g.gain.setValueAtTime(Math.min(0.28, 0.12 * strength), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch {
      // ignore
    }
  }

  updateSiren(active: boolean, proximity = 0.5) {
    if (!this.ctx || !this.sirenOsc || !this.sirenGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const perfNow = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (perfNow - this.sirenLastTick) * 0.001));
    this.sirenLastTick = perfNow;
    this.sirenPhase += dt;
    // Authentic European/Egyptian two-tone hi-lo police siren + wail inflection
    const hiLo = Math.floor(this.sirenPhase * 2.2) % 2 === 0 ? 790 : 590;
    const wail = Math.sin(this.sirenPhase * 5.2) * 32;
    this.sirenOsc.frequency.setTargetAtTime(hiLo + wail, now, 0.035);
    const level = 0.018 + Math.max(0, Math.min(1, proximity)) * 0.068;
    this.sirenGain.gain.setTargetAtTime(level, now, 0.06);
  }

  playRadarFlash() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.setValueAtTime(1960, now + 0.055);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    } catch {
      // ignore
    }
  }

  dispose() {
    try {
      this.oscSub?.stop();
      this.oscMain?.stop();
      this.oscHarm?.stop();
      this.sirenOsc?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
  }
}
