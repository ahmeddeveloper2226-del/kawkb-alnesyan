import type { ChapterDefinition } from './types';

export const FRONT_COVER_URL = `${import.meta.env.BASE_URL}assets/aistudio/5852469605043999111_8e10bcee.jpg`;
export const BACK_COVER_URL = `${import.meta.env.BASE_URL}assets/aistudio/5852469605043999112_cb759eac.jpg`;

export const NOVEL_META = {
  title: 'كوكب النسيان',
  kicker: 'رواية',
  author: 'أحمد وسام',
  tagline: 'حين يصبح الهروب من الذكريات مغامرة إلى ما وراء حدود الكون',
  vessel: 'ORORA 7',
  totalPreviewPages: 250,
};

/**
 * Chapters of the full novel (public/book/novel.bin, packed from the author's PDF).
 * Page numbers are PDF pages; chapter 1 also holds the title pages, dedication and introduction.
 */
export const DEFAULT_CHAPTERS: ChapterDefinition[] = [
  { id: 'ch-1', order: 1, title: 'قرية روانز', subtitle: 'الفصل 1 · الصفحات 1–22', startPage: 1, endPage: 22 },
  { id: 'ch-2', order: 2, title: 'ماضي ليل الخفي', subtitle: 'الفصل 2 · الصفحات 23–24', startPage: 23, endPage: 24 },
  { id: 'ch-3', order: 3, title: 'الصندوق الغامض', subtitle: 'الفصل 3 · الصفحات 25–30', startPage: 25, endPage: 30 },
  { id: 'ch-4', order: 4, title: 'أنت!', subtitle: 'الفصل 4 · الصفحات 31–31', startPage: 31, endPage: 31 },
  { id: 'ch-5', order: 5, title: 'الحقيقة المدفونة', subtitle: 'الفصل 5 · الصفحات 32–36', startPage: 32, endPage: 36 },
  { id: 'ch-6', order: 6, title: 'الظل في المرآة', subtitle: 'الفصل 6 · الصفحات 37–39', startPage: 37, endPage: 39 },
  { id: 'ch-7', order: 7, title: 'الظلال الذي يلاحقنا', subtitle: 'الفصل 7 · الصفحات 40–44', startPage: 40, endPage: 44 },
  { id: 'ch-8', order: 8, title: 'الظلال يكشف عن نفسه', subtitle: 'الفصل 8 · الصفحات 45–46', startPage: 45, endPage: 46 },
  { id: 'ch-9', order: 9, title: 'الأسرار التي غمرها الماء', subtitle: 'الفصل 9 · الصفحات 47–49', startPage: 47, endPage: 49 },
  { id: 'ch-10', order: 10, title: 'الحقيقة المدمرة', subtitle: 'الفصل 10 · الصفحات 50–50', startPage: 50, endPage: 50 },
  { id: 'ch-11', order: 11, title: 'أسرار الماضي المكشوفة', subtitle: 'الفصل 11 · الصفحات 51–54', startPage: 51, endPage: 54 },
  { id: 'ch-12', order: 12, title: 'ثمن العودة', subtitle: 'الفصل 12 · الصفحات 55–57', startPage: 55, endPage: 57 },
  { id: 'ch-13', order: 13, title: 'المواجهة في الظلام', subtitle: 'الفصل 13 · الصفحات 58–60', startPage: 58, endPage: 60 },
  { id: 'ch-14', order: 14, title: 'الاستعداد للمجهول', subtitle: 'الفصل 14 · الصفحات 61–62', startPage: 61, endPage: 62 },
  { id: 'ch-15', order: 15, title: 'كشف الحقيقة', subtitle: 'الفصل 15 · الصفحات 63–65', startPage: 63, endPage: 65 },
  { id: 'ch-16', order: 16, title: 'النهاية التي لا مفر منها', subtitle: 'الفصل 16 · الصفحات 66–71', startPage: 66, endPage: 71 },
  { id: 'ch-17', order: 17, title: 'إشراقة القلب', subtitle: 'الفصل 17 · الصفحات 72–76', startPage: 72, endPage: 76 },
  { id: 'ch-18', order: 18, title: 'لحظات من الحب', subtitle: 'الفصل 18 · الصفحات 77–79', startPage: 77, endPage: 79 },
  { id: 'ch-19', order: 19, title: 'مشاكل في القرية', subtitle: 'الفصل 19 · الصفحات 80–84', startPage: 80, endPage: 84 },
  { id: 'ch-20', order: 20, title: 'الحقيقة المدفونة', subtitle: 'الفصل 20 · الصفحات 85–91', startPage: 85, endPage: 91 },
  { id: 'ch-21', order: 21, title: 'لعنة روانز', subtitle: 'الفصل 21 · الصفحات 92–105', startPage: 92, endPage: 105 },
  { id: 'ch-22', order: 22, title: 'فجرٌ جديد', subtitle: 'الفصل 22 · الصفحات 106–107', startPage: 106, endPage: 107 },
  { id: 'ch-23', order: 23, title: 'عواقب قبل الزواج', subtitle: 'الفصل 23 · الصفحات 108–121', startPage: 108, endPage: 121 },
  { id: 'ch-24', order: 24, title: 'الزواج أخيرًا', subtitle: 'الفصل 24 · الصفحات 122–125', startPage: 122, endPage: 125 },
  { id: 'ch-25', order: 25, title: 'الإعلان الذي هز العالم', subtitle: 'الفصل 25 · الصفحات 126–129', startPage: 126, endPage: 129 },
  { id: 'ch-26', order: 26, title: 'كوكب ذات لون داكن', subtitle: 'الفصل 26 · الصفحات 130–139', startPage: 130, endPage: 139 },
  { id: 'ch-27', order: 27, title: 'أحلام للمستقبل', subtitle: 'الفصل 27 · الصفحات 140–141', startPage: 140, endPage: 141 },
  { id: 'ch-28', order: 28, title: 'الرجل الذي جاء من العدم', subtitle: 'الفصل 28 · الصفحات 142–144', startPage: 142, endPage: 144 },
  { id: 'ch-29', order: 29, title: 'رحيل في قلب الليل', subtitle: 'الفصل 29 · الصفحات 145–150', startPage: 145, endPage: 150 },
  { id: 'ch-30', order: 30, title: 'سرّ نزار', subtitle: 'الفصل 30 · الصفحات 151–157', startPage: 151, endPage: 157 },
  { id: 'ch-31', order: 31, title: 'محاولة في مواجهة الحقيقة', subtitle: 'الفصل 31 · الصفحات 158–160', startPage: 158, endPage: 160 },
  { id: 'ch-32', order: 32, title: 'عمق الحزن', subtitle: 'الفصل 32 · الصفحات 161–164', startPage: 161, endPage: 164 },
  { id: 'ch-33', order: 33, title: 'فكرة الجنون', subtitle: 'الفصل 33 · الصفحات 165–172', startPage: 165, endPage: 172 },
  { id: 'ch-34', order: 34, title: 'في مقر أوريون', subtitle: 'الفصل 34 · الصفحات 173–175', startPage: 173, endPage: 175 },
  { id: 'ch-35', order: 35, title: 'إعلان القرار', subtitle: 'الفصل 35 · الصفحات 176–179', startPage: 176, endPage: 179 },
  { id: 'ch-36', order: 36, title: 'رسالة إلى المجهول', subtitle: 'الفصل 36 · الصفحات 180–194', startPage: 180, endPage: 194 },
  { id: 'ch-37', order: 37, title: 'الرحلة إلى كوكب النسيان', subtitle: 'الفصل 37 · الصفحات 195–204', startPage: 195, endPage: 204 },
  { id: 'ch-38', order: 38, title: 'أثر لا يزول', subtitle: 'الفصل 38 · الصفحات 205–216', startPage: 205, endPage: 216 },
  { id: 'ch-39', order: 39, title: 'عشر سنوات في غمضة عين', subtitle: 'الفصل 39 · الصفحات 217–219', startPage: 217, endPage: 219 },
  { id: 'ch-40', order: 40, title: 'غريب في وطنه', subtitle: 'الفصل 40 · الصفحات 220–225', startPage: 220, endPage: 225 },
  { id: 'ch-41', order: 41, title: 'شظايا من الماضي', subtitle: 'الفصل 41 · الصفحات 226–230', startPage: 226, endPage: 230 },
  { id: 'ch-42', order: 42, title: 'ما لم يكن واضحًا', subtitle: 'الفصل 42 · الصفحات 231–237', startPage: 231, endPage: 237 },
  { id: 'ch-43', order: 43, title: 'العودة إلى الذات', subtitle: 'الفصل 43 · الصفحات 238–240', startPage: 238, endPage: 240 },
  { id: 'ch-44', order: 44, title: 'خطوات على دروب الماضي', subtitle: 'الفصل 44 · الصفحات 241–242', startPage: 241, endPage: 242 },
  { id: 'ch-45', order: 45, title: 'السكون الذي يسبق الكلمات', subtitle: 'الفصل 45 · الصفحات 243–250', startPage: 243, endPage: 250 },
];

