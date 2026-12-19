import { useSyncExternalStore } from 'react';
import type { PdfDocumentHandle } from './pdfEngine';
import type { PaperTint } from './types';

/**
 * Link between the (invisible) layout reader and the 3D book that actually displays the pages.
 * The reader decides WHICH pages and at WHAT on-screen scale; the 3D book shows them as page
 * textures and animates a real page flip whenever they change.
 */
export interface SpreadState {
  doc: PdfDocumentHandle | null;
  /** CSS scale the pages are rendered at (matches their on-screen size, so textures are 1:1 sharp). */
  scale: number;
  right: number; // first page in RTL (right-hand side)
  left: number | null; // facing page, or null in single-page view
  tint: PaperTint;
  seq: number;
}

let state: SpreadState = { doc: null, scale: 1, right: 1, left: null, tint: 'paper', seq: 0 };
let book3d = false;
const listeners = new Set<() => void>();
const bookListeners = new Set<() => void>();

export function publishSpread(next: Omit<SpreadState, 'seq' | 'tint'>) {
  state = { ...state, ...next, seq: state.seq + 1 };
  listeners.forEach((l) => l());
}

export function publishTint(tint: PaperTint) {
  if (state.tint === tint) return;
  state = { ...state, tint, seq: state.seq + 1 };
  listeners.forEach((l) => l());
}

export function getSpread(): SpreadState {
  return state;
}

export function subscribeSpread(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

let bookDoc: PdfDocumentHandle | null = null;
/** The open novel, so the 3D book can print its first pages during the opening sequence. */
export function setBookDoc(doc: PdfDocumentHandle | null) {
  bookDoc = doc;
}
export function getBookDoc(): PdfDocumentHandle | null {
  return bookDoc;
}

/** True once the 3D book is ready to be the reader (WebGL available). */
export function setBook3dActive(on: boolean) {
  if (book3d === on) return;
  book3d = on;
  bookListeners.forEach((l) => l());
}

export function useBook3dActive(): boolean {
  return useSyncExternalStore(
    (cb) => {
      bookListeners.add(cb);
      return () => bookListeners.delete(cb);
    },
    () => book3d,
    () => book3d
  );
}
