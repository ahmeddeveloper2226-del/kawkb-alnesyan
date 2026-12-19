/**
 * The novel ships as an obfuscated binary (see scripts/pack-novel.mjs), never as a plain .pdf:
 * there is no direct file to download, and it is decoded in memory only for rendering.
 */
export async function fetchNovelPdf(): Promise<Uint8Array> {
  const res = await fetch(`${import.meta.env.BASE_URL}book/novel.bin`);
  if (!res.ok) throw new Error('novel missing');
  const data = new Uint8Array(await res.arrayBuffer());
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