/** A mandatory rating is asked after every 100 pages read (not per chapter), and at the end. */
export const PAGES_PER_GATE = 100;

/** Which 100-page section a page belongs to (1-based). */
export function gateIndexForPage(page: number): number {
  return Math.max(1, Math.ceil(page / PAGES_PER_GATE));
}

/**
 * Two-page spreads start over on the right-hand side at every chapter and every rating section.
 * Returns the right-hand page of the spread that holds `page`.
 */
export function spreadStart(page: number, chapter: ChapterDefinition): number {
  const first = Math.max(chapter.startPage, (gateIndexForPage(page) - 1) * PAGES_PER_GATE + 1);
  return page - ((page - first) % 2);
}

/** The left-hand page facing `right`, or null when the chapter (or section) ends there: blank paper. */
export function facingPage(right: number, chapter: ChapterDefinition, totalPages: number): number | null {
  const left = right + 1;
  return left <= totalPages && left <= chapter.endPage && gateIndexForPage(left) === gateIndexForPage(right)
    ? left
    : null;
}

/**
 * How many 100-page sections a saved progress record opens. Records from when sections were 50 pages
 * (last rated `seg-N`) are converted, rounding up so nobody loses pages they had already opened.
 */
export function unlockedSections(savedOrder: number, lastRatedId?: string): number {
  const part = /^part-(\d+)$/.exec(lastRatedId ?? '');
  return part ? Number(part[1]) + 1 : Math.max(1, Math.ceil(savedOrder / 2));
}

/** A 100-page section, shaped like a chapter so the rating flow and Firestore rules stay the same. */
export function gateSegment(index: number, totalPages: number): ChapterDefinition {
  const startPage = (index - 1) * PAGES_PER_GATE + 1;
  const endPage = Math.min(totalPages, index * PAGES_PER_GATE);
  return {
    id: `part-${index}`,
    order: index,
    title: `الصفحات ${startPage}–${endPage}`,
    subtitle: `الجزء ${index} من الرواية`,
    startPage,
    endPage,
  };
}
