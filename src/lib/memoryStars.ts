import type { ChapterDefinition } from './types';
import { PAGES_PER_GATE } from './novelContent';

/** Memory stars: the sky starts empty, and every finished chapter lights its own stars in it. */
export const STAR_COUNT = 45;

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
