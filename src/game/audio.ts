import { EngineType } from './types';

function makeWarmSaturationCurve(amount = 1.35): Float32Array<ArrayBuffer> {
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
  private noiseBuf: AudioBuffer | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscDetune: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private midBodyFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Dual-band tire squeal & ABS brake thump
  private screechGain: GainNode | null = null;
  private screechHiGain: GainNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private absPulsePhase = 0;

  // Nitro whoosh
  private nitroGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;

  // Police siren
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPhase = 0;
  private sirenLastTick = performance.now();

  // Tunnel / under-bridge echo reverb send
  private tunnelSend: GainNode | null = null;
  private tunnelDelay: DelayNode | null = null;
  private tunnelFeedback: GainNode | null = null;

  // High-speed wind rush
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  // Police helicopter rotor thump
  private heliGain: GainNode | null = null;
  private heliFilter: BiquadFilterNode | null = null;
  private heliLfo: OscillatorNode | null = null;
  private heliLfoGain: GainNode | null = null;

  // Procedural 4-station Egyptian / Racing synth radio + optional custom MP3 override
  private radioGain: GainNode | null = null;
  private radioTimer: number | null = null;
  private radioStep = 0;
  public radioStation: 0 | 1 | 2 | 3 | 4 = 0;
  private customAudioEl: HTMLAudioElement | null = null;
  private customAudioUrl: string | null = null;

  private masterGain: GainNode | null = null;
  private engineType: EngineType = 'i6_tt';
  private lastEngineUpdateMs = 0;
  public muted = false;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().then(() => {
          if (this.radioStation > 0 && !this.radioTimer && !this.customAudioUrl && this.radioGain) {
            this.startRadioLoop();
          }
          if (this.customAudioEl && this.customAudioUrl && this.radioStation === 4 && !this.muted) {
            this.customAudioEl.play().catch(() => {});
          }
        }).catch(() => {});
      } else if (this.radioStation > 0 && !this.radioTimer && !this.customAudioUrl && this.radioGain) {
        this.startRadioLoop();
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
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(ctx.destination);

      // Soft dynamics limiter so layered engine + impacts never clip on tablet speakers
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -15;
      comp.knee.value = 20;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.012;
      comp.release.value = 0.18;
      comp.connect(this.masterGain);

      // Reusable noise buffer (2s)
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const out = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) out[i] = Math.random() * 2 - 1;
      this.noiseBuf = noiseBuf;

      // Multi-layer Realistic Engine Synth: Sub + Fundamental + Detuned Twin + Overtone -> Saturation -> Lowpass + Exhaust Mid-Resonance
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 360;
      this.filter.Q.value = 0.82;

      this.midBodyFilter = ctx.createBiquadFilter();
      this.midBodyFilter.type = 'peaking';
      this.midBodyFilter.frequency.value = 245;
      this.midBodyFilter.Q.value = 0.85;
      this.midBodyFilter.gain.value = 1.8;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeWarmSaturationCurve(1.35);
      // Avoid expensive oversampling on mobile while keeping gentle harmonic warmth.
      shaper.oversample = 'none';

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;

      this.oscSub = ctx.createOscillator();
      this.oscMain = ctx.createOscillator();
      this.oscDetune = ctx.createOscillator();
      this.oscHarm = ctx.createOscillator();

      this.oscSub.type = 'sine';
      this.oscMain.type = 'triangle';
      this.oscDetune.type = 'triangle';
      this.oscHarm.type = 'sawtooth';

      const subGain = ctx.createGain();
      subGain.gain.value = 0.42;
      const mainGain = ctx.createGain();
      mainGain.gain.value = 0.34;
      const detuneGain = ctx.createGain();
      detuneGain.gain.value = 0.13;
      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.07;

      this.oscSub.connect(subGain);
      this.oscMain.connect(mainGain);
      this.oscDetune.connect(detuneGain);
      this.oscHarm.connect(harmGain);

      subGain.connect(shaper);
      mainGain.connect(shaper);
      detuneGain.connect(shaper);
      harmGain.connect(shaper);

      shaper.connect(this.filter);
      this.filter.connect(this.midBodyFilter);
      this.midBodyFilter.connect(this.engineGain);
      this.engineGain.connect(comp);

      // Tunnel / Flyover Echo Send (warm filtered slapback feedback)
      this.tunnelSend = ctx.createGain();
      this.tunnelSend.gain.value = 0;
      this.tunnelDelay = ctx.createDelay(0.45);
      this.tunnelDelay.delayTime.value = 0.14;
      const tunnelLp = ctx.createBiquadFilter();
      tunnelLp.type = 'lowpass';
      tunnelLp.frequency.value = 1450;
      this.tunnelFeedback = ctx.createGain();
      this.tunnelFeedback.gain.value = 0.44;
      this.engineGain.connect(this.tunnelSend);
      this.tunnelSend.connect(this.tunnelDelay);
      this.tunnelDelay.connect(tunnelLp);
      tunnelLp.connect(this.tunnelFeedback);
      this.tunnelFeedback.connect(this.tunnelDelay);
      tunnelLp.connect(comp);

      // Procedural In-Car Radio bus
      this.radioGain = ctx.createGain();
      this.radioGain.gain.value = this.radioStation === 4 ? 0.36 : 0.24;
      this.radioGain.connect(comp);
      if (this.radioStation > 0 && !this.customAudioUrl) {
        this.startRadioLoop();
      }

      this.oscSub.start();
      this.oscMain.start();
      this.oscDetune.start();
      this.oscHarm.start();

      // Turbo / Supercharger Spool Whine
      this.oscTurbo = ctx.createOscillator();
      this.oscTurbo.type = 'sine';
      this.oscTurbo.frequency.value = 1400;
      const turboFilter = ctx.createBiquadFilter();
      turboFilter.type = 'bandpass';
      turboFilter.frequency.value = 2400;
      turboFilter.Q.value = 4.0;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;
      this.oscTurbo.connect(turboFilter);
      turboFilter.connect(this.turboGain);
      this.turboGain.connect(comp);
      this.oscTurbo.start();

      // Dual-Band Tire Squeal (low rubber scrub + realistic high harmonic squeal)
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechBand = ctx.createBiquadFilter();
      screechBand.type = 'bandpass';
      screechBand.frequency.value = 920;
      screechBand.Q.value = 4.5;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(screechBand);
      screechBand.connect(this.screechGain);
      this.screechGain.connect(comp);

      const screechHiBand = ctx.createBiquadFilter();
      screechHiBand.type = 'bandpass';
      screechHiBand.frequency.value = 1780;
      screechHiBand.Q.value = 7.0;
      this.screechHiGain = ctx.createGain();
      this.screechHiGain.gain.value = 0;
      screechSrc.connect(screechHiBand);
      screechHiBand.connect(this.screechHiGain);
      this.screechHiGain.connect(comp);
      screechSrc.start();

      // Brake Pad Friction & ABS Rumble
      const brakeSrc = ctx.createBufferSource();
      brakeSrc.buffer = noiseBuf;
      brakeSrc.loop = true;
      this.brakeFilter = ctx.createBiquadFilter();
      this.brakeFilter.type = 'bandpass';
      this.brakeFilter.frequency.value = 380;
      this.brakeFilter.Q.value = 1.8;
      this.brakeGain = ctx.createGain();
      this.brakeGain.gain.value = 0;
      brakeSrc.connect(this.brakeFilter);
      this.brakeFilter.connect(this.brakeGain);
      this.brakeGain.connect(comp);
      brakeSrc.start();

      // Nitro Jet Whoosh
      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      this.nitroFilter = ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.value = 540;
      this.nitroFilter.Q.value = 0.85;
      this.nitroGain = ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(comp);
      nitroSrc.start();

      // Police Hi-Lo Two-Tone Siren
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      const sirenFilter = ctx.createBiquadFilter();
      sirenFilter.type = 'lowpass';
      sirenFilter.frequency.value = 1900;
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(comp);
      this.sirenOsc.start();

      // High-speed Wind Rush (aerodynamic whoosh scaling with velocity)
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 320;
      this.windFilter.Q.value = 0.55;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(comp);
      windSrc.start();

      // Police Helicopter Rotor Thump (pulsed lowpass noise)
      const heliSrc = ctx.createBufferSource();
      heliSrc.buffer = noiseBuf;
      heliSrc.loop = true;
      this.heliFilter = ctx.createBiquadFilter();
      this.heliFilter.type = 'lowpass';
      this.heliFilter.frequency.value = 145;
      this.heliGain = ctx.createGain();
      this.heliGain.gain.value = 0;
      const heliModGain = ctx.createGain();
      heliModGain.gain.value = 0.5;
      this.heliLfo = ctx.createOscillator();
      this.heliLfo.type = 'sine';
      this.heliLfo.frequency.value = 11.5;
      this.heliLfoGain = ctx.createGain();
      this.heliLfoGain.gain.value = 0.45;
      this.heliLfo.connect(this.heliLfoGain);
      this.heliLfoGain.connect(heliModGain.gain);
      heliSrc.connect(this.heliFilter);
      this.heliFilter.connect(heliModGain);
      heliModGain.connect(this.heliGain);
      this.heliGain.connect(comp);
      heliSrc.start();
      this.heliLfo.start();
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
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
    if (this.customAudioEl) {
      this.customAudioEl.volume = muted ? 0 : 0.68;
    }
  }

  update(
    rpm: number,
    gas: boolean,
    nitro: boolean,
    tireSlip: number,
    isBraking = false,
    speedMs = 0
  ) {
    if (!this.ctx || !this.oscSub || !this.oscMain || !this.oscDetune || !this.oscHarm || !this.engineGain || !this.filter) {
      return;
    }
    if (this.muted || this.ctx.state !== 'running') return;

    // Engine controls change at 30 Hz; WebAudio interpolates between updates smoothly.
    const perfNow = performance.now();
    if (perfNow - this.lastEngineUpdateMs < 33) return;
    this.lastEngineUpdateMs = perfNow;
    const now = this.ctx.currentTime;
    const rpmNorm = Math.min(1, Math.max(0, (rpm - 900) / 7600));

    let pitchScale = 1.0;
    let harmRatio = 2.0;
    let detuneCents = 11;
    let turboAmt = 0.0;
    let midFreq = 220;

    switch (this.engineType) {
      case 'v12':
        pitchScale = 1.32;
        harmRatio = 1.5;
        detuneCents = 9;
        midFreq = 320;
        break;
      case 'v10':
        pitchScale = 1.24;
        harmRatio = 1.66;
        detuneCents = 12;
        midFreq = 290;
        break;
      case 'flat6':
        pitchScale = 1.1;
        harmRatio = 1.33;
        detuneCents = 15;
        midFreq = 250;
        break;
      case 'v8_fp':
        pitchScale = 0.96;
        harmRatio = 2.0;
        detuneCents = 18;
        turboAmt = 0.02;
        midFreq = 200;
        break;
      case 'v8_sc':
        pitchScale = 0.78;
        harmRatio = 2.0;
        detuneCents = 22;
        turboAmt = 0.036;
        midFreq = 165;
        break;
      case 'i6_tt':
      case 'v6_tt':
        pitchScale = 1.02;
        harmRatio = 2.0;
        detuneCents = 14;
        turboAmt = 0.028;
        midFreq = 235;
        break;
    }

    const fundamental = (44 + rpmNorm * 112) * pitchScale;
    this.oscSub.frequency.setTargetAtTime(fundamental * 0.5, now, 0.04);
    this.oscMain.frequency.setTargetAtTime(fundamental, now, 0.04);
    this.oscDetune.frequency.setTargetAtTime(fundamental * 1.006, now, 0.04);
    this.oscDetune.detune.setTargetAtTime(detuneCents, now, 0.05);
    this.oscHarm.frequency.setTargetAtTime(fundamental * harmRatio, now, 0.04);

    // Exhaust growl filter opens with throttle + RPM
    const cutoff = 260 + rpmNorm * 820 + (gas ? 360 : 0) + (nitro ? 260 : 0);
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.075);
    this.filter.Q.setTargetAtTime(gas ? 1.05 : 0.82, now, 0.08);
    if (this.midBodyFilter) {
      this.midBodyFilter.frequency.setTargetAtTime(midFreq + rpmNorm * 160, now, 0.06);
    }

    const engLevel = 0.032 + rpmNorm * 0.055 + (gas ? 0.046 : 0) + (nitro ? 0.018 : 0);
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.075);

    // Turbo / supercharger spool whistle
    if (this.oscTurbo && this.turboGain) {
      const turboFreq =
        this.engineType === 'v8_sc'
          ? 780 + rpmNorm * 2200
          : 1350 + rpmNorm * 3100;
      this.oscTurbo.frequency.setTargetAtTime(turboFreq, now, 0.06);
      const tVol = (gas || nitro) && rpmNorm > 0.25 ? turboAmt * Math.min(1, (rpmNorm - 0.2) * 1.4) : 0;
      this.turboGain.gain.setTargetAtTime(tVol, now, 0.08);
    }

    // Realistic dual-band tire screech
    const slipClamped = Math.min(1, Math.max(0, tireSlip));
    if (this.screechGain) {
      this.screechGain.gain.setTargetAtTime(slipClamped * 0.068, now, 0.045);
    }
    if (this.screechHiGain) {
      const hiAmt = Math.max(0, slipClamped - 0.22) * 0.055;
      this.screechHiGain.gain.setTargetAtTime(hiAmt, now, 0.045);
    }

    // Brake friction + rhythmic ABS pulse when braking hard at speed
    if (this.brakeGain && this.brakeFilter) {
      const activeBrake = isBraking && speedMs > 4;
      if (activeBrake) {
        this.absPulsePhase += 0.28;
        const absMod = speedMs > 16 ? 0.72 + 0.28 * Math.sin(this.absPulsePhase) : 1.0;
        const brakeStrength = Math.min(1, speedMs / 32);
        this.brakeFilter.frequency.setTargetAtTime(310 + brakeStrength * 420, now, 0.05);
        this.brakeGain.gain.setTargetAtTime(0.085 * brakeStrength * absMod, now, 0.04);
      } else {
        this.brakeGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }

    if (this.nitroGain && this.nitroFilter) {
      this.nitroFilter.frequency.setTargetAtTime(nitro ? 640 + rpmNorm * 380 : 420, now, 0.06);
      this.nitroGain.gain.setTargetAtTime(nitro ? 0.095 : 0, now, 0.05);
    }

    // High-speed aerodynamic wind rush
    if (this.windGain && this.windFilter) {
      const windNorm = Math.min(1, Math.max(0, (speedMs - 14) / 68));
      this.windFilter.frequency.setTargetAtTime(280 + windNorm * 920, now, 0.08);
      this.windGain.gain.setTargetAtTime(windNorm * windNorm * 0.075, now, 0.09);
    }
  }

  playShiftPop(intensity = 0.7) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(240 + Math.random() * 140, now);
      filt.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 0.8, 0.13);
    } catch {
      // ignore
    }
  }

  playImpact(strength = 0.7) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.5, Math.max(0.25, strength));

      // 1. Deep chassis thud
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115 + str * 20, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
      g.gain.setValueAtTime(Math.min(0.42, 0.2 * str), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.32);

      // 2. Metallic crunch noise burst
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(680 + str * 360, now);
        bp.frequency.exponentialRampToValueAtTime(220, now + 0.22);
        bp.Q.value = 1.6;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(Math.min(0.32, 0.16 * str), now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.masterGain);
        src.start(now, Math.random() * 0.5, 0.26);
      }

      // 3. Resonant steel clang for heavier impacts
      if (str > 0.45) {
        const clang = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        clang.type = 'triangle';
        clang.frequency.setValueAtTime(360 + Math.random() * 140, now);
        clang.frequency.exponentialRampToValueAtTime(140, now + 0.16);
        cg.gain.setValueAtTime(Math.min(0.14, 0.065 * str), now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        clang.connect(cg);
        cg.connect(this.masterGain);
        clang.start(now);
        clang.stop(now + 0.19);
      }
    } catch {
      // ignore
    }
  }

  playCountdownBeep(isGo = false) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
      if (isGo) {
        osc.frequency.setValueAtTime(1174.66, now + 0.09);
      }
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.34 : 0.18));
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + (isGo ? 0.36 : 0.2));
    } catch {
      // ignore
    }
  }

  playCheckpointChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      [587.33, 880].forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.075);
        g.gain.setValueAtTime(0.12, now + i * 0.075);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.26);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + i * 0.075);
        osc.stop(now + i * 0.075 + 0.28);
      });
    } catch {
      // ignore
    }
  }

  playRewardFanfare() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + i * 0.085;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.14, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.44);
      });
    } catch {
      // ignore
    }
  }

  playPurchaseChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      [784, 1046.5, 1318.5].forEach((freq, i) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        const t0 = now + i * 0.055;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.1, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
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

  setTunnelEcho(amount: number) {
    if (!this.ctx || !this.tunnelSend || !this.tunnelFeedback) return;
    const amt = Math.max(0, Math.min(1, amount));
    const now = this.ctx.currentTime;
    this.tunnelSend.gain.setTargetAtTime(amt * 0.42, now, 0.08);
    this.tunnelFeedback.gain.setTargetAtTime(0.28 + amt * 0.3, now, 0.08);
  }

  playHorn(isDouble = true) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const bursts = isDouble ? [0, 0.2] : [0];
      for (const offset of bursts) {
        const dur = isDouble ? 0.14 : 0.36;
        for (const freq of [392, 493.88]) {
          const osc = this.ctx.createOscillator();
          const flt = this.ctx.createBiquadFilter();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + offset);
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(1600, now + offset);
          g.gain.setValueAtTime(0.001, now + offset);
          g.gain.linearRampToValueAtTime(0.095, now + offset + 0.014);
          g.gain.setValueAtTime(0.09, now + offset + dur - 0.025);
          g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(flt);
          flt.connect(g);
          g.connect(this.masterGain);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        }
      }
    } catch {
      // ignore
    }
  }

  playThunder() {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(165, now);
      lp.frequency.exponentialRampToValueAtTime(52, now + 1.9);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 0.4, 2.1);
    } catch {
      // ignore
    }
  }

  updateHelicopterAudio(active: boolean) {
    if (!this.ctx || !this.heliGain) return;
    const now = this.ctx.currentTime;
    this.heliGain.gain.setTargetAtTime(active && !this.muted ? 0.14 : 0, now, 0.14);
  }

  public setCustomRadioUrl(url: string | null) {
    if (this.customAudioEl) {
      this.customAudioEl.pause();
    }
    if (this.customAudioUrl && this.customAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(this.customAudioUrl);
    }
    this.customAudioUrl = url;
    if (!url) {
      this.customAudioEl = null;
      if (this.radioStation === 4 && this.ctx && this.radioGain) {
        this.startRadioLoop();
      }
      return;
    }
    const el = new Audio(url);
    el.loop = true;
    el.volume = this.muted ? 0 : 0.65;
    this.customAudioEl = el;
    if (this.radioStation === 4) {
      this.stopRadioLoop();
      el.play().catch(() => {});
    }
  }

  setRadioStation(station: 0 | 1 | 2 | 3 | 4) {
    this.radioStation = station;
    this.radioStep = 0;
    this.stopRadioLoop();
    if (this.customAudioEl) {
      this.customAudioEl.pause();
    }
    if (station === 4 && this.customAudioEl && this.customAudioUrl) {
      this.customAudioEl.volume = this.muted ? 0 : 0.68;
      this.customAudioEl.currentTime = 0;
      this.customAudioEl.play().catch(() => {});
      return;
    }
    if (station > 0 && this.ctx && this.radioGain) {
      const targetVol = station === 4 ? 0.36 : 0.24;
      this.radioGain.gain.setTargetAtTime(this.muted ? 0 : targetVol, this.ctx.currentTime, 0.08);
      if (this.ctx.state === 'suspended') {
        this.ctx
          .resume()
          .then(() => {
            if (this.radioStation === station && !this.radioTimer) {
              this.startRadioLoop();
            }
          })
          .catch(() => {});
      } else {
        this.startRadioLoop();
      }
    }
  }

  private stopRadioLoop() {
    if (this.radioTimer !== null) {
      window.clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
  }

  private triggerRadioTone(freq: number, dur: number, type: OscillatorType, vol: number, cutoff = 2200) {
    if (!this.ctx || !this.radioGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.radioGain);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private triggerRadioDrum(kind: 'kick' | 'hat' | 'dum' | 'tak' | 'clap') {
    if (!this.ctx || !this.radioGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (kind === 'kick' || kind === 'dum') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'dum' ? 156 : 148, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'dum' ? 52 : 36, now + 0.14);
      g.gain.setValueAtTime(kind === 'dum' ? 0.56 : 0.72, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g);
      g.connect(this.radioGain);
      osc.start(now);
      osc.stop(now + 0.24);
      return;
    }
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = kind === 'tak' || kind === 'clap' ? 'bandpass' : 'highpass';
      flt.frequency.value = kind === 'clap' ? 2150 : kind === 'tak' ? 1650 : 6200;
      flt.Q.value = kind === 'clap' ? 1.5 : kind === 'tak' ? 2.4 : 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(kind === 'clap' ? 0.34 : kind === 'tak' ? 0.28 : 0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'clap' ? 0.12 : kind === 'tak' ? 0.095 : 0.045));
      src.connect(flt);
      flt.connect(g);
      g.connect(this.radioGain);
      src.start(now);
      src.stop(now + 0.13);
    }
  }

  private startRadioLoop() {
    this.stopRadioLoop();
    const bpm =
      this.radioStation === 1
        ? 116
        : this.radioStation === 2
          ? 104
          : this.radioStation === 4
            ? 142
            : 134;
    const stepMs = Math.round((60 / bpm / 2) * 1000);
    // Hijaz scale (D, Eb, F#, G, A, Bb, C#, D) in Hz
    const hijaz = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 554.37, 587.33];
    // Desert Oud-style minor pentatonic / Kurd
    const desert = [220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0];
    // Night Phonk / Synthwave minor
    const night = [110.0, 130.81, 146.83, 164.81, 196.0, 220.0, 261.63, 293.66];
    // Mahraganat Bayati/Hijaz high-energy street festival scale (D, Eb, F#, G, A, Bb, C, D5)
    const mahragan = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 523.25, 587.33];

    this.radioTimer = window.setInterval(() => {
      if (this.customAudioEl && !this.customAudioEl.paused) {
        this.customAudioEl.volume = this.muted ? 0 : 0.68;
      }
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.radioStation === 0) return;
      const s = this.radioStep % 16;
      const bar = Math.floor(this.radioStep / 16) % 4;
      if (this.radioStation === 1) {
        // Egyptian Maqsum / Hijaz electronic beat (دم - تك - - تك - دم - - تك - -)
        if (s === 0 || s === 2 || s === 8) this.triggerRadioDrum('dum');
        if (s === 4 || s === 10 || s === 14) this.triggerRadioDrum('tak');
        if (s % 2 === 1) this.triggerRadioDrum('hat');
        const pat = [0, 3, 2, 1, 0, -1, 4, 3, 2, 1, 0, 2, 3, 4, 5, 4];
        const idx = pat[s];
        if (idx >= 0) this.triggerRadioTone(hijaz[idx], 0.22, 'triangle', 0.28, 2400);
        if (s % 4 === 0) this.triggerRadioTone(hijaz[0] * 0.5, 0.42, 'sawtooth', 0.2, 620);
      } else if (this.radioStation === 2) {
        // Desert Groove (warm bass + rhythmic oud-synth plucks)
        if (s === 0 || s === 6 || s === 10) this.triggerRadioDrum('dum');
        if (s === 4 || s === 12) this.triggerRadioDrum('tak');
        if (s % 2 === 0) this.triggerRadioDrum('hat');
        const pat = [0, -1, 2, 3, 4, -1, 3, 2, 1, -1, 0, 2, 4, 5, 4, 2];
        const idx = pat[s];
        if (idx >= 0) this.triggerRadioTone(desert[idx], 0.28, 'sine', 0.34, 1800);
        if (s % 8 === 0) this.triggerRadioTone(110, 0.72, 'triangle', 0.26, 480);
      } else if (this.radioStation === 3) {
        // Night Racing Synthwave / Phonk
        if (s % 4 === 0) this.triggerRadioDrum('kick');
        if (s % 4 === 2) this.triggerRadioDrum('tak');
        this.triggerRadioDrum('hat');
        const bassPat = [0, 0, 0, 3, 4, 4, 2, 2, 1, 1, 5, 5, 0, 0, 3, 2];
        this.triggerRadioTone(night[bassPat[s]], 0.16, 'sawtooth', 0.24, 980);
        if (s === 0 || s === 3 || s === 6 || s === 10 || s === 12) {
          this.triggerRadioTone(night[(bassPat[s] + 4) % 8] * 2, 0.18, 'square', 0.1, 2600);
        }
      } else if (this.radioStation === 4) {
        // 142 BPM Egyptian Mahraganat Anthem: "حمو المرشدي — الشباب نبارة (يشعرون بحرارة)"
        // Driving 808 kick + darbouka doum-tek-tek + snappy festival clap
        if (s % 4 === 0 || s === 6 || s === 10) this.triggerRadioDrum('kick');
        if (s === 0 || s === 3 || s === 8 || s === 11) this.triggerRadioDrum('dum');
        if (s === 4 || s === 12) this.triggerRadioDrum('clap');
        if (s === 2 || s === 7 || s === 14) this.triggerRadioDrum('tak');
        if (s % 2 === 1) this.triggerRadioDrum('hat');

        // Sub-bass pump on D2 / Eb2 / C2
        if (s === 0 || s === 3 || s === 8 || s === 12) {
          const bassRoot = bar === 2 ? 65.41 : bar === 3 ? 77.78 : 73.42;
          this.triggerRadioTone(bassRoot, 0.21, 'sawtooth', 0.32, 460);
        }
        // Iconic syncopated Mahraganat lead hook ("الشباب نبارة · يشعرون بحرارة")
        const hookA = [4, 4, 3, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 2, 1, 0];
        const hookB = [7, -1, 5, 4, 5, 4, 3, 2, 4, 3, 2, 1, 0, 1, 2, 3];
        const pat = bar % 2 === 0 ? hookA : hookB;
        const noteIdx = pat[s];
        if (noteIdx >= 0) {
          const leadFreq = mahragan[noteIdx];
          this.triggerRadioTone(leadFreq, 0.16, 'sawtooth', 0.24, 3600);
          if (s === 0 || s === 4 || s === 8 || s === 12) {
            this.triggerRadioTone(leadFreq * 0.5, 0.18, 'square', 0.12, 2200);
          }
        }
      }
      this.radioStep = (this.radioStep + 1) % 64;
    }, stepMs);
  }

  dispose() {
    this.stopRadioLoop();
    if (this.customAudioEl) {
      this.customAudioEl.pause();
      this.customAudioEl = null;
    }
    if (this.customAudioUrl && this.customAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(this.customAudioUrl);
      this.customAudioUrl = null;
    }
    try {
      this.oscSub?.stop();
      this.oscMain?.stop();
      this.oscDetune?.stop();
      this.oscHarm?.stop();
      this.oscTurbo?.stop();
      this.sirenOsc?.stop();
      this.heliLfo?.stop();
      this.ctx?.close();
    } catch {
      // ignore
    }
  }
}
