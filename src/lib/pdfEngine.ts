import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export type PdfDocumentHandle = PDFDocumentProxy;

/** Warm book-paper tone every page is printed on (reader + 3D book textures). */
export const PAPER_TONE = '#F1E2C1'; // warm cream-yellow of real book paper

// pdf.js (~450 KB) is loaded on demand, not in the first download.
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
/** Fetch pdf.js and its worker ahead of time so opening the novel is instant. */
export function warmPdfjs(): void {
  void loadPdfjs();
  const init: RequestInit & { priority?: string } = { priority: 'low' };
  void fetch(pdfWorkerUrl, init).catch(() => {});
}

function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((m) => {
      m.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return m;
    });
  }
  return pdfjsPromise;
}


export async function loadPdfFromBytes(bytes: Uint8Array | ArrayBuffer): Promise<PdfDocumentHandle> {
  const copy = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes.slice(0));
  const pdfjsLib = await loadPdfjs();
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return await loadingTask.promise;
}

export async function destroyPdfDocument(doc: PdfDocumentHandle | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    const candidate = doc as unknown as { destroy?: () => Promise<void> | void; cleanup?: () => Promise<void> | void };
    if (typeof candidate.destroy === 'function') {
      await candidate.destroy();
    } else if (typeof candidate.cleanup === 'function') {
      await candidate.cleanup();
    }
  } catch {
    // ignore cleanup errors during unmount or swap
  }
}

// ---------- printing ahead waits while a page is turning ----------
let quietAt = 0;
/** A page turn starts now: pages printed only in advance pause until it has finished. */
export function holdPrintingAhead(ms: number): void {
  quietAt = Math.max(quietAt, performance.now() + ms);
}
/** Resolves once no page is turning (or as soon as the page is `wanted` right away). */
export async function whenQuiet(wanted?: () => boolean): Promise<void> {
  while (performance.now() < quietAt && !wanted?.()) await new Promise((r) => window.setTimeout(r, 40));
}

export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentHandle,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.5,
  wanted?: () => boolean
): Promise<void> {
  const clamped = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(clamped);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale });

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);

  const task = page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  });
  if (wanted) task.onContinue = (go: () => void) => void whenQuiet(wanted).then(go);
  await task.promise;

  // Unify the paper: the novel PDF contains white blocks that do not cover the whole page.
  // Multiplying by the paper tone turns every white (and transparent) area into the same
  // paper colour while black ink stays black — one seamless page, matching the 3D book.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = PAPER_TONE;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

export async function renderPdfPageDataUrl(
  pdfDoc: PdfDocumentHandle,
  pageNumber: number,
  scale = 0.9
): Promise<string> {
  const offscreen = document.createElement('canvas');
  await renderPdfPageToCanvas(pdfDoc, pageNumber, offscreen, scale);
  return offscreen.toDataURL('image/jpeg', 0.85);
}

/** An unprinted page: plain paper in the same tone. */
export function blankPageDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = PAPER_TONE;
  ctx.fillRect(0, 0, 8, 8);
  return c.toDataURL('image/png');
}

// ---------- rendered-page cache: page turns paint instantly from pre-rendered bitmaps ----------
const pageCache = new Map<string, Promise<HTMLCanvasElement>>();
/** Pages being printed in advance that nobody is waiting for yet. */
const aheadOnly = new Set<string>();
const CACHE_LIMIT = 10;
const docIds = new WeakMap<object, number>();
let nextDocId = 1;

function cacheKey(doc: PdfDocumentHandle, page: number, scale: number) {
  let id = docIds.get(doc);
  if (!id) {
    id = nextDocId++;
    docIds.set(doc, id);
  }
  return `${id}:${page}:${scale.toFixed(3)}`;
}

/** Render (or reuse) a page at a given CSS scale into an off-screen canvas. */
export function getRenderedPage(
  doc: PdfDocumentHandle,
  page: number,
  scale: number,
  ahead = false
): Promise<HTMLCanvasElement> {
  const key = cacheKey(doc, page, scale);
  if (!ahead) aheadOnly.delete(key); // needed on screen now: stop waiting
  const hit = pageCache.get(key);
  if (hit) {
    pageCache.delete(key);
    pageCache.set(key, hit); // LRU bump
    return hit;
  }
  if (ahead) aheadOnly.add(key);
  const job = (async () => {
    const c = document.createElement('canvas');
    const wanted = () => !aheadOnly.has(key);
    await whenQuiet(wanted);
    await renderPdfPageToCanvas(doc, page, c, scale, wanted);
    return c;
  })();
  const settled = () => aheadOnly.delete(key);
  job.then(settled, () => {
    settled();
    pageCache.delete(key);
  });
  pageCache.set(key, job);
  while (pageCache.size > CACHE_LIMIT) {
    const oldest = pageCache.keys().next().value as string;
    pageCache.delete(oldest);
  }
  return job;
}

/** Copy a pre-rendered page onto a visible canvas in one step (no blank flash). */
export function paintPage(target: HTMLCanvasElement, source: HTMLCanvasElement) {
  if (target.width !== source.width) target.width = source.width;
  if (target.height !== source.height) target.height = source.height;
  target.style.width = source.style.width;
  target.style.height = source.style.height;
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // pdf.js pages are transparent where there is no ink: wipe the previous page first,
  // otherwise turning pages stacks text on top of text.
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(source, 0, 0);
}

/** Warm the cache for upcoming pages when the browser is idle. */
export function prerenderPages(doc: PdfDocumentHandle, pages: number[], scale: number, stale?: () => boolean) {
  const ric =
    (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
      .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200));
  let i = 0;
  const step = () => {
    if (stale?.()) return; // the reader has already turned on
    const p = pages[i++];
    if (p === undefined) return;
    if (p >= 1 && p <= doc.numPages) {
      void getRenderedPage(doc, p, scale, true).then(() => ric(step, { timeout: 1500 }));
    } else {
      ric(step, { timeout: 1500 });
    }
  };
  // after the page-turn animation: printing pages is the main thread's heaviest work
  window.setTimeout(() => ric(step, { timeout: 1500 }), 760);
}
