import { useSyncExternalStore } from 'react';

/**
 * Single source of truth for "computer vs phone" layout.
 * - auto:    follows the real screen width (>= 1024px → computer layout)
 * - desktop: forces the computer layout (on a phone the viewport is widened like "desktop site")
 * - mobile:  forces the phone layout (on a computer the reader column is narrowed like a phone)
 */
export type ViewMode = 'auto' | 'desktop' | 'mobile';

const STORAGE_KEY = 'kawkab-view-mode';
const DESKTOP_MIN = 1024;
const DESKTOP_VIRTUAL_WIDTH = 1280;
const DEFAULT_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

function readStoredMode(): ViewMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'desktop' || v === 'mobile' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

let mode: ViewMode = typeof window === 'undefined' ? 'auto' : readStoredMode();
/** Physical device width, captured before we ever widen the viewport. */
const deviceWidth = typeof window === 'undefined' ? 1280 : Math.min(window.screen?.width || window.innerWidth, window.innerWidth);
const isPhysicallySmall = deviceWidth < DESKTOP_MIN;

const listeners = new Set<() => void>();

function computeIsDesktop(): boolean {
  if (mode === 'desktop') return true;
  if (mode === 'mobile') return false;
  return window.innerWidth >= DESKTOP_MIN;
}

let snapshot = { mode, isDesktop: typeof window === 'undefined' ? true : computeIsDesktop() };

function applyDom() {
  const root = document.documentElement;
  root.classList.toggle('vm-desktop', snapshot.isDesktop);
  root.classList.toggle('vm-mobile', !snapshot.isDesktop);
  root.classList.toggle('vm-forced-mobile', mode === 'mobile' && !isPhysicallySmall);

  // Desktop mode on a phone behaves like "request desktop site": widen the layout viewport.
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) {
    const wanted =
      mode === 'desktop' && isPhysicallySmall
        ? `width=${DESKTOP_VIRTUAL_WIDTH}, viewport-fit=cover`
        : DEFAULT_VIEWPORT;
    if (meta.getAttribute('content') !== wanted) meta.setAttribute('content', wanted);
  }
}

function emit() {
  const next = { mode, isDesktop: computeIsDesktop() };
  if (next.mode !== snapshot.mode || next.isDesktop !== snapshot.isDesktop) {
    snapshot = next;
    applyDom();
    listeners.forEach((l) => l());
  }
}

if (typeof window !== 'undefined') {
  applyDom();
  window.addEventListener('resize', emit, { passive: true });
  window.addEventListener('orientationchange', () => window.setTimeout(emit, 120));
}

export function setViewMode(next: ViewMode) {
  mode = next;
  try {
    if (next === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // storage unavailable (private mode) — mode still applies for this session
  }
  snapshot = { mode, isDesktop: computeIsDesktop() };
  applyDom();
  listeners.forEach((l) => l());
  // Let layout-dependent canvases (Three.js, PDF) re-measure after the viewport change.
  window.setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
}

export function getIsDesktop(): boolean {
  return snapshot.isDesktop;
}

export function getViewMode(): ViewMode {
  return snapshot.mode;
}

export function isPhoneDevice(): boolean {
  return isPhysicallySmall;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useViewMode() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot
  );
}
