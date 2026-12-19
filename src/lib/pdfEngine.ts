import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

export type PdfDocumentHandle = PDFDocumentProxy;

// pdf.js (~450 KB) is loaded on demand, not in the first download.
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((m) => {
      m.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return m;
    });
  }
  return pdfjsPromise;
}

/** The built-in Arabic preview edition, pre-rendered once and shipped as a static file. */
export async function fetchBuiltInPreviewPdf(): Promise<Uint8Array> {
  const res = await fetch(`${import.meta.env.BASE_URL}preview/kawkab-al-nisyan-preview.pdf`);
  if (!res.ok) throw new Error('preview pdf missing');
  return new Uint8Array(await res.arrayBuffer());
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

export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentHandle,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.5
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

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;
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
