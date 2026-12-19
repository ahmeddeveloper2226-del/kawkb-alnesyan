/** Cheap device hints shared by the first-paint code and the 3D stage (no three.js import). */
export function isPhoneLike(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return coarse || Math.min(screen.width, screen.height) < 820;
}

export function shipModelUrl(): string {
  return `${import.meta.env.BASE_URL}models/${isPhoneLike() ? 'shuttle-mobile.glb' : 'shuttle.glb'}`;
}

/**
 * Started from main.tsx before React even renders, so the ship downloads in parallel with
 * the JavaScript bundle instead of after the 3D engine boots.
 */
let shipPromise: Promise<ArrayBuffer> | null = null;
export function prefetchShipModel(): Promise<ArrayBuffer> {
  if (!shipPromise) {
    shipPromise = fetch(shipModelUrl()).then((r) => {
      if (!r.ok) throw new Error(`ship ${r.status}`);
      return r.arrayBuffer();
    });
    shipPromise.catch(() => {
      shipPromise = null;
    });
  }
  return shipPromise;
}
