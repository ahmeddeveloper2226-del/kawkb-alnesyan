import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { STAR_COUNT, STAR_LINES, starOfChapter } from '../lib/memoryStars';
import type { ChapterDefinition } from '../lib/types';

/** The reader's own sky: one star for every finished chapter, and the hidden word they write. */
export function StarMap({ stars, chapters, onClose }: { stars: number[]; chapters: ChapterDefinition[]; onClose: () => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const complete = stars.length >= STAR_COUNT;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopImmediatePropagation(); // no page turns behind
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const chapter = chapters.find((c) => c.order === picked);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="نجوم الذكريات"
      dir="rtl"
      className="star-map fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 px-5 text-center"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="إغلاق"
        className="absolute top-5 left-5 p-2.5 rounded-lg text-[#C6D0E0] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <div>
        <h2 className="font-literary text-3xl font-bold text-white">نجوم الذكريات</h2>
        <p className="mt-1 text-sm text-[#C6D0E0]">
          أضأت <span className="text-white font-semibold tabular-nums">{stars.length}</span> من {STAR_COUNT}
        </p>
      </div>
      <svg viewBox="0 0 100 74" className="w-[min(920px,94vw)] max-h-[58vh] overflow-visible" role="img" aria-label={`${stars.length} نجمة مضيئة`}>
        {complete &&
          STAR_LINES.map((l, i) => (
            <polyline
              key={i}
              className="star-line"
              style={{ animationDelay: `${0.6 + i * 1.6}s` }}
              pathLength={1}
              points={l.map((s) => `${s.x},${s.y}`).join(' ')}
            />
          ))}
        {stars.map((order) => {
          const s = starOfChapter(order);
          if (!s) return null;
          return (
            <g key={order} className="cursor-pointer" onClick={() => setPicked(order)}>
              <title>{`الفصل ${order}`}</title>
              <circle cx={s.x} cy={s.y} r={3} fill="transparent" />
              <circle cx={s.x} cy={s.y} r={s.r * 2.6} fill="#F6C98F" opacity={picked === order ? 0.4 : 0.14} />
              <circle cx={s.x} cy={s.y} r={s.r * (picked === order ? 1.3 : 1)} fill="#FFF8EC" />
            </g>
          );
        })}
      </svg>
      <p className="min-h-12 max-w-md text-base leading-relaxed text-[#D6DEEC]" role="status">
        {chapter
          ? `الفصل ${chapter.order}: «${chapter.title}»`
          : complete
            ? 'اكتملت السماء، وكتبت النجوم الاسم الذي لم ينسَه يحيى: «ليل».'
            : stars.length
              ? 'كل فصل تُنهيه يضيء نجمة. حين تكتمل النجوم، تكشف لك ما تُخفيه.'
              : 'سماؤك مظلمة الآن. أنهِ الفصل الأول لتضيء أول نجمة.'}
      </p>
    </div>
  );
}
