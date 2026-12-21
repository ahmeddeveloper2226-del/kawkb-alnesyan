/**
 * Background music, chosen by where the reader is in the novel:
 *  - 'ambient': an original generative score (Web Audio, no download) — slow warm minor chords
 *    with soft bell-like notes in a large echoing space; used for the chapters before the journey.
 *  - 'theme':   the uploaded orchestral track (streamed, starts at 0:17, loops from 0:17); used
 *    from the chapter "الرحلة إلى كوكب النسيان" onward.
 * Tracks cross-fade. Browsers only allow sound after an interaction, so if autoplay is blocked the
 * music starts on the first click / tap / key press.
 */
export type MusicTrack = 'ambient' | 'theme';

const THEME_URL = `${import.meta.env.BASE_URL}audio/theme.mp3?v=${__BUILD_ID__}`;
const PREF_KEY = 'kawkab-music';
const THEME_VOLUME = 0.5;
const AMBIENT_VOLUME = 0.42;
/** The theme's first 17 seconds are skipped (also when it loops). */
const START_AT = 17;

let wanted = false; // user preference + started
let track: MusicTrack = 'ambient';
let gestureHooked = false;

// ------------------------------------------------------------------ theme (streamed file)
let audio: HTMLAudioElement | null = null;
let themeFade = 0;

function themeEl(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.src = `${THEME_URL}#t=${START_AT}`; // media fragment: begin at 0:17
    audio.loop = false; // looped manually so every repeat also skips the intro
    audio.preload = 'none';
    audio.volume = 0;
    const a = audio;
    a.addEventListener('ended', () => {
      a.currentTime = START_AT;
      void a.play().catch(() => {});
    });
    a.addEventListener('loadedmetadata', () => {
      if (a.currentTime < START_AT) a.currentTime = START_AT;
    });
  }
  return audio;
}

function fadeTheme(target: number, ms: number, done?: () => void) {
  const a = themeEl();
  cancelAnimationFrame(themeFade);
  const from = a.volume;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (target - from) * k * k * (3 - 2 * k)));
    if (k < 1) themeFade = requestAnimationFrame(step);
    else done?.();
  };
  themeFade = requestAnimationFrame(step);
}

// ------------------------------------------------------------------ ambient (generative)
let ctx: AudioContext | null = null;
let ambientBus: GainNode | null = null;
let ambientTimer = 0;
let ambientRunning = false;

// D natural minor, voiced gently. Chords change every ~9 s; bells pick from the pentatonic subset.
const CHORDS: number[][] = [
  [50, 57, 62, 65], // Dm
  [46, 53, 58, 62], // Bb
  [41, 48, 53, 57], // F
  [43, 50, 55, 58], // Gm
  [45, 52, 57, 61], // A (sus-ish, resolves back)
];
const BELL_NOTES = [62, 65, 67, 69, 72, 74, 77, 79];
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const master = ctx.createGain();
  master.gain.value = 0;
  // synthetic hall reverb (decaying stereo noise)
  const len = Math.floor(ctx.sampleRate * 4.5);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  const verb = ctx.createConvolver();
  verb.buffer = ir;
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  const dry = ctx.createGain();
  dry.gain.value = 0.6;
  const bus = ctx.createGain(); // everything ambient goes here
  bus.connect(dry);
  bus.connect(verb);
  verb.connect(wet);
  dry.connect(master);
  wet.connect(master);
  master.connect(ctx.destination);
  ambientBus = bus;
  (ctx as AudioContext & { _master?: GainNode })._master = master;
  return ctx;
}

function ambientMaster(): GainNode | null {
  return ctx ? ((ctx as AudioContext & { _master?: GainNode })._master ?? null) : null;
}

function playPadChord(notes: number[], at: number, dur: number) {
  if (!ctx || !ambientBus) return;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(420, at);
  filt.frequency.linearRampToValueAtTime(900, at + dur * 0.5);
  filt.frequency.linearRampToValueAtTime(380, at + dur);
  filt.Q.value = 0.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(0.09, at + dur * 0.35);
  g.gain.linearRampToValueAtTime(0.0001, at + dur + 1.5);
  filt.connect(g);
  g.connect(ambientBus);
  for (const n of notes) {
    for (const det of [-6, 5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(n - 12);
      o.detune.value = det;
      o.connect(filt);
      o.start(at);
      o.stop(at + dur + 1.6);
    }
  }
}

function playBell(note: number, at: number, vel: number) {
  if (!ctx || !ambientBus) return;
  const f = mtof(note);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(0.07 * vel, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 3.2);
  g.connect(ambientBus);
  // soft electric-piano/bell: sine fundamental + quiet inharmonic partial
  const partials: [number, number][] = [
    [1, 1],
    [2.76, 0.18],
    [5.4, 0.05],
  ];
  for (const [mult, amp] of partials) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * mult;
    const pg = ctx.createGain();
    pg.gain.value = amp;
    o.connect(pg);
    pg.connect(g);
    o.start(at);
    o.stop(at + 3.3);
  }
}

