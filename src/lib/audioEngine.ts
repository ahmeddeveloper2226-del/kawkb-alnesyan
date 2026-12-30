/**
 * Cinema-grade procedural Web Audio API sound engine — zero external MP3 dependencies.
 * Features:
 *  - Procedural stereo cosmic convolution reverb impulse response
 *  - Evolving sci-fi deep-space ambient score (warm detuned pad progression, sub breath, solar wind, distant shimmer chimes)
 *  - Realistic 3-stage stereo-panned physical paper page-flip foley (finger lift -> curved parchment whoosh -> settling thump)
 *  - Deep hardcover book opening resonance
 *  - Crystalline unlock harmonic chord
 */

const CHORD_PROGRESSION = [
  // Dm(add9)
  [73.42, 110.0, 146.83, 174.61, 220.0, 329.63],
  // Bbmaj7
  [58.27, 116.54, 146.83, 174.61, 220.0, 293.66],
  // Csus2
  [65.41, 130.81, 146.83, 196.0, 261.63, 293.66],
  // Am7
  [55.0, 110.0, 164.81, 196.0, 261.63, 329.63],
];

class CosmicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private padOscs: { osc: OscillatorNode; gain: GainNode; layer: number }[] = [];
  private windNode: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;
  private chordTimer: number | null = null;
  private shimmerTimer: number | null = null;
  private chordIndex = 0;
  private paperNoise: AudioBuffer | null = null;
  private windNoise: AudioBuffer | null = null;
  private enabled = false;
  private ambianceActive = false;

  /** Starting audio takes a moment, so it is done while nothing moves, never as the book opens. */
  public prepare(): void {
    if (!this.ctx && navigator.userActivation?.hasBeenActive !== false) this.ensureContext();
  }

  /**
   * The blocked reader's warning, heard once, `delayMs` from now. A browser may keep a page silent
   * until it is touched: then it is heard at the first touch after that. Returns a cancel function.
   */
  public playWarning(delayMs: number): () => void {
    const load = () => {
      const f = fetch(`${import.meta.env.BASE_URL}audio/warning.mp3?v=1`).then((r) => {
        if (!r.ok) throw new Error('warning sound missing');
        return r.arrayBuffer();
      });
      f.catch(() => {}); // handled when it is time to play
      return f;
    };
    let file = load();
    let due = false;
    let over = false;
    let cancelled = false;
    let timer = 0;
    let source: AudioBufferSourceNode | null = null;
    const tryPlay = async () => {
      if (!due || over || document.hidden) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state !== 'running') {
        ctx.onstatechange = () => void tryPlay();
        return;
      }
      over = true;
      try {
        const buffer = await ctx.decodeAudioData(await file);
        if (cancelled) return;
        source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start();
      } catch {
        // the connection dropped: try again shortly
        if (cancelled) return;
        over = false;
        file = load();
        timer = window.setTimeout(() => void tryPlay(), 2500);
      }
    };
    const onTouch = () => {
      this.ensureContext(); // allows sound from now on, also when the moment has not come yet
      void tryPlay();
    };
    const onVisible = () => void tryPlay();
    const touches = ['pointerup', 'touchend', 'keydown'] as const;
    touches.forEach((t) => window.addEventListener(t, onTouch, true));
    document.addEventListener('visibilitychange', onVisible);
    timer = window.setTimeout(() => {
      due = true;
      void tryPlay();
    }, delayMs);
    return () => {
      cancelled = over = true;
      window.clearTimeout(timer);
      touches.forEach((t) => window.removeEventListener(t, onTouch, true));
      document.removeEventListener('visibilitychange', onVisible);
      source?.stop();
    };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      // Master bus with gentle limiter-like headroom
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.02;
      comp.release.value = 0.25;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.78;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);

      // Generated stereo hall/cosmic reverb impulse
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createCosmicImpulse(this.ctx, 3.8, 2.6);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.42;
      this.reverbNode.connect(this.reverbSend);
      this.reverbSend.connect(this.masterGain);

      this.paperNoise = this.createPaperNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createCosmicImpulse(
    ctx: AudioContext,
    duration: number,
    decay: number
  ): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let prev = 0;
      let env = 0;
      for (let i = 0; i < len; i++) {
        if ((i & 31) === 0) env = Math.pow(1 - i / len, decay) * (1 - Math.exp(-i / (rate * 0.04)));
        const raw = (Math.random() * 2 - 1) * env;
        // Soften highs inside the reverb tail for a lush cinematic hall
        prev = prev * 0.62 + raw * 0.38;
        data[i] = prev * 0.9;
      }
    }
    return buffer;
  }

  private createPaperNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 1.5);
    const buffer = ctx.createBuffer(1, len, rate);
    const data = buffer.getChannelData(0);
    // Textured fiber noise combining crisp highs and warm mids
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.994 * b0 + white * 0.055;
      b1 = 0.96 * b1 + white * 0.12;
      b2 = 0.85 * b2 + white * 0.18;
      // Subtle paper fiber grain modulation
      const grain = 0.72 + 0.28 * Math.sin(i * 0.017) * Math.cos(i * 0.041);
      data[i] = (b0 * 0.35 + b1 * 0.45 + b2 * 0.4 + white * 0.32) * grain;
    }
    return buffer;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        data[i] = (b0 + b1 + b2 + b3 + w * 0.08) * 0.18;
      }
    }
    return buffer;
  }

  /** Page-turn / book sounds only (the background score is handled by music.ts). */
  public setSfx(on: boolean): void {
    this.enabled = on;
    if (!on) this.stopAmbiance();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(nextState?: boolean): boolean {
    const target = nextState !== undefined ? nextState : !this.enabled;
    this.enabled = target;
    if (this.enabled) {
      this.startAmbiance();
    } else {
      this.stopAmbiance();
    }
    return this.enabled;
  }

  public startAmbiance(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.reverbNode || this.ambianceActive) return;

    const now = ctx.currentTime;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.exponentialRampToValueAtTime(0.24, now + 2.8);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(480, now);
    padFilter.Q.value = 0.65;

    // Slow cosmic breathing filter sweep
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.065;
    lfoGain.gain.value = 210;
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();

    padFilter.connect(padGain);
    padGain.connect(this.masterGain);
    // Lush reverb wash on the space pads
    padGain.connect(this.reverbNode);

    this.padGain = padGain;
    this.padFilter = padFilter;
    this.padOscs = [];

    const initialChord = CHORD_PROGRESSION[this.chordIndex];
    initialChord.forEach((freq, idx) => {
      // Double-oscillator detuned stereo pair per note for rich analog cinema width
      const detunes = idx === 0 ? [0] : [-7, 7];
      detunes.forEach((detune, pairIdx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : idx >= 4 ? 'triangle' : 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = detune;

        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.22 : idx >= 4 ? 0.025 : 0.032;

        const panner = ctx.createStereoPanner();
        panner.pan.value = detunes.length === 1 ? 0 : pairIdx === 0 ? -0.52 : 0.52;

        osc.connect(g);
        g.connect(panner);
        panner.connect(padFilter);
        osc.start();
        this.padOscs.push({ osc, gain: g, layer: idx });
      });
    });

    // Subtle airy solar-wind atmospheric layer
    this.windNoise ??= this.createPinkNoiseBuffer(ctx, 6.0);
    if (this.windNoise) {
      const wind = ctx.createBufferSource();
      wind.buffer = this.windNoise;
      wind.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 260;
      windFilter.Q.value = 0.55;

      const windLfo = ctx.createOscillator();
      const windLfoGain = ctx.createGain();
      windLfo.frequency.value = 0.045;
      windLfoGain.gain.value = 140;
      windLfo.connect(windLfoGain);
      windLfoGain.connect(windFilter.frequency);
      windLfo.start();

      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0.0001, now);
      windGain.gain.exponentialRampToValueAtTime(0.11, now + 3.2);

      wind.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.masterGain);
      windGain.connect(this.reverbNode);
      wind.start();

      this.windNode = wind;
      this.windGain = windGain;
    }

    // Smooth harmonic progression morph every 9.5 seconds
    this.chordTimer = window.setInterval(() => {
      if (!this.ctx || !this.ambianceActive) return;
      this.chordIndex = (this.chordIndex + 1) % CHORD_PROGRESSION.length;
      const nextChord = CHORD_PROGRESSION[this.chordIndex];
      const t = this.ctx.currentTime;
      for (const entry of this.padOscs) {
        const targetFreq = nextChord[entry.layer] ?? nextChord[0];
        entry.osc.frequency.cancelScheduledValues(t);
        entry.osc.frequency.setValueAtTime(entry.osc.frequency.value, t);
        entry.osc.frequency.exponentialRampToValueAtTime(targetFreq, t + 4.8);
      }
    }, 9500);

    // Occasional distant crystalline cosmic shimmer star note
    this.shimmerTimer = window.setInterval(() => {
      if (!this.ctx || !this.reverbNode || !this.ambianceActive) return;
      const pool = [587.33, 659.25, 880.0, 987.77, 1174.66];
      const freq = pool[Math.floor(Math.random() * pool.length)];
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.022, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.4);
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.2 - 0.6;
      osc.connect(g);
      g.connect(pan);
      pan.connect(this.reverbNode);
      osc.start(t);
      osc.stop(t + 4.6);
    }, 6400);

    this.ambianceActive = true;
  }

  public stopAmbiance(): void {
    if (!this.ctx || !this.ambianceActive) return;
    const now = this.ctx.currentTime;
    this.ambianceActive = false;

    if (this.chordTimer) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.shimmerTimer) {
      window.clearInterval(this.shimmerTimer);
      this.shimmerTimer = null;
    }

    if (this.padGain) {
      this.padGain.gain.cancelScheduledValues(now);
      this.padGain.gain.setValueAtTime(Math.max(0.0001, this.padGain.gain.value), now);
      this.padGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    }
    if (this.windGain) {
      this.windGain.gain.cancelScheduledValues(now);
      this.windGain.gain.setValueAtTime(Math.max(0.0001, this.windGain.gain.value), now);
      this.windGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    }

    const oldOscs = [...this.padOscs];
    const oldWind = this.windNode;
    this.padOscs = [];
    this.windNode = null;
    this.padGain = null;
    this.padFilter = null;
    this.windGain = null;

    window.setTimeout(() => {
      oldOscs.forEach(({ osc }) => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });
      try {
        oldWind?.stop();
        oldWind?.disconnect();
      } catch {
        // ignore
      }
    }, 1000);
  }

  /**
   * Realistic 3-stage stereo-panned physical paper page flip foley:
   * 1. Crisp finger-lift snap
   * 2. Curved sweeping mid-air parchment rustle (pans Left -> Right matching RTL turn)
   * 3. Soft settling paper touch against the opposite page stack
   */
  public playPageFlip(direction: 'next' | 'prev' = 'next'): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.paperNoise || !this.reverbNode) return;

    const now = ctx.currentTime;
    const startPan = direction === 'next' ? -0.45 : 0.45;
    const endPan = direction === 'next' ? 0.48 : -0.48;

    // Stage 1: crisp initial lift tick
    const liftSrc = ctx.createBufferSource();
    liftSrc.buffer = this.paperNoise;
    const liftHp = ctx.createBiquadFilter();
    liftHp.type = 'highpass';
    liftHp.frequency.value = 1800;
    const liftEnv = ctx.createGain();
    liftEnv.gain.setValueAtTime(0.0001, now);
    liftEnv.gain.linearRampToValueAtTime(0.18, now + 0.018);
    liftEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    const liftPan = ctx.createStereoPanner();
    liftPan.pan.value = startPan;
    liftSrc.connect(liftHp);
    liftHp.connect(liftEnv);
    liftEnv.connect(liftPan);
    liftPan.connect(this.masterGain);
    liftSrc.start(now, Math.random() * 0.4, 0.12);

    // Stage 2: curved mid-air parchment sweep
    const sweepSrc = ctx.createBufferSource();
    sweepSrc.buffer = this.paperNoise;
    const sweepBp = ctx.createBiquadFilter();
    sweepBp.type = 'bandpass';
    sweepBp.frequency.setValueAtTime(760, now + 0.03);
    sweepBp.frequency.exponentialRampToValueAtTime(2850, now + 0.22);
    sweepBp.frequency.exponentialRampToValueAtTime(1050, now + 0.56);
    sweepBp.Q.value = 0.85;

    const sweepEnv = ctx.createGain();
    sweepEnv.gain.setValueAtTime(0.0001, now + 0.02);
    sweepEnv.gain.linearRampToValueAtTime(0.36, now + 0.12);
    sweepEnv.gain.exponentialRampToValueAtTime(0.22, now + 0.34);
    sweepEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.64);

    const sweepPan = ctx.createStereoPanner();
    sweepPan.pan.setValueAtTime(startPan, now + 0.02);
    sweepPan.pan.linearRampToValueAtTime(endPan, now + 0.58);

    sweepSrc.connect(sweepBp);
    sweepBp.connect(sweepEnv);
    sweepEnv.connect(sweepPan);
    sweepPan.connect(this.masterGain);
    sweepPan.connect(this.reverbNode);
    sweepSrc.start(now + 0.02, Math.random() * 0.3, 0.68);

    // Stage 3: soft low settling thump on opposite paper block
    const settleSrc = ctx.createBufferSource();
    settleSrc.buffer = this.paperNoise;
    const settleLp = ctx.createBiquadFilter();
    settleLp.type = 'lowpass';
    settleLp.frequency.setValueAtTime(520, now + 0.44);
    settleLp.frequency.exponentialRampToValueAtTime(180, now + 0.62);
    const settleEnv = ctx.createGain();
    settleEnv.gain.setValueAtTime(0.0001, now + 0.42);
    settleEnv.gain.linearRampToValueAtTime(0.22, now + 0.46);
    settleEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.66);
    const settlePan = ctx.createStereoPanner();
    settlePan.pan.value = endPan;

    settleSrc.connect(settleLp);
    settleLp.connect(settleEnv);
    settleEnv.connect(settlePan);
    settlePan.connect(this.masterGain);
    settlePan.connect(this.reverbNode);
    settleSrc.start(now + 0.42, Math.random() * 0.5, 0.28);
  }

  public playBookOpen(): void {
    if (!this.enabled || !this.ctx) return; // not ready: skip the sound rather than freeze the book
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.reverbNode) return;

    const now = ctx.currentTime;
    // Deep cinematic bass swell echoing hardcover opening
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(55, now);
    sub.frequency.exponentialRampToValueAtTime(110, now + 1.15);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.exponentialRampToValueAtTime(0.22, now + 0.28);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.75);
    sub.connect(subEnv);
    subEnv.connect(this.masterGain);
    subEnv.connect(this.reverbNode);
    sub.start(now);
    sub.stop(now + 1.8);

    // Delayed rich page rustle as the front cover clears the block
  }

  public playUnlockChime(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.reverbNode) return;

    const now = ctx.currentTime;
    const notes = [293.66, 440.0, 587.33, 659.25, 880.0];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const t = now + i * 0.095;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.085, t + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      const pan = ctx.createStereoPanner();
      pan.pan.value = -0.35 + i * 0.18;
      osc.connect(env);
      env.connect(pan);
      pan.connect(this.masterGain!);
      pan.connect(this.reverbNode!);
      osc.start(t);
      osc.stop(t + 2.0);
    });
  }
}

export const audioEngine = new CosmicAudioEngine();
