/**
 * Background score (streamed — it starts playing long before the file finishes downloading).
 * Browsers only allow sound after the visitor interacts, so if autoplay is blocked we start
 * on the first click / tap / key press, with a slow fade-in.
 */
const MUSIC_URL = `${import.meta.env.BASE_URL}audio/theme.mp3`;
const PREF_KEY = 'kawkab-music';
const TARGET_VOLUME = 0.5;
/** The track's first 17 seconds are skipped (also when it loops). */
const START_AT = 17;

let audio: HTMLAudioElement | null = null;
let wanted = false;
let fadeRaf = 0;
let gestureHooked = false;

function el(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    // Media fragment: start streaming/playing at 0:17 instead of 0:00.
    audio.src = `${MUSIC_URL}#t=${START_AT}`;
    audio.loop = false; // looped manually so every repeat also skips the first 11 s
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

function fadeTo(target: number, ms: number, done?: () => void) {
  const a = el();
  cancelAnimationFrame(fadeRaf);
  const from = a.volume;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (target - from) * k * k * (3 - 2 * k)));
    if (k < 1) fadeRaf = requestAnimationFrame(step);
    else done?.();
  };
  fadeRaf = requestAnimationFrame(step);
}

function hookFirstGesture() {
  if (gestureHooked) return;
  gestureHooked = true;
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    window.removeEventListener('touchend', go, true);
    gestureHooked = false;
    if (wanted) void tryPlay();
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
  window.addEventListener('touchend', go, true);
}

async function tryPlay() {
  const a = el();
  try {
    await a.play();
    fadeTo(TARGET_VOLUME, 3500);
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

export function setMusic(on: boolean) {
  wanted = on;
  try {
    localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
  if (on) void tryPlay();
  else if (audio) fadeTo(0, 700, () => audio?.pause());
}

/** Start the score after the first visuals are on screen (doesn't compete with the ship download). */
let started = false;
export function startMusicSoon(delayMs = 1500) {
  if (!musicPreference() || started) return;
  started = true;
  wanted = true;
  window.setTimeout(() => {
    if (wanted) void tryPlay();
  }, delayMs);
  // Pause when the tab is hidden, resume when back.
  document.addEventListener('visibilitychange', () => {
    if (!audio || !wanted) return;
    if (document.hidden) audio.pause();
    else void audio.play().catch(() => hookFirstGesture());
  });
}
