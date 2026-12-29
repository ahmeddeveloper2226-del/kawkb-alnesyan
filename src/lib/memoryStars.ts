import type { ChapterDefinition } from './types';
import { PAGES_PER_GATE } from './novelContent';
import { mulberry32 } from './noise';

/**
 * Memory stars: every finished chapter lights one of 45 stars. Together they write «ليل», but they
 * light in a scattered order, so the word only shows itself near the end.
 */
export interface Star {
  x: number;
  y: number;
  r: number;
}

const line = (x0: number, y0: number, x1: number, y1: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  });

// right to left, in a 100 × 74 box
const FIRST: [number, number][] = [
  ...line(86, 8, 86, 44, 11), // first lam
  [83, 49], [77, 50.5], [71, 50.5], [65, 50],
  [61.8, 46], [60, 40], [58, 46], // the tooth of the ya
  [54, 50], [48, 50.5],
];
const LAST: [number, number][] = [
  ...line(42, 8, 42, 50, 13), // last lam
  [41.6, 54.5], [40, 58.5], [37, 62], [33.5, 64.5], [29.5, 65.8], [25.3, 65.4], [21.5, 63.5], [18.4, 60.5], [16.2, 56.6], [15, 52],
];
const DOTS: [number, number][] = [[63.5, 61], [56.5, 61]]; // under the ya

const rnd = mulberry32(2026);
const settle = ([x, y]: [number, number]): Star => ({
  x: x + (rnd() - 0.5) * 0.9,
  y: y + (rnd() - 0.5) * 0.9,
  r: 0.55 + rnd() * 0.45,
});
const first = FIRST.map(settle);
const last = LAST.map(settle);
const SHAPE: Star[] = [...first, ...last, ...DOTS.map(settle)];
export const STAR_COUNT = SHAPE.length;

/** The strokes that join the stars once all of them are lit. */
export const STAR_LINES: Star[][] = [[...first, last[12]], last];

// which star each chapter lights: shuffled, always the same for everyone
const ORDER = SHAPE.map((_, i) => i);
for (let i = ORDER.length - 1; i > 0; i--) {
  const j = Math.floor(rnd() * (i + 1));
  [ORDER[i], ORDER[j]] = [ORDER[j], ORDER[i]];
}
export const starOfChapter = (order: number): Star | undefined => SHAPE[ORDER[order - 1]];

const storeKey = (uid: string) => `kawkab-stars-${uid}`;

/**
 * The chapters this reader has finished. Kept on the device; on a new device they are worked out
 * from the reader's saved progress: the 100-page sections they rated, and the page they reached.
 */
export function loadStars(
  uid: string,
  chapters: ChapterDefinition[],
  saved: { lastPage: number; unlockedChapterOrder: number } | null
): number[] {
  let mine: number[] | null = null;
  try {
    const raw = JSON.parse(localStorage.getItem(storeKey(uid)) ?? 'null');
    if (Array.isArray(raw)) mine = raw.filter((n) => Number.isInteger(n) && n >= 1 && n <= STAR_COUNT);
  } catch {
    // unreadable: start from the saved progress
  }
  const rated = saved ? (saved.unlockedChapterOrder - 1) * PAGES_PER_GATE : 0;
  const reached = mine || !saved ? 0 : saved.lastPage - 1;
  const known = chapters.filter((c) => c.endPage <= Math.max(rated, reached)).map((c) => c.order);
  return [...new Set([...(mine ?? []), ...known])].filter((n) => n <= STAR_COUNT);
}

export function saveStars(uid: string, stars: number[]): void {
  try {
    localStorage.setItem(storeKey(uid), JSON.stringify(stars));
  } catch {
    // private mode: they last until the tab is closed
  }
}
