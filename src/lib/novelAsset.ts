/**
 * The novel ships as an obfuscated binary (see scripts/pack-novel.mjs), never as a plain .pdf:
 * there is no direct file to download, and it is decoded in memory only for rendering.
 */
let bytesPromise: Promise<ArrayBuffer> | null = null;

/** Start downloading at page open (low priority so the ship model goes first). */
export function prefetchNovel(): Promise<ArrayBuffer> {
  if (!bytesPromise) {
    const init: RequestInit & { priority?: string } = { priority: 'low' };
    bytesPromise = fetch(`${import.meta.env.BASE_URL}book/novel.bin?v=${__BUILD_ID__}`, init).then((res) => {
      if (!res.ok) throw new Error('novel missing');
      return res.arrayBuffer();
    });
    bytesPromise.catch(() => {
      bytesPromise = null;
    });
  }
  return bytesPromise;
}

export async function fetchNovelPdf(): Promise<Uint8Array> {
  const data = new Uint8Array((await prefetchNovel()).slice(0));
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
