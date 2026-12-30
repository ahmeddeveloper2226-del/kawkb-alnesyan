import type { User } from 'firebase/auth';

/**
 * Lazy facade over ./firebase so the ~600 KB Firebase SDK is NOT part of the first download.
 * It is fetched in the background once the page is idle (or immediately when needed).
 */
type FirebaseModule = typeof import('./firebase');
let modPromise: Promise<FirebaseModule> | null = null;
let markRequested: () => void = () => {};
const requested = new Promise<void>((res) => {
  markRequested = res;
});

export function loadBackend(): Promise<FirebaseModule> {
  if (!modPromise) {
    modPromise = import('./firebase');
    modPromise.catch(() => (modPromise = null)); // connection dropped: allow another try
    markRequested();
  }
  return modPromise;
}

/** Start loading after first paint, during idle time. */
export function preloadBackendWhenIdle(delayMs = 2500): void {
  const go = () => void loadBackend();
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
    .requestIdleCallback;
  window.setTimeout(() => (ric ? ric(go, { timeout: 2000 }) : go()), delayMs);
}

export function onAuthChange(cb: (user: User | null) => void): () => void {
  let unsub: (() => void) | undefined;
  let dead = false;
  // Subscribe only once Firebase is loaded for another reason (idle preload / sign-in click),
  // so the listener alone never pulls the SDK into the intro.
  const subscribe = (): Promise<void> =>
    loadBackend().then(
      (m) => {
        if (!dead) unsub = m.subscribeAuth(cb);
      },
      () => {
        // reading waits for sign-in, so keep trying until the connection is back
        if (!dead) window.setTimeout(() => void subscribe(), 3000);
      }
    );
  void requested.then(subscribe);
  return () => {
    dead = true;
    unsub?.();
  };
}

type Fn<K extends keyof FirebaseModule> = FirebaseModule[K] extends (...a: infer A) => infer R
  ? (...a: A) => Promise<Awaited<R>>
  : never;

function lazy<K extends keyof FirebaseModule>(name: K): Fn<K> {
  return ((...args: unknown[]) =>
    loadBackend().then((m) => (m[name] as unknown as (...a: unknown[]) => unknown)(...args))) as Fn<K>;
}

export const signInWithGoogle = lazy('signInWithGoogle');
export const signOutUser = lazy('signOutUser');
export const fetchAllChapterReviews = lazy('fetchAllChapterReviews');
export const fetchOfficialNovelConfig = lazy('fetchOfficialNovelConfig');
export const fetchOfficialNovelBytes = lazy('fetchOfficialNovelBytes');
export const fetchUserProgress = lazy('fetchUserProgress');
export const persistLastReadPage = lazy('persistLastReadPage');
export const submitChapterReviewAndUnlock = lazy('submitChapterReviewAndUnlock');
export const fetchNovelKey = lazy('fetchNovelKey');
export const hasRated = lazy('hasRated');
export const deleteOwnReview = lazy('deleteOwnReview');
export const testConnection = lazy('testConnection');
export const fetchAdminData = lazy('fetchAdminData');
export const setReaderBlocked = lazy('setReaderBlocked');
export const watchBlocked = lazy('watchBlocked');
export const isAdminOpen = lazy('isAdminOpen');
export const openAdmin = lazy('openAdmin');
export const closeAdmin = lazy('closeAdmin');
