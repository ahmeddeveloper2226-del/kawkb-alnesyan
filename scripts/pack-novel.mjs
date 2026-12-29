// Encrypts the novel PDF (AES-256-GCM), so the file on the site is useless without its key.
// The key is read from novel-key.txt (created on the first run, never committed) and must also be
// in Firestore: collection novelKey > document current > field key. Only signed-in readers can read it.
// Usage: node scripts/pack-novel.mjs "<path to novel.pdf>"
import crypto from 'crypto';
import fs from 'fs';
const src = process.argv[2];
if (!src) throw new Error('pass the PDF path');
const KEY_FILE = 'novel-key.txt';
if (!fs.existsSync(KEY_FILE)) fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'));
const key = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
if (key.length !== 32) throw new Error(`${KEY_FILE} is not a 64-character key`);
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const bytes = fs.readFileSync(src);
// layout must match src/lib/novelAsset.ts: iv, encrypted bytes, tag
const out = Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
fs.mkdirSync('public/book', { recursive: true });
fs.writeFileSync('public/book/novel.enc', out);
console.log('encrypted', bytes.length, 'bytes');
