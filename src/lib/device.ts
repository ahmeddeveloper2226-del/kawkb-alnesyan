/** Cheap device hints shared by the first-paint code and the 3D stage (no three.js import). */
export function isPhoneLike(): boolean {
  if (typeof window === 'undefined') return false;
  const pre = (window as unknown as { __KAWKAB_PHONE__?: boolean }).__KAWKAB_PHONE__;
  if (typeof pre === 'boolean') return pre; // decided in index.html (keeps preloads in sync)
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return coarse || Math.min(screen.width, screen.height) < 820;
}

export function shipModelUrl(): string {
  return `${import.meta.env.BASE_URL}models/ship.glb?v=${__BUILD_ID__}`;
}

export function skyUrl(): string {
  return `${import.meta.env.BASE_URL}sky.webp?v=${__BUILD_ID__}`;
}

/** The ringed planet, sharp and with its own outline (drawn over the sky's small copy of it). */
export function planetUrl(): string {
  return `${import.meta.env.BASE_URL}planet.webp?v=${__BUILD_ID__}`;
}

/**
 * Started from main.tsx before React even renders, so the ship downloads in parallel with
 * the JavaScript bundle instead of after the 3D engine boots.
 */
let shipPromise: Promise<ArrayBuffer> | null = null;
export function prefetchShipModel(): Promise<ArrayBuffer> {
  if (!shipPromise) {
    shipPromise = fetch(shipModelUrl(), { credentials: 'same-origin', mode: 'cors' }).then((r) => {
      if (!r.ok) throw new Error(`ship ${r.status}`);
      return r.arrayBuffer();
    });
    shipPromise.catch(() => {
      shipPromise = null;
    });
  }
  return shipPromise;
}
