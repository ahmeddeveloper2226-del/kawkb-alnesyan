export type StagePhase =
  | 'intro'
  | 'rise_spin'
  | 'opening'
  | 'zoom_in'
  | 'reading'
  | 'chapter_gate'
  | 'zoom_out'
  | 'flipping';

export type PaperTint = 'paper' | 'sepia' | 'night';

export interface ChapterDefinition {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  epigraph?: string;
  startPage: number;
  endPage: number;
  paragraphs?: string[];
}

export interface ChapterReview {
  id: string;
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  userId: string;
  displayName: string;
  photoURL?: string;
  rating: number;
  comment: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface UserProgress {
  userId: string;
  unlockedChapterOrder: number;
  lastUnlockedByChapterId?: string;
  lastPage: number;
  updatedAt: Date | null;
}

export interface CustomPdfMeta {
  fileName: string;
  totalPages: number;
  chapters: ChapterDefinition[];
  updatedAt: number;
}

/** One reader on one device (Firestore `visitors`, see src/lib/visits.ts). */
export interface VisitorRecord {
  id: string;
  uid?: string;
  name?: string;
  email?: string;
  device: 'phone' | 'laptop';
  firstSeen: Date;
  lastSeen: Date;
  visits: number;
  clicks: number;
  seconds: number;
  /** 0 = never reached the pages. */
  lastPage: number;
  maxPage: number;
  /** Visits per day, keyed dYYYYMMDD. */
  days: Record<string, number>;
  /** Visits per hour of day, keyed hHH. */
  hours: Record<string, number>;
}

export interface BlockedReader {
  uid: string;
  /** What the author wrote for this reader; empty when no reason was given. */
  reason: string;
}

export interface AdminData {
  visitors: VisitorRecord[];
  progress: UserProgress[];
  reviews: ChapterReview[];
  /** Readers blocked from the novel; null while the rules for blocking aren't published yet. */
  blocked: BlockedReader[] | null;
  /** The novel's key as stored in Firestore, only to check that it opens the novel. */
  novelKey: string | null;
}
