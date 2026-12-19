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
