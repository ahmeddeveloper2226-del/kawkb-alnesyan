/**
 * Background music, chosen by where the reader is in the novel:
 *  - 'ambient': silence — no music in the chapters before the journey.
 *  - 'theme':   the uploaded orchestral track (streamed, starts at 0:17, loops from 0:17); used
 *    from the chapter "الرحلة إلى كوكب النسيان" onward. It fades in and out. Browsers only allow sound after an interaction, so if autoplay is blocked the
 * music starts on the first click / tap / key press.
 */
export type MusicTrack = 'ambient' | 'theme';

const THEME_URL = `${import.meta.env.BASE_URL}audio/theme.mp3?v=${__BUILD_ID__}`;
const PREF_KEY = 'kawkab-music';
const THEME_VOLUME = 0.5;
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
      const a = themeEl();
      await a.play();
      fadeTheme(THEME_VOLUME, 3500);
    } else {
      if (audio && !audio.paused) fadeTheme(0, 2500, () => audio?.pause());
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
    } else {
      void playCurrent();
    }
  });
}
