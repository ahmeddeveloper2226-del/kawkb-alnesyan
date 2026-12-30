/**
 * Background music, chosen by where the reader is in the novel:
 *  - 'chapters': the mix for the chapters before the journey (streamed, loops from the start).
 *  - 'theme':    the orchestral track (starts at 0:17, loops from 0:17), used from the chapter
 *    "الرحلة إلى كوكب النسيان" onward.
 * The two cross-fade, and each resumes where it left off. Browsers only allow sound after an
 * interaction, so if autoplay is blocked the music starts on the first click / tap / key press.
 */
export type MusicTrack = 'chapters' | 'theme';

interface Player {
  url: string;
  /** Seconds skipped at the beginning (also when it loops). */
  startAt: number;
  el: HTMLAudioElement | null;
  /** Only on iPhone/iPad, where a page can't change an audio element's volume directly. */
  gain: GainNode | null;
  /** Fade position 0–1, multiplied by the reader's volume. */
  level: number;
  fade: number;
}

// Versioned by hand (not per build) so a site update doesn't make readers download the music
// again: bump ?v= only when the file itself changes.
const players: Record<MusicTrack, Player> = {
  chapters: { url: `${import.meta.env.BASE_URL}audio/chapters.mp3?v=2`, startAt: 0, el: null, gain: null, level: 0, fade: 0 },
  theme: { url: `${import.meta.env.BASE_URL}audio/theme.mp3?v=2`, startAt: 17, el: null, gain: null, level: 0, fade: 0 },
};
const PREF_KEY = 'kawkab-music';
const VOLUME_KEY = 'kawkab-volume';
const DEFAULT_VOLUME = 0.9;

function readVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    const v = raw === null ? NaN : Number(raw);
    return v >= 0 && v <= 1 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}
let volume = readVolume(); // slider position, 0–1
let audioCtx: AudioContext | null = null;

function applyVolume(p: Player) {
  // Hearing is not linear: the curve makes the slider feel even from bottom to top.
  const v = Math.max(0, Math.min(1, p.level * Math.pow(volume, 1.5)));
  if (p.gain) p.gain.gain.value = v;
  else if (p.el) p.el.volume = v;
}

/** iPhone/iPad ignore element.volume, so there the sound goes through a gain node instead. */
function routeThroughGain(p: Player, a: HTMLAudioElement) {
  a.volume = 0.5;
  if (Math.abs(a.volume - 0.5) < 0.01 || typeof AudioContext === 'undefined') return;
  audioCtx ??= new AudioContext();
  p.gain = audioCtx.createGain();
  audioCtx.createMediaElementSource(a).connect(p.gain);
  p.gain.connect(audioCtx.destination);
}

let wanted = false; // user preference + started
let track: MusicTrack = 'chapters';
let gestureHooked = false;

function element(p: Player): HTMLAudioElement {
  if (!p.el) {
    const a = new Audio();
    a.src = p.startAt ? `${p.url}#t=${p.startAt}` : p.url;
    a.loop = false; // looped manually so every repeat also skips the intro
    a.preload = 'none'; // nothing is downloaded until the track is needed
    routeThroughGain(p, a);
    a.addEventListener('ended', () => {
      a.currentTime = p.startAt;
      void a.play().catch(() => {});
    });
    a.addEventListener('loadedmetadata', () => {
      if (a.currentTime < p.startAt) a.currentTime = p.startAt;
    });
    p.el = a;
    applyVolume(p); // silent until it fades in
  }
  return p.el;
}

function fadeTo(p: Player, target: number, ms: number, done?: () => void) {
  element(p);
  cancelAnimationFrame(p.fade);
  const from = p.level;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    p.level = from + (target - from) * k * k * (3 - 2 * k);
    applyVolume(p);
    if (k < 1) p.fade = requestAnimationFrame(step);
    else done?.();
  };
  p.fade = requestAnimationFrame(step);
}

function fadeOut(p: Player, ms: number) {
  if (p.el && !p.el.paused) fadeTo(p, 0, ms, () => p.el?.pause());
}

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
  const now = track;
  const p = players[now];
  fadeOut(players[now === 'theme' ? 'chapters' : 'theme'], 2500);
  try {
    const playing = element(p).play();
    if (audioCtx && audioCtx.state !== 'running') void audioCtx.resume().catch(() => {});
    await playing;
  } catch {
    // autoplay blocked: start on the first interaction (ignore if the reader already moved on)
    if (wanted && track === now && !document.hidden) hookFirstGesture();
    return;
  }
  // The reader may have switched track, muted or left the tab while it was loading.
  if (!wanted || document.hidden) p.el?.pause();
  else if (track === now) fadeTo(p, 1, p.level > 0.5 ? 400 : 2500);
  else fadeOut(p, 300);
}

export function musicPreference(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function musicVolume(): number {
  return volume;
}

/** Reader's volume slider (0–1): heard immediately and remembered for the next visit. */
export function setMusicVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  Object.values(players).forEach(applyVolume);
  try {
    localStorage.setItem(VOLUME_KEY, String(volume));
  } catch {
    // ignore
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
  if (on) void playCurrent();
  else Object.values(players).forEach((p) => fadeOut(p, 700));
}

/** Stop for this visit only; the reader's own choice stays as it is. */
export function silenceMusic() {
  wanted = false;
  started = true;
  Object.values(players).forEach((p) => fadeOut(p, 700));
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
}

// Silent while the tab / phone screen is away, back when the reader returns.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) Object.values(players).forEach((p) => p.el?.pause());
  else if (wanted) void playCurrent();
});
