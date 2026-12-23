import { EngineType, HornType } from './types';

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
  private comp: DynamicsCompressorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscDetune: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private mainGain: GainNode | null = null;
  private detuneGain: GainNode | null = null;
  private harmGain: GainNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private midBodyFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Dual-band tire squeal, sand crunch, wet water spray & ABS brake thump
  private screechGain: GainNode | null = null;
  private screechHiGain: GainNode | null = null;
  private sandGain: GainNode | null = null;
  private sandFilter: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private wetFilter: BiquadFilterNode | null = null;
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

  // Subtle tire rolling texture on paved roads, blended with wind at speed.
  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;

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
      this.comp = comp;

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
      this.subGain = subGain;
      this.mainGain = mainGain;
      this.detuneGain = detuneGain;
      this.harmGain = harmGain;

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

      // Turbo / Supercharger / EV Inverter Spool Whine
      this.oscTurbo = ctx.createOscillator();
      this.oscTurbo.type = 'sine';
      this.oscTurbo.frequency.value = 1400;
      const turboFilter = ctx.createBiquadFilter();
      turboFilter.type = 'bandpass';
      turboFilter.frequency.value = 2400;
      turboFilter.Q.value = 3.2;
      this.turboFilter = turboFilter;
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

      // Desert Sand / Gravel Rolling Tire Crunch
      const sandSrc = ctx.createBufferSource();
      sandSrc.buffer = noiseBuf;
      sandSrc.loop = true;
      this.sandFilter = ctx.createBiquadFilter();
      this.sandFilter.type = 'bandpass';
      this.sandFilter.frequency.value = 540;
      this.sandFilter.Q.value = 1.1;
      this.sandGain = ctx.createGain();
      this.sandGain.gain.value = 0;
      sandSrc.connect(this.sandFilter);
      this.sandFilter.connect(this.sandGain);
      this.sandGain.connect(comp);
      sandSrc.start();

      // Wet Asphalt Water Tire Spray / Hiss
      const wetSrc = ctx.createBufferSource();
      wetSrc.buffer = noiseBuf;
      wetSrc.loop = true;
      this.wetFilter = ctx.createBiquadFilter();
      this.wetFilter.type = 'bandpass';
      this.wetFilter.frequency.value = 2500;
      this.wetFilter.Q.value = 0.75;
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = 0;
      wetSrc.connect(this.wetFilter);
      this.wetFilter.connect(this.wetGain);
      this.wetGain.connect(comp);
      wetSrc.start();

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

      // Low-level asphalt rolling noise; velocity and surface control its level.
      const roadSrc = ctx.createBufferSource();
      roadSrc.buffer = noiseBuf;
      roadSrc.loop = true;
      this.roadFilter = ctx.createBiquadFilter();
      this.roadFilter.type = 'lowpass';
      this.roadFilter.frequency.value = 620;
      this.roadFilter.Q.value = 0.65;
      this.roadGain = ctx.createGain();
      this.roadGain.gain.value = 0;
      roadSrc.connect(this.roadFilter);
      this.roadFilter.connect(this.roadGain);
      this.roadGain.connect(comp);
      roadSrc.start();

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
      this.setEngineType(this.engineType);
    } catch {
      // AudioContext unavailable
    }
  }

  setEngineType(type: EngineType) {
    this.engineType = type;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.subGain && this.mainGain && this.detuneGain && this.harmGain) {
      if (type === 'ev_metro') {
        this.subGain.gain.setTargetAtTime(0.08, now, 0.05);
        this.mainGain.gain.setTargetAtTime(0.32, now, 0.05);
        this.detuneGain.gain.setTargetAtTime(0.18, now, 0.05);
        this.harmGain.gain.setTargetAtTime(0.025, now, 0.05);
      } else if (type === 'tuktuk_2s') {
        this.subGain.gain.setTargetAtTime(0.24, now, 0.05);
        this.mainGain.gain.setTargetAtTime(0.34, now, 0.05);
        this.detuneGain.gain.setTargetAtTime(0.16, now, 0.05);
        this.harmGain.gain.setTargetAtTime(0.21, now, 0.05);
      } else if (type === 'diesel_turbo') {
        this.subGain.gain.setTargetAtTime(0.46, now, 0.05);
        this.mainGain.gain.setTargetAtTime(0.32, now, 0.05);
        this.detuneGain.gain.setTargetAtTime(0.14, now, 0.05);
        this.harmGain.gain.setTargetAtTime(0.13, now, 0.05);
      } else {
        this.subGain.gain.setTargetAtTime(0.42, now, 0.05);
        this.mainGain.gain.setTargetAtTime(0.34, now, 0.05);
        this.detuneGain.gain.setTargetAtTime(0.13, now, 0.05);
        this.harmGain.gain.setTargetAtTime(0.075, now, 0.05);
      }
    }
    if (this.oscMain && this.oscHarm) {
      this.oscMain.type = type === 'ev_metro' ? 'sine' : 'triangle';
      this.oscHarm.type = type === 'ev_metro' ? 'triangle' : 'sawtooth';
    }
  }

  /** Silence everything while the page is hidden (app switched away / screen off) and bring it back on return. */
  setBackgrounded(backgrounded: boolean) {
    if (!this.ctx) return;
    if (backgrounded) {
      this.ctx.suspend().catch(() => {});
      this.customAudioEl?.pause();
      return;
    }
    this.ctx
      .resume()
      .then(() => {
        if (this.customAudioEl && this.customAudioUrl && this.radioStation === 4 && !this.muted) {
          this.customAudioEl.play().catch(() => {});
        }
      })
      .catch(() => {});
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
    speedMs = 0,
    surface: 'asphalt' | 'sand' | 'wet' = 'asphalt',
    wetness = 0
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
        turboAmt = 0.024;
        midFreq = 200;
        break;
      case 'v8_sc':
        pitchScale = 0.78;
        harmRatio = 2.0;
        detuneCents = 22;
        turboAmt = 0.038;
        midFreq = 165;
        break;
      case 'tuktuk_2s':
        pitchScale = 0.74;
        harmRatio = 2.5;
        detuneCents = 28;
        turboAmt = 0.0;
        midFreq = 385;
        break;
      case 'diesel_turbo':
        pitchScale = 0.68;
        harmRatio = 3.0;
        detuneCents = 19;
        turboAmt = 0.044;
        midFreq = 175;
        break;
      case 'ev_metro':
        pitchScale = 1.45;
        harmRatio = 2.0;
        detuneCents = 5;
        turboAmt = 0.048;
        midFreq = 460;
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

    const isEv = this.engineType === 'ev_metro';
    const isTuk = this.engineType === 'tuktuk_2s';
    const spdNorm = Math.min(1, Math.max(0, speedMs / 44));
    const fundamental = isEv
      ? 72 + spdNorm * 235 + rpmNorm * 45
      : (isTuk ? 26 + rpmNorm * 102 : 44 + rpmNorm * 112) * pitchScale;

    this.oscSub.frequency.setTargetAtTime(fundamental * 0.5, now, 0.04);
    this.oscMain.frequency.setTargetAtTime(fundamental, now, 0.04);
    this.oscDetune.frequency.setTargetAtTime(fundamental * (isEv ? 1.003 : 1.006), now, 0.04);
    this.oscDetune.detune.setTargetAtTime(detuneCents, now, 0.05);
    this.oscHarm.frequency.setTargetAtTime(fundamental * harmRatio, now, 0.04);

    // Exhaust growl filter opens with throttle + RPM (or smooth EV inverter sweep)
    const cutoff = isEv
      ? 480 + spdNorm * 1400 + (gas ? 320 : 0)
      : isTuk
        ? 340 + rpmNorm * 1150 + (gas ? 480 : 0)
        : 260 + rpmNorm * 820 + (gas ? 360 : 0) + (nitro ? 260 : 0);
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.075);
    this.filter.Q.setTargetAtTime(isTuk ? 1.75 : gas ? 1.05 : 0.82, now, 0.08);
    if (this.midBodyFilter) {
      this.midBodyFilter.frequency.setTargetAtTime(midFreq + rpmNorm * 160, now, 0.06);
    }

    const engLevel = isEv
      ? 0.008 + spdNorm * 0.038 + (gas || isBraking ? 0.022 : 0)
      : 0.032 + rpmNorm * 0.055 + (gas ? 0.046 : 0) + (nitro ? 0.018 : 0);
    this.engineGain.gain.setTargetAtTime(engLevel, now, 0.075);

    // Turbo / supercharger / EV dual-inverter whine
    if (this.oscTurbo && this.turboGain) {
      const turboFreq = isEv
        ? 380 + spdNorm * 1750 + (isBraking && speedMs > 3 ? -120 : 0)
        : this.engineType === 'v8_sc'
          ? 780 + rpmNorm * 2200
          : this.engineType === 'diesel_turbo'
            ? 1100 + rpmNorm * 2700
            : 1350 + rpmNorm * 3100;
      if (this.turboFilter) {
        this.turboFilter.frequency.setTargetAtTime(Math.max(420, turboFreq * 1.1), now, 0.06);
      }
      this.oscTurbo.frequency.setTargetAtTime(Math.max(180, turboFreq), now, 0.06);
      const evActive = isEv && speedMs > 1.8 && (gas || isBraking);
      const tVol = evActive
        ? turboAmt * (0.35 + spdNorm * 0.65)
        : (gas || nitro) && rpmNorm > (this.engineType === 'diesel_turbo' ? 0.16 : 0.25)
          ? turboAmt * Math.min(1, (rpmNorm - 0.15) * 1.35)
          : 0;
      this.turboGain.gain.setTargetAtTime(tVol, now, 0.08);
    }

    // Realistic dual-band tire screech (damped gently on sand/wet)
    const slipClamped = Math.min(1, Math.max(0, tireSlip));
    const asphaltSlipScale = surface === 'sand' ? 0.18 : Math.max(0.42, 1 - wetness * 0.55);
    if (this.screechGain) {
      this.screechGain.gain.setTargetAtTime(slipClamped * 0.068 * asphaltSlipScale, now, 0.045);
    }
    if (this.screechHiGain) {
      const hiAmt = Math.max(0, slipClamped - 0.22) * 0.055 * asphaltSlipScale;
      this.screechHiGain.gain.setTargetAtTime(hiAmt, now, 0.045);
    }

    // Desert sand / gravel granular crunch under tires
    if (this.sandGain && this.sandFilter) {
      const sandActive = surface === 'sand' && speedMs > 1.5;
      const sandNorm = Math.min(1, speedMs / 30);
      this.sandFilter.frequency.setTargetAtTime(420 + sandNorm * 580 + slipClamped * 260, now, 0.05);
      this.sandGain.gain.setTargetAtTime(sandActive ? (0.032 + sandNorm * 0.062 + slipClamped * 0.035) : 0, now, 0.06);
    }

    // Wet asphalt water tire spray hiss
    if (this.wetGain && this.wetFilter) {
      const wetStrength = surface === 'sand' ? 0 : Math.min(1, Math.max(0, wetness));
      const wetActive = wetStrength > 0.12 && speedMs > 4;
      const wetNorm = Math.min(1, speedMs / 38);
      this.wetFilter.frequency.setTargetAtTime(1850 + wetNorm * 1600, now, 0.06);
      this.wetGain.gain.setTargetAtTime(wetActive ? wetStrength * wetNorm * 0.072 : 0, now, 0.07);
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
      this.windGain.gain.setTargetAtTime(windNorm * windNorm * 0.082, now, 0.09);
    }

    // Tire-road rolling texture: soft on asphalt, distinct from sand/wet tire effects.
    if (this.roadGain && this.roadFilter) {
      const rollNorm = Math.min(1, Math.max(0, speedMs / 52));
      const paved = surface === 'asphalt';
      this.roadFilter.frequency.setTargetAtTime(420 + rollNorm * 980, now, 0.08);
      this.roadGain.gain.setTargetAtTime(paved ? rollNorm * rollNorm * 0.028 : 0, now, 0.11);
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
      g.connect(this.comp || this.masterGain);
      src.start(now, Math.random() * 0.8, 0.13);
    } catch {
      // ignore
    }
  }

  playTurboBlowOff(intensity = 0.75) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro' || this.engineType === 'tuktuk_2s') return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.2, Math.max(0.25, intensity));
      const pulses = [0, 0.065, 0.13];
      pulses.forEach((offset, idx) => {
        if (!this.ctx || !this.noiseBuf || !this.masterGain) return;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200 - idx * 450, now + offset);
        bp.frequency.exponentialRampToValueAtTime(1400, now + offset + 0.075);
        bp.Q.value = 3.6;
        const g = this.ctx.createGain();
        const peak = 0.075 * str * (1 - idx * 0.28);
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(peak, now + offset + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
        src.connect(bp);
        bp.connect(g);
        g.connect(this.comp || this.masterGain);
        src.start(now + offset, Math.random() * 0.9, 0.09);
      });
    } catch {
      // ignore
    }
  }

  playExhaustCrackle(count = 3) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    if (this.engineType === 'ev_metro') return;
    try {
      const now = this.ctx.currentTime;
      const pops = Math.min(5, Math.max(1, count));
      let offset = 0;
      for (let i = 0; i < pops; i++) {
        offset += i === 0 ? 0 : 0.048 + Math.random() * 0.055;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(190 + Math.random() * 210, now + offset);
        bp.Q.value = 1.6;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.095 * (1 - i * 0.14), now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);
        src.connect(bp);
        bp.connect(g);
        g.connect(this.comp || this.masterGain);
        src.start(now + offset, Math.random() * 0.9, 0.075);
      }
    } catch {
      // ignore
    }
  }

  playSuspensionThump(strength = 0.6) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.4, Math.max(0.2, strength));
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(76 + str * 14, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.18);
      g.gain.setValueAtTime(Math.min(0.32, 0.18 * str), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g);
      g.connect(this.comp || this.masterGain);
      osc.start(now);
      osc.stop(now + 0.22);

      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(240, now);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.11 * str, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(lp);
        lp.connect(ng);
        ng.connect(this.comp || this.masterGain);
        src.start(now, Math.random() * 0.7, 0.15);
      }
    } catch {
      // ignore
    }
  }

  playNearMissWhoosh(speedFactor = 0.8) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.3, Math.max(0.35, speedFactor));
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450 * str, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.24);
      bp.Q.value = 1.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.17 * str, now + 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.comp || this.masterGain);
      src.start(now, Math.random() * 0.6, 0.28);
    } catch {
      // ignore
    }
  }

  playNitroIgnite() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g);
      g.connect(this.comp || this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);

      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(420, now);
        bp.frequency.exponentialRampToValueAtTime(1600, now + 0.18);
        bp.Q.value = 1.2;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.001, now);
        ng.gain.linearRampToValueAtTime(0.16, now + 0.03);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.comp || this.masterGain);
        src.start(now, Math.random() * 0.5, 0.27);
      }
    } catch {
      // ignore
    }
  }

  private monsterRumble: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;

  /** Continuous low growl that gets louder as the monster gets closer (0..1). */
  setMonsterProximity(level: number) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const ctx = this.ctx;
      if (!this.monsterRumble) {
        const osc = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 220;
        osc.type = 'sawtooth';
        osc2.type = 'square';
        osc.frequency.value = 38;
        osc2.frequency.value = 57;
        gain.gain.value = 0;
        osc.connect(lp);
        osc2.connect(lp);
        lp.connect(gain);
        gain.connect(this.comp || this.masterGain);
        osc.start();
        osc2.start();
        this.monsterRumble = { osc, osc2, gain };
      }
      const t = ctx.currentTime;
      const l = Math.max(0, Math.min(1, level));
      this.monsterRumble.gain.gain.setTargetAtTime(l * 0.24, t, 0.15);
      this.monsterRumble.osc.frequency.setTargetAtTime(34 + l * 16 + Math.random() * 3, t, 0.1);
      this.monsterRumble.osc2.frequency.setTargetAtTime(51 + l * 22 + Math.random() * 4, t, 0.1);
    } catch {
      // ignore
    }
  }

  stopMonsterAudio() {
    if (!this.monsterRumble || !this.ctx) return;
    try {
      this.monsterRumble.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      const r = this.monsterRumble;
      window.setTimeout(() => {
        try { r.osc.stop(); r.osc2.stop(); } catch { /* ignore */ }
      }, 600);
    } catch {
      // ignore
    }
    this.monsterRumble = null;
  }

  /** Terrifying roar: distorted growl + falling shriek + wet noise rasp. */
  playMonsterRoar(power = 1) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const p = Math.max(0.25, Math.min(1.2, power));
      const dur = 2.25 + p * 0.55;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * 5.5);
      }
      shaper.curve = curve;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, now);
      out.gain.exponentialRampToValueAtTime(0.58 * p, now + 0.12);
      out.gain.setValueAtTime(0.58 * p, now + dur * 0.55);
      out.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      shaper.connect(out);
      out.connect(this.comp || this.masterGain);

      // Deep growl with fast tremolo
      const growl = ctx.createOscillator();
      growl.type = 'sawtooth';
      growl.frequency.setValueAtTime(48, now);
      growl.frequency.linearRampToValueAtTime(82, now + dur * 0.35);
      growl.frequency.linearRampToValueAtTime(36, now + dur);
      const trem = ctx.createOscillator();
      const tremG = ctx.createGain();
      trem.frequency.value = 18;
      tremG.gain.value = 16;
      trem.connect(tremG);
      tremG.connect(growl.frequency);
      const gg = ctx.createGain();
      gg.gain.value = 0.9;
      growl.connect(gg);
      gg.connect(shaper);

      // Screech that rises then drops
      const scr = ctx.createOscillator();
      scr.type = 'sawtooth';
      scr.frequency.setValueAtTime(520, now);
      scr.frequency.exponentialRampToValueAtTime(1750, now + dur * 0.3);
      scr.frequency.exponentialRampToValueAtTime(380, now + dur);
      const vib = ctx.createOscillator();
      const vibG = ctx.createGain();
      vib.frequency.value = 34;
      vibG.gain.value = 90;
      vib.connect(vibG);
      vibG.connect(scr.frequency);
      const sg = ctx.createGain();
      sg.gain.value = 0.27;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1300;
      bp.Q.value = 0.9;
      scr.connect(bp);
      bp.connect(sg);
      sg.connect(shaper);

      // Rasping breath noise
      if (this.noiseBuf) {
        const nz = ctx.createBufferSource();
        nz.buffer = this.noiseBuf;
        nz.loop = true;
        const nbp = ctx.createBiquadFilter();
        nbp.type = 'bandpass';
        nbp.frequency.setValueAtTime(900, now);
        nbp.frequency.linearRampToValueAtTime(2600, now + dur * 0.4);
        nbp.Q.value = 1.4;
        const ng = ctx.createGain();
        ng.gain.value = 0.36;
        nz.connect(nbp);
        nbp.connect(ng);
        ng.connect(shaper);
        nz.start(now);
        nz.stop(now + dur + 0.05);
      }
      growl.start(now);
      scr.start(now);
      trem.start(now);
      vib.start(now);
      [growl, scr, trem, vib].forEach((o) => o.stop(now + dur + 0.05));
    } catch {
      // ignore
    }
  }

  /** Fast air whoosh for the monster's swing. */
  playMonsterWhoosh() {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(300, now);
      bp.frequency.exponentialRampToValueAtTime(1800, now + 0.4);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.45, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.comp || this.masterGain);
      src.start(now, Math.random() * 0.5, 0.6);
    } catch {
      // ignore
    }
  }

  /** Heavy footstep thud, volume 0..1. */
  playMonsterStomp(vol = 0.6) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(70, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.22);
      g.gain.setValueAtTime(Math.min(0.55, 0.5 * vol), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch {
      // ignore
    }
  }

  playScrape(strength = 0.5) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const str = Math.min(1.2, Math.max(0.2, strength));
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350 + Math.random() * 650, now);
      bp.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.085 * str, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.comp || this.masterGain);
      src.start(now, Math.random() * 0.7, 0.13);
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

  playHorn(isDouble = true, variant: HornType = 'sport') {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const dest = this.comp || this.masterGain;

      if (variant === 'microbus') {
        // Cheerful iconic 3-note Egyptian microbus melody ("ta-ta-taaa")
        const steps = isDouble
          ? [
              { t: 0, dur: 0.11, f1: 523.25, f2: 659.25 },
              { t: 0.14, dur: 0.11, f1: 587.33, f2: 739.99 },
              { t: 0.28, dur: 0.26, f1: 659.25, f2: 830.61 },
            ]
          : [{ t: 0, dur: 0.28, f1: 587.33, f2: 739.99 }];
        for (const st of steps) {
          for (const freq of [st.f1, st.f2]) {
            const osc = this.ctx.createOscillator();
            const flt = this.ctx.createBiquadFilter();
            const g = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freq, now + st.t);
            flt.type = 'lowpass';
            flt.frequency.setValueAtTime(1950, now + st.t);
            g.gain.setValueAtTime(0.001, now + st.t);
            g.gain.linearRampToValueAtTime(0.088, now + st.t + 0.012);
            g.gain.setValueAtTime(0.082, now + st.t + st.dur - 0.02);
            g.gain.exponentialRampToValueAtTime(0.001, now + st.t + st.dur);
            osc.connect(flt);
            flt.connect(g);
            g.connect(dest);
            osc.start(now + st.t);
            osc.stop(now + st.t + st.dur + 0.02);
          }
        }
        return;
      }

      const freqs =
        variant === 'tuktuk'
          ? [659.25, 830.61]
          : variant === 'heavy'
            ? [185.0, 233.08]
            : variant === 'emergency'
              ? [220.0, 277.18]
              : [392, 493.88];
      const lpFreq = variant === 'tuktuk' ? 2400 : variant === 'heavy' ? 1100 : 1600;
      const durBase = variant === 'tuktuk' ? 0.1 : variant === 'heavy' ? 0.24 : 0.14;
      const bursts = isDouble ? [0, durBase + 0.07] : [0];

      for (const offset of bursts) {
        const dur = isDouble ? durBase : durBase * 2.1;
        for (const freq of freqs) {
          const osc = this.ctx.createOscillator();
          const flt = this.ctx.createBiquadFilter();
          const g = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + offset);
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(lpFreq, now + offset);
          g.gain.setValueAtTime(0.001, now + offset);
          g.gain.linearRampToValueAtTime(variant === 'heavy' ? 0.11 : 0.095, now + offset + 0.014);
          g.gain.setValueAtTime(variant === 'heavy' ? 0.105 : 0.09, now + offset + dur - 0.025);
          g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(flt);
          flt.connect(g);
          g.connect(dest);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        }
      }

      if (variant === 'emergency') {
        const chirp = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        chirp.type = 'triangle';
        chirp.frequency.setValueAtTime(740, now + 0.34);
        chirp.frequency.linearRampToValueAtTime(1180, now + 0.44);
        chirp.frequency.linearRampToValueAtTime(760, now + 0.54);
        cg.gain.setValueAtTime(0.001, now + 0.34);
        cg.gain.linearRampToValueAtTime(0.085, now + 0.36);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        chirp.connect(cg);
        cg.connect(dest);
        chirp.start(now + 0.34);
        chirp.stop(now + 0.58);
      }
    } catch {
      // ignore
    }
  }

  playTrafficBeep(kind: 'sedan' | 'tuktuk' | 'heavy' = 'sedan') {
    if (!this.ctx || !this.masterGain || this.muted) return;
    try {
      const now = this.ctx.currentTime;
      const dest = this.comp || this.masterGain;
      const pair = kind === 'tuktuk' ? [680, 860] : kind === 'heavy' ? [196, 246.94] : [415.3, 523.25];
      const dur = kind === 'tuktuk' ? 0.09 : 0.14;
      for (const freq of pair) {
        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(kind === 'heavy' ? 980 : 1500, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.048, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(flt);
        flt.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + dur + 0.02);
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
