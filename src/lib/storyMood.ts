/** How the sky looks in a chapter: dawn 0–1, darkness 0–1, and the size of the black hole (1 = normal). */
export interface StoryMood {
  dawn: number;
  dark: number;
  hole: number;
}

export const NEUTRAL_MOOD: StoryMood = { dawn: 0, dark: 0, hole: 1 };

// One line per chapter: [dawn, dark, hole]. Village and love: dawn. Loss: dark. The black hole
// grows from the day the planets are announced (25) until the landing (37–38), then falls behind.
const MOODS: [number, number, number][] = [
  [0.9, 0, 1], // 1 قرية روانز
  [0, 0.3, 1],
  [0.2, 0, 1],
  [0.45, 0, 1],
  [0, 0.15, 1], // 5
  [0, 0.4, 1],
  [0, 0.5, 1],
  [0, 0.6, 1],
  [0, 0.5, 1],
  [0, 0.7, 1], // 10
  [0, 0.5, 1],
  [0, 0.6, 1],
  [0, 0.8, 1], // المواجهة في الظلام
  [0, 0.5, 1],
  [0, 0.4, 1], // 15
  [0, 0.3, 1],
  [1, 0, 1], // إشراقة القلب
  [0.85, 0, 1],
  [0, 0.55, 1], // مشاكل في القرية
  [0, 0.6, 1], // 20
  [0, 0.5, 1],
  [1, 0, 1], // فجرٌ جديد
  [0.6, 0, 1],
  [0.55, 0, 1],
  [0, 0, 1.08], // 25 الإعلان الذي هز العالم
  [0, 0.2, 1.16],
  [0.8, 0, 1.22], // أحلام للمستقبل
  [0, 0.2, 1.28],
  [0, 1, 1.34], // رحيل في قلب الليل
  [0, 0.8, 1.4], // 30
  [0, 0.4, 1.46],
  [0, 1, 1.52], // عمق الحزن
  [0, 0.85, 1.6],
  [0, 0.2, 1.7],
  [0, 0.2, 1.8], // 35
  [0, 0.3, 1.95],
  [0, 0, 2.3], // الرحلة إلى كوكب النسيان
  [0, 0.25, 2.3],
  [0, 0.4, 1.7],
  [0, 0.45, 0.9], // 40 غريب في وطنه
  [0, 0.5, 0.85],
  [0, 0.25, 0.8],
  [0.5, 0, 0.8],
  [0.8, 0, 0.8],
  [1, 0, 0.8], // 45
];

export function moodForChapter(order: number): StoryMood {
  const m = MOODS[order - 1];
  return m ? { dawn: m[0], dark: m[1], hole: m[2] } : NEUTRAL_MOOD;
}
