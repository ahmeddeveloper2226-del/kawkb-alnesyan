import { PAPER_TONE, renderPdfPageToCanvas, type PdfDocumentHandle } from './pdfEngine';

/**
 * Lays a novel page out so it covers a whole phone screen, edge to edge.
 * A phone is much taller than a book page, so fitting the page would leave empty bands, and
 * stretching it would distort the letters. Instead: the blank side margins are trimmed (larger
 * text), and the leftover height is shared between the lines as extra line spacing.
 * The page number stays at the bottom. Measured on all 244 pages: ink spans 0.092–0.906 of the
 * width and 0.055–0.945 of the height, and the lines are separated by clean blank rows.
 */
const CROP_X0 = 0.068;
const CROP_X1 = 0.93;
const TOP = 0.055;
const BOTTOM = 0.945;
const MIN_GAP = 0.003; // blank rows (share of page height) that separate two lines
const BIG_GAP = 0.05; // deliberate white space, not line spacing
const MAX_EXTRA = 0.04; // most extra spacing one line gap may get

interface Insets {
  top: number;
  bottom: number;
}

/** Text blocks as [first, last] row, in shares of the page height. */
function findLines(src: HTMLCanvasElement): [number, number][] {
  const w = Math.max(1, Math.round(src.width / 2));
  const h = Math.max(1, Math.round(src.height / 2));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(src, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const lines: [number, number][] = [];
  const minGap = Math.max(1, MIN_GAP * h);
  for (let y = 0; y < h; y++) {
    let ink = false;
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
      if (px[i] < 225 || px[i + 1] < 210) {
        ink = true; // paper is (241, 226, 193); green also catches orange/red ink
        break;
      }
    }
    if (!ink) continue;
    const last = lines[lines.length - 1];
    if (last && y - last[1] - 1 < minGap) last[1] = y;
    else lines.push([y, y]);
  }
  c.width = c.height = 0;
  return lines.map(([a, b]) => [a / h, (b + 1) / h]);
}

async function compose(doc: PdfDocumentHandle, page: number, w: number, h: number, insets: Insets) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  const padTop = (insets.top + Math.max(10, h * 0.02)) * dpr;
  const padBottom = (insets.bottom + Math.max(8, h * 0.012)) * dpr;

  const vp = (await doc.getPage(page)).getViewport({ scale: 1 });
  // Fill the width; only a screen wider than the page (phone on its side) is limited by height.
  const scale = Math.min(
    W / ((CROP_X1 - CROP_X0) * vp.width),
    (H - padTop - padBottom) / ((BOTTOM - TOP) * vp.height)
  );
  const src = document.createElement('canvas');
  await renderPdfPageToCanvas(doc, page, src, scale / Math.min(window.devicePixelRatio || 1, 2));

  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = PAPER_TONE;
  ctx.fillRect(0, 0, W, H);

  const lines = findLines(src);
  if (lines.length) {
    const ph = src.height;
    const n = lines.length;
    // gaps[i] = blank space above line i
    const gaps = lines.map(([a], i) => Math.max(0, a - (i ? lines[i - 1][1] : TOP)));
    const used = (lines[n - 1][1] - TOP) * ph;
    let left = Math.max(0, H - padTop - padBottom - used);
    const numberLine = n > 1 && lines[n - 1][0] > 0.9 ? n - 1 : -1;
    const extra = gaps.map(() => 0);

    // 1) equal extra spacing between the lines of text, up to a comfortable limit
    const textGaps = gaps.map((_, i) => i).filter((i) => i > 0 && i !== numberLine);
    if (textGaps.length) {
      const each = Math.min(left / (textGaps.length + 1), MAX_EXTRA * ph);
      textGaps.forEach((i) => (extra[i] = each));
      left -= each * textGaps.length;
    }
    // 2) the rest goes to the page's own white space (title pages, chapter endings)
    const weights = gaps.map((g, i) => (i === numberLine || g > BIG_GAP ? Math.max(g, 0.01) : 0));
    const total = weights.reduce((a, b) => a + b, 0);
    if (total > 0) weights.forEach((g, i) => (extra[i] += (left * g) / total));

    const sx = ((CROP_X0 + CROP_X1) / 2) * src.width - W / 2; // centred on the text column
    let shift = padTop - TOP * ph;
    lines.forEach(([a, b], i) => {
      shift += extra[i];
      // cut in the middle of the blank rows on either side, so no stroke is ever touched
      const y0 = Math.floor((a - Math.min(gaps[i] / 2, 0.01)) * ph);
      const y1 = Math.ceil((b + Math.min((gaps[i + 1] ?? 0.02) / 2, 0.01)) * ph);
      const x0 = Math.max(0, Math.round(sx));
      const sw = Math.min(src.width - x0, W);
      ctx.drawImage(src, x0, y0, sw, y1 - y0, x0 - Math.round(sx), Math.round(y0 + shift), sw, y1 - y0);
    });
  }
  src.width = src.height = 0; // free the memory at once (phones)
  return out;
}

const cache = new Map<string, Promise<HTMLCanvasElement>>();
const docIds = new WeakMap<object, number>();
let nextId = 1;

/** Composed full-screen page; the current page and its neighbours are kept ready. */
export function getFullPage(doc: PdfDocumentHandle, page: number, w: number, h: number, insets: Insets) {
  if (!docIds.has(doc)) docIds.set(doc, nextId++);
  const key = [docIds.get(doc), page, w, h, insets.top, insets.bottom].join(':');
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = compose(doc, page, w, h, insets);
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  while (cache.size > 4) cache.delete(cache.keys().next().value as string);
  return job;
}

export function clearFullPages() {
  cache.clear();
}
