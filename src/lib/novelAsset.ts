import { fetchNovelKey } from './backend';

/**
 * The novel ships encrypted (scripts/pack-novel.mjs). Its key is in Firestore, readable only by
 * signed-in readers, and is remembered on the device so the next visit opens as fast as before.
 */
const KEY_STORE = 'kawkab-novel-key';
let bytesPromise: Promise<ArrayBuffer> | null = null;

const download = (file: string): Promise<ArrayBuffer> => {
  const init: RequestInit & { priority?: string } = { priority: 'low' };
  // the admin panel lives one folder down (/admin/)
  const base = import.meta.env.BASE_URL + (/\/admin\/?(index\.html)?$/.test(location.pathname) ? '../' : '');
  return fetch(`${base}book/${file}?v=${__BUILD_ID__}`, init).then((res) => {
    if (!res.ok) throw new Error('novel missing');
    return res.arrayBuffer();
  });
};

/** Start downloading at page open (low priority so the ship model goes first). */
export function prefetchNovel(): Promise<ArrayBuffer> {
  if (!bytesPromise) {
    bytesPromise = download('novel.enc');
    bytesPromise.catch(() => {
      bytesPromise = null;
    });
  }
  return bytesPromise;
}

let letIn: () => void = () => {};
const signedIn = new Promise<void>((resolve) => {
  letIn = resolve;
});
/** Called when a reader is signed in: the novel's key may be asked for. */
export function readerSignedIn(): void {
  letIn();
}
/** Signing out also takes the key off this device. */
export function forgetNovelKey(): void {
  try {
    localStorage.removeItem(KEY_STORE);
  } catch {
    // private mode: nothing was stored
  }
}
export function hasNovelKey(): boolean {
  try {
    return !!localStorage.getItem(KEY_STORE);
  } catch {
    return false;
  }
}

async function decrypt(hex: string): Promise<Uint8Array> {
  const raw = new Uint8Array((hex.trim().match(/../g) ?? []).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const data = await prefetchNovel();
  const iv = new Uint8Array(data, 0, 12);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, new Uint8Array(data, 12)));
}

/** For the admin panel: does the key stored in Firestore open the novel? */
export async function novelKeyWorks(key: string): Promise<boolean> {
  await prefetchNovel(); // a failed download is not a wrong key
  return decrypt(key).then(
    () => true,
    () => false
  );
}

/** The novel's PDF bytes; waits until the reader has signed in. */
export async function fetchNovelPdf(): Promise<Uint8Array> {
  if (hasNovelKey()) {
    await prefetchNovel(); // a failed download is not a wrong key
    try {
      return await decrypt(localStorage.getItem(KEY_STORE)!);
    } catch {
      forgetNovelKey(); // the key was changed: ask for the new one
    }
  }
  await signedIn;
  let key: string | null = null;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => window.setTimeout(r, 1500));
    try {
      key = await fetchNovelKey();
      break; // answered, even if no key is stored yet
    } catch (e) {
      if ((e as { code?: string })?.code === 'permission-denied') break;
    }
  }
  if (key) {
    await prefetchNovel();
    try {
      const pdf = await decrypt(key);
      try {
        localStorage.setItem(KEY_STORE, key);
      } catch {
        // private mode: asked for again next time
      }
      return pdf;
    } catch {
      console.error('The novel key in Firestore does not open novel.enc');
    }
  }
  return legacyNovel();
}

/** Until the key is in Firestore, readers still get the older, only scrambled file. */
async function legacyNovel(): Promise<Uint8Array> {
  const data = new Uint8Array(await download('novel.bin'));
  let s = 0x9e3779b9 >>> 0;
  for (let i = 0; i < data.length; i++) {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    data[i] ^= s & 0xff;
  }
  return data;
}
