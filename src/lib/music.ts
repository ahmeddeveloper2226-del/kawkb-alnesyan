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
  volume: number;
  /** Seconds skipped at the beginning (also when it loops). */
  startAt: number;
  el: HTMLAudioElement | null;
  fade: number;
}

// Versioned by hand (not per build) so a site update doesn't make readers download the music
// again: bump ?v= only when the file itself changes.
const players: Record<MusicTrack, Player> = {
  chapters: { url: `${import.meta.env.BASE_URL}audio/chapters.mp3?v=1`, volume: 0.68, startAt: 0, el: null, fade: 0 },
  theme: { url: `${import.meta.env.BASE_URL}audio/theme.mp3?v=1`, volume: 0.68, startAt: 17, el: null, fade: 0 },
};
const PREF_KEY = 'kawkab-music';

let wanted = false; // user preference + started
let track: MusicTrack = 'chapters';
let gestureHooked = false;

function element(p: Player): HTMLAudioElement {
  if (!p.el) {
    const a = new Audio();
    a.src = p.startAt ? `${p.url}#t=${p.startAt}` : p.url;
    a.loop = false; // looped manually so every repeat also skips the intro
    a.preload = 'none'; // nothing is downloaded until the track is needed
    a.volume = 0;
    a.addEventListener('ended', () => {
      a.currentTime = p.startAt;
      void a.play().catch(() => {});
    });
    a.addEventListener('loadedmetadata', () => {
      if (a.currentTime < p.startAt) a.currentTime = p.startAt;
    });
    p.el = a;
  }
  return p.el;
}

function fadeTo(p: Player, target: number, ms: number, done?: () => void) {
  const a = element(p);
  cancelAnimationFrame(p.fade);
  const from = a.volume;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    a.volume = Math.max(0, Math.min(1, from + (target - from) * k * k * (3 - 2 * k)));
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
    await element(p).play();
  } catch {
    // autoplay blocked: start on the first interaction (ignore if the reader already moved on)
    if (wanted && track === now && !document.hidden) hookFirstGesture();
    return;
  }
  // The reader may have switched track, muted or left the tab while it was loading.
  if (!wanted || document.hidden) p.el?.pause();
  else if (track === now) fadeTo(p, p.volume, 3500);
  else fadeOut(p, 300);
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
  if (on) void playCurrent();
  else Object.values(players).forEach((p) => fadeOut(p, 700));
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