let chordIdx = 0;
let nextChordAt = 0;
let nextBellAt = 0;

function ambientTick() {
  if (!ctx || !ambientRunning) return;
  const now = ctx.currentTime;
  const horizon = now + 1.5; // schedule a little ahead
  while (nextChordAt < horizon) {
    playPadChord(CHORDS[chordIdx % CHORDS.length], nextChordAt, 9);
    chordIdx++;
    nextChordAt += 9;
  }
  while (nextBellAt < horizon) {
    const n = BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)];
    playBell(n, nextBellAt, 0.55 + Math.random() * 0.45);
    if (Math.random() < 0.3) playBell(n - 12, nextBellAt + 0.02, 0.35);
    nextBellAt += 1.4 + Math.random() * 2.6;
  }
}

function fadeAmbient(target: number, seconds: number) {
  const m = ambientMaster();
  if (!ctx || !m) return;
  const now = ctx.currentTime;
  m.gain.cancelScheduledValues(now);
  m.gain.setValueAtTime(m.gain.value, now);
  m.gain.linearRampToValueAtTime(target, now + seconds);
}

async function startAmbient() {
  const c = ensureCtx();
  if (!c) return;
  if (c.state === 'suspended') await c.resume();
  if (c.state !== 'running') throw new Error('blocked');
  if (!ambientRunning) {
    ambientRunning = true;
    nextChordAt = c.currentTime + 0.1;
    nextBellAt = c.currentTime + 2.5;
    ambientTick();
    window.clearInterval(ambientTimer);
    ambientTimer = window.setInterval(ambientTick, 500);
  }
  fadeAmbient(AMBIENT_VOLUME, 4);
}

function stopAmbient(seconds = 2) {
  if (!ctx || !ambientRunning) return;
  fadeAmbient(0, seconds);
  window.setTimeout(() => {
    if (track === 'ambient' && wanted) return; // came back meanwhile
    ambientRunning = false;
    window.clearInterval(ambientTimer);
  }, seconds * 1000 + 200);
}

// ------------------------------------------------------------------ orchestration
function hookFirstGesture() {
  if (gestureHooked) return;
  gestureHooked = true;
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    window.removeEventListener('touchend', go, true);
    gestureHooked = false;
    if (wanted) void playCurrent();
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
  window.addEventListener('touchend', go, true);
}

async function playCurrent() {
  try {
    if (track === 'theme') {
      stopAmbient(2.5);
      const a = themeEl();
      await a.play();
      fadeTheme(THEME_VOLUME, 3500);
    } else {
      if (audio && !audio.paused) fadeTheme(0, 2500, () => audio?.pause());
      await startAmbient();
    }
  } catch {
    hookFirstGesture(); // autoplay blocked: start on the first interaction
  }
}

export function musicPreference(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Switch track (cross-fade) — called as the reader moves between parts of the novel. */
export function setMusicTrack(next: MusicTrack) {
  if (next === track) return;
  track = next;
  if (wanted) void playCurrent();
}

export function setMusic(on: boolean) {
  wanted = on;
  try {
    localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
  if (on) {
    void playCurrent();
  } else {
    if (audio && !audio.paused) fadeTheme(0, 700, () => audio?.pause());
    stopAmbient(0.8);
  }
}

let started = false;
/** Start the music (at touchdown) without competing with the first downloads. */
export function startMusicSoon(delayMs = 1500) {
  if (!musicPreference() || started) return;
  started = true;
  wanted = true;
  window.setTimeout(() => {
    if (wanted) void playCurrent();
  }, delayMs);
  document.addEventListener('visibilitychange', () => {
    if (!wanted) return;
    if (document.hidden) {
      audio?.pause();
      void ctx?.suspend();
    } else {
      void playCurrent();
    }
  });
}
