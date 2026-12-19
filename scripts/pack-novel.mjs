// Packs the novel PDF into an obfuscated binary so the site never serves a plain .pdf file.
// Usage: node scripts/pack-novel.mjs "<path to novel.pdf>"
import fs from 'fs';
const src = process.argv[2];
if (!src) throw new Error('pass the PDF path');
const bytes = fs.readFileSync(src);
const out = Buffer.alloc(bytes.length);
let s = 0x9e3779b9 >>> 0; // must match src/lib/novelAsset.ts
for (let i = 0; i < bytes.length; i++) {
  s ^= s << 13; s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5; s >>>= 0;
  out[i] = bytes[i] ^ (s & 0xff);
}
fs.mkdirSync('public/book', { recursive: true });
fs.writeFileSync('public/book/novel.bin', out);
console.log('packed', bytes.length, 'bytes');
